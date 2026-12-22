import {
  mat4FromEuler,
  mat4FromQuat,
  mat4LookAt,
  mat4Multiply,
  mat4Perspective,
  mat4Translation,
  quatFromAxisAngle,
  quatMultiply,
  quatNormalize,
  quatRotateVector,
  type Quat,
  type Vec3,
} from '../gl/math';
import { buildCapsule, buildCapsuleHalf, buildSphere, type MeshData } from '../gl/geometry';
import {
  FULL_FRAG,
  FULL_VERT,
  GLASS_FRAG,
  GLASS_VERT,
  LIQUID_FRAG,
  LIQUID_VERT,
  SHADOW_FRAG,
  SHADOW_VERT,
  SPILL_FRAG,
  SPILL_VERT,
} from '../gl/shaders';
import { makeTileCanvas } from '../qr/tiles';
import { HOLD_BREAK_SECONDS } from '../state';

// ---- proportions: capsule with a floating liquid mass (matches refs) -----
const SHELL_R = 0.55;
const SHELL_H = 1.9;
const BLOB_R = 0.47;
const BLOB_YSCALE = 1.3; // tall ellipsoid filling ~2/3 of the capsule height
const CRACK_Y = -0.15;
const SHADOW_Y = -1.28;
const SPILL_COUNT = 64;

const CAM_Y = -0.1;
const CAM_Z = 4.05;
const FOV = (42 * Math.PI) / 180;

const IDLE_TILT = (5 * Math.PI) / 180;
const IDLE_AXIAL = 0.35; // rad/s, slow rotation about the capsule's own axis

const PIXEL_MIN_W = 240; // scene renders at >= this width, then upscaled

const GLYPHS =
  'アイウエオカキクケコサシスセソタチツテトナニヌネノ0123456789ABCDEFXZ<>=+*#$%&';

interface GpuMesh {
  vao: WebGLVertexArrayObject;
  count: number;
}

export interface CanisterApp {
  dispose: () => void;
}

export function createCanisterApp(canvas: HTMLCanvasElement, onBreak: () => void): CanisterApp {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false });
  if (!gl) throw new Error('WebGL2 is not supported by this browser');

  const buffers: WebGLBuffer[] = [];
  const vaos: WebGLVertexArrayObject[] = [];
  const programs: WebGLProgram[] = [];
  const textures: WebGLTexture[] = [];
  let fbo: WebGLFramebuffer | null = null;
  let fboTex: WebGLTexture | null = null;
  let fboDepth: WebGLRenderbuffer | null = null;
  let fboW = 0;
  let fboH = 0;

  // ---- GL helpers -------------------------------------------------------

  const compileShader = (type: number, src: string): WebGLShader => {
    const s = gl.createShader(type);
    if (!s) throw new Error('Failed to create shader');
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(s) ?? 'Shader compile failed');
    }
    return s;
  };

  const createProgram = (vsSrc: string, fsSrc: string): WebGLProgram => {
    const p = gl.createProgram();
    if (!p) throw new Error('Failed to create program');
    const vs = compileShader(gl.VERTEX_SHADER, vsSrc);
    const fs = compileShader(gl.FRAGMENT_SHADER, fsSrc);
    gl.attachShader(p, vs);
    gl.attachShader(p, fs);
    gl.linkProgram(p);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(p) ?? 'Program link failed');
    }
    programs.push(p);
    return p;
  };

  const createBuffer = (
    data: Float32Array<ArrayBuffer> | Uint16Array<ArrayBuffer>,
    usage: number = gl.STATIC_DRAW,
  ): WebGLBuffer => {
    const b = gl.createBuffer();
    if (!b) throw new Error('Failed to create buffer');
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, data, usage);
    buffers.push(b);
    return b;
  };

  const getUniforms = (
    p: WebGLProgram,
    names: string[],
  ): Record<string, WebGLUniformLocation | null> => {
    const out: Record<string, WebGLUniformLocation | null> = {};
    for (const n of names) out[n] = gl.getUniformLocation(p, n);
    return out;
  };

  const uploadMesh = (
    mesh: MeshData,
    layout: { loc: number; size: number; data: Float32Array<ArrayBuffer> }[],
  ): GpuMesh => {
    const vao = gl.createVertexArray();
    if (!vao) throw new Error('Failed to create VAO');
    gl.bindVertexArray(vao);
    for (const a of layout) {
      createBuffer(a.data);
      gl.enableVertexAttribArray(a.loc);
      gl.vertexAttribPointer(a.loc, a.size, gl.FLOAT, false, 0, 0);
    }
    const ib = gl.createBuffer();
    if (!ib) throw new Error('Failed to create index buffer');
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
    buffers.push(ib);
    gl.bindVertexArray(null);
    vaos.push(vao);
    return { vao, count: mesh.indices.length };
  };

  const canvasTexture = (cv: HTMLCanvasElement, filter = gl.LINEAR): WebGLTexture => {
    const tex = gl.createTexture();
    if (!tex) throw new Error('Failed to create texture');
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv);
    textures.push(tex);
    return tex;
  };

  // ---- renderer state ---------------------------------------------------

  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  gl.disable(gl.CULL_FACE);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);

  // ---- programs ---------------------------------------------------------

  const liquidP = createProgram(LIQUID_VERT, LIQUID_FRAG);
  const uLiquid = getUniforms(liquidP, [
    'uMVP', 'uModel', 'uTime', 'uScroll', 'uAgitation', 'uCamPos', 'uTex',
  ]);

  const glassP = createProgram(GLASS_VERT, GLASS_FRAG);
  const uGlass = getUniforms(glassP, ['uMVP', 'uModel', 'uCamPos', 'uOpacity']);

  const spillP = createProgram(SPILL_VERT, SPILL_FRAG);
  const uSpill = getUniforms(spillP, ['uMVP', 'uTex', 'uOpacity']);

  const fullP = createProgram(FULL_VERT, FULL_FRAG);
  const uFull = getUniforms(fullP, ['uTex']);

  const shadowP = createProgram(SHADOW_VERT, SHADOW_FRAG);
  const uShadow = getUniforms(shadowP, ['uMVP', 'uScale', 'uAlpha']);

  // ---- geometry ---------------------------------------------------------

  const blobGeo = buildSphere(BLOB_R, 24, 36, BLOB_YSCALE);
  const blobMesh = uploadMesh(blobGeo, [
    { loc: 0, size: 3, data: blobGeo.positions },
    { loc: 1, size: 3, data: blobGeo.normals },
    { loc: 2, size: 2, data: blobGeo.uvs },
  ]);

  const shellGeo = buildCapsule(SHELL_R, SHELL_H, 48, 36);
  const shellMesh = uploadMesh(shellGeo, [
    { loc: 0, size: 3, data: shellGeo.positions },
    { loc: 1, size: 3, data: shellGeo.normals },
  ]);

  const halfTopGeo = buildCapsuleHalf(SHELL_R, SHELL_H, CRACK_Y, true);
  const halfTopMesh = uploadMesh(halfTopGeo, [
    { loc: 0, size: 3, data: halfTopGeo.positions },
    { loc: 1, size: 3, data: halfTopGeo.normals },
  ]);

  const halfBottomGeo = buildCapsuleHalf(SHELL_R, SHELL_H, CRACK_Y, false);
  const halfBottomMesh = uploadMesh(halfBottomGeo, [
    { loc: 0, size: 3, data: halfBottomGeo.positions },
    { loc: 1, size: 3, data: halfBottomGeo.normals },
  ]);

  // floor shadow: horizontal quad in the XZ plane
  const shadowGeo: MeshData = {
    positions: new Float32Array([-0.8, 0, -0.8, 0.8, 0, -0.8, 0.8, 0, 0.8, -0.8, 0, 0.8]),
    normals: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]),
    uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
    indices: new Uint16Array([0, 1, 2, 0, 2, 3]),
  };
  const shadowMesh = uploadMesh(shadowGeo, [
    { loc: 0, size: 3, data: shadowGeo.positions },
    { loc: 1, size: 2, data: shadowGeo.uvs },
  ]);

  // ---- textures ---------------------------------------------------------

  // dense matrix rain on a small canvas, uploaded every frame
  const glyphCols = 64;
  const glyphRows = 96;
  const glyphCell = 6;
  const glyphCanvas = document.createElement('canvas');
  glyphCanvas.width = glyphCols * glyphCell;
  glyphCanvas.height = glyphRows * glyphCell;
  const glyphCtx = glyphCanvas.getContext('2d');
  if (!glyphCtx) throw new Error('2D canvas not supported');
  glyphCtx.fillStyle = '#000000';
  glyphCtx.fillRect(0, 0, glyphCanvas.width, glyphCanvas.height);
  glyphCtx.font = 'bold 7px monospace';
  glyphCtx.textAlign = 'center';
  glyphCtx.textBaseline = 'top';
  const drops = new Float32Array(glyphCols);
  for (let i = 0; i < glyphCols; i++) drops[i] = (Math.random() * glyphRows) | 0;
  const glyphTex = canvasTexture(glyphCanvas);

  const advanceGlyphs = () => {
    glyphCtx.fillStyle = 'rgba(0, 0, 0, 0.06)';
    glyphCtx.fillRect(0, 0, glyphCanvas.width, glyphCanvas.height);
    glyphCtx.fillStyle = '#ffffff';
    for (let i = 0; i < glyphCols; i++) {
      if (Math.random() < 0.85) drops[i] += Math.random() < 0.15 ? 2 : 1;
      if (drops[i] * glyphCell > glyphCanvas.height + glyphCell * 4) drops[i] = -4;
      const ch = GLYPHS[(Math.random() * GLYPHS.length) | 0];
      glyphCtx.fillText(ch, i * glyphCell + glyphCell / 2, drops[i] * glyphCell);
    }
    gl.bindTexture(gl.TEXTURE_2D, glyphTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, glyphCanvas);
  };

  const qrTex = canvasTexture(makeTileCanvas(96));

  // ---- spill instancing -------------------------------------------------

  const spillData = new Float32Array(SPILL_COUNT * 5);
  const spillBorn = new Float32Array(SPILL_COUNT).fill(-1);
  const spillVel = new Float32Array(SPILL_COUNT * 3);
  const spillSpin = new Float32Array(SPILL_COUNT);
  for (let i = 0; i < SPILL_COUNT; i++) {
    const ang = (i / SPILL_COUNT) * Math.PI * 2 + Math.random() * 0.2;
    const speed = 1.1 + Math.random() * 2.0;
    spillVel[i * 3] = Math.cos(ang) * speed;
    spillVel[i * 3 + 1] = 0.7 + Math.random() * 1.3;
    spillVel[i * 3 + 2] = Math.sin(ang) * speed;
    spillSpin[i] = (Math.random() - 0.5) * 7;
  }

  const quadPos = new Float32Array([-0.5, -0.5, 0.5, -0.5, 0.5, 0.5, -0.5, 0.5]);
  const quadUV = new Float32Array([0, 1, 1, 1, 1, 0, 0, 0]);
  const quadIdx = new Uint16Array([0, 1, 2, 0, 2, 3]);

  const spillVao = gl.createVertexArray();
  if (!spillVao) throw new Error('Failed to create spill VAO');
  gl.bindVertexArray(spillVao);
  createBuffer(quadPos);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  createBuffer(quadUV);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0);
  const spillInstBuf = createBuffer(spillData, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 20, 0);
  gl.vertexAttribDivisor(2, 1);
  gl.enableVertexAttribArray(3);
  gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 20, 12);
  gl.vertexAttribDivisor(3, 1);
  gl.enableVertexAttribArray(4);
  gl.vertexAttribPointer(4, 1, gl.FLOAT, false, 20, 16);
  gl.vertexAttribDivisor(4, 1);
  const spillIb = gl.createBuffer();
  if (!spillIb) throw new Error('Failed to create spill index buffer');
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, spillIb);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, quadIdx, gl.STATIC_DRAW);
  buffers.push(spillIb);
  gl.bindVertexArray(null);
  vaos.push(spillVao);

  // ---- pixel-blit fullscreen quad ---------------------------------------

  const fullPos = new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1]);
  const fullUV = new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]);
  const fullIdx = new Uint16Array([0, 1, 2, 0, 2, 3]);

  const fullVao = gl.createVertexArray();
  if (!fullVao) throw new Error('Failed to create fullscreen VAO');
  gl.bindVertexArray(fullVao);
  createBuffer(fullPos);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  createBuffer(fullUV);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0);
  const fullIb = gl.createBuffer();
  if (!fullIb) throw new Error('Failed to create fullscreen index buffer');
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, fullIb);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, fullIdx, gl.STATIC_DRAW);
  buffers.push(fullIb);
  gl.bindVertexArray(null);
  vaos.push(fullVao);

  // ---- low-res framebuffer for the pixelated look ------------------------

  const ensureFbo = () => {
    const scale = Math.max(PIXEL_MIN_W / canvas.width, 0.3);
    const w = Math.max(1, Math.floor(canvas.width * scale));
    const h = Math.max(1, Math.floor(canvas.height * scale));
    if (w === fboW && h === fboH && fbo) return;

    if (fboTex) gl.deleteTexture(fboTex);
    if (fboDepth) gl.deleteRenderbuffer(fboDepth);
    if (fbo) gl.deleteFramebuffer(fbo);

    fbo = gl.createFramebuffer();
    fboTex = gl.createTexture();
    fboDepth = gl.createRenderbuffer();
    if (!fbo || !fboTex || !fboDepth) throw new Error('Failed to create pixel framebuffer');

    gl.bindTexture(gl.TEXTURE_2D, fboTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    gl.bindRenderbuffer(gl.RENDERBUFFER, fboDepth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h);

    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, fboTex, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, fboDepth);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      throw new Error('Pixel framebuffer incomplete');
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    fboW = w;
    fboH = h;
  };

  // ---- interaction state ------------------------------------------------

  const spinQuat: Quat = [0, 0, 0, 1];
  quatFromAxisAngle(spinQuat, [1, 0, 0], IDLE_TILT);
  const omega: Vec3 = [0, 0, 0];
  const bob: Vec3 = [0, 0, 0];
  const shakeP: Vec3 = [0, 0, 0];
  const shakeR: Vec3 = [0, 0, 0];
  const camPos: Vec3 = [0, CAM_Y, CAM_Z];
  const crackWorld: Vec3 = [0, CRACK_Y, 0];

  // floating liquid blob drift (canister-local)
  const blobOffset: Vec3 = [0, -0.06, 0];
  const blobTilt: Vec3 = [0, 0, 0];
  const tmpV2: Vec3 = [0, 0, 0];
  const conjQ: Quat = [0, 0, 0, 1];

  let held = false;
  let holdTime = 0;
  let pressure = 0;
  let broken = false;
  let breakT = 0;
  let spillOpacity = 0;
  let scroll = 0;
  let agitation = 0;
  let lastX = 0;
  let lastY = 0;

  const easeOut = (x: number) => 1 - Math.pow(1 - Math.min(Math.max(x, 0), 1), 3);

  // ---- input ------------------------------------------------------------

  const onDown = (e: PointerEvent) => {
    if (broken) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    held = true;
    lastX = e.clientX;
    lastY = e.clientY;
    canvas.style.cursor = 'grabbing';
  };

  const onMove = (e: PointerEvent) => {
    if (!held || broken) return;
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    const k = 0.02;
    omega[0] += -dy * k;
    omega[1] += dx * k;
    omega[2] += dx * dy * k * 0.02;
  };

  const onUp = (e: PointerEvent) => {
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    held = false;
    canvas.style.cursor = broken ? 'default' : 'grab';
  };

  const onEnter = () => {
    if (!broken) canvas.style.cursor = 'grab';
  };

  const onLeave = () => {
    if (!held && !broken) canvas.style.cursor = 'default';
  };

  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('pointerenter', onEnter);
  canvas.addEventListener('pointerleave', onLeave);

  // ---- resize -----------------------------------------------------------

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    fboW = 0;
    fboH = 0;
  };
  resize();
  window.addEventListener('resize', resize);

  // ---- matrices ---------------------------------------------------------

  const proj = new Float32Array(16);
  const view = new Float32Array(16);
  const viewProj = new Float32Array(16);
  const mvp = new Float32Array(16);
  const world = new Float32Array(16);
  const objM = new Float32Array(16);
  const tmpA = new Float32Array(16);
  const tmpB = new Float32Array(16);
  const tmpQ: Quat = [0, 0, 0, 1];

  // ---- update -----------------------------------------------------------

  const update = (dt: number, t: number) => {
    // floating spin with inertia
    const damp = Math.exp(-dt * 0.9);
    omega[0] *= damp;
    omega[1] *= damp;
    omega[2] *= damp;
    const len = Math.hypot(omega[0], omega[1], omega[2]);
    if (len > 1e-5) {
      const axis: Vec3 = [omega[0] / len, omega[1] / len, omega[2] / len];
      quatFromAxisAngle(tmpQ, axis, len * dt);
      const next: Quat = [0, 0, 0, 1];
      quatMultiply(next, tmpQ, spinQuat);
      spinQuat[0] = next[0];
      spinQuat[1] = next[1];
      spinQuat[2] = next[2];
      spinQuat[3] = next[3];
      quatNormalize(spinQuat);
    }

    // slow idle rotation about the capsule's own long axis
    quatFromAxisAngle(tmpQ, [0, 1, 0], IDLE_AXIAL * dt);
    const nextAxial: Quat = [0, 0, 0, 1];
    quatMultiply(nextAxial, spinQuat, tmpQ);
    spinQuat[0] = nextAxial[0];
    spinQuat[1] = nextAxial[1];
    spinQuat[2] = nextAxial[2];
    spinQuat[3] = nextAxial[3];
    quatNormalize(spinQuat);

    bob[1] = broken ? 0 : Math.sin(t * 0.7) * 0.07;

    // floating liquid blob: slow wander + lazy response to spin
    if (!broken) {
      conjQ[0] = -spinQuat[0];
      conjQ[1] = -spinQuat[1];
      conjQ[2] = -spinQuat[2];
      conjQ[3] = spinQuat[3];
      quatRotateVector(tmpV2, conjQ, omega);

      const kk = Math.min(1, dt * 3);
      const dtx = Math.sin(t * 0.4 + 1.0) * 0.035 + tmpV2[0] * 0.045;
      const dty = -0.06 + Math.sin(t * 0.5 + 2.0) * 0.03 + tmpV2[1] * 0.035;
      const dtz = Math.cos(t * 0.45) * 0.035 + tmpV2[2] * 0.045;
      blobOffset[0] += (dtx - blobOffset[0]) * kk;
      blobOffset[1] += (dty - blobOffset[1]) * kk;
      blobOffset[2] += (dtz - blobOffset[2]) * kk;
      const om = Math.hypot(blobOffset[0], blobOffset[1], blobOffset[2]);
      if (om > 0.06) {
        blobOffset[0] = (blobOffset[0] / om) * 0.06;
        blobOffset[1] = (blobOffset[1] / om) * 0.06;
        blobOffset[2] = (blobOffset[2] / om) * 0.06;
      }

      const ts = Math.min(1, dt * 2.5);
      blobTilt[0] += (tmpV2[0] * 0.12 - blobTilt[0]) * ts;
      blobTilt[1] += (tmpV2[1] * 0.12 - blobTilt[1]) * ts;
      blobTilt[2] += (tmpV2[2] * 0.12 - blobTilt[2]) * ts;
      const btm = Math.hypot(blobTilt[0], blobTilt[1], blobTilt[2]);
      if (btm > 0.2) {
        blobTilt[0] = (blobTilt[0] / btm) * 0.2;
        blobTilt[1] = (blobTilt[1] / btm) * 0.2;
        blobTilt[2] = (blobTilt[2] / btm) * 0.2;
      }
    }

    // pressure + escalating shake
    if (held && !broken) {
      holdTime += dt;
      pressure = Math.min(1, holdTime / HOLD_BREAK_SECONDS);
      if (holdTime >= HOLD_BREAK_SECONDS) {
        broken = true;
        breakT = 0;
        held = false;
        canvas.style.cursor = 'default';
        quatRotateVector(crackWorld, spinQuat, [0, CRACK_Y, 0]);
        onBreak();
      }
    } else {
      holdTime = 0;
      pressure = Math.max(0, pressure - dt * (broken ? 3.5 : 1.6));
    }

    const amp = Math.pow(pressure, 2.6) * 0.13;
    shakeP[0] = (Math.sin(t * 131.7) + Math.sin(t * 58.3)) * 0.5 * amp;
    shakeP[1] = (Math.sin(t * 117.9) + Math.sin(t * 45.1)) * 0.5 * amp;
    shakeP[2] = (Math.sin(t * 99.3) + Math.sin(t * 71.5)) * 0.5 * amp;
    shakeR[0] = Math.sin(t * 121.3) * amp * 1.7;
    shakeR[1] = Math.sin(t * 89.7) * amp * 1.7;
    shakeR[2] = Math.sin(t * 103.1) * amp * 1.7;

    scroll += dt * 0.008;
    agitation = Math.min(1, 0.06 + 0.15 * Math.hypot(omega[0], omega[1], omega[2]) + pressure * 0.3);

    if (broken) {
      breakT += dt;
      for (let i = 0; i < SPILL_COUNT; i++) {
        if (spillBorn[i] < 0 && breakT >= (i / SPILL_COUNT) * 0.1875) spillBorn[i] = breakT;
        const born = spillBorn[i];
        let s = 0;
        let spin = 0;
        if (born >= 0) {
          const age = breakT - born;
          if (age <= 0.375) {
            spillData[i * 5] = crackWorld[0] + spillVel[i * 3] * age;
            spillData[i * 5 + 1] =
              crackWorld[1] + spillVel[i * 3 + 1] * age - 0.5 * 5.5 * age * age;
            spillData[i * 5 + 2] = crackWorld[2] + spillVel[i * 3 + 2] * age;
            s = Math.max(0.5 * (1 - age * 0.3), 0.05);
            spin = spillSpin[i] * age;
          }
        }
        spillData[i * 5 + 3] = s;
        spillData[i * 5 + 4] = spin;
      }
      spillOpacity = Math.max(0, 1 - Math.max(0, breakT - 0.25) / 0.15);
    }

    gl.bindBuffer(gl.ARRAY_BUFFER, spillInstBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, spillData);
  };

  // ---- render -----------------------------------------------------------

  const render = (t: number) => {
    ensureFbo();

    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(0, 0, fboW, fboH);

    // crack flash via clear color
    let cr = 0.016, cg = 0.02, cb = 0.039;
    if (broken) {
      const f = Math.min(1, Math.exp(-breakT * 28)) * 0.35;
      cr += f * 0.29;
      cg += f * 0.98;
      cb += f * 0.6;
    }
    gl.clearColor(cr, cg, cb, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    mat4Perspective(proj, FOV, fboW / fboH, 0.1, 50);

    // slow breathing push-in like the reference footage
    const camZ = CAM_Z + 0.22 * Math.sin(t * 0.55);
    camPos[0] = 0;
    camPos[1] = CAM_Y;
    camPos[2] = camZ;
    if (broken) {
      const ck = 1 - Math.min(breakT / 0.125, 1);
      camPos[0] = Math.sin(t * 91.0) * 0.12 * ck;
      camPos[1] = CAM_Y + Math.cos(t * 84.0) * 0.09 * ck;
    }
    mat4LookAt(view, camPos, [0, 0, 0], [0, 1, 0]);
    mat4Multiply(viewProj, proj, view);

    // world = T(bob) * Q(spin) * T(shake) * E(shakeRot)
    mat4FromQuat(tmpA, spinQuat);
    mat4Translation(tmpB, bob);
    mat4Multiply(world, tmpB, tmpA);
    mat4FromEuler(tmpA, shakeR[0], shakeR[1], shakeR[2]);
    mat4Translation(tmpB, shakeP);
    mat4Multiply(tmpA, tmpB, tmpA);
    mat4Multiply(world, world, tmpA);

    // ---- opaque pass ----
    gl.disable(gl.BLEND);
    gl.depthMask(true);

    if (!broken) {
      // floating liquid blob inside the capsule
      mat4Translation(tmpA, blobOffset);
      const btm = Math.hypot(blobTilt[0], blobTilt[1], blobTilt[2]);
      if (btm > 0.001) {
        quatFromAxisAngle(tmpQ, [blobTilt[0] / btm, blobTilt[1] / btm, blobTilt[2] / btm], btm);
        mat4FromQuat(tmpB, tmpQ);
        mat4Multiply(tmpA, tmpA, tmpB);
      }
      mat4Multiply(objM, world, tmpA);
      gl.useProgram(liquidP);
      gl.uniformMatrix4fv(uLiquid.uMVP, false, mat4Multiply(mvp, viewProj, objM));
      gl.uniformMatrix4fv(uLiquid.uModel, false, objM);
      gl.uniform1f(uLiquid.uTime, t);
      gl.uniform1f(uLiquid.uScroll, scroll);
      gl.uniform1f(uLiquid.uAgitation, agitation);
      gl.uniform3fv(uLiquid.uCamPos, camPos);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, glyphTex);
      gl.uniform1i(uLiquid.uTex, 0);
      gl.bindVertexArray(blobMesh.vao);
      gl.drawElements(gl.TRIANGLES, blobMesh.count, gl.UNSIGNED_SHORT, 0);
    }

    // ---- transparent pass ----
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);

    // floor shadow under the capsule
    gl.useProgram(shadowP);
    mat4Translation(objM, [0, SHADOW_Y, 0]);
    gl.uniformMatrix4fv(uShadow.uMVP, false, mat4Multiply(mvp, viewProj, objM));
    gl.uniform1f(uShadow.uScale, 0.85 + bob[1] * 0.5);
    gl.uniform1f(uShadow.uAlpha, Math.max(0, 0.5 - (bob[1] + 0.07) * 1.2));
    gl.bindVertexArray(shadowMesh.vao);
    gl.drawElements(gl.TRIANGLES, shadowMesh.count, gl.UNSIGNED_SHORT, 0);

    if (!broken) {
      // dark green glass shell with cyan rim
      gl.useProgram(glassP);
      gl.uniformMatrix4fv(uGlass.uMVP, false, mat4Multiply(mvp, viewProj, world));
      gl.uniformMatrix4fv(uGlass.uModel, false, world);
      gl.uniform3fv(uGlass.uCamPos, camPos);
      gl.uniform1f(uGlass.uOpacity, 0.5);
      gl.bindVertexArray(shellMesh.vao);
      gl.drawElements(gl.TRIANGLES, shellMesh.count, gl.UNSIGNED_SHORT, 0);
    }

    if (broken) {
      // shattered capsule halves
      const k = easeOut(breakT / 0.25);
      const opacity = 0.55 * (1 - k * 0.7);
      gl.useProgram(glassP);
      gl.uniform3fv(uGlass.uCamPos, camPos);
      gl.uniform1f(uGlass.uOpacity, opacity);

      // top half
      mat4Translation(tmpA, [0, 0.34 * k, 0]);
      mat4FromEuler(tmpB, 0.22 * k, 0.3 * k, 0.18 * k);
      mat4Multiply(tmpA, tmpA, tmpB);
      mat4Multiply(objM, world, tmpA);
      gl.uniformMatrix4fv(uGlass.uMVP, false, mat4Multiply(mvp, viewProj, objM));
      gl.uniformMatrix4fv(uGlass.uModel, false, objM);
      gl.bindVertexArray(halfTopMesh.vao);
      gl.drawElements(gl.TRIANGLES, halfTopMesh.count, gl.UNSIGNED_SHORT, 0);

      // bottom half
      mat4Translation(tmpA, [0, -0.3 * k, 0]);
      mat4FromEuler(tmpB, -0.18 * k, -0.26 * k, -0.14 * k);
      mat4Multiply(tmpA, tmpA, tmpB);
      mat4Multiply(objM, world, tmpA);
      gl.uniformMatrix4fv(uGlass.uMVP, false, mat4Multiply(mvp, viewProj, objM));
      gl.uniformMatrix4fv(uGlass.uModel, false, objM);
      gl.bindVertexArray(halfBottomMesh.vao);
      gl.drawElements(gl.TRIANGLES, halfBottomMesh.count, gl.UNSIGNED_SHORT, 0);
    }

    if (broken && spillOpacity > 0) {
      // QR spill
      gl.useProgram(spillP);
      gl.uniformMatrix4fv(uSpill.uMVP, false, viewProj);
      gl.uniform1f(uSpill.uOpacity, spillOpacity);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, qrTex);
      gl.uniform1i(uSpill.uTex, 0);
      gl.bindVertexArray(spillVao);
      gl.drawElementsInstanced(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0, SPILL_COUNT);
    }

    gl.depthMask(true);
    gl.disable(gl.BLEND);

    // ---- blit the pixelated framebuffer to the screen ----
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.disable(gl.DEPTH_TEST);
    gl.clearColor(cr, cg, cb, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(fullP);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, fboTex);
    gl.uniform1i(uFull.uTex, 0);
    gl.bindVertexArray(fullVao);
    gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
    gl.enable(gl.DEPTH_TEST);
  };

  // ---- main loop --------------------------------------------------------

  let raf = 0;
  let last = performance.now();

  const loop = (now: number) => {
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    const t = now / 1000;
    update(dt, t);
    advanceGlyphs();
    render(t);
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);

  // ---- dispose ----------------------------------------------------------

  return {
    dispose() {
      cancelAnimationFrame(raf);
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
      canvas.removeEventListener('pointerenter', onEnter);
      canvas.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('resize', resize);
      for (const b of buffers) gl.deleteBuffer(b);
      for (const v of vaos) gl.deleteVertexArray(v);
      for (const p of programs) gl.deleteProgram(p);
      for (const tex of textures) gl.deleteTexture(tex);
      if (fboTex) gl.deleteTexture(fboTex);
      if (fboDepth) gl.deleteRenderbuffer(fboDepth);
      if (fbo) gl.deleteFramebuffer(fbo);
    },
  };
}
