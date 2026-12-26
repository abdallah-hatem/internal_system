// The home page's category pictures, drawn by us: each .obj.glsl is one object (its shape, its colours and the camera),
// common.glsl is the light, the materials and the shapes they share. Needs a graphics card; about a minute each.
//   cd apps/site && node scripts/category-art/render.mjs [name...]          the pictures as they are on the site
//   SIZE=440 SAMPLES=40 OUT=/tmp/try node scripts/category-art/render.mjs brakes      a quick, grainy try
// After a new or changed one, put its size in src/lib/category-art.ts (its test says if it is wrong).
import { chromium } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import sharp from 'sharp';
const here = new URL('.', import.meta.url).pathname;
const names = process.argv.slice(2);
const { SIZE: size = 960, SAMPLES: spp = 96, OUT: out = `${here}../../public/images/categories` } = process.env;
const common = readFileSync(here + 'common.glsl', 'utf8');
const all = names.length ? names : readdirSync(here).filter((f) => f.endsWith('.obj.glsl')).map((f) => f.replace('.obj.glsl', ''));
const b = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'], channel: 'chromium' });
for (const name of all) {
  const t0 = Date.now(); const p = await b.newPage(); p.on('console', (m) => console.log(m.text().slice(0, 1500)));
  const src = common.replace('//OBJECT', readFileSync(`${here}${name}.obj.glsl`, 'utf8'));
  const b64 = await p.evaluate(async ({ src, W, N }) => {
    const c = document.createElement('canvas'); c.width = c.height = W; const g = c.getContext('webgl2', { antialias: false }); g.getExtension('EXT_color_buffer_float');
    const V = '#version 300 es\nvoid main(){vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);gl_Position=vec4(p,0,1);}';
    const make = (fs) => { const pr = g.createProgram(); for (const [k, s] of [[g.VERTEX_SHADER, V], [g.FRAGMENT_SHADER, fs]]) { const sh = g.createShader(k); g.shaderSource(sh, s); g.compileShader(sh); if (!g.getShaderParameter(sh, g.COMPILE_STATUS)) { console.log('SHADER ' + g.getShaderInfoLog(sh)); return null; } g.attachShader(pr, sh); } g.linkProgram(pr); return pr; };
    const A = make(src); if (!A) return null;
    const Z = make(`#version 300 es
precision highp float;uniform sampler2D T;out vec4 o;
vec3 film(vec3 x){x*=1.0;return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);}
void main(){vec4 a=texelFetch(T,ivec2(gl_FragCoord.xy),0);a/=a.w>0.?1.:1.;float n=texelFetch(T,ivec2(0),0).w;vec3 c=a.rgb;float al=a.a;o=al<=0.?vec4(0):vec4(pow(film(c/al),vec3(1./2.2)),al);}`);
    const tex = () => { const t = g.createTexture(); g.bindTexture(g.TEXTURE_2D, t); g.texStorage2D(g.TEXTURE_2D, 1, g.RGBA32F, W, W); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.NEAREST); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.NEAREST); const f = g.createFramebuffer(); g.bindFramebuffer(g.FRAMEBUFFER, f); g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, t, 0); return [t, f]; };
    let [r, w] = [tex(), tex()]; g.viewport(0, 0, W, W); g.enable(g.SCISSOR_TEST); const px = new Float32Array(4);
    const T = Math.ceil(W / 128);
    for (let i = 0; i < N; i++) {
      const t = performance.now();
      g.useProgram(A); g.uniform1f(g.getUniformLocation(A, 'R'), W); g.uniform1i(g.getUniformLocation(A, 'F'), i); g.uniform1i(g.getUniformLocation(A, 'P'), 0); g.bindTexture(g.TEXTURE_2D, r[0]); g.bindFramebuffer(g.FRAMEBUFFER, w[1]);
      for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) { g.scissor(x * 128, y * 128, 128, 128); g.drawArrays(g.TRIANGLES, 0, 3); }
      g.readPixels(0, 0, 1, 1, g.RGBA, g.FLOAT, px);
      [r, w] = [w, r];
      // A rest after every pass, twice as long as the pass took: without it the whole computer stutters.
      await new Promise((s) => setTimeout(s, Math.min(1500, 2 * (performance.now() - t))));
    }
    g.disable(g.SCISSOR_TEST); g.useProgram(Z); g.bindTexture(g.TEXTURE_2D, r[0]); g.bindFramebuffer(g.FRAMEBUFFER, null); g.disable(g.BLEND); g.clearColor(0, 0, 0, 0);
    const t8 = g.createTexture(), f8 = g.createFramebuffer(); g.bindTexture(g.TEXTURE_2D, t8); g.texStorage2D(g.TEXTURE_2D, 1, g.RGBA8, W, W); g.bindFramebuffer(g.FRAMEBUFFER, f8); g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, t8, 0); g.bindTexture(g.TEXTURE_2D, r[0]); g.drawArrays(g.TRIANGLES, 0, 3);
    const out = new Uint8Array(W * W * 4); g.readPixels(0, 0, W, W, g.RGBA, g.UNSIGNED_BYTE, out); let s = ''; for (let i = 0; i < out.length; i += 32768) s += String.fromCharCode(...out.subarray(i, i + 32768)); return btoa(s);
  }, { src, W: Number(size), N: Number(spp) });
  await p.close(); if (!b64) { console.log(name, 'failed'); continue; }
  // The empty space goes, so every object is as big on its card as the others.
  const whole = await sharp(Buffer.from(b64, 'base64'), { raw: { width: +size, height: +size, channels: 4 } }).flip().png().toBuffer();
  const made = await sharp(await sharp(whole).trim({ threshold: 6 }).png().toBuffer()).resize(640, 640, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 80, alphaQuality: 90, effort: 6 }).toFile(`${out}/${name}.webp`);
  console.log(name, `${made.width} x ${made.height}`, `${Math.round(made.size / 1024)} KB`, ((Date.now() - t0) / 1000).toFixed(1) + 's');
}
await b.close();
