#define BOUND 2.7
#define STEP .7
#define CAM vec3(-5.6,1.3,7.6)
#define LOOK vec3(0.,.12,.32)
#define ZOOM .215
float outer(vec3 p){ vec3 q=p; q.x=abs(q.x);
  float d=ell(p-vec3(0,.22,-.18),vec3(1.0,1.04,1.18));
  float ck=ell(p-vec3(0,-.42,-.12),vec3(.92,.62,.98)); d=smin(d,ck,.30);
  // the chin reaches far forward
  float bar=cap(q,vec3(.70,-.42,.35),vec3(.20,-.62,1.42),.27); d=smin(d,bar,.30);
  float nose=box(p-vec3(0,-.60,1.46),vec3(.24,.21,.16),.12); d=smin(d,nose,.20);
  d=smax(d,-(p.y+.92+.02*p.z),.08); return d; }
vec2 map(vec3 p){ vec3 q=p; q.x=abs(q.x);
  float d=outer(p);
  float in_=ell(p-vec3(0,.12,-.10),vec3(.84,.88,1.02)); in_=min(in_,ell(p-vec3(0,-1.1,-.1),vec3(.70,.75,.85)));
  float ey=box(p-vec3(0,.14,1.05),vec3(.80-.0,.40,.95),.24); ey=max(ey,-(p.z-.02));
  float sh=smax(d,-min(ey,in_),.045);
  // vents
  vec3 v=p-vec3(0,-.58,1.62); sh=smax(sh,-box(v,vec3(.15,.045,.12),.02),.02); sh=smax(sh,-box(v-vec3(0,.11,0),vec3(.12,.028,.12),.02),.02); sh=smax(sh,-box(v+vec3(0,.11,0),vec3(.12,.028,.12),.02),.02);
  vec3 c=q-vec3(.58,-.50,1.0); c.xz=rot(.36)*c.xz; sh=smax(sh,-box(c,vec3(.05,.075,.24),.03),.03);
  vec2 r=vec2(sh,1.);
  float lin=max(abs(in_)-.03,-(ey-.02)); lin=max(lin,d+.05); r=U(r,lin,3.);
  // eye port's rubber edge
  float ed=max(abs(d)-.035,abs(ey-.01)-.028); r=U(r,ed,3.);
  // the peak
  vec3 k=p-vec3(0,1.02,.62); k.yz=rot(.20)*k.yz; float w=.58-.10*smoothstep(-.4,1.2,k.z); float curve=k.y+.30*k.x*k.x+.05*k.z*k.z; float pk=max(box2(vec2(k.x,k.z-.30),vec2(w,.82),.16),abs(curve)-.028); 
  pk=max(pk,-(box2(vec2(abs(k.x)-.26,k.z-.42),vec2(.09,.30),.07))); r=U(r,pk*.8,2.);
  float rib=max(box2(vec2(abs(k.x)-.05,k.z-.30),vec2(.018,.80),.01),abs(curve-.03)-.03); r=U(r,rib*.8,2.);
  vec3 b=q-vec3(.86,.72,-.02); float bo=length(b)-.0; b.xy=rot(.62)*b.xy; float sw=cyl(b.yxz,.10,.05,.02); r=U(r,sw,4.);
  return r; }
Mat mat_(int i, vec3 p, vec3 n){
  vec3 K=vec3(.018,.019,.023),W=vec3(.86,.865,.88),D=vec3(.80,.012,.02);
  if(i==3) return Mat(vec3(.02),0.,.8,0.,vec3(0));
  if(i==4) return Mat(vec3(.8),1.,.25,0.,vec3(0));
  if(i==2){ float u=p.z-.9*abs(p.x); vec3 c=K; if(u>.45&&u<.66) c=D; if(u>.76&&u<.97) c=W; return Mat(c,0.,.16,1.,vec3(0)); }
  vec3 c=K; float u=p.z*.8-p.y*.75; if(abs(p.x)>.25){ if(u>-.62&&u<-.34) c=D; if(u>-.22&&u<.02) c=W; if(u>-1.02&&u<-.74) c=D; }
  if(p.z>1.05&&p.y<-.40&&abs(p.x)<.60) c=mix(c,D,step(1.12,p.z+.3*abs(p.x)));
  return Mat(c,0.,.14,1.1,vec3(0)); }
