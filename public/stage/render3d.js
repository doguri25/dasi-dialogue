// 3D 무대. 폭주 구구단 엔진과 같은 구성: sRGB 출력, 톤 매핑, 그림자, PMREM 환경광, 후처리, 셰이더 미리 컴파일.
import * as T from '../vendor/three-stage.js';
import {buildRoom,TABLE_Y,SEAT_Y,SEAT_R,TABLE_R} from './room.js';
import {createCharacter} from './character.js';
import {createPost} from './post.js';
import {LOOKS,chairFabricFor} from './looks.js';
import {poseFor} from './acting.js';
import {QUALITY_LEVELS,nextQualityLevel,isTooSlow} from './support.js';

const TENSION={calm:0,open:-.2,hesitant:.25,anxious:.6,defensive:.55,upset:.5,withdrawn:.7,relieved:-.6};
// 앉은 2등신 캐릭터의 머리 가운데 높이(바닥 기준)
const HEAD_Y={elementary:.68,middle:.7,high:.72,adult:.74,undefined:.7};

// 만드는 일을 짧게 나눠, 그 사이에 누르기·쓰기·화면 전환이 끼어들 수 있게 합니다.
const breathe=()=>new Promise(r=>setTimeout(r));

export async function createRenderer3D(container,{reducedMotion=false,preserveDrawingBuffer=false,onSlow,onFirstFrame,bestLevel=0,fixedLevel,checkShaders=false}={}) {
 const canvas=document.createElement('canvas');canvas.className='stage-canvas-3d';container.appendChild(canvas);
 let renderer;
 try{renderer=new T.WebGLRenderer({canvas,antialias:false,alpha:false,powerPreference:'high-performance',preserveDrawingBuffer});}
 catch(err){canvas.remove();throw err;}
 if(!renderer.capabilities.isWebGL2){renderer.dispose();canvas.remove();throw new Error('WebGL2가 필요합니다.');}
 renderer.debug.checkShaderErrors=checkShaders;   // 셰이더마다 오류를 되묻는 일은 그래픽 장치를 기다리게 하므로 개발용 실험실에서만 합니다
 renderer.outputColorSpace=T.SRGBColorSpace;
 // 중립(Khronos PBR Neutral) 톤 매핑: ACES는 살갗을 누렇고 뿌옇게 바꾸므로, 칠한 색이 그대로 보이는 쪽을 씁니다.
 renderer.toneMapping=T.NeutralToneMapping;renderer.toneMappingExposure=.98;
 renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFShadowMap;

 await breathe();
 const scene=new T.Scene();scene.background=new T.Color('#efe6d6');
 const room=buildRoom(T,{anisotropy:renderer.capabilities.getMaxAnisotropy?.()||1,still:reducedMotion});scene.add(room.group);
 await breathe();
 // 반사광은 이 방을 본뜬 장면에서 굽습니다(실패하면 three.js의 기본 방 조명).
 let env=null;try{env=room.environment(renderer);}catch{env=null;}
 if(!env){const pm=new T.PMREMGenerator(renderer);env=pm.fromScene(new T.RoomEnvironment(),.04);pm.dispose();}
 scene.environment=env.texture;scene.environmentIntensity=.55;
 await breathe();
 const camera=new T.PerspectiveCamera(40,16/10,.05,30);
 const post=createPost(T,renderer,scene,camera);

 const fixed=Number.isInteger(fixedLevel)?Math.max(0,Math.min(QUALITY_LEVELS.length-1,fixedLevel)):null;   /* 실험실 전용: 자동 화질을 멈춤 */
 const best=fixed??Math.max(0,Math.min(QUALITY_LEVELS.length-1,bestLevel|0));
 const cast=new Map();let phase='pre',focus=null,level=best,disposed=false,paused=false,lost=false;
 const lostFns=[];
 const camPos=new T.Vector3(0,.8,1.05),camLook=new T.Vector3(0,.6,-.8),wantPos=camPos.clone(),wantLook=camLook.clone();let hFov=46,wantFov=46,minV=30,tallV=30,seed=1;
 // 말풍선·얼굴 단추가 무대를 덮는 폭(CSS의 --stage-left/right/top/bottom). 남은 자리의 가운데에 학생이 오도록 화면을 밉니다.
 let insetL=0,insetR=0,insetT=0,insetB=0;
 const teacherHead=new T.Vector3(0,.78,SEAT_R+.15);

 function headOf(role){const c=cast.get(role);if(!c)return null;const v=new T.Vector3();c.char.head.getWorldPosition(v);return v;}
 function shot(){
  const roles=[...cast.keys()];
  // 첫 화면: 왼쪽에 문구가 떠 있으므로 두 학생이 화면 오른쪽에 오도록 옆으로 옮겨 봅니다.
  if(phase==='lobby'){const shift=(camera.aspect||1.6)>1.8?-.62:0;wantPos.set(shift,1.0,1.8);wantLook.set(shift,.5,-.3);wantFov=58;minV=36;tallV=36;return;}
  if(roles.length<=1){
   const c=cast.get(roles[0]),y=HEAD_Y[c?.look.age]??1.12;
   wantPos.set(0,.78,SEAT_R+.12);wantLook.set(0,y-.09,-SEAT_R);wantFov=36;minV=31;tallV=56;return;
  }
  if(focus&&cast.has(focus)){
   const h=headOf(focus)||new T.Vector3();
   wantPos.set(h.x*.2,.9,SEAT_R+.55);wantLook.set(h.x*.85,h.y-.1,h.z*.9);wantFov=50;minV=38;tallV=58;return;
  }
  wantPos.set(0,1.0,SEAT_R+.7);wantLook.set(-.1,.5,-.4);wantFov=camera.view?.enabled?78:72;minV=42;tallV=62;
 }
 // 가로 화각을 맞추되, 아주 넓고 낮은 무대에서도 얼굴이 잘리지 않도록 세로 화각의 하한을 둡니다.
 // 정사각형에 가까운 무대(PC에서 대화 기록 옆)에서는 너무 가까워 보이지 않게 세로 화각을 조금 더 엽니다.
 function applyFov(){if(phase==='lobby'){const shift=(camera.aspect||1.6)>1.8?-.62:0;if(Math.abs(wantPos.x-shift)>.01){wantPos.x=shift;wantLook.x=shift;}}const v=camera.view?.enabled?camera.view:null,freeH=v?v.fullHeight-insetT-insetB:1,aspect=v?(v.fullWidth-insetL-insetR)/freeH:camera.aspect||1.6,f=2*Math.atan(Math.tan(hFov*Math.PI/360)/aspect)*180/Math.PI,lo=!v&&aspect<1.25?Math.max(minV,tallV):minV,want=Math.max(lo,Math.min(64,f));
  camera.fov=v?2*Math.atan(Math.tan(want*Math.PI/360)*v.fullHeight/freeH)*180/Math.PI:want;camera.updateProjectionMatrix();}

 let cut=false,raf=0,lastDraw=0,started=false,time=0,samples=[],evalT=0,slowT=0,sized='',slowSent=false;
 // 무대가 문서에 붙어 있지 않거나 크기가 없으면 그리지 않습니다(크기 0 버퍼는 그래픽 오류를 쏟아냅니다).
 const hasSize=()=>container.isConnected&&container.clientWidth>1&&container.clientHeight>1;
 const inset=(name,w)=>{const v=getComputedStyle(container).getPropertyValue(name).trim(),n=parseFloat(v)||0;return Math.max(0,Math.min(w*.6,v.endsWith('%')?n*w/100:n));};
 function resize(){
  if(!hasSize())return;
  const w=container.clientWidth,h=container.clientHeight,max=(matchMedia('(max-width: 900px)').matches?1.25:1.5);
  insetL=inset('--stage-left',w);insetR=inset('--stage-right',w);insetT=inset('--stage-top',h);insetB=inset('--stage-bottom',h);const fit=Math.min(1,h*.45/(insetT+insetB||1));insetT*=fit;insetB*=fit; // 아주 낮은 무대에서도 절반 넘게는 남깁니다
  renderer.setPixelRatio(Math.min(devicePixelRatio||1,max)*QUALITY_LEVELS[level].scale);
  renderer.setSize(w,h,false);post.setSize(w,h);
  if(insetL||insetR||insetT||insetB)camera.setViewOffset(w,h,(insetR-insetL)/2,(insetB-insetT)/2,w,h);else{camera.clearViewOffset();camera.aspect=w/h;}
  applyFov();sized=w+'x'+h;
  if(started&&!lost&&!disposed&&!cut)post.render(0,time);   /* 크기를 바꾸면 캔버스가 비므로 바로 한 장 그려 깜박이지 않게 합니다 */
 }
 const ro=new ResizeObserver(()=>resize());ro.observe(container);
 // 화면 밖으로 스크롤되면 그리기를 멈춥니다.
 let visible=true;const io=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;debug.visible=visible;if(visible&&!paused&&!lost&&!disposed&&!raf){lastDraw=0;raf=requestAnimationFrame(frame);}});io.observe(container);

 function applyQuality(){const q=QUALITY_LEVELS[level];room.setShadows(q.shadows);renderer.shadowMap.enabled=q.shadows;post.setBloom(q.bloom);post.setBlur(q.blur);room.setFine(q.fine);room.setDetail(q.atmosphere);for(const c of cast.values())c.char.setFine?.(q.fine);resize();}

 function setCast({seats=[],phase:ph='pre'}={}){
  stopWarm();debug.warmed=false;
  phase=ph;const roles=seats.map(s=>s.role);
  for(const [role,c] of cast){const seat=seats.find(s=>s.role===role);if(!seat||seat.lookKey!==c.lookKey){c.char.dispose();cast.delete(role);}}
  // 의자 천은 그 자리에 앉는 캐릭터의 옷과 겹치지 않는 색으로 고릅니다.
  const fabrics=Object.fromEntries(seats.map(s=>[s.role,chairFabricFor(s.role,s.lookKey)]));
  const anchors=room.arrange(ph==='pre'?'pre':ph==='lobby'?'lobby':'main',roles,fabrics);
  for(const s of seats){
   let c=cast.get(s.role);
   if(!c){const look=LOOKS[s.lookKey]||LOOKS['elementary-a'];c={char:createCharacter(T,look,{seed:seed++,still:reducedMotion}),look,lookKey:s.lookKey,state:'idle',mood:s.mood||'calm',intensity:s.intensity??.55};c.char.setFine?.(QUALITY_LEVELS[level].fine);scene.add(c.char.group);cast.set(s.role,c);}
   const a=anchors[s.role];c.char.group.position.copy(a.position);c.baseY=a.position.y;c.char.group.rotation.y=a.facing;
   c.mood=s.mood||c.mood;c.intensity=s.intensity??c.intensity;c.state='idle';c.char.setPose(poseFor(c.mood,{state:'idle',intensity:c.intensity}),'idle');
   if(!c.posed){c.posed=true;c.char.lookAt(teacherHead);c.char.update(1,time);}   // 첫 그림부터 자세와 입 모양을 갖춥니다
  }
  if(focus&&!cast.has(focus))focus=null;
  shot();if(reducedMotion||!started){camPos.copy(wantPos);camLook.copy(wantLook);hFov=wantFov;}
  updateTension();
  prepare();
 }
 // 셰이더 미리 컴파일: 장면은 화면이 아니라 후처리의 렌더 타깃에 그려지므로 그 타깃에 맞춘 셰이더를 준비합니다.
 // 화면용으로 준비하면 쓰이지 않고, 첫 프레임에 장면 셰이더를 모두 다시 컴파일해 무대가 늦게 뜹니다.
 // 첫 프레임 전에는 병렬 컴파일(compileAsync)을 기다려 그리는 동안 화면이 멈추지 않게 합니다(최대 3초). 후처리 셰이더도 함께 준비합니다.
 let warming=null,compiled=null;
 function prepare(){
  const prev=renderer.getRenderTarget();
  try{
   renderer.setRenderTarget(post.target||null);
   if(!started&&renderer.compileAsync){const jobs=[renderer.compileAsync(scene,camera)];if(post.passes)jobs.push(renderer.compileAsync(post.passes,camera));const all=Promise.all(jobs).then(link).catch(()=>{}),w=Promise.race([all,new Promise(r=>setTimeout(r,3000))]);compiled=all;warming=w;w.then(()=>{if(warming===w)warming=null;});}
   else renderer.compile(scene,camera);
  }catch{}finally{renderer.setRenderTarget(prev);}
 }
 // 병렬 컴파일을 지원하지 않는 브라우저는 셰이더를 처음 쓸 때 하나씩 멈춰 준비합니다. 한꺼번에 멈추지 않게 조금씩 나눠 끝내 둡니다.
 async function link(){
  let at=performance.now();
  for(const program of [...renderer.info.programs||[]]){
   if(lost||disposed)return;
   program.getUniforms?.();
   if(performance.now()-at>12){await breathe();at=performance.now();}
  }
 }
 // 연습실에 들어가기 전에(무대가 아직 화면에 없을 때) 작은 숨은 화면에 그려 둡니다. 그래픽 장치는 처음 그릴 때
 // 남은 셰이더·질감·그림자를 준비하므로, 이 일을 미리 해 두면 들어가자마자 첫 장면이 뜹니다. 보이는 첫 프레임(started)으로는 치지 않습니다.
 // 셰이더 몇 개씩 나눠 그려 첫 화면이 멈추지 않게 합니다. 그사이 연습실에 들어가거나 사람이 바뀌면 가려 둔 것을 바로 되돌리고 그만둡니다.
 let warmTurn=0,hidden=[];
 function stopWarm(){warmTurn++;for(const o of hidden)o.visible=true;hidden=[];}
 async function warm(){
  while(warming)await warming;
  // 숨은 첫 장면은 급하지 않으므로 셰이더가 정말 다 될 때까지(최대 60초) 기다립니다. 덜 된 셰이더로 그리면 첫 화면이 멈춥니다.
  for(let c;c!==compiled;)await Promise.race([c=compiled,new Promise(r=>setTimeout(r,60000))]);
  const idle=()=>paused&&!started&&!lost&&!disposed;
  if(!idle()||debug.warmed)return;
  stopWarm();const turn=warmTurn,mine=()=>idle()&&turn===warmTurn;
  const groups=new Map();
  scene.traverse(o=>{if(!o.visible||!o.material||Array.isArray(o.material))return;const k=renderer.properties.get(o.material).currentProgram||o.material;groups.has(k)?groups.get(k).push(o):groups.set(k,[o]);});
  hidden=[...groups.values()].flat();for(const o of hidden)o.visible=false;
  try{
   renderer.setPixelRatio(1);renderer.setSize(160,100,false);post.setSize(160,100);sized='';
   camera.clearViewOffset();camera.aspect=1.6;camera.position.copy(camPos);camera.lookAt(camLook);applyFov();
   const steps=[...groups.values()];
   for(let i=-3;i<steps.length;i+=3){
    for(const o of steps.slice(Math.max(0,i),i+3).flat())o.visible=true;
    post.render(0,0);await drawn();
    if(!mine())return;
   }
   debug.warmed=true;
  }catch{}finally{if(turn===warmTurn)stopWarm();}
 }
 // 화면에 붙지 않은 캔버스의 그리기 명령은 브라우저와 그래픽 계층이 쌓아만 둡니다. 그대로 두면 미리 그린 일이 연습실에 들어간 뒤로 밀리므로,
 // 표식(fence)을 넣고 끝났는지 물어 실제로 그리게 합니다. 화면을 멈추지 않도록 기다리지 않고 묻기만 합니다(최대 약 5초).
 async function drawn(){
  const gl=renderer.getContext(),mark=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);if(!mark)return;
  for(let i=0;i<250&&!lost&&!disposed&&gl.clientWaitSync(mark,gl.SYNC_FLUSH_COMMANDS_BIT,0)===gl.TIMEOUT_EXPIRED;i++)await new Promise(r=>setTimeout(r,20));
  gl.deleteSync(mark);
 }
 function updateTension(){let t=0,n=0;for(const c of cast.values()){t+=(TENSION[c.mood]??0)*c.intensity;n++;}post.setMood(n?t/n:0);}
 function setState(role,state,{mood,intensity}={}){
  const c=cast.get(role);if(!c)return;
  if(mood)c.mood=mood;if(typeof intensity==='number')c.intensity=intensity;c.state=state;
  c.char.setPose(poseFor(c.mood,{state,intensity:c.intensity}),state);updateTension();
 }
 function setMouth(role,shape,open){cast.get(role)?.char.setMouth(shape,open);}
 function setFocus(role){focus=role&&cast.has(role)?role:null;shot();if(reducedMotion){camPos.copy(wantPos);camLook.copy(wantLook);hFov=wantFov;}}

 // 무대의 캐릭터 고르기: 화면 좌표(-1~1)에서 광선을 쏘아 가장 가까운 캐릭터를 찾습니다.
 const ray=new T.Raycaster(),ndc=new T.Vector2();let hover=null;
 function pick(x,y){
  if(!hasSize()||!Number.isFinite(x)||!Number.isFinite(y))return null;
  camera.updateMatrixWorld();ndc.set(x,y);ray.setFromCamera(ndc,camera);
  let best=null;
  for(const [role,c] of cast){const hit=ray.intersectObject(c.char.group,true)[0];if(hit&&(!best||hit.distance<best.d))best={role,d:hit.distance};}
  return best?best.role:null;
 }
 // 검사·도움말용: 캐릭터 머리가 화면의 어디에 있는지(-1~1)
 function screenOf(role){const h=headOf(role);if(!h)return null;h.project(camera);return {x:+h.x.toFixed(3),y:+h.y.toFixed(3)};}
 // 그리기 반복: 아무도 말하지 않으면 초당 30프레임, 프레임 시간 중앙값으로 화질을 조절합니다.
 const debug={fps:0,level,warmed:false,paused:false,visible:true,attention:null,draws:0};
 // 마우스(선생님의 손짓)를 따라 보기: 무대 위 좌표(-1~1)를 교사 자리 앞의 한 점으로 바꿉니다.
 let pointer=null;const pointerWorld=new T.Vector3(),drift=new T.Vector3(),sunPoint=new T.Vector3();
 // 그리기가 잇달아 실패하면(셰이더·드라이버 오류 등) 매 프레임 오류를 내며 멈추지 않고, 문맥을 잃었을 때처럼 그림 무대로 넘깁니다.
 let frameErrors=0;
 function onFrameError(err){
  if(++frameErrors===1){try{console.warn('다시, 대화 3D 그리기 오류:',err);}catch{}}
  if(frameErrors>=3&&!lost){lost=true;if(raf){cancelAnimationFrame(raf);raf=0;}lostFns.forEach(fn=>{try{fn('errors');}catch{}});}
 }
 function frame(now){
  if(paused||lost||disposed){raf=0;return;}
  raf=requestAnimationFrame(frame);
  try{if(drawFrame(now))frameErrors=0;}catch(err){onFrameError(err);}   /* 실제로 그린 프레임만 성공으로 셉니다 */
 }
 function drawFrame(now){
  if(!visible){raf&&cancelAnimationFrame(raf);raf=0;lastDraw=0;return;}
  const open=document.querySelector('dialog[open]');
  if(!hasSize()||(open&&!open.contains(container))){lastDraw=0;return;}   /* 대화창이 열려 있으면 그리지 않습니다(무대가 그 창 안에 있을 때는 그립니다) */
  if(warming){lastDraw=0;return;}   /* 첫 프레임 전 셰이더 준비 중 */
  if(sized!==container.clientWidth+'x'+container.clientHeight)resize();
  const speaking=[...cast.values()].some(c=>c.state==='speaking'),target=speaking?1000/60:1000/30;
  if(lastDraw&&now-lastDraw<target-4)return;
  const interval=lastDraw?now-lastDraw:target;lastDraw=now;
  const dt=Math.min(.1,interval/1000);time+=dt;
  if(interval<4000)samples.push(interval-(target-1000/60));   /* 아주 느린 기기도 셉니다. 탭을 숨겼다 돌아온 간격은 visibilitychange에서 지웁니다. */
  // 1초마다 중앙값을 보고 화질을 조절합니다. 아주 느리면(90ms 넘음) 두 단계씩 낮춥니다.
  if((evalT+=interval/1000)>=1&&samples.length>=4){
   const sorted=samples.slice().sort((a,b)=>a-b),median=sorted[Math.floor(sorted.length/2)],span=evalT;samples=[];evalT=0;
   debug.fps=Math.round(1000/Math.max(1,median));
   let next=fixed??nextQualityLevel(median,level,best);if(median>90&&fixed===null)next=nextQualityLevel(median,next,best);
   if(next!==level){level=next;debug.level=level;applyQuality();}
   if(isTooSlow(median,level)){slowT+=span;if(slowT>=3&&!slowSent){slowSent=true;onSlow?.();}}else slowT=0;
  }
  if(cut){cut=false;camPos.copy(wantPos);camLook.copy(wantLook);hFov=wantFov;}   // 돌아온 첫 장면은 새 자리의 카메라로
  const kc=reducedMotion?1:1-Math.exp(-dt*2.4);
  camPos.lerp(wantPos,kc);camLook.lerp(wantLook,kc);hFov+=(wantFov-hFov)*kc;
  camera.position.copy(camPos);
  if(!reducedMotion)camera.position.add(drift.set(Math.sin(time*.37)*.006,Math.sin(time*.53)*.004,0));
  camera.lookAt(camLook);applyFov();
  const speaker=[...cast.entries()].find(([,c])=>c.state==='speaking')?.[0];
  let follow=null;
  if(pointer&&!speaker){pointerWorld.set(pointer.x,pointer.y,.5).unproject(camera).sub(camera.position).normalize().multiplyScalar(1.4).add(camera.position);follow=pointerWorld;}
  debug.attention=follow?{x:+pointer.x.toFixed(2),y:+pointer.y.toFixed(2)}:null;
  for(const [role,c] of cast){
   const t=speaker&&speaker!==role?headOf(speaker):follow||teacherHead;
   c.char.lookAt(t);c.char.update(dt,time);
   const lift=hover===role?1:0;c.lift=reducedMotion?lift:(c.lift||0)+(lift-(c.lift||0))*(1-Math.exp(-dt*12));
   if(typeof c.baseY==='number'){c.char.group.position.y=c.baseY+c.lift*.02;c.char.group.scale.setScalar(1+c.lift*.025);}
  }
  // 초점: 가장 멀리 앉은 사람까지는 또렷하게, 그 뒤의 책장·벽은 부드럽게 흐립니다.
  let far=0;for(const c of cast.values())far=Math.max(far,camera.position.distanceTo(c.char.group.position));post.setFocus(far||1.8);
  room.update(dt,time);
  sunPoint.copy(room.windowCenter).project(camera);post.setSun((sunPoint.x+1)/2,(sunPoint.y+1)/2,sunPoint.z<1?1:0);
  const first=!started;if(first)debug.programs={beforeFirst:renderer.info.programs?.length??0};
  post.render(dt,time);started=true;debug.draws++;
  if(first){debug.programs.afterFirst=renderer.info.programs?.length??0;try{onFirstFrame?.();}catch{}}
  return true;
 }
 if(best>0)applyQuality();else resize();
 setCast({seats:[],phase:'pre'});raf=requestAnimationFrame(frame);

 const onVisibility=()=>{lastDraw=0;samples=[];evalT=0;};document.addEventListener('visibilitychange',onVisibility);
 // 문맥이 끊기면 그리기를 멈추고 알립니다. 다 쓴 무대(dispose)는 더 알리지 않고, 되살리지도 않습니다.
 canvas.addEventListener('webglcontextlost',e=>{if(disposed)return;e.preventDefault();lost=true;if(raf){cancelAnimationFrame(raf);raf=0;}lostFns.forEach(fn=>{try{fn('context');}catch{}});});

 return {
  kind:'3d',canvas,debug,
  setCast,setState,setMouth,setFocus,resize,warm,
  pick,screenOf,
  setHover(role){hover=role&&cast.has(role)?role:null;},
  setPointer(x,y){pointer=x==null?null:{x:Math.max(-1,Math.min(1,x)),y:Math.max(-1,Math.min(1,y))};if(!pointer)debug.attention=null;},
  get frames(){return started;},
  get held(){return hidden.length;},   // 검사용: 미리 그리느라 잠깐 가려 둔 물건 수(보일 때는 늘 0)
  pause(){paused=true;debug.paused=true;if(raf){cancelAnimationFrame(raf);raf=0;}},
  resume(){stopWarm();if(paused){visible=true;cut=true;}paused=false;debug.paused=false;lastDraw=0;resize();if(!raf&&!lost&&!disposed)raf=requestAnimationFrame(frame);},
  onLost(fn){lostFns.push(fn);},
  // 끊긴 문맥이 돌아오면 한 번 알립니다. 이 무대를 정리(dispose)한 뒤에도 기다리며, 돌려받은 옛 문맥은 쓰지 않으니 바로 놓아 줍니다.
  watchRestore(fn){
   const on=()=>{canvas.removeEventListener('webglcontextrestored',on);try{canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();}catch{}fn();};
   canvas.addEventListener('webglcontextrestored',on);
   return ()=>canvas.removeEventListener('webglcontextrestored',on);
  },
  dispose(){if(disposed)return;disposed=true;lostFns.length=0;cancelAnimationFrame(raf);ro.disconnect();io.disconnect();document.removeEventListener('visibilitychange',onVisibility);for(const c of cast.values())c.char.dispose();cast.clear();room.dispose();post.dispose();env.dispose();renderer.dispose();canvas.remove();}
 };
}
