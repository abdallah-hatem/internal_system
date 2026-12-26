#define BOUND 2.6
#define STEP .85
#define CAM vec3(-3.4,2.1,8.2)
#define LOOK vec3(0.02,-.02,.1)
#define ZOOM .225
// A round charger with a voltmeter, clamped on a handlebar.
vec3 G(vec3 p){ p-=vec3(0,.34,.55); p.yz=rot(.18)*p.yz; return p; }
float seg(vec2 p, vec2 a, vec2 b){ vec2 pa=p-a,ba=b-a; return length(pa-ba*clamp(dot(pa,ba)/dot(ba,ba),0.,1.))-.038; }
float digit(vec2 p, int n){ p.x-=p.y*.12; const float w=.135,h=.21; int m=n==1?6:n==2?91:n==4?102:n==6?125:63; float d=1e9;
  if((m&1)!=0) d=min(d,seg(p,vec2(-w+.05,2.*h),vec2(w-.05,2.*h))); if((m&2)!=0) d=min(d,seg(p,vec2(w,2.*h-.05),vec2(w,.05))); if((m&4)!=0) d=min(d,seg(p,vec2(w,-.05),vec2(w,-2.*h+.05)));
  if((m&8)!=0) d=min(d,seg(p,vec2(-w+.05,-2.*h),vec2(w-.05,-2.*h))); if((m&16)!=0) d=min(d,seg(p,vec2(-w,-.05),vec2(-w,-2.*h+.05))); if((m&32)!=0) d=min(d,seg(p,vec2(-w,2.*h-.05),vec2(-w,.05))); if((m&64)!=0) d=min(d,seg(p,vec2(-w+.05,0),vec2(w-.05,0))); return d; }
float txt(vec2 q){ float d=digit(q-vec2(-.47,0),1); d=min(d,digit(q-vec2(-.05,0),2)); d=min(d,length(q-vec2(.20,-.42))-.05); return min(d,digit(q-vec2(.45,0),6)); }
vec2 map(vec3 w){ vec3 p=G(w); float r=length(p.xy),a=atan(p.y,p.x);
  float kn=.012*cos(a*60.)*smoothstep(.05,.0,abs(p.z+.18)-.20); float body=cyl(p.xzy-vec3(0,-.06,0),1.08+kn,.48,.06); body=max(body,-cyl(p.xzy-vec3(0,.42,0),.97,.06,.01));
  vec2 q=vec2(body,1.);
  float bez=max(abs(r-1.045)-.065,abs(p.z-.43)-.07)-.012; q=U(q,bez,2.);
  float face=cyl(p.xzy-vec3(0,.34,0),.98,.04,.01);
  for(int k=0;k<2;k++){ vec2 u=p.xy-vec2(float(k)*.78-.39,-.42); face=max(face,-max(box2(u,vec2(.25,.115),.03),-(p.z-.10))); float tg=max(box2(u-vec2(0,.035),vec2(.20,.035),.01),abs(p.z-.22)-.12); q=U(q,tg,5.); float fr=max(abs(box2(u,vec2(.27,.135),.04))-.018,abs(p.z-.385)-.02); q=U(q,fr,2.); }
  q=U(q,face,3.); q=U(q,max(r-.96,abs(p.z-.12)-.02),6.);
  // the bar, and the clamp round it
  vec3 b=w-vec3(0,-.62,-.72); float bar=max(length(b.yz)-.30,abs(b.x)-2.25); bar=smax(bar,-(length(b.yz)-.22),.01); q=U(q,bar,4.);
  float cl=max(length(b.yz)-.47,abs(b.x)-.36); cl=smax(cl,-(length(b.yz)-.305),.02); float ear=box(b-vec3(0,-.02,-.55),vec3(.30,.15,.22),.05); cl=smin(cl,ear,.06); cl=max(cl,-max(abs(b.y+.02)-.03,b.z+.28));
  float arm=box(b-vec3(0,.46,.46),vec3(.26,.40,.26),.08); cl=smin(cl,max(arm,-(length(b.yz)-.305)),.14); q=U(q,cl,1.);
  return q; }
Mat mat_(int i, vec3 w, vec3 n){ vec3 p=G(w);
  if(i==3){ float d=txt((p.xy-vec2(.0,.28))/.92); vec3 g=vec3(0); if(p.z>.36&&abs(p.x)<.9){ g=vec3(1.,.035,.03)*(3.2*smoothstep(.012,-.012,d)+.10*exp(-max(d,0.)*9.)); }
    return Mat(vec3(.008,.009,.012),0.,.10,1.2,g); }
  if(i==2) return Mat(vec3(.80,.81,.84),1.,.14,0.,vec3(0)); if(i==4) return Mat(vec3(.76,.77,.79),1.,.17,0.,vec3(0)); if(i==5) return Mat(vec3(.92,.92,.92),0.,.35,0.,vec3(0)); if(i==6) return Mat(vec3(.004),0.,.9,0.,vec3(0));
  return Mat(vec3(.020,.021,.025),0.,.34,.5,vec3(0)); }
