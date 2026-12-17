'use strict';
(() => {
const byId=id=>document.getElementById(id);
const canvas=byId('view'), stage=byId('stage'), status=byId('status'), zoom=byId('zoom');
const clamp=(v,a,b)=>Math.max(a,Math.min(v,b));
const mix=(a,b,t)=>a+(b-a)*t;
const rad=Math.PI/180, reduce=matchMedia('(prefers-reduced-motion: reduce)');
const origin=[4*rad,8*rad,1,0,1.292,0]; // azimuth, elevation, magnification, point of interest
const minZoom=.48,maxZoom=7.5;
let pose=origin.slice(), transition, previous, open=false, water=true, lidTime=0;
let width,height,scale,cx,cy,dpr,queued=false,ready=false,previousTime=0;
let codec, renderer, flowStarted=-1, flowStopped=Infinity, lastZoom=-1;
const full=byId('fullscreen');
const panels=['download','info','color','scene'].map(id=>{
  const button=byId(id), panel=byId(button.getAttribute('aria-controls'));
  return {id,button,panel};
});
let current=null,finish=0,setting=0;
function selectPanel(next,returnFocus=false){
  const was=current;
  current=next;
  for(const entry of panels){
    entry.panel.hidden=next!==entry;
    entry.button.setAttribute('aria-expanded',String(next===entry));
  }
  stage.classList.toggle('picking',!!next?.panel.classList.contains('chooser'));
  if(next) {
    next.panel.scrollTop=0;
    const active=next.panel.querySelector('button[aria-pressed=true]');
    (active||next.panel.querySelector('button')).focus({preventScroll:true});
  }else if(returnFocus)was?.button.focus({preventScroll:true});
}
for(const entry of panels){
  entry.button.onclick=()=>selectPanel(current===entry?null:entry);
  entry.panel.querySelector('.dismiss,#dismiss').onclick=()=>selectPanel(null,true);
}
byId('saveObj').addEventListener('click',()=>selectPanel(null,true));
document.addEventListener('pointerdown',e=>{
  if(!current||current.panel.contains(e.target)||panels.some(o=>o.button.contains(e.target)))return;
  if(current.panel.classList.contains('chooser')&&e.target===canvas)return;
  selectPanel(null);
});
const colors=Array.from(document.querySelectorAll('#colors [data-color]'));
const scenes=Array.from(document.querySelectorAll('#scenes [data-bg]'));
function setChoice(buttons,i){
  buttons.forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)));
}
colors.forEach((button,i)=>button.onclick=()=>{
  finish=i;setChoice(colors,i);
  byId('colorName').textContent=button.title;
  request();
});
scenes.forEach((button,i)=>button.onclick=()=>{
  setting=i;setChoice(scenes,i);
  stage.dataset.scene=button.dataset.bg;
  document.querySelector('meta[name=theme-color]').content=['#e9f2f8','#172b46','#fff5e3','#e5ebee'][i];
  request();
});
for(const list of [colors,scenes]){
  for(const [i,button] of list.entries())button.addEventListener('keydown',e=>{
    if(!['ArrowLeft','ArrowUp','ArrowDown','ArrowRight','Home','End'].includes(e.key))return;
    e.preventDefault();e.stopPropagation();
    const step=['ArrowLeft','ArrowUp'].includes(e.key)?-1:1;
    const j=e.key==='Home'?0:e.key==='End'?list.length-1:(i+step+list.length)%list.length;
    list[j].focus();list[j].click();
  });
}
function fullChange(){
  const active=!!(document.fullscreenElement||document.webkitFullscreenElement);
  document.body.classList.toggle('full',active);
  full.setAttribute('aria-label',full.title=active?'Exit fullscreen':'Enter fullscreen');
}
if(!document.fullscreenEnabled&&!document.webkitFullscreenEnabled)full.hidden=true;
full.onclick=async()=>{
  try{
    if(document.fullscreenElement||document.webkitFullscreenElement)
      await (document.exitFullscreen||document.webkitExitFullscreen).call(document);
    else await (stage.requestFullscreen||stage.webkitRequestFullscreen).call(stage);
  }catch{full.hidden=true}
};
document.addEventListener('fullscreenchange',fullChange);
document.addEventListener('webkitfullscreenchange',fullChange);
if(matchMedia('(pointer:coarse)').matches)byId('zoomHint').textContent='Pinch to zoom';

// The original GLB contains the photo atlases, independent canopy and hinge,
// a sampled single-axis rotation clip, and both endpoints of the falling water.
async function readModel(){
  const response=await fetch('assets/wallace.glb');
  if(!response.ok)throw Error('Missing model');
  const bytes=await response.arrayBuffer(), file=new DataView(bytes);
  if(file.getUint32(0,true)!==0x46546c67)throw Error('Invalid GLB');
  const headerSize=file.getUint32(12,true), start=28+headerSize;
  const g=JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,20,headerSize)));
  const node=name=>g.nodes.find(n=>n.name===name);
  function accessor(id){
    const a=g.accessors[id], b=g.bufferViews[a.bufferView];
    const Type={5126:Float32Array,5123:Uint16Array,5125:Uint32Array}[a.componentType];
    return new Type(bytes,start+(b.byteOffset||0)+(a.byteOffset||0),a.count*({SCALAR:1,VEC2:2,VEC3:3,VEC4:4}[a.type]));
  }
  const images=await Promise.all(g.images.map(async img=>{
    const v=g.bufferViews[img.bufferView], data=new Uint8Array(bytes,start+v.byteOffset,v.byteLength);
    const url=URL.createObjectURL(new Blob([data],{type:img.mimeType}));
    const photo=new Image();photo.src=url;
    try{await photo.decode();return photo}finally{URL.revokeObjectURL(url)}
  }));
  const items=[];
  for(const n of g.nodes.filter(n=>n.mesh!==undefined)){
    for(const p of g.meshes[n.mesh].primitives){
      const a=p.attributes, mat=g.materials[p.material].pbrMetallicRoughness;
      const tex=mat.baseColorTexture;
      items.push({
        position:accessor(a.POSITION), normal:accessor(a.NORMAL),
        uv:a.TEXCOORD_0!==undefined?accessor(a.TEXCOORD_0):null,indices:accessor(p.indices),
        finial:p.material===3, moving:n.name==='Lid', texture:tex?g.textures[tex.index].source:-1,
        base:(mat.baseColorFactor||[1,1,1]).slice(0,3).map(v=>Math.pow(v,1/2.2)),
        metal:mat.metallicFactor, rough:mat.roughnessFactor
      });
    }
  }
  const track=g.animations.find(a=>a.name==='OpenLid').samplers[0];
  const times=accessor(track.input), quats=accessor(track.output);
  const angles=times.map((_,i)=>2*Math.atan2(quats[4*i],quats[4*i+3]));
  const duration=times[times.length-1];
  function angle(time){
    let i=1;while(i<times.length-1&&times[i]<time)i++;
    return mix(angles[i-1],angles[i],(time-times[i-1])/(times[i]-times[i-1]));
  }
  return {images,items,duration,angle,pivot:node('Lid').translation,
          source:node('WaterSource').translation,target:node('WaterTarget').translation};
}
const vertexSource=`#version 300 es
precision highp float; precision highp int;
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec2 uv;
uniform vec3 focus,axisRight,axisUp,axisZ,pivot,source,target;
uniform vec2 projection,shift;
uniform float angle,clock,px,pixelRatio;
uniform int mode;
out vec3 N,P,rest;
out vec2 st;
out float age;
${Moka.vertex}
vec3 swing(vec3 v){
  float c=cos(angle),s=sin(angle);
  return vec3(v.x,c*v.y-s*v.z,s*v.y+c*v.z);
}
void main(){
  P=position;N=normal;st=uv;age=0.;rest=position+pivot;
  if(mode==0 && angle!=0.0){P=swing(P);N=swing(N);}
  if(mode==0) P+=pivot;
  if(mode==2){
    // Parametrize height by flight time so the highlights accelerate with gravity.
    float a=position.x, t=position.y, h=.31*t+.69*t*t;
    float phase=6.283185*(t*6.0-clock*17.0);
    float r=max(2.15*pixelRatio/px,.0091*inversesqrt(1.+1.9*t));
    r*=1.+(.04+.065*t)*sin(phase)+.055*sin(phase*1.35+3.*a);
    vec2 wobble=vec2(sin(phase*.47),cos(phase*.56))*.0014*t;
    P=mix(source,target,h);
    P.xz+=wobble+vec2(cos(a),sin(a))*r;
    N=vec3(cos(a),.18*sin(phase+2.*a),sin(a));
    st=vec2(a,t);
  }
  if(mode==3){
    float t=fract(position.x+clock*(3.25+position.z*2.6));
    float theta=position.y+sin(floor(position.x+clock*(3.25+position.z*2.6))*1.6);
    float rad=t*(.015+.052*position.z);
    P=target+vec3(rad*cos(theta),.005+(.012+.031*position.z)*4.*t*(1.-t),rad*sin(theta));
    gl_PointSize=clamp(px*.005*(1.4-t),1.25*pixelRatio,8.*pixelRatio);
    age=t;
  }
  if(mode==4){
    float t=fract(position.z+clock*1.96);
    float r=.009+t*.054;
    P=target+vec3(cos(position.x)*r,.005,sin(position.x)*r);
    P.xz+=position.y*vec2(cos(position.x),sin(position.x))*.0013;
    age=t;
  }
  if(mode>=6)placeMoka();
  vec3 d=P-focus;
  float z=dot(d,axisZ);
  float w=1.0-z/8.0;
  gl_Position=vec4(vec2(dot(d,axisRight),dot(d,axisUp))*projection+shift*w,-z*.12,w);
}`;
const fragmentSource=`#version 300 es
precision highp float; precision highp int;
in vec3 N,P,rest;
in vec2 st;
in float age;
uniform int mode,paint,finish,setting;
uniform vec3 eye,base,axisRight;
uniform float rough,metal,clock,head,tail;
uniform sampler2D atlas;
out vec4 outColor;
${Moka.fragment}
// The colored bands are fixed to the rest mesh, including the moving lid.
vec3 enamel(){
  if(finish==1)return vec3(20.,123.,224.)/255.;
  if(finish==2)return vec3(230.,41.,54.)/255.;
  if(finish==3)return vec3(255.,207.,33.)/255.;
  if(finish==4){
    float band=rest.y*6./2.67;
    vec3 purple=vec3(112.,59.,175.),blue=vec3(39.,91.,217.),green=vec3(22.,153.,77.);
    vec3 yellow=vec3(255.,208.,36.),orange=vec3(255.,123.,23.),red=vec3(235.,53.,72.);
    return (band<1.?purple:band<2.?blue:band<3.?green:band<4.?yellow:band<5.?orange:red)/255.;
  }
  if(finish==5){
    float x=rest.x/max(.001,length(rest.xz));
    return (x<-.34?vec3(22.,71.,155.):x>.34?vec3(237.,49.,63.):vec3(255.,250.,241.))/255.;
  }
  return vec3(233.,175.,66.)/255.;
}
vec3 coating(vec3 tex,vec3 n,vec3 r,float key,float rim){
  // Separate relief and patina from the hue of the photographed iron.
  float lum=dot(tex,vec3(.211,.715,.074));
  float relief=paint==2?.8:clamp(.14+2.35*pow(lum,.84),.18,1.30);
  float lamp=pow(max(0.,dot(r,normalize(vec3(-.57,.82,.6)))),27.);
  float side=pow(max(0.,dot(r,normalize(vec3(.78,.28,-.48)))),17.);
  vec3 pigment=enamel();
  if(finish==6){
    // Wide reflected light sources and a dark horizon in the polished metal.
    float softbox=pow(max(0.,1.-abs(r.y-.42)),9.);
    float strip=pow(max(0.,1.-abs(r.x+.46)),12.)*smoothstep(-.8,.1,r.z);
    float env=.73+.34*smoothstep(-.24,.18,r.y)-.17*bell((r.y+.22)*7.);
    float gloss=.65*lamp+.47*side+.38*softbox+.36*strip+.15*rim;
    vec3 gold=mix(vec3(.62,.31,.06),vec3(1.,.79,.325),clamp(relief*.77+.22*key,0.,1.));
    return gold*(.30+.68*relief)*env+vec3(1.,.91,.73)*gloss;
  }
  float light=paint==2?.83+.31*key+.15*n.y:.94+.095*key;
  vec3 color=pigment*relief*light;
  color+=vec3(.98,.98,1.)*(lamp*.21+.10*side+.05*rim+.25*max(0.,relief-1.));
  return color;
}
vec3 underSky(vec3 color,vec3 n,float rim){
  if(setting==1){
    float warm=pow(max(0.,dot(n,normalize(vec3(1.,.55,-.25)))),3.);
    return color*vec3(.91,.97,1.075)+vec3(.16,.108,.053)*warm+
      vec3(.12,.19,.28)*(rim*.67+.38*max(0.,n.y));
  }
  if(setting==2)return color*vec3(1.055,1.018,.968)+vec3(.035,.024,.005)*max(n.y,0.);
  return color;
}
void main(){
  if(mode==5){outColor=grate();return;}
  if(mode==10){outColor=mist();return;}
  if(mode>=6){outColor=espresso();return;}
  if(mode==1){
    vec2 q=P.xz;
    float contact=exp(-pow(length(q/vec2(.665,.60)),3.6)*1.48);
    float shadow=exp(-dot((q-vec2(.18,-.08))/vec2(.91,.67),(q-vec2(.18,-.08))/vec2(.91,.67))*1.6);
    float opacity=(.47*contact+.245*shadow)*smoothstep(.0,.48,eye.y);
    float r=length(q);
    float halo=brew.x*brew.x*exp(-max(0.,r-.935)*10.)*smoothstep(.0,.45,eye.y);
    opacity=max(opacity,.42*exp(-max(0.,r-.944)*15.)*smoothstep(.0,.32,eye.y));
    outColor=vec4(mix(vec3(.045,.11,.17),vec3(1.,.126,.028),halo),opacity+.19*halo);return;
  }
  if(mode==3||mode==4){
    float strength=smoothstep(.86,1.,head)*(1.-smoothstep(.86,1.,tail));
    if(mode==3){
      float a=length(gl_PointCoord-.5);
      if(a>.5)discard;
      outColor=vec4(.64,.905,1.,strength*(1.-a)*(1.-age*.62));
    }else outColor=vec4(.68,.92,1.,strength*(1.-age)*.78);
    return;
  }
  vec3 n=normalize(N),v=normalize(eye-P);
  if(mode==2){
    if(st.y>head||st.y<tail)discard;
    float phase=6.283185*(st.y*6.-clock*17.);
    float x=dot(n,axisRight), facing=dot(n,v);
    if(facing<0.)discard;
    float shine=pow(max(0.,cos((x+.38)*4.7+.26*sin(phase))),9.);
    float flicker=.5+.5*cos(phase*1.6+st.x*2.1);
    vec3 stream=mix(vec3(.09,.42,.69),vec3(.31,.78,.96),.54+.36*sin(phase*.35+x*4.));
    stream+=vec3(.74,.59,.45)*shine*(.65+.35*flicker)+.24*pow(1.-facing,3.);
    outColor=vec4(stream,.87+.11*shine);return;
  }
  vec3 key=normalize(vec3(-.57,.82,.6));
  float d=dot(key,n), rim=pow(1.-abs(dot(n,v)),3.);
  vec3 reflection=reflect(-v,n);
  float shine=pow(max(0.,dot(reflection,key)),mix(74.,7.,rough));
  if(paint==1||(paint==2&&finish!=0)){
    // Preserve daylight baked into the scan and keep the shaded faces readable.
    vec3 color=texture(atlas,st).rgb;
    if(finish==0)color=pow(color,vec3(.906))*(1.045+.042*d)+vec3(.009,.015,.017)*rim;
    else color=coating(color,n,reflection,d,rim);
    color=underSky(color,n,rim);
    // Roll the brightest highlights off smoothly so relief survives in sunlit areas.
    if(finish!=0){
      vec3 excess=max(color-.76,vec3(0.));
      color=min(color,vec3(.76))+excess/(1.+excess*3.85);
    }
    float bounce=brew.x*brew.x*exp(-max(P.y,0.)*7.65);
    color+=vec3(.62,.085,.014)*bounce*(.73+.27*max(-n.y,0.));
    outColor=vec4(color,1.);
  }else{
    float diffuse=.66+.35*max(0.,d)+.18*n.y+.17*max(0.,dot(n,v));
    vec3 tint=mix(vec3(1.),base,metal);
    float back=pow(max(0.,dot(reflection,normalize(vec3(.63,.5,-.51)))),12.);
    vec3 lit=base*diffuse+tint*(.35*shine+.23*back+.11*rim)*(1.-rough*.62);
    lit+=vec3(.40,.062,.015)*brew.x*brew.x*exp(-max(P.y,0.)*7.65);
    outColor=vec4(underSky(lit,n,rim),1.);
  }
}`;

function makeRenderer(gl,model) {
  function compile(kind,source){
    const shader=gl.createShader(kind);gl.shaderSource(shader,source);gl.compileShader(shader);
    if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader));
    return shader;
  }
  const program=gl.createProgram();
  gl.attachShader(program,compile(gl.VERTEX_SHADER,vertexSource));
  gl.attachShader(program,compile(gl.FRAGMENT_SHADER,fragmentSource));
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const u={};
  for(let i=0;i<gl.getProgramParameter(program,gl.ACTIVE_UNIFORMS);i++){
    const name=gl.getActiveUniform(program,i).name;u[name]=gl.getUniformLocation(program,name);
  }
  const ext=gl.getExtension('EXT_texture_filter_anisotropic');
  const textures=model.images.map(img=>{
    const tex=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,tex);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL,gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,img);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    if(ext)gl.texParameterf(gl.TEXTURE_2D,ext.TEXTURE_MAX_ANISOTROPY_EXT,Math.min(8,gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    return tex;
  });
  Moka.noiseVolume(gl,u.eddies);
  const scene=[];
  function add(data,mode){
    const vao=gl.createVertexArray();gl.bindVertexArray(vao);
    [data.position,data.normal,data.uv].forEach((a,i)=>{
      if(!a)return;
      gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,a,gl.STATIC_DRAW);
      gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,i===2?2:3,gl.FLOAT,false,0,0);
    });
    if(data.indices){
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,data.indices,gl.STATIC_DRAW);
    }
    scene.push({vao,mode,data});
  }
  for(const item of model.items)add(item,0);
  Moka.objects(add);
  add({position:new Float32Array([-1.9,-.046,-1.9,1.9,-.046,-1.9,-1.9,-.046,1.9,1.9,-.046,1.9]),indices:new Uint16Array([0,1,2,2,1,3])},1);
  function strip(mode,rows,cols,sample){
    const vertices=[],indices=[];
    for(let j=0;j<=rows;j++)for(let i=0;i<=cols;i++){
      vertices.push(...sample(i/cols*2*Math.PI,j/rows));
      const b=j*(cols+1)+i;
      if(j<rows&&i<cols)indices.push(b,b+1,b+cols+1,b+1,b+cols+2,b+cols+1);
    }
    add({position:new Float32Array(vertices),indices:new Uint16Array(indices)},mode);
  }
  strip(2,120,18,(a,t)=>[a,t,0]);
  for(let k=0;k<3;k++)strip(4,1,48,(a,s)=>[a,s*2-1,k/3]);
  const particles=[];
  for(let i=0;i<36;i++)particles.push(i*.367%1,i*2.399,i*.611%1);
  add({position:new Float32Array(particles)},3);
  Moka.steam(add);
  gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.clearColor(0,0,0,0);
  gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
  gl.uniform3fv(u.source,model.source);gl.uniform3fv(u.target,model.target);
  const zero=[0,0,0];
  return function render(t){
    const {right,up,z}=basis(pose);
    const focus=pose.slice(3), px=pose[2]*scale;
    const head=clamp((t-flowStarted)/.26,0,1),tail=clamp((t-flowStopped)/.26,0,1);
    gl.viewport(0,0,canvas.width,canvas.height);gl.depthMask(true);gl.disable(gl.BLEND);
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    gl.uniform3fv(u.axisRight,right);gl.uniform3fv(u.axisUp,up);gl.uniform3fv(u.axisZ,z);
    gl.uniform3fv(u.focus,focus);gl.uniform3fv(u.eye,focus.map((v,i)=>v+8*z[i]));
    gl.uniform2f(u.projection,2*px/width,2*px/height);gl.uniform2f(u.shift,2*cx/width-1,1-2*cy/height);
    gl.uniform1f(u.px,px*dpr);gl.uniform1f(u.pixelRatio,dpr);
    gl.uniform1f(u.clock,reduce.matches?0:t%2048);gl.uniform1f(u.head,head);gl.uniform1f(u.tail,tail);
    const b=Moka.state;
    gl.uniform1i(u.finish,finish);gl.uniform1i(u.setting,setting);
    gl.uniform4f(u.brew,b.temperature,b.volume,b.boil,lidTime/model.duration);
    gl.uniform2f(u.vapor,b.steam,b.vent);
    for(const {vao,mode,data} of scene){
      if(mode>=2&&mode<=4&&tail>=1)continue;
      if(mode===6&&(b.volume<=0||lidTime===0))continue;
      if(mode>=7&&mode<=9&&(b.boil<.04||lidTime===0))continue;
      if(mode===10&&b.steam<.002)continue;
      if(mode===1){gl.enable(gl.BLEND);gl.depthMask(false)}
      gl.uniform1i(u.mode,mode);gl.bindVertexArray(vao);
      if(mode===0){
        gl.uniform3fv(u.pivot,data.moving?model.pivot:zero);
        gl.uniform1f(u.angle,data.moving?model.angle(lidTime):0);
        gl.uniform3fv(u.base,data.base);gl.uniform1f(u.metal,data.metal);gl.uniform1f(u.rough,data.rough);
        gl.uniform1i(u.paint,data.texture>=0?1:data.finial?2:0);
        if(data.texture>=0)gl.bindTexture(gl.TEXTURE_2D,textures[data.texture]);
      }
      if(mode===3)gl.drawArrays(gl.POINTS,0,data.position.length/3);
      else gl.drawElements(gl.TRIANGLES,data.indices.length,data.indices instanceof Uint32Array?gl.UNSIGNED_INT:gl.UNSIGNED_SHORT,0);
    }
  };
}
function basis([a,e]){
  const sa=Math.sin(a),ca=Math.cos(a),se=Math.sin(e),ce=Math.cos(e);
  return {right:[ca,0,-sa],up:[-sa*se,ce,-ca*se],z:[sa*ce,se,ca*ce]};
}
function reveal(){
  const brewing=Moka.state.on||Moka.state.temperature>.5;
  const factor=clamp((width-62)/(1.37*scale),.94,brewing?2.20:1.8);
  return [69*rad,(brewing?34:22)*rad,factor,0,brewing?2.12:2.06,-.295];
}
function layout(){
  width=canvas.clientWidth;height=canvas.clientHeight;
  if(!height||!width)return;
  dpr=Math.min(devicePixelRatio||1,2.5,Math.sqrt(6400000/(width*height)));
  const w=Math.round(width*dpr),h=Math.round(height*dpr);
  if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
  const title=document.querySelector('header').getBoundingClientRect();
  const signature=document.querySelector('.signature').getBoundingClientRect();
  stage.style.setProperty('--panel-top',Math.round(title.bottom+12)+'px');
  stage.style.setProperty('--appearance-top',Math.round(signature.bottom+10)+'px');
  stage.style.setProperty('--night-inset',clamp(title.bottom+18-height*.086,0,height*.24)+'px');
  const top=Math.max(14,.052*height,title.left-20<width*.5?title.bottom+14:0,
                     signature.right+12>width*.5?signature.bottom+12:0);
  const bottom=document.querySelector('footer').getBoundingClientRect().top-clamp(height*.036,13,44);
  cx=width/2;cy=(top+bottom)/2;
  scale=Math.max(15,Math.min((bottom-top)/3.17,(width-28)/1.97));
  if(open&&previous){
    if(transition)transition.to[2]=reveal()[2];
    else pose[2]=reveal()[2];
  }
  byId('poster').style.cssText='height:'+(3.10446*scale)+'px;top:'+cy+'px';
  request();
}
function request(){
  if(!queued&&ready&&!document.hidden){queued=true;requestAnimationFrame(frame)}
}
function frame(ms){
  queued=false;
  if(!ready||document.hidden)return;
  const t=ms*.001,dt=clamp(t-previousTime,0,.065);previousTime=t;
  if(transition){
    const {from,to,start,duration}=transition;
    const p=clamp((ms-start)/duration,0,1);
    pose=from.map((v,i)=>mix(v,to[i],p*p*(3-2*p)));
    if(p===1)transition=null;
  }
  const end=open?codec.duration:0;
  lidTime=reduce.matches?end:clamp(lidTime+(open?dt:-dt),0,codec.duration);
  const heating=Moka.advance(dt,lidTime/codec.duration,reduce.matches);
  const hot=Moka.state.boil>.34;
  if(hot!==stage.classList.contains('brewing')){
    stage.classList.toggle('brewing',hot);
    updateBrewHint();
  }
  renderer(t);
  const frac=Math.log(pose[2]/minZoom)/Math.log(maxZoom/minZoom);
  stage.classList.toggle('inspect',open||pose[2]>1.105||Math.abs(pose[4]-origin[4])>.16);
  stage.classList.toggle('close-up',pose[2]>2.5||Math.abs(pose[3])+Math.abs(pose[5])>.46);
  if(lastZoom!==Math.round(frac*1000)){
    lastZoom=Math.round(frac*1000);
    zoom.value=lastZoom;zoom.style.setProperty('--level',frac*100+'%');
    zoom.setAttribute('aria-valuetext',Math.round(pose[2]*100)+' percent');
  }
  if(heating||transition||lidTime!==end||(!reduce.matches&&water)||
     (Number.isFinite(flowStopped)&&t<flowStopped+.28)||t<flowStarted+.28)request();
}
function fly(to,duration){
  const delta=to[0]-pose[0];
  to[0]=pose[0]+Math.atan2(Math.sin(delta),Math.cos(delta));
  if(reduce.matches){transition=null;pose=to}
  else transition={from:pose.slice(),to,start:performance.now(),duration};
  request();
}
function reset(){previous=null;fly(origin.slice(),560)}
function manual(){transition=null;previous=null}
byId('reset').onclick=reset;
function updateBrewHint(){
  const b=Moka.state;
  const text=!b.on?'':b.boil>.34?(open?'Coffee is brewing':'Coffee is brewing. Open the lid.'):'Heating up…';
  byId('brewHint').textContent=text;
}
byId('heat').onclick=()=>{
  const b=Moka.state;
  b.on=!b.on;
  byId('heat').setAttribute('aria-pressed',String(b.on));
  byId('heat').title=b.on?'Turn off heat':'Heat the base';
  stage.classList.toggle('heating',b.on);
  updateBrewHint();
  if(open&&previous&&b.on)fly(reveal(),800);
  request();
};
byId('lid').onclick=()=>{
  open=!open;
  stage.classList.toggle('lifted',open);updateBrewHint();
  const label=open?'Close lid':'Open lid';
  const btn=byId('lid');btn.classList.toggle('open',open);btn.setAttribute('aria-label',label);
  btn.querySelector('span').textContent=label;
  if(open){
    previous=pose.slice();
    fly(reveal(),1400);
  }else if(previous){fly(previous,1310);previous=null}
  request();
};
byId('water').onclick=()=>{
  water=!water;byId('water').setAttribute('aria-checked',String(water));
  const now=performance.now()/1000;
  if(water){flowStarted=reduce.matches?-1:now;flowStopped=Infinity}
  else flowStopped=reduce.matches?now-1:now;
  request();
};

function pan(p,dx,dy){
  const {right,up}=basis(p);
  for(let i=0;i<3;i++)p[3+i]+=(right[i]*dx-up[i]*dy);
  p[3]=clamp(p[3],-1,1);p[4]=clamp(p[4],0,2.88);p[5]=clamp(p[5],-1.1,1);
}
function magnify(p,value,x=cx,y=cy){
  const z=clamp(value,minZoom,maxZoom);
  const move=(1/p[2]-1/z)/scale;
  pan(p,(x-cx)*move,(y-cy)*move);
  if(z<p[2]&&z<1.18){
    const keep=clamp((z-minZoom)/(Math.min(p[2],1.18)-minZoom),0,1);
    for(let i=3;i<6;i++)p[i]=mix(origin[i],p[i],keep);
  }
  p[2]=z;
}
function stepZoom(factor){
  const p=transition?.duration===220?transition.to.slice():pose.slice();
  manual();magnify(p,p[2]*factor);fly(p,220);
}
byId('plus').onclick=()=>stepZoom(1.33);
byId('minus').onclick=()=>stepZoom(1/1.33);
zoom.oninput=()=>{manual();magnify(pose,minZoom*Math.pow(maxZoom/minZoom,+zoom.value/1000));request()};
canvas.onwheel=e=>{
  e.preventDefault();manual();
  const amount=clamp(e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?height:1),-160,160);
  magnify(pose,pose[2]*Math.exp(-amount*(e.ctrlKey ? .009 : .0024)),e.clientX,e.clientY);
  request();
};
const fingers=new Map();
let dragging=false,moved=false,down,modePan;
const pair=()=>{
  const [a,b]=Array.from(fingers.values());
  return [(a.x+b.x)/2,(a.y+b.y)/2,Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))];
};
function rotate(dx,dy){
  pose[0]-=dx;pose[1]=clamp(pose[1]+dy,-1.34,1.48);
}
canvas.oncontextmenu=e=>e.preventDefault();
canvas.onpointerdown=e=>{
  if(!ready)return;
  canvas.setPointerCapture(e.pointerId);
  fingers.set(e.pointerId,{x:e.clientX,y:e.clientY});
  if(fingers.size===1){
    dragging=true;moved=false;down={x:e.clientX,y:e.clientY};modePan=e.shiftKey||e.button!==0;
  }
  canvas.classList.add(modePan||fingers.size>1?'pan':'drag');
};
canvas.onpointermove=e=>{
  const last=fingers.get(e.pointerId);
  if(!last||!dragging)return;
  if(!moved&&fingers.size===1&&Math.hypot(e.clientX-down.x,e.clientY-down.y)<2)return;
  manual();moved=true;
  const before=fingers.size===2?pair():null;
  const dx=e.clientX-last.x,dy=e.clientY-last.y;last.x=e.clientX;last.y=e.clientY;
  if(before){
    const after=pair();
    magnify(pose,pose[2]*after[2]/before[2],before[0],before[1]);
    pan(pose,(before[0]-after[0])/(scale*pose[2]),(before[1]-after[1])/(scale*pose[2]));
  }else if(fingers.size===1){
    if(modePan||e.shiftKey)pan(pose,-dx/(scale*pose[2]),-dy/(scale*pose[2]));
    else rotate(dx*4.85/Math.min(width,height),dy*3.35/Math.min(width,height));
  }
  request();
};
function release(e){
  if(e.type==='pointerup'&&fingers.size===1&&!moved&&current?.panel.classList.contains('chooser'))selectPanel(null);
  fingers.delete(e.pointerId);
  if(!fingers.size){dragging=false;canvas.classList.remove('drag','pan')}
}
canvas.onlostpointercapture=canvas.onpointerup=canvas.onpointercancel=release;
canvas.ondblclick=reset;
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&current){selectPanel(null,true);return}
  if(!ready||e.metaKey||e.ctrlKey||e.altKey||e.target===zoom&&e.key.startsWith('Arrow'))return;
  if(e.key==='+'||e.key==='=')stepZoom(1.33);
  else if(e.key==='-')stepZoom(1/1.33);
  else if(e.key.toLowerCase()==='r')reset();
  else if(e.key.startsWith('Arrow')){
    manual();
    const x=Number(e.key==='ArrowRight')-Number(e.key==='ArrowLeft');
    const y=Number(e.key==='ArrowUp')-Number(e.key==='ArrowDown');
    if(e.shiftKey)pan(pose,x*.14/pose[2],-y*.14/pose[2]);
    else rotate(-x*15*rad,y*8*rad);
    request();
  }else return;
  e.preventDefault();
});
new ResizeObserver(layout).observe(stage);
document.addEventListener('visibilitychange',request);
reduce.addEventListener('change',request);
function fallback(message){
  ready=false;stage.classList.remove('ready');byId('poster').hidden=false;
  status.hidden=false;status.textContent=message;
}
function start(gl){
  renderer=makeRenderer(gl,codec);layout();ready=true;
  renderer(performance.now()/1000);
  stage.classList.add('ready');status.hidden=true;byId('poster').hidden=true;request();
}
async function init(){
  layout();
  const gl=canvas.getContext('webgl2',{alpha:true,antialias:true,premultipliedAlpha:true,powerPreference:'low-power'});
  if(!gl){fallback('This preview needs WebGL 2 for interactive controls.');return}
  canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();fallback('Restoring the 3D view…')});
  canvas.addEventListener('webglcontextrestored',()=>{if(codec)start(gl)});
  codec=await readModel();start(gl);
}
init().catch(error=>{console.error(error);fallback('The 3D model couldn’t load. Reload the page to try again.')});
})();
