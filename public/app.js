// 다시, 대화: 상태와 동작. 화면 글은 views/*.js가 만들고, 여기서는 누르면 바로 일어나게 합니다(확인 대신 되돌리기).
import {scenarios,phases,roleName} from './scenarios.js';
import {questionOptions} from './questions.js';
import {preStepFor,markIntroductionSent} from './premeeting.js';
import {canAdvance,transition,opening,demoReply,localReview,exportText} from './engine.js';
import {rememberWorkspace,restoreWorkspace,storedSession,phaseReadiness} from './workspace.js';
import {canRetry,retryLastTurn} from './retry.js';
import {sceneAt} from './replay.js';
import {createSounds} from './sounds.js';
import {startSession,defaultOutcome,worthKeeping,upsertRecord,remainingChecks} from './flow.js';
import {getStage,readStagePreference,writeStagePreference,stageMode,onStageNotice,onStageMode,currentStage,preloadStage,warmStage,warmStageWhenIdle} from './stage/index.js';
import {VERSION} from './version.js';
import {navigate,flyFrom,popIn,fadeUp,ghostTo,bump,glow,stagger} from './motion.js';
import {e} from './views/ui.js';
import {homeView,caseDialog} from './views/home.js';
import {roomView,stageTools,checksSection,notesPanel,suggestionsPanel} from './views/room.js';
import {reviewView} from './views/review.js';
import {appBar,historyView,helpView,settingsSheet,aiSection} from './views/pages.js';

const sounds=createSounds();
const $=s=>document.querySelector(s);
const defaults={upstage:'solar-pro4',anthropic:'claude-sonnet-4-6',gemini:'gemini-3.8-flash',openai:'gpt-5.4-mini'};
const providers={upstage:'업스테이지',anthropic:'Claude',gemini:'Gemini',openai:'ChatGPT · OpenAI'};
const storageKey='dasi.sessions.v1';
// 기록은 저장할 때마다 새로 읽습니다(두 탭에서 열어도 서로의 기록을 지우지 않게).
function readRecords(){try{const v=JSON.parse(localStorage.getItem(storageKey)||'[]');return Array.isArray(v)?v.filter(x=>x&&scenarios.some(c=>c.id===x.scenarioId)&&Array.isArray(x.messages)&&x.checks&&x.agreement).slice(0,20):[];}catch{return null;}}
let saved=readRecords()||[];
const state={view:'home',query:'',grade:'전체',category:'전체',difficulty:'전체',session:null,draft:'',page:0,busy:false,error:'',review:null,mode:'demo',provider:'upstage',model:defaults.upstage,apiKey:'',builtin:false,tts:false,textSize:'normal',notesTab:'checks',replay:null,replayState:'',replayText:''};
// 글자 크기(보통·크게·아주 크게): 고른 적이 있으면 그 값, 없으면 PC와 태블릿은 크게, 휴대전화는 보통(연습실의 말풍선은 그래도 20px 안팎).
// 예전 설정(dasi.large-text: true/false)을 고른 적이 있으면 그 뜻을 이어받습니다.
const TEXT_SIZES=['normal','large','xlarge'];
const sizeDefault=()=>matchMedia('(min-width: 720px) and (min-height: 560px)').matches?'large':'normal';
try{const v=localStorage.getItem('dasi.text-size'),old=localStorage.getItem('dasi.large-text');state.textSize=TEXT_SIZES.includes(v)?v:old==null?sizeDefault():old==='true'?'large':'normal';}catch{state.textSize=sizeDefault();}
let known={id:'',at:'',sig:''};   // 이 창이 마지막으로 읽거나 쓴 기록. 다른 창이 그 뒤에 고쳤는지 알아봅니다.
let saveState='ok',saveTimer=0,toastTimer=0,lastDeleted=null;
let flySource=null,pressedSuggestion=null,savePulseAt=0;
let tipSeen=false;try{tipSeen=localStorage.getItem('dasi.tip.room')==='1';}catch{}
let recognition=null,recording=false,interim='',micBase='',micFinal='',speechInfo='';
let abortController=null,keyChecking=false,stage=null;
const scenario=()=>scenarios.find(c=>c.id===state.session?.scenarioId);
const reduced=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
const isPhone=()=>matchMedia('(max-width: 719px)').matches;
// 좁거나 낮은 화면에서는 답이 오면 내 말을 접습니다(두 사람이 답하는 자리에서는 조금 더 일찍).
const NARROW=matchMedia('(max-width: 899px), (max-height: 540px)'),LOW=matchMedia('(max-height: 800px)');
const isCompact=()=>NARROW.matches||state.session?.target==='all'&&LOW.matches;
let shownCompact=false,composing=false;
const options=()=>questionOptions(state.session,scenario());
const inRoom=()=>state.view==='room'&&state.session&&!state.session.finished;
// 키를 넣었거나, 앱 서버에 기본 업스테이지 키가 있으면 AI를 쓸 수 있습니다.
const aiReady=()=>!!state.apiKey||(state.builtin&&state.provider==='upstage');
const connected=()=>state.mode==='ai'&&aiReady();

function notify(text,{undo=''}={}){
 const t=$('#toast');t.replaceChildren();const span=document.createElement('span');span.textContent=text;t.append(span);
 if(undo){const b=document.createElement('button');b.type='button';b.className='link';b.dataset.action=undo;b.textContent='되돌리기';t.append(b);
  // 되돌릴 수 있는 남은 시간을 줄어드는 막대로 보여 줍니다
  const bar=document.createElement('i');bar.className='toast-timer';bar.setAttribute('aria-hidden','true');bar.style.animationDuration='7000ms';t.append(bar);}
 t.classList.remove('show');void t.offsetWidth;t.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.classList.remove('show'),undo?7000:3200);
}

// ── 그리기 ───────────────────────────────────────────────
let shownKey='',shownMessages=0;
function render(){
 const s=state.session;
 if(s)rememberWorkspace(s,{draft:state.draft,inputMode:'write',selectedChoice:null,choicePage:state.page});
 const focused=document.activeElement?.id,sel=document.activeElement?.selectionStart;
 const keep={};document.querySelectorAll('[data-keep-scroll]').forEach(el=>{if(el.id)keep[el.id]={top:el.scrollTop,left:el.scrollLeft,key:el.dataset.keepScroll};});
 const old=$('#transcript'),oldTop=old?.scrollTop||0,oldRoom=old?.clientHeight||0;
 const root=document.documentElement;
 root.dataset.textSize=state.textSize;
 root.dataset.view=inRoom()?'room':state.view==='room'&&s?'review':state.view;
 const key=[root.dataset.view,s?.id,s?.phase,s?.target].join(':');
 let html;
 if(inRoom()){const c=scenario();html=roomView(s,c,state,{options:options(),recording,interim,speechInfo,threeD:(currentStage()?.mode||stageMode())==='3d',saveState,connected:connected(),compact:shownCompact=isCompact(),tip:!tipSeen&&!s.messages.some(m=>m.kind==='teacher')});}
 else{
  const bar=appBar(state.view==='room'?'':state.view,{records:saved.length,connected:connected()});
  if(state.view==='room'&&s){const c=scenario();html=bar+reviewView(s,c,state,{replayScene:state.replay?sceneAt(s,state.replay.index):null});}
  else if(state.view==='history')html=bar+historyView(saved);
  else if(state.view==='help')html=bar+helpView(VERSION);
  else{const live=s&&!s.finished?s:null,cont=live||saved.find(x=>!x.finished);html=bar+homeView(state,{continuing:cont,continuingCase:scenarios.find(c=>c.id===cont?.scenarioId),continuingLive:!!live});}
 }
 $('#app').innerHTML=`<div class="frame">${html}</div>`;
 if(focused){const el=document.getElementById(focused);if(el&&!el.disabled){el.focus({preventScroll:true});if(typeof sel==='number'&&el.setSelectionRange)try{el.setSelectionRange(sel,sel);}catch{}}}
 const sameScreen=key===shownKey;
 if(sameScreen)for(const [id,v] of Object.entries(keep)){const el=document.getElementById(id);if(el&&el.dataset.keepScroll===v.key){el.scrollTop=v.top;el.scrollLeft=v.left;}}
 const t=$('#transcript');if(t){const count=t.querySelectorAll('.msg').length;if(!sameScreen||count!==shownMessages||state.busy||state.error||t.clientHeight!==oldRoom)showLatest(t);else t.scrollTop=oldTop;markCut(t);
  // 새 말: 내 말은 누른 제안(입력칸) 자리에서 날아오고, 답은 그 사람 쪽에서 차례로 튀어나옵니다
  if(sameScreen&&count>shownMessages){let k=0;for(const el of [...t.querySelectorAll('.msg')].slice(shownMessages)){if(el.classList.contains('teacher')){flyFrom(flySource,el.querySelector('.bubble'));flySource=null;}else if(el.classList.contains('participant'))popIn(el,k++);else fadeUp(el);}}
  shownMessages=count;}
 if(!sameScreen&&!reduced()&&typeof document.startViewTransition!=='function')$('#main')?.animate([{opacity:0},{opacity:1}],{duration:200,easing:'ease-out'});
 if(!sameScreen&&root.dataset.view==='home')stagger(document.querySelectorAll('.case'));
 shownKey=key;
 sizeDraft();syncStage();syncDialog();holdBack();
}
// 방금 나눈 말이 다 보이게 맨 아래로. 답이 칸보다 길면 답의 첫 줄부터 보이게 합니다.
// 위나 아래가 잘려 있으면 그쪽 가장자리를 흐려 더 있음을 알립니다.
const markCut=t=>{t.classList.toggle('cut',t.scrollTop>2);t.classList.toggle('more',t.scrollTop+t.clientHeight<t.scrollHeight-24);};
function showLatest(t){
 t.scrollTop=t.scrollHeight;
 const lines=[...t.querySelectorAll('.msg')],ask=lines.findLastIndex(m=>m.classList.contains('teacher')),reply=lines.slice(ask+1).find(m=>m.classList.contains('participant'));
 if(reply){const over=t.getBoundingClientRect().top-reply.getBoundingClientRect().top;if(over>0)t.scrollTop-=over+4;}
}
function sizeDraft(){const d=$('#draft');if(!d)return;d.style.height='auto';d.style.height=Math.min(d.scrollHeight+2,isPhone()?96:132)+'px';}

// ── 무대 ───────────────────────────────────────────────
onStageNotice(text=>notify(text));
// 3D는 나중에 준비가 끝나므로, 무대가 실제로 바뀐 때에 '3D로/그림으로' 단추의 이름을 맞춥니다(초점은 그대로).
onStageMode(kind=>{const b=$('.stage-tools [data-action="stage-mode"]');if(!b)return;const t=document.createElement('div');t.innerHTML=stageTools(state,kind==='3d');const n=t.querySelector('[data-action="stage-mode"]');b.innerHTML=n.innerHTML;b.setAttribute('aria-label',n.getAttribute('aria-label'));});
function castMoods(){const out={};for(const m of state.session?.messages||[])if(m.kind==='participant'&&m.phase===state.session.phase)out[m.speaker]={mood:m.mood,risk:m.risk};return out;}
function syncStage(){
 const s=state.session,slot=$('#stage-slot');
 if(slot&&inRoom()){stage=getStage();stage.attach(slot);stage.setCast({scenario:scenario(),phase:s.phase,target:s.target,moods:castMoods(),sessionId:s.id+':'+(s.retries?.length||0)});stage.onPick(pickTarget);stage.setPickable(['main','post'].includes(s.phase)&&!state.busy&&!recording);return;}
 stage?.setPickable(false);
 const rs=$('#replay-slot');if(rs&&state.replay){stage=getStage();stage.attach(rs);return;}
 stage?.detach();
}
// 단계가 바뀌면 무대 위에 단계 이름이 잠깐 떴다 사라집니다.
function chapter(index){
 const frame=$('.stage-frame');if(!frame||reduced())return;
 const el=document.createElement('div');el.className='phase-chapter';el.setAttribute('aria-hidden','true');
 const num=document.createElement('span');num.textContent=String(index);const name=document.createElement('strong');name.textContent=Object.values(phases)[index];
 el.append(num,name);frame.append(el);setTimeout(()=>el.remove(),2400);
}

// 뒤로 가기(휴대전화의 단추, 브라우저의 화살표): 앱 밖으로 나가지 않고 팝업을 닫거나 첫 화면으로 돌아옵니다.
// 첫 화면이 아니거나 팝업이 열려 있는 동안만 자리 하나를 끼워 둡니다.
const inside=()=>state.view!=='home'||$('#modal').open;
function holdBack(){if(inside()&&!history.state?.dasi)history.pushState({dasi:1},'');}
addEventListener('popstate',()=>{if(!inside())return;if($('#modal').open){closeDialog();setTimeout(holdBack);}else if(state.busy)holdBack();else go('home');});
// '본문으로 이동'은 주소를 바꾸지 않고 초점만 옮깁니다(주소가 바뀌면 뒤로 가기로 읽혀 연습실에서 나가집니다).
$('.skip')?.addEventListener('click',e=>{e.preventDefault();$('#main')?.focus();});

// ── 저장(자동) ───────────────────────────────────────────
// 이 창에서 바뀐 것이 있는지 보는 표시(보고 있는 사람이나 쪽 번호가 아니라 연습의 내용)
const signature=s=>JSON.stringify([s.phase,s.messages.length,s.messages.at(-1)?.text||'',s.checks,s.agreement,s.reflection||'',!!s.finished,s.outcome||'',s.retries?.length||0,Object.entries(s.workspace?.drafts||{}).filter(([,v])=>v.trim()),(state.review||s.savedReview)?.summary||'']);
const remember=(s,at)=>{known={id:s.id,at:at||'',sig:signature(s)};};
// 다른 창에서 이어 간 연습은, 이 창에서 바꾼 것이 없으면 그 내용으로 맞춥니다.
function syncFromOther(){
 const s=state.session;if(!s||state.busy||recording||known.id!==s.id)return;
 rememberWorkspace(s,{draft:state.draft,inputMode:'write',selectedChoice:null,choicePage:state.page});if(signature(s)!==known.sig)return;
 const r=saved.find(x=>x.id===s.id);if(!r||r.savedAt===known.at)return;
 stopSpeech();endReplay();state.session=JSON.parse(JSON.stringify(r));state.review=r.savedReview||null;const w=restoreWorkspace(state.session,scenario());state.draft=w.draft;state.page=w.choicePage;state.error='';remember(state.session,r.savedAt);if(state.view==='room')render();
}
function persist(){
 clearTimeout(saveTimer);saveTimer=0;const s=state.session;if(!s)return;
 rememberWorkspace(s,{draft:state.draft,inputMode:'write',selectedChoice:null,choicePage:state.page});
 if(!worthKeeping(s)&&!saved.some(x=>x.id===s.id))return;
 const disk=readRecords(),base=!disk?saved:saveState==='failed'?[...saved,...disk.filter(d=>!saved.some(x=>x.id===d.id))]:disk;
 if(disk&&known.id===s.id){
  const at=disk.findIndex(x=>x.id===s.id),theirs=disk[at];
  // 이 창에서 바꾼 것이 없으면 다른 창의 새 내용이나 지운 것을 되돌리지 않습니다. 보고 있던 사람·제안 쪽만 그 자리에 적습니다.
  if(signature(s)===known.sig){
   if(theirs?.savedAt===known.at)try{const next=disk.map((x,i)=>i===at?{...storedSession(s,state.review),savedAt:known.at}:x);localStorage.setItem(storageKey,JSON.stringify(next));saved=next;}catch{}
   return;
  }
  if(theirs&&theirs.savedAt!==known.at){s.id=crypto.randomUUID();notify('다른 창에서 이어 간 연습이라 따로 저장했어요.');}
 }
 const next=upsertRecord(base,s,state.review);
 try{localStorage.setItem(storageKey,JSON.stringify(next));saved=next;remember(s,next[0].savedAt);setSaveState('ok');if(performance.now()-savePulseAt>1500){savePulseAt=performance.now();requestAnimationFrame(()=>bump($('.save-state .icon'),1.4));}}catch{saved=next;setSaveState('failed');}
}
function persistSoon(){clearTimeout(saveTimer);saveTimer=setTimeout(persist,450);}
function setSaveState(v){if(v===saveState)return;saveState=v;const el=$('.save-state');if(el){el.classList.toggle('failed',v==='failed');el.textContent=v==='failed'?'저장 공간을 쓸 수 없어요':'자동 저장';}if(v==='failed')notify('이 브라우저에 저장할 수 없어요. 회고에서 내려받기를 이용해 주세요.');}
function writeRecords(next){try{localStorage.setItem(storageKey,JSON.stringify(next));saved=next;return true;}catch{notify('기록을 바꾸지 못했어요. 브라우저 저장소를 확인해 주세요.');return false;}}

// ── 이동 ───────────────────────────────────────────────
// 화면 순서: 사례 < 기록 < 도움말 < 연습실·회고 — 앞으로 가면 왼쪽으로, 돌아가면 오른쪽으로 미끄러집니다
const ORDER={home:0,history:1,help:2,room:3};
function go(view){
 if(state.busy)return;
 const from=document.documentElement.dataset.view,dir=(ORDER[view]??0)>=(ORDER[from==='review'?'room':from]??0)?'forward':'back';
 navigate(dir,()=>{persist();stopSpeech();endReplay();state.view=view;state.error='';render();$('#main')?.focus({preventScroll:true});});
}
function start(id,variant='cooperative'){
 const c=scenarios.find(x=>x.id===id);if(!c||state.busy)return;
 preloadStage();   // 화면이 바뀌는 동안 3D 파일을 받기 시작
 navigate('forward',()=>startNow(c,variant));
}
function startNow(c,variant){
 persist();stopSpeech();endReplay();
 state.session=startSession(c,variant);state.draft='';state.page=0;state.error='';speechInfo='';state.review=null;state.view='room';
 greetTarget();render();$('#main')?.focus({preventScroll:true});
}
function open(record){
 if(!record||state.busy)return;preloadStage();navigate('forward',()=>openNow(record));
}
function openNow(record){
 persist();stopSpeech();endReplay();
 state.session=JSON.parse(JSON.stringify(record));state.review=state.session.savedReview||null;
 const w=restoreWorkspace(state.session,scenario());state.draft=w.draft;state.page=w.choicePage;state.error='';speechInfo='';state.view='room';remember(state.session,record.savedAt);
 if(state.session.phase==='intake'){state.session.phase='pre';state.session.application={...state.session.application,readAt:state.session.application?.readAt||new Date().toISOString()};greetTarget();}
 render();$('#main')?.focus({preventScroll:true});
}
function greetTarget(){const s=state.session,c=scenario();if(s.phase!=='pre'||s.messages.some(m=>m.phase==='pre'&&m.speaker===s.target))return;s.messages.push({kind:'participant',speaker:s.target,target:s.target,phase:s.phase,text:opening(s,c),source:'scenario'});}
function chooseTarget(value){
 const s=state.session;if(!s||s.target===value)return;
 stopSpeech();rememberWorkspace(s,{draft:state.draft,inputMode:'write',selectedChoice:null,choicePage:state.page});
 s.target=value;speechInfo='';state.draft=s.workspace?.drafts?.[`${s.phase}:${value}`]||'';state.page=0;s.coach=null;state.error='';greetTarget();render();
}
function pickTarget(role){
 const s=state.session;if(!inRoom()||state.busy||recording||keyChecking||$('#modal').open||s.target===role)return;
 const input=document.getElementById('target-'+role);if(!input||input.disabled||input.closest('fieldset:disabled'))return;
 sounds.play('select');chooseTarget(role);notify(`${roleName(scenario(),role)}에게 말을 건네요.`);
}

// ── 말하기 ───────────────────────────────────────────────
function primeVoice(){if(!('speechSynthesis'in window)||typeof SpeechSynthesisUtterance!=='function')return;try{const u=new SpeechSynthesisUtterance(' ');u.volume=0;u.lang='ko-KR';speechSynthesis.speak(u);}catch{}}
async function api(path,body){
 if(!/^[a-zA-Z0-9._:-]{1,100}$/.test(body.model||''))throw new Error('설정에서 모델 이름을 확인해 주세요.');
 abortController=new AbortController();const timeout=setTimeout(()=>abortController?.abort(),65000);
 try{const res=await fetch('api/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:abortController.signal});const d=await res.json().catch(()=>{throw new Error('이 주소에서는 AI 연결을 사용할 수 없어요. 시나리오 체험을 이용하거나 https://dasi-dialogue.vercel.app 에서 AI를 연결해 주세요.');});if(!res.ok)throw new Error(d.error||'요청에 실패했어요.');return d;}
 catch(err){if(err.name==='AbortError')throw new Error('응답을 기다리는 시간이 길어졌어요. 다시 시도해 주세요.');if(err instanceof TypeError)throw new Error('앱 서버에 연결할 수 없어요. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.');throw err;}
 finally{clearTimeout(timeout);abortController=null;}
}
function sessionForAI(s){
 const {scenarioId,phase,variant,target,preSteps,agreement,outcome}=s;
 // 제안 문장과 코치 의견은 화면의 것이지 대화가 아니므로 다시 보내지 않습니다.
 const messages=s.messages.map(({kind,speaker,target,phase,text,preStep,inputMethod})=>({kind,speaker,target,phase,text,preStep,inputMethod}));
 return {scenarioId,phase,variant,target,preSteps,agreement,outcome,messages};
}
async function sendMessage(raw,method){
 const s=state.session,text=String(raw||'').trim();
 if(state.busy||recording||!inRoom()||!text)return;
 if(restoring&&state.mode==='ai'&&!aiReady()){notify('AI에 연결하고 있어요. 잠시만 기다려 주세요.');await restoring;return sendMessage(raw,method);}
 if(state.mode==='ai'&&!aiReady()){openSettings('AI 역할 대화에는 API 키가 필요해요. 키를 넣거나 시나리오 체험으로 바꿔 주세요.');$('#api-key')?.focus();return;}
 if(s.messages.length>154){state.error='이 연습의 대화 한도에 가까워졌어요. 마치기를 눌러 회고해 주세요.';render();return;}
 if(state.tts)primeVoice();sounds.play('send');state.error='';speechInfo='';
 const preStep=s.phase==='pre'?preStepFor(s):undefined;if(preStep)s.preSteps={...s.preSteps,[s.target]:preStep};
 const turn={preStep,kind:'teacher',phase:s.phase,target:s.target,text,inputMethod:method};
 flySource=(method==='choice'?pressedSuggestion:$('#draft'))?.getBoundingClientRect()||null;pressedSuggestion=null;
 s.messages.push(turn);if(method==='write')state.draft='';state.busy=true;if(!tipSeen){tipSeen=true;try{localStorage.setItem('dasi.tip.room','1');}catch{}}render();stage?.teacherSaid(text);stage?.think();
 // 답이 늦으면(6초) 기다리는 말풍선에 한 줄을 더합니다
 const slow=setTimeout(()=>{const el=$('.thinking .who-thinks');if(el&&!el.dataset.slow){el.dataset.slow='1';el.textContent+=' · 조금 더 걸리고 있어요';}},6000);
 try{
  const result=state.mode==='demo'?demoReply(s,scenario(),text):await api('reply',{provider:state.provider,model:state.model,apiKey:state.apiKey,session:sessionForAI(s)});
  for(const m of result.messages)s.messages.push({kind:'participant',phase:s.phase,target:s.target,...m,risk:result.risk,source:state.mode==='ai'?'ai':'scenario'});
  if(result.teacherChoices)s.messages.at(-1).nextQuestions=result.teacherChoices;
  if(!state.tts)sounds.play('reply');s.coach=result;state.page=0;if(preStep==='intro'&&!result.needsIntro)markIntroductionSent(s);
  stage?.speak(result.messages,{tts:state.tts,risk:result.risk});
 }catch(err){stage?.reset();s.messages.splice(s.messages.indexOf(turn),1);if(preStep)s.preSteps={...s.preSteps,[s.target]:preStep};if(method==='write'||!state.draft.trim())state.draft=text;state.error=err.message;}
 finally{
  clearTimeout(slow);state.busy=false;persist();render();
  // 직접 쓴 말이나 오류 뒤에는 입력칸으로, 제안을 누른 뒤에는 제안으로 초점을 둡니다(숫자 키를 이어서 쓰고, 태블릿 자판이 저절로 뜨지 않게).
  if(isPhone())return;
  if(method==='write'||state.error)$('#draft')?.focus({preventScroll:true});else document.querySelector('.sug-say')?.focus({preventScroll:true});
 }
}
function say(id,el){const q=options().find(q=>q.id===id);if(q){pressedSuggestion=el||null;stage?.attend?.();sendMessage(q.text,'choice');}}
function undoTurn(){
 const s=state.session;if(!s||state.busy||recording||!canRetry(s))return;
 stopSpeech();stage?.reset();
 const last=[...document.querySelectorAll('#transcript .msg.teacher .bubble')].at(-1),lastRect=last?.getBoundingClientRect(),lastHtml=last?.outerHTML;
 const turn=retryLastTurn(s);if(!turn)return;
 const keep=!!state.draft.trim();s.coach=null;state.page=0;state.error='';if(!keep)state.draft=turn.text;persist();render();
 ghostTo(lastRect,lastHtml,$('#draft'));
 notify(keep?'방금 말과 답을 지웠어요. 쓰던 글은 그대로 두었어요.':'방금 말과 답을 지웠어요. 고쳐서 다시 보내 보세요.');$('#draft')?.focus({preventScroll:true});
}
function advance(){
 const s=state.session;if(!s||state.busy||!canAdvance(s))return;
 stopSpeech();rememberWorkspace(s,{draft:state.draft,inputMode:'write',selectedChoice:null,choicePage:state.page});
 try{state.session=transition(s);}catch(err){notify(err.message);return;}
 const n=state.session;sounds.play('phase');n.messages.push({kind:'system',phase:n.phase,text:n.phase==='main'?'본모임이에요. 목적과 참여 선택을 다시 확인하고 대화를 시작해 주세요.':scenario().followup});
 state.draft='';state.page=0;state.error='';notesDirty=false;closeDialog();persist();render();
 const at=['pre','main','post'].indexOf(n.phase)+1;requestAnimationFrame(()=>requestAnimationFrame(()=>chapter(at)));bump($('.phase-steps li.now'),1.08);
}
function finish(){
 const s=state.session;if(!s||state.busy)return;
 navigate('forward',()=>finishNow(s));
}
function finishNow(s){
 stopSpeech();rememberWorkspace(s,{draft:state.draft,inputMode:'write',selectedChoice:null,choicePage:state.page});
 s.finished=true;s.outcome=defaultOutcome(s);state.review=null;state.error='';closeDialog();persist();render();$('#main')?.focus({preventScroll:true});
 notify('연습을 마치고 회고로 왔어요.',{undo:'unfinish'});
}
// 마치기 되돌리기: 확인 창 대신, 마친 연습을 그 자리에서 다시 이어 갑니다.
function reopen(){
 const s=state.session;if(!s||!s.finished||state.busy)return;
 navigate('back',()=>reopenNow(s));
}
function reopenNow(s){
 stopSpeech();endReplay();s.finished=false;s.outcome='';state.review=null;state.error='';state.view='room';$('#toast').classList.remove('show');
 persist();render();$('#main')?.focus({preventScroll:true});
}

// ── 음성 입력 ───────────────────────────────────────────────
function stopSpeech(){stage?.interrupt();if(recognition){recognition.onend=null;recognition.abort();recognition=null;}recording=false;interim='';if('speechSynthesis'in window)speechSynthesis.cancel();}
function microphone(){
 sounds.stop();
 if(recording){recognition?.stop();return;}
 const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition;
 if(!Recognition){speechInfo='이 브라우저는 음성 인식을 지원하지 않아요. Chrome에서 열거나 글로 입력해 주세요.';render();return;}
 if(!window.isSecureContext){speechInfo='음성 입력은 localhost 또는 HTTPS 주소에서 사용해 주세요.';render();return;}
 if('speechSynthesis'in window)speechSynthesis.cancel();
 recognition=new Recognition();recognition.lang='ko-KR';recognition.continuous=true;recognition.interimResults=true;micBase=state.draft;micFinal='';interim='';speechInfo='';
 recognition.onresult=event=>{let partial='';for(let i=event.resultIndex;i<event.results.length;i++){if(event.results[i].isFinal)micFinal+=event.results[i][0].transcript+' ';else partial+=event.results[i][0].transcript;}interim=partial;state.draft=(micBase+(micBase&&!/\s$/.test(micBase)?' ':'')+micFinal).slice(0,4000);const d=$('#draft');if(d){d.value=state.draft;sizeDraft();}const st=$('#speech-status');if(st)st.textContent='듣고 있어요… '+partial;};
 recognition.onerror=event=>{const errors={'not-allowed':'마이크 사용이 거부되었어요. 주소창의 사이트 설정에서 마이크를 허용해 주세요.','service-not-allowed':'브라우저의 음성 인식 서비스가 허용되지 않았어요. 글로 입력해 주세요.','audio-capture':'사용할 수 있는 마이크를 찾지 못했어요. 입력 장치를 확인해 주세요.','network':'음성 인식 서비스에 연결하지 못했어요. 네트워크를 확인하거나 글로 입력해 주세요.','no-speech':'목소리를 듣지 못했어요. 마이크를 다시 눌러 말해 주세요.','language-not-supported':'이 브라우저는 한국어 음성 인식을 지원하지 않아요.'};speechInfo=errors[event.error]||'음성 인식이 멈췄어요. 들어온 문장을 확인해 주세요.';};
 recognition.onend=()=>{recording=false;recognition=null;interim='';stage?.listen(false);if(!speechInfo)speechInfo='다 들었어요. 문장을 확인·수정한 뒤 보내 주세요.';persistSoon();render();$('#draft')?.focus();};
 try{recognition.start();recording=true;render();stage?.listen(true);}catch{recording=false;recognition=null;speechInfo='음성 인식을 시작하지 못했어요. 마이크 권한을 확인해 주세요.';render();}
}

// ── 팝업: 사례 · 노트(확인할 것·코치·지난 대화·신청서) · 제안 모두 보기 · 설정 ───────────
// 노트는 앱의 상태를 보여 주므로, 화면을 다시 그릴 때 열려 있으면 같은 자리에서 내용을 바꿉니다(초점과 스크롤은 그대로).
let dialogKind='',notesDirty=false;
const notesHtml=()=>notesPanel(state.session,scenario(),state,{phone:isPhone()});
function openNotes(tab){state.notesTab=tab||'checks';showDialog(notesHtml(),'notes-dialog','notes');$('#notes')?.focus({preventScroll:true});}
function syncDialog(){
 const d=$('#modal');if(!d.open||dialogKind!=='notes')return;
 if(!inRoom()){closeDialog();return;}
 const active=d.contains(document.activeElement)?document.activeElement:null,id=active?.id,sel=active?.selectionStart,top=$('#notes')?.scrollTop||0;
 d.innerHTML=notesHtml();labelDialog(d);
 const body=$('#notes');if(body)body.scrollTop=top;
 const el=id&&document.getElementById(id);if(el){el.focus({preventScroll:true});if(typeof sel==='number'&&el.setSelectionRange)try{el.setSelectionRange(sel,sel);}catch{}}
}
function labelDialog(d){const h=d.querySelector('h2');if(h){h.id='dialog-title';d.setAttribute('aria-labelledby','dialog-title');}}
function showDialog(html,cls='',kind=''){const d=$('#modal');if(recording){stopSpeech();render();}d.className=cls;dialogKind=kind;d.innerHTML=html;labelDialog(d);if(!d.open)d.showModal();d.scrollTop=0;holdBack();}
function closeDialog(){const d=$('#modal');if(d.open)d.close();}
function openSettings(reason=''){if(typeof reason!=='string')reason='';showDialog(settingsSheet(state,{reason,providers,stagePref:readStagePreference(),soundsOn:sounds.enabled,version:VERSION}),'sheet','settings');askBuiltin();}
// 기본 키가 있는지는 설정을 처음 열 때(지난번에 AI를 골랐으면 앱을 열 때) 한 번만 묻습니다(있다·없다만 옵니다).
let builtinAsked=false;
async function askBuiltin(){
 if(builtinAsked)return;builtinAsked=true;
 try{const res=await fetch('api/status',{cache:'no-store',signal:AbortSignal.timeout(4000)}),d=res.ok?await res.json():null;if(d?.builtin===true){state.builtin=true;if(state.mode==='ai')rememberMode();refreshAI();if(!composing)render();}else if(!res.ok&&res.status!==404)builtinAsked=false;}
 catch{builtinAsked=false;}
}
// 고른 대화 방식은 이 브라우저에 남깁니다. 키를 다시 넣어야 하는 연결은 이어 쓸 수 없으니 기본 연결로 고른 AI만 남기고, 키는 남기지 않습니다.
function rememberMode(){try{localStorage.setItem('dasi.mode',state.mode==='ai'&&state.builtin&&state.provider==='upstage'?'ai':'demo');}catch{}}
// 지난번에 AI를 골랐으면 AI로 시작합니다. 연결이 안 되면 조용히 바꾸지 않고 알린 뒤 체험으로 시작하고, 고른 것은 지우지 않습니다.
let restoring=null;
function restoreMode(){
 try{if(localStorage.getItem('dasi.mode')!=='ai')return;}catch{return;}
 state.mode='ai';
 restoring=askBuiltin().then(()=>{restoring=null;if(state.mode!=='ai'||state.provider!=='upstage'||aiReady())return;
  state.mode='demo';refreshAI();if(!composing)render();notify('업스테이지 AI에 연결하지 못해 시나리오 체험으로 시작했어요. 설정에서 다시 고를 수 있어요.');});
}
// AI 칸만 새로 그리고, 적던 글과 초점은 그대로 둡니다.
function refreshAI(){
 const old=$('#ai-set');if(!old)return;
 const at=document.activeElement,focus=old.contains(at)?(at.id?'#'+at.id:at.name?`input[name="${at.name}"][value="${at.value}"]`:''):'';
 old.outerHTML=aiSection(state,providers);if(focus)$('#ai-set '+focus)?.focus();
}
function setToggle(action,on){const b=$(`#modal [data-action="${action}"]`);if(b)b.setAttribute('aria-pressed',String(on));}

// ── 회고: 장면 다시 보기(그 자리의 작은 무대), 인쇄 ───────────
let replayToken=0;
const pause=(ms,alive)=>new Promise(res=>{const end=performance.now()+ms;(function tick(){if(!alive()||performance.now()>=end)return res();setTimeout(tick,Math.min(80,end-performance.now()));})();});
function setReplay(st,text){state.replayState=st;state.replayText=text;const el=$('[data-replay-state]');if(el){el.dataset.replayState=st;el.textContent=text;}}
async function playReplay(index){
 const s=state.session,scene=sceneAt(s,index);if(!scene)return;
 stopSpeech();const my=++replayToken,alive=()=>my===replayToken&&state.replay?.index===index;
 state.replay={index};state.replayState='playing';state.replayText='장면을 다시 보고 있어요.';render();
 const slot=$('#replay-slot');if(!slot)return;
 slot.closest('.mini-stage')?.scrollIntoView({block:'nearest'});
 stage=getStage();stage.attach(slot);stage.setPickable(false);
 stage.setCast({scenario:scenario(),phase:scene.phase,target:scene.target,moods:scene.moods,sessionId:`replay:${s.id}:${index}:${my}`});
 stage.teacherSaid(scene.teacher);
 await pause(Math.min(6500,Math.max(1600,900+Array.from(scene.teacher).length*55)),alive);if(!alive())return;
 stage.think();await pause(700,alive);if(!alive())return;
 if(scene.replies.length)await stage.speak(scene.replies,{tts:state.tts,risk:scene.replies.find(m=>m.risk&&m.risk!=='none')?.risk||'none'});
 if(alive())setReplay('done',scene.replies.length?'다 봤어요. ▶를 다시 누르면 처음부터 봐요.':'이 말 뒤에는 답이 없었어요.');
}
function endReplay(){if(!state.replay)return;replayToken++;state.replay=null;state.replayState='';stopSpeech();if(stage?.element.isConnected&&!$('#stage-slot'))stage.detach();}
function preparePrint(){
 const text=$('#reflection')?.value??state.session?.reflection??'';
 document.querySelectorAll('.print-reflection').forEach(el=>{el.textContent=text.trim()?text:'(적지 않았어요)';});
 for(const a of document.getAnimations()){try{if(a.effect?.getComputedTiming().iterations!==Infinity)a.finish();}catch{}}
}
addEventListener('beforeprint',preparePrint);

// ── 이벤트 ───────────────────────────────────────────────
const actions={
 go:b=>go(b.dataset.view),
 quick:()=>start(scenarios[0].id,'cooperative'),
 case:b=>{const c=scenarios.find(x=>x.id===b.dataset.id);if(!c)return;warmStage(c);showDialog(caseDialog(c),'case-dialog','case');$('#modal .start-option')?.focus({preventScroll:true});},
 // 팝업을 닫고 시작합니다. 사례 카드의 제목이 연습실 제목으로 이어지게(공유 요소 전환)
 start:b=>{const {id,variant}=b.dataset,title=document.querySelector(`.case[data-id="${id}"] .case-title`);closeDialog();if(title)title.style.viewTransitionName='case-hero';start(id,variant);},
 resume:b=>{if(state.session?.id===b.dataset.id&&!state.session.finished){go('room');}else open(saved.find(x=>x.id===b.dataset.id));},
 'open-record':b=>open(saved.find(x=>x.id===b.dataset.id)),
 'delete-record':b=>{saved=readRecords()??saved;const i=saved.findIndex(x=>x.id===b.dataset.id);if(i<0)return;const record=saved[i];if(writeRecords(saved.filter(x=>x.id!==record.id))){lastDeleted={record,i};if(state.session?.id===record.id&&!state.busy)state.session=null;render();notify('기록을 삭제했어요.',{undo:'undo-delete'});}},
 'undo-delete':()=>{if(!lastDeleted)return;const next=[...(readRecords()??saved)];next.splice(Math.min(lastDeleted.i,next.length),0,lastDeleted.record);if(writeRecords(next.slice(0,20))){lastDeleted=null;$('#toast').classList.remove('show');render();}},
 filter:b=>{state[b.dataset.key]=b.dataset.value;render();},
 'clear-filters':()=>{state.query='';state.grade=state.category=state.difficulty='전체';render();$('#search')?.focus({preventScroll:true});},
 say:b=>{const id=b.dataset.id;if($('#modal').open){const from=b.getBoundingClientRect();closeDialog();say(id,{getBoundingClientRect:()=>from});}else say(id,b);},
 'dismiss-tip':()=>{tipSeen=true;try{localStorage.setItem('dasi.tip.room','1');}catch{}$('#transcript .first-tip')?.remove();},
 'edit-suggestion':b=>{const q=options().find(q=>q.id===b.dataset.id);if(!q)return;state.draft=q.text;render();const d=$('#draft');d?.focus();d?.setSelectionRange(d.value.length,d.value.length);persistSoon();},
 more:()=>{const n=Math.ceil(options().length/4);state.page=(state.page+1)%Math.max(1,n);render();},
 undo:undoTurn,
 mic:microphone,
 notes:b=>openNotes(b.dataset.tab),
 'note-tab':b=>{state.notesTab=b.dataset.tab;syncDialog();const n=$('#notes');if(n)n.scrollTop=0;$('#tab-'+state.notesTab)?.focus({preventScroll:true});},
 suggestions:()=>{const list=options();if(list.length)showDialog(suggestionsPanel(state.session,scenario(),list),'pick-dialog','suggestions');},
 advance,
 finish,
 'coach-question':()=>{state.draft=state.session.coach?.coaching?.nextQuestion||'';closeDialog();render();$('#draft')?.focus();persistSoon();},
 settings:openSettings,
 close:closeDialog,
 'stage-mode':()=>{const next=(stage?.mode||stageMode())==='3d'?'off':'on';writeStagePreference(next);render();notify(next==='off'?'그림 무대로 바꿨어요. 설정에서 언제든 3D를 켤 수 있어요.':'3D 장면을 켰어요.');},
 'tts-toggle':()=>{state.tts=!state.tts;if(state.tts)primeVoice();else if('speechSynthesis'in window)speechSynthesis.cancel();setToggle('tts-toggle',state.tts);render();notify(state.tts?'답을 목소리로 들려 드려요.':'목소리를 껐어요. 자막으로 보여 드려요.');},
 'sound-toggle':()=>{sounds.setEnabled(!sounds.enabled);setToggle('sound-toggle',sounds.enabled);if(sounds.enabled)sounds.play('select');},
 'forget-key':()=>{state.apiKey='';const k=$('#api-key');if(k)k.value='';$('#connection-status').textContent='메모리의 API 키를 지웠어요.';render();},
 'check-key':async b=>{const status=$('#connection-status'),apiKey=$('#api-key').value.trim();if(!apiKey&&!aiReady()){status.textContent='API 키를 먼저 넣어 주세요.';return;}keyChecking=true;b.disabled=true;status.textContent='짧은 요청으로 연결을 확인하는 중…';try{await api('check',{provider:state.provider,model:state.model,apiKey});status.textContent='연결을 확인했어요. 바로 쓸 수 있어요.';}catch(err){status.textContent=err.message;}finally{keyChecking=false;b.disabled=false;}},
 outcome:b=>{state.session.outcome=b.dataset.value;persist();render();},
 again:()=>start(state.session.scenarioId,state.session.variant),
 unfinish:reopen,
 reopen,
 print:()=>{preparePrint();window.print();},
 export:()=>{const s=state.session,c=scenario(),blob=new Blob([exportText(s,c,state.review||s.savedReview||localReview(s,c))],{type:'text/markdown;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`다시대화-${s.scenarioId}-${new Date().toLocaleDateString('sv-SE')}.md`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);},
 'ai-review':async()=>{if(restoring)await restoring;if(state.mode!=='ai'||!aiReady()){openSettings('AI를 연결한 뒤 심층 회고를 요청해 주세요.');return;}state.busy=true;state.error='';render();try{state.review=await api('review',{provider:state.provider,model:state.model,apiKey:state.apiKey,session:sessionForAI(state.session)});}catch(err){state.error=err.message;}finally{state.busy=false;persist();render();}},
 replay:b=>playReplay(Number(b.dataset.index))
};
const ALWAYS=new Set(['close','sound-toggle','tts-toggle','settings','notes','note-tab','check-key','forget-key']);
// 두 번 누르기(더블클릭)의 두 번째 누름은 무시합니다. 첫 누름으로 화면이 바뀐 뒤 새 단추를 잘못 누르지 않게.
const ONCE=new Set(['say','start','case','quick','resume','open-record','delete-record','undo-delete','finish','advance','undo','again','unfinish','reopen','more','edit-suggestion','go']);
document.addEventListener('click',event=>{
 const b=event.target.closest('[data-action]');if(!b||b.disabled)return;
 const a=b.dataset.action,fn=actions[a];if(!fn)return;
 event.preventDefault();
 if(event.detail>1&&ONCE.has(a))return;
 if((state.busy||keyChecking)&&!ALWAYS.has(a)){notify(keyChecking?'연결을 확인하고 있어요. 잠시만 기다려 주세요.':'답을 기다리고 있어요. 잠시만 기다려 주세요.');return;}
 fn(b);
});
document.addEventListener('submit',event=>{event.preventDefault();if(event.target.id==='compose')sendMessage(state.draft,'write');});
document.addEventListener('input',event=>{
 const t=event.target;
 if(t.id==='search'){state.query=t.value;render();return;}
 if(t.id==='draft'){state.draft=t.value;const send=$('#send');if(send)send.disabled=state.busy||recording||!t.value.trim();sizeDraft();stage?.attend?.();persistSoon();return;}
 if(t.dataset.agreement){state.session.agreement[t.dataset.agreement]=t.value;notesDirty=true;refreshChecks();persistSoon();return;}
 if(t.id==='reflection'){state.session.reflection=t.value;persistSoon();return;}
 if(t.id==='model'){const v=t.value.trim();if(/^[a-zA-Z0-9._:-]{1,100}$/.test(v)){state.model=v;$('#connection-status').textContent='';}else $('#connection-status').textContent='모델 이름을 확인해 주세요(영문·숫자·.-_:).';return;}
 if(t.id==='api-key'){state.apiKey=t.value.trim();render();return;}
});
document.addEventListener('change',event=>{
 const t=event.target;
 if(t.name==='target'){chooseTarget(t.value);return;}
 if(t.dataset.check){const was=canAdvance(state.session);state.session.checks[t.dataset.check]=t.checked;persist();render();
  if(t.checked)bump($('#check-'+t.dataset.check)?.closest('.check'));if(!was&&canAdvance(state.session)){const b=$('#notes [data-action="advance"]');b?.scrollIntoView({block:'nearest'});glow(b);}return;}
 if(t.name==='mode'){state.mode=t.value;state.error='';rememberMode();$('#modal .ai-fields')?.classList.toggle('muted',t.value!=='ai');render();return;}
 if(t.id==='provider'){state.provider=t.value;state.model=defaults[t.value];state.apiKey='';rememberMode();refreshAI();render();return;}
 if(t.name==='text-size'){state.textSize=TEXT_SIZES.includes(t.value)?t.value:'normal';try{localStorage.setItem('dasi.text-size',state.textSize);}catch{}render();return;}
 if(t.name==='stage-pref'){writeStagePreference(t.value);render();}
});
// 본모임의 합의 기록을 적는 동안 확인 줄과 다음 단계 단추만 바꿉니다(쓰던 칸은 그대로).
function refreshChecks(){
 const s=state.session,c=scenario(),el=$('#notes .checks-note');if(el)el.outerHTML=checksSection(s,c,state);
 const left=remainingChecks(s,c),total=phaseReadiness(s,c).items.length;
 const count=$('.tool-checks .count');if(count)count.textContent=`${total-left}/${total}`;
 for(const host of document.querySelectorAll('.notes-toggle,#tab-checks')){let badge=host.querySelector('.badge');
  if(left&&!badge){badge=document.createElement('span');badge.className='badge';host.append(badge);}
  if(badge){if(left)badge.textContent=String(left);else badge.remove();}}
 $('.notes-toggle')?.setAttribute('aria-label',`노트 열기 — 확인할 것 ${left}개`);
}
// 키보드: 입력칸에서 Enter는 보내기, Shift+Enter는 줄바꿈. 입력칸 밖에서 1–4는 그 제안을 바로 보냅니다.
const writing=t=>t?.closest?.('input:not([type=radio]),textarea,select,[contenteditable]:not([contenteditable="false"]),dialog');
document.addEventListener('keydown',event=>{
 // 단추에서 Enter를 누르고 있어도 한 번만 누른 것으로 봅니다(초점이 옮겨 간 새 단추가 이어서 눌리지 않게).
 if(event.key==='Enter'&&event.repeat&&event.target.closest?.('button,[data-action]')){event.preventDefault();return;}
 // 노트 갈피: 좌우 화살표로 옮겨 다닙니다
 const tab=event.target.closest?.('[role="tab"]');
 if(tab&&['ArrowLeft','ArrowRight'].includes(event.key)){event.preventDefault();const tabs=[...tab.parentElement.children],to=tabs[(tabs.indexOf(tab)+(event.key==='ArrowRight'?1:tabs.length-1))%tabs.length];actions['note-tab'](to);return;}
 // 입력칸 Enter: Shift·Ctrl·Alt·Meta와 함께면 줄바꿈 등 브라우저에 맡기고, 그 밖에는 기본 동작을 막은 뒤
 // 한글(IME) 조합 중이면 글자 확정만 하고 보내지 않습니다(isComposing·keyCode 229). 누르고 있는 반복도 보내지 않습니다.
 if(event.target.id==='draft'&&event.key==='Enter'){if(event.shiftKey||event.ctrlKey||event.metaKey||event.altKey)return;event.preventDefault();if(event.isComposing||event.keyCode===229||event.repeat)return;sendMessage(state.draft,'write');return;}
 if(event.defaultPrevented||event.isComposing||event.ctrlKey||event.metaKey||event.altKey||event.repeat)return;
 if(!inRoom()||state.busy||recording||$('#modal').open||writing(event.target))return;
 if(/^[1-4]$/.test(event.key)){const b=document.querySelectorAll('.sug-say')[Number(event.key)-1];if(b&&!b.disabled){event.preventDefault();say(b.dataset.id);}}
});
document.addEventListener('scroll',event=>{if(event.target.id==='transcript')markCut(event.target);},{capture:true,passive:true});
$('#modal').addEventListener('close',()=>{
 if($('#modal').open)return;   // 닫자마자 다른 팝업을 연 경우(제안 → 설정)에는 새 내용을 지우지 않습니다
 if(keyChecking)abortController?.abort();   // 설정을 닫으면 연결 확인도 그만둡니다
 const d=$('#modal'),kind=dialogKind;d.innerHTML='';d.className='';dialogKind='';
 if(kind==='settings'&&(!document.activeElement||document.activeElement===document.body))$('#open-settings')?.focus({preventScroll:true});
 // 합의 기록을 적는 동안 바뀐 확인 수·다음 단계 단추를 연습실에도 보여 줍니다. 초점은 노트를 연 단추로 돌려줍니다.
 if(kind==='notes'&&inRoom()){if(notesDirty&&!state.busy)render();notesDirty=false;if(document.activeElement===document.body)[...document.querySelectorAll('.room [data-action="notes"]')].find(b=>b.offsetParent&&(b.dataset.tab===state.notesTab||b.classList.contains('notes-toggle')))?.focus({preventScroll:true});}
});
const outsideDialog=event=>{const d=event.currentTarget,r=d.getBoundingClientRect();return event.target===d&&(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom);};
let backdropPress=false;
$('#modal').addEventListener('pointerdown',event=>{backdropPress=outsideDialog(event);});
$('#modal').addEventListener('click',event=>{if(backdropPress&&event.detail<2&&outsideDialog(event))closeDialog();backdropPress=false;}); // 카드를 두 번 눌러 연 경우 둘째 누름으로 닫히지 않게
matchMedia('(max-width: 719px)').addEventListener('change',()=>{if(inRoom())render();});
// 태블릿을 돌리거나 창 크기를 바꾸면 바로 배치를 맞춥니다. 한글을 조합하는 중이면 글자가 깨지지 않게 조합이 끝난 뒤에 합니다.
const refit=()=>{if(!composing&&inRoom()&&isCompact()!==shownCompact)render();};
for(const q of [NARROW,LOW])q.addEventListener('change',refit);
document.addEventListener('compositionstart',()=>{composing=true;});
document.addEventListener('compositionend',()=>{composing=false;setTimeout(refit);});
addEventListener('storage',event=>{if(event.key!==storageKey)return;const fresh=readRecords();if(!fresh)return;saved=fresh;syncFromOther();if(['home','history'].includes(state.view))render();});
addEventListener('pagehide',()=>{persist();sounds.stop();stopSpeech();state.apiKey='';abortController?.abort();});
restoreMode();
render();
warmStageWhenIdle(scenarios[0]);
