// 연습실: 머리줄 · 큰 무대(학생) 위에 방금 나눈 말 · 질문 카드 4개와 입력칸. 확인할 것·코치·지난 대화·신청서는 큰 팝업(노트)에서 봅니다.
import {variants,phases,roleName} from '../scenarios.js';
import {canAdvance} from '../engine.js';
import {preStepFor} from '../premeeting.js';
import {phaseReadiness} from '../workspace.js';
import {applicationRecord} from '../application.js';
import {canRetry} from '../retry.js';
import {remainingChecks} from '../flow.js';
import {e,icon,btn,avatar} from './ui.js';
import {applicationPaper,transcriptArchive} from './pages.js';

// 받침에 따라 이/가: 민서가, 하린이
const iga=name=>{const c=String(name).trim().slice(-1).charCodeAt(0);return name+(c>=0xAC00&&c<=0xD7A3&&(c-0xAC00)%28?'이':'가');};
function thinking(s,c){
 const who=s.target==='all'?'':s.target;
 return `<div class="thinking" role="status">${who?avatar(who,c):'<span class="avatar all">'+icon('people')+'</span>'}<span class="think-bubble"><span class="dots" aria-hidden="true"><i></i><i></i><i></i></span><span class="who-thinks">${who?e(iga(roleName(c,who))):'모두'} 생각하고 있어요</span></span></div>`;
}
const ROLE_TAG={v:'피해 경험 학생',a:'행동한 학생',g:'보호자',all:'모두 함께'};
const STEPS=[['pre','사전'],['main','본'],['post','사후']];

// 사전모임에서는 지금 만나는 학생의 말만, 본·사후모임은 그 단계의 모든 말을 보여 줍니다.
export function visibleMessages(s){
 return s.messages.filter(m=>m.phase===s.phase&&(s.phase!=='pre'||m.kind==='system'||(m.kind==='teacher'?m.target===s.target:m.speaker===s.target)));
}
function roomBar(s,c,{saveState,connected},left){
 const at=STEPS.findIndex(([k])=>k===s.phase);
 return `<header class="room-bar">
  <button type="button" class="icon-btn back" data-action="go" data-view="home" aria-label="사례 목록으로">${icon('back')}<span class="wide-only">사례</span></button>
  <div class="room-title"><h1>${e(c.title)}</h1><p>${e(c.grade)} · ${e(c.difficulty)} · <span class="variant v-${s.variant}">${e(variants[s.variant].label)}</span></p></div>
  <ol class="phase-steps" aria-label="모임 단계">${STEPS.map(([k,label],i)=>`<li class="${i<at?'done':i===at?'now':''}" ${i===at?'aria-current="step"':''}><span>${i<at?icon('check'):i+1}</span><b class="ps-name">${label}<i class="ps-suffix">모임</i></b></li>`).join('')}</ol>
  <span class="save-state ${saveState==='failed'?'failed':''}" role="status">${saveState==='failed'?'저장 공간을 쓸 수 없어요':icon('check')+'자동 저장'}</span>
  <span class="phase-short" aria-hidden="true">${STEPS[at]?.[1]||''} ${at+1}/3</span>
  <button type="button" class="icon-btn notes-toggle" data-action="notes" data-tab="checks" aria-haspopup="dialog" aria-label="노트 열기 — 확인할 것 ${left}개">${icon('note')}<span>노트</span>${left?`<span class="badge">${left}</span>`:''}</button>
  <button type="button" class="icon-btn room-settings" id="open-settings" data-action="settings" aria-label="설정${connected?' — AI 연결됨':''}">${icon('gear')}<span class="wide-only">설정</span>${connected?'<i class="dot" aria-hidden="true"></i>':''}</button>
  <button type="button" class="btn finish" data-action="finish">${icon('flag')}<span>마치기</span></button>
 </header>`;
}
function faces(s,c,locked){
 const roles=s.phase==='pre'?['v','a','g']:['all','v','a','g'];
 return `<fieldset class="faces" ${locked?'disabled':''}><legend class="sr-only">${s.phase==='pre'?'지금 만나는 사람':'말을 건넬 사람'}</legend>${roles.map(k=>`<input class="sr-only" type="radio" name="target" id="target-${k}" value="${k}" ${s.target===k?'checked':''}><label class="face ${s.target===k?'on':''}" for="target-${k}" title="${e(ROLE_TAG[k])}">${avatar(k,c)}<span>${e(k==='all'?'모두':roleName(c,k))}</span></label>`).join('')}</fieldset>`;
}
export function stageTools(state,threeD){
 return `<div class="stage-tools">${btn('tts-toggle',icon(state.tts?'volume':'mutedVolume')+'<span class="wide-only">목소리</span>','icon-btn ghost '+(state.tts?'on':''),`id="tool-tts" aria-pressed="${state.tts}" aria-label="목소리로 듣기" title="목소리 ${state.tts?'켜짐':'꺼짐'}"`)}${btn('stage-mode',icon(threeD?'image':'cube')+`<span class="wide-only">${threeD?'그림으로':'3D로'}</span>`,'icon-btn ghost',`id="tool-stage" aria-label="${threeD?'그림 무대로 보기':'3D로 보기'}"`)}</div>`;
}
// 노트의 네 가지: 넓은 화면은 무대 위 단추로 바로 열고, 휴대전화는 머리줄의 노트 단추로 연 뒤 갈피로 옮겨 다닙니다.
export const NOTE_TABS=s=>[['checks',s.phase==='pre'?'확인할 것':s.phase==='main'?'확인·합의':'합의 기록','checklist'],['coach','코치','spark'],['log','지난 대화','chat'],['doc','신청서','doc']];
// 지금 만나는 사람과 이야기를 나눴는데 아직 확인하지 않은 것: 단추에 이름을 적어 알립니다(사전모임).
export function dueCheck(s,c){
 if(s.phase!=='pre'||s.variant==='unsafe'||s.checks[s.target])return '';
 const asked=s.messages.filter(m=>m.kind==='teacher'&&m.phase==='pre'&&m.target===s.target).length;
 if(asked<2)return '';
 return s.target==='g'?'보호자 동의':`${roleName(c,s.target)}의 뜻`;
}
function roomTools(s,c,left){
 const total=phaseReadiness(s,c).items.length,due=dueCheck(s,c);
 return `<div class="room-tools" role="group" aria-label="노트">${NOTE_TABS(s).map(([k,label,ic])=>{
  const count=k==='checks'&&total?`<span class="count">${total-left}/${total}</span>`:'';
  return btn('notes',`${icon(ic==='checklist'?'check':ic==='doc'?'note':ic)}<span>${label}</span>${k==='checks'&&due?`<em>${e(due)}</em>`:''}${count}`,`tool tool-${k} ${k==='checks'&&due?'due':''} ${k==='checks'&&total&&!left?'done':''}`,`data-tab="${k}" aria-haspopup="dialog"`);
 }).join('')}</div>`;
}
// 말이 길수록 글자를 조금씩 줄여 큰 말풍선 안에 다 보이게 합니다.
const lengthClass=t=>{const n=Array.from(String(t)).length;return n>190?'xlong':n>95?'long':'';};
const undoButton=`<button type="button" class="link undo" data-action="undo">${icon('undo')}되돌리기</button>`;
// undo: 내 말 아래(넓은 화면) 또는 답한 학생의 이름 옆(휴대전화: 답이 오면 내 말은 접어 답에 자리를 줍니다)
function messageHtml(m,c,undo,old){
 const cls=old?' old':'';
 if(m.kind==='system')return `<p class="msg system${cls}">${e(m.text)}</p>`;
 if(m.kind==='teacher')return `<article class="msg teacher${cls}"><div class="bubble">${e(m.text)}</div><div class="msg-meta"><span class="to">나 → ${e(roleName(c,m.target))}</span>${undo?undoButton:''}</div></article>`;
 return `<article class="msg participant role-${m.speaker} ${lengthClass(m.text)}${cls}">${avatar(m.speaker,c)}<div><div class="who">${e(roleName(c,m.speaker))}${m.source==='ai'?'<small>AI 역할</small>':''}${undo?undoButton:''}</div><div class="bubble">${e(m.text)}</div></div></article>`;
}
// 이어지는 제안은 방금 들은 말을 되짚는 앞부분(“…”라고 말해 주었구나.)이 넷 모두 같으므로, 그 부분은 옅게 두고 이어지는 질문을 또렷하게 보여 줍니다(보내는 글은 전체).
const ECHO=/^([^“]{0,16}“[^”]*”라고 (?:말해 주었구나|말씀하셨군요)\.\s*)([\s\S]+)$/;
// 학생이 되물으면 네 제안이 모두 같은 답으로 시작합니다. 그 앞말도 옅게 두어 서로 다른 물음이 눈에 띄게 합니다.
export function sharedLead(texts){
 if(texts.length<2)return '';
 let n=0;while(texts.every(t=>n<t.length&&t[n]===texts[0][n]))n++;
 const m=texts[0].slice(0,n).match(/^[\s\S]*[.!?]\s/);return m&&texts.every(t=>t.length>m[0].length)?m[0]:'';
}
function sugText(text,lead=''){const m=lead?[text,lead,String(text).slice(lead.length)]:String(text).match(ECHO);return m?`<span class="echo">${e(m[1])}</span>${e(m[2])}`:e(text);}
function suggestionHead(s,c,options){
 const intro=s.phase==='pre'&&preStepFor(s)==='intro',source=options[0]?.source;
 const step=s.phase==='pre'?`<span class="pre-steps"><b class="${intro?'now':'done'}">1 모임 안내</b><b class="${intro?'':'now'}">2 이야기 듣기</b></span>`:`<span class="pre-steps"><b class="now">${phases[s.phase]} · ${s.target==='all'?'모두에게':e(roleName(c,s.target))+'에게'}</b></span>`;
 const from=source==='ai'?'<span class="source ai">AI 제안 · 방금 답에 이어서</span>':source==='context'?'<span class="source">방금 말에 이어서</span>':'';
 return `<div class="sug-head"><strong>${intro?'먼저 모임을 안내해요':'어떻게 말할까요?'}</strong>${step}${from}<span class="keys-hint" aria-hidden="true"><kbd>1</kbd>–<kbd>4</kbd> 바로 보내기</span>${btn('suggestions',icon('grid')+'<span>모두 보기</span>','link all-sug','aria-haspopup="dialog"')}${options.length>4?btn('more',icon('refresh')+'<span>다른 제안</span>','link more','id="more" aria-label="다른 제안 보기"'):''}</div>`;
}
function composer(s,c,state,options,ctx){
 const {recording,interim,speechInfo}=ctx;
 const shown=options.slice(state.page*4,state.page*4+4),dis=state.busy||recording?'disabled':'';
 const intro=s.phase==='pre'&&preStepFor(s)==='intro',lead=sharedLead(shown.map(q=>q.text));
 return `<section class="composer" aria-label="질문하기">
  <div class="suggestions">${suggestionHead(s,c,options)}
   <div class="suggestions-track" id="sug-track" data-keep-scroll="${e(shown.map(q=>q.id).join('|'))}">${shown.map((q,i)=>`<div class="sug ${Array.from(q.text).length>80?'long':''}"><button type="button" class="sug-say" data-action="say" data-id="${e(q.id)}" aria-keyshortcuts="${i+1}" ${dis}><span class="sug-label"><kbd aria-hidden="true">${i+1}</kbd>${e(q.label)}</span><span class="sug-text">${sugText(q.text,lead)}</span></button><button type="button" class="sug-edit" data-action="edit-suggestion" data-id="${e(q.id)}" aria-label="고쳐 쓰기: ${e(q.label)}" title="입력칸에 넣어 고쳐 쓰기" ${dis}>${icon('pencil')}</button></div>`).join('')}</div>
  </div>
  <form id="compose" class="compose">
   <textarea id="draft" rows="1" aria-label="직접 말하기" placeholder="${ctx.compact?'직접 말하기':(intro?'직접 안내하거나 고쳐 써도 좋아요':'직접 묻거나 반응해 보세요')+' · Enter 보내기'}" maxlength="4000" ${state.busy?'disabled':''} ${recording?'readonly':''}>${e(state.draft)}</textarea>
   <button type="button" class="icon-btn mic ${recording?'recording':''}" data-action="mic" aria-label="${recording?'말하기 마치기':'말해서 입력'}" aria-pressed="${recording}" ${state.busy?'disabled':''}>${icon(recording?'stop':'mic')}</button>
   <button type="submit" id="send" class="btn primary send" aria-label="보내기" ${state.busy||recording||!state.draft.trim()?'disabled':''}>${icon('send')}<span>보내기</span></button>
  </form>
  <p id="speech-status" class="speech-status" role="status">${e(recording?'듣고 있어요… '+interim:speechInfo)}</p>
 </section>`;
}
// 휴대전화의 '모두 보기': 방금 들은 말과 함께 제안을 큰 글자로 모두 보여 줍니다. 누르면 바로 말합니다.
export function suggestionsPanel(s,c,options){
 const heard=visibleMessages(s).findLast(m=>m.kind==='participant');
 return `<div class="dialog-head"><h2>어떻게 말할까요?</h2>${btn('close',icon('close'),'icon-btn','aria-label="닫기"')}</div>
 ${heard?`<p class="heard"><strong>${e(roleName(c,heard.speaker))}</strong> ${e(heard.text)}</p>`:''}
 <div class="pick-list">${options.map(q=>btn('say',`<span class="sug-label">${e(q.label)}</span><span class="pick-text">${sugText(q.text)}</span>`,'pick',`data-id="${e(q.id)}"`)).join('')}</div>`;
}
export function checksSection(s,c,state){
 const r=phaseReadiness(s,c);
 if(r.paused)return `<section class="note checks-note paused"><h3>${icon('pause')}함께 만나는 일은 잠시 멈춰요</h3><p>거절을 존중하며 개별로 필요한 보호와 지원을 확인하세요. 본모임으로 넘어가지 않아요.</p>${btn('finish','보류·중단으로 마치기','btn outline full')}</section>`;
 const boxes=s.phase==='pre'?[['v',`${c.victim.name}의 참여 의사`],['a',`${c.actor.name}의 참여 의사`],['g','학생·보호자 동의 범위'],['safe','현재 안전과 대면 준비']]:s.phase==='main'?[['main','합의 또는 미합의 사항을 각자 확인']]:[];
 const items=s.phase==='main'?r.items.slice(1):[];
 const next=s.phase==='pre'?'본모임으로':'사후모임으로',nextBox=boxes.find(([k])=>!s.checks[k])?.[0];
 return `<section class="note checks-note ${r.ready?'ready':''}"><h3>이번 단계에서 확인할 것${r.items.length?`<span class="check-progress">${r.done} / ${r.items.length}</span>`:''}</h3>
  ${boxes.map(([k,label])=>`<label class="check ${k===nextBox?'next':''}"><input type="checkbox" id="check-${k}" data-check="${k}" ${s.checks[k]?'checked':''} ${state.busy?'disabled':''}><span>${e(label)}</span>${k===nextBox?'<small class="next-tag">다음</small>':''}</label>`).join('')}
  ${items.map(i=>`<p class="check-item ${i.done?'done':''}">${i.done?icon('check'):'<i aria-hidden="true"></i>'}${e(i.label)}<small>아래에 적어요</small></p>`).join('')}
  ${s.phase==='post'?'<p>약속이 지켜졌는지와 지금 안전한지를 따로 묻고, 추가 지원을 정해요.</p>'+btn('finish','마치고 회고하기','btn primary full'):btn('advance',next+icon('arrow'),'btn primary full',(!canAdvance(s)||state.busy)?'disabled':'')}
  <small class="fine">${s.phase==='pre'?'직접 확인한 것만 표시해요. 서류나 침묵을 동의로 대신하지 않아요.':s.phase==='main'?'합의가 없어도 미합의 내용과 지원 계획을 적으면 이어갈 수 있어요.':''}</small>
 </section>`;
}
function agreementSection(s,state){
 if(s.phase==='pre')return '';
 return `<section class="note agreement-note"><h3>합의 기록</h3>${[['action','합의·미합의 내용','행동 또는 아직 합의하지 못한 내용'],['owner','누가','행동할 사람과 지원자'],['when','언제부터','실천할 시점'],['support','어른의 지원','학교가 도울 일'],['review','점검 계획','누가 언제 어떻게 확인할지']].map(([k,label,ph])=>`<label class="field">${label}<textarea rows="2" maxlength="1500" data-agreement="${k}" id="agreement-${k}" placeholder="${ph}" ${state.busy?'disabled':''}>${e(s.agreement[k])}</textarea></label>`).join('')}</section>`;
}
function coachSection(s,state){
 const co=s.coach;
 return `<section class="note coach">${co?`<p class="coach-line ${co.risk==='stop'?'risk':''}">${e(co.observation)}</p>${co.coaching?.strength?`<p class="coach-line">${e(co.coaching.strength)}</p>`:''}${co.coaching?.nextQuestion?`<h3>이렇게 물어보면 어때요?</h3><button type="button" class="next-q" data-action="coach-question">${icon('pencil')}<span>${e(co.coaching.nextQuestion)}</span></button><p class="fine">누르면 입력칸에 들어가요. 고친 뒤 보내세요.</p>`:''}`:'<p class="coach-line">말을 건네면 학생의 반응을 어떻게 읽을지, 다음에 무엇을 물으면 좋을지 알려 드려요.</p>'}<p class="fine">${state.mode==='ai'?'AI가 만든 제안이에요. 참고만 해 주세요.':'시나리오 체험의 안내예요.'}</p></section>`;
}
// 노트 팝업: 큰 글자로 네 갈피. 앱이 다시 그려질 때마다 같은 자리에서 새로 채웁니다(app.js의 syncDialog).
export function notesPanel(s,c,state,{phone=false}={}){
 const tab=state.notesTab,left=remainingChecks(s,c);
 const body=tab==='coach'?coachSection(s,state):tab==='log'?transcriptArchive(s,c):tab==='doc'?`${applicationPaper(s,c)}<p class="fine">${e(applicationRecord(s).split('\n')[0])}</p><p class="callout"><strong>살펴볼 것</strong> ${e(c.goal)}</p>`:checksSection(s,c,state)+agreementSection(s,state);
 return `<div class="dialog-head"><h2>노트</h2>${phone?btn('settings',icon('gear')+'<span>설정</span>','link'):''}${btn('close',icon('close')+'<span class="wide-only">닫기</span>','icon-btn','aria-label="노트 닫기"')}</div>
 <div class="tabs" role="tablist" aria-label="노트">${NOTE_TABS(s).map(([k,label])=>`<button type="button" role="tab" id="tab-${k}" class="tab ${tab===k?'on':''}" data-action="note-tab" data-tab="${k}" aria-selected="${tab===k}" aria-controls="notes" tabindex="${tab===k?0:-1}">${label}${k==='checks'&&left?`<span class="badge">${left}</span>`:''}</button>`).join('')}</div>
 <div id="notes" class="notes notes-${tab}" role="tabpanel" aria-labelledby="tab-${tab}" tabindex="0">${body}</div>`;
}
export function roomView(s,c,state,ctx){
 const {options,recording,threeD,saveState,connected}=ctx,locked=state.busy||recording;
 const list=visibleMessages(s),lastAsk=list.findLastIndex(m=>m.kind==='teacher'),answered=list.findIndex((m,i)=>i>lastAsk&&m.kind==='participant'),undoAt=state.busy||recording||!canRetry(s)?-1:ctx.compact&&answered>=0?answered:lastAsk;
 const left=remainingChecks(s,c),next=s.phase!=='post'&&!phaseReadiness(s,c).paused&&canAdvance(s);
 return `<main id="main" class="room phase-${s.phase} ${s.target==='all'?'to-all':''}" tabindex="-1">
  ${roomBar(s,c,{saveState,connected},left)}
  <section class="stage-area" aria-label="대화 장면"><div class="stage-frame"><div id="stage-slot" class="stage-slot"></div></div>${faces(s,c,locked)}${stageTools(state,threeD)}${roomTools(s,c,left)}</section>
  <section class="talk" aria-label="방금 나눈 말"><div id="transcript" class="transcript ${ctx.compact?'compact':''}" role="log" aria-live="polite" tabindex="0">${list.map((m,i)=>messageHtml(m,c,i===undoAt,i<lastAsk)).join('')}${state.busy?thinking(s,c):''}${ctx.tip?`<aside class="first-tip" role="note"><p><b>카드를 누르면 바로 말해요.</b> <span>잘못 눌렀다면 되돌릴 수 있어요.</span></p>${btn('dismiss-tip','알겠어요','link')}</aside>`:''}</div>${state.error?`<p id="reply-error" class="error" role="alert">${e(state.error)}</p>`:''}${next&&!state.busy?`<div class="next-step"><p>확인이 끝났어요.</p>${btn('advance',(s.phase==='pre'?'본모임으로':'사후모임으로')+icon('arrow'),'btn primary')}</div>`:''}</section>
  ${composer(s,c,state,options,ctx)}
 </main>`;
}
