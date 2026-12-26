#define BOUND 2.6
#define STEP .75
#define CAM vec3(0.,1.5,9.)
#define LOOK vec3(.08,-.02,0.)
#define ZOOM .20
// A flanged bolt standing on its head's side: along y, head up.
vec2 bolt(vec3 p, float len, float m){
  float r=length(p.xz),a=atan(p.z,p.x);
  float head=max(length(p-vec3(0,-.32,0))-.72,-(p.y-.02)); head=smax(head,r-.50,.05);
  float fl=cyl(p-vec3(0,.0,0),.66-.10*clamp(p.y*8.,0.,1.),.055,.03); head=smin(head,fl,.10);
  head=smax(head,-ext(hex(p.xz,.21),p.y-.36,.26,.012),.02);
  float y=p.y+.05; float w=abs(fract(y*7.5-a/(2.*PI))-.5)*2.; float taper=smoothstep(-len,-len+.16,y);
  float th=smoothstep(-.42,-.55,y);
  float rad=.262-mix(.0,.055*w,th)-(1.-taper)*.05;
  float sh=max(r-rad,max(y,-y-len))*.8; sh=max(sh,-(y+len+.0)-.0);
  vec2 d=vec2(head,m); return sh<d.x?vec2(sh,m):d;
}
vec3 put(vec3 p, vec3 at, float tilt, float turn, float yaw){ p-=at; p.xz=rot(yaw)*p.xz; p.xy=rot(tilt)*p.xy; p.yz=rot(turn)*p.yz; return p; }
vec2 map(vec3 p){
  vec2 d=vec2(1e9,0);
  vec2 b=bolt(put(p,vec3(-.95,.72,.0),.42,.55,.0),1.75,1.); if(b.x<d.x)d=b;
  b=bolt(put(p,vec3(.12,1.02,.25),-.06,.50,.0),2.15,2.); if(b.x<d.x)d=b;
  b=bolt(put(p,vec3(1.18,.62,-.1),-.50,.55,.0),1.65,3.); if(b.x<d.x)d=b;
  return d;
}
Mat mat_(int i, vec3 p, vec3 n){ vec3 c=i==1?vec3(.02,.13,.75):i==2?vec3(.98,.60,.12):vec3(.02,.42,.13); return Mat(c,1.,.24,0.,vec3(0)); }
