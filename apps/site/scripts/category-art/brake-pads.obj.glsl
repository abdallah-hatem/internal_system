#define BOUND 2.4
#define STEP .85
#define CAM vec3(-3.6,2.6,7.8)
#define LOOK vec3(.02,-.02,0.)
#define ZOOM .225
float shape(vec2 q){ // a pad's friction block: a slice of a ring
  vec2 c=q-vec2(0,-2.6); float r=length(c),a=atan(c.x,c.y); return max(max(abs(r-2.62)-.50,(abs(a)-.40)*r),-1e9); }
float plate(vec2 q){ float d=shape(q)-.085; float e=box2(q-vec2(0,.40),vec2(1.36,.17),.10); d=smin(d,e,.18); vec2 h=vec2(abs(q.x)-1.20,q.y-.40); d=max(d,.085-length(h)); 
  float t=box2(q-vec2(0,-.62),vec2(.30,.12),.05); return smin(d,t,.10); }
vec2 pad(vec3 p, float m){ vec2 q=p.xy; float pl=ext(plate(q),p.z,.07,.018);
  float b=shape(q)+.03; float cut=min(abs(q.x+.03*q.y)-.045,1e9); float fr=max(b,-cut);
  float y=p.z-.21; float f=ext(fr,y,.15,.05); 
  vec2 r=vec2(pl,m); return U(r,f,m+1.); }
vec3 A(vec3 p){ p-=vec3(-.34,-.44,.55); p.xy=rot(-.16)*p.xy; p.yz=rot(.06)*p.yz; return p; }
vec3 B(vec3 p){ p-=vec3(.38,.58,-.45); p.xy=rot(.24)*p.xy; p.xz=rot(-.18)*p.xz; return p; }
vec2 map(vec3 p){ vec2 a=pad(A(p),1.),b=pad(B(p),3.); return a.x<b.x?a:b; }
float hash(vec3 p){ p=fract(p*.3183099+.1); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
Mat mat_(int i, vec3 w, vec3 n){ if(i==1||i==3) return Mat(vec3(.022,.023,.028),0.,.20,1.2,vec3(0));
  vec3 p=(i==2?A(w):B(w)); float s=hash(floor(p*46.)),t=hash(floor(p*21.)+7.); vec3 c=mix(vec3(.55,.33,.17),vec3(.86,.60,.34),s*s); if(t>.93) c=vec3(.10); if(s>.965) c=vec3(.95,.85,.7);
  return Mat(c,1.,.42+.2*t,0.,vec3(0)); }
