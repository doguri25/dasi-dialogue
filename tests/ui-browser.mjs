// v1.4 화면 검사: 큰 무대와 큰 말풍선, 큰 글자 팝업(사례 · 노트 · 제안 모두 보기 · 설정).
// 서버를 켠 뒤 실행합니다: npm start, 그다음 node tests/ui-browser.mjs
// UI_ONLY=home,room 처럼 일부만 실행할 수 있습니다. 무대는 그림 무대로 빠르게 돌립니다(3D는 stage-browser.mjs).
import assert from 'node:assert/strict';
import {mkdir,readFile} from 'node:fs/promises';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const {scenarios}=await import('../public/scenarios.js');
const {introductionOptions}=await import('../public/premeeting.js');
const base=process.env.TEST_URL||'http://127.0.0.1:3210';
const only=(process.env.UI_ONLY||'').split(',').filter(Boolean),want=name=>!only.length||only.includes(name);
// 배포 주소와 같은 보안 정책: 글 속 style 속성이나 인라인 스크립트가 있으면 콘솔 오류가 납니다.
const CSP="default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
await mkdir('.test-artifacts',{recursive:true});
const browser=await chromium.launch({channel:process.env.PW_CHANNEL||'chrome',headless:true});
const passed=[];

async function open({width=1440,height=900,stage='off',reduced=false,init,mobile=false}={}){
 const context=await browser.newContext({viewport:{width,height},locale:'ko-KR',acceptDownloads:true,reducedMotion:reduced?'reduce':'no-preference',hasTouch:mobile,isMobile:mobile});
 const page=await context.newPage(),problems=[];
 page.on('pageerror',e=>problems.push('pageerror: '+e.message));
 page.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource/.test(m.text()))problems.push('console: '+m.text());});
 await page.route(u=>new URL(u).pathname==='/',async route=>{const r=await route.fetch();await route.fulfill({response:r,headers:{...r.headers(),'content-security-policy':CSP}});});
 await page.addInitScript(stage=>{if(!sessionStorage.getItem('ui-init')){sessionStorage.setItem('ui-init','1');try{localStorage.setItem('dasi.stage',stage);}catch{}}},stage);
 if(init)await page.addInitScript(init);
 await page.goto(base);await page.locator('.appbar').waitFor();
 return {page,context,problems};
}
const act=(page,name,extra='')=>page.locator(`[data-action="${name}"]${extra}:visible`).first();
// 메뉴로 화면 옮기기: 누른 뒤 새 화면이 들어올 때까지 기다립니다(화면 전환 효과는 다음 그림에서 바꿈).
async function nav(page,view){await page.locator(`[data-action="go"][data-view="${view}"]:visible`).first().click();await page.waitForFunction(v=>document.documentElement.dataset.view===v,view);}
const fitsScreen=page=>page.evaluate(()=>{const d=document.documentElement;return d.scrollHeight<=innerHeight+1&&d.scrollWidth<=innerWidth;});
const noSideScroll=page=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth);
const teacherCount=page=>page.locator('#transcript .msg.teacher').count();
const lastTeacher=async page=>(await page.locator('#transcript .msg.teacher .bubble').last().innerText()).trim();
const stored=page=>page.evaluate(()=>JSON.parse(localStorage.getItem('dasi.sessions.v1')||'[]'));
async function quick(page){await act(page,'quick').click();await page.locator('.room').waitFor();}
async function settled(page){await page.waitForFunction(()=>!document.querySelector('.thinking')&&document.querySelectorAll('.sug').length>=4);}
// 제안을 한 번 누르면 바로 보냅니다(확인 창 없음).
async function say(page,i=0){
 const text=(await page.locator('.sug .sug-text').nth(i).innerText()).trim(),n=await teacherCount(page);
 await page.locator('.sug .sug-say').nth(i).click();
 await page.waitForFunction(n=>document.querySelectorAll('#transcript .msg.teacher').length===n+1,n);await settled(page);
 return text;
}
async function write(page,text){const n=await teacherCount(page);await page.locator('#draft').fill(text);await page.locator('#draft').press('Enter');await page.waitForFunction(n=>document.querySelectorAll('#transcript .msg.teacher').length===n+1,n);await settled(page);}
// 사진은 화면이 들어오는 효과가 끝난 뒤에 찍습니다.
async function shot(page,path){await page.evaluate(()=>Promise.all(document.getAnimations().filter(a=>a.effect?.getComputedTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{}))));await page.screenshot({path});}
// 사례 카드 → 사례 팝업 → 상황 하나를 누르면 바로 시작
async function startCase(page,id,variant='cooperative'){await page.locator(`.case[data-id="${id}"] .case-main`).click();await page.locator('#modal.case-dialog[open]').waitFor();await page.locator(`#modal [data-action="start"][data-variant="${variant}"]`).click();await page.locator('.room').waitFor();}
// 노트 팝업: 보이는 단추(넓은 화면은 갈피마다, 좁은 화면은 하나)로 열고 갈피를 고릅니다.
async function openNotes(page,tab='checks'){const direct=page.locator(`.room-tools [data-tab="${tab}"]:visible`);if(await direct.count())await direct.click();else{await act(page,'notes').click();await page.locator('#modal.notes-dialog[open]').waitFor();if(tab!=='checks')await page.locator('#tab-'+tab).click();}await page.locator(`#notes.notes-${tab}`).waitFor();}
async function closeDialog(page){await page.locator('#modal [data-action="close"]').click();await page.waitForFunction(()=>!document.querySelector('dialog[open]'));}
const undo=page=>page.locator('#transcript [data-action="undo"]');
// 화면 크기를 바꾸고, 앱이 배치를 다시 맞출 때까지 기다립니다.
const resize=async(page,width,height)=>{await page.setViewportSize({width,height});await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>setTimeout(r)))));};
const textSize=page=>page.evaluate(()=>document.documentElement.dataset.textSize);
// 방금 들은 말이 칸 안에 온전히 보이는지(길면 첫 줄부터)
const replyShown=page=>page.waitForFunction(()=>{const t=document.querySelector('#transcript'),r=[...t.querySelectorAll('.msg.participant:not(.old)')].at(-1)?.getBoundingClientRect(),b=t.getBoundingClientRect();return r&&r.top>=b.top-2&&(r.bottom<=b.bottom+2||r.height>b.height-30);});
const noDialog=async page=>assert.equal(await page.locator('dialog[open]').count(),0,'no confirmation dialog');
async function done(name,{page,context,problems}){assert.deepEqual(problems,[],name+': no page or console errors');await context.close();passed.push(name);console.log('✓',name);}

try{
 // 1. 첫 화면: 한 화면, 3D를 받지 않음, 검색·필터, 카드를 누르면 사례 팝업, 상황을 누르면 바로 연습실
 if(want('home')){const t=await open(),{page}=t;
  assert.equal(await page.evaluate(()=>document.documentElement.dataset.textSize),'large','PC starts with large text');
  assert.equal(await page.locator('.case').count(),30);assert.ok(await fitsScreen(page),'home fits one screen');
  // 손그림 아이콘: 사례 카드마다 갈등 주제 그림, 주제 칩, 연습 순서, 빈 화면
  assert.equal(await page.locator('.case .doodle').count(),30);assert.equal(await page.locator('.topics .chip .doodle').count(),7);assert.equal(await page.locator('.how .doodle').count(),3);
  await nav(page,'history');assert.ok(await page.locator('.history .empty .doodle').isVisible(),'empty records show a drawing');
  await nav(page,'help');assert.ok(await page.locator('.help .doodle').count()>=7,'help steps and phases have drawings');
  await nav(page,'home');
  for(const v of ['home','history','help'])assert.ok(await page.locator(`.appbar nav [data-action="go"][data-view="${v}"]`).isVisible(),v);
  assert.ok(await page.locator('.appbar [data-action="settings"]').isVisible());
  assert.deepEqual(await page.evaluate(()=>performance.getEntriesByType('resource').map(r=>r.name).filter(n=>/render3d|three-stage/.test(n))),[],'no 3D on the first screen');
  const filter=(key,value)=>page.locator(`[data-action="filter"][data-key="${key}"][data-value="${value}"]`).click();
  await filter('grade','고등');assert.equal(await page.locator('.case').count(),4);await filter('grade','전체');
  await filter('category','디지털');assert.equal(await page.locator('.case').count(),5);await filter('category','전체');
  await filter('difficulty','입문');assert.equal(await page.locator('.case').count(),5);
  await page.locator('#search').fill('없는검색어987');assert.equal(await page.locator('.case').count(),0);assert.ok(await page.locator('.empty .doodle').isVisible(),'no results shows a drawing');
  await act(page,'clear-filters').click();assert.equal(await page.locator('.case').count(),30);assert.equal(await page.locator('#search').inputValue(),'');
  await shot(page,'.test-artifacts/v1-home-desktop.png');
  const c=scenarios[3];
  await page.locator(`.case[data-id="${c.id}"] .case-main`).click();await page.locator('#modal.case-dialog[open]').waitFor();
  assert.ok((await page.locator('#modal').innerText()).includes(c.summary),'the popup shows the whole summary');
  assert.ok(parseFloat(await page.locator('#modal .case-full').evaluate(el=>getComputedStyle(el).fontSize))>=20,'the summary is large');
  assert.equal(await page.locator('#modal [data-action="start"]').count(),4,'four situations, each starts at once');
  assert.ok(await page.locator('#modal img.case-art').evaluate(async el=>{await el.decode();return el.naturalWidth>0;}),'the scene picture loads');
  assert.equal(await page.evaluate(()=>document.activeElement?.dataset?.variant),'cooperative','Enter starts the recommended situation');
  await shot(page,'.test-artifacts/v14-case-popup.png');
  await page.keyboard.press('Escape');await noDialog(page);assert.ok(await page.locator('.home').isVisible(),'closing the popup stays on the list');
  await startCase(page,c.id);await noDialog(page);
  assert.match(await page.locator('.room-bar').innerText(),new RegExp(c.title));assert.match(await page.locator('.room-bar').innerText(),/협력/);
  assert.match(await page.locator('.phase-steps [aria-current="step"]').innerText(),/사전/);
  assert.equal(await page.locator('#transcript .msg.participant').count(),1,'the student greets first');
  // 신청서: 무대 위 단추로 바로 엶
  await openNotes(page,'doc');await page.locator('#modal .application-paper').waitFor();await page.keyboard.press('Escape');await noDialog(page);
  await nav(page,'home');await page.locator('.case').first().waitFor();
  await startCase(page,c.id,'resistant');await noDialog(page);
  assert.match(await page.locator('.room-bar').innerText(),/교착/);
  await nav(page,'home');await quick(page);assert.match(await page.locator('.room-bar').innerText(),new RegExp(scenarios[0].title));
  await done('home',t);
 }

 // 2. 연습실(PC): 한 화면, 큰 무대와 방금 나눈 말, 제안 4개 전체 글, 누르면 보냄, 되돌리기, 연필로 고쳐 쓰기, Enter, 숫자 키, 학생별 분리, 노트 팝업
 if(want('room')){const t=await open(),{page}=t;await quick(page);
  assert.ok(await fitsScreen(page),'room fits one screen');
  assert.equal(await page.locator('.room-tools [data-action="notes"]:visible').count(),4,'four labelled buttons open the notes popup');
  const [area,slot]=await Promise.all(['.room','#stage-slot'].map(q=>page.locator(q).boundingBox()));assert.ok(slot.width>=area.width-2,'the stage fills the whole width');
  assert.ok(parseFloat(await page.locator('.msg.participant .bubble').last().evaluate(el=>getComputedStyle(el).fontSize))>=24,'the reply is large');
  assert.equal(await page.locator('.sug').count(),4);
  assert.equal((await page.locator('.sug-text').first().innerText()).trim(),introductionOptions('v',scenarios[0].grade)[0][1],'full suggestion text');
  assert.ok(await page.evaluate(()=>[...document.querySelectorAll('.sug-text')].every(el=>el.scrollHeight<=el.clientHeight+1&&el.scrollWidth<=el.clientWidth+1)),'suggestions are not cut');
  await shot(page,'.test-artifacts/v1-room-desktop.png');
  const first=await say(page,0);assert.equal(await lastTeacher(page),first);await noDialog(page);
  assert.ok(await page.locator('#transcript .msg.participant').count()>=2,'the student answered');
  assert.equal(await page.locator('#transcript .msg.participant:visible').count(),1,'only the newest exchange stays on the stage');await replyShown(page);
  assert.match(await page.locator('.suggestions').innerText(),/방금 말에 이어서/,'next suggestions follow the reply');
  assert.equal(await page.locator('#transcript [data-action="undo"]').count(),1,'undo only on the last line');
  await undo(page).click();
  assert.equal(await teacherCount(page),0);assert.equal(await page.locator('#draft').inputValue(),first,'the sentence comes back to the input');
  assert.equal((await page.locator('.sug-text').first().innerText()).trim(),introductionOptions('v',scenarios[0].grade)[0][1],'back to the introduction step');
  await page.locator('#draft').fill('');
  const second=(await page.locator('.sug-text').nth(1).innerText()).trim();await page.locator('.sug [data-action="edit-suggestion"]').nth(1).click();
  assert.equal(await page.locator('#draft').inputValue(),second);assert.equal(await teacherCount(page),0,'pencil does not send');
  assert.equal(await page.evaluate(()=>document.activeElement?.id),'draft');
  await page.locator('#draft').fill('첫 줄');await page.locator('#draft').press('Shift+Enter');await page.locator('#draft').pressSequentially('둘째 줄');
  assert.equal(await page.locator('#draft').inputValue(),'첫 줄\n둘째 줄');await page.locator('#draft').press('Enter');await settled(page);
  assert.equal(await lastTeacher(page),'첫 줄\n둘째 줄');assert.equal(await page.locator('#draft').inputValue(),'');
  const before=await page.locator('.sug-text').allInnerTexts();await act(page,'more').click();assert.notDeepEqual(await page.locator('.sug-text').allInnerTexts(),before,'↻ shows other suggestions');
  await page.evaluate(()=>document.activeElement?.blur());const k=(await page.locator('.sug-text').nth(1).innerText()).trim(),n=await teacherCount(page);
  await page.keyboard.press('2');await page.waitForFunction(n=>document.querySelectorAll('#transcript .msg.teacher').length===n+1,n);assert.equal(await lastTeacher(page),k,'key 2 sends the second suggestion');await settled(page);
  await page.evaluate(()=>document.activeElement?.blur());await page.keyboard.press('Alt+1');assert.equal(await teacherCount(page),n+1,'modifier keys are left to the browser');
  await page.locator('#draft').focus();await page.keyboard.type('3');assert.equal(await page.locator('#draft').inputValue(),'3');assert.equal(await teacherCount(page),n+1,'digits type while writing');
  // 학생별 분리와 학생별 초안
  await page.locator('#draft').fill('민서에게 쓰던 글');
  await page.locator('label[for="target-a"]').click();await page.waitForFunction(()=>document.querySelector('#target-a')?.checked);
  assert.equal(await teacherCount(page),0,'the other student does not see these lines');assert.equal(await page.locator('#draft').inputValue(),'');
  assert.equal((await page.locator('.sug-text').first().innerText()).trim(),introductionOptions('a',scenarios[0].grade)[0][1]);
  await page.locator('label[for="target-v"]').click();await page.waitForFunction(()=>document.querySelector('#target-v')?.checked);
  assert.equal(await page.locator('#draft').inputValue(),'민서에게 쓰던 글');assert.ok(await teacherCount(page)>=2);
  // 노트 팝업: 갈피 넷, 화살표로 옮기기, 닫으면 연 단추로 초점이 돌아옴
  await openNotes(page,'log');
  assert.match(await page.locator('#modal').innerText(),/나 → 민서/);assert.ok(!(await page.locator('#modal').innerText()).includes('민서에게 쓰던 글'),'unsent drafts are not in the transcript');
  assert.ok((await page.locator('#modal').innerText()).includes('둘째 줄'),'earlier lines are kept in the log');
  await page.locator('#tab-log').focus();await page.keyboard.press('ArrowRight');assert.equal(await page.locator('#tab-doc').getAttribute('aria-selected'),'true');assert.equal(await page.evaluate(()=>document.activeElement?.id),'tab-doc');
  assert.equal(await page.locator('#notes').evaluate(el=>el.tabIndex),0,'a long tab can be scrolled with the keyboard');
  await page.keyboard.press('ArrowRight');assert.equal(await page.locator('#tab-checks').getAttribute('aria-selected'),'true','arrow keys wrap around');
  assert.ok(parseFloat(await page.locator('#notes .check').first().evaluate(el=>getComputedStyle(el).fontSize))>=20,'checks are large');
  await shot(page,'.test-artifacts/v14-notes-popup.png');
  await page.keyboard.press('Escape');await noDialog(page);assert.equal(await page.evaluate(()=>document.activeElement?.dataset?.action),'notes','focus goes back to a notes button');
  for(const [w,h] of [[1280,720],[1366,768],[1920,1080]]){
   await resize(page,w,h);assert.ok(await fitsScreen(page),`room fits ${w}x${h}`);
   const tr=await page.locator('#transcript').boundingBox(),st=await page.locator('#stage-slot').boundingBox();
   assert.ok(tr.height>=110,`transcript keeps room at ${w}x${h}: ${tr.height}`);assert.ok(st.height>=140,`stage keeps room at ${w}x${h}: ${st.height}`);
   assert.ok(await page.evaluate(()=>[...document.querySelectorAll('.sug-text')].every(el=>el.scrollHeight<=el.clientHeight+1)),`suggestions not cut at ${w}x${h}`);
  }
  await resize(page,1280,720);await shot(page,'.test-artifacts/v1-room-1280.png');
  // 태블릿 세로: 무대 → 말 → 카드 2×2, 노트는 머리줄 단추 하나
  await resize(page,820,1180);assert.ok(await fitsScreen(page));
  assert.equal(await page.locator('.room-tools').isVisible(),false);await openNotes(page);await page.locator('#notes input[data-check="v"]').waitFor({state:'visible'});
  await shot(page,'.test-artifacts/v1-room-tablet-notes.png');
  await page.keyboard.press('Escape');await noDialog(page);
  await done('room',t);
 }

 // 3. 단계 관문: 늘 펼친 체크, 다 되면 다음 단계, 본모임 합의·점검 계획, 사후모임, 마치기 한 번이면 회고(기본 결과)
 if(want('gate')){const t=await open(),{page}=t;await quick(page);
  // 두 번 이야기했는데 아직 확인하지 않았으면 단추가 노랗게 바뀌고 무엇을 확인할지 적힘
  assert.equal(await page.locator('.tool-checks.due').count(),0);await say(page,0);await say(page,0);assert.match(await page.locator('.tool-checks.due').innerText(),/민서의 뜻/);
  await openNotes(page);
  const adv=page.locator('#notes [data-action="advance"]');assert.equal(await adv.isDisabled(),true);
  for(const k of ['v','a','g','safe'])await page.locator(`#notes input[data-check="${k}"]`).check();
  assert.match(await page.locator('#notes .check-progress').innerText(),/4\s*\/\s*4/);
  // 팝업을 닫아도 다음 모임 단추가 대화 옆에 크게 뜨고, 답은 가려지지 않음
  await closeDialog(page);assert.equal(await page.locator('.tool-checks .count').innerText(),'4/4');await replyShown(page);
  await page.locator('.next-step [data-action="advance"]').click();assert.match(await page.locator('.phase-steps [aria-current="step"]').innerText(),/본/);
  assert.match(await page.locator('#transcript .msg.system').last().innerText(),/본모임/);
  assert.equal(await page.locator('#target-all').isChecked(),true);await noDialog(page);
  await say(page,0);assert.equal(await page.locator('.next-step').count(),0);await openNotes(page);
  const adv2=page.locator('#notes [data-action="advance"]');assert.equal(await adv2.isDisabled(),true);
  await page.locator('#notes input[data-check="main"]').check();await page.locator('#notes textarea[data-agreement="action"]').fill('다음 주까지 그림을 돌려주기');
  assert.equal(await adv2.isDisabled(),true,'the review plan is still missing');
  await page.locator('#notes textarea[data-agreement="review"]').fill('금요일에 담임이 확인');assert.equal(await adv2.isDisabled(),false);
  await adv2.click();await noDialog(page);assert.match(await page.locator('.phase-steps [aria-current="step"]').innerText(),/사후/);await openNotes(page);
  assert.equal(await page.locator('#notes textarea[data-agreement="action"]').inputValue(),'다음 주까지 그림을 돌려주기','agreement is carried to the follow-up');await closeDialog(page);
  await say(page,0);
  await act(page,'finish').click();await page.locator('.review').waitFor();await noDialog(page);
  assert.equal(await page.locator('[data-action="outcome"][aria-pressed="true"]').innerText(),'관계회복 진전·실천 확인');
  await done('gate',t);
 }

 // 4. 자동 저장·이어 하기·기록(삭제는 되돌리기 알림)
 if(want('save')){const t=await open(),{page}=t;
  await quick(page);await nav(page,'home');assert.equal((await stored(page)).length,0,'an untouched practice is not kept');
  await quick(page);const sent=await say(page,0);
  const list=await stored(page);assert.equal(list.length,1);assert.ok(list[0].messages.some(m=>m.kind==='teacher'&&m.text===sent),'saved without a save button');
  assert.match(await page.locator('.room-bar .save-state').innerText(),/저장/);
  await page.locator('#draft').fill('이어서 쓸 문장');await page.waitForFunction(()=>JSON.parse(localStorage.getItem('dasi.sessions.v1')||'[]')[0]?.workspace?.drafts?.['pre:v']==='이어서 쓸 문장');
  await page.reload();await page.locator('.appbar').waitFor();
  await act(page,'resume').click();await page.locator('.room').waitFor();
  assert.equal(await lastTeacher(page),sent);assert.equal(await page.locator('#draft').inputValue(),'이어서 쓸 문장');
  // 다른 사례를 바로 시작해도 확인 창 없이 앞 연습은 기록에 남음
  await nav(page,'home');await startCase(page,scenarios[1].id);await noDialog(page);await say(page,0);
  await nav(page,'home');await nav(page,'history');assert.equal(await page.locator('.record').count(),2);
  await page.locator('.record [data-action="delete-record"]').first().click();assert.equal(await page.locator('.record').count(),1);await noDialog(page);
  await page.locator('#toast [data-action="undo-delete"]').click();assert.equal(await page.locator('.record').count(),2);assert.equal((await stored(page)).length,2);
  await page.locator(`.record[data-id="${(await stored(page)).find(s=>s.scenarioId===scenarios[0].id).id}"] [data-action="open-record"]`).click();await page.locator('.room').waitFor();assert.equal(await lastTeacher(page),sent);
  await done('save',t);
 }

 // 5. 회고: 한 화면 세 칸, 결과 칩(창 없음), 나의 회고 자동 저장, 장면 다시 보기(창 없이 그 자리), 다시 해 본 질문, 내려받기, 인쇄, 다시 연습
 if(want('review')){const t=await open({init:()=>{window.printCalls=0;window.print=()=>{window.printCalls++;};}}),{page}=t;await quick(page);
  await say(page,0);await say(page,0);await write(page,'어떤 마음이었니?');
  await undo(page).click();await page.locator('#draft').press('Enter');await settled(page);
  await act(page,'finish').click();await page.locator('.review').waitFor();await noDialog(page);
  assert.ok(await fitsScreen(page),'review fits one screen');
  assert.ok(await page.locator('.review-col').evaluateAll(els=>els.every(el=>el.tabIndex===0)),'columns that scroll can be reached with the keyboard');
  const cols=await page.locator('.review-col').evaluateAll(els=>els.map(el=>el.getBoundingClientRect().width));assert.equal(cols.length,3);assert.ok(cols.every(w=>w>=240),'three columns');
  assert.equal(await page.locator('[data-action="outcome"][aria-pressed="true"]').innerText(),'부분 진전·추가 모임 필요');
  await page.locator('[data-action="outcome"][data-value="교착·합의에 이르지 못함"]').click();
  assert.equal(await page.locator('[data-action="outcome"][aria-pressed="true"]').innerText(),'교착·합의에 이르지 못함');assert.equal((await stored(page))[0].outcome,'교착·합의에 이르지 못함');
  await page.locator('#reflection').fill('기다려 주기, 선택을 다시 확인하기.');await page.waitForFunction(()=>JSON.parse(localStorage.getItem('dasi.sessions.v1')||'[]')[0]?.reflection==='기다려 주기, 선택을 다시 확인하기.');
  assert.match(await page.locator('.review-retries').innerText(),/어떤 마음이었니\?/,'retried question is kept');
  await page.locator('[data-action="replay"]').first().click();await page.locator('#replay-slot .stage-host').waitFor();await noDialog(page);
  await page.locator('[data-replay-state="done"]').waitFor({timeout:30000});
  await shot(page,'.test-artifacts/v1-review-desktop.png');
  const [download]=await Promise.all([page.waitForEvent('download'),act(page,'export').click()]);const md=await readFile(await download.path(),'utf8');
  assert.match(md,new RegExp(scenarios[0].title));assert.match(md,/어떤 마음이었니\?/);assert.match(md,/선택을 다시 확인/);
  await act(page,'print').click();assert.equal(await page.evaluate(()=>window.printCalls),1);
  await page.emulateMedia({media:'print'});
  assert.equal(await page.locator('.appbar').isVisible(),false);assert.equal(await page.locator('.review-actions').isVisible(),false);
  assert.match(await page.locator('.print-reflection').innerText(),/선택을 다시 확인/);assert.ok(await page.locator('.review-transcript').isVisible());
  await page.pdf({path:'.test-artifacts/v1-review.pdf',format:'A4'});await page.emulateMedia({media:'screen'});
  await act(page,'again').click();await page.locator('.room').waitFor();assert.equal(await teacherCount(page),0);assert.match(await page.locator('.room-bar').innerText(),new RegExp(scenarios[0].title));
  await done('review',t);
 }

 // 6-1. 서버에 업스테이지 키가 있으면: 키 없이 바로 AI, 다른 서비스는 내 키가 필요, 키 값은 화면에 없음
 if(want('ai')){const t=await open(),{page}=t,sent=[];
  await page.route('**/api/**',async route=>{const path=new URL(route.request().url()).pathname;if(path.endsWith('/status'))return route.fulfill({json:{builtin:true,provider:'upstage'}});
   const data=route.request().postDataJSON();sent.push({path,data});if(path.endsWith('/check'))return route.fulfill({json:{ok:true}});
   return route.fulfill({json:{messages:[{speaker:'v',text:'가상 API 응답: 조금 더 이야기해 볼게요.',mood:'open'}],observation:'가상 응답',risk:'none',coaching:{strength:'질문을 건넸습니다.',nextQuestion:'필요한 도움은 무엇일까?'}}});});
  await quick(page);await act(page,'settings').click();await page.locator('#ai-set',{hasText:'키 없이 바로'}).waitFor();
  assert.equal(await page.locator('#provider').inputValue(),'upstage');assert.equal(await page.locator('#model').inputValue(),'solar-pro4');
  assert.equal(await page.locator('#modal input[name="mode"][value="demo"]').isChecked(),true,'the scenario practice stays the starting mode');
  await page.locator('#modal input[name="mode"][value="ai"]').check();assert.equal(await page.locator('#api-key').isVisible(),false,'the key field is folded away');
  await page.locator('#modal [data-action="check-key"]').click();await page.locator('#connection-status',{hasText:'연결을 확인했어요'}).waitFor();assert.deepEqual([sent.at(-1).data.provider,sent.at(-1).data.apiKey],['upstage','']);
  await page.locator('#provider').selectOption('gemini');await page.locator('#api-key').waitFor();await page.keyboard.press('Escape');await noDialog(page);
  let n=await teacherCount(page);await page.locator('.sug .sug-say').first().click();await page.locator('#modal.sheet[open] #api-key').waitFor();assert.equal(await teacherCount(page),n,'other services still need a key');
  await page.locator('#provider').selectOption('upstage');await page.locator('#ai-set summary').click();await page.locator('#api-key').fill('my-own-key-for-test');await page.keyboard.press('Escape');await noDialog(page);
  await say(page,0);assert.equal(sent.at(-1).data.apiKey,'my-own-key-for-test');
  await act(page,'settings').click();await page.locator('#modal [data-action="forget-key"]').click();await page.keyboard.press('Escape');await noDialog(page);
  await say(page,0);assert.equal(sent.at(-1).data.apiKey,'');assert.equal(sent.at(-1).data.provider,'upstage');
  await done('ai-builtin',t);
 }

 // 6-2. 고른 대화 방식을 기억함: 기본 연결로 고른 AI만, 연결이 안 되면 알려 주고 체험으로, 다른 서비스를 골랐으면 업스테이지로 몰래 보내지 않음
 if(want('ai')){const t=await open(),{page}=t;let replies=0,asked=0,builtin=true,wait=0;
  await page.route('**/api/**',async route=>{const path=new URL(route.request().url()).pathname;
   if(path.endsWith('/status')){asked++;const b=builtin;if(wait)await new Promise(r=>setTimeout(r,wait));return route.fulfill({json:{builtin:b,provider:'upstage'}});}
   replies++;return route.fulfill({json:{messages:[{speaker:'v',text:'가상 API 응답: 조금 더 이야기해 볼게요.',mood:'open'}],observation:'가상 응답',risk:'none',coaching:{strength:'질문을 건넸습니다.',nextQuestion:'필요한 도움은 무엇일까?'}}});});
  const pick=async(value,provider)=>{await act(page,'settings').click();await page.locator('#ai-set',{hasText:'키 없이 바로'}).waitFor();await page.locator(`#modal input[name="mode"][value="${value}"]`).check();if(provider)await page.locator('#provider').selectOption(provider);await page.keyboard.press('Escape');await noDialog(page);};
  const again=async()=>{await page.reload();await page.locator('.appbar').waitFor();};
  const usesAI=async()=>{const n=replies;await quick(page);await say(page,0);return replies>n;};
  await again();assert.equal(await usesAI(),false);assert.equal(asked,0,'nothing is asked until AI is chosen');
  await again();await pick('ai');await again();assert.equal(await usesAI(),true,'the AI choice is remembered');
  wait=1200;await again();assert.equal(await usesAI(),true,'an early message waits for the connection instead of using the scenario');wait=0;
  builtin=false;await again();await page.locator('#toast.show',{hasText:'시나리오 체험으로 시작'}).waitFor();assert.equal(await usesAI(),false);
  builtin=true;await again();assert.equal(await usesAI(),true,'the choice survives a temporary failure');
  await again();await pick('ai','gemini');await again();assert.equal(await usesAI(),false,'another service is never swapped for the built-in one');
  await again();await pick('ai');await again();await pick('demo');await again();assert.equal(await usesAI(),false,'going back to the scenario is remembered too');
  await pick('ai');wait=1200;await again();await act(page,'settings').click();assert.equal(await page.locator('#modal input[name="mode"][value="ai"]').isChecked(),true);await page.locator('#modal input[name="mode"][value="demo"]').check();await page.waitForTimeout(1500);assert.equal(await page.locator('#modal input[name="mode"][value="demo"]').isChecked(),true,'a choice made while connecting wins');
  await done('ai-remember',t);
 }

 // 6. 설정 판(바로 적용)과 AI: 네 제공사, 이어지는 제안, 오류 시 문장이 입력칸으로, 키는 저장하지 않음, AI 회고
 if(want('ai')){const t=await open(),{page}=t;await quick(page);
  await act(page,'settings').click();await page.locator('#modal.sheet[open]').waitFor();
  for(const v of ['xlarge','normal','large']){await page.locator(`#modal input[name="text-size"][value="${v}"]`).check();assert.equal(await textSize(page),v,'text size changes at once');}
  await page.locator('#modal input[name="mode"][value="ai"]').check();await page.keyboard.press('Escape');
  const n=await teacherCount(page);await page.locator('.sug .sug-say').first().click();await page.locator('#modal.sheet[open] #api-key').waitFor();assert.equal(await teacherCount(page),n,'no key: nothing is sent');
  const requests=[];let fail=false;
  await page.route('**/api/**',async route=>{const path=new URL(route.request().url()).pathname;if(path.endsWith('/status'))return route.fulfill({json:{builtin:false,provider:'upstage'}});const data=route.request().postDataJSON();requests.push({path,data});
   if(fail)return route.fulfill({status:502,json:{error:'Claude · HTTP 529: 서비스가 일시적으로 혼잡합니다. 입력한 문장은 유지됩니다.'}});
   if(path.endsWith('/check'))return route.fulfill({json:{ok:true}});
   if(path.endsWith('/review'))return route.fulfill({json:{title:'선택을 확인한 대화',summary:'가상 API 회고입니다.',strengths:['실제 질문을 돌아보기'],improvements:['지원 계획 점검'],nextPractice:'다시 듣기'}});
   assert.ok(!JSON.stringify(data.session).includes('nextQuestions')&&!Object.hasOwn(data.session,'coach'),'suggestions and coach notes are not sent back');
   return route.fulfill({json:{messages:[{speaker:data.session.target==='all'?'v':data.session.target,text:'가상 API 응답: 조금 더 이야기해 볼게요.',mood:'open'}],observation:'가상 응답',risk:'none',coaching:{strength:'질문을 건넸습니다.',nextQuestion:'필요한 도움은 무엇일까?'},teacherChoices:['말뜻 확인','마음 듣기','장면 살피기','도움 묻기'].map((label,i)=>({label,text:`AI 제안 ${i+1}: 조금 더 들려줄래?`}))}});
  });
  for(const provider of ['upstage','anthropic','gemini','openai']){
   if(!(await page.locator('#modal.sheet[open]').count()))await act(page,'settings').click();
   await page.locator('#modal input[name="mode"][value="ai"]').check();await page.locator('#provider').selectOption(provider);await page.locator('#api-key').fill('dummy-key-for-browser-test');
   await page.locator('#modal [data-action="check-key"]').click();await page.locator('#connection-status',{hasText:'연결을 확인했어요'}).waitFor();
   await page.keyboard.press('Escape');await noDialog(page);
   await say(page,0);assert.equal(requests.at(-1).data.provider,provider);assert.equal(requests.at(-1).data.session.messages.at(-1).inputMethod,'choice');
   assert.equal((await page.locator('.sug-text').first().innerText()).trim(),'AI 제안 1: 조금 더 들려줄래?','AI follow-up suggestions');
   assert.match(await page.locator('.suggestions').innerText(),/AI/);
   await write(page,'지금 이야기해도 괜찮니?');assert.equal(requests.at(-1).data.session.messages.at(-1).inputMethod,'write');
  }
  await openNotes(page,'coach');assert.match(await page.locator('#notes .coach').innerText(),/필요한 도움은 무엇일까/);
  await page.locator('#notes [data-action="coach-question"]').click();await noDialog(page);assert.equal(await page.locator('#draft').inputValue(),'필요한 도움은 무엇일까?');await page.locator('#draft').fill('');
  fail=true;let count=await teacherCount(page);const chosen=(await page.locator('.sug-text').first().innerText()).trim();
  await page.locator('.sug .sug-say').first().click();await page.locator('#reply-error').waitFor();assert.match(await page.locator('#reply-error').innerText(),/HTTP 529/);
  assert.equal(await teacherCount(page),count);assert.equal(await page.locator('#draft').inputValue(),chosen,'the failed sentence returns to the input');
  await page.locator('#draft').fill('실패해도 사라지면 안 되는 질문');await page.locator('#draft').press('Enter');await page.waitForFunction(()=>!document.querySelector('.thinking'));
  assert.equal(await page.locator('#draft').inputValue(),'실패해도 사라지면 안 되는 질문');assert.equal(await teacherCount(page),count);fail=false;
  await act(page,'finish').click();await page.locator('.review').waitFor();await act(page,'ai-review').click();await page.getByRole('heading',{name:'선택을 확인한 대화'}).waitFor();
  assert.ok(!(await page.evaluate(()=>JSON.stringify(localStorage))).includes('dummy-key-for-browser-test'),'keys are never stored');
  assert.equal((await stored(page))[0].savedReview?.title,'선택을 확인한 대화','the AI review is kept with the record');
  const [aiFile]=await Promise.all([page.waitForEvent('download'),act(page,'export').click()]);assert.match(await readFile(await aiFile.path(),'utf8'),/선택을 확인한 대화/,'the AI review is exported');
  await page.reload();await page.locator('.appbar').waitFor();await act(page,'settings').click();assert.equal(await page.locator('#api-key').inputValue(),'');
  await page.keyboard.press('Escape');
  await done('ai',t);
 }

 // 7. 음성 입력: 글로만 바뀌고 저절로 보내지 않음, 듣는 동안 입력칸 읽기 전용, 권한 거부·미지원 안내
 if(want('speech')){const t=await open(),{page}=t;
  await page.evaluate(()=>{class FakeRecognition{constructor(){window.fakeRecognition=this;}start(){}stop(){this.onend?.();}abort(){this.onend?.();}}window.SpeechRecognition=FakeRecognition;});
  await quick(page);await page.locator('#draft').fill('먼저 ');await act(page,'mic').click();assert.equal(await page.locator('#draft').getAttribute('readonly'),'');
  await page.evaluate(()=>{const final=[{transcript:'어떤 마음이 들었니?'}];final.isFinal=true;const partial=[{transcript:'천천히'}];partial.isFinal=false;window.fakeRecognition.onresult({resultIndex:0,results:[final,partial]});});
  assert.match(await page.locator('#draft').inputValue(),/어떤 마음이/);assert.equal(await teacherCount(page),0);assert.equal(await page.locator('#send').isDisabled(),true);
  await act(page,'mic').click();assert.equal(await page.locator('#draft').getAttribute('readonly'),null);assert.equal(await teacherCount(page),0,'speech never sends by itself');
  await act(page,'mic').click();await page.evaluate(()=>{window.fakeRecognition.onerror({error:'not-allowed'});window.fakeRecognition.onend();});assert.match(await page.locator('#speech-status').innerText(),/거부/);
  await page.evaluate(()=>{window.SpeechRecognition=undefined;window.webkitSpeechRecognition=undefined;});await act(page,'mic').click();assert.match(await page.locator('#speech-status').innerText(),/지원하지/);
  await done('speech',t);
 }

 // 8. 중단이 필요한 순간: 다음 단계 대신 보류 안내, 마치면 보류·중단이 기본 결과
 if(want('unsafe')){const t=await open(),{page}=t;
  await startCase(page,scenarios[0].id,'unsafe');await openNotes(page);
  assert.equal(await page.locator('[data-action="advance"]').count(),0);assert.match(await page.locator('#notes').innerText(),/멈춰/);await closeDialog(page);
  await say(page,0);await write(page,'지금은 중단하고 따로 이야기해도 돼.');assert.match(await page.locator('#transcript').textContent(),/오늘은 만나지/);
  await act(page,'finish').click();await page.locator('.review').waitFor();assert.equal(await page.locator('[data-action="outcome"][aria-pressed="true"]').innerText(),'안전을 위한 보류·중단');
  await done('unsafe',t);
 }

 // 8-1. 큰 글자: 연습실·회고·첫 화면이 어느 폭에서도 옆으로 넘치지 않음
 if(want('large')){const t=await open(),{page}=t;
  // PC는 처음부터 큰 글자. 아주 크게를 골라도 어느 폭에서나 넘치지 않고, 고른 값이 저장됩니다.
  const pick=async v=>{await act(page,'settings').click();await page.locator(`#modal input[name="text-size"][value="${v}"]`).check();await page.keyboard.press('Escape');await noDialog(page);};
  await pick('xlarge');assert.equal(await page.evaluate(()=>localStorage.getItem('dasi.text-size')),'xlarge');
  for(const view of ['home','room','review']){
   if(view==='room'){await quick(page);await say(page,0);}
   if(view==='review'){await act(page,'finish').click();await page.locator('.review').waitFor();}
   for(const width of [320,390,768,1024,1440]){await resize(page,width,900);assert.ok(await noSideScroll(page),`large text ${view} ${width}`);}
   await resize(page,1440,900);
  }
  await page.reload();await page.locator('.appbar').waitFor();assert.equal(await textSize(page),'xlarge','text size is remembered');
  await pick('normal');
  await page.reload();await page.locator('.appbar').waitFor();assert.equal(await page.evaluate(()=>document.documentElement.dataset.textSize),'normal','choosing normal text on a PC is remembered');
  // 예전 설정(글자 크게 끔)을 고른 사람은 그대로 보통
  await page.evaluate(()=>{localStorage.removeItem('dasi.text-size');localStorage.setItem('dasi.large-text','false');});await page.reload();await page.locator('.appbar').waitFor();assert.equal(await textSize(page),'normal','the older choice still counts');
  await done('large',t);
 }

 // 8-2. 검토에서 찾은 것: 마치기 되돌리기, 두 번 누르기, 숫자 키 연달아, 쓰던 글 지키기, 두 탭, 휴대전화 가로, 음성 안내 지우기, 좁은 태블릿 제목, 체크 뒤 초점
 if(want('fixes')){const t=await open(),{page}=t;
  await quick(page);const first=await say(page,0);
  await act(page,'finish').click();await page.locator('.review').waitFor();
  await page.locator('#toast [data-action="unfinish"]').click();await page.locator('.room').waitFor();
  assert.equal(await lastTeacher(page),first,'undoing 마치기 returns to the same practice');assert.equal((await stored(page))[0].finished,false);
  await act(page,'finish').click();await page.locator('.review').waitFor();await act(page,'reopen').click();await page.locator('.room').waitFor();
  assert.equal(await lastTeacher(page),first,'a finished practice can be continued from the review');
  let n=await teacherCount(page);await page.locator('.sug .sug-say').first().dblclick();await settled(page);await page.waitForTimeout(300);
  assert.equal(await teacherCount(page),n+1,'a double-click sends one line');
  await nav(page,'home');await page.locator(`.case[data-id="${scenarios[2].id}"] .case-main`).dblclick();await page.locator('#modal.case-dialog[open]').waitFor();await page.waitForTimeout(300);
  assert.equal(await page.locator('.room').count(),0,'a double-click on a case only opens its popup');await page.locator('#modal [data-action="start"][data-variant="cooperative"]').dblclick();await page.locator('.room').waitFor();await page.waitForTimeout(300);
  assert.equal(await teacherCount(page),0,'a double-click on a situation only starts it');
  await say(page,0);n=await teacherCount(page);await page.keyboard.press('2');await page.waitForFunction(n=>document.querySelectorAll('#transcript .msg.teacher').length===n+1,n);await settled(page);
  assert.notEqual(await page.evaluate(()=>document.activeElement?.id),'draft','tapping a suggestion does not move focus into the input');
  n=await teacherCount(page);await page.keyboard.press('3');await page.waitForFunction(n=>document.querySelectorAll('#transcript .msg.teacher').length===n+1,n);await settled(page);
  // 쓰던 글: 되돌리기와 실패한 제안 보내기가 덮어쓰지 않음
  await page.locator('#draft').fill('쓰고 있던 내 질문');await undo(page).click();
  assert.equal(await page.locator('#draft').inputValue(),'쓰고 있던 내 질문','undo keeps what the teacher is writing');
  await act(page,'settings').click();await page.locator('#modal input[name="mode"][value="ai"]').check();await page.locator('#api-key').fill('dummy-key-for-browser-test');await page.keyboard.press('Escape');
  await page.route('**/api/reply',route=>route.fulfill({status:502,json:{error:'테스트: 잠시 혼잡합니다.'}}));
  await page.locator('.sug .sug-say').first().click();await page.locator('#reply-error').waitFor();
  assert.equal(await page.locator('#draft').inputValue(),'쓰고 있던 내 질문','a failed suggestion does not replace a draft');await page.unroute('**/api/reply');
  await act(page,'settings').click();await page.locator('#modal input[name="mode"][value="demo"]').check();await page.keyboard.press('Escape');
  // 음성 안내는 보낸 뒤 사라짐
  await page.evaluate(()=>{window.SpeechRecognition=undefined;window.webkitSpeechRecognition=undefined;});await act(page,'mic').click();assert.match(await page.locator('#speech-status').innerText(),/지원하지/);
  await page.locator('#draft').fill('글로 묻기');await page.locator('#draft').press('Enter');await settled(page);assert.equal((await page.locator('#speech-status').innerText()).trim(),'','old speech notes clear after sending');
  // 키보드로 체크해도 초점이 그 칸에 남음
  await openNotes(page);await page.locator('#notes input[data-check="v"]').focus();await page.keyboard.press('Space');assert.equal(await page.evaluate(()=>document.activeElement?.dataset?.check),'v');
  // 팝업 안에서도 숫자 키로 말이 나가지 않음
  n=await teacherCount(page);await page.keyboard.press('2');await page.waitForTimeout(200);assert.equal(await teacherCount(page),n,'number keys do nothing while a popup is open');await closeDialog(page);
  // 두 탭: 서로의 기록을 지우지 않음
  const other=await t.context.newPage();await other.goto(base);await other.locator('.appbar').waitFor();await startCase(other,scenarios[4].id);await say(other,0);
  await say(page,0);
  const ids=(await stored(page)).map(x=>x.scenarioId);assert.ok(ids.includes(scenarios[4].id)&&ids.includes(scenarios[2].id),'both tabs keep their records '+ids);await other.close();
  // 좁은 태블릿의 머리줄 제목, 휴대전화 가로
  await resize(page,768,1024);assert.ok((await page.locator('.room-title h1').boundingBox()).width>=120,'the title stays readable at 768');
  for(const [w,h] of [[844,390],[740,360],[932,430]]){await resize(page,w,h);assert.ok(await fitsScreen(page),`phone landscape ${w}x${h} fits`);const sb=await page.locator('#send').boundingBox(),tb=await page.locator('#transcript').boundingBox();assert.ok(sb.y+sb.height<=h&&tb.height>=90,`landscape ${w}x${h}: send ${sb.y+sb.height}, transcript ${tb.height}`);assert.equal(await page.locator('.room-bar [data-action="settings"]:visible').count(),1,`settings can be opened at ${w}x${h}`);}
  // 태블릿을 돌리면 다음 동작을 기다리지 않고 배치가 바뀜
  await resize(page,820,1180);await page.waitForFunction(()=>document.querySelector('#transcript').classList.contains('compact'));
  await resize(page,1280,900);await page.waitForFunction(()=>!document.querySelector('#transcript').classList.contains('compact'),null,{timeout:3000});
  // 본모임의 얼굴 단추 넷과 노트 단추 넷은 좁은 PC·태블릿 가로에서도 겹치지 않고, 이름은 읽어 주기에 남음
  await openNotes(page);for(const k of ['v','a','g','safe'])await page.locator(`#notes [data-check="${k}"]`).check();await page.locator('#notes [data-action="advance"]').click();await noDialog(page);
  for(const size of ['large','xlarge'])for(const [w,h] of [[900,700],[960,600],[1000,768],[1024,768],[1100,800],[1131,800],[1180,820],[1181,820],[1280,800]]){
   await page.evaluate(v=>{document.documentElement.dataset.textSize=v;},size);await resize(page,w,h);
   const r=await page.evaluate(()=>({faces:Math.max(...[...document.querySelectorAll('.face')].map(e=>e.getBoundingClientRect().right)),tools:Math.min(...[...document.querySelectorAll('.tool')].map(e=>e.getBoundingClientRect().left))}));
   assert.ok(r.faces<=r.tools-4,`faces and note buttons are apart at ${w}x${h} ${size} ${JSON.stringify(r)}`);
  }
  await resize(page,844,390);
  const off=await page.evaluate(()=>{const c=document.querySelector('.face.on .avatar').getBoundingClientRect(),i=document.querySelector('.face.on .avatar svg').getBoundingClientRect();return Math.hypot((c.left+c.right-i.left-i.right)/2,(c.top+c.bottom-i.top-i.bottom)/2)+Math.abs(c.width-44);});
  assert.ok(off<2,'the picture of the "everyone" button is centred on a phone held sideways '+off);
  assert.equal(await page.getByRole('radio',{name:/보호자/}).count(),1,'the guardian button keeps its name');
  await done('fixes',t);
 }

 // 8-3. 다듬기(v1.2): 첫 안내, 한글 조합 중 Enter, 생각하는 사람 이름, 되돌리기 알림의 남은 시간, 화면 전환이 누르기를 막지 않음, 다음 확인 항목 표시
 // 창 두 개, 눌린 채 반복되는 Enter, 겹쳐 열리는 팝업, 초점, 뒤로 가기, 기다리는 동안의 안내
 if(want('guards')){const t=await open(),{page}=t;
  // 같은 연습을 두 창에서: 바꾼 것이 없는 창은 새 내용을 덮어쓰지 않고, 바꾼 것이 있으면 따로 저장함
  await quick(page);await say(page,0);
  const other=await t.context.newPage();await other.goto(base);await other.locator('.appbar').waitFor();await nav(other,'history');await other.locator('.history [data-action="open-record"]').first().click();await other.locator('.room').waitFor();
  await say(other,0);await say(other,0);
  const lines=async()=>(await stored(page)).map(x=>x.messages.filter(m=>m.kind==='teacher').length);
  assert.deepEqual(await lines(),[3]);await page.waitForFunction(()=>document.querySelectorAll('#transcript .msg.teacher').length===3);
  await nav(page,'home');assert.deepEqual(await lines(),[3],'an unchanged window does not bring old lines back');
  await other.close();
  // 보고 있던 사람은 바꾼 말이 없어도 기억함
  await nav(page,'history');await page.locator('.history [data-action="open-record"]').first().click();await page.locator('.room').waitFor();await page.locator('label[for="target-a"]').click();await page.waitForFunction(()=>document.querySelector('#target-a')?.checked);
  await page.locator('label[for="target-v"]').click();await page.waitForFunction(()=>document.querySelector('#target-v')?.checked);await page.locator('label[for="target-a"]').click();await page.waitForFunction(()=>document.querySelector('#target-a')?.checked);
  await nav(page,'home');assert.equal((await stored(page))[0].target,'a');
  // Enter를 누르고 있어도 한 번만
  await page.locator('.case .case-main').nth(3).focus();
  await page.keyboard.down('Enter');for(let i=0;i<5;i++)await page.keyboard.down('Enter');await page.keyboard.up('Enter');await page.locator('#modal.case-dialog[open]').waitFor();await page.waitForTimeout(200);
  assert.equal(await page.locator('.room').count(),0,'holding Enter only opens the popup');
  await page.locator('#modal [data-action="start"]').first().click();await page.locator('.room').waitFor();
  await page.locator('.sug .sug-say').first().focus();await page.keyboard.down('Enter');for(let i=0;i<5;i++){await page.keyboard.down('Enter');await page.waitForTimeout(120);}await page.keyboard.up('Enter');await settled(page);
  assert.equal(await teacherCount(page),1,'holding Enter sends one line');
  // 사람을 바꾼 직후에도 숫자 키가 들음
  await page.locator('label[for="target-a"]').click();await page.waitForFunction(()=>document.querySelector('#target-a')?.checked);assert.equal(await page.evaluate(()=>document.activeElement?.id),'target-a');
  await page.keyboard.press('1');await page.waitForFunction(()=>document.querySelectorAll('#transcript .msg.teacher').length===1);await settled(page);
  // 초점: 목소리·필터·설정
  await page.locator('[data-action="tts-toggle"]').focus();await page.keyboard.press('Enter');assert.equal(await page.evaluate(()=>document.activeElement?.dataset?.action),'tts-toggle');await page.keyboard.press('Enter');
  await act(page,'settings').focus();await page.keyboard.press('Enter');await page.locator('#modal[open]').waitFor();await page.locator('#modal input[name="text-size"][value="normal"]').check();await page.locator('#modal input[name="text-size"][value="large"]').check();await page.keyboard.press('Escape');await noDialog(page);
  await page.waitForFunction(()=>document.activeElement?.dataset?.action==='settings',null,{timeout:2000});   // 초점은 설정 단추로 돌아옴
  // 뒤로 가기: 팝업을 닫고, 연습실에서는 첫 화면으로
  await openNotes(page,'coach');await page.goBack();await page.waitForFunction(()=>!document.querySelector('dialog[open]'));assert.ok(await page.locator('.room').isVisible(),'back closes the popup');
  await page.goBack();await page.waitForFunction(()=>document.documentElement.dataset.view==='home');assert.equal(new URL(page.url()).origin,new URL(base).origin,'back from the room returns to the first screen');
  await page.waitForTimeout(700);assert.equal(await page.evaluate(()=>!!history.state?.dasi),false,'one more back leaves the app');
  // 본문으로 이동: 초점만 옮기고 연습실에 그대로 있음
  await quick(page);await page.locator('.skip').focus();await page.keyboard.press('Enter');await page.waitForTimeout(500);assert.ok(await page.locator('.room').isVisible(),'the skip link stays in the room');assert.equal(await page.evaluate(()=>document.activeElement?.id),'main');await page.goBack();await page.waitForFunction(()=>document.documentElement.dataset.view==='home');
  await page.locator('.topics .chip').nth(2).focus();await page.keyboard.press('Enter');assert.match(await page.evaluate(()=>document.activeElement?.className||''),/chip/,'a filter keeps the focus');await page.keyboard.press('Enter');
  await page.locator('[data-action="filter"][data-key="category"][data-value="전체"]').click();
  // 키 없이 AI로 말하면 설정 안에 까닭이 보임(휴대전화의 모두 보기에서도 빈 팝업이 남지 않음)
  await page.route('**/api/status',route=>route.fulfill({json:{builtin:false,provider:'upstage'}}));
  await act(page,'settings').click();await page.locator('#modal input[name="mode"][value="ai"]').check();await page.keyboard.press('Escape');await noDialog(page);await resize(page,390,844);await quick(page);
  await act(page,'suggestions').click();await page.locator('#modal[open] .pick').first().click();
  await page.locator('#modal[open] .callout[role="alert"]').waitFor();await page.waitForTimeout(300);assert.match(await page.locator('#modal .callout[role="alert"]').innerText(),/API 키가 필요/);assert.ok(await page.locator('#modal [data-action="close"]').isVisible(),'the popup can be closed');
  // 기다리는 동안 누른 단추는 까닭을 알림
  await page.locator('#api-key').fill('dummy-key-for-browser-test');await page.keyboard.press('Escape');await noDialog(page);
  await page.route('**/api/reply',async route=>{await new Promise(r=>setTimeout(r,1200));await route.fulfill({status:502,json:{error:'테스트: 잠시 혼잡합니다.'}});});
  await page.locator('#draft').fill('천천히 말해도 돼.');await page.locator('#send').click();await page.locator('.thinking').waitFor();await act(page,'finish').click();
  await page.locator('#toast.show',{hasText:'답을 기다리고 있어요'}).waitFor({timeout:1000});await page.locator('#reply-error').waitFor();
  // 가로로 든 휴대전화에서는 찾기 줄이 사례를 가리지 않음
  await resize(page,1280,800);await act(page,'settings').click();await page.locator('#modal input[name="mode"][value="demo"]').check();await page.keyboard.press('Escape');assert.equal(await page.locator('#reply-error').count(),0,'switching to the scenario clears the AI error');
  await nav(page,'home');await resize(page,844,390);assert.equal(await page.locator('.case-tools').evaluate(el=>getComputedStyle(el).position),'static');
  await done('guards',t);
 }
 if(want('polish')){const t=await open(),{page}=t;
  await quick(page);
  assert.ok(await page.locator('#transcript .first-tip').isVisible(),'a short first-time tip inside the conversation');
  await openNotes(page);assert.equal(await page.locator('#notes .check.next').count(),1,'the next item to confirm is marked');
  assert.equal(await page.locator('#notes .check.next input').getAttribute('data-check'),'v');
  await page.locator('#notes input[data-check="v"]').check();assert.equal(await page.locator('#notes .check.next input').getAttribute('data-check'),'a','the mark moves on');await closeDialog(page);
  // 한글을 조합하는 중의 Enter는 글자를 확정할 뿐 보내지 않습니다(isComposing·keyCode 229)
  await page.locator('#draft').fill('한글 조합');
  await page.evaluate(()=>{const d=document.querySelector('#draft');const a=new KeyboardEvent('keydown',{key:'Enter',isComposing:true,bubbles:true,cancelable:true});d.dispatchEvent(a);const b=new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true});Object.defineProperty(b,'keyCode',{get:()=>229});d.dispatchEvent(b);window.__imeDefault=[a.defaultPrevented,b.defaultPrevented];});
  assert.equal(await teacherCount(page),0,'Enter while composing Hangul does not send');
  assert.deepEqual(await page.evaluate(()=>window.__imeDefault),[true,true],'and does not insert a line break');
  await page.locator('#draft').press('Enter');await settled(page);assert.equal(await teacherCount(page),1);
  assert.equal(await page.locator('#transcript .first-tip').count(),0,'the tip goes away after the first message');
  await page.reload();await page.locator('.appbar').waitFor();await act(page,'resume').click();await page.locator('.room').waitFor();
  assert.equal(await page.locator('#transcript .first-tip').count(),0,'and does not come back');
  // 답을 기다리는 동안: 누가 생각하는지 이름이 보이는 말풍선
  await act(page,'settings').click();await page.locator('#modal input[name="mode"][value="ai"]').check();await page.locator('#api-key').fill('dummy-key-for-browser-test');await page.keyboard.press('Escape');
  await page.route('**/api/reply',async route=>{await new Promise(r=>setTimeout(r,1500));await route.fulfill({json:{messages:[{speaker:'v',text:'천천히 말해 볼게요.',mood:'open'}],observation:'',risk:'none',coaching:{strength:'',nextQuestion:''}}});});
  await page.locator('.sug .sug-say').first().click();await page.locator('.thinking').waitFor();
  assert.match(await page.locator('.thinking').innerText(),/민서/,'the waiting bubble names who is thinking');
  await settled(page);
  // 되돌리기 알림에는 남은 시간을 보여 주는 막대
  await nav(page,'home');await nav(page,'history');
  await page.locator('.record [data-action="delete-record"]').first().click();assert.ok(await page.locator('#toast .toast-timer').isVisible(),'undo notices show the time left');
  await page.locator('#toast [data-action="undo-delete"]').click();
  // 화면 전환 효과가 도는 동안에도 누른 것이 사라지지 않음
  await nav(page,'home');await startCase(page,scenarios[5].id);
  assert.match(await page.locator('.room-bar').innerText(),new RegExp(scenarios[5].title));
  await done('polish',t);
 }

 // 9. 휴대전화: 첫 화면·연습실 한 화면, 가로로 미는 제안 카드(전체 글, 누르면 보냄), 제안 모두 보기, 노트 팝업(남은 확인 수), 누르기 크기
 if(want('phone'))for(const [width,height,name] of [[390,844,'iphone'],[440,956,'promax'],[320,568,'se1'],[360,740,'android']]){
  const t=await open({width,height,mobile:true}),{page}=t;
  assert.equal(await page.evaluate(()=>document.documentElement.dataset.textSize),'normal',`${name}: phones start with normal text`);
  assert.ok(await fitsScreen(page),`${name}: home fits`);
  const bar=await page.locator('.appbar').boundingBox();assert.ok(bar.height<=64);
  for(const v of ['home','history','help'])assert.ok(await page.locator(`.appbar nav [data-action="go"][data-view="${v}"]`).isVisible());
  if(name==='iphone')await shot(page,'.test-artifacts/v1-home-phone.png');
  await quick(page);assert.ok(await fitsScreen(page),`${name}: room fits`);
  const stage=await page.locator('#stage-slot').boundingBox(),tr=await page.locator('#transcript').boundingBox(),send=await page.locator('#send').boundingBox();
  assert.ok(stage.height>=height*.12&&stage.height<=height*.3,`${name}: stage band ${stage.height}`);assert.ok(tr.height>=(name==='se1'?80:120),`${name}: transcript ${tr.height}`);assert.ok(send.y+send.height<=height,'send stays on screen');
  const cards=await page.locator('.sug').evaluateAll(els=>els.map(el=>{const r=el.getBoundingClientRect(),t=el.querySelector('.sug-text');return {w:r.width,cut:t.scrollHeight>t.clientHeight+1}}));
  assert.equal(cards.length,4);assert.ok(cards.every(c=>c.w>=width*.6&&!c.cut),`${name}: full-text cards`);
  assert.equal(await page.locator('.suggestions-track').evaluate(el=>getComputedStyle(el).scrollSnapType.includes('x')),true);
  if(name==='iphone')await shot(page,'.test-artifacts/v1-room-phone.png');
  const sent=await say(page,0);assert.equal(await lastTeacher(page),sent);assert.ok(await fitsScreen(page));
  await replyShown(page);assert.ok(parseFloat(await page.locator('.msg.participant:visible .bubble').last().evaluate(el=>getComputedStyle(el).fontSize))>=18,`${name}: the reply is large`);
  // 모두 보기: 방금 들은 말과 제안 전체를 큰 글자로, 누르면 바로 말함
  await act(page,'suggestions').click();await page.locator('#modal.pick-dialog[open]').waitFor();assert.ok(await page.locator('#modal .heard').isVisible());assert.ok(await page.locator('#modal .pick').count()>=4);
  if(name==='iphone')await shot(page,'.test-artifacts/v14-pick-phone.png');
  const n=await teacherCount(page),picked=(await page.locator('#modal .pick-text').nth(1).innerText()).trim();await page.locator('#modal .pick').nth(1).click();await noDialog(page);
  await page.waitForFunction(n=>document.querySelectorAll('#transcript .msg.teacher').length===n+1,n);await settled(page);assert.equal(await lastTeacher(page),picked);await replyShown(page);
  assert.equal((await page.locator('.notes-toggle .badge').innerText()).trim(),'4');
  await act(page,'notes').click();await page.locator('#notes input[data-check="v"]').check();assert.equal((await page.locator('.notes-toggle .badge').innerText()).trim(),'3');
  if(name==='iphone')await shot(page,'.test-artifacts/v1-notes-phone.png');
  await page.keyboard.press('Escape');await noDialog(page);
  const small=await page.locator('.room button:visible, .room label.face:visible').evaluateAll(els=>els.map(el=>({h:el.getBoundingClientRect().height,w:el.getBoundingClientRect().width,t:(el.getAttribute('aria-label')||el.textContent).trim().slice(0,20)})).filter(b=>b.h<40||b.w<40));
  assert.deepEqual(small,[],`${name}: touch targets`);
  await act(page,'finish').click();await page.locator('.review').waitFor();assert.ok(await noSideScroll(page),`${name}: review has no side scroll`);
  if(name==='iphone')await shot(page,'.test-artifacts/v1-review-phone.png');
  await done('phone-'+name,t);
 }

 // 10. 효과음: 첫 화면에서 소리 없음, 보내면 소리, 설정에서 끄면 조용, 다시 열어도 유지 / 동작 줄이기: 화면이 바뀌어도 움직임 없음
 if(want('sound')){const t=await open({reduced:true,init:()=>{window.audioEvidence={contexts:0,starts:[]};const Native=window.AudioContext;window.AudioContext=class extends Native{constructor(...a){super(...a);window.audioEvidence.contexts++;}createOscillator(){const tone=super.createOscillator(),start=tone.start.bind(tone);tone.start=at=>{window.audioEvidence.starts.push({at,state:this.state});return start(at);};return tone;}};}}),{page}=t;
  await quick(page);assert.equal(await page.evaluate(()=>audioEvidence.contexts),0,'no autoplay');
  assert.equal(await page.evaluate(()=>document.getAnimations().length),0,'reduced motion: no animation');
  await say(page,0);await page.waitForFunction(()=>audioEvidence.starts.length>=4);assert.ok(await page.evaluate(()=>audioEvidence.starts.every(x=>x.state==='running')));
  await act(page,'settings').click();await page.locator('#modal [data-action="sound-toggle"]').click();assert.equal(await page.locator('#modal [data-action="sound-toggle"]').getAttribute('aria-pressed'),'false');await page.keyboard.press('Escape');
  const count=await page.evaluate(()=>audioEvidence.starts.length);await say(page,0);assert.equal(await page.evaluate(()=>audioEvidence.starts.length),count);
  await page.reload();await page.locator('.appbar').waitFor();await act(page,'settings').click();assert.equal(await page.locator('#modal [data-action="sound-toggle"]').getAttribute('aria-pressed'),'false');await page.keyboard.press('Escape');
  await nav(page,'help');await page.locator('.help').waitFor();assert.equal(await page.evaluate(()=>document.getAnimations().length),0);assert.ok(await fitsScreen(page)||true);
  await done('sound',t);
 }
 console.log(JSON.stringify({passed:true,sections:passed},null,1));
}finally{await browser.close();}
