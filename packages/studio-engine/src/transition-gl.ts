
import type { CutTransitionEffect } from './composition-core';
import { GALLERY_GLSL } from './transition-gl-gallery';

const TUNED_GLSL = {
  fade: `vec4 transition(vec2 uv){ return mix(getFromColor(uv), getToColor(uv), progress); }`,
  fadeblack: `
const vec3 fcolor = vec3(0.0);
const float colorPhase = 0.4;
vec4 transition(vec2 uv){
  return mix(
    mix(vec4(fcolor,1.0), getFromColor(uv), smoothstep(1.0-colorPhase, 0.0, progress)),
    mix(vec4(fcolor,1.0), getToColor(uv), smoothstep(colorPhase, 1.0, progress)),
    progress);
}`,
  directional: `
vec4 transition(vec2 uv){
  vec2 p = uv + progress * sign(direction);
  vec2 f = fract(p);
  return mix(
    getToColor(f),
    getFromColor(f),
    step(0.0, p.y) * step(p.y, 1.0) * step(0.0, p.x) * step(p.x, 1.0));
}`,
  directionalwipe: `
const vec2 wcenter = vec2(0.5, 0.5);
const float wsmoothness = 0.1; // upstream default 0.5 = half-screen feather, reads as a dissolve on real footage — tighten it to feel like a wipe
vec4 transition(vec2 uv){
  vec2 v = normalize(-direction); // the mixer's direction points against the travel: the edge moves with the incoming shot
  v /= abs(v.x) + abs(v.y);
  float d = v.x * wcenter.x + v.y * wcenter.y;
  float m =
    (1.0 - step(progress, 0.0)) *
    (1.0 - smoothstep(-wsmoothness, 0.0, v.x * uv.x + v.y * uv.y - (d - 0.5 + progress * (1.0 + wsmoothness))));
  return mix(getFromColor(uv), getToColor(uv), m);
}`,
  circleopen: `
const float csmoothness = 0.08; // tighten the circle edge (upstream default 0.3 too soft)
const vec2 ccenter = vec2(0.5, 0.5);
const float SQRT_2 = 1.414213562373;
vec4 transition(vec2 uv){
  float x = progress;
  float m = smoothstep(-csmoothness, 0.0, SQRT_2 * distance(ccenter, uv) - x * (1.0 + csmoothness));
  return mix(getFromColor(uv), getToColor(uv), 1.0 - m);
}`,
  windowslice: `
const float wscount = 10.0;
const float wssmoothness = 0.5; // upstream default: a wide ramp is what makes multiple blinds open/close at once; tightening degrades it to a hard-edge wipe
vec4 transition(vec2 p){
  float pr = smoothstep(-wssmoothness, 0.0, p.x - progress * (1.0 + wssmoothness));
  float s = step(pr, fract(wscount * p.x));
  return mix(getFromColor(p), getToColor(p), s);
}`,
  crosszoom: `
const float czstrength = 0.4;
const float PI = 3.141592653589793;
float Linear_ease(in float begin, in float change, in float duration, in float time){ return change * time / duration + begin; }
float Exponential_easeInOut(in float begin, in float change, in float duration, in float time){
  if (time == 0.0) return begin;
  else if (time == duration) return begin + change;
  time = time / (duration / 2.0);
  if (time < 1.0) return change / 2.0 * pow(2.0, 10.0 * (time - 1.0)) + begin;
  return change / 2.0 * (-pow(2.0, -10.0 * (time - 1.0)) + 2.0) + begin;
}
float Sinusoidal_easeInOut(in float begin, in float change, in float duration, in float time){
  return -change / 2.0 * (cos(PI * time / duration) - 1.0) + begin;
}
float czrand(vec2 co){ return fract(sin(dot(co.xy, vec2(12.9898, 78.233))) * 43758.5453); }
vec3 crossFade(in vec2 uv, in float dissolve){ return mix(getFromColor(uv).rgb, getToColor(uv).rgb, dissolve); }
vec4 transition(vec2 uv){
  vec2 texCoord = uv.xy / vec2(1.0).xy;
  float t = Linear_ease(0.0, 1.0, 1.0, progress);
  float dissolve = Exponential_easeInOut(0.0, 1.0, 1.0, progress);
  float strength = Sinusoidal_easeInOut(0.0, czstrength, 0.5, t);
  vec3 color = vec3(0.0);
  float total = 0.0;
  vec2 toCenter = vec2(0.5) - texCoord;
  float offset = czrand(uv);
  for (float ti = 0.0; ti <= 40.0; ti++) {
    float percent = (ti + offset) / 40.0;
    float weight = 4.0 * (percent - percent * percent);
    color += crossFade(texCoord + toCenter * percent * strength, dissolve) * weight;
    total += weight;
  }
  return vec4(color / total, 1.0);
}`,
  rotatescale: `
const vec2 rcenter = vec2(0.5, 0.5);
const float rotations = 1.0;
const float rscale = 8.0;
const vec4 backColor = vec4(0.15, 0.15, 0.15, 1.0);
const float RPI = 3.14159265359;
vec4 transition(vec2 uv){
  vec2 difference = uv - rcenter;
  vec2 dir = normalize(difference);
  float dist = length(difference);
  float angle = 2.0 * RPI * rotations * progress;
  float c = cos(angle);
  float s = sin(angle);
  float currentScale = mix(rscale, 1.0, 2.0 * abs(progress - 0.5));
  vec2 rotatedDir = vec2(dir.x * c - dir.y * s, dir.x * s + dir.y * c);
  vec2 rotatedUv = rcenter + rotatedDir * dist / currentScale;
  if (rotatedUv.x < 0.0 || rotatedUv.x > 1.0 || rotatedUv.y < 0.0 || rotatedUv.y > 1.0) return backColor;
  return mix(getFromColor(rotatedUv), getToColor(rotatedUv), progress);
}`,
  glitch: `
vec4 transition(vec2 p){
  vec2 block = floor(p.xy / vec2(16));
  vec2 uv_noise = block / vec2(64);
  uv_noise += floor(vec2(progress) * vec2(1200.0, 3500.0)) / vec2(64);
  vec2 dist = progress > 0.0 ? (fract(uv_noise) - 0.5) * 0.3 * (1.0 - progress) : vec2(0.0);
  vec2 red = p + dist * 0.2;
  vec2 green = p + dist * 0.3;
  vec2 blue = p + dist * 0.5;
  return vec4(
    mix(getFromColor(red), getToColor(red), progress).r,
    mix(getFromColor(green), getToColor(green), progress).g,
    mix(getFromColor(blue), getToColor(blue), progress).b,
    1.0);
}`,
  dreamy: `
vec2 doffset(float progress, float x, float theta){
  float phase = progress * progress + progress + theta;
  float shifty = 0.03 * progress * cos(10.0 * (progress + x));
  return vec2(0, shifty);
}
vec4 transition(vec2 p){
  return mix(getFromColor(p + doffset(progress, p.x, 0.0)), getToColor(p + doffset(1.0 - progress, p.x, 3.14)), progress);
}`,
};

export const TRANSITION_GLSL: Record<CutTransitionEffect, string> = { ...TUNED_GLSL, ...GALLERY_GLSL };

export const GL_MIXER_SRC = `function (W, H, defs) {
  var cv = typeof OffscreenCanvas !== 'undefined' && typeof document === 'undefined' ? new OffscreenCanvas(W, H) : (function(){ var c = document.createElement('canvas'); c.width = W; c.height = H; return c; })();
  var gl = cv.getContext('webgl', { premultipliedAlpha: false, preserveDrawingBuffer: true, antialias: false });
  if (!gl) return null;
  var VS = 'attribute vec2 a;varying vec2 _uv;void main(){_uv=(a+1.0)/2.0;gl_Position=vec4(a,0.0,1.0);}';
  var HEAD = 'precision highp float;varying vec2 _uv;uniform sampler2D from,to;uniform float progress,ratio;uniform vec2 direction;' +
    'vec4 getFromColor(vec2 uv){return texture2D(from,uv);}vec4 getToColor(vec2 uv){return texture2D(to,uv);}';
  var TAIL = 'void main(){gl_FragColor=transition(_uv);}';
  var buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  var texA = gl.createTexture(), texB = gl.createTexture();
  var setup = function (tex) {
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  };
  setup(texA); setup(texB);
  var progs = {};
  var compile = function (id) {
    if (id in progs) return progs[id];
    var src = defs[id];
    if (!src) { progs[id] = null; return null; }
    var mk = function (type, code) {
      var sh = gl.createShader(type);
      gl.shaderSource(sh, code);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) { try { console.warn('[hf] transition shader', id, gl.getShaderInfoLog(sh)); } catch (e) {} gl.deleteShader(sh); return null; }
      return sh;
    };
    var vsh = mk(gl.VERTEX_SHADER, VS);
    var fsh = mk(gl.FRAGMENT_SHADER, HEAD + src + TAIL);
    if (!vsh || !fsh) {
      if (vsh) gl.deleteShader(vsh);
      if (fsh) gl.deleteShader(fsh);
      progs[id] = null;
      return null;
    }
    var pr = gl.createProgram();
    gl.attachShader(pr, vsh); gl.attachShader(pr, fsh); gl.linkProgram(pr);
    gl.deleteShader(vsh); gl.deleteShader(fsh);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) { gl.deleteProgram(pr); progs[id] = null; return null; }
    progs[id] = {
      p: pr,
      a: gl.getAttribLocation(pr, 'a'),
      progress: gl.getUniformLocation(pr, 'progress'),
      ratio: gl.getUniformLocation(pr, 'ratio'),
      direction: gl.getUniformLocation(pr, 'direction'),
      from: gl.getUniformLocation(pr, 'from'),
      to: gl.getUniformLocation(pr, 'to'),
    };
    return progs[id];
  };
  var stateA = { key: null, w: 0, h: 0 }, stateB = { key: null, w: 0, h: 0 };
  var dimOf = function (srcImg) {
    var sw = srcImg.videoWidth || srcImg.naturalWidth || srcImg.displayWidth || srcImg.width || 0;
    var sh = srcImg.videoHeight || srcImg.naturalHeight || srcImg.displayHeight || srcImg.height || 0;
    return typeof sw === 'number' && typeof sh === 'number' && sw > 0 && sh > 0 ? [sw, sh] : [0, 0];
  };
  var upload = function (unit, tex, srcImg, key, state) {
    if (key != null && key === state.key) return;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    var dims = dimOf(srcImg);
    try {
      if (dims[0] > 0 && dims[0] === state.w && dims[1] === state.h) {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, srcImg);
      } else {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, srcImg);
        state.w = dims[0];
        state.h = dims[1];
      }
      state.key = key == null ? null : key;
    } catch (e) {
      state.key = null;
      state.w = 0;
      state.h = 0;
      throw e;
    }
  };
  var disposed = false;
  return {
    canvas: cv,
    render: function (fromSrc, toSrc, id, p, dx, dy, fromKey, toKey) {
      if (disposed || gl.isContextLost()) return false;
      var pr = compile(id);
      if (!pr) return false;
      try {
        gl.viewport(0, 0, W, H);
        gl.useProgram(pr.p);
        upload(0, texA, fromSrc, fromKey, stateA);
        upload(1, texB, toSrc, toKey, stateB);
        gl.uniform1i(pr.from, 0);
        gl.uniform1i(pr.to, 1);
        gl.uniform1f(pr.progress, p);
        if (pr.ratio) gl.uniform1f(pr.ratio, W / H);
        if (pr.direction) gl.uniform2f(pr.direction, dx || 0, dy || 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.enableVertexAttribArray(pr.a);
        gl.vertexAttribPointer(pr.a, 2, gl.FLOAT, false, 0, 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        return true;
      } catch (e) { return false; }
    },
    dispose: function () {
      if (disposed) return;
      disposed = true;
      try {
        if (!gl.isContextLost()) {
          if (texA) gl.deleteTexture(texA);
          if (texB) gl.deleteTexture(texB);
          if (buf) gl.deleteBuffer(buf);
          for (var k in progs) {
            if (Object.prototype.hasOwnProperty.call(progs, k) && progs[k]) gl.deleteProgram(progs[k].p);
          }
          var ext = gl.getExtension('WEBGL_lose_context');
          if (ext) ext.loseContext();
        }
      } catch (e) {}
      progs = {};
      stateA.key = null; stateA.w = 0; stateA.h = 0;
      stateB.key = null; stateB.w = 0; stateB.h = 0;
      cv.width = 0;
      cv.height = 0;
    },
  };
}`;

export interface GlMixer {
  canvas: HTMLCanvasElement | OffscreenCanvas;
  render: (fromSrc: TexImageSource, toSrc: TexImageSource, id: string, p: number, dx?: number, dy?: number, fromKey?: string, toKey?: string) => boolean;
  dispose: () => void;
}

export function createGlMixer(W: number, H: number): GlMixer | null {
  try {
    const factory = new Function(`return (${GL_MIXER_SRC})`)() as (w: number, h: number, defs: Record<string, string>) => GlMixer | null;
    return factory(W, H, TRANSITION_GLSL);
  } catch {
    return null;
  }
}

export function glDirection(dir: 'up' | 'down' | 'left' | 'right'): [number, number] {
  switch (dir) {
    case 'left':
      return [1, 0];
    case 'right':
      return [-1, 0];
    case 'up':
      return [0, -1];
    default:
      return [0, 1];
  }
}
