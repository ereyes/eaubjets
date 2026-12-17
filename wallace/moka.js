'use strict';
// Extra geometry is generated locally. All measurements use the Y-up metres of the GLB.
const Moka=(()=>{
const PI=Math.PI, turn=PI*2, sin=Math.sin, cos=Math.cos;
const unit=v=>Math.max(0,Math.min(v,1));
const ease=v=>{v=unit(v);return v*v*(3-2*v)};
const state={on:false,temperature:0,volume:0,boil:0,steam:0,vent:0};
function advance(dt,lid,reduced){
  const b=state;
  b.temperature=unit(b.temperature+(b.on?dt/2.65:-dt/3.35));
  b.boil=ease((b.temperature-.66)/.34);
  b.volume=unit(b.volume+dt*(b.boil*.27-(b.on?0:.235*(1-b.boil))));
  const venting=lid>.1&&b.temperature>.67;
  b.vent=unit(b.vent+(venting?dt*.82:-dt*2.7));
  b.steam=ease((lid-.08)/.37)*ease((b.temperature-.59)/.34)*b.vent;
  const changing=b.on?b.temperature<1||b.volume<1||venting&&b.vent<1:b.temperature>0||b.volume>0;
  return changing||(!reduced&&b.on&&lid>.01);
}
function geo(){
  const p=[],n=[],tex=[],idx=[];
  return {
    point(x,y,z,nx=0,ny=1,nz=0,a=0,b=0){
      p.push(x,y,z);n.push(nx,ny,nz);tex.push(a,b);return p.length/3-1;
    },
    quad(a,b,c,d){idx.push(a,b,c,a,c,d)},
    join(a,b,loop=true){
      for(let j=0;j<a.length-(loop?0:1);j++){
        const k=(j+1)%a.length;this.quad(a[j],a[k],b[k],b[j]);
      }
    },
    finish(){return {position:new Float32Array(p),normal:new Float32Array(n),uv:new Float32Array(tex),
        indices:p.length>196605?new Uint32Array(idx):new Uint16Array(idx)}}
  };
}
// Reconstruct the four radial grate panels visible in the original capture.
// Each slot has a rounded cutout, a two-millimetre bevel and inner walls.
function ironwork(){
  const g=geo(),arm=.164;
  const polar=(r,a,h,metal,up=1,side=0)=>g.point(r*cos(a),h,r*sin(a),side*cos(a),up,side*sin(a),metal);
  function lathe(profile){
    let prev=null;
    for(const [r,h,metal,up=1,side=0] of profile){
      const row=Array.from({length:192},(_,i)=>polar(r,turn*i/192,h,metal,up,side));
      if(prev)g.join(prev,row);prev=row;
    }
  }
  lathe([[0,-.045,4,-1],[.937,-.045,4,-1],[.952,-.040,4,-.45,.9],[.955,-.032,4,0,1],
         [.955,-.024,5,0,1],[.955,-.016,5,0,1],[.955,-.007,4,0,1],
         [.952,-.001,1,.65,.76],[.946,.003,1],[.938,.003,0],[.934,.0001,0],[.929,-.001,0],
         [.925,-.018,2,0,-1],[.92,-.021,3],[0,-.021,3]]);
  lathe([[0,-.0006,0],[.417,-.0006,0],[.424,.001,1],[.429,.001,0],[.434,0,0],[.434,-.020,2,0,1]]);
  const bands=[
    // inner and outer radius, slots per quarter, cutout width and length
    [.431,.481,16,.014,.028],[.481,.536,14,.025,.026],
    [.536,.688,23,.0165,.119],[.688,.792,17,.035,.071],[.792,.934,18,.041,.117]
  ];
  for(let q=0;q<4;q++){
    const angle=q*PI/2;
    // Unperforated bearing strips under the four feet of the pedestal.
    let prev=null;
    for(let i=0;i<=26;i++){
      const r=.430+.506*i/26, a=Math.asin((arm+.0005)/r);
      const row=Array.from({length:13},(_,j)=>polar(r,angle+(j/6-1)*a,-.0005,6));
      if(prev)g.join(prev,row,false);prev=row;
    }
    for(const [lo,hi,num,width,length] of bands){
      const center=(hi+lo)/2;
      for(let j=0;j<num;j++){
        const ring=[[],[],[],[]];
        for(let end of [1,-1])for(let s=0;s<=8;s++){
          const a=(end>0?0:PI)+s*PI/8;
          const norm=Math.max(Math.abs(sin(a)),Math.abs(cos(a)));
          for(let k=0;k<4;k++){
            const rr=width*.5+(k===1?.0019:0);
            let r=k===0?center+((hi-lo)/2+.00044)*sin(a)/norm:
                     center+end*(length-width)*.5+rr*sin(a);
            const margin=Math.asin(arm/r), span=(PI*.5-2*margin)/num;
            const theta=angle+margin+span*(j+.5)+(k===0?.5*span*cos(a)/norm:rr*cos(a)/r);
            const h=[0,0,-.0021,-.022][k];
            const ny=[1,1,.32,0][k],w=Math.sqrt(1-ny*ny);
            ring[k].push(g.point(r*cos(theta),h,r*sin(theta),w*sin(theta-a),ny,-w*cos(theta-a),[0,1,2,2][k]));
          }
        }
        for(let k=0;k<3;k++)g.join(ring[k],ring[k+1]);
      }
    }
  }
  return g.finish();
}
function objects(add){
  add(ironwork(),5);
  function grid(mode,rows,cols,count,point){
    const g=geo();
    for(let k=0;k<count;k++){
      let prev=null;
      for(let j=0;j<=rows;j++){
        const row=[];
        for(let i=0;i<=cols;i++)row.push(g.point(...point(turn*i/cols,j/rows,k)));
        if(prev)g.join(prev,row,false);prev=row;
      }
    }
    add(g.finish(),mode);
  }
  grid(6,29,100,1,(a,v)=>[cos(a),v,sin(a)]);
  grid(7,22,28,1,(a,t)=>[cos(a),t,sin(a)]);
  grid(8,32,12,2,(a,t,k)=>[cos(a),t,sin(a),0,1,0,k,0]);
  grid(9,7,10,82,(a,t,k)=>{
    const y=2*t-1,r=Math.sqrt(1-y*y);
    return [r*cos(a),y,r*sin(a),0,1,0,k,(k*.61803399+.173)%1];
  });
}
function steam(add){
  // Back-to-front slices through a three-dimensional field of advected vapour.
  const g=geo(),layers=22;
  for(let l=0;l<layers;l++){
    const depth=(l+.5)/layers-.5, p=(x,y)=>g.point(x,y,depth);
    g.quad(p(-1,-1),p(1,-1),p(1,1),p(-1,1));
  }
  add(g.finish(),10);
}
function noiseVolume(gl,uniform){
  let seed=36513;
  const s=48,texels=new Uint8Array(s*s*s*4);
  for(let i=0;i<texels.length;i++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    texels[i]=seed>>>24;
  }
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_3D,gl.createTexture());
  gl.texImage3D(gl.TEXTURE_3D,0,gl.RGBA8,s,s,s,0,gl.RGBA,gl.UNSIGNED_BYTE,texels);
  gl.texParameteri(gl.TEXTURE_3D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_3D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
  gl.generateMipmap(gl.TEXTURE_3D);
  gl.uniform1i(uniform,1);gl.activeTexture(gl.TEXTURE0);
}

const vertex=`
uniform vec4 brew; // temperature, fill level, boil, lid opening
const float pi=3.14159265;
float pressure(float t){
  return .54+.26*sin(t*9.2)+.13*sin(t*17.27+.6)+.07*sin(t*26.8);
}
float surface(float r,float a){
  float t=clock;
  float waves=.00165*sin(104.*r-10.*t+1.15*sin(3.*a+2.*t))
       +.001*cos(146.*r-7.5*t+2.*cos(4.*a-3.*t))+.00075*sin(a*7.+t*4.);
  float meniscus=.0027*smoothstep(.198,.218,r);
  return 1.951+brew.y*.063+meniscus+waves*brew.z;
}
vec3 coffeeArc(float t,float id){
  float phase=clock-.291*t+id*1.63;
  float a=.86+pi*id+.47*sin(phase*1.95)+.19*cos(phase*4.83);
  float surge=pressure(phase);
  float apex=(.016+.044*surge+.044*brew.w*surge)*brew.z;
  float r=(.004+t*(.061+.041*surge)*(.55+.45*brew.z));
  float top=2.045+.006*brew.z;
  float bottom=surface(r,a)-.006;
  float y=mix(top,bottom,t*t)+4.*t*(1.-t)*apex;
  return vec3(r*cos(a),y,r*sin(a));
}
void placeMoka(){
  float t=position.y;
  vec2 dir=position.xz;
  float p=pressure(clock);
  if(mode==6){
    float r=mix(.025,.219,t);
    float a=atan(dir.y,dir.x);
    P=vec3(dir.x*r,surface(r,a),dir.y*r);
    st=dir*r;
    N=vec3(0.,1.,0.);
  }else if(mode==7){
    // Expanding coffee at the bore, its broad lobes breaking over the lip.
    float a=atan(dir.y,dir.x);
    float headRoom=mix(.042,.083,brew.w);
    float h=.014+headRoom*(.25+.75*p)*brew.z;
    float r=(.0147+.012*sin(pi*t)*brew.z)*sqrt(1.-pow(t,5.));
    r*=1.+.12*sin(3.*a+clock*7.+t*8.)+.06*sin(5.*a-clock*9.);
    vec2 wobble=t*t*vec2(sin(clock*7.3),cos(clock*9.2))*.012*brew.z;
    vec2 q=dir*r+wobble;
    P=vec3(q.x,2.032+t*h,q.y);
    N=normalize(vec3(dir.x,.5*t+smoothstep(.85,1.,t),dir.y));
    st=vec2(t,a);
  }else if(mode==8){
    float id=uv.x;
    vec3 loc=coffeeArc(t,id);
    vec3 tangent=normalize(coffeeArc(t+.004,id)-coffeeArc(t-.004,id));
    vec3 crosswise=normalize(cross(tangent,vec3(.001,1.,0.)));
    N=crosswise*dir.x+cross(crosswise,tangent)*dir.y;
    float r=mix(.012,.005,t)*(.88+.21*sin(21.*t-13.*clock+id)+.11*sin(t*45.-clock*25.));
    r*=1.+.21*sin(8.*clock+id*3.1+t*13.);
    P=loc+r*N*brew.z;
    st=vec2(t,atan(dir.y,dir.x));
  }else if(mode==9){
    // Tiny foam domes on the pool, and separate droplets in ballistic flight.
    float k=uv.x,seed=uv.y;
    float life=clock*(.45+.82*fract(k*.424))+seed;
    float u=fract(life);
    float a=k*2.39996+floor(life)*1.13;
    float r=.046+fract(k*.6139)*.157;
    float radius=.002+.007*fract(k*.7549);
    float y;
    if(k<56.){
      a+=.36*u;
      r+=.009*u;
      y=surface(r,a)-radius*.27;
      radius*=smoothstep(0.,.2,u)*(1.-smoothstep(.84,1.,u));
    }else{
      life=clock*(2.5+seed)+k*.714;
      u=fract(life);
      a=k*2.39996+floor(life)*1.65;
      float burst=pressure(clock-u*.31+seed);
      float height=(.017+.058*burst+.049*brew.w*seed)*brew.z;
      r=.008+(.034+.101*seed)*u;
      y=mix(2.049,surface(r,a),u*u)+4.*height*u*(1.-u);
      radius=(.0023+.0051*fract(k*.379))*sin(pi*u);
    }
    N=position;
    P=vec3(r*cos(a),y,r*sin(a))+radius*position*brew.z;
    st=vec2(k,seed);
  }else if(mode==10){
    float depth=.51+.33*abs(axisZ.y);
    P=vec3(0.,2.34,0.)+position.x*.345*axisRight+position.y*.437*axisUp+position.z*depth*axisZ;
    age=depth/22.;
  }
}`;
const fragment=`
uniform highp sampler3D eddies;
uniform vec4 brew;
uniform vec2 vapor;
float bell(float x){return exp(-x*x);}
vec4 grate(){
  float r=length(P.xz);
  vec3 n=normalize(N),V=normalize(eye-P);
  float mat=st.x;
  vec3 fleck=texture(eddies,P*vec3(3.1,1.8,3.1)).rgb-.5;
  float grain=dot(fleck,vec3(.18,.085,.025));
  float streak=texture(eddies,P*.66).g-.5;
  vec3 iron=vec3(.204,.238,.243)+grain+streak*vec3(.084,.13,.115);
  float lit=.67+.26*dot(normalize(vec3(-.6,.8,.42)),n)+.18*n.y;
  float shine=pow(max(0.,dot(reflect(-V,n),normalize(vec3(-.5,.7,.53)))),18.);
  iron*=lit;
  iron+=.16*shine;
  iron*=.66+.34*smoothstep(.42,.63,r);
  // Narrow seams between the four grates and the solid lands under the feet.
  if(mat>5.5){
    float seam=abs(min(abs(P.x),abs(P.z))-.16);
    iron*=.65+.19*smoothstep(0.,.005,seam);
  }else if(mat>3.5){
    iron*=.72;
  }else if(mat>2.5){
    iron=vec3(.027,.039,.043)+grain*.23;
  }else {
    float edge=max(0.,1.-abs(mat-1.));
    iron=iron*(1.-.72*smoothstep(1.,2.,mat))+edge*.123;
  }
  float temperature=brew.x;
  float live=temperature*(.98+.02*sin(clock*3.1+r*11.));
  float glow=smoothstep(.02,.92,live);
  float zone=.22+.78*smoothstep(.34,.59,r);
  float inset=min(abs(P.x),abs(P.z));
  float foot=max(max(abs(P.x),abs(P.z))-.586,inset-.154);
  iron*=.48+.52*smoothstep(-.018,.046,min(foot,r-.422));
  float core=(mat>2.5&&mat<3.5||mat>4.5&&mat<5.5)?1.:0.;
  float red=glow*zone;
  float incandescent=core+.42*bell((mat-1.)*2.1)+.37*bell((r-.932)*50.);
  if(mat>5.5)red*=.67;
  vec3 hot=vec3(.77,.045,.009)*(.85+grain*1.2+.22*n.y)+iron*.48;
  hot+=vec3(.48,.27,.045)*incandescent*pow(temperature,2.);
  hot+=core*vec3(.11,.18,.025)*(.74+.26*sin(r*117.+clock*2.));
  return vec4(mix(iron,hot,red),1.);
}
vec4 espresso(){
  vec3 v=normalize(eye-P);
  vec3 norm=normalize(cross(dFdx(P),dFdy(P)));
  if(dot(norm,v)<0.)norm=-norm;
  float t=clock;
  vec3 bean=vec3(.164,.044,.014),brown=vec3(.485,.181,.045),honey=vec3(.90,.563,.248);
  vec3 color;
  if(mode==6){
    float r=length(st),a=atan(st.y,st.x);
    // Turbulent crema collects at the edge and catches light on travelling ripples.
    vec3 warp=texture(eddies,vec3(st*.29,.064*t)).rgb-.5;
    float pattern=texture(eddies,vec3(st*.88+warp.xy*.057,.074*t)).r;
    float fine=texture(eddies,vec3(st*4.1,.053*t)).b;
    float foam=smoothstep(.49,.84,pattern*.69+.18*fine+.40*smoothstep(.17,.214,r)+.24*bell((r-.075)*24.));
    color=mix(mix(bean,brown,.28+.44*warp.z+.14*sin(r*89.-t*6.+a*2.)),honey*.94,foam);
    color*=.78+.22*smoothstep(.031,.055,r);
    vec2 l=st-vec2(.058,.034),k=st+vec2(.055,.042);
    float crowns=bell((fract(length(l)*30.-t*1.59)-.5)*13.)*bell(length(l)*16.)
                +bell((fract(length(k)*32.-t*1.68)-.5)*13.)*bell(length(k)*17.);
    color+=vec3(.22,.14,.08)*crowns*brew.z;
    norm=normalize(mix(norm,vec3(0,1,0),.44)+vec3(warp.x,0.,warp.y)*.15);
  }else{
    norm=normalize(mix(normalize(N)*sign(dot(N,v)),norm,.39));
    float stripe=.5+.5*sin(st.x*14.+st.y*2.-t*12.);
    color=mix(bean,brown,.43+.45*stripe);
    if(mode==9&&st.x<56.)color=mix(brown,honey,.46+.38*st.y);
    if(mode==7)color=mix(color,honey,.39*smoothstep(.55,1.,st.x));
  }
  vec3 R=reflect(-v,norm);
  float strip=pow(max(0.,dot(R,normalize(vec3(-.33,.81,.41)))),23.);
  float rim=pow(1.-clamp(dot(norm,v),0.,1.),3.);
  float back=pow(max(0.,dot(R,normalize(vec3(.8,.42,-.33)))),14.);
  color*=.84+.19*max(0.,norm.y);
  color+=vec3(1.,.945,.84)*(.45*strip+.34*back+.19*rim);
  return vec4(color,1.);
}
vec4 mist(){
  float h=(P.y-2.045)/.605;
  if(h<0.||h>1.||dot(P.xz,P.xz)>.114)discard;
  float time=clock;
  vec3 q=P-vec3(0.,2.045,0.);
  vec3 curr=vec3(q.x,q.y-time*.255,q.z);
  vec3 wobble=texture(eddies,curr*vec3(.127,.105,.127)+vec3(.018*time,0.,0.)).rgb-.5;
  vec3 detail=texture(eddies,curr*vec3(.37,.23,.37)+.06*wobble).rgb-.5;
  float wave=11.2*h-time*2.94;
  vec2 mid=vec2(.048*sin(wave)+.08*h,.057*cos(wave*1.14))*h;
  vec2 drift=(wobble.xz*.163+detail.xy*.037)*(.3+h);
  vec2 pos=q.xz-mid+drift;
  float breadth=.029+.045*h;
  float strand=bell(length(pos)/breadth);
  vec2 left=vec2(.077-.038*h,-.053+.035*sin(wave+.7));
  vec2 right=vec2(-.087+.044*h,.024+.044*sin(wave*1.28+3.1));
  float side=bell(length(pos-left+detail.yz*.018)/(.021+.038*h));
  float curl=bell(length(pos-right+detail.xz*.015)/(.022+.034*h));
  float eddy=.87+.20*cos(wave*1.9)+wobble.y*.53+detail.z*.59;
  float density=(strand+.77*side+.74*curl)*max(.12,eddy);
  density*=smoothstep(.0,.115,h)*(1.-smoothstep(.47,1.,h))*(1.-smoothstep(.90*vapor.y,1.08*vapor.y+.01,h));
  float opacity=1.-exp(-density*age*10.4*vapor.x);
  // Light through a curl gives each translucent wisp a pale core and a cool edge.
  vec3 mistColor=mix(vec3(.48,.54,.595),vec3(1.,.992,.979),smoothstep(.08,.84,density));
  return vec4(mistColor,opacity);
}`;
return {objects,steam,noiseVolume,advance,state,vertex,fragment};
})();
