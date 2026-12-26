#define BOUND 2.5
#define STEP .75
#define CAM vec3(-1.2,3.4,8.4)
#define LOOK vec3(-.22,-.10,0.)
#define ZOOM .262
vec3 A(vec3 p){ p-=vec3(.52,.10,-.35); p.xy=rot(-.13)*p.xy; return p; }
vec3 B(vec3 p){ p-=vec3(-.98,-.72,.75); p.xy=rot(.10)*p.xy; return p; }
vec2 can(vec3 p){ float r=length(p.xz),a=atan(p.z,p.x);
  float up=smoothstep(.62,.78,p.y); float R0=.92+.022*cos(a*14.)*up-.05*smoothstep(.9,1.25,p.y);
  float d=smax(r-R0,abs(p.y)-1.22,.16)*.9; float dome=smax(d,length(p-vec3(0,-1.6,0))-2.98,.05);
  float hx=ext(hex(p.xz,.30),p.y-1.36,.14,.03); hx=min(hx,1e9);
  vec2 q=vec2(dome,1.); q=U(q,hx,2.);
  float lip=max(abs(r-.955)-.03,abs(p.y+1.10)-.09); q=U(q,lip-.012,3.); return q; }
vec2 paper(vec3 p){ float r=length(p.xz),a=atan(p.z,p.x); float n=34.; float tri=abs(fract(a*n/(2.*PI))-.5)*2.; float R1=.80-.15*tri;
  float pl=max(max(r-R1,.40-r),abs(p.y)-.62)*.42; vec2 q=vec2(pl,4.);
  float c1=max(max(r-.84,.40-r),abs(abs(p.y)-.66)-.05)-.012; q=U(q,c1,3.); float tube=max(abs(r-.40)-.02,abs(p.y)-.64); vec2 h=vec2(a*3.2,p.y*5.); h=fract(h)-.5; tube=max(tube,-(length(h)-.28)*.12); q=U(q,tube,3.);
  float ring=tor(p-vec3(0,.72,0),.52,.055); q=U(q,ring,5.); return q; }
vec2 map(vec3 p){ vec2 a=can(A(p)),b=paper(B(p)); return a.x<b.x?a:b; }
Mat mat_(int i, vec3 w, vec3 n){ if(i==1){ vec3 p=A(w); vec3 c=vec3(.012,.013,.016); if(p.y>-.62&&p.y<.36) c=vec3(.80,.012,.02); if((p.y>-.70&&p.y<-.65)||(p.y>.39&&p.y<.44)) c=vec3(.88);
      float a=atan(p.x,p.z)+.22; float u=a*.92; float s=u-(p.y+.13)*.32; if(abs(p.y+.13)<.27){ for(int k=0;k<3;k++){ float x=s+.36-float(k)*.30; if(x>0.&&x<.17) c=vec3(.90); } }
      return Mat(c,0.,.13,1.2,vec3(0)); }
  if(i==2) return Mat(vec3(.8,.8,.82),1.,.2,0.,vec3(0)); if(i==4) return Mat(vec3(.88,.55,.16),0.,.75,0.,vec3(0)); if(i==5) return Mat(vec3(.02),0.,.35,0.,vec3(0));
  return Mat(vec3(.74,.74,.76),1.,.24,0.,vec3(0)); }
