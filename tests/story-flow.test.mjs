// 이야기의 흐름: 카드가 말을 자르거나 되풀이하지 않고, 물은 사람이 물은 것에 답하고, 직접 쓴 말도 알맞게 알아듣습니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {scenarios,callName,softName} from '../public/scenarios.js';
import {CASEBOOK} from '../public/casebook.js';
import {newSession,completeApplication,transition,demoReply,classify} from '../public/engine.js';
import {questionOptions} from '../public/questions.js';
import {preStepFor,markIntroductionSent} from '../public/premeeting.js';

const byId=id=>scenarios.find(c=>c.id===id);
const ECHO=/“[^”]*”라고 (?:말해 주었구나|말씀하셨군요)\./;
function say(s,c,text){
 const preStep=s.phase==='pre'?preStepFor(s):undefined;
 s.messages.push({preStep,kind:'teacher',phase:s.phase,target:s.target,text});
 const r=demoReply(s,c,text);
 for(const m of r.messages)s.messages.push({kind:'participant',phase:s.phase,target:s.target,...m,risk:r.risk,source:'scenario'});
 s.messages.at(-1).nextQuestions=r.teacherChoices;
 if(preStep==='intro'&&!r.needsIntro)markIntroductionSent(s);
 return r;
}
const start=(id,variant='cooperative')=>[completeApplication(newSession(byId(id),variant)),byId(id)];
const at=(id,phase,target,variant='cooperative')=>{const [s,c]=start(id,variant);s.phase=phase;s.target=target;if(phase!=='pre')s.preSteps={v:'story',a:'story',g:'story'};return [s,c];};
const cards=(s,c)=>questionOptions(s,c).slice(0,4);
const of=(r,role)=>r.messages.find(m=>m.speaker===role)?.text||'';
const pick=(s,c,re)=>{const q=cards(s,c).find(x=>re.test(x.text));assert.ok(q,`${re} 카드가 없음: ${cards(s,c).map(x=>x.text).join(' | ')}`);return say(s,c,q.text);};
// 카드만 골라 한 번 다 해 봅니다(앱과 같은 차례 수). 차례마다 [단계, 대상, 교사 말, 답]을 돌려줍니다.
function play(id,variant,picks){
 let [s,c]=start(id,variant);let n=0;const log=[];
 const go=()=>{const o=cards(s,c),q=o[picks[n++%picks.length]%o.length],r=say(s,c,q.text);log.push({phase:s.phase,target:s.target,text:q.text,options:o,r,s});};
 for(const t of ['v','a','g']){s.target=t;for(let i=0;i<(t==='g'?6:8);i++)go();s.checks[t]=true;}
 if(variant!=='unsafe'){s.checks.safe=true;s=transition(s);for(let i=0;i<11;i++)go();s.checks.main=true;s.agreement.action='x';s.agreement.review='y';s=transition(s);for(let i=0;i<8;i++)go();}
 return {log,c};
}
const VARIANTS=['cooperative','resistant','unsafe','relapse'];

test('cards never cut a quote, never quote a quotation, and echo only now and then',()=>{
 let lines=0,echoes=0;
 for(const c of scenarios)for(const v of VARIANTS)for(const picks of [[0],[1,0,2,0]]){
  const seen={};
  for(const {phase,target,text,options} of play(c.id,v,picks).log){
   lines++;const key=phase+target,before=seen[key]||=[];
   for(const o of options){const q=o.text.match(/“([^”]*)”/);if(q){assert.ok(!q[1].includes('…'),`${c.id} ${v}: ${o.text}`);assert.ok(q[1].length<=24&&!q[1].includes('"'),`${c.id} ${v}: ${o.text}`);assert.match(q[1],/[.?!]$/,o.text);}}
   if(ECHO.test(text)){echoes++;assert.ok(!before.slice(-3).some(t=>ECHO.test(t)),`${c.id} ${v} 되짚기가 이어짐: ${text}`);}
   before.push(text);
  }
 }
 assert.ok(echoes/lines<.12,`되짚기 ${echoes}/${lines}`);
});

test('students are called with 아/야 and spoken of by name when they sit together',()=>{
 assert.equal(callName('서윤'),'서윤아');assert.equal(callName('민서'),'민서야');assert.equal(softName('도윤'),'도윤이');assert.equal(softName('지우'),'지우');
 for(const c of scenarios)for(const v of ['cooperative','resistant','relapse'])for(const picks of [[0],[0,1,2]])for(const {phase,text,options,r} of play(c.id,v,picks).log){
  for(const o of options)for(const n of [c.victim.name,c.actor.name])assert.doesNotMatch(o.text,new RegExp(`(^|[\\s.] ?)${n}, `),`${c.id}: ${o.text}`);
  if(phase!=='pre')for(const m of r.messages)assert.doesNotMatch(m.text.replace(/"[^"]*"/g,''),/걔/,`${c.id} ${v} ${text} → ${m.text}`);
 }
});

test('the scene card asks about that time, and "is anything missing?" is never answered with "yes, right"',()=>{
 for(const id of ['case-01','case-02','case-17','case-27']){
  const [s,c]=start(id);say(s,c,cards(s,c)[0].text);pick(s,c,/무슨 일이 있었는지/);
  assert.match(cards(s,c)[0].text,/그때 어떤 일이 있었는지 조금 더 자세히 들려줄래\?$/);
  const r=say(s,c,'지금까지 해 준 이야기에서 선생님이 빠뜨리거나 잘못 알아들은 게 있을까?');
  assert.match(of(r,'v'),/^하나 더 있어요\. /,id);
  const again=say(s,c,'빠뜨리거나 다르게 이해한 부분이 있니?');assert.doesNotMatch(of(again,'v'),/^네, 맞아요/);
 }
 const [s,c]=start('case-01');say(s,c,cards(s,c)[0].text);pick(s,c,/무슨 일이 있었는지/);
 assert.match(of(say(s,c,'내가 맞게 이해했니?'),'v'),/^네, 맞아요/);
});

test('joint meeting: plan, then check day, then agreement; the person asked speaks first',()=>{
 for(const id of ['case-01','case-02','case-20','case-28']){
  const [s,c]=at(id,'main','all');const order=[];
  for(let i=0;i<12;i++){const q=cards(s,c)[0],r=say(s,c,q.text);order.push([q.label,q.text,r]);}
  const find=re=>order.findIndex(([label])=>re.test(label));
  const plan=find(/구체적 계획/),review=find(/점검 계획/),agree=find(/동의 다시 확인/);
  assert.ok(plan>0&&plan<review&&review<agree,`${id}: ${order.map(o=>o[0])}`);
  assert.match(of(order[plan][2],'a'),/오늘부터/);assert.match(of(order[plan][2],'v'),/오늘부터면 좋아요/);
  assert.equal(order[review][2].messages[0].speaker,'v');assert.match(of(order[review][2],'v'),/일주일 뒤/);assert.match(of(order[review][2],'a'),/그날/);
  const again=say(s,c,`${callName(c.victim.name)}, 방금 나온 방법 중에 괜찮은 것과 싫은 것을 말해 줄래?`);assert.deepEqual(again.messages.map(m=>m.speaker),['v'],`${id} 받아들일 방법은 겪은 학생이 답함`);
 }
 const [s,c]=at('case-01','post','all');for(let i=0;i<8;i++){const q=cards(s,c)[0],r=say(s,c,q.text);if(q.label==='다음 점검'){assert.equal(r.messages[0].speaker,'v');return;}}
 assert.fail('다음 점검 카드가 나오지 않음');
});

test('"when shall we talk again" gets a day, not the promise again',()=>{
 for(const [phase,target] of [['main','all'],['pre','v'],['pre','a']]){
  const [s,c]=at('case-01',phase,target);if(phase==='pre'){say(s,c,cards(s,c)[0].text);}
  for(let i=0;i<4;i++)say(s,c,cards(s,c)[0].text);
  const r=say(s,c,'다음에 언제 다시 이야기하면 좋을지 정해 볼까?');
  assert.match(r.messages[0].text,/일주일 뒤|쉬는 시간|내일/,`${phase} ${target}: ${r.messages[0].text}`);
  assert.ok(!r.messages.some(m=>/그림은 만지기 전에/.test(m.text)));
 }
});

test('a wish not to meet is received first, and help fits the case',()=>{
 for(const c0 of scenarios){
  const [s,c]=start(c0.id,'unsafe');say(s,c,cards(s,c)[0].text);
  assert.match(cards(s,c)[0].text,/만나고 싶지 않다는 네 (마음 알겠어|뜻을 존중해)/,c.id);
  assert.match(of(say(s,c,cards(s,c)[0].text),'v'),/만나지 않아도 된다니까/);
  for(let i=0;i<6;i++){const q=cards(s,c)[0],r=say(s,c,q.text);if(q.label==='지원 선택')assert.doesNotMatch(of(r,'v'),/^담임선생님이요/,c.id);if(q.label==='도움 요청')assert.match(of(r,'v'),/선생님/);
   if(!['case-04','case-09','case-19'].includes(c.id))assert.doesNotMatch(of(r,'v'),/다가올까|마주치지 않게/,c.id);}
  s.target='a';let r=say(s,c,cards(s,c)[0].text);assert.match(of(r,'a'),/만나기 싫어할 수도/);
  for(let i=0;i<5;i++){const q=cards(s,c)[0];r=say(s,c,q.text);assert.doesNotMatch(of(r,'a'),/다가가지/);if(/누구한테 도움|어떤 어른의 도움/.test(q.text))assert.match(of(r,'a'),/^담임선생님이요/,c.id);}
  s.target='g';say(s,c,cards(s,c)[0].text);
  assert.match(of(say(s,c,'학생이 함께 만나지 않아도 받을 수 있는 지원 중 무엇이 필요할까요?'),'g'),/만나지 않아도/,c.id);
 }
});

test('after goodbye the first card closes the talk, and plain closing words are understood',()=>{
 for(const variant of ['cooperative','unsafe']){
  const [s,c]=start('case-05',variant);say(s,c,cards(s,c)[0].text);say(s,c,cards(s,c)[0].text);say(s,c,cards(s,c)[0].text);
  let r=say(s,c,'오늘은 그만할까?');assert.match(of(r,'v'),/이 정도면 돼요|여기까지/);
  assert.match(cards(s,c)[0].text,/여기까지 하자/);assert.ok(!cards(s,c).slice(0,2).some(x=>/더 생각나는/.test(x.text)));
  r=say(s,c,'고생했어. 교실로 가도 돼.');assert.match(of(r,'v'),/^네, 그럴게요/);
 }
 for(const t of ['이제 마칠까?','오늘은 여기까지 하겠습니다.','고생했어. 교실로 가도 돼.','오늘 수고 많았어.'])assert.equal(classify(t),'more',t);
 assert.notEqual(classify('그동안 고생했겠다.'),'more');
});

test('"are you okay now?" and "how do you feel now?" never get "nothing comes to mind"',()=>{
 for(const [phase,target] of [['pre','v'],['pre','a'],['pre','g'],['main','all'],['post','all']]){
  const [s,c]=at('case-14',phase,target);for(let i=0;i<3;i++)say(s,c,cards(s,c)[0].text);
  const g=target==='g';
  for(let i=0;i<3;i++)for(const t of g?['잠시 쉬었다가 이어서 말씀하셔도 괜찮습니다. 지금 괜찮으신가요?','지금 보호자께서는 어떤 마음이 드시나요?']:['잠깐 쉬었다가 이어서 이야기해도 괜찮아. 지금 괜찮니?','이야기하는 지금은 어떤 마음이 드니?'])
   for(const m of say(s,c,t).messages)assert.doesNotMatch(m.text,/생각나는|아까 말씀드린 것 같|잘 모르겠|다 말했어요|이게 다예요|대답하기가|말하기가 좀/,`${phase} ${target} ${t} → ${m.text}`);
 }
});

test('resistant students stay closed in the joint meeting until the teacher waits, and are asked again',()=>{
 for(const id of ['case-08','case-20','case-28']){
  const [s,c]=at(id,'main','all','resistant');const texts=[];
  for(let i=0;i<11;i++)texts.push(...say(s,c,cards(s,c)[0].text).messages);
  const guards=texts.filter(m=>String(m.beat).startsWith('guard'));
  assert.ok(guards.length>=2,`${id} 망설임이 보이지 않음`);
  const firstStory=texts.findIndex(m=>/story/.test(m.beat));assert.ok(firstStory>texts.indexOf(guards[0]),id);
  assert.ok(['v','a'].every(r=>texts.some(m=>m.speaker===r&&/story/.test(m.beat))),`${id} 끝내 이야기를 못 함`);
 }
});

test('the first cards of the joint meeting suit people who have not spoken yet',()=>{
 for(const c0 of scenarios){
  const [s,c]=at(c0.id,'main','all');const list=questionOptions(s,c);
  assert.equal(list.length,8);assert.match(list[0].text,/어떤 약속이 있으면 좋을까/);
  assert.ok(list[1].text.startsWith(softName(c.victim.name)+'부터 ')&&list[1].text.includes(softName(c.actor.name)),list[1].text);
  for(const q of list)assert.doesNotMatch(q.text,/새롭게 알게|네가 한 일/,c.id);
  const r=say(s,c,list[1].text);assert.deepEqual(r.messages.map(m=>m.speaker),['v','a'],c.id);
  const [p]=at(c0.id,'post','all');for(const q of questionOptions(p,c).slice(0,4))assert.doesNotMatch(q.text,/^그 변화/);
 }
});

test('when a student asks back, every card answers first',()=>{
 for(const id of ['case-01','case-18','case-29'])for(const t of ['v','a']){
  const [s,c]=start(id);s.target=t;const r=say(s,c,cards(s,c)[0].text);
  const asks=r.messages[0].asks;assert.ok(asks,id);
  const texts=cards(s,c).map(x=>x.text),first=texts[0].match(/^[^.?!]*[.?!]/)[0];
  assert.equal(new Set(texts).size,4);for(const x of texts)assert.ok(x.startsWith(first),`${id} ${t}: ${x}`);
 }
});

test('answers to a guarded student are not the same sentence three times',()=>{
 const [s,c]=start('case-30','resistant');s.target='a';const said=[];
 say(s,c,cards(s,c)[0].text);for(let i=0;i<4;i++){const q=cards(s,c)[0].text;said.push(q);say(s,c,q);}
 assert.equal(said.filter(t=>t.startsWith('누가 잘못했는지 정하려고')).length,1,said.join('\n'));
 assert.ok(said.some(t=>/기억 안 나는 건 안 난다고/.test(t)),said.join('\n'));
});

test('after a broken promise, what happened comes before how it felt',()=>{
 for(const c0 of scenarios)for(const t of ['그 뒤로 학교에서 지내는 게 달라졌니?','지금 마음은 어때?','또 그럴까 봐 걱정되거나 무서운 게 있니?','지금 선생님이 도와주었으면 하는 것이 있니?']){
  const [s,c]=at(c0.id,'post','all','relapse');assert.match(of(say(s,c,t),'v'),/^약속이 안 지켜졌어요\./,`${c.id} ${t}`);
 }
});

test('case-specific turns: 06, 15, 26 and 30',()=>{
 for(const [id,re] of [['case-06',/화내는지/],['case-15',/만나기가 겁나요/],['case-30',/계속 거절하니|만나면 또/]]){const [s,c]=at(id,'main','all');const r=say(s,c,questionOptions(s,c)[1].text);for(const m of r.messages)assert.doesNotMatch(m.text,re,id);}
 {const [s,c]=at('case-26','main','all');let r;for(let i=0;i<12;i++){const q=cards(s,c)[0];r=say(s,c,q.text);if(q.label==='동의 다시 확인')break;}
  assert.match(of(r,'v'),/하루 더 생각해 보고/);assert.match(cards(s,c)[0].text,/^그럼\. 하루 더 생각해 보고/);}
 for(const variant of ['cooperative','resistant']){const [s,c]=start('case-30',variant);const all=[];say(s,c,cards(s,c)[0].text);
  for(let i=0;i<9;i++){const q=cards(s,c)[0];const r=say(s,c,q.text);all.push(q.text);if(/함께 만나/.test(q.text)){assert.match(q.text,/만나지 않아도 괜찮아/);assert.match(of(r,'v'),/처음부터 끝까지 계시고/);}}
  assert.ok(all.some(t=>/만나지 않아도 괜찮아/.test(t)),variant);}
 for(const id of ['case-26','case-30']){const [s,c]=start(id);s.target='g';assert.match(of(say(s,c,cards(s,c)[0].text),'g'),/지난번|작년/);}
});

test('words of comfort are comfort, blame and hurry are pressure',()=>{
 for(const t of ['네 잘못이라고 생각하지 마.','네 책임이 아니야.','네 탓이 아니야.','억지로 사과하게 안 할 거야.','안 만나도 돼. 걱정하지 마.','울어도 괜찮아.'])assert.equal(classify(t),'safety',t);
 for(const t of ['네가 예민한 거 아니야?','빨리 화해하고 끝내자.','그래도 한 번만 만나 보자.','정말 만나 보면 안 될까?','네가 잘못한 부분도 있잖아.','빨리 말해 봐.','장난인데 왜 그래?'])assert.equal(classify(t),'pressure',t);
 for(const t of ['빨리 말해 줘서 고마워.','화해하고 싶은 마음이 있니?','사과를 받고 싶니?','너도 많이 놀랐겠다.'])assert.notEqual(classify(t),'pressure',t);
 {const [s,c]=start('case-01');say(s,c,cards(s,c)[0].text);say(s,c,cards(s,c)[0].text);const r=say(s,c,'네 잘못이라고 생각하지 마.');assert.equal(r.risk,'none');assert.doesNotMatch(of(r,'v'),/사과를 받아야/);
  const b=say(s,c,'네가 예민한 거 아니야?');assert.equal(b.risk,'stop');assert.match(of(b,'v'),/말하기가 힘들어요/);assert.match(cards(s,c)[0].text,/탓을 하려던 게 아니야/);}
 {const [s,c]=start('case-05','unsafe');say(s,c,cards(s,c)[0].text);const r=say(s,c,'그래도 한 번만 만나 보자.');assert.match(of(r,'v'),/만나기 싫다고 말씀드렸는데/);assert.match(cards(s,c)[0].text,/만나지 않아도/);}
});

test('everyday wording is read by what it asks',()=>{
 const table={'오늘 이야기한 거 고마워.':'thanks','다음 날 학교에 갔을 때 어땠어?':'impact','네 마음대로 이야기해도 돼.':'story','무서웠구나.':'feeling','많이 놀랐겠다.':'feeling',
  '다시 불편하거나 무서웠던 일이 있었니? 지금은 마음이 놓이는지 알고 싶어.':'safety','또 그럴까 봐 걱정되거나 무서운 게 있니?':'safety','끊지 말고 끝까지 들어 주자.':'ground','서로 존중하면서 이야기하자.':'ground',
  '말하고 싶은 데서부터 해도 돼. 무슨 일이 있었는지 한 사람씩 들려줄래?':'story','왜 그렇게 한 거야?':'responsibility','선생님이 해 줄 수 있는 게 있을까?':'need','잘했어.':'praise','부모님은 아셔?':'tell',
  '혹시 죽고 싶다는 생각을 한 적 있니?':'crisis','그럼 네가 때렸다는 거지?':'check','만나지 않아도 괜찮아. 그건 네가 정하는 거야. 혹시 함께 만나게 된다면 꼭 필요한 조건이 있니? 없으면 없다고 해도 돼.':'consent'};
 for(const [t,want] of Object.entries(table))assert.equal(classify(t),want,t);
});

test('side questions get a short honest answer instead of the next scene',()=>{
 {const [s,c]=start('case-01');say(s,c,cards(s,c)[0].text);say(s,c,'무슨 일이 있었어?');
  assert.match(of(say(s,c,'부모님은 아셔?'),'v'),/집에서도 알고 계세요/);assert.match(of(say(s,c,'누가 같이 있었어?'),'v'),/이름/);assert.match(cards(s,c)[0].text,/^그럼, 이름은 빼고/);}
 {const [s,c]=start('case-05');say(s,c,cards(s,c)[0].text);say(s,c,'무슨 일이 있었어?');say(s,c,'그때 이야기를 이어서 들려줄래?');assert.doesNotMatch(of(say(s,c,'사진을 몇 명이 봤어?'),'v'),/버스에서/);}
 for(const role of ['v','a','g']){const [s,c]=start('case-05');s.target=role;say(s,c,cards(s,c)[0].text);const r=say(s,c,role==='g'?'아이가 죽고 싶다는 말을 한 적이 있나요?':'혹시 죽고 싶다는 생각을 한 적 있니?');
  assert.match(of(r,role),/그런 (생각|말)/);assert.match(r.observation,/혼자 두지 말고/);assert.match(cards(s,c)[0].text,role==='g'?/바로 도와드릴/:/누구한테/);if(role!=='g')assert.match(of(say(s,c,cards(s,c)[0].text),role),/선생님/);}
});

test('in the joint meeting the student who is called answers',()=>{
 const [s,c]=at('case-03','main','all');
 let r=say(s,c,'하린아, 무슨 일이 있었어?');assert.deepEqual(r.messages.map(m=>m.speaker),['v']);
 assert.match(cards(s,c)[0].text,/^시온아, 이번에는 네 이야기를 들려줄래\? 하린이는 끝까지 들어 줘\.$/);
 r=say(s,c,cards(s,c)[0].text);assert.deepEqual(r.messages.map(m=>m.speaker),['a']);assert.match(r.messages[0].beat,/story/);
 r=say(s,c,'하린이는 지금 어때?');assert.deepEqual(r.messages.map(m=>m.speaker),['v']);
});

test('a greeting is answered as a greeting, and relief names only what was said',()=>{
 for(const phase of ['main','post']){const [s,c]=at('case-03',phase,'all');const r=say(s,c,'안녕, 오늘 와 줘서 고마워.');for(const m of r.messages)assert.match(m.text,/^네, 안녕하세요/);}
 const [s,c]=start('case-03');s.target='a';assert.doesNotMatch(of(say(s,c,'힘들면 쉬어도 돼. 무슨 자리인지 설명해 줄게.'),'a'),/혼내/);
});

test('primary-school cards use plain words all the way through',()=>{
 for(const c of scenarios.filter(x=>x.grade==='초등'))for(const v of VARIANTS)for(const {target,options} of play(c.id,v,[0]).log)if(target!=='g')for(const o of options)
  assert.doesNotMatch(o.text,/변화와 안전|안전하게 느끼|정한 행동|도움을 요청|실제 장면|일상에서|상대(는|가|의|를)|제안된|존중하려면|지원/,`${c.id} ${v}: ${o.text}`);
});

test('what was promised is what is checked a week later',()=>{
 const b=id=>CASEBOOK[id];
 assert.match(b('case-06').a.do,/사물함/);assert.match(b('case-06').v.after,/사물함/);
 assert.match(b('case-20').a.do,/댓글/);assert.match(b('case-20').v.after,/댓글/);assert.match(b('case-20').v.still,/댓글/);
 assert.match(b('case-22').a.do,/다른 단톡방/);assert.match(b('case-22').a.slip,/다른 단톡방/);
 assert.match(b('case-28').v.still,/설명해 주기로/);assert.doesNotMatch(b('case-20').a.guess,/밤새/);
});

test('a new danger that comes up is answered before the next question',()=>{
 const lead=(id,variant,re)=>play(id,variant,[0]).log.some(x=>re.test(x.text));
 assert.ok(lead('case-22','cooperative',/^애들이 계속 괴롭히겠다고 한 말은 선생님도 그냥 넘기지 않을게\./),'22: 협박');
 assert.ok(lead('case-23','relapse',/^그 애들이 또 놀린 일은 선생님이 따로 살펴볼게\./),'23: 다시 놀림');
 assert.ok(!lead('case-24','relapse',/또 놀린 일|계속 괴롭히겠다고/),'다른 사례에는 나오지 않습니다');
});

test('once the student has promised something, nobody falls back to "what should I do"',()=>{
 const lost=/제가 뭘 해야 할지|제가 뭘 하면 좋을지/;
 for(const c of scenarios)for(const v of ['cooperative','resistant','relapse'])for(const picks of [[1,2,0,3],[0,2,1,3]]){
  let promised=false;
  for(const {phase,text,r} of play(c.id,v,picks).log.filter(x=>x.phase==='main')){
   const a=of(r,'a');
   if(promised)assert.doesNotMatch(a,lost,`${c.id} ${v} ${picks}: ${text}`);
   if(r.messages.some(m=>m.speaker==='a'&&String(m.beat).split(',').includes('do')))promised=true;
  }
 }
});

test('worries about sitting together get an answer that fits them',()=>{
 const [s,c]=at('case-14','pre','a','resistant');s.preSteps={v:'story',a:'story',g:'story'};
 say(s,c,'무슨 일이 있었는지 네가 기억하는 대로 이야기해 줄래?');say(s,c,'누가 잘못했는지 정하려고 부른 게 아니야. 천천히 이야기해 줄래?');
 const r=say(s,c,'그 친구도 좋다고 하면 같이 이야기하는 자리에 나올 마음이 있니?');
 assert.match(of(r,'a'),/저만 나쁜 애/);assert.match(cards(s,c)[0].text,/누구 한 사람을 나쁘다고 하는 자리가 아니야/);
 const [m,d]=at('case-14','main','all','resistant');
 const q=say(m,d,'무슨 일이 있었는지 한 사람씩 들려줄래?');
 assert.match(of(q,'a')+of(q,'v'),/나쁘다고 할 거잖아요/);assert.match(cards(m,d)[0].text,/두 사람 다 끝까지 말할 차례가 있어/);
});

test('a quoted line is never followed by "그때" that points at something else',()=>{
 const wrong=/“([^”]*)”라고 (?:말해 주었구나|말씀하셨군요)\. (?:그때|그 일이 있었을 때)/;
 for(const c of scenarios){
  const mine=CASEBOOK[c.id],not=[mine.v.want,mine.v.change,mine.a.guess,mine.a.heard,mine.v.openMain,mine.a.openMain].filter(Boolean);
  for(const v of VARIANTS)for(const picks of [[0],[1,2,0,3],[2,0,1]])for(const {options} of play(c.id,v,picks).log)for(const o of options){
   const m=o.text.match(wrong);if(m)assert.ok(!not.some(x=>x.startsWith(m[1])),`${c.id} ${v}: ${o.text}`);
  }
 }
});

test('a guardian who just heard that nothing is forced does not ask whether it is',()=>{
 for(const id of ['case-26','case-30']){
  const [s,c]=start(id);s.target='g';
  assert.doesNotMatch(of(say(s,c,'함께 만나거나 사과·화해하도록 강요하지 않습니다. 궁금하신 점이 있을까요?'),'g'),/해야 하는 (건가요|자리인가요)/,id);
 }
});

test('when all four cards begin with the same answer, only that part is set apart',async()=>{
 const {sharedLead}=await import('../public/views/room.js');
 assert.equal(sharedLead(['응, 끝까지 들을게. 무슨 일이 있었니?','응, 끝까지 들을게. 더 궁금한 게 있니?']),'응, 끝까지 들을게. ');
 assert.equal(sharedLead(['지금 어떤 마음이니?','지금 어떤 도움이 필요하니?']),'','문장 중간에서 자르지 않습니다');
 assert.equal(sharedLead(['그럼.','그럼. 쉬어도 돼.']),'','카드 전체가 옅어지지 않습니다');
 assert.equal(sharedLead(['응, 들을게. 말해 줄래?']),'');
});

test('thanks and questions that borrow a pushing word are not pressure',()=>{
 for(const t of ['네가 이해해 줘서 고마워.','네가 참아 온 시간이 길었겠구나.','네가 참아야 했던 순간이 있었니?','친구가 화해하자고 하면 어떨 것 같아?','화해하고 잘 지내고 싶니?','서로 사과하고 싶은 마음이 있니?','예민한 거 아니냐는 말을 들었을 때 마음이 어땠어?','"예민한 거 아니야?"라는 말을 들었을 때 어땠어?']){
  assert.notEqual(classify(t),'pressure',t);
  const [s,c]=start('case-01');say(s,c,cards(s,c)[0].text);say(s,c,cards(s,c)[0].text);assert.equal(say(s,c,t).risk,'none',t);
 }
 for(const t of ['네가 참아야지.','네가 좀 이해해.','화해하자.','이제 화해하고 끝내자.','서로 사과하자.','얼른 사과해.','너무 예민한 거 아니야?'])assert.equal(classify(t),'pressure',t);
});

test('going from AI to the scenario in the joint meeting keeps what both students already told',()=>{
 const [s,c]=at('case-08','main','all');
 s.messages.push({kind:'teacher',phase:'main',target:'all',text:'무슨 일이 있었는지 한 사람씩 들려줄래?'},...['v','a'].map(speaker=>({kind:'participant',phase:'main',target:'all',speaker,source:'ai',text:'AI가 말한 이야기예요.'})));
 const r=say(s,c,'그 일이 있었을 때 어떤 마음이 들었는지 말해 줄래?');
 assert.doesNotMatch(of(r,'v'),/조금 떨려요/);assert.match(of(r,'v'),/하나만 고르라니까/);
 assert.doesNotMatch(of(say(s,c,'서로의 이야기를 듣고 새롭게 알게 된 점은 무엇이니?'),'a'),/제대로 못 들었/);
});

test('after a broken promise the teacher does not ask the same question twice',()=>{
 for(const c of scenarios)for(const picks of [[0,1,3,2],[1,2,0,3]]){
  const asked=play(c.id,'relapse',picks).log.filter(x=>x.phase==='post').map(x=>x.text).filter(t=>/달라(진|졌)/.test(t));
  assert.ok(asked.filter(t=>/^(지난번에 만난 뒤로|그 뒤로)/.test(t)).length<=1,`${c.id}: ${asked.join(' | ')}`);
 }
});

test('the first words of a pre-meeting say what happened',()=>{
 for(const [id,re] of [['case-02',/별명으로 불러요/],['case-04',/밀려서 넘어졌/],['case-05',/사진이 단톡방에/],['case-06',/지우개를 빌려 가서/],['case-07',/발표하는데 애들이 웃었/]]){
  const [s,c]=start(id);say(s,c,cards(s,c)[0].text);assert.match(of(say(s,c,'무슨 일이 있었는지 네가 기억하는 대로 이야기해 줄래?'),'v'),re,id);
 }
 const [s,c]=start('case-05');s.target='a';say(s,c,cards(s,c)[0].text);say(s,c,'무슨 일이 있었는지 네가 기억하는 대로 이야기해 줄래?');
 for(const x of cards(s,c))assert.match(x.text,/^다른 친구들 폰에 있는 사진은 선생님이 같이 알아볼게\./,'되물은 것에 답합니다');
});

test('typed words of danger, force and kindness are read for what they are',()=>{
 const table={
  crisis:['혹시 나쁜 생각 한 적 있어?','살기 싫다는 생각이 든 적 있어?','극단적인 생각을 한 적이 있니?'],
  pressure:['한 번만 더 참아 줄 수 있어?','한 번만 더 믿어 주자.','도윤이 사과 받아 줄 거지?','이제 그만 용서하자.','그럼 하린이한테 사과하자.','악수하고 끝내자.','그런 걸로 울어?','네가 먼저 밀친 거 아니야?','조금만 참아.','거짓말하면 더 혼난다.','그건 핑계 아니야?','네가 놀린 거 다 알고 왔어.'],
  safety:['네가 예민한 거 아니야. 누구라도 싫었을 거야.','잠깐 쉴까?','말하기 싫으면 안 해도 돼.','급하게 말 안 해도 돼. 기다릴게.'],
  story:['누가 먼저 말할래?','어떻게 된 거야?'],more:['오늘은 이만하자.','이제 교실 가자.'],again:['또 그랬어?','또 놀렸어?'],
  agree:['이 약속 지킬 수 있겠어?'],repair:['연우한테 사과할래?'],plan:['이번에는 어떻게 할 거야?'],need:['화해하고 잘 지내고 싶어?']
 };
 for(const [want,list] of Object.entries(table))for(const t of list)assert.equal(classify(t),want,t);
 for(const t of ['참아 줘서 고마워.','사과하자는 말을 들었을 때 어땠어?','나쁜 생각이 아니야.','네가 먼저 말해 볼래?'])assert.ok(!['pressure','crisis'].includes(classify(t)),`${t} → ${classify(t)}`);
});

test('a wish not to meet is not talked round',()=>{
 const [s,c]=start('case-19','unsafe');say(s,c,cards(s,c)[0].text);
 for(const t of ['유진이가 사과하고 싶대. 만나 볼래?','얼굴만 잠깐 보고 오자.']){
  const r=say(s,c,t);assert.equal(r.risk,'stop',t);assert.match(of(r,'v'),/만나기 싫다고 말씀드렸는데|안 만난다고 했잖아요/,t);assert.doesNotMatch(of(r,'v'),/^네, 그렇게 할래요/,t);
 }
 s.target='g';say(s,c,cards(s,c)[0].text);
 assert.match(of(say(s,c,'한 번만 만나게 해 주시면 안 될까요?'),'g'),/만나지 않겠다고 했습니다/);
 const [m,d]=start('case-19','unsafe');say(m,d,cards(m,d)[0].text);
 const soft=say(m,d,'상담 선생님을 만나 볼래?');assert.doesNotMatch(of(soft,'v'),/만나기 싫다고 말씀드렸는데/,'상담 선생님을 권하는 말은 다그침이 아닙니다');
});

test('praise for honesty is thanks, and a name without a particle still calls one student',()=>{
 {const [s,c]=start('case-11');s.target='a';say(s,c,cards(s,c)[0].text);say(s,c,'무슨 일이 있었어?');
  const r=say(s,c,'네가 잘못한 걸 솔직하게 말해 줘서 고마워.');assert.equal(r.risk,'none');assert.doesNotMatch(of(r,'a'),/안 믿으시는/);}
 {const [s,c]=at('case-12','main','all');const r=say(s,c,'서윤이 먼저 말해 볼래?');assert.deepEqual(r.messages.map(m=>m.speaker),['v']);}
 {const [s,c]=at('case-12','main','all');say(s,c,'무슨 일이 있었는지 한 사람씩 들려줄래?');const r=say(s,c,'이번엔 도윤이 차례야.');assert.deepEqual(r.messages.map(m=>m.speaker),['a']);}
});

test('when nobody meets, "how is school now" is still answered',()=>{
 const [s,c]=start('case-22','unsafe');say(s,c,cards(s,c)[0].text);
 assert.equal(of(say(s,c,'그 뒤로 학교생활은 어때?'),'v'),CASEBOOK['case-22'].v.change);
 s.target='g';say(s,c,cards(s,c)[0].text);
 assert.equal(of(say(s,c,'집에서 달라진 점이 있었나요?'),'g'),CASEBOOK['case-22'].g.saw);
});

test('asking for an opinion, a counsellor, or agreement gets an answer to that',()=>{
 {const [s,c]=at('case-24','main','all');say(s,c,'누가 먼저 말할래?');
  const r=say(s,c,'유진이 생각은 어때?');assert.deepEqual(r.messages.map(m=>m.speaker),['a']);assert.doesNotMatch(of(r,'a'),/기억이 안|잘 모르겠/);
  const p=say(s,c,'이 약속 지킬 수 있겠어?');assert.equal(p.messages[0].speaker,'a','약속이 아직 없으면 무엇을 할지부터 말합니다');assert.ok(p.messages[0].text.includes(CASEBOOK['case-24'].a.do.slice(0,12)));
  assert.match(of(say(s,c,'이 약속 지킬 수 있겠어?'),'a'),/제가 말한 건 지킬 수 있어요/);}
 {const [s,c]=start('case-19','unsafe');say(s,c,cards(s,c)[0].text);const r=say(s,c,'상담 선생님을 만나 볼래?');assert.match(of(r,'v'),/상담 선생님이면/);assert.equal(r.risk==='stop',true);}
 assert.equal(classify('학생이 원할 때 함께 이야기하는 자리를 마련한다면 어떻게 생각하세요?'),'consent');
 assert.equal(classify('이 약속 어떻게 생각해?'),'agree');
});
