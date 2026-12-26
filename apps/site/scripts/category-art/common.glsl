#version 300 es
precision highp float; precision highp int;
uniform float R; uniform int F; uniform sampler2D P; out vec4 o;
#define PI 3.14159265
struct Mat { vec3 c; float metal; float rough; float coat; vec3 glow; };
uint S; float rnd(){ S=S*747796405u+2891336453u; uint w=((S>>((S>>28u)+4u))^S)*277803737u; w=(w>>22u)^w; return float(w)/4294967296.; }
mat2 rot(float a){ float c=cos(a),s=sin(a); return mat2(c,-s,s,c); }
float box(vec3 p, vec3 b, float r){ vec3 q=abs(p)-b+r; return length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.)-r; }
float box2(vec2 p, vec2 b, float r){ vec2 q=abs(p)-b+r; return length(max(q,0.))+min(max(q.x,q.y),0.)-r; }
float cyl(vec3 p, float r, float h, float e){ vec2 d=abs(vec2(length(p.xz),p.y))-vec2(r,h)+e; return min(max(d.x,d.y),0.)+length(max(d,0.))-e; } // along y
float ext(float d, float y, float h, float e){ vec2 w=vec2(d+e,abs(y)-h+e); return min(max(w.x,w.y),0.)+length(max(w,0.))-e; }
float cap(vec3 p, vec3 a, vec3 b, float r){ vec3 pa=p-a,ba=b-a; return length(pa-ba*clamp(dot(pa,ba)/dot(ba,ba),0.,1.))-r; }
float ell(vec3 p, vec3 r){ float k0=length(p/r),k1=length(p/(r*r)); return k0*(k0-1.)/k1; }
float hex(vec2 p, float r){ const vec3 k=vec3(-.866025404,.5,.577350269); p=abs(p); p-=2.*min(dot(k.xy,p),0.)*k.xy; p-=vec2(clamp(p.x,-k.z*r,k.z*r),r); return length(p)*sign(p.y); }
float tor(vec3 p, float a, float b){ return length(vec2(length(p.xz)-a,p.y))-b; }
float smin(float a,float b,float k){ float h=max(k-abs(a-b),0.)/k; return min(a,b)-h*h*k*.25; }
float smax(float a,float b,float k){ return -smin(-a,-b,k); }
vec2 rep(vec2 p, float n){ float a=atan(p.y,p.x),s=2.*PI/n; a=mod(a+.5*s,s)-.5*s; return length(p)*vec2(cos(a),sin(a)); }
vec2 U(vec2 a, float d, float m){ return d<a.x?vec2(d,m):a; }
//OBJECT
// A studio: a big soft light above and to the left, a tall one at each side, a low one in front.
float panel(vec3 d, vec3 at, vec2 half_, float soft){ vec3 f=normalize(at),r=normalize(cross(vec3(0,1,0),f)),u=cross(f,r); float z=dot(d,f); if(z<=.02) return 0.; vec2 q=abs(vec2(dot(d,r),dot(d,u))/z)-half_; return smoothstep(soft,-soft,max(q.x,q.y)); }
vec3 env(vec3 d){
  vec3 c=mix(vec3(.035,.037,.045),vec3(.30,.32,.36),smoothstep(-.7,.9,d.y));
  c+=vec3(1.,.985,.96)*7.5*panel(d,vec3(-.75,1.1,.85),vec2(.62,.42),.06);
  c+=vec3(.95,.98,1.)*8.*panel(d,vec3(1.5,.35,.25),vec2(.16,1.1),.04);
  c+=vec3(.95,.98,1.)*5.*panel(d,vec3(-1.5,.1,-.35),vec2(.14,1.1),.04);
  c+=vec3(1.)*1.3*panel(d,vec3(.35,.15,1.6),vec2(.5,.34),.2);
  c+=vec3(1.)*2.2*panel(d,vec3(.2,1.6,-.5),vec2(.7,.3),.1);
  return c;
}
vec3 nrm(vec3 p){ vec2 e=vec2(1,-1)*.0007; return normalize(e.xyy*map(p+e.xyy).x+e.yyx*map(p+e.yyx).x+e.yxy*map(p+e.yxy).x+e.xxx*map(p+e.xxx).x); }
float march(vec3 ro, vec3 rd, out float id){ // bounded by a sphere
  float b=dot(ro,rd),c=dot(ro,ro)-BOUND*BOUND,h=b*b-c; id=-1.; if(h<0.) return -1.; h=sqrt(h); float t=max(-b-h,0.),e=-b+h;
  for(int i=0;i<220&&t<e;i++){ vec2 m=map(ro+rd*t); if(m.x<.0004+.00015*t){ id=m.y; return t; } t+=m.x*STEP; } return -1.; }
vec3 ggx(vec3 n, vec3 v, float a){ vec3 t=normalize(abs(n.y)<.9?cross(n,vec3(0,1,0)):cross(n,vec3(1,0,0))),b=cross(n,t); vec3 V=normalize(vec3(a*dot(v,t),a*dot(v,b),dot(v,n)));
  vec3 T1=V.z<.9999?normalize(cross(vec3(0,0,1),V)):vec3(1,0,0),T2=cross(V,T1); float r=sqrt(rnd()),ph=2.*PI*rnd(),s=.5*(1.+V.z); float x=r*cos(ph),y=r*sin(ph); y=(1.-s)*sqrt(max(0.,1.-x*x))+s*y;
  vec3 N=x*T1+y*T2+sqrt(max(0.,1.-x*x-y*y))*V; vec3 H=normalize(vec3(a*N.xy,max(0.,N.z))); return normalize(H.x*t+H.y*b+H.z*n); }
vec3 cosd(vec3 n){ float z=2.*rnd()-1.,a=2.*PI*rnd(),r=sqrt(max(0.,1.-z*z)); return normalize(n+vec3(r*cos(a),r*sin(a),z)*.999); }
float g1(float c,float a){ float a2=a*a; return 2.*c/(c+sqrt(a2+(1.-a2)*c*c)); }
vec4 trace(vec3 ro, vec3 rd){
  vec3 L=vec3(0),T=vec3(1); float alpha=0.;
  for(int k=0;k<6;k++){ float id; float t=march(ro,rd,id);
    if(t<0.){ if(k>0) L+=T*min(env(rd),vec3(9.)); break; }
    alpha=1.; vec3 p=ro+rd*t,n=nrm(p),v=-rd; Mat m=mat_(int(id+.5),p,n); L+=T*m.glow; if(dot(n,v)<0.) n=normalize(n+v*(.02-dot(n,v)));
    float nv=max(dot(n,v),.001); vec3 f0=mix(vec3(.04+.03*m.coat),m.c,m.metal); vec3 fr=f0+(1.-f0)*pow(1.-nv,5.);
    float ps=m.metal>.5?1.:clamp(max(fr.x,max(fr.y,fr.z)),.12,.95); float a=max(m.rough*m.rough,.0012);
    if(rnd()<ps){ vec3 h=ggx(n,v,a); vec3 l=reflect(-v,h); float nl=dot(n,l); if(nl<=0.) break; vec3 f=f0+(1.-f0)*pow(1.-max(dot(v,h),0.),5.); T*=f*g1(nl,a)/ps; rd=l; }
    else { T*=m.c*(1.-fr)*(1.-m.metal)/(1.-ps); rd=cosd(n); }
    ro=p+n*.0025; if(k>2){ float q=max(T.x,max(T.y,T.z)); if(rnd()>q) break; T/=q; } }
  return vec4(min(L,vec3(12.)),alpha);
}
void main(){
  S=uint(gl_FragCoord.x)*1973u+uint(gl_FragCoord.y)*9277u+uint(F)*26699u+1u; rnd(); rnd();
  float ra=rnd(),rb=rnd(); vec2 j=vec2(ra<.5?sqrt(2.*ra)-1.:1.-sqrt(2.-2.*ra),rb<.5?sqrt(2.*rb)-1.:1.-sqrt(2.-2.*rb));
  vec2 uv=(2.*(gl_FragCoord.xy+j*.8)-R)/R;
  vec3 ro=CAM,f=normalize(LOOK-ro),r=normalize(cross(f,vec3(0,1,0))),u=cross(r,f); vec3 rd=normalize(f+(uv.x*r+uv.y*u)*ZOOM);
  vec4 c=trace(ro,rd); if(any(isnan(c))||any(isinf(c))) c=vec4(0);
  vec4 b=texelFetch(P,ivec2(gl_FragCoord.xy),0); o=F==0?c:mix(b,c,1./float(F+1));
}
