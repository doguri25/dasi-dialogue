import {callAI,AppError,defaults} from './providers.mjs';
import {prepareContext,rolePrompt,reviewPrompt,validateReply,validateReview} from './prompts.mjs';

export const securityHeaders={
 'X-Content-Type-Options':'nosniff',
 'Referrer-Policy':'no-referrer',
 'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
 'Permissions-Policy':'microphone=(self), camera=(), geolocation=()'
};
export function setSecurityHeaders(res){for(const [key,value] of Object.entries(securityHeaders))res.setHeader(key,value);}
export function send(res,status,data){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));}
export function sendError(res,error){send(res,error instanceof AppError?error.status:500,{error:error instanceof AppError?error.message:'처리 중 문제가 발생했습니다. 새로고침 후 다시 시도해 주세요.'});}
const tooLong=()=>new AppError(413,'대화가 너무 깁니다. 기록을 저장하고 새로 시작해 주세요.');
async function readJSON(req){
 if(Number(req.headers['content-length'])>250000)throw tooLong();
 // Vercel provides a parsed body getter; the local HTTP server provides a stream.
 if('body' in req){
  let data;try{data=req.body;}catch{throw new AppError(400,'요청 형식이 올바르지 않습니다.');}
  if(data!==undefined){if(Buffer.byteLength(JSON.stringify(data))>250000)throw tooLong();return data;}
 }
 const chunks=[];let bytes=0;
 for await(const chunk of req){bytes+=chunk.length;if(bytes>250000)throw tooLong();chunks.push(chunk);}
 try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw new AppError(400,'요청 형식이 올바르지 않습니다.');}
}

// 서버의 환경 변수에 둔 업스테이지 키. 있으면 화면에서 키를 넣지 않아도 되고, 키 자체는 화면·응답·기록 어디에도 나가지 않습니다.
const BUILTIN='upstage';
const cannotUse='기본으로 연결된 AI를 지금 쓸 수 없어요. 입력한 문장은 유지됩니다. 설정에서 시나리오 체험으로 바꾸거나 내 API 키를 넣어 이어 가 주세요.';
// 공개 주소에서 한 곳이 기본 키를 몰아 쓰지 않도록 1분에 보낼 수 있는 횟수를 둡니다(서버 한 대 안에서만 세는 간단한 제한).
function perMinute(limit,now){
 const seen=new Map();
 return address=>{
  const t=now();if(seen.size>5000)for(const [k,v] of seen)if(t-v.from>=60000)seen.delete(k);
  let one=seen.get(address);if(!one||t-one.from>=60000)seen.set(address,one={from:t,count:0});
  return ++one.count<=limit;
 };
}
const addressOf=req=>String(req.headers['x-real-ip']||String(req.headers['x-forwarded-for']||'').split(',')[0]||req.socket?.remoteAddress||'unknown').trim();

export function createAPIHandler(ai=callAI,{protocol='https',serverKey=process.env.UPSTAGE_API_KEY||'',limit=60,now=Date.now}={}){
 const builtinKey=serverKey.trim(),allowed=perMinute(limit,now);
 return async(req,res)=>{
  setSecurityHeaders(res);
  try{
   const host=req.headers.host||'';
   if(!/^[a-z0-9.-]+(?::\d+)?$/i.test(host))throw new AppError(400,'요청 주소가 올바르지 않습니다.');
   const url=new URL(req.url,`${protocol}://${host}`);
   if(req.method==='GET'&&url.pathname==='/api/status')return send(res,200,{builtin:!!builtinKey,provider:BUILTIN});
   if(req.method!=='POST')throw new AppError(405,'허용되지 않는 요청 방식입니다.');
   if(req.headers.origin&&req.headers.origin!==url.origin)throw new AppError(403,'이 앱의 화면에서 요청해 주세요.');
   if(!['/api/check','/api/reply','/api/review'].includes(url.pathname))throw new AppError(404,'요청한 기능이 없습니다.');
   if(!(req.headers['content-type']||'').startsWith('application/json'))throw new AppError(415,'JSON 요청만 지원합니다.');
   const data=await readJSON(req);
   if(!data||typeof data!=='object'||typeof data.apiKey!=='string')throw new AppError(400,'API 키를 입력해 주세요.');
   const builtin=!data.apiKey.trim()&&data.provider===BUILTIN&&!!builtinKey;
   if(!builtin&&!data.apiKey.trim())throw new AppError(400,'API 키를 입력해 주세요.');
   let connection={provider:data.provider,apiKey:data.apiKey,model:data.model},ask=ai;
   if(builtin){
    if(!req.headers.origin)throw new AppError(403,'이 앱의 화면에서 요청해 주세요.');
    if(!allowed(addressOf(req)))throw new AppError(429,'기본으로 연결된 AI에 요청이 한꺼번에 몰렸어요. 입력한 문장은 유지됩니다. 잠시 뒤 다시 보내거나 설정에서 내 API 키를 넣어 주세요.');
    connection={provider:BUILTIN,apiKey:builtinKey,model:defaults[BUILTIN]};
    // 키·권한·결제 문제는 화면의 사용자가 고칠 수 없으므로 할 수 있는 일을 알려 줍니다.
    ask=async request=>{try{return await ai(request);}catch(error){if(error instanceof AppError&&(error.quota||[400,401,402,403,404].includes(error.status)))throw new AppError(503,cannotUse);if(error instanceof AppError&&error.status===429)throw new AppError(429,'지금 AI에 요청이 몰렸어요. 입력한 문장은 유지됩니다. 잠시 뒤 다시 보내 주세요.');throw error;}};
   }
   let result;
   if(url.pathname==='/api/check'){
    const d=await ask({...connection,system:'Return only the JSON object {"ok":true}.',input:'Connection test.'});
    if(d.ok!==true)throw new AppError(502,'연결은 되었지만 테스트 응답 형식이 맞지 않습니다.');result={ok:true};
   }else{
    const ctx=prepareContext(data.session),isReview=url.pathname==='/api/review';
    const prompt=isReview?reviewPrompt(ctx):rolePrompt(ctx);
    const d=await ask({...connection,...prompt});
    result=isReview?validateReview(d):validateReply(d,ctx);
   }
   send(res,200,result);
  }catch(error){sendError(res,error);}
 };
}
