// 무대 입구: 앱 전체에서 무대 하나(같은 렌더러·캔버스)를 함께 씁니다.
import {createDirector} from './director.js';
import {createFlatRenderer} from './flat.js';
import {resolveStageMode} from './support.js';

const PREF='dasi.stage',SLOW='dasi.stage.slow';
let director=null,webgl2=null,noticeFn=null,modeFn=null;

export function readStagePreference() {
 try{const v=localStorage.getItem(PREF);return ['auto','on','off'].includes(v)?v:'auto';}catch{return 'auto';}
}
function hasWebGL2() {
 if(webgl2!==null)return webgl2;
 try{const c=document.createElement('canvas'),g=c.getContext('webgl2');webgl2=!!g;g?.getExtension('WEBGL_lose_context')?.loseContext();}catch{webgl2=false;}
 return webgl2;
}
export function stageMode(setting=readStagePreference()) {
 let slow=false;try{slow=localStorage.getItem(SLOW)==='1';}catch{}
 return resolveStageMode({setting,webgl2:hasWebGL2(),saveData:!!navigator.connection?.saveData,deviceMemory:navigator.deviceMemory,cores:navigator.hardwareConcurrency,slow});
}
export function writeStagePreference(value) {
 const v=['auto','on','off'].includes(value)?value:'auto';
 try{localStorage.setItem(PREF,v);if(v==='on')localStorage.removeItem(SLOW);}catch{}
 director?.setSlowFallback(v==='auto');director?.setMode(stageMode(v));
 return v;
}
export function onStageNotice(fn){noticeFn=fn;}
export function onStageMode(fn){modeFn=fn;}
// 연습실 3D에 필요한 파일(render3d.js가 불러오는 모든 파일, tests/stage.test.mjs가 목록을 확인).
export const STAGE_3D_FILES=['./render3d.js','../vendor/three-stage.js','./room.js','./textures.js','./character.js','./post.js','./looks.js','../artwork.js','./acting.js','./support.js'];
let preloaded=false;
// 3D를 끄거나 데이터 절약·느린 기기면 미리 준비하지 않습니다(WebGL 확인 없이 정합니다).
function wants3D() {
 let slow=false;try{slow=localStorage.getItem(SLOW)==='1';}catch{}
 return resolveStageMode({setting:readStagePreference(),webgl2:true,saveData:!!navigator.connection?.saveData,deviceMemory:navigator.deviceMemory,cores:navigator.hardwareConcurrency,slow})==='3d';
}
// 파일만 받아 둡니다(modulepreload).
export function preloadStage() {
 if(preloaded||!wants3D())return;
 preloaded=true;
 for(const file of STAGE_3D_FILES){const link=document.createElement('link');link.rel='modulepreload';link.href=new URL(file,import.meta.url).href;document.head.append(link);}
}
const whenIdle=(cb,timeout)=>window.requestIdleCallback?requestIdleCallback(cb,{timeout}):setTimeout(cb,200);
// 무대를 미리 만들어 둡니다: 파일 → 방 → 셰이더 → 숨은 첫 장면. 연습실에 들어가면 이 무대를 그대로 붙여 바로 보입니다.
// 사례를 열어 볼 때는 그 사례의 학생을 앉혀 둡니다. 팝업이 뜨는 움직임을 방해하지 않게 한가할 때 합니다.
export function warmStage(scenario) {
 if(!wants3D())return;
 preloadStage();whenIdle(()=>{if(wants3D())getStage().warm(scenario);},600);
}
// 첫 화면을 다 그리고 한가해진 뒤에 시작합니다(첫 화면이 그려지는 동안은 3D 파일도 WebGL도 쓰지 않음).
export function warmStageWhenIdle(scenario) {
 const later=()=>setTimeout(()=>{if(!director)warmStage(scenario);},500);
 if(document.readyState==='complete')later();else addEventListener('load',later,{once:true});
}
export const currentStage=()=>director;
// 느린 기기에서 그림 무대로 바꾸는 것은 '자동'일 때만입니다(설계 5.6).
export function getStage({forceMode,slowFallback=readStagePreference()==='auto'}={}) {
 if(!director)director=createDirector({
  mode:forceMode||stageMode(),
  reducedMotion:matchMedia('(prefers-reduced-motion: reduce)').matches,
  load3D:()=>import('./render3d.js').then(m=>m.createRenderer3D),
  createFlat:createFlatRenderer,
  slowFallback,
  onNotice:text=>noticeFn?.(text),
  onMode:kind=>modeFn?.(kind)
 });
 return director;
}
