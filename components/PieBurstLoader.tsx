// components/PieBurstLoader.tsx
'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useNetworkProfile } from '@/src/lib/network-monitor';

const TAU = Math.PI * 2;
const DPR_CAP = 1.5;
const FOV = (45 * Math.PI) / 180;
const NEAR = 0.1;
const FAR = 200;

const R_OUTER = 1;
const DEPTH = 0.3;
const SCALE = 1.6;
const BURST = 0.5;
const ARC_SEG = 32;
const T_OUT = 1.5;
const T_BACK = 1;
const T_SPIN = 2;
const CYCLE = 3;

type RGB = [number, number, number];

function parseColor(input: string | undefined, fb: RGB): RGB {
  if (!input) return fb;
  let s = String(input).trim();
  const v = /^var\(\s*--[^,]+,\s*(.+)\)\s*$/i.exec(s);
  if (v) s = v[1].trim();

  if (s.charAt(0) === '#') {
    let h = s.slice(1);
    if (h.length === 3 || h.length === 4) {
      h =
        h.charAt(0) +
        h.charAt(0) +
        h.charAt(1) +
        h.charAt(1) +
        h.charAt(2) +
        h.charAt(2);
    }
    if (h.length < 6) return fb;
    const n = parseInt(h.slice(0, 6), 16);
    if (!isFinite(n)) return fb;
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }

  const m = /^(rgba?|hsla?)\(([^)]+)\)\s*$/i.exec(s);
  if (!m) return fb;
  const parts = m[2].split(/[\s,/]+/).filter((x) => x.length > 0);
  if (parts.length < 3) return fb;

  if (m[1].charAt(0).toLowerCase() === 'r') {
    const ch = (t: string) =>
      t.indexOf('%') >= 0 ? (parseFloat(t) / 100) * 255 : parseFloat(t);
    const r = ch(parts[0]);
    const g = ch(parts[1]);
    const b = ch(parts[2]);
    if (!isFinite(r) || !isFinite(g) || !isFinite(b)) return fb;
    return [r / 255, g / 255, b / 255];
  }

  let hue = parseFloat(parts[0]);
  if (parts[0].indexOf('turn') >= 0) hue *= 360;
  else if (parts[0].indexOf('rad') >= 0) hue *= 180 / Math.PI;
  const sat = parseFloat(parts[1]) / 100;
  const lit = parseFloat(parts[2]) / 100;
  if (!isFinite(hue) || !isFinite(sat) || !isFinite(lit)) return fb;
  const c = (1 - Math.abs(2 * lit - 1)) * sat;
  const hp = (((hue % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  let r = 0;
  let g = 0;
  let b = 0;
  if (hp < 1) {
    r = c;
    g = x;
  } else if (hp < 2) {
    r = x;
    g = c;
  } else if (hp < 3) {
    g = c;
    b = x;
  } else if (hp < 4) {
    g = x;
    b = c;
  } else if (hp < 5) {
    r = x;
    b = c;
  } else {
    r = c;
    b = x;
  }
  const mm = lit - c / 2;
  return [r + mm, g + mm, b + mm];
}

type M4 = Float32Array;

function m4(): M4 {
  const o = new Float32Array(16);
  o[0] = o[5] = o[10] = o[15] = 1;
  return o;
}

function m4Ident(o: M4): M4 {
  o.fill(0);
  o[0] = o[5] = o[10] = o[15] = 1;
  return o;
}

function m4Mul(a: M4, b: M4, out: M4): M4 {
  for (let c = 0; c < 4; c++) {
    const b0 = b[c * 4];
    const b1 = b[c * 4 + 1];
    const b2 = b[c * 4 + 2];
    const b3 = b[c * 4 + 3];
    out[c * 4] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
    out[c * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
    out[c * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
    out[c * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
  }
  return out;
}

const SCR_A = m4();
const SCR_B = m4();

function rotX(m: M4, a: number) {
  if (a === 0) return;
  const c = Math.cos(a);
  const s = Math.sin(a);
  m4Ident(SCR_A);
  SCR_A[5] = c;
  SCR_A[6] = s;
  SCR_A[9] = -s;
  SCR_A[10] = c;
  m.set(m4Mul(m, SCR_A, SCR_B));
}

function rotY(m: M4, a: number) {
  if (a === 0) return;
  const c = Math.cos(a);
  const s = Math.sin(a);
  m4Ident(SCR_A);
  SCR_A[0] = c;
  SCR_A[2] = -s;
  SCR_A[8] = s;
  SCR_A[10] = c;
  m.set(m4Mul(m, SCR_A, SCR_B));
}

function rotZ(m: M4, a: number) {
  if (a === 0) return;
  const c = Math.cos(a);
  const s = Math.sin(a);
  m4Ident(SCR_A);
  SCR_A[0] = c;
  SCR_A[1] = s;
  SCR_A[4] = -s;
  SCR_A[5] = c;
  m.set(m4Mul(m, SCR_A, SCR_B));
}

function trans(m: M4, x: number, y: number, z: number) {
  m[12] = m[0] * x + m[4] * y + m[8] * z + m[12];
  m[13] = m[1] * x + m[5] * y + m[9] * z + m[13];
  m[14] = m[2] * x + m[6] * y + m[10] * z + m[14];
  m[15] = m[3] * x + m[7] * y + m[11] * z + m[15];
}

function scaleU(m: M4, s: number) {
  for (let i = 0; i < 12; i++) m[i] *= s;
}

function persp(out: M4, fovy: number, aspect: number, near: number, far: number): M4 {
  const f = 1 / Math.tan(fovy / 2);
  out.fill(0);
  out[0] = f / aspect;
  out[5] = f;
  out[10] = (far + near) / (near - far);
  out[11] = -1;
  out[14] = (2 * far * near) / (near - far);
  return out;
}

function nm3(m: M4, out: Float32Array) {
  const a = m[0];
  const b = m[1];
  const c = m[2];
  const d = m[4];
  const e = m[5];
  const f = m[6];
  const g = m[8];
  const h = m[9];
  const i = m[10];
  const C11 = e * i - h * f;
  const C12 = -(b * i - h * c);
  const C13 = b * f - e * c;
  const det = a * C11 + d * C12 + g * C13;
  if (!det) {
    out[0] = a;
    out[1] = b;
    out[2] = c;
    out[3] = d;
    out[4] = e;
    out[5] = f;
    out[6] = g;
    out[7] = h;
    out[8] = i;
    return;
  }
  const s = 1 / det;
  out[0] = C11 * s;
  out[1] = -(d * i - g * f) * s;
  out[2] = (d * h - g * e) * s;
  out[3] = C12 * s;
  out[4] = (a * i - g * c) * s;
  out[5] = -(a * h - g * b) * s;
  out[6] = C13 * s;
  out[7] = -(a * f - d * c) * s;
  out[8] = (a * e - d * b) * s;
}

interface Geo {
  pos: Float32Array;
  nrm: Float32Array;
  idx: Uint16Array;
}

function pack(pos: number[], nrm: number[], idx: number[]): Geo {
  return {
    pos: new Float32Array(pos),
    nrm: new Float32Array(nrm),
    idx: new Uint16Array(idx),
  };
}

function sectorGeo(rOuter: number, rInner: number, angle: number, depth: number, seg: number): Geo {
  const pos: number[] = [];
  const nrm: number[] = [];
  const idx: number[] = [];
  const push = (px: number, py: number, pz: number, nx: number, ny: number, nz: number) => {
    pos.push(px, py, pz);
    nrm.push(nx, ny, nz);
    return pos.length / 3 - 1;
  };
  const quad = (a: number, b: number, c: number, d: number) => {
    idx.push(a, b, c, a, c, d);
  };

  for (let k = 0; k < seg; k++) {
    const f0 = (k / seg) * angle;
    const f1 = ((k + 1) / seg) * angle;
    const c0 = Math.cos(f0);
    const s0 = Math.sin(f0);
    const c1 = Math.cos(f1);
    const s1 = Math.sin(f1);

    quad(
      push(rInner * c0, rInner * s0, depth, 0, 0, 1),
      push(rOuter * c0, rOuter * s0, depth, 0, 0, 1),
      push(rOuter * c1, rOuter * s1, depth, 0, 0, 1),
      push(rInner * c1, rInner * s1, depth, 0, 0, 1)
    );
    quad(
      push(rInner * c1, rInner * s1, 0, 0, 0, -1),
      push(rOuter * c1, rOuter * s1, 0, 0, 0, -1),
      push(rOuter * c0, rOuter * s0, 0, 0, 0, -1),
      push(rInner * c0, rInner * s0, 0, 0, 0, -1)
    );
    quad(
      push(rOuter * c0, rOuter * s0, 0, c0, s0, 0),
      push(rOuter * c1, rOuter * s1, 0, c1, s1, 0),
      push(rOuter * c1, rOuter * s1, depth, c1, s1, 0),
      push(rOuter * c0, rOuter * s0, depth, c0, s0, 0)
    );
    quad(
      push(rInner * c1, rInner * s1, 0, -c1, -s1, 0),
      push(rInner * c0, rInner * s0, 0, -c0, -s0, 0),
      push(rInner * c0, rInner * s0, depth, -c0, -s0, 0),
      push(rInner * c1, rInner * s1, depth, -c1, -s1, 0)
    );
  }

  const endWall = (f: number, sign: number) => {
    const c = Math.cos(f);
    const s = Math.sin(f);
    const nx = -sign * -s;
    const ny = -sign * c;
    const a = push(rInner * c, rInner * s, 0, nx, ny, 0);
    const b = push(rOuter * c, rOuter * s, 0, nx, ny, 0);
    const cc = push(rOuter * c, rOuter * s, depth, nx, ny, 0);
    const d = push(rInner * c, rInner * s, depth, nx, ny, 0);
    if (sign > 0) quad(a, b, cc, d);
    else quad(d, cc, b, a);
  };
  endWall(0, 1);
  endWall(angle, -1);

  return pack(pos, nrm, idx);
}

const VERT = `
precision highp float;

attribute vec3 aPos;
attribute vec3 aNrm;

uniform mat4 uMVP;
uniform mat3 uNM;

varying vec3 vN;

void main() {
    vN = uNM * aNrm;
    gl_Position = uMVP * vec4(aPos, 1.0);
}
`;

const FRAG = `
precision highp float;

varying vec3 vN;

uniform vec3 uBase;
uniform vec3 uAcc;

const vec3 KEY  = vec3(-0.4364, 0.4601, 0.7733);
const vec3 FILL = vec3( 0.7831, 0.1309, 0.6080);

void main() {
    vec3 n = normalize(vN);
    if (!gl_FrontFacing) n = -n;
    float k = max(dot(n, KEY), 0.0);
    float f = max(dot(n, FILL), 0.0);
    float graze = 1.0 - clamp(abs(n.z), 0.0, 1.0);

    vec3 c = uBase * (0.08 + 0.62 * pow(k, 2.0));
    c += uAcc * 0.80 * pow(k, 9.0);
    c += uAcc * 0.35 * pow(f, 6.0);
    c += uAcc * 0.32 * pow(graze, 3.0) * (0.40 + 0.60 * max(n.y, 0.0));

    gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}
`;

interface Mesh {
  pos: WebGLBuffer;
  nrm: WebGLBuffer;
  idx: WebGLBuffer;
  count: number;
}

function compileShader(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

function buildProgram(gl: WebGLRenderingContext): WebGLProgram | null {
  const vs = compileShader(gl, gl.VERTEX_SHADER, VERT);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG);
  if (!vs || !fs) return null;
  const p = gl.createProgram();
  if (!p) return null;
  gl.attachShader(p, vs);
  gl.attachShader(p, fs);
  gl.linkProgram(p);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    return null;
  }
  return p;
}

function upload(gl: WebGLRenderingContext, g: Geo): Mesh | null {
  const pos = gl.createBuffer();
  const nrm = gl.createBuffer();
  const idx = gl.createBuffer();
  if (!pos || !nrm || !idx) return null;
  gl.bindBuffer(gl.ARRAY_BUFFER, pos);
  gl.bufferData(gl.ARRAY_BUFFER, g.pos, gl.STATIC_DRAW);
  gl.bindBuffer(gl.ARRAY_BUFFER, nrm);
  gl.bufferData(gl.ARRAY_BUFFER, g.nrm, gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idx);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, g.idx, gl.STATIC_DRAW);
  return { pos, nrm, idx, count: g.idx.length };
}

function freeMesh(gl: WebGLRenderingContext, m: Mesh) {
  gl.deleteBuffer(m.pos);
  gl.deleteBuffer(m.nrm);
  gl.deleteBuffer(m.idx);
}

function bindMesh(gl: WebGLRenderingContext, m: Mesh, aPos: number, aNrm: number) {
  gl.bindBuffer(gl.ARRAY_BUFFER, m.pos);
  gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, m.nrm);
  gl.vertexAttribPointer(aNrm, 3, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.idx);
}

function easeOut1(t: number): number {
  const u = 1 - t;
  return 1 - u * u;
}

export interface PieGroup {
  count: number;
  innerRadius: number;
  thickness: number;
  burst: number;
}

const PIE_DEFAULTS: PieGroup = {
  count: 6,
  innerRadius: 53,
  thickness: 10,
  burst: 53,
};

export interface PieBurstLoaderProps {
  /** Pixel box size (e.g. 18 inside buttons, 120 on route screens) or 'fill' for full container. */
  size?: number | 'fill';
  background?: string;
  baseColor?: string;
  accentColor?: string;
  /** Override playback rate (0..150); defaults to network-aware speed from useNetworkProfile(). */
  speed?: number;
  distance?: number;
  pie?: Partial<PieGroup>;
  className?: string;
  style?: React.CSSProperties;
  label?: string;
}

export function PieBurstLoader({
  size = 96,
  background = 'transparent',
  baseColor = '#CECAEE',
  accentColor = '#FFFFFF',
  speed,
  distance = 7.4,
  pie,
  className = '',
  style,
  label = 'Loading',
}: PieBurstLoaderProps) {
  const networkProfile = useNetworkProfile();
  const effectiveSpeed = typeof speed === 'number' ? speed : networkProfile.speed;

  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [fallbackMode, setFallbackMode] = useState(false);

  const live = useRef({
    base: [0.807, 0.792, 0.933] as RGB,
    acc: [1, 1, 1] as RGB,
    speed: effectiveSpeed,
    distance,
    pie: PIE_DEFAULTS,
  });

  useEffect(() => {
    live.current = {
      base: parseColor(baseColor, [0.807, 0.792, 0.933]),
      acc: parseColor(accentColor, [1, 1, 1]),
      speed: effectiveSpeed,
      distance,
      pie: { ...PIE_DEFAULTS, ...pie },
    };
  }, [baseColor, accentColor, effectiveSpeed, distance, pie]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const host = hostRef.current;
    if (!canvas || !host) return;

    const gl = canvas.getContext('webgl', {
      antialias: true,
      alpha: true,
      premultipliedAlpha: true,
      depth: true,
    }) as WebGLRenderingContext | null;

    if (!gl) {
      setFallbackMode(true);
      return;
    }

    const prog = buildProgram(gl);
    if (!prog) {
      setFallbackMode(true);
      return;
    }
    gl.useProgram(prog);

    const aPos = gl.getAttribLocation(prog, 'aPos');
    const aNrm = gl.getAttribLocation(prog, 'aNrm');
    gl.enableVertexAttribArray(aPos);
    gl.enableVertexAttribArray(aNrm);

    const uMVP = gl.getUniformLocation(prog, 'uMVP');
    const uNM = gl.getUniformLocation(prog, 'uNM');
    const uBase = gl.getUniformLocation(prog, 'uBase');
    const uAcc = gl.getUniformLocation(prog, 'uAcc');
    if (!uMVP || !uNM || !uBase || !uAcc) {
      setFallbackMode(true);
      return;
    }

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.clearColor(0, 0, 0, 0);

    let wedge: Mesh | null = null;
    let geoKey = '';
    const ensureGeo = (count: number, rIn: number, depth: number) => {
      const k = count + '|' + rIn.toFixed(4) + '|' + depth.toFixed(4);
      if (k === geoKey) return;
      geoKey = k;
      if (wedge) freeMesh(gl, wedge);
      wedge = upload(gl, sectorGeo(R_OUTER, rIn, TAU / count, depth, ARC_SEG));
    };

    const HELD = easeOut1(T_BACK / T_OUT);

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, DPR_CAP);
      const cssW = canvas.clientWidth || host.clientWidth || 1;
      const cssH = canvas.clientHeight || host.clientHeight || 1;
      const w = Math.max(1, Math.round(cssW * dpr));
      const h = Math.max(1, Math.round(cssH * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      gl.viewport(0, 0, w, h);
    };
    resize();

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    ro?.observe(canvas);

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const proj = m4();
    const view = m4();
    const pv = m4();
    const model = m4();
    const mvp = m4();
    const nrmMat = new Float32Array(9);
    let raf = 0;
    let last = performance.now();
    let clock = reducedMotion ? 0.55 : 0;

    const drawWith = (mesh: Mesh) => {
      m4Mul(pv, model, mvp);
      nm3(model, nrmMat);
      gl.uniformMatrix4fv(uMVP, false, mvp);
      gl.uniformMatrix3fv(uNM, false, nrmMat);
      bindMesh(gl, mesh, aPos, aNrm);
      gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0);
    };

    const renderScene = (dt: number) => {
      const P = live.current;
      const count = Math.max(2, Math.round(P.pie.count));
      const depth = DEPTH * (P.pie.thickness / 100);
      ensureGeo(count, R_OUTER * (P.pie.innerRadius / 100), depth);
      if (!wedge) return;
      const burst = BURST * (P.pie.burst / 100);

      if (!reducedMotion) {
        clock = (clock + dt * (P.speed / 50)) % CYCLE;
      }

      const w = canvas.width;
      const h = canvas.height;
      if (!w || !h) return;
      const aspect = w / h;
      persp(proj, FOV, aspect, NEAR, FAR);
      const dist = P.distance / Math.min(1, aspect);
      m4Ident(view);
      trans(view, 0, 0, -dist);
      m4Mul(proj, view, pv);

      gl.uniform3fv(uBase, P.base);
      gl.uniform3fv(uAcc, P.acc);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      const amt =
        clock < T_BACK
          ? easeOut1(Math.min(1, clock / T_OUT))
          : HELD * (1 - easeOut1(Math.min(1, (clock - T_BACK) / T_OUT)));
      const spin = Math.PI * easeOut1(Math.min(1, clock / T_SPIN));
      const cz = depth / 2;

      for (let i = 0; i < count; i++) {
        const a = (i / count) * TAU;
        m4Ident(model);
        scaleU(model, SCALE);
        trans(model, 0, 0, cz);
        rotX(model, Math.PI / 2);
        trans(model, Math.sin(a) * burst * amt, 0, Math.cos(a) * burst * amt);
        rotY(model, a);
        rotZ(model, spin);
        rotX(model, Math.PI / 2);
        drawWith(wedge);
      }
    };

    const onVisChange = () => {
      if (document.hidden) {
        if (raf) {
          cancelAnimationFrame(raf);
          raf = 0;
        }
      } else if (!reducedMotion && raf === 0) {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    };

    let frame: (now: number) => void = () => {};
    if (reducedMotion) {
      renderScene(0);
    } else {
      frame = (now: number) => {
        if (document.hidden) {
          raf = 0;
          return;
        }
        raf = requestAnimationFrame(frame);
        const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
        last = now;
        renderScene(dt);
      };
      document.addEventListener('visibilitychange', onVisChange);
      raf = requestAnimationFrame(frame);
    }

    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', onVisChange);
      ro?.disconnect();
      if (wedge) freeMesh(gl, wedge);
      gl.deleteProgram(prog);
    };
  }, []);

  const boxStyle: React.CSSProperties =
    size === 'fill'
      ? {
          width: '100%',
          height: '100%',
          minWidth: 0,
          minHeight: 0,
          position: 'relative',
          overflow: 'hidden',
          background,
          ...style,
        }
      : {
          width: size,
          height: size,
          minWidth: size,
          minHeight: size,
          position: 'relative',
          overflow: 'hidden',
          background,
          ...style,
        };

  return (
    <span
      ref={hostRef}
      role="status"
      aria-label={label}
      className={`inline-block shrink-0 ${className}`}
      style={boxStyle}
    >
      {fallbackMode ? (
        <span
          className="absolute inset-[18%] rounded-full opacity-90 transition-transform"
          style={{
            background: `conic-gradient(from 0deg, ${baseColor} 0deg 45deg, transparent 45deg 60deg, ${baseColor} 60deg 105deg, transparent 105deg 120deg, ${baseColor} 120deg 165deg, transparent 165deg 180deg, ${baseColor} 180deg 225deg, transparent 225deg 240deg, ${baseColor} 240deg 285deg, transparent 285deg 300deg, ${baseColor} 300deg 345deg, transparent 345deg 360deg)`,
            WebkitMaskImage: 'radial-gradient(circle, transparent 42%, black 44%)',
            maskImage: 'radial-gradient(circle, transparent 42%, black 44%)',
          }}
        />
      ) : (
        <canvas
          ref={canvasRef}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            display: 'block',
          }}
        />
      )}
    </span>
  );
}

interface PieBurstScreenProps {
  label?: string;
  detail?: string;
  fullViewport?: boolean;
  size?: number;
  className?: string;
}

export function PieBurstScreen({
  label = 'Loading...',
  detail,
  fullViewport = false,
  size = 112,
  className = '',
}: PieBurstScreenProps) {
  const network = useNetworkProfile();

  const resolvedDetail =
    detail ||
    (!network.online
      ? 'Connection lost — waiting to reconnect...'
      : network.tier === 'slow'
      ? 'Slow connection detected — loading workspace...'
      : undefined);

  return (
    <div
      className={`${
        fullViewport ? 'min-h-dvh w-full' : 'min-h-[240px] w-full py-12'
      } flex flex-col items-center justify-center gap-3 px-4 text-center ${
        fullViewport ? 'bg-[#0E0F13]' : ''
      } ${className}`}
    >
      <PieBurstLoader size={size} speed={network.speed} label={label} />
      {label && <p className="text-sm font-medium text-[#F5F5F7]">{label}</p>}
      {resolvedDetail && (
        <p className="text-xs text-[#A0A1AD] max-w-xs leading-relaxed">{resolvedDetail}</p>
      )}
    </div>
  );
}
