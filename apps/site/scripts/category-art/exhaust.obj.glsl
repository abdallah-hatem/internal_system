#define BOUND 3.0
#define STEP .85
#define CAM vec3(-1.6,1.9,9.)
#define LOOK vec3(-.12,-.18,0.)
#define ZOOM .31
vec3 L(vec3 p){ p.xy=rot(.34)*p.xy; p.xz=rot(.62)*p.xz; return p; } // along x: the outlet at +x
vec2 map(vec3 w){ vec3 p=L(w); 
  vec2 c=p.yz; c.x*=.86; float hx=max(abs(c.y)*.866+abs(c.x)*.5,abs(c.x))-.60; float oct=mix(hx,length(c)-.66,.45);
  float x=p.x-.35; float body=ext(oct-.03*0.,x,1.32,.03);
  vec2 r=vec2(body,1.);
  // carbon end cap, cut at a slant
  float t=clamp((p.x-1.62)/.62,0.,1.); float capd=mix(hx,length(c)-.66,.45)+.17*t*t; float cp=max(capd-.022,max(1.60-p.x,p.x-2.18+.16*p.y)); cp=smax(cp,-(length(c+vec2(.0,0.))-.27),.03)*.9; r=U(r,cp,2.);
  float tip=max(abs(length(c)-.255)-.022,max(1.5-p.x,p.x-2.30+.10*p.y)); r=U(r,tip,3.); float plug=max(length(c)-.25,abs(p.x-1.75)-.02); r=U(r,plug,6.);
  for(int k=0;k<2;k++){ float bx=k==0?1.60:-.94; float bd=max(oct-.035,abs(p.x-bx)-.055); r=U(r,bd,k==0?3.:3.); }
  // strap
  float st=max(oct-.05,abs(p.x-.25)-.11); r=U(r,st,4.); vec3 lg=p-vec3(.25,.80,0.); float lug=box(lg,vec3(.11,.24,.10),.04); lug=max(lug,-(length(lg.xy-vec2(0,.12))-.05)); r=U(r,lug,4.);
  // inlet cone and the bent pipe
  float ta=clamp((p.x+1.75)/.80,0.,1.); float cone=max(length(p.yz)-mix(.255,.58,ta*ta*(3.-2.*ta)),abs(p.x+1.35)-.41)*.8; r=U(r,cone,5.);
  vec3 b=p-vec3(-1.76,-.95,0.); float bend=b.x<0.&&b.y>-.0?length(vec2(length(b.xy)-.95,b.z))-.235:1e9; float str=cap(p,vec3(-2.71,-.95,0),vec3(-2.71,-1.25,0),.235); r=U(r,min(bend,max(str,-(p.y+1.24))),5.);
  float col=max(length(p.yz)-.285,abs(p.x+1.76)-.05); r=U(r,col,3.);
  return r; }
Mat mat_(int i, vec3 w, vec3 n){ vec3 p=L(w);
  if(i==1){ vec3 ti=vec3(.62,.60,.58); return Mat(ti*(.94+.06*sin(p.x*260.)),1.,.26,0.,vec3(0)); }
  if(i==2){ float a=atan(p.z,p.y)*3.2; vec2 g=vec2(p.x*9.,a*2.); g=rot(.785)*g; float k=mod(floor(g.x)+floor(g.y),2.); return Mat(mix(vec3(.012),vec3(.055),k),0.,mix(.16,.28,k),1.4,vec3(0)); }
  if(i==4) return Mat(vec3(.02,.021,.025),0.,.2,1.2,vec3(0));
  if(i==5){ float h=clamp((p.x+2.9)/2.0,0.,1.); vec3 c=mix(vec3(.16,.20,.62),vec3(.48,.18,.52),smoothstep(.0,.35,h)); c=mix(c,vec3(.82,.52,.20),smoothstep(.3,.62,h)); c=mix(c,vec3(.66,.62,.58),smoothstep(.62,.95,h)); return Mat(c,1.,.17,0.,vec3(0)); }
  if(i==6) return Mat(vec3(.01),0.,.9,0.,vec3(0));
  return Mat(vec3(.78,.78,.80),1.,.16,0.,vec3(0)); }
