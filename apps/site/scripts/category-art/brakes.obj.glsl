#define BOUND 2.4
#define STEP .8
#define CAM vec3(-3.6,1.6,8.2)
#define LOOK vec3(0.12,0.,0.)
#define ZOOM .258
// A petal disc facing z, its carrier in black, and a gold caliper over its upper right.
vec2 map(vec3 p){
  vec2 q=p.xy; float r=length(q),a=atan(q.y,q.x);
  float edge=1.90+.085*cos(a*10.); float ring=max(r-edge,1.22+.03*cos(a*10.+PI)-r);
  for(int k=0;k<3;k++){ float fk=float(k); vec2 h=rot(fk*.21)*q; h=rep(h,10.); ring=max(ring,.062-length(h-vec2(1.40+fk*.175,0.))); }
  { vec2 h=rep(rot(PI/10.+.02)*q,10.); ring=smax(ring,-box2(rot(.5)*(h-vec2(1.93,0)),vec2(.16,.035),.03),.02); }
  float disc=ext(ring,p.z,.055,.016);
  // carrier: ten arms to the ring, a hub with five holes
  float hub=max(r-.74,.42-r); vec2 h5=rep(q,5.); hub=max(hub,.075-length(h5-vec2(.58,0)));
  vec2 sp=rep(rot(PI/10.)*q,10.); float arm=box2(sp-vec2(.98,0.),vec2(.30,.075-.025*(sp.x-.7)),.03); hub=smin(hub,arm,.10);
  float car=ext(hub,p.z,.075,.022);
  vec2 bt=rep(rot(PI/10.)*q,10.); vec3 bp=vec3(bt.x-1.25,p.z,bt.y); float but=cyl(bp,.095,.095,.02); but=max(but,-(length(bp.xz)-.045));
  vec2 d=vec2(disc,1.); d=U(d,car,2.); d=U(d,but,3.);
  // caliper
  vec3 c=p; c.xy=rot(-.62)*c.xy; c-=vec3(0,1.72,.0); float rr=length(vec2(c.x,c.y+1.72));
  float body=box(c-vec3(0,.02,.0),vec3(.80,.40,.46),.16); body=smax(body,1.30-rr,.06); body=smax(body,rr-2.24,.10);
  body=max(body,-box(c-vec3(0,-.25,0),vec3(1.2,.48,.10),.01));
  float win=box2(vec2(c.x,c.y-.12)-vec2(0.),vec2(.30,.16),.06); body=smax(body,-max(win,-c.z+.0-.2),.03);
  float pist=1e9; for(int k=0;k<2;k++){ float s=float(k)*2.-1.; vec3 w=c-vec3(s*.40,-.06,.44); pist=min(pist,cyl(w.xzy,.23,.055,.03)); body=smax(body,-(cyl(w.xzy-vec3(0,.02,0),.255,.05,.01)),.015); }
  d=U(d,body,4.); d=U(d,pist,5.);
  for(int k=0;k<2;k++){ float s=float(k)*2.-1.; vec3 w=c-vec3(s*.70,.20,.40); float bo=cyl(w.xzy,.085,.10,.015); bo=max(bo,-ext(hex(w.xy,.045),w.z-.1,.06,.005)); d=U(d,bo,3.); }
  return d;
}
Mat mat_(int i, vec3 p, vec3 n){
  if(i==1){ float r=length(p.xy); float br=.5+.5*sin(r*420.); return Mat(vec3(.72,.73,.75)*(.9+.1*br),1.,.27,0.,vec3(0)); }
  if(i==2) return Mat(vec3(.018,.019,.022),0.,.32,1.,vec3(0));
  if(i==4) return Mat(vec3(.95,.55,.10),1.,.30,0.,vec3(0));
  if(i==5) return Mat(vec3(.83,.84,.86),1.,.18,0.,vec3(0));
  return Mat(vec3(.80,.81,.84),1.,.2,0.,vec3(0)); }
