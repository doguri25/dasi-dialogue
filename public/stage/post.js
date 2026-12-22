// 화면 마무리: 장면 → 빛 번짐 → 배경 흐림·색 보정 → 톤 매핑(OutputPass).
// 폭주 구구단(pokju-edu)의 js_fx2.js와 grade.frag 구성을 대화실에 맞게 줄였습니다.
const GRADE=`uniform sampler2D tDiffuse,tDepth;uniform float uTime,uMood,uAspect,uSunAmt,uBlur,uFocus,uNear,uFar;uniform vec2 uSun;varying vec2 vUv;
float h(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
float dist(vec2 uv){float z=texture2D(tDepth,uv).x*2.-1.;return 2.*uNear*uFar/(uFar+uNear-z*(uFar-uNear));}
// 초점 뒤로 얼마나 흐린가(0~1). 앉은 사람들까지는 0이라 얼굴은 늘 또렷합니다.
float coc(float d){return smoothstep(uFocus+.45,uFocus+1.7,d);}
// 배경 흐림: 나선 위 16곳을 모읍니다. 앞에 있는 또렷한 사람의 색은 무게를 0에 가깝게 두어 배경으로 번지지 않습니다.
vec3 soften(vec3 here){
 float c0=coc(dist(vUv));if(c0<.02)return here;
 vec3 sum=here;float n=1.,a=h(vUv*517.)*6.2832;
 for(int i=0;i<16;i++){
  float r=sqrt((float(i)+.5)/16.)*c0*.0105;a+=2.39996;
  vec2 uv=vUv+vec2(cos(a)/uAspect,sin(a))*r;
  float w=smoothstep(0.,.5,coc(dist(uv)));vec3 s=min(texture2D(tDiffuse,uv).rgb,vec3(3.));
  sum+=s*w;n+=w;
 }
 return sum/n;
}
void main(){
 vec3 col=texture2D(tDiffuse,vUv).rgb;
 if(uBlur>.5)col=soften(col);
 col=pow(max(col,vec3(0.)),vec3(1.05));
 vec2 c=vUv-.5;c.x*=uAspect*.62;float r=length(c);
 float l=dot(col,vec3(.2126,.7152,.0722));
 // 긴장(uMood>0): 조금 차갑고 채도가 낮게, 안도(uMood<0): 조금 따뜻하게
 float tense=max(uMood,0.),warm=max(-uMood,0.);
 col=mix(col,vec3(l),.12*tense);
 col*=mix(vec3(1.),vec3(.96,.985,1.04),tense);
 col*=mix(vec3(1.),vec3(1.04,1.,.95),warm);
 // 오후 햇빛의 색: 밝은 곳은 살짝 따뜻하게, 그늘은 살짝 서늘하게(폭주 구구단 grade.frag의 노을·밤 갈라 물들이기를 낮의 방에 맞춤)
 l=dot(col,vec3(.2126,.7152,.0722));
 col=mix(col*vec3(.95,.985,1.045),col*vec3(1.035,1.,.95),smoothstep(.04,.55,l));
 col=mix(vec3(l),col,1.06);
 // 창(해)이 있는 쪽에 번지는 따뜻한 빛: 창이 화면 밖으로 나가도 가장자리에서 은은하게 남습니다.
 vec2 sd=vUv-uSun;sd.x*=uAspect;col+=vec3(1.,.82,.56)*uSunAmt*(exp(-dot(sd,sd)*5.)*.055+exp(-dot(sd,sd)*40.)*.035);
 col*=1.-smoothstep(.5,1.05,r)*.16;
 col+=(h(vUv*913.+fract(uTime)*41.)-.5)*.012;
 gl_FragColor=vec4(col,1.);
}`;

export function createPost(T,renderer,scene,camera) {
 let composer=null,bloom=null,grade=null,rt=null,blur=true,quads=null,plane=null;
 try{
  rt=new T.WebGLRenderTarget(2,2,{type:T.HalfFloatType,samples:4});
  composer=new T.EffectComposer(renderer,rt);
  composer.addPass(new T.RenderPass(scene,camera));
  bloom=new T.UnrealBloomPass(new T.Vector2(256,256),.2,.4,1.08);
  const size=bloom.setSize.bind(bloom);
  bloom.setSize=(w,h)=>{const k=Math.min(1,960/Math.max(1,w));size(Math.round(w*k),Math.round(h*k));};
  // 한 픽셀의 NaN이 빛 번짐으로 화면 전체를 검게 만들지 않도록(pokju-edu 1.4와 같음)
  const hp=bloom.materialHighPassFilter,from='vec4 texel = texture2D( tDiffuse, vUv );';
  if(hp.fragmentShader.includes(from)){hp.fragmentShader=hp.fragmentShader.replace(from,from+'\n\t\t\tif ( any( isnan( texel ) ) || any( isinf( texel ) ) ) texel = vec4( 0.0 );');hp.needsUpdate=true;}
  composer.addPass(bloom);
  grade=new T.ShaderPass({uniforms:{tDiffuse:{value:null},uTime:{value:0},uMood:{value:0},uAspect:{value:1},uSun:{value:new T.Vector2(.8,.8)},uSunAmt:{value:0},tDepth:{value:null},uBlur:{value:0},uFocus:{value:1.8},uNear:{value:camera.near},uFar:{value:camera.far}},vertexShader:'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',fragmentShader:GRADE});
  composer.addPass(grade);
  // 깊이는 장면이 그려지는 버퍼(composer의 읽기 버퍼)에만 붙입니다. 색 보정이 그 깊이를 읽어 배경만 흐립니다.
  composer.readBuffer.depthTexture=new T.DepthTexture(2,2);
  const draw=grade.render.bind(grade);
  grade.render=(r,write,read,...rest)=>{grade.uniforms.tDepth.value=read.depthTexture;grade.uniforms.uBlur.value=blur&&read.depthTexture?1:0;draw(r,write,read,...rest);};
  composer.addPass(new T.OutputPass());
  // 첫 장면 전에 장면 셰이더와 함께 준비할 후처리 셰이더(그리지는 않음)
  quads=new T.Scene();plane=new T.PlaneGeometry(1,1);plane.deleteAttribute('normal');   // 실제 후처리 판처럼 법선 없이(있으면 다른 셰이더로 쳐서 다시 만듦)
  for(const m of [bloom.materialHighPassFilter,...bloom.separableBlurMaterials,bloom.compositeMaterial,bloom.blendMaterial,grade.material])quads.add(new T.Mesh(plane,m));
 }catch{composer?.dispose?.();composer=null;rt?.dispose();rt=null;quads=null;}
 let mood=0,moodTarget=0;
 return {
  get active(){return !!composer;},
  get target(){return composer?rt:null;},   // 장면이 실제로 그려지는 렌더 타깃(셰이더 미리 컴파일에 씀)
  get passes(){return quads;},   // 후처리 재질을 모은 장면(셰이더 미리 컴파일에 씀)
  setSize(w,h){if(!composer)return;composer.setPixelRatio(renderer.getPixelRatio());composer.setSize(w,h);grade.uniforms.uAspect.value=w/Math.max(1,h);},
  setBloom(on){if(bloom)bloom.enabled=on;},
  setBlur(on){blur=!!on;},
  setFocus(d){if(grade)grade.uniforms.uFocus.value=d;},
  setMood(v){moodTarget=Math.max(-1,Math.min(1,v));},
  setSun(x,y,on){if(!grade)return;grade.uniforms.uSun.value.set(x,y);grade.uniforms.uSunAmt.value=on;},
  render(dt,time){
   mood+=(moodTarget-mood)*(1-Math.exp(-dt*1.5));
   if(!composer){renderer.render(scene,camera);return;}
   grade.uniforms.uTime.value=time;grade.uniforms.uMood.value=mood;
   composer.render(dt);
  },
  dispose(){composer?.dispose?.();rt?.dispose();plane?.dispose();}
 };
}
