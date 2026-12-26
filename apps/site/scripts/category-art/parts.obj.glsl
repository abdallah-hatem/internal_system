#define BOUND 2.4
#define STEP .8
#define CAM vec3(-3.8,1.5,8.2)
#define LOOK vec3(0.,0.,0.)
#define ZOOM .25
vec2 map(vec3 p){ vec2 q=p.xy; float r=length(q);
  vec2 t=rep(q,40.); float d=r-2.02; d=smax(d,.088-length(t-vec2(1.93,0)),.02); d=smax(d,r-(2.04-.18*abs(t.y)/.16*.5),.02); d=max(d,.60-r);
  vec2 h=rep(q,6.); d=smax(d,-box2(rot(.62)*(h-vec2(1.30,.0)),vec2(.30,.20),.14),.03);
  vec2 g=rep(rot(PI/6.)*q,6.); d=max(d,.10-length(g-vec2(.83,0))); d=max(d,.17-length(g-vec2(1.56,0)));
  float s=ext(d,p.z,.10,.03); vec2 o=vec2(s,1.);
  vec3 b=vec3(g.x-.83,p.z,g.y); float nut=ext(hex(b.xz,.15),b.y-.13,.06,.02); o=U(o,nut,2.); float st=cyl(b-vec3(0,.2,0),.075,.10,.02); o=U(o,st,2.); return o; }
Mat mat_(int i, vec3 p, vec3 n){ if(i==1){ float r=length(p.xy); return Mat(vec3(.95,.55,.10)*(.92+.08*sin(r*300.)),1.,.25,0.,vec3(0)); } return Mat(vec3(.8,.8,.83),1.,.2,0.,vec3(0)); }
