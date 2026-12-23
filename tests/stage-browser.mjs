// 3D 대화 장면 검사. 서버를 켠 뒤 실행합니다: npm start, 그다음 node tests/stage-browser.mjs
// PLAYWRIGHT_MODULE로 Playwright 경로를, PW_CHANNEL로 브라우저 채널(예: chrome)을 바꿀 수 있습니다.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
let pw;try{pw=await import(process.env.PLAYWRIGHT_MODULE||'playwright');}catch{pw=require('/opt/node-tools/node_modules/playwright');}
const chromium=pw.chromium||pw.default.chromium;
const base=process.env.TEST_URL||'http://127.0.0.1:3210';
const launch=()=>chromium.launch({headless:true,...(process.env.PW_CHANNEL?{channel:process.env.PW_CHANNEL}:{})});
let browser=await launch();
const results=[];
const only=(process.env.STAGE_ONLY||'').split(',').filter(Boolean),run=name=>!only.length||only.includes(name),quick=process.env.STAGE_QUICK==='1';
await mkdir('.test-artifacts',{recursive:true});

async function labPage(query,{width=960,height=600,scale=2}={}){
 const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:scale,locale:'ko-KR'});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 await page.goto(`${base}/stage-lab.html?${query}`);
 await page.waitForFunction(()=>window.__lab?.ready===true||window.__lab?.error,null,{timeout:60000});
 const failure=await page.evaluate(()=>window.__lab.error||'');assert.equal(failure,'',`lab failed: ${failure}`);
 return {page,errors};
}
// 캔버스 가운데를 잘라 밝기 표준편차를 잽니다. 빈 화면이면 0에 가깝습니다.
const centerDeviation=page=>page.evaluate(()=>{
 const src=document.querySelector('#stage canvas'),c=document.createElement('canvas');c.width=200;c.height=200;
 const g=c.getContext('2d');g.drawImage(src,src.width/2-src.width/6,src.height/2-src.height/4,src.width/3,src.height/2,0,0,200,200);
 const d=g.getImageData(0,0,200,200).data;let sum=0,sq=0,n=0;for(let i=0;i<d.length;i+=4){const l=.2126*d[i]+.7152*d[i+1]+.0722*d[i+2];sum+=l;sq+=l*l;n++;}
 const mean=sum/n;return Math.sqrt(sq/n-mean*mean);
});

try{
 // 1. 캐릭터 한 명이 실제로 그려지는지, 생김새·감정별 사진
 if(run('looks'))for(const look of quick?['elementary-a','guardian']:['elementary-a','elementary-b','middle-a','middle-b','high-a','high-b','guardian']){
  // 소프트웨어 GPU(SwiftShader)는 큰 화면을 여러 장 그리면 메모리가 쌓이므로 생김새마다 브라우저를 새로 엽니다.
  await browser.close();browser=await launch();
  for(const mood of quick?['defensive']:['calm','defensive','anxious','open']){
   const {page,errors}=await labPage(`look=${look}&mood=${mood}&preserve=1`);
   const dev=await centerDeviation(page);
   assert.ok(dev>12,`${look}/${mood}: canvas looks blank (deviation ${dev.toFixed(1)})`);
   await page.screenshot({path:`.test-artifacts/lab-${look}-${mood}.png`});
   assert.deepEqual(errors,[],`${look}/${mood} errors`);
   await page.close();
  }
 }
 if(run('looks'))results.push(quick?'characters render (quick)':'characters render for 7 looks x 4 moods');
 // 2. 말하는 장면과 여러 명이 앉은 장면
 if(run('casts'))for(const q of ['look=middle-b&mood=open&state=speaking','cast=main&mood=hesitant','cast=lobby&mood=calm']){
  const {page,errors}=await labPage(q+'&preserve=1',{width:1280,height:720});
  assert.ok(await centerDeviation(page)>12,q+' blank');
  await page.screenshot({path:`.test-artifacts/lab-${q.replace(/[^a-z]+/g,'-')}.png`});
  assert.deepEqual(errors,[]);await page.close();
 }
 if(run('casts'))results.push('speaking and circle casts render');

 // 3. 감독: 자막·말하기 순서·끼어들기·2D 대체·문맥 손실
 for(const mode of run('director')?['3d','2d']:[]){
  console.log('director',mode);
  const {page,errors}=await labPage(`director=1&mode=${mode}&noslow=1`,{width:960,height:600,scale:1});
  const host=page.locator('.stage-host');
  assert.equal(await host.getAttribute('data-stage-mode'),mode);
  assert.equal(await host.getAttribute('aria-hidden'),'true');
  const line='제가 그린 건데 허락도 안 받았어요.';
  const states=page.evaluate(()=>new Promise(res=>{const seen=[];const h=document.querySelector('.stage-host');const mo=new MutationObserver(()=>{const v=h.dataset.stageState+':'+(h.dataset.speaker||'')+':'+(h.dataset.mood||'');if(seen.at(-1)!==v)seen.push(v);});mo.observe(h,{attributes:true});setTimeout(()=>{mo.disconnect();res(seen);},6500);})).catch(()=>[]);
  await page.evaluate(line=>window.__lab.director.speak([{speaker:'v',text:line,mood:'upset'}],{tts:false,risk:'tension'}),line);
  assert.equal(await host.getAttribute('data-stage-state'),'idle');
  assert.equal(await page.locator('.stage-caption-text').innerText(),line);
  assert.ok((await states).includes('speaking:v:upset'),mode+': speaking state with speaker and mood');
  // 자막 넘기기: 현재 줄이 한 번에 다 나옴
  const long='말하기 어려웠던 장면을 천천히 들어 주셨으면 좋겠어요. '.repeat(3).trim();
  const done=page.evaluate(long=>window.__lab.director.speak([{speaker:'v',text:long,mood:'hesitant'}],{tts:false}),long).catch(e=>e);
  await page.waitForFunction(()=>document.querySelector('.stage-host').dataset.stageState==='speaking');
  await page.waitForTimeout(400);
  assert.ok((await page.locator('.stage-caption-text').innerText()).length<long.length,mode+': caption reveals gradually');
  await page.evaluate(()=>window.__lab.director.skip());
  await page.waitForFunction(long=>document.querySelector('.stage-caption-text').innerText===long,long,{timeout:2000});
  await done;
  // 끼어들기: 말하는 도중 교사가 말하면 300ms 안에 듣는 자세
  const interrupted=page.evaluate(long=>window.__lab.director.speak([{speaker:'v',text:long,mood:'open'}],{tts:false}).then(()=>'resolved'),long).catch(e=>String(e));
  await page.waitForFunction(()=>document.querySelector('.stage-host').dataset.stageState==='speaking');
  const after=await page.evaluate(()=>{window.__lab.director.teacherSaid('잠깐만, 하나 물어봐도 될까?');return document.querySelector('.stage-host').dataset.stageState;});
  assert.equal(after,'listening',mode+': teacher interrupts immediately');assert.equal(await interrupted,'resolved');
  assert.match(await page.locator('.stage-caption-name').innerText(),/나/);
  // 여럿이 차례로 말함
  await page.evaluate(()=>window.__lab.director.setCast({scenario:window.__lab.scenario,phase:'main',target:'all',moods:{}}));
  const order=page.evaluate(()=>new Promise(res=>{const seen=[];const h=document.querySelector('.stage-host');const mo=new MutationObserver(()=>{const v=h.dataset.speaker;if(v&&seen.at(-1)!==v)seen.push(v);});mo.observe(h,{attributes:true});setTimeout(()=>{mo.disconnect();res(seen);},9000);})).catch(()=>[]);
  await page.evaluate(()=>window.__lab.director.speak([{speaker:'v',text:'저는 아직 어려워요.',mood:'hesitant'},{speaker:'a',text:'저도 생각해 볼게요.',mood:'calm'}],{tts:false}));
  assert.deepEqual((await order).slice(0,2),['v','a']);
  if(mode==='2d')assert.equal(await page.locator('.flat-seat').count(),3);
  if(mode==='3d'){
   // 문맥 손실 → 2D 무대로 바뀌고 오류 없음
   await page.evaluate(()=>window.__lab.director.renderer.canvas.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext());
   await page.waitForFunction(()=>document.querySelector('.stage-host').dataset.stageMode==='2d',null,{timeout:3000});
   assert.equal(await page.locator('.flat-seat').count(),3);
  }
  assert.deepEqual(errors,[],mode+' errors');
  await page.close();
 }
 if(run('director'))results.push('director: captions, skip, interrupt, order, 2D, context loss');

 // 무대 바꾸기: 가짜 3D로 늦은 준비·실패·끊김을 차례대로 만들어 봅니다.
 if(run('switch')){
  const page=await browser.newPage({viewport:{width:1000,height:700},locale:'ko-KR'});const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{try{localStorage.setItem('dasi.stage','off');}catch{}});await page.goto(base);await page.locator('.case').first().waitFor();
  const out=await page.evaluate(async()=>{
   const {createDirector}=await import('./stage/director.js');const tick=(ms=0)=>new Promise(r=>setTimeout(r,ms));
   const make=(opts={})=>{
    const log=[],notices=[],modes=[],levels=[],lost=[],back=[];let fail=opts.fail||0;
    const fake=(kind,extra={})=>new Proxy({kind,then:undefined,canvas:null,frames:false,debug:{level:0},...extra},{get(t,k){return k in t?t[k]:(...a)=>{log.push([k,...a]);};}});
    const d=createDirector({mode:opts.mode||'3d',load3D:async()=>{await tick(opts.delay||0);if(fail-->0)throw new Error('network');return async(_,o)=>{levels.push(o.bestLevel||0);const gone=opts.deadOnce&&levels.length===1;return fake('3d',{canvas:{getContext:()=>({isContextLost:()=>!!gone})},onLost:fn=>lost.push(fn),watchRestore:fn=>{back.push(fn);return ()=>{};}});};},createFlat:()=>fake('2d'),onNotice:t=>notices.push(t),onMode:k=>modes.push(k)});
    const slot=document.createElement('div');document.body.append(slot);return {d,slot,log,notices,modes,levels,lost,back,mode:()=>d.element.dataset.stageMode};
   };
   const r={};
   {const t=make({fail:1});await tick(20);r.failedQuietly=[t.mode(),t.notices.length];t.d.attach(t.slot);await tick(20);r.retried=[t.mode(),t.notices.length];}
   {const t=make({fail:9});await tick(20);t.d.attach(t.slot);await tick(20);r.stillFails=[t.mode(),t.notices.length];}
   {const t=make({mode:'2d',delay:60});await tick(10);t.d.setMode('3d');await tick(10);t.d.setMode('2d');await tick(120);r.offWhileLoading=t.mode();r.names=t.modes.at(-1);}
   {const t=make({fail:9});await tick(20);t.d.setMode('2d');t.d.attach(t.slot);await tick(20);r.choseOff=t.notices.length;}
   {const t=make({deadOnce:true});await tick(20);r.deadContext=t.mode();t.d.attach(t.slot);await tick(20);r.deadRetried=t.mode();}
   {const t=make();await tick(20);for(let i=0;i<3;i++){t.lost.at(-1)('context');await tick(20);t.back.at(-1)();await tick(20);}r.hiddenLosses=[t.mode(),t.levels.at(-1),t.notices.length];
    t.d.attach(t.slot);t.lost.at(-1)('context');await tick(20);t.back.at(-1)();await tick(20);r.shownLoss=[t.mode(),t.levels.at(-1),t.notices.length];
    t.d.detach();t.lost.at(-1)('context');await tick(20);t.back.at(-1)();await tick(20);r.afterLeaving=t.notices.length;}
   {const t=make();await tick(20);t.d.attach(t.slot);t.log.length=0;t.d.interrupt();r.unzoom=t.log.some(x=>x[0]==='setFocus'&&x[1]===null);}
   return r;
  });
  assert.deepEqual(out.failedQuietly,['2d',0]);assert.deepEqual(out.retried,['3d',0],'one failed load is tried again in the room');
  assert.deepEqual(out.stillFails,['2d',1],'a load that keeps failing is announced once');
  assert.equal(out.offWhileLoading,'2d','turning 3D off while it loads wins');assert.equal(out.names,'2d','the button can follow the real stage');
  assert.equal(out.choseOff,0,'no message for someone who chose pictures');
  assert.equal(out.deadContext,'2d','a context lost during building is noticed');assert.equal(out.deadRetried,'3d');
  assert.deepEqual(out.hiddenLosses,['3d',0,0],'losses on the first screen keep the quality and stay silent');
  assert.deepEqual(out.shownLoss,['3d',1,2]);assert.equal(out.afterLeaving,2,'nothing is announced after leaving the room');
  assert.equal(out.unzoom,true,'an interrupted speaker is no longer in close-up');
  assert.deepEqual(errors,[]);await page.close();
  // 연습실을 나가면 무대가 쉬고, 새로 앉은 학생은 첫 그림부터 자세를 갖춤(느린 기기에서 그림 무대로 바뀌지 않게 3D를 켜 둠)
  const app=await browser.newPage({viewport:{width:1280,height:800},locale:'ko-KR'});await app.addInitScript(()=>{try{localStorage.setItem('dasi.stage','on');}catch{}});await app.goto(base);await app.evaluate(async()=>{window.__stage=(await import('./stage/index.js')).currentStage;});
  await app.locator('[data-action="quick"]').click();await app.locator('#stage-slot .stage-host[data-stage-ready="1"]').waitFor({timeout:60000});
  await app.locator('[data-action="go"][data-view="home"]:visible').first().click();await app.waitForFunction(()=>document.documentElement.dataset.view==='home');
  assert.equal(await app.evaluate(()=>window.__stage().renderer.debug.paused),true,'the stage rests after leaving the room');await app.close();
  results.push('switch: failed loads retried, 3D off while loading, silent losses on the first screen, rest after leaving');
 }
 // 4. 첫 화면: 그려지는 동안에는 3D 파일도 WebGL도 쓰지 않음. 한가해지면 무대를 숨은 채로 미리 준비하고, 연습실에서는 그 무대를 그대로 씀. 설정에서 끌 수 있음.
 if(run('library')){
  const page=await browser.newPage({viewport:{width:1366,height:820},locale:'ko-KR'});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{const get=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(type,...rest){if(/webgl/i.test(type)&&window.__firstGL==null)window.__firstGL=performance.now();return get.call(this,type,...rest);};});
  await page.goto(base);await page.locator('.case').first().waitFor();await page.waitForTimeout(300);
  const threeLoads=()=>page.evaluate(()=>performance.getEntriesByType('resource').filter(r=>/three-stage|render3d/.test(r.name)).length);
  const home=await page.evaluate(()=>({gl:window.__firstGL??null,three:performance.getEntriesByType('resource').some(r=>/three-stage|render3d/.test(r.name))}));
  assert.deepEqual(home,{gl:null,three:false},'the first screen draws without 3D files and makes no WebGL context');
  // 첫 화면을 다 그리고 한가해지면 3D 파일을 받고, 방·셰이더·숨은 첫 장면까지 미리 준비합니다. 연습실에 들어가면 다시 받거나 만들지 않습니다.
  const stageInfo=()=>page.evaluate(()=>{const d=window.__stage();return d?.renderer?{warmed:d.renderer.debug.warmed===true,programs:d.renderer.debug.programs||null,frames:d.renderer.frames,canvas:(window.__canvas??=d.renderer.canvas)===d.renderer.canvas}:null;});
  await page.evaluate(async()=>{window.__stage=(await import('./stage/index.js')).currentStage;});
  await page.waitForFunction(()=>window.__stage()?.renderer?.debug.warmed===true,null,{timeout:60000});
  assert.deepEqual(await stageInfo(),{warmed:true,programs:null,frames:false,canvas:true},'the stage is prepared before a dialogue starts, and nothing is shown yet');
  assert.equal(await page.locator('.stage-host').count(),0,'the prepared stage is not on the first screen');
  const preloaded=await threeLoads();assert.ok(preloaded>=2,'render3d and three are preloaded');
  await page.locator('[data-action="quick"]').click();await page.locator('#stage-slot .stage-host[data-stage-mode="3d"]').waitFor({timeout:60000});
  await page.waitForFunction(()=>document.querySelector('#stage-slot canvas'),null,{timeout:60000});
  assert.equal(await threeLoads(),preloaded,'entering the room reuses the preloaded 3D files');
  await page.locator('#stage-slot .stage-host[data-stage-ready="1"]').waitFor({timeout:60000});
  const entered=await stageInfo();assert.equal(entered.canvas,true,'the prepared stage is the one that is shown');
  assert.ok(entered.programs.afterFirst-entered.programs.beforeFirst<=1,`the first visible frame compiles nothing new (${JSON.stringify(entered.programs)})`);
  await page.waitForFunction(()=>document.querySelector('#stage-slot canvas'),null,{timeout:60000});
  await page.locator('.room-bar [data-action="settings"]').click();await page.locator('input[name="stage-pref"][value="off"]').check();
  assert.equal(await page.evaluate(()=>localStorage.getItem('dasi.stage')),'off');
  await page.keyboard.press('Escape');
  await page.waitForFunction(()=>document.querySelector('.stage-host')?.dataset.stageMode==='2d',null,{timeout:5000});
  await page.evaluate(()=>localStorage.removeItem('dasi.stage'));
  assert.deepEqual(errors,[]);await page.close();
  const off=await browser.newPage({viewport:{width:1366,height:820},locale:'ko-KR'});
  await off.addInitScript(()=>{try{localStorage.setItem('dasi.stage','off');}catch{}});
  await off.goto(base);await off.locator('.case').first().waitFor();await off.waitForTimeout(6000);
  assert.equal(await off.evaluate(()=>performance.getEntriesByType('resource').some(r=>/three-stage|render3d/.test(r.name))),false,'no 3D preloading when 3D is turned off');
  await off.close();
  // 미리 준비하다 실패하면 첫 화면에서는 조용히 있다가, 연습실에 들어갔을 때 그림 무대와 함께 알립니다.
  const broken=await browser.newPage({viewport:{width:1366,height:820},locale:'ko-KR'});
  await broken.route('**/stage/render3d.js',r=>r.abort());
  await broken.goto(base);await broken.locator('.case').first().waitFor();
  await broken.evaluate(async()=>{window.__stage=(await import('./stage/index.js')).currentStage;});
  await broken.waitForFunction(()=>window.__stage()?.mode==='2d',null,{timeout:30000});
  assert.equal(await broken.locator('#toast.show').count(),0,'a failed preparation is not announced on the first screen');
  await broken.locator('[data-action="quick"]').click();await broken.locator('#toast.show',{hasText:'그림 무대로 보여 드려요'}).waitFor({timeout:15000});
  await broken.close();
  results.push('library: no 3D or WebGL while the first screen draws, the stage prepared when idle (not when off, silent when it fails), 3D in the room, preference off applies at once');
  // 3D를 불러오는 중에 화면을 떠나도 크기 0인 화면에 그리지 않음(그래픽 오류 폭주 → 탐색 멈춤 회귀 방지)
  const quick=await browser.newPage({viewport:{width:1440,height:900},locale:'ko-KR'});
  const gl=[];quick.on('console',m=>{if(/GL_INVALID|incomplete/i.test(m.text()))gl.push(m.text());});
  await quick.goto(base);await quick.locator('[data-action="quick"]').click();await quick.waitForTimeout(250);
  await quick.locator('[data-action="go"][data-view="home"]').first().click();
  await quick.waitForTimeout(9000);
  assert.deepEqual(gl.slice(0,2),[],'no WebGL errors while the stage waits off-screen');
  const t0=Date.now();await quick.reload({timeout:15000});assert.ok(Date.now()-t0<15000);
  await quick.close();results.push('library: leaving during 3D load causes no GL errors');
 }

 // 5. 다듬기: 아주 긴 답, 화면 크기 바꾸기, 느린 기기
 if(run('polish')){
  let {page,errors}=await labPage('director=1&mode=3d&noslow=1',{width:1366,height:768,scale:1});
  const long='말하기 어려웠던 장면을 천천히 들어 주셨으면 좋겠어요. '.repeat(100).slice(0,3000);assert.equal(long.length,3000);
  const done=page.evaluate(long=>window.__lab.director.speak([{speaker:'v',text:long,mood:'hesitant'}],{tts:false}),long).catch(e=>e);
  await page.waitForFunction(()=>document.querySelector('.stage-host').dataset.stageState==='speaking');
  await page.waitForTimeout(1500);await page.evaluate(()=>window.__lab.director.skip());
  await page.waitForFunction(long=>document.querySelector('.stage-caption-text').textContent===long,long,{timeout:3000});
  const box=await page.evaluate(()=>{const h=document.querySelector('.stage-host').getBoundingClientRect(),c=document.querySelector('.stage-caption').getBoundingClientRect(),t=document.querySelector('.stage-caption-text');return {ratio:c.height/h.height,bottom:t.scrollHeight-t.scrollTop-t.clientHeight};});
  assert.ok(box.ratio<=.345,`caption stays within a third of the stage (${box.ratio.toFixed(2)})`);
  assert.ok(box.bottom<=2,'caption shows its last line');
  await done;
  for(const [w,h,large] of [[390,844,false],[1024,700,true],[1366,768,false]]){
   await page.setViewportSize({width:w,height:h});await page.evaluate(large=>document.documentElement.dataset.textSize=large?'large':'normal',large);
   await page.waitForTimeout(900);
   const m=await page.evaluate(()=>{const c=document.querySelector('.stage-host canvas'),h=document.querySelector('.stage-host').getBoundingClientRect();return {cw:c.clientWidth,ch:c.clientHeight,hw:h.width,hh:h.height,bw:c.width,bh:c.height};});
   assert.ok(Math.abs(m.cw-m.hw)<=2&&Math.abs(m.ch-m.hh)<=2,`canvas fills the stage at ${w}x${h} ${JSON.stringify(m)}`);
   assert.ok(Math.abs(m.bw/m.bh-m.cw/m.ch)<.03,`drawing buffer keeps the aspect at ${w}x${h}`);
  }
  assert.deepEqual(errors,[]);await page.close();
  // 느린 기기: CPU 4배 느리게 → 화질을 낮추거나 그림 무대로 바뀌고, 화면은 계속 반응함
  ({page,errors}=await labPage('director=1&mode=3d',{width:1366,height:768,scale:1}));
  const cdp=await page.context().newCDPSession(page);await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});
  await page.evaluate(()=>window.__lab.director.speak([{speaker:'v',text:'천천히 이야기해 볼게요. '.repeat(12),mood:'calm'}],{tts:false}));
  const after=await page.evaluate(()=>({level:window.__lab.director.renderer.debug?.level||0,mode:document.querySelector('.stage-host').dataset.stageMode}));
  assert.ok(after.level>0||after.mode==='2d',`slow device lowers quality ${JSON.stringify(after)}`);
  const lagNow=()=>page.evaluate(async()=>{let worst=0;for(let i=0;i<5;i++){const t=performance.now();await new Promise(r=>setTimeout(r,0));worst=Math.max(worst,performance.now()-t);await new Promise(r=>setTimeout(r,100));}return worst;});
  let lag=Infinity,state=after;const until=Date.now()+20000;
  while(Date.now()<until){lag=await lagNow();state=await page.evaluate(()=>({level:window.__lab.director.renderer.debug?.level||0,mode:document.querySelector('.stage-host').dataset.stageMode}));if(lag<500)break;}
  console.log('event loop lag under 4x CPU (ms)',Math.round(lag),JSON.stringify(state));
  assert.ok(lag<500,`within 20s the stage adapts so a click handler runs within 500ms (worst lag ${Math.round(lag)}ms, ${JSON.stringify(state)})`);
  await cdp.send('Emulation.setCPUThrottlingRate',{rate:1});
  assert.deepEqual(errors,[]);await page.close();
  // 화면 밖으로 스크롤하면 그리기를 멈춤
  ({page,errors}=await labPage('director=1&mode=3d&noslow=1&tall=1',{width:960,height:700,scale:1}));
  assert.equal(await page.evaluate(()=>window.__lab.director.renderer.debug.visible),true);
  await page.evaluate(()=>scrollTo(0,document.body.scrollHeight));await page.waitForTimeout(600);
  assert.equal(await page.evaluate(()=>window.__lab.director.renderer.debug.visible),false,'off-screen stage stops drawing');
  await page.evaluate(()=>scrollTo(0,0));await page.waitForTimeout(600);
  assert.equal(await page.evaluate(()=>window.__lab.director.renderer.debug.visible),true);
  assert.deepEqual(errors,[]);await page.close();results.push('polish: long caption, resize, slow device, off-screen pause');
 }

 // 6. 연습실: 제안을 누르면 → 듣기·생각하기 → 말하기 → 대기, 자막과 대화 기록이 같은 문장, 말하는 중 대상 바꾸기·화면 떠나기·3D 끄기
 if(run('room')){
  const ctx=await browser.newContext({viewport:{width:1366,height:768},locale:'ko-KR'});
  await ctx.addInitScript(()=>{if(!sessionStorage.getItem('stage-set')){localStorage.setItem('dasi.stage','on');sessionStorage.setItem('stage-set','1');}});
  const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base);await page.locator('[data-action="quick"]').click();
  const host=page.locator('#stage-slot .stage-host');await host.waitFor({timeout:60000});
  await page.waitForFunction(()=>document.querySelector('#stage-slot .stage-host canvas'),null,{timeout:60000});
  assert.equal(await host.getAttribute('data-stage-mode'),'3d');
  const watch=()=>page.evaluate(()=>new Promise(res=>{const seen=[];const h=document.querySelector('.stage-host');const mo=new MutationObserver(()=>{const v=h.dataset.stageState;if(seen.at(-1)!==v)seen.push(v);if(v==='idle'&&seen.includes('speaking')){mo.disconnect();res(seen);}});mo.observe(h,{attributes:true});setTimeout(()=>{mo.disconnect();res(seen);},30000);})).catch(()=>[]);
  let states=watch();
  await page.locator('.sug .sug-say').first().click();
  states=await states;
  assert.ok(states.includes('listening')||states.includes('thinking'),'listens or thinks first '+states);
  assert.ok(states.indexOf('speaking')>=0&&states.at(-1)==='idle','then speaks and settles '+states);
  const lastBubble=await page.locator('.msg.participant .bubble').last().innerText();
  assert.equal(await page.locator('.stage-caption-text').innerText(),lastBubble,'caption and transcript show the same line');
  // 말하는 중 대상 바꾸기: 목소리를 끄고 새 출연진은 이전 자막을 이어받지 않음
  await page.locator('.stage-tools [data-action="tts-toggle"]').click();assert.equal(await page.locator('.stage-tools [data-action="tts-toggle"]').getAttribute('aria-pressed'),'true');
  await page.locator('.sug .sug-say').first().click();
  await page.waitForFunction(()=>document.querySelector('.stage-host').dataset.stageState==='speaking',null,{timeout:30000});
  await page.locator('label[for="target-a"]').click();
  assert.equal(await page.evaluate(()=>speechSynthesis.speaking),false,'voice stops when switching target');
  assert.notEqual(await page.locator('.stage-caption-text').innerText(),lastBubble,'new cast does not inherit the old line');
  // 다른 화면으로 가면 무대를 떼어 내고(그리기 멈춤) 목소리도 멈춤
  await page.locator('.room-bar [data-action="go"][data-view="home"]').click();await page.waitForFunction(()=>document.documentElement.dataset.view==='home');
  assert.equal(await page.evaluate(()=>speechSynthesis.speaking),false);
  assert.equal(await page.locator('.stage-host').count(),0,'stage is detached off the room');
  await page.waitForTimeout(300);
  // 설정에서 3D를 끄면 연습실은 바로 그림 무대
  await page.locator('[data-action="resume"]').click();await host.waitFor();
  await page.locator('.room-bar [data-action="settings"]').click();await page.locator('input[name="stage-pref"][value="off"]').check();await page.keyboard.press('Escape');
  await page.waitForFunction(()=>document.querySelector('.stage-host')?.dataset.stageMode==='2d',null,{timeout:5000});
  assert.equal(await page.locator('.flat-seat').count(),1);
  await page.screenshot({path:'.test-artifacts/room-2d.png'});
  assert.deepEqual(errors,[]);await ctx.close();results.push('room: tap→listen→speak→idle, caption = transcript, target switch, leave, 3D off');
 }

 // 7. 최종 검토에서 찾은 문제(같은 사례 새 연습, 3D 불러오는 중 그림 무대 전환, 그림 무대 얼굴, AI 오류, 목소리 시작, 무대 오류 격리, 누르기 크기)
 if(run('review')){
  const roomCtx=async(pref,{width=1366,height=768,init}={})=>{const ctx=await browser.newContext({viewport:{width,height},locale:'ko-KR'});await ctx.addInitScript(p=>{if(!sessionStorage.getItem('pref-set')){localStorage.setItem('dasi.stage',p);sessionStorage.setItem('pref-set','1');}},pref);if(init)await ctx.addInitScript(init);const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());return {ctx,page,errors};};
  const enter=async page=>{await page.goto(base);await page.locator('[data-action="quick"]').click();await page.locator('#stage-slot .stage-host').waitFor({timeout:60000});};
  // v1.0: 제안 문장을 한 번 누르면 바로 보냅니다(PC·휴대전화 같음).
  const sendFirst=page=>page.locator('.sug .sug-say').first().click();
  // F1: 같은 사례로 새 연습을 시작하면 이전 자막·감정을 이어받지 않음
  {const {ctx,page,errors}=await roomCtx('off');await enter(page);await sendFirst(page);
   await page.waitForFunction(()=>document.querySelector('.stage-host').dataset.stageState==='speaking',null,{timeout:30000});
   await page.locator('.room-bar [data-action="go"][data-view="home"]').click();await page.waitForFunction(()=>document.documentElement.dataset.view==='home');await page.locator('[data-action="quick"]').click();
   await page.locator('#stage-slot .stage-host').waitFor();
   assert.equal(await page.locator('.stage-caption[hidden]').count(),1,'a new session starts without the old caption');
   assert.equal(await page.locator('.flat-seat').first().getAttribute('data-mood'),'calm','a new session starts with fresh moods');
   assert.deepEqual(errors,[]);await ctx.close();}
  // F2: 3D를 불러오는 중에 그림 무대로 바꾸면 늦게 끝난 3D가 덮어쓰지 않음
  {const {ctx,page,errors}=await roomCtx('on');await ctx.route('**/vendor/three-stage.js',async r=>{await new Promise(res=>setTimeout(res,6000));await r.continue();});
   await enter(page);await page.locator('[data-action="stage-mode"]').click();
   await page.waitForFunction(()=>document.querySelector('.stage-host')?.dataset.stageMode==='2d',null,{timeout:5000});
   await page.waitForTimeout(12000);
   assert.equal(await page.locator('.stage-host').getAttribute('data-stage-mode'),'2d','late 3D load must not replace the chosen 2D stage');
   assert.ok(await page.locator('.flat-seat').count()>0);assert.equal(await page.locator('.stage-host canvas').count(),0);
   assert.deepEqual(errors,[]);await ctx.close();}
  // F3: 그림 무대의 얼굴은 무대 안에 다 보이고 버튼·자막에 가리지 않음
  for(const [w,h] of [[1366,768],[1280,720],[390,844],[360,740]]){
   const {ctx,page,errors}=await roomCtx('off',{width:w,height:h});await enter(page);await sendFirst(page);
   await page.waitForFunction(()=>document.querySelector('.stage-host').dataset.stageState==='speaking',null,{timeout:30000});await page.waitForTimeout(1500);
   const r=await page.evaluate(()=>{const b=s=>{const x=document.querySelector(s).getBoundingClientRect();return {l:x.left,r:x.right,t:x.top,b:x.bottom};};return {face:b('.flat-face'),frame:b('.stage-frame'),controls:b('.stage-tools'),chips:b('.faces'),reply:b('.msg.participant:not(.old)>div')};});
   const inside=(a,o)=>a.l>=o.l-1&&a.r<=o.r+1&&a.t>=o.t-1&&a.b<=o.b+1,overlap=(a,o)=>a.l<o.r&&a.r>o.l&&a.t<o.b&&a.b>o.t;
   assert.ok(inside(r.face,r.frame),`face inside the stage at ${w}x${h} ${JSON.stringify(r)}`);
   assert.ok(!overlap(r.face,r.controls),`controls do not cover the face at ${w}x${h}`);
   assert.ok(!overlap(r.face,r.chips),`face chips do not cover the face at ${w}x${h} ${JSON.stringify(r)}`);
   assert.ok(!overlap(r.face,r.reply),`the reply does not cover the face at ${w}x${h} ${JSON.stringify(r)}`);
   assert.deepEqual(errors,[]);await ctx.close();
  }
  // F4: AI 오류가 나면 무대는 대기 상태로 돌아가고 지운 문장을 자막에 남기지 않음
  {const {ctx,page,errors}=await roomCtx('off');await enter(page);
   await page.locator('.room-bar [data-action="settings"]').click();await page.locator('input[name="mode"][value="ai"]').check();await page.locator('#api-key').fill('dummy-review-key');await page.keyboard.press('Escape');
   await page.route('**/api/reply',async route=>{await new Promise(res=>setTimeout(res,1500));await route.fulfill({status:502,json:{error:'테스트 서비스 오류: 고른 문장은 유지됩니다.'}});});
   await sendFirst(page);await page.locator('#reply-error').waitFor({timeout:15000});await page.waitForTimeout(400);
   assert.equal(await page.locator('.stage-host').getAttribute('data-stage-state'),'idle','stage returns to idle after an AI error');
   assert.equal(await page.locator('.stage-caption[hidden]').count(),1,'the removed line is not left in the caption');
   assert.deepEqual(errors,[]);await ctx.close();}
  // F5: 목소리를 켜면 보내기를 누른 바로 그때 음성이 준비됨(아이패드 자동 재생 제한)
  {const {ctx,page,errors}=await roomCtx('off',{init:()=>{window.__speakAt=[];const orig=speechSynthesis.speak.bind(speechSynthesis);speechSynthesis.speak=u=>{window.__speakAt.push(performance.now());return orig(u);};document.addEventListener('click',e=>{if(e.target.closest('.sug-say'))window.__clickAt=performance.now();},true);}});
   await enter(page);await page.locator('.stage-tools [data-action="tts-toggle"]').click();await page.evaluate(()=>{window.__speakAt=[];});
   await sendFirst(page);await page.waitForTimeout(300);
   const t=await page.evaluate(()=>({click:window.__clickAt,first:window.__speakAt[0]}));
   assert.ok(t.first!==undefined&&t.first-t.click<100,`speech is unlocked inside the send click ${JSON.stringify(t)}`);
   assert.deepEqual(errors,[]);await ctx.close();}
  // F6: 무대 안의 오류는 앱으로 번지지 않음
  {const {page,errors}=await labPage('director=1&mode=2d',{width:960,height:600,scale:1});
   const res=await page.evaluate(async()=>{const d=window.__lab.director;d.renderer.setState=()=>{throw new Error('stage boom');};d.renderer.setMouth=()=>{throw new Error('stage boom');};
    const out=[];for(const f of [()=>d.teacherSaid('질문'),()=>d.think(),()=>d.listen(true),()=>d.interrupt()]){try{f();out.push('ok');}catch(e){out.push('threw');}}
    try{await d.speak([{speaker:'v',text:'네.',mood:'calm'}],{tts:false});out.push('ok');}catch{out.push('threw');}return out;});
   assert.deepEqual(res,['ok','ok','ok','ok','ok'],'director methods never throw into the app');
   await page.close();}
  // F7: 무대 도구·얼굴 단추는 40px 이상이고 휴대전화에서도 모두 무대 안에 보임
  for(const [w,h] of [[1366,768],[390,844],[320,568]]){
   const {ctx,page,errors}=await roomCtx('off',{width:w,height:h});await enter(page);
   const m=await page.evaluate(()=>{const frame=document.querySelector('.stage-frame').getBoundingClientRect();const items=[...document.querySelectorAll('.stage-tools .icon-btn,.face')].filter(e=>e.getBoundingClientRect().width>0);return {sizes:items.map(e=>Math.round(Math.min(e.getBoundingClientRect().height,e.getBoundingClientRect().width))),clipped:items.filter(e=>{const r=e.getBoundingClientRect();return r.right>frame.right+1||r.left<frame.left-1||r.top<frame.top-1||r.bottom>frame.bottom+1;}).length};});
   assert.ok(m.sizes.length>=4&&m.sizes.every(x=>x>=40),`touch targets at least 40px at ${w}x${h} ${m.sizes}`);
   assert.equal(m.clipped,0,`face chips and stage tools stay on the stage at ${w}x${h}`);
   assert.deepEqual(errors,[]);await ctx.close();
  }
  results.push('review: new session, late 3D, 2D faces, AI error, voice unlock, stage errors, touch targets');
 }

 // 8. 살아 있는 무대: 마우스를 따라 보는 캐릭터, 선생님이 글을 쓰면 몸을 기울여 듣기
 if(run('alive')){
  {const {page,errors}=await labPage('director=1&mode=3d&noslow=1',{width:960,height:600,scale:1});
   const box=await page.locator('.stage-host').boundingBox();
   await page.mouse.move(box.x+24,box.y+box.height*.4);await page.waitForTimeout(700);
   const left=await page.evaluate(()=>window.__lab.director.renderer.debug.attention);
   await page.mouse.move(box.x+box.width-24,box.y+box.height*.4);await page.waitForTimeout(700);
   const right=await page.evaluate(()=>window.__lab.director.renderer.debug.attention);
   assert.ok(left&&right&&left.x<-.1&&right.x>.1,`characters look toward the pointer ${JSON.stringify({left,right})}`);
   await page.mouse.move(box.x+box.width+200,box.y-200);await page.waitForTimeout(500);
   assert.equal(await page.evaluate(()=>window.__lab.director.renderer.debug.attention),null,'pointer leaving the stage releases their attention');
   assert.deepEqual(errors,[]);await page.close();}
  {const ctx=await browser.newContext({viewport:{width:1366,height:768},locale:'ko-KR'});await ctx.addInitScript(()=>{if(!sessionStorage.getItem('p')){localStorage.setItem('dasi.stage','off');sessionStorage.setItem('p','1');}});
   const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto(base);await page.locator('[data-action="quick"]').click();await page.locator('#stage-slot .stage-host').waitFor();
   await page.locator('#draft').pressSequentially('천천히 말해도 괜찮아',{delay:20});
   assert.equal(await page.locator('.stage-host').getAttribute('data-stage-state'),'listening','the student listens while the teacher writes');
   await page.waitForFunction(()=>document.querySelector('.stage-host').dataset.stageState==='idle',null,{timeout:6000});
   assert.equal(await page.locator('.stage-caption[hidden]').count(),1,'attending shows no caption');
   assert.deepEqual(errors,[]);await ctx.close();}
  results.push('alive: pointer gaze, listening while the teacher writes');
 }
 // 9. 무대의 캐릭터를 눌러 질문을 건넬 사람 고르기(3D 광선 판정, 그림 무대, 사전모임에서는 꺼짐)
 if(run('pick')){
  {const {page,errors}=await labPage('director=1&mode=3d&noslow=1',{width:960,height:600,scale:1});
   await page.evaluate(()=>{const d=window.__lab.director;d.setCast({scenario:window.__lab.scenario,phase:'main',target:'all',sessionId:'pick'});window.__picked=[];d.onPick(r=>window.__picked.push(r));d.setPickable(true);});
   await page.waitForTimeout(600);
   const box=await page.locator('.stage-host').boundingBox();
   for(const role of ['a','v']){
    const at=await page.evaluate(r=>window.__lab.director.screenOf(r),role);
    assert.ok(at,`head position for ${role}`);
    const x=box.x+(at.x+1)/2*box.width,y=box.y+(1-at.y)/2*box.height+box.height*.06;
    await page.mouse.move(x,y);await page.waitForTimeout(250);
    assert.equal(await page.locator('.stage-host').getAttribute('data-hover'),role,`hovering ${role} marks it`);
    await page.mouse.click(x,y);
   }
   await page.mouse.click(box.x+6,box.y+6);
   assert.deepEqual(await page.evaluate(()=>window.__picked),['a','v'],'clicking characters picks them; empty space picks no one');
   await page.evaluate(()=>window.__lab.director.setPickable(false));
   assert.equal(await page.locator('.stage-host').getAttribute('data-hover'),null,'turning picking off clears the hover');
   assert.deepEqual(errors,[]);await page.close();}
  {const ctx=await browser.newContext({viewport:{width:1366,height:768},locale:'ko-KR'});await ctx.addInitScript(()=>{if(!sessionStorage.getItem('p')){localStorage.setItem('dasi.stage','off');sessionStorage.setItem('p','1');}});
   const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto(base);await page.locator('[data-action="quick"]').click();await page.locator('#stage-slot .stage-host').waitFor();
   assert.equal(await page.locator('.stage-host').getAttribute('data-pickable'),'false','pre-meeting shows one student, so picking is off');
   await page.locator('.room-tools [data-tab="checks"]').click();await page.locator('#modal[open] #notes').waitFor();
   for(const k of ['v','a','g','safe'])await page.locator(`#notes [data-check="${k}"]`).check();await page.locator('#notes [data-action="advance"]').click();
   await page.locator('.flat-seat[data-role="a"]').waitFor();
   assert.equal(await page.locator('.stage-host').getAttribute('data-pickable'),'true');
   await page.locator('.flat-seat[data-role="a"]').click();
   await page.waitForFunction(()=>document.querySelector('#target-a')?.checked,null,{timeout:5000});
   assert.match(await page.locator('.face.on').innerText(),/지우/,'clicking a face on the stage chooses that student');
   assert.deepEqual(errors,[]);await ctx.close();}
  results.push('pick: 3D ray picking with hover, 2D faces, off in pre-meeting');
 }
 // 10. 3D 그리기가 계속 실패하면(예: 셰이더 오류) 오류를 쏟아내며 멈추지 않고 그림 무대로 바뀜
 if(run('robust')){
  const {page,errors}=await labPage('director=1&mode=3d&noslow=1',{width:960,height:600,scale:1});
  assert.equal(await page.locator('.stage-host').getAttribute('data-stage-mode'),'3d');
  // three.js의 WebGLRenderer 메서드는 인스턴스에 붙어 있어, 매 프레임 쓰는 수학 메서드를 고장 냅니다.
  await page.evaluate(async()=>{const T=await import('./vendor/three-stage.js');T.Vector3.prototype.lerp=function(){throw new Error('draw failed');};});
  await page.waitForFunction(()=>document.querySelector('.stage-host').dataset.stageMode==='2d',null,{timeout:8000});
  assert.deepEqual(errors,[],'frame errors are caught, not thrown every frame');
  await page.close();
  results.push('robust: repeated draw failures fall back to the 2D stage');
 }
 // 11. 첫 화면의 대화실: 다른 화면에 갔다 돌아와도 캐릭터들이 다시 이야기를 나눔
 if(run('lobby')){
  const {page,errors}=await labPage('director=1&mode=2d',{width:960,height:600,scale:1});
  const speaking=()=>page.waitForFunction(()=>document.querySelector('.flat-seat[data-state="speaking"]'),null,{timeout:9000});
  await page.evaluate(()=>window.__lab.director.setCast({scenario:window.__lab.scenario,phase:'lobby',target:'all'}));
  await speaking();
  await page.evaluate(()=>{const d=window.__lab.director;d.detach();d.attach(document.getElementById('stage'));d.setCast({scenario:window.__lab.scenario,phase:'lobby',target:'all'});});
  await page.waitForFunction(()=>!document.querySelector('.flat-seat[data-state="speaking"]'),null,{timeout:3000});
  await speaking();
  assert.deepEqual(errors,[]);await page.close();
  results.push('lobby: ambient conversation restarts after leaving and returning');
 }
 // 12. 그래픽 문맥이 끊겼다 돌아오면 화질을 한 단계 낮춰 3D를 다시 만듦(설계 5.6). 잇달아 끊기면 그림 무대에 머묾.
 if(run('restore')){
  const {page,errors}=await labPage('director=1&mode=3d&noslow=1',{width:960,height:600,scale:1});
  const host=sel=>page.waitForFunction(sel,null,{timeout:30000});
  const lose=()=>page.evaluate(()=>{const r=window.__lab.director.renderer,ext=r.canvas.getContext('webgl2').getExtension('WEBGL_lose_context');window.__ext=ext;const level=r.debug.level;ext.loseContext();return level;});
  const restore=()=>page.evaluate(()=>window.__ext.restoreContext());
  const is2d=()=>host(()=>document.querySelector('.stage-host').dataset.stageMode==='2d');
  const is3d=()=>host(()=>document.querySelector('.stage-host').dataset.stageMode==='3d'&&document.querySelectorAll('.stage-host canvas').length===1&&window.__lab.director.renderer.frames);
  let before=await lose();await is2d();
  assert.ok(await page.locator('.flat-seat').count()>=1,'2D stage while the context is lost');
  await restore();await is3d();
  let level=await page.evaluate(()=>window.__lab.director.renderer.debug.level);
  assert.ok(level>=Math.min(before+1,4),`rebuilt one quality step lower (${before} → ${level})`);
  before=await lose();await is2d();await restore();await is3d();
  level=await page.evaluate(()=>window.__lab.director.renderer.debug.level);
  assert.ok(level>=Math.min(before+1,4),`second rebuild is lower again (${before} → ${level})`);
  // 세 번째로 끊기면 더 다시 만들지 않습니다.
  await lose();await is2d();await restore();await page.waitForTimeout(2500);
  assert.equal(await page.locator('.stage-host').getAttribute('data-stage-mode'),'2d','stays 2D after repeated losses');
  assert.deepEqual(errors,[],'restore errors');await page.close();
  // 끊긴 사이에 그림 무대를 직접 고르면, 문맥이 돌아와도 3D로 바꾸지 않습니다.
  const second=await labPage('director=1&mode=3d&noslow=1',{width:960,height:600,scale:1});
  await second.page.evaluate(()=>{const ext=window.__lab.director.renderer.canvas.getContext('webgl2').getExtension('WEBGL_lose_context');window.__ext=ext;ext.loseContext();});
  await second.page.waitForFunction(()=>document.querySelector('.stage-host').dataset.stageMode==='2d',null,{timeout:3000});
  await second.page.evaluate(()=>{window.__lab.director.setMode('2d');window.__ext.restoreContext();});
  await second.page.waitForTimeout(2500);
  assert.equal(await second.page.locator('.stage-host').getAttribute('data-stage-mode'),'2d','a chosen 2D stage is kept');
  assert.deepEqual(second.errors,[]);await second.page.close();
  results.push('restore: lost context rebuilds 3D one step lower, stops after repeats, respects a chosen 2D stage');
 }
 // 13. 대화창이 열리면 3D는 쉬지만, 무대가 그 창 안에 있으면(회고의 장면 다시 보기) 계속 그림.
 if(run('dialog')){
  const {page,errors}=await labPage('director=1&mode=3d&noslow=1',{width:960,height:600,scale:1});
  const draws=()=>page.evaluate(()=>window.__lab.director.renderer.debug.draws);
  const grew=async()=>{const a=await draws();await page.waitForTimeout(900);return (await draws())-a;};
  assert.ok(typeof await draws()==='number','the renderer counts frames it draws');
  assert.ok(await grew()>0,'draws normally');
  await page.evaluate(()=>{const d=document.createElement('dialog');d.id='other';d.textContent='다른 창';document.body.append(d);d.showModal();});
  await page.waitForTimeout(200);
  assert.equal(await grew(),0,'rests while another dialog covers it');
  await page.evaluate(()=>{document.getElementById('other').close();const d=document.createElement('dialog');d.id='inside';d.style.width='720px';const slot=document.createElement('div');slot.style.cssText='position:relative;width:640px;height:400px';d.append(slot);document.body.append(d);d.showModal();window.__lab.director.attach(slot);});
  await page.waitForTimeout(300);
  assert.ok(await grew()>0,'keeps drawing inside the open dialog');
  assert.deepEqual(errors,[]);await page.close();
  results.push('dialog: 3D rests under other dialogs, keeps drawing inside its own');
 }
 // 15. 책장이 깜박이지 않음: 0.1초 간격 10장에서 한 장→다음 장 밝기가 크게(40/255 넘게) 튀는 점이 책장에서 0.04% 미만(벽은 약 0.01%).
 // (책 앞면과 칸 안쪽 판이 같은 깊이에 있으면 두 면이 번갈아 그려져 깜박입니다. 사용자가 짚음.)
 // 첫 3D가 늦게 뜨던 것(v1.3.2): 셰이더를 화면용으로 미리 컴파일해 두고 실제로는 후처리 렌더 타깃에 그려,
 // 첫 프레임에 장면 셰이더를 모두 다시 컴파일했습니다(32개). 이제 첫 프레임에는 후처리·그림자 것만 컴파일합니다.
 if(run('warm')){
  const {page,errors}=await labPage('cast=main&mood=calm',{width:1280,height:720,scale:1});
  const p=await page.evaluate(()=>window.__lab.renderer.debug.programs);
  assert.ok(p&&p.beforeFirst>=15,`scene shaders are prepared before the first frame (${JSON.stringify(p)})`);
  assert.ok(p.afterFirst-p.beforeFirst<=3,`the first frame compiles only the output and shadow shaders (${p.afterFirst-p.beforeFirst} new)`);
  assert.deepEqual(errors,[]);await page.close();
  // 불러오는 표시: 첫 프레임을 그리기 전에는 무대 위에 반짝이는 표시가 남고(빈 회색 판이 아님), 그린 뒤에 3D가 나타납니다.
  const lab=await labPage('director=1&mode=3d&noslow=1',{width:1280,height:720,scale:1});
  await lab.page.waitForFunction(()=>document.querySelector('.stage-host').dataset.stageReady==='1',null,{timeout:30000});
  const cue=await lab.page.evaluate(async()=>{
   const host=document.querySelector('.stage-host'),view=host.querySelector('.stage-view'),canvas=view.querySelector('canvas');
   const look=()=>({shimmer:getComputedStyle(view,'::after').animationName,canvas:getComputedStyle(canvas).opacity,backdrop:getComputedStyle(view).backgroundImage});
   const ready=look();delete host.dataset.stageReady;const waiting=look();host.dataset.stageReady='1';
   return {ready,waiting};
  });
  assert.equal(cue.waiting.shimmer,'stage-shimmer','the loading shimmer stays until the first 3D frame');
  assert.equal(cue.waiting.canvas,'0','the canvas stays hidden until it has drawn');
  assert.match(cue.waiting.backdrop,/^url\("data:image/,'a blurred room shows behind the shimmer instead of an empty panel');
  assert.equal(cue.ready.shimmer,'none','the shimmer stops once 3D is drawn');
  assert.deepEqual(lab.errors,[]);await lab.page.close();
  // 미리 준비하는 도중에 들어가거나 사람이 바뀌어도, 나눠 그리느라 가려 둔 물건은 바로 모두 돌아옵니다.
  const mid=await browser.newPage({viewport:{width:960,height:600},locale:'ko-KR'});await mid.goto(`${base}/stage-lab.html?director=1&mode=2d`);
  const held=await mid.evaluate(async()=>{
   const {createRenderer3D}=await import('./stage/render3d.js'),box=document.createElement('div');Object.assign(box.style,{position:'fixed',inset:'0',width:'480px',height:'300px'});
   const r=await createRenderer3D(box,{}),seat=lookKey=>r.setCast({phase:'pre',seats:[{role:'v',lookKey,mood:'calm'}]}),until=async f=>{for(let i=0;i<600&&!f();i++)await new Promise(q=>setTimeout(q,20));return f();},out={};
   r.pause();seat('elementary-a');r.warm();out.during=await until(()=>r.held>0);
   seat('high-b');out.afterChange=r.held;
   r.warm();await until(()=>r.held>0);document.body.append(box);r.resume();out.afterEntering=r.held;
   out.drawn=await until(()=>r.frames);out.end=[r.held,r.debug.warmed];r.dispose();return out;
  });
  assert.deepEqual(held,{during:true,afterChange:0,afterEntering:0,drawn:true,end:[0,false]},'nothing stays hidden when the preparation is interrupted');await mid.close();
  results.push('warm: nothing stays hidden when interrupted');
  results.push('warm: shaders prepared for the post-processing target, loading shimmer until the first 3D frame');
 }
 if(run('shelf')){
  for(const quality of [0,2]){
   const {page,errors}=await labPage(`cast=pre&quality=${quality}&preserve&noslow`,{width:960,height:600,scale:1});await page.waitForTimeout(1500);
   const jumps=await page.evaluate(async()=>{const src=document.querySelector('#stage canvas'),W=src.width,H=src.height,c=document.createElement('canvas');c.width=W;c.height=H;const g=c.getContext('2d',{willReadFrequently:true});
    const area=(x0,y0,x1,y1)=>[Math.round(x0*W),Math.round(y0*H),Math.round((x1-x0)*W),Math.round((y1-y0)*H)],shelf=area(0,0,.21,.72),wall=area(.62,.2,.95,.6),frames=[];
    for(let i=0;i<10;i++){await new Promise(r=>setTimeout(r,110));g.drawImage(src,0,0);frames.push([shelf,wall].map(a=>{const d=g.getImageData(...a).data,l=new Float32Array(d.length/4);for(let k=0;k<l.length;k++)l[k]=.2126*d[k*4]+.7152*d[k*4+1]+.0722*d[k*4+2];return l;}));}
    return [0,1].map(j=>{let n=0;for(let i=1;i<frames.length;i++)for(let k=0;k<frames[i][j].length;k++)if(Math.abs(frames[i][j][k]-frames[i-1][j][k])>40)n++;return n/(frames[0][j].length*(frames.length-1));});});
   assert.ok(jumps[0]<.0004,`bookshelf flickers at quality ${quality}: ${(jumps[0]*100).toFixed(3)}% of pixels jump per frame (wall ${(jumps[1]*100).toFixed(3)}%)`);
   assert.deepEqual(errors,[]);await page.close();
  }
  results.push('shelf: no flicker on the bookshelf');
 }
 // 14. 대화실 그래픽(폭주 구구단 방식): 직접 그린 질감, 접지 그림자, 창의 빛줄기와 먼지, 방에서 구운 반사광. 다 쓰면 모두 돌려줌.
 if(run('craft')){
  const {page,errors}=await labPage('cast=main&mood=calm&noslow=1',{width:960,height:600,scale:1});
  const info=await page.evaluate(async()=>{
   const T=await import('./vendor/three-stage.js'),{buildRoom}=await import('./stage/room.js');
   let made=0,freed=0;const dispose=T.Texture.prototype.dispose;
   const room=buildRoom(T,{anisotropy:8});
   const st=room.stats();
   room.update(.4,1);const a=room.dustSample();room.update(.4,1.4);const b=room.dustSample();
   const still=buildRoom(T,{anisotropy:8,still:true});still.update(.4,1);const c=still.dustSample();still.update(.4,1.4);const d=still.dustSample();
   room.arrange('main',['v','a','g'],{v:{seat:'#dda58a',trim:'#a9c4a2'},a:{seat:'#e6d4b8',trim:'#b8afd9'},g:{seat:'#a7c3d6',trim:'#a7c3d6'}});
   const seatColours=room.chairColours();
   const light=room.lighting();
   const bumps=()=>{let n=0;room.group.traverse(o=>{if(o.material?.bumpMap||o.material?.clearcoat>0)n++;});return n;};
   const fineBefore=bumps();room.setFine(false);const fineAfter=bumps();room.setFine(true);const fineBack=bumps();
   room.setDetail(false);const atmosphereOff=room.stats().atmosphere;room.setDetail(true);
   const env=room.environment(new T.WebGLRenderer({canvas:document.createElement('canvas')}));
   T.Texture.prototype.dispose=function(){freed++;return dispose.call(this);};
   room.dispose();still.dispose();T.Texture.prototype.dispose=dispose;
   return {...st,moved:a!==b,stillMoved:c!==d,freed,env:!!env?.texture,fineBefore,fineAfter,fineBack,atmosphereOff,seatColours,light};
  });
  assert.ok(info.textures>=9,`procedural textures (${info.textures})`);
  assert.ok(info.anisotropy>=8,'floor and rug stay sharp at a grazing angle');
  assert.ok(info.contactShadows>=4,'contact shadows under the table, chairs and pots');
  assert.ok(info.beams>=2&&info.dust>=60,'window light beams and dust motes');
  assert.ok(info.glows>=2,'the window view and the lamp glow for the bloom');
  assert.equal(info.moved,true,'dust drifts in the light');
  assert.equal(info.stillMoved,false,'with reduced motion the dust holds still');
  assert.equal(info.env,true,'reflections are baked from the room itself');
  assert.ok(info.fineBefore>10&&info.fineAfter===0&&info.fineBack===info.fineBefore,`low quality drops bump and coating, and brings them back (${info.fineBefore}/${info.fineAfter}/${info.fineBack})`);
  assert.equal(info.atmosphereOff,false,'the lowest quality turns the light beams and dust off');
  assert.deepEqual(info.seatColours,{v:'#dda58a',a:'#e6d4b8',g:'#a7c3d6'},'chairs are upholstered in the fabric chosen for each person');
  assert.equal(info.light.sunCastsShadow,true,'the sunlight from the window casts the shadows');
  assert.ok(info.light.sunFromWindow>.97,`the sun comes in through the window (${info.light.sunFromWindow})`);
  assert.ok(info.light.beamAlignment>.98,`light beams follow the sun (${info.light.beamAlignment})`);
  assert.ok(info.light.shadowsTowardTeacher,'shadows fall toward the teacher, away from the window');
  assert.equal(info.light.faceFill,true,'faces are lit from the front, not only from behind');
  assert.equal(info.light.lamp,true,'the shelf lamp gives warm light');
  assert.equal(info.freed,info.textures*2,`every texture is released (${info.freed}/${info.textures*2})`);
  await page.locator('#stage').screenshot({path:'.test-artifacts/stage-craft.png'});
  assert.deepEqual(errors,[]);await page.close();
  results.push(`craft: ${info.textures} textures, ${info.contactShadows} contact shadows, ${info.beams} beams, ${info.dust} dust motes, room-baked reflections, all released`);
 }
 await writeFile('.test-artifacts/stage-browser.json',JSON.stringify({passed:true,results},null,2));
 console.log(JSON.stringify({passed:true,results}));
}finally{await browser.close();}
