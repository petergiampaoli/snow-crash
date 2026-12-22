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
import { buildCylinder, buildHalf, buildSphere, type MeshData } from '../gl/geometry';
import {
  GLASS_FRAG,
  GLASS_VERT,
  LIQUID_FRAG,
  LIQUID_VERT,
  SOLID_FRAG,
  SOLID_VERT,
  SPILL_FRAG,
  SPILL_VERT,
} from '../gl/shaders';
import { makeTileCanvas } from '../qr/tiles';
import { HOLD_BREAK_SECONDS } from '../state';

// ---- proportions: half-height slender vial -------------------------------
const GLASS_R = 0.36;
const GLASS_H = 1.7;
const CRACK_Y = -0.15;
const CAP_R = 0.375;
const CAP_H = 0.15;
const CAP_Y = 0.925;
const KNOB_R = 0.19;
const KNOB_H = 0.07;
const KNOB_Y = 1.005;
const SEAM_R = 0.353;
const SEAM_Y = 0.82;
const SPILL_COUNT = 64;

// zero-g liquid blobs (lava lamp)
const BLOB_R = 0.27;
const BLOB_YSCALE = 0.66;
const DROP1_R = 0.105;
const DROP1_YSCALE = 1.15;
const DROP2_R = 0.075;
const DROP2_YSCALE = 0.9;
const DROP1_AXIS: Vec3 = [0.55, 0.77, 0.32];
const DROP2_AXIS: Vec3 = [0.3, -0.6, 0.74];

const CAM_Y = -0.12;
const CAM_Z = 4.8;
const FOV = (42 * Math.PI) / 180;

const GLYPHS =
  'アイウエオカキクケコサシスセソタチツテトナニヌネノ0123456789ABCDEFXZ<>=+*#$%&';

const LIGHT_DIR: Vec3 = [0.537, 0.715, 0.447];
const METAL: Vec3 = [0.49, 0.55, 0.6];
const METAL_DARK: Vec3 = [0.36, 0.42, 0.47];
const SEAM_GREEN: Vec3 = [0.25, 1.0, 0.6];
const NONE: Vec3 = [0, 0, 0];

interface GpuMesh {
  vao: WebGLVertexArrayObject;
  count: number;
}

export interface CanisterApp {
  dispose: () => void;
}

export function createCanisterApp(canvas: HTMLCanvasElement, onBreak: () => void): CanisterApp {
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: false });
  if (!gl) throw new Error('WebGL2 is not supported by this browser');

  const buffers: WebGLBuffer[] = [];
  const vaos: WebGLVertexArrayObject[] = [];
  const programs: WebGLProgram[] = [];
  const textures: WebGLTexture[] = [];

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

  const solidP = createProgram(SOLID_VERT, SOLID_FRAG);
  const uSolid = getUniforms(solidP, [
    'uMVP', 'uModel', 'uLightDir', 'uCamPos', 'uBaseColor', 'uEmissive',
    'uSpecStrength', 'uShininess', 'uOpacity',
  ]);

  const liquidP = createProgram(LIQUID_VERT, LIQUID_FRAG);
  const uLiquid = getUniforms(liquidP, [
    'uMVP', 'uModel', 'uTime', 'uScroll', 'uAgitation', 'uLightDir', 'uTex',
  ]);

  const glassP = createProgram(GLASS_VERT, GLASS_FRAG);
  const uGlass = getUniforms(glassP, ['uMVP', 'uModel', 'uCamPos', 'uOpacity']);

  const spillP = createProgram(SPILL_VERT, SPILL_FRAG);
  const uSpill = getUniforms(spillP, ['uMVP', 'uTex', 'uOpacity']);

  // ---- geometry ---------------------------------------------------------

  const blobGeo = buildSphere(BLOB_R, 16, 24, BLOB_YSCALE);
  const blobMesh = uploadMesh(blobGeo, [
    { loc: 0, size: 3, data: blobGeo.positions },
    { loc: 1, size: 3, data: blobGeo.normals },
    { loc: 2, size: 2, data: blobGeo.uvs },
  ]);

  const drop1Geo = buildSphere(DROP1_R, 12, 18, DROP1_YSCALE);
  const drop1Mesh = uploadMesh(drop1Geo, [
    { loc: 0, size: 3, data: drop1Geo.positions },
    { loc: 1, size: 3, data: drop1Geo.normals },
    { loc: 2, size: 2, data: drop1Geo.uvs },
  ]);

  const drop2Geo = buildSphere(DROP2_R, 12, 18, DROP2_YSCALE);
  const drop2Mesh = uploadMesh(drop2Geo, [
    { loc: 0, size: 3, data: drop2Geo.positions },
    { loc: 1, size: 3, data: drop2Geo.normals },
    { loc: 2, size: 2, data: drop2Geo.uvs },
  ]);

  const glassGeo = buildCylinder(GLASS_R, GLASS_H, 48);
  const glassMesh = uploadMesh(glassGeo, [
    { loc: 0, size: 3, data: glassGeo.positions },
    { loc: 1, size: 3, data: glassGeo.normals },
  ]);

  const capGeo = buildCylinder(CAP_R, CAP_H, 40, { caps: true });
  const capTop = uploadMesh(capGeo, [
    { loc: 0, size: 3, data: capGeo.positions },
    { loc: 1, size: 3, data: capGeo.normals },
  ]);
  const capBottom = capTop;

  const knobGeo = buildCylinder(KNOB_R, KNOB_H, 24, { caps: true });
  const knobTop = uploadMesh(knobGeo, [
    { loc: 0, size: 3, data: knobGeo.positions },
    { loc: 1, size: 3, data: knobGeo.normals },
  ]);

  const seamGeo = buildCylinder(SEAM_R, 0.018, 48);
  const seamMesh = uploadMesh(seamGeo, [
    { loc: 0, size: 3, data: seamGeo.positions },
    { loc: 1, size: 3, data: seamGeo.normals },
  ]);

  const halfTopGeo = buildHalf(GLASS_R, CRACK_Y, true, 48, GLASS_H / 2);
  const halfTopMesh = uploadMesh(halfTopGeo, [
    { loc: 0, size: 3, data: halfTopGeo.positions },
    { loc: 1, size: 3, data: halfTopGeo.normals },
  ]);

  const halfBottomGeo = buildHalf(GLASS_R, CRACK_Y, false, 48, -GLASS_H / 2);
  const halfBottomMesh = uploadMesh(halfBottomGeo, [
    { loc: 0, size: 3, data: halfBottomGeo.positions },
    { loc: 1, size: 3, data: halfBottomGeo.normals },
  ]);

  // ---- textures ---------------------------------------------------------

  // matrix rain on a small canvas, uploaded every frame
  const glyphCols = 48;
  const glyphRows = 72;
  const glyphCell = 8;
  const glyphCanvas = document.createElement('canvas');
  glyphCanvas.width = glyphCols * glyphCell;
  glyphCanvas.height = glyphRows * glyphCell;
  const glyphCtx = glyphCanvas.getContext('2d');
  if (!glyphCtx) throw new Error('2D canvas not supported');
  glyphCtx.fillStyle = '#000000';
  glyphCtx.fillRect(0, 0, glyphCanvas.width, glyphCanvas.height);
  glyphCtx.font = 'bold 9px monospace';
  glyphCtx.textAlign = 'center';
  glyphCtx.textBaseline = 'top';
  const drops = new Float32Array(glyphCols);
  for (let i = 0; i < glyphCols; i++) drops[i] = (Math.random() * glyphRows) | 0;
  const glyphTex = canvasTexture(glyphCanvas);

  const advanceGlyphs = () => {
    glyphCtx.fillStyle = 'rgba(0, 0, 0, 0.10)';
    glyphCtx.fillRect(0, 0, glyphCanvas.width, glyphCanvas.height);
    glyphCtx.fillStyle = '#ffffff';
    for (let i = 0; i < glyphCols; i++) {
      if (Math.random() < 0.45) drops[i] += Math.random() < 0.18 ? 2 : 1;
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

  // ---- interaction state ------------------------------------------------

  // canister rests tilted 33 degrees, slowly spinning about its own axis
  const IDLE_TILT = (33 * Math.PI) / 180;
  const IDLE_AXIAL = 0.45; // rad/s

  const spinQuat: Quat = [0, 0, 0, 1];
  quatFromAxisAngle(spinQuat, [1, 0, 0], IDLE_TILT);
  const omega: Vec3 = [0, 0, 0];
  const bob: Vec3 = [0, 0, 0];
  const shakeP: Vec3 = [0, 0, 0];
  const shakeR: Vec3 = [0, 0, 0];
  const camPos: Vec3 = [0, CAM_Y, CAM_Z];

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

  // liquid blob state (canister-local, zero-g drift)
  const tiltVec: Vec3 = [0, 0, 0];
  const tiltVel: Vec3 = [0, 0, 0];
  const blobOffset: Vec3 = [0, 0.02, 0];
  const blobOffVel: Vec3 = [0, 0, 0];
  const drop1Pos: Vec3 = [0.15, 0.12, 0.06];
  const drop1Vel: Vec3 = [0, 0, 0];
  const drop2Pos: Vec3 = [-0.13, -0.14, -0.09];
  const drop2Vel: Vec3 = [0, 0, 0];
  const tmpV2: Vec3 = [0, 0, 0];
  const conjQ: Quat = [0, 0, 0, 1];
  const crackWorld: Vec3 = [0, CRACK_Y, 0];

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
  const sloshM = new Float32Array(16);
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

    // slow idle rotation about the canister's own long axis (local Y)
    quatFromAxisAngle(tmpQ, [0, 1, 0], IDLE_AXIAL * dt);
    const nextAxial: Quat = [0, 0, 0, 1];
    quatMultiply(nextAxial, spinQuat, tmpQ);
    spinQuat[0] = nextAxial[0];
    spinQuat[1] = nextAxial[1];
    spinQuat[2] = nextAxial[2];
    spinQuat[3] = nextAxial[3];
    quatNormalize(spinQuat);

    bob[1] = broken ? 0 : Math.sin(t * 0.7) * 0.07;

    // zero-g lava-lamp liquid: blobs float and drift lazily inside the
    // glass, only sluggishly following the canister's spin (viscous lag)
    if (!broken) {
      conjQ[0] = -spinQuat[0];
      conjQ[1] = -spinQuat[1];
      conjQ[2] = -spinQuat[2];
      conjQ[3] = spinQuat[3];
      quatRotateVector(tmpV2, conjQ, omega);

      // main blob: lazy tilt chasing the spin direction with heavy lag
      const tiltSpring = 2.6;
      const tiltDamp = 2.2;
      tiltVel[0] += (tmpV2[0] * 0.22 - tiltVec[0]) * tiltSpring * dt;
      tiltVel[1] += (tmpV2[1] * 0.22 - tiltVec[1]) * tiltSpring * dt;
      tiltVel[2] += (tmpV2[2] * 0.22 - tiltVec[2]) * tiltSpring * dt;
      const td = Math.exp(-tiltDamp * dt);
      tiltVel[0] *= td;
      tiltVel[1] *= td;
      tiltVel[2] *= td;
      tiltVec[0] += tiltVel[0] * dt;
      tiltVec[1] += tiltVel[1] * dt;
      tiltVec[2] += tiltVel[2] * dt;
      const tm = Math.hypot(tiltVec[0], tiltVec[1], tiltVec[2]);
      if (tm > 0.34) {
        tiltVec[0] = (tiltVec[0] / tm) * 0.34;
        tiltVec[1] = (tiltVec[1] / tm) * 0.34;
        tiltVec[2] = (tiltVec[2] / tm) * 0.34;
      }

      // main blob: slow wander + spin lag
      const dtx = Math.sin(t * 0.6 + 2.0) * 0.05 + tmpV2[0] * 0.05;
      const dty = Math.cos(t * 0.75) * 0.05 + tmpV2[1] * 0.04;
      const dtz = Math.sin(t * 0.5 + 4.0) * 0.05 + tmpV2[2] * 0.05;
      blobOffVel[0] += (dtx - blobOffset[0]) * 3.2 * dt;
      blobOffVel[1] += (dty - blobOffset[1]) * 3.2 * dt;
      blobOffVel[2] += (dtz - blobOffset[2]) * 3.2 * dt;
      const bd = Math.exp(-2.4 * dt);
      blobOffVel[0] *= bd;
      blobOffVel[1] *= bd;
      blobOffVel[2] *= bd;
      blobOffset[0] += blobOffVel[0] * dt;
      blobOffset[1] += blobOffVel[1] * dt;
      blobOffset[2] += blobOffVel[2] * dt;
      const om = Math.hypot(blobOffset[0], blobOffset[1], blobOffset[2]);
      if (om > 0.045) {
        blobOffset[0] = (blobOffset[0] / om) * 0.045;
        blobOffset[1] = (blobOffset[1] / om) * 0.045;
        blobOffset[2] = (blobOffset[2] / om) * 0.045;
      }

      // droplet 1: independent wander + spin lag
      const d1x = Math.sin(t * 0.55 + 1.2) * 0.14 + tmpV2[0] * 0.06;
      const d1y = Math.cos(t * 0.42 + 3.1) * 0.12 + tmpV2[1] * 0.05;
      const d1z = Math.sin(t * 0.63 + 5.0) * 0.13 + tmpV2[2] * 0.06;
      drop1Vel[0] += (d1x - drop1Pos[0]) * 2.4 * dt;
      drop1Vel[1] += (d1y - drop1Pos[1]) * 2.4 * dt;
      drop1Vel[2] += (d1z - drop1Pos[2]) * 2.4 * dt;
      const dd1 = Math.exp(-1.9 * dt);
      drop1Vel[0] *= dd1;
      drop1Vel[1] *= dd1;
      drop1Vel[2] *= dd1;
      drop1Pos[0] += drop1Vel[0] * dt;
      drop1Pos[1] += drop1Vel[1] * dt;
      drop1Pos[2] += drop1Vel[2] * dt;
      const d1m = Math.hypot(drop1Pos[0], drop1Pos[1], drop1Pos[2]);
      if (d1m > 0.2) {
        drop1Pos[0] = (drop1Pos[0] / d1m) * 0.2;
        drop1Pos[1] = (drop1Pos[1] / d1m) * 0.2;
        drop1Pos[2] = (drop1Pos[2] / d1m) * 0.2;
      }

      // droplet 2: independent wander + spin lag
      const d2x = Math.sin(t * 0.47 + 4.4) * 0.13 + tmpV2[0] * 0.06;
      const d2y = Math.cos(t * 0.58 + 1.7) * 0.12 + tmpV2[1] * 0.05;
      const d2z = Math.sin(t * 0.71 + 2.2) * 0.13 + tmpV2[2] * 0.06;
      drop2Vel[0] += (d2x - drop2Pos[0]) * 2.4 * dt;
      drop2Vel[1] += (d2y - drop2Pos[1]) * 2.4 * dt;
      drop2Vel[2] += (d2z - drop2Pos[2]) * 2.4 * dt;
      const dd2 = Math.exp(-1.9 * dt);
      drop2Vel[0] *= dd2;
      drop2Vel[1] *= dd2;
      drop2Vel[2] *= dd2;
      drop2Pos[0] += drop2Vel[0] * dt;
      drop2Pos[1] += drop2Vel[1] * dt;
      drop2Pos[2] += drop2Vel[2] * dt;
      const d2m = Math.hypot(drop2Pos[0], drop2Pos[1], drop2Pos[2]);
      if (d2m > 0.2) {
        drop2Pos[0] = (drop2Pos[0] / d2m) * 0.2;
        drop2Pos[1] = (drop2Pos[1] / d2m) * 0.2;
        drop2Pos[2] = (drop2Pos[2] / d2m) * 0.2;
      }

      agitation = Math.min(
        1.2,
        1.5 *
          (Math.hypot(blobOffVel[0], blobOffVel[1], blobOffVel[2]) + tm * 0.5) +
          0.1 * Math.hypot(omega[0], omega[1], omega[2]),
      );
    } else {
      agitation = Math.max(0, agitation - dt * 4);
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
        // freeze the crack's world position for the spill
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

    scroll += dt * 0.006;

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

  const drawSolidMesh = (
    mesh: GpuMesh,
    offset: Vec3,
    rotation: Vec3 | null,
    base: Vec3,
    emissive: Vec3,
    spec: number,
    shininess: number,
    opacity: number,
  ) => {
    if (rotation) {
      mat4Translation(tmpA, offset);
      mat4FromEuler(tmpB, rotation[0], rotation[1], rotation[2]);
      mat4Multiply(tmpA, tmpA, tmpB);
    } else {
      mat4Translation(tmpA, offset);
    }
    mat4Multiply(objM, world, tmpA);
    gl.uniformMatrix4fv(uSolid.uMVP, false, mat4Multiply(mvp, viewProj, objM));
    gl.uniformMatrix4fv(uSolid.uModel, false, objM);
    gl.uniform3fv(uSolid.uBaseColor, base);
    gl.uniform3fv(uSolid.uEmissive, emissive);
    gl.uniform1f(uSolid.uSpecStrength, spec);
    gl.uniform1f(uSolid.uShininess, shininess);
    gl.uniform1f(uSolid.uOpacity, opacity);
    gl.bindVertexArray(mesh.vao);
    gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0);
  };

  const render = (t: number) => {
    const w = canvas.width;
    const h = canvas.height;
    gl.viewport(0, 0, w, h);

    // crack flash via clear color
    let cr = 0.008, cg = 0.016, cb = 0.016;
    if (broken) {
      const f = Math.min(1, Math.exp(-breakT * 28)) * 0.35;
      cr += f * 0.29;
      cg += f * 0.98;
      cb += f * 0.6;
    }
    gl.clearColor(cr, cg, cb, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    mat4Perspective(proj, FOV, w / h, 0.1, 50);

    camPos[0] = 0;
    camPos[1] = CAM_Y;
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
      // main blob tilt: lazy viscous response to spin + organic wobble
      const tm = Math.hypot(tiltVec[0], tiltVec[1], tiltVec[2]);
      if (tm < 0.001) {
        mat4Translation(sloshM, [0, 0, 0]);
      } else {
        quatFromAxisAngle(tmpQ, [tiltVec[0] / tm, tiltVec[1] / tm, tiltVec[2] / tm], tm);
        mat4FromQuat(sloshM, tmpQ);
      }
      const wx = Math.sin(t * 0.9 + 1.0) * 0.07;
      const wz = Math.cos(t * 0.7 + 2.5) * 0.07;
      const wAngle = Math.hypot(wx, wz);
      if (wAngle > 0.0001) {
        quatFromAxisAngle(tmpQ, [wx / wAngle, 0, wz / wAngle], wAngle);
        mat4FromQuat(tmpB, tmpQ);
        mat4Multiply(sloshM, sloshM, tmpB);
      }

      gl.useProgram(liquidP);
      gl.uniform1f(uLiquid.uTime, t);
      gl.uniform1f(uLiquid.uScroll, scroll);
      gl.uniform1f(uLiquid.uAgitation, agitation);
      gl.uniform3fv(uLiquid.uLightDir, LIGHT_DIR);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, glyphTex);
      gl.uniform1i(uLiquid.uTex, 0);

      const drawLiquidMesh = (mesh: GpuMesh, offset: Vec3, rotM: Float32Array) => {
        mat4Translation(tmpB, offset);
        mat4Multiply(tmpA, rotM, tmpB);
        mat4Multiply(objM, world, tmpA);
        gl.uniformMatrix4fv(uLiquid.uMVP, false, mat4Multiply(mvp, viewProj, objM));
        gl.uniformMatrix4fv(uLiquid.uModel, false, objM);
        gl.bindVertexArray(mesh.vao);
        gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0);
      };

      drawLiquidMesh(blobMesh, blobOffset, sloshM);

      // droplet 1: slow tumble + wander
      quatFromAxisAngle(tmpQ, DROP1_AXIS, t * 0.45);
      mat4FromQuat(sloshM, tmpQ);
      drawLiquidMesh(drop1Mesh, drop1Pos, sloshM);

      // droplet 2: slow tumble + wander (opposite sense)
      quatFromAxisAngle(tmpQ, DROP2_AXIS, t * 0.6);
      mat4FromQuat(sloshM, tmpQ);
      drawLiquidMesh(drop2Mesh, drop2Pos, sloshM);
    }

    gl.useProgram(solidP);
    gl.uniform3fv(uSolid.uLightDir, LIGHT_DIR);
    gl.uniform3fv(uSolid.uCamPos, camPos);

    drawSolidMesh(seamMesh, [0, SEAM_Y, 0], null, NONE, SEAM_GREEN, 0, 1, 1);
    drawSolidMesh(seamMesh, [0, -SEAM_Y, 0], null, NONE, SEAM_GREEN, 0, 1, 1);
    drawSolidMesh(capTop, [0, CAP_Y, 0], null, METAL, NONE, 0.7, 40, 1);
    drawSolidMesh(knobTop, [0, KNOB_Y, 0], null, METAL_DARK, NONE, 0.5, 30, 1);
    drawSolidMesh(capBottom, [0, -CAP_Y, 0], null, METAL, NONE, 0.7, 40, 1);
    drawSolidMesh(knobTop, [0, -KNOB_Y, 0], null, METAL_DARK, NONE, 0.5, 30, 1);

    // ---- broken halves (semi-transparent shards) ----
    if (broken) {
      const k = easeOut(breakT / 0.25);
      const opacity = 0.62 * (1 - k * 0.75);
      gl.enable(gl.BLEND);

      drawSolidMesh(
        halfTopMesh,
        [0, 0.34 * k, 0],
        [0.22 * k, 0.3 * k, 0.18 * k],
        METAL,
        NONE,
        0.4,
        20,
        opacity,
      );
      drawSolidMesh(
        halfBottomMesh,
        [0, -0.3 * k, 0],
        [-0.18 * k, -0.26 * k, -0.14 * k],
        METAL,
        NONE,
        0.4,
        20,
        opacity,
      );
      // half caps
      drawSolidMesh(capTop, [0, 0.34 * k + CAP_Y, 0], null, METAL, NONE, 0.7, 40, opacity);
      drawSolidMesh(knobTop, [0, 0.34 * k + KNOB_Y, 0], null, METAL_DARK, NONE, 0.5, 30, opacity);
      drawSolidMesh(capBottom, [0, -0.3 * k - CAP_Y, 0], null, METAL, NONE, 0.7, 40, opacity);
      drawSolidMesh(knobTop, [0, -0.3 * k - KNOB_Y, 0], null, METAL_DARK, NONE, 0.5, 30, opacity);

      gl.disable(gl.BLEND);
    }

    // ---- transparent pass ----
    if (!broken) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);

      gl.useProgram(glassP);
      gl.uniformMatrix4fv(uGlass.uMVP, false, mat4Multiply(mvp, viewProj, world));
      gl.uniformMatrix4fv(uGlass.uModel, false, world);
      gl.uniform3fv(uGlass.uCamPos, camPos);
      gl.uniform1f(uGlass.uOpacity, 0.4);
      gl.bindVertexArray(glassMesh.vao);
      gl.drawElements(gl.TRIANGLES, glassMesh.count, gl.UNSIGNED_SHORT, 0);

      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }

    if (broken && spillOpacity > 0) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);

      gl.useProgram(spillP);
      gl.uniformMatrix4fv(uSpill.uMVP, false, viewProj);
      gl.uniform1f(uSpill.uOpacity, spillOpacity);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, qrTex);
      gl.uniform1i(uSpill.uTex, 0);
      gl.bindVertexArray(spillVao);
      gl.drawElementsInstanced(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0, SPILL_COUNT);

      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }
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
    },
  };
}
