// 첫 화면: 큰 장면 그림과 이어서 하기·바로 시작, 그 아래 사례 카드. 카드를 누르면 사례를 크게 읽고 상황을 골라 시작합니다(caseDialog).
import {scenarios,variants,phases,roleName} from '../scenarios.js';
import {e,icon,btn,avatar,LEVELS} from './ui.js';
import {sceneFor} from '../artwork.js';
import {doodle,TOPIC_DOODLE} from './doodles.js';

export const CATEGORIES=[...new Set(scenarios.map(c=>c.category))];
export function filterCases({query='',grade='전체',category='전체',difficulty='전체'}){
 const q=query.trim();
 return scenarios.filter(c=>(grade==='전체'||c.grade===grade)&&(category==='전체'||c.category===category)&&(difficulty==='전체'||c.difficulty===difficulty)&&(!q||`${c.title} ${c.summary} ${c.category} ${c.grade}`.includes(q)));
}
const chip=(state,key,value,label=value,cls='',art='')=>`<button type="button" id="f-${key}-${e(value)}" class="chip ${cls} ${state[key]===value?'on':''}" data-action="filter" data-key="${key}" data-value="${e(value)}" aria-pressed="${state[key]===value}">${art}${e(label)}</button>`;
const levelTag=c=>`<b class="level level-${LEVELS.indexOf(c.difficulty)+1}">${c.difficulty}</b>`;
function caseCard(c){
 return `<article class="case cat-${CATEGORIES.indexOf(c.category)}" data-id="${c.id}">
  <button type="button" class="case-main" data-action="case" data-id="${c.id}" aria-haspopup="dialog">
   ${doodle(TOPIC_DOODLE[c.category],'topic')}
   <span class="case-text"><strong class="case-title">${e(c.title)}</strong><span class="case-summary">${e(c.summary)}</span><span class="case-meta">${levelTag(c)}<span>${c.grade}</span><span>${e(c.category)}</span></span></span>
  </button>
 </article>`;
}
// 사례 팝업: 무슨 일인지 크게 읽고, 네 가지 상황 가운데 하나를 누르면 바로 시작합니다(고르고 또 누르지 않음).
export function caseDialog(c){
 const art=sceneFor(c);
 return `<div class="case-sheet cat-${CATEGORIES.indexOf(c.category)}">
  <div class="case-top"><img class="case-art" src="${art.src}" alt="" width="1536" height="1024" decoding="async">
   <div class="case-info"><div class="dialog-head"><h2 class="case-title">${e(c.title)}</h2>${btn('close',icon('close'),'icon-btn','aria-label="닫기"')}</div>
    <p class="case-meta">${levelTag(c)}<span>${c.grade}</span><span>${e(c.category)}</span></p>
    <p class="case-full">${e(c.summary)}</p>
    <ul class="case-people">${[['v','피해 경험 학생'],['a','행동한 학생']].map(([r,tag])=>`<li>${avatar(r,c)}<span><strong>${e(roleName(c,r))}</strong>${tag}</span></li>`).join('')}</ul>
   </div></div>
  <h3>어떤 상황으로 시작할까요?</h3>
  <div class="start-list">${Object.entries(variants).map(([k,v],i)=>`<button type="button" class="start-option v-${k} ${i?'':'first'}" data-action="start" data-id="${c.id}" data-variant="${k}"><span><strong>${e(v.label)}${i?'':'<em>처음이라면</em>'}</strong><small>${e(v.description)}</small></span>${icon('arrow')}</button>`).join('')}</div>
 </div>`;
}
export function homeView(state,{continuing,continuingCase,continuingLive}){
 const list=filterCases(state),filtered=state.query||state.grade!=='전체'||state.category!=='전체'||state.difficulty!=='전체';
 const resume=continuing&&continuingCase?btn('resume',`${icon('play')}<span>${continuingLive?'연습실로 돌아가기':'이어서 하기'}<small>${e(continuingCase.title)} · ${phases[continuing.phase]}</small></span>`,'btn primary quick',`data-id="${e(continuing.id)}"`):'';
 return `<main id="main" class="home" tabindex="-1" data-keep-scroll>
  <section class="hero" aria-label="시작하기">
   <div class="home-intro"><h1>다음 만남을 위한 <br>한 번의 연습</h1><p>가상 학생의 이야기를 듣고, 관계회복 모임에서 건넬 질문을 연습해요.</p>
    <div class="hero-actions">${resume}<button type="button" class="btn ${resume?'outline':'primary'} quick" data-action="quick">${icon('chat')}<span>바로 시작<small>${e(scenarios[0].title)} · 입문</small></span></button></div></div>
   <img class="hero-art" src="assets/hero-room.webp" alt="" width="1600" height="900" fetchpriority="high" decoding="async">
  </section>
  <ol class="how" aria-label="연습 순서"><li>${doodle('tap')}<span><strong>사례 고르기</strong><small>어떤 일이 있었는지 읽어요</small></span></li><li>${doodle('say')}<span><strong>듣고 질문하기</strong><small>카드를 누르면 바로 말해요</small></span></li><li>${doodle('reflect')}<span><strong>돌아보기</strong><small>연습은 자동으로 저장돼요</small></span></li></ol>
  <section class="home-cases" aria-label="사례 고르기">
   <div class="case-tools">
    <h2>사례 <span class="result-count" role="status">${list.length}개</span>${filtered?btn('clear-filters','조건 지우기','link'):''}</h2>
    <label class="search">${icon('search')}<input id="search" type="search" aria-label="사례 검색" placeholder="사례나 갈등 주제 검색" value="${e(state.query)}" autocomplete="off"></label>
    <div class="filter-line" role="group" aria-label="학교급">${['전체','초등','중등','고등'].map(v=>chip(state,'grade',v,v==='전체'?'모든 학교급':v)).join('')}</div>
    <div class="filter-line" role="group" aria-label="난도">${['전체',...LEVELS].map(v=>chip(state,'difficulty',v,v==='전체'?'모든 난도':v)).join('')}</div>
    <div class="filter-line topics" role="group" aria-label="갈등 주제">${chip(state,'category','전체','모든 주제')}${CATEGORIES.map((c,i)=>chip(state,'category',c,c,'cat-'+i,doodle(TOPIC_DOODLE[c],'sm'))).join('')}</div>
   </div>
   <div class="case-grid" id="case-grid">${list.length?list.map(caseCard).join(''):`<div class="empty">${doodle('search','lg')}<strong>조건에 맞는 사례가 없어요</strong><p>검색어를 지우거나 다른 조건을 골라 보세요.</p>${btn('clear-filters','모든 사례 보기','btn primary')}</div>`}</div>
  </section>
 </main>`;
}
