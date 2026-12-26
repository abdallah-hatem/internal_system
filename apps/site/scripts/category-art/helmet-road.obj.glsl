#define BOUND 2.3
#define STEP .7
#define CAM vec3(-7.2,1.7,6.2)
#define LOOK vec3(0.,-.02,.08)
#define ZOOM .185
float port(vec3 p){ float ph=atan(p.x,p.z); float s=smoothstep(.55,1.5,abs(ph)); return box2(vec2(ph*1.05,p.y-.20+.03*s),vec2(1.42,.40-.13*s),.20); }
float shell(vec3 p){ vec3 q=p; q.x=abs(q.x);
  float d=ell(p-vec3(0,.20,-.10),vec3(1.02,1.06,1.26));
  float ch=ell(p-vec3(0,-.56,.50),vec3(.78,.50,.93)); d=smin(d,ch,.38);
  float ck=ell(p-vec3(0,-.45,-.15),vec3(.93,.62,1.02)); d=smin(d,ck,.30);
  float sp=box(p-vec3(0,.62,-1.12),vec3(.46,.05,.22),.05); d=smin(d,sp,.22);
  d=smax(d,-(p.y+.92+.10*p.z),.10);
  d=smax(d,-ell(p-vec3(0,-1.25,-.08),vec3(.72,.62,.92)),.06);
  // two slots in the brow
  vec3 v=q-vec3(.27,.93,.72); v.xz=rot(.25)*v.xz; v.yz=rot(-.75)*v.yz; d=smax(d,-box(v,vec3(.12,.10,.032),.025),.03);
  // chin scoops, and the slot in the middle
  vec3 c=q-vec3(.40,-.52,1.30); c.xz=rot(.42)*c.xz; c.xy=rot(.30)*c.xy; d=smax(d,-box(c,vec3(.17,.045,.14),.03),.03);
  d=smax(d,-box(p-vec3(0,-.47,1.44),vec3(.17,.055,.12),.03),.03);
  return d; }
vec2 map(vec3 p){
  float d=shell(p),m=port(p); if(p.z<-.35) m=1.;
  float sh=smax(d,-max(abs(m)-.012,-(d+.045)),.01); sh=max(sh,-max(m+.0,-(d+.02)));
  float vis=max(abs(d-.004)-.016,m+.012);
  vec2 r=vec2(sh,1.); r=U(r,vis,2.);
  vec3 q=p; q.x=abs(q.x); vec3 pv=q-vec3(1.035,.165,.02); pv.xz=rot(-.05)*pv.xz; float hub=cyl(pv.yxz,.155,.035,.02); hub=max(hub,-(abs(length(pv.yz)-.10)-.012+max(0.,.0)-(pv.x>.02?0.:1.))); r=U(r,hub,3.);
  float rim=max(abs(p.y+.90+.10*p.z)-.035,abs(d+.01)-.03); r=U(r,rim,3.);
  return r; }
Mat mat_(int i, vec3 p, vec3 n){
  if(i==2) return Mat(vec3(.006,.007,.010),0.,.05,1.6,vec3(0));
  if(i==3) return Mat(vec3(.02,.02,.022),0.,.45,0.,vec3(0));
  vec3 c=vec3(.88,.885,.90); float u=p.z*.95+p.y*.55; float side=smoothstep(.30,.34,abs(p.x)); 
  if(abs(p.x)>.40&&p.y>-.60){ float k=-(p.z-.42*p.y)-.28; if(k>.0&&k<.20) c=vec3(.80,.012,.02); if(k>.30&&k<.50) c=vec3(.80,.012,.02); if(k>.60&&k<.80) c=vec3(.80,.012,.02); }
  if(p.y<-.60+.16*p.z*.6) c=vec3(.016,.017,.02);
  if(abs(p.x)<.10&&p.y>.5) c=vec3(.016,.017,.02);
  if(n.y<-.75) c=vec3(.012);
  return Mat(c,0.,.12,1.2,vec3(0)); }
