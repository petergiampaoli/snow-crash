import {
  mat4FromEuler,
  mat4FromQuat,
  mat4LookAt,
  mat4Multiply,
  mat4Perspective,
  mat4Translation,
  quatFromAxisAngle,
  quatFromEuler,
  quatMultiply,
  quatNormalize,
  quatRotateVector,
  type Quat,
  type Vec3,
} from '../gl/math';
import { buildBeveledBox, buildCylinder, buildLatheHalf, type MeshData } from '../gl/geometry';
import { CRACK_Y } from './profileData';
import {
  FULL_FRAG,
  FULL_VERT,
  GLASS_FRAG,
  GLASS_VERT,
  LIQUID_FRAG,
  LIQUID_VERT,
  SHADOW_FRAG,
  SHADOW_VERT,
  SKIN_FRAG,
  SKIN_VERT,
  SOLID_FRAG,
  SOLID_VERT,
  SPILL_FRAG,
  SPILL_VERT,
} from '../gl/shaders';
import { makeTileCanvas } from '../qr/tiles';
import { HOLD_BREAK_SECONDS } from '../state';
import referenceImageUrl from '../assets/canister.png';
import type { CanisterVariant } from '../probe/variant';

// The reference is a layered industrial canister, not a symmetric capsule:
// straight glass chamber, wide top/bottom housings, a small top block, and
// bright green virus goop visible through the glass.
const GLASS_W = 1.08;
const GLASS_H = 2.15;
const GOOP_W = 0.84;
const GOOP_H = 1.48;
const GOOP_Y = -0.15;
const SPILL_COUNT = 64;

const CAM_Y = -0.04;
const CAM_Z = 6.35;
const FOV = (40 * Math.PI) / 180;
const IDLE_AXIAL = 0.06;
const DEFAULT_TILT = (15 * Math.PI) / 180;
const RETURN_SPEED = 5.5;
const PIXEL_MIN_W = 256;

const GLINT_DIR: Vec3 = [0.55, 0.5, 0.15];
const METAL_DARK: Vec3 = [0.045, 0.085, 0.075];
const METAL: Vec3 = [0.09, 0.15, 0.13];
const METAL_LIGHT: Vec3 = [0.16, 0.25, 0.21];
const GREEN_EDGE: Vec3 = [0.02, 0.58, 0.18];
const GREEN_LIGHT: Vec3 = [0.04, 0.95, 0.26];
const BLACK: Vec3 = [0.004, 0.008, 0.008];
const NONE: Vec3 = [0, 0, 0];

function hexColor(hex: string): Vec3 {
  const clean = hex.replace('#', '').padEnd(6, '0').slice(0, 6);
  return [
    parseInt(clean.slice(0, 2), 16) / 255,
    parseInt(clean.slice(2, 4), 16) / 255,
    parseInt(clean.slice(4, 6), 16) / 255,
  ];
}

function mixColor(a: Vec3, b: Vec3, amount: number): Vec3 {
  return [
    a[0] + (b[0] - a[0]) * amount,
    a[1] + (b[1] - a[1]) * amount,
    a[2] + (b[2] - a[2]) * amount,
  ];
}

const GLYPHS =
  'アイウエオカキクケコサシスセソタチツテトナニヌネノ0123456789ABCDEFXZ<>=+*#$%&';

interface GpuMesh {
  vao: WebGLVertexArrayObject;
  count: number;
}

interface CanisterPart {
  mesh: GpuMesh;
  offset: Vec3;
  base: Vec3;
  emissive: Vec3;
  spec: number;
  shininess: number;
  opacity: number;
}

export interface CanisterApp {
  setSettings: (next: CanisterSettings) => void;
  dispose: () => void;
}

export interface CanisterSettings {
  holdSensitivity: number;
  orbitSensitivity: number;
  width: number;
  height: number;
  length: number;
  exteriorColor: string;
  interiorColor: string;
  lightColor: string;
  glassShape: 'round' | 'square' | 'triangle' | 'hex';
}

export function createCanisterApp(
  canvas: HTMLCanvasElement,
  onBreak: () => void,
  initialSettings: CanisterSettings,
  variant: CanisterVariant,
): CanisterApp {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false });
  if (!gl) throw new Error('WebGL2 is not supported by this browser');

  const buffers: WebGLBuffer[] = [];
  const vaos: WebGLVertexArrayObject[] = [];
  const programs: WebGLProgram[] = [];
  const textures: WebGLTexture[] = [];
  let referenceTex: WebGLTexture | null = null;
  let fbo: WebGLFramebuffer | null = null;
  let fboTex: WebGLTexture | null = null;
  let fboDepth: WebGLRenderbuffer | null = null;
  let fboW = 0;
  let fboH = 0;

  const compileShader = (type: number, src: string): WebGLShader => {
    const shader = gl.createShader(type);
    if (!shader) throw new Error('Failed to create shader');
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(shader) ?? 'Shader compile failed');
    }
    return shader;
  };

  const createProgram = (vsSrc: string, fsSrc: string): WebGLProgram => {
    const program = gl.createProgram();
    if (!program) throw new Error('Failed to create program');
    const vs = compileShader(gl.VERTEX_SHADER, vsSrc);
    const fs = compileShader(gl.FRAGMENT_SHADER, fsSrc);
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program) ?? 'Program link failed');
    }
    programs.push(program);
    return program;
  };

  const createBuffer = (
    data: Float32Array<ArrayBuffer> | Uint16Array<ArrayBuffer>,
    usage: number = gl.STATIC_DRAW,
  ): WebGLBuffer => {
    const buffer = gl.createBuffer();
    if (!buffer) throw new Error('Failed to create buffer');
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, usage);
    buffers.push(buffer);
    return buffer;
  };

  const getUniforms = (
    program: WebGLProgram,
    names: string[],
  ): Record<string, WebGLUniformLocation | null> => {
    const uniforms: Record<string, WebGLUniformLocation | null> = {};
    for (const name of names) uniforms[name] = gl.getUniformLocation(program, name);
    return uniforms;
  };

  const uploadMesh = (
    mesh: MeshData,
    layout: { loc: number; size: number; data: Float32Array<ArrayBuffer> }[],
  ): GpuMesh => {
    const vao = gl.createVertexArray();
    if (!vao) throw new Error('Failed to create VAO');
    gl.bindVertexArray(vao);
    for (const attribute of layout) {
      createBuffer(attribute.data);
      gl.enableVertexAttribArray(attribute.loc);
      gl.vertexAttribPointer(attribute.loc, attribute.size, gl.FLOAT, false, 0, 0);
    }
    const indexBuffer = gl.createBuffer();
    if (!indexBuffer) throw new Error('Failed to create index buffer');
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
    buffers.push(indexBuffer);
    gl.bindVertexArray(null);
    vaos.push(vao);
    return { vao, count: mesh.indices.length };
  };

  const canvasTexture = (source: HTMLCanvasElement, filter: number = gl.LINEAR): WebGLTexture => {
    const texture = gl.createTexture();
    if (!texture) throw new Error('Failed to create texture');
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    textures.push(texture);
    return texture;
  };

  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  gl.disable(gl.CULL_FACE);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);

  const solidP = createProgram(SOLID_VERT, SOLID_FRAG);
  const uSolid = getUniforms(solidP, [
    'uMVP', 'uModel', 'uLightDir', 'uCamPos', 'uBaseColor', 'uEmissive',
    'uSpecStrength', 'uShininess', 'uOpacity',
  ]);
  const liquidP = createProgram(LIQUID_VERT, LIQUID_FRAG);
  const uLiquid = getUniforms(liquidP, [
    'uMVP', 'uModel', 'uTime', 'uScroll', 'uAgitation', 'uCamPos', 'uTex',
    'uBodyColor', 'uGlowColor',
  ]);
  const glassP = createProgram(GLASS_VERT, GLASS_FRAG);
  const uGlass = getUniforms(glassP, [
    'uMVP', 'uModel', 'uCamPos', 'uLightDir', 'uGlassColor', 'uRimColor', 'uOpacity',
  ]);
  const spillP = createProgram(SPILL_VERT, SPILL_FRAG);
  const uSpill = getUniforms(spillP, ['uMVP', 'uTex', 'uOpacity']);
  const fullP = createProgram(FULL_VERT, FULL_FRAG);
  const uFull = getUniforms(fullP, ['uTex']);
  const shadowP = createProgram(SHADOW_VERT, SHADOW_FRAG);
  const uShadow = getUniforms(shadowP, ['uMVP', 'uScale', 'uAlpha']);
  const skinP = createProgram(SKIN_VERT, SKIN_FRAG);
  const uSkin = getUniforms(skinP, ['uMVP', 'uTex', 'uTint', 'uOpacity']);

  const solidBox = (w: number, h: number, d: number, bevel: number): GpuMesh => {
    const data = buildBeveledBox(w, h, d, bevel);
    return uploadMesh(data, [
      { loc: 0, size: 3, data: data.positions },
      { loc: 1, size: 3, data: data.normals },
    ]);
  };

  const cylinder = (radius: number, height: number, segments = 16): GpuMesh => {
    const data = buildCylinder(radius, height, segments, { caps: true });
    return uploadMesh(data, [
      { loc: 0, size: 3, data: data.positions },
      { loc: 1, size: 3, data: data.normals },
      { loc: 2, size: 2, data: data.uvs },
    ]);
  };

  const solidCylinder = (radius: number, height: number, segments = 16): GpuMesh => {
    const data = buildCylinder(radius, height, segments, { caps: true });
    return uploadMesh(data, [
      { loc: 0, size: 3, data: data.positions },
      { loc: 1, size: 3, data: data.normals },
    ]);
  };

  const shapeSegments = initialSettings.glassShape === 'round'
    ? variant.segmentCount
    : initialSettings.glassShape === 'square'
      ? 4
      : initialSettings.glassShape === 'triangle'
        ? 3
        : 6;
  const segments = shapeSegments;
  const chamberRadius = (GLASS_W / 2) * variant.chamberScale;
  const goopRadius = (GOOP_W / 2) * variant.chamberScale;
  const goopHeight = GOOP_H * variant.goopFill;
  const goopCenterY = GOOP_Y - GOOP_H / 2 + goopHeight / 2;

  // Main cylindrical glass chamber and opaque goop volume.
  const glassMesh = solidCylinder(chamberRadius, GLASS_H, segments);
  const goopMesh = cylinder(goopRadius, goopHeight, segments);
  const goopTopMesh = cylinder(goopRadius * 1.02, 0.16, segments);
  const dripLongMesh = cylinder(0.07, 0.72 * variant.dripScale, Math.max(8, segments - 4));
  const dripLeftMesh = cylinder(0.09, 0.48 * variant.dripScale, Math.max(8, segments - 4));
  const dripRightMesh = cylinder(0.055, 0.34 * variant.dripScale, Math.max(8, segments - 4));
  const dripThinMesh = cylinder(0.04, 0.42 * variant.dripScale, Math.max(8, segments - 6));

  // Layered industrial housing matching the reference silhouette.
  const topBandMesh = solidCylinder(0.84 * variant.capScale, 0.15, segments);
  const topCapMesh = solidCylinder(0.92 * variant.capScale, 0.34, segments);
  const topCapInsetMesh = solidCylinder(0.835 * variant.capScale, 0.1, segments);
  const topBlockMesh = solidCylinder(0.39 * variant.capScale, 0.25, Math.max(8, segments - 4));
  const bottomBandMesh = solidCylinder(0.81 * variant.capScale, 0.13, segments);
  const bottomCapMesh = solidCylinder(0.9 * variant.capScale, 0.34, segments);
  const bottomFootMesh = solidCylinder(0.75 * variant.capScale, 0.14, segments);
  const rimMesh = solidCylinder(0.56 * variant.chamberScale, 0.045, segments);
  const panelMesh = solidBox(0.38, 0.105, 0.025, 0.008);
  const panelDarkMesh = solidBox(0.46, 0.15, 0.03, 0.012);
  const screwMesh = solidBox(0.055, 0.055, 0.025, 0.008);
  const sparkMesh = solidBox(0.028, 0.028, 0.028, 0.004);

  const topHalfData = buildLatheHalf(
    [[1.75, 0], [1.68, 0.42], [1.52, 0.62], [1.15, 0.78], [0.98, 0.52], [-0.15, 0.52]],
    CRACK_Y,
    true,
  );
  const bottomHalfData = buildLatheHalf(
    [[-0.15, 0.52], [-1.12, 0.52], [-1.42, 0.76], [-1.62, 0.68], [-1.7, 0]],
    CRACK_Y,
    false,
  );
  const halfTopMesh = uploadMesh(topHalfData, [
    { loc: 0, size: 3, data: topHalfData.positions },
    { loc: 1, size: 3, data: topHalfData.normals },
  ]);
  const halfBottomMesh = uploadMesh(bottomHalfData, [
    { loc: 0, size: 3, data: bottomHalfData.positions },
    { loc: 1, size: 3, data: bottomHalfData.normals },
  ]);

  // A soft floor shadow, rendered as a transparent quad.
  const shadowData: MeshData = {
    positions: new Float32Array([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1]),
    normals: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]),
    uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
    indices: new Uint16Array([0, 1, 2, 0, 2, 3]),
  };
  const shadowMesh = uploadMesh(shadowData, [
    { loc: 0, size: 3, data: shadowData.positions },
    { loc: 1, size: 2, data: shadowData.uvs },
  ]);

  // The artwork is a cylindrical skin: the front half maps left-to-right,
  // and the back half receives the same texture mirrored. The model beneath
  // supplies the real cylindrical depth and orbitable side surfaces.
  const skinData = buildCylinder(0.94 * variant.capScale, 3.42, Math.max(32, segments * 4), { caps: true });
  const skinMesh = uploadMesh(skinData, [
    { loc: 0, size: 3, data: skinData.positions },
    { loc: 1, size: 2, data: skinData.uvs },
  ]);
  const skinImage = new Image();
  skinImage.onload = () => {
    const front = document.createElement('canvas');
    front.width = 512;
    front.height = 704;
    const ctx = front.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    // Crop to the authored canister bounds before wrapping. This makes the
    // reference fill the cylindrical structure instead of shrinking inside
    // the original square canvas.
    ctx.drawImage(skinImage, 300, 180, 424, 704, 0, 0, 512, 704);
    const pixels = ctx.getImageData(0, 0, 512, 704);
    const data = pixels.data;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const luminance = (r * 0.299 + g * 0.587 + b * 0.114) / 255;
      // Remove the near-black reference background while retaining dark
      // metal, green glow, and the pixel shadow around the foot.
      data[i + 3] = Math.round(Math.max(0, Math.min(1, (luminance - 0.018) / 0.075)) * 255);
    }
    ctx.putImageData(pixels, 0, 0);

    // One continuous atlas: front artwork followed by its exact horizontal
    // mirror. Both wrap junctions share identical pixels, eliminating the
    // visible seam that two independently sampled halves can create.
    const atlas = document.createElement('canvas');
    atlas.width = 1024;
    atlas.height = 704;
    const atlasCtx = atlas.getContext('2d');
    if (!atlasCtx) return;
    atlasCtx.imageSmoothingEnabled = false;
    atlasCtx.drawImage(front, 0, 0);
    atlasCtx.save();
    atlasCtx.translate(1024, 0);
    atlasCtx.scale(-1, 1);
    atlasCtx.drawImage(front, 0, 0);
    atlasCtx.restore();
    referenceTex = canvasTexture(atlas, gl.NEAREST);
  };
  skinImage.src = referenceImageUrl;

  const metalParts: CanisterPart[] = [
    { mesh: topBandMesh, offset: [0, 1.08, 0], base: METAL_DARK, emissive: [0.0, 0.08, 0.018], spec: 0.55, shininess: 28, opacity: 1 },
    { mesh: topCapMesh, offset: [0, 1.28, 0], base: METAL, emissive: [0.004, 0.025, 0.008], spec: 0.75, shininess: 34, opacity: 1 },
    { mesh: topCapInsetMesh, offset: [0, 1.47, 0], base: METAL_DARK, emissive: [0.0, 0.02, 0.006], spec: 0.5, shininess: 30, opacity: 1 },
    { mesh: topBlockMesh, offset: [0, 1.66, 0], base: METAL_LIGHT, emissive: [0.0, 0.035, 0.012], spec: 0.7, shininess: 36, opacity: 1 },
    { mesh: bottomBandMesh, offset: [0, -1.13, 0], base: METAL_DARK, emissive: [0.0, 0.08, 0.018], spec: 0.55, shininess: 28, opacity: 1 },
    { mesh: bottomCapMesh, offset: [0, -1.37, 0], base: METAL, emissive: [0.004, 0.025, 0.008], spec: 0.75, shininess: 34, opacity: 1 },
    { mesh: bottomFootMesh, offset: [0, -1.61, 0], base: METAL_DARK, emissive: [0.0, 0.025, 0.01], spec: 0.5, shininess: 28, opacity: 1 },
    { mesh: rimMesh, offset: [0, 0.99, 0], base: BLACK, emissive: GREEN_LIGHT, spec: 0.1, shininess: 10, opacity: 1 },
    { mesh: rimMesh, offset: [0, -1.14, 0], base: BLACK, emissive: GREEN_LIGHT, spec: 0.1, shininess: 10, opacity: 1 },
  ];

  // Matrix texture for the green goop.
  const glyphCanvas = document.createElement('canvas');
  glyphCanvas.width = 384;
  glyphCanvas.height = 576;
  const glyphCtx = glyphCanvas.getContext('2d');
  if (!glyphCtx) throw new Error('2D canvas not supported');
  glyphCtx.fillStyle = '#000000';
  glyphCtx.fillRect(0, 0, glyphCanvas.width, glyphCanvas.height);
  glyphCtx.font = 'bold 9px monospace';
  glyphCtx.textAlign = 'center';
  glyphCtx.textBaseline = 'top';
  const glyphDrops = new Float32Array(48);
  for (let i = 0; i < glyphDrops.length; i++) glyphDrops[i] = (Math.random() * 72) | 0;
  const glyphTex = canvasTexture(glyphCanvas);
  const advanceGlyphs = () => {
    glyphCtx.fillStyle = 'rgba(0, 0, 0, 0.045)';
    glyphCtx.fillRect(0, 0, glyphCanvas.width, glyphCanvas.height);
    glyphCtx.fillStyle = '#ffffff';
    for (let i = 0; i < glyphDrops.length; i++) {
      if (Math.random() < 0.3) glyphDrops[i] += Math.random() < 0.12 ? 2 : 1;
      if (glyphDrops[i] * 8 > glyphCanvas.height + 32) glyphDrops[i] = -4;
      glyphCtx.fillText(GLYPHS[(Math.random() * GLYPHS.length) | 0], i * 8 + 4, glyphDrops[i] * 8);
    }
    gl.bindTexture(gl.TEXTURE_2D, glyphTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, glyphCanvas);
  };

  const qrTex = canvasTexture(makeTileCanvas(96));

  // QR spill instancing.
  const spillData = new Float32Array(SPILL_COUNT * 5);
  const spillBorn = new Float32Array(SPILL_COUNT).fill(-1);
  const spillVel = new Float32Array(SPILL_COUNT * 3);
  const spillSpin = new Float32Array(SPILL_COUNT);
  for (let i = 0; i < SPILL_COUNT; i++) {
    const angle = (i / SPILL_COUNT) * Math.PI * 2 + Math.random() * 0.2;
    const speed = 0.7 + Math.random() * 1.5;
    spillVel[i * 3] = Math.cos(angle) * speed;
    spillVel[i * 3 + 1] = 0.7 + Math.random() * 1.3;
    spillVel[i * 3 + 2] = Math.sin(angle) * speed;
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

  // Fullscreen pixel blit.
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

  const ensureFbo = () => {
    const scale = Math.max(PIXEL_MIN_W / canvas.width, 0.3);
    const width = Math.max(1, Math.floor(canvas.width * scale));
    const height = Math.max(1, Math.floor(canvas.height * scale));
    if (width === fboW && height === fboH && fbo) return;
    if (fboTex) gl.deleteTexture(fboTex);
    if (fboDepth) gl.deleteRenderbuffer(fboDepth);
    if (fbo) gl.deleteFramebuffer(fbo);
    fbo = gl.createFramebuffer();
    fboTex = gl.createTexture();
    fboDepth = gl.createRenderbuffer();
    if (!fbo || !fboTex || !fboDepth) throw new Error('Failed to create pixel framebuffer');
    gl.bindTexture(gl.TEXTURE_2D, fboTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindRenderbuffer(gl.RENDERBUFFER, fboDepth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, width, height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, fboTex, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, fboDepth);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      throw new Error('Pixel framebuffer incomplete');
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    fboW = width;
    fboH = height;
  };

  // ---- interaction / physics -------------------------------------------
  const spinQuat: Quat = [0, 0, 0, 1];
  const baseQuat: Quat = [0, 0, 0, 1];
  const axialQuat: Quat = [0, 0, 0, 1];
  const orbitQuat: Quat = [0, 0, 0, 1];
  const orbitAngles: Vec3 = [0, 0, 0];
  const orbitVelocity: Vec3 = [0, 0, 0];
  const bob: Vec3 = [0, 0, 0];
  const shakeP: Vec3 = [0, 0, 0];
  const shakeR: Vec3 = [0, 0, 0];
  const camPos: Vec3 = [0, CAM_Y, CAM_Z];
  const crackWorld: Vec3 = [0, -0.15, 0];
  const waxOffset: Vec3 = [0, 0, 0];
  const waxRotation: Vec3 = [0, 0, 0];
  const localOmega: Vec3 = [0, 0, 0];
  const inverseSpin: Quat = [0, 0, 0, 1];
  const tmpQ: Quat = [0, 0, 0, 1];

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
  let settings = { ...initialSettings };

  quatFromAxisAngle(baseQuat, [0, 0, 1], DEFAULT_TILT);

  const easeOut = (x: number) => 1 - Math.pow(1 - Math.min(Math.max(x, 0), 1), 3);

  const onDown = (event: PointerEvent) => {
    if (broken || (event.pointerType === 'mouse' && event.button !== 0)) return;
    canvas.setPointerCapture(event.pointerId);
    held = true;
    lastX = event.clientX;
    lastY = event.clientY;
    canvas.style.cursor = 'grabbing';
  };
  const onMove = (event: PointerEvent) => {
    if (!held || broken) return;
    const dx = event.clientX - lastX;
    const dy = event.clientY - lastY;
    lastX = event.clientX;
    lastY = event.clientY;
    const sensitivity = settings.orbitSensitivity;
    // Direct orbit mapping is predictable: horizontal drag yaws, vertical
    // drag pitches, and diagonal motion adds a small roll. No free-running
    // inertia is applied to the object after release.
    orbitAngles[0] += -dy * 0.008 * sensitivity;
    orbitAngles[1] += dx * 0.008 * sensitivity;
    orbitAngles[2] += (dx - dy) * 0.0012 * sensitivity;
    orbitVelocity[0] += -dy * 0.006 * sensitivity;
    orbitVelocity[1] += dx * 0.006 * sensitivity;
    orbitVelocity[2] += (dx - dy) * 0.0008 * sensitivity;
  };
  const onUp = (event: PointerEvent) => {
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    held = false;
    canvas.style.cursor = broken ? 'default' : 'grab';
  };
  const onEnter = () => { if (!broken) canvas.style.cursor = 'grab'; };
  const onLeave = () => { if (!held && !broken) canvas.style.cursor = 'default'; };
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('pointerenter', onEnter);
  canvas.addEventListener('pointerleave', onLeave);

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor((canvas.clientWidth || window.innerWidth) * dpr);
    canvas.height = Math.floor((canvas.clientHeight || window.innerHeight) * dpr);
    fboW = 0;
    fboH = 0;
  };
  resize();
  window.addEventListener('resize', resize);

  const proj = new Float32Array(16);
  const view = new Float32Array(16);
  const viewProj = new Float32Array(16);
  const mvp = new Float32Array(16);
  const world = new Float32Array(16);
  const objM = new Float32Array(16);
  const tmpA = new Float32Array(16);
  const tmpB = new Float32Array(16);
  const liquidLocal = new Float32Array(16);

  const update = (dt: number, time: number) => {
    const returnLerp = 1 - Math.exp(-RETURN_SPEED * dt);
    if (!held) {
      orbitAngles[0] *= 1 - returnLerp;
      orbitAngles[1] *= 1 - returnLerp;
      orbitAngles[2] *= 1 - returnLerp;
    }
    const velocityDamp = Math.exp(-dt * 12);
    orbitVelocity[0] *= velocityDamp;
    orbitVelocity[1] *= velocityDamp;
    orbitVelocity[2] *= velocityDamp;
    const speed = Math.hypot(orbitVelocity[0], orbitVelocity[1], orbitVelocity[2]);

    quatFromEuler(orbitQuat, orbitAngles[0], orbitAngles[1], orbitAngles[2]);
    quatFromAxisAngle(axialQuat, [0, 1, 0], time * IDLE_AXIAL);
    quatMultiply(tmpQ, baseQuat, axialQuat);
    quatMultiply(spinQuat, orbitQuat, tmpQ);
    quatNormalize(spinQuat);
    bob[1] = broken ? 0 : Math.sin(time * 0.7) * 0.045;

    // Viscous hot-wax lag: the goop moves inside the chamber instead of
    // being welded to the shell when the user orbits the model.
    inverseSpin[0] = -spinQuat[0];
    inverseSpin[1] = -spinQuat[1];
    inverseSpin[2] = -spinQuat[2];
    inverseSpin[3] = spinQuat[3];
    quatRotateVector(localOmega, inverseSpin, orbitVelocity);
    const targetX = Math.max(-0.06, Math.min(0.06, localOmega[1] * 0.018));
    const targetZ = Math.max(-0.06, Math.min(0.06, -localOmega[0] * 0.018));
    const waxLerp = Math.min(1, dt * 2.6);
    waxOffset[0] += (targetX - waxOffset[0]) * waxLerp;
    waxOffset[2] += (targetZ - waxOffset[2]) * waxLerp;
    waxOffset[1] += (Math.sin(time * 0.55) * 0.018 - waxOffset[1]) * waxLerp;
    waxRotation[0] += (localOmega[0] * 0.012 - waxRotation[0]) * waxLerp;
    waxRotation[2] += (localOmega[1] * 0.012 - waxRotation[2]) * waxLerp;
    agitation = Math.min(1, 0.04 + speed * 0.18 + pressure * 0.2);

    if (held && !broken) {
      holdTime += dt;
      // The breach remains fixed at 6.66 seconds; the control changes how
      // quickly pressure/shake responds during that hold.
      pressure = Math.min(1, (holdTime / HOLD_BREAK_SECONDS) * settings.holdSensitivity);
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

    const shake = Math.pow(pressure, 2.6) * 0.13;
    shakeP[0] = (Math.sin(time * 131.7) + Math.sin(time * 58.3)) * 0.5 * shake;
    shakeP[1] = (Math.sin(time * 117.9) + Math.sin(time * 45.1)) * 0.5 * shake;
    shakeP[2] = (Math.sin(time * 99.3) + Math.sin(time * 71.5)) * 0.5 * shake;
    shakeR[0] = Math.sin(time * 121.3) * shake * 1.7;
    shakeR[1] = Math.sin(time * 89.7) * shake * 1.7;
    shakeR[2] = Math.sin(time * 103.1) * shake * 1.7;
    scroll += dt * 0.003;

    if (broken) {
      breakT += dt;
      for (let i = 0; i < SPILL_COUNT; i++) {
        if (spillBorn[i] < 0 && breakT >= (i / SPILL_COUNT) * 0.1875) spillBorn[i] = breakT;
        const age = spillBorn[i] < 0 ? -1 : breakT - spillBorn[i];
        let scale = 0;
        let spin = 0;
        if (age >= 0 && age <= 0.375) {
          spillData[i * 5] = crackWorld[0] + spillVel[i * 3] * age;
          spillData[i * 5 + 1] = crackWorld[1] + spillVel[i * 3 + 1] * age - 0.5 * 5.5 * age * age;
          spillData[i * 5 + 2] = crackWorld[2] + spillVel[i * 3 + 2] * age;
          scale = Math.max(0.5 * (1 - age * 0.3), 0.05);
          spin = spillSpin[i] * age;
        }
        spillData[i * 5 + 3] = scale;
        spillData[i * 5 + 4] = spin;
      }
      spillOpacity = Math.max(0, 1 - Math.max(0, breakT - 0.25) / 0.15);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, spillInstBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, spillData);
  };

  const setWorld = () => {
    mat4FromQuat(tmpA, spinQuat);
    mat4Translation(tmpB, bob);
    mat4Multiply(world, tmpB, tmpA);
    mat4FromEuler(tmpA, shakeR[0], shakeR[1], shakeR[2]);
    mat4Translation(tmpB, shakeP);
    mat4Multiply(tmpA, tmpB, tmpA);
    mat4Multiply(world, world, tmpA);
    // Data-derived overall scale keeps the model recognizable while making
    // each browser profile visibly distinct.
    const s = variant.sizeScale;
    const sx = s * settings.width;
    const sy = s * settings.height;
    const sz = s * settings.length;
    for (let i = 0; i < 4; i++) {
      world[i] *= sx;
      world[4 + i] *= sy;
      world[8 + i] *= sz;
    }
  };

  const drawSolid = (part: CanisterPart, localOffset = part.offset, localRotation: Vec3 | null = null) => {
    mat4Translation(tmpA, localOffset);
    if (localRotation) {
      mat4FromEuler(tmpB, localRotation[0], localRotation[1], localRotation[2]);
      mat4Multiply(tmpA, tmpA, tmpB);
    }
    mat4Multiply(objM, world, tmpA);
    gl.uniformMatrix4fv(uSolid.uMVP, false, mat4Multiply(mvp, viewProj, objM));
    gl.uniformMatrix4fv(uSolid.uModel, false, objM);
    const exteriorColor = hexColor(settings.exteriorColor);
    const baseColor: Vec3 = [
      part.base[0] * variant.metalTint[0] * (0.35 + exteriorColor[0] * 1.65),
      part.base[1] * variant.metalTint[1] * (0.35 + exteriorColor[1] * 1.65),
      part.base[2] * variant.metalTint[2] * (0.35 + exteriorColor[2] * 1.65),
    ];
    const emissiveColor: Vec3 = [
      part.emissive[0] * (0.7 + variant.rimColor[0]),
      part.emissive[1] * (0.7 + variant.rimColor[1]),
      part.emissive[2] * (0.7 + variant.rimColor[2]),
    ];
    gl.uniform3fv(uSolid.uBaseColor, baseColor);
    gl.uniform3fv(uSolid.uEmissive, emissiveColor);
    gl.uniform1f(uSolid.uSpecStrength, part.spec);
    gl.uniform1f(uSolid.uShininess, part.shininess);
    gl.uniform1f(uSolid.uOpacity, part.opacity);
    gl.bindVertexArray(part.mesh.vao);
    gl.drawElements(gl.TRIANGLES, part.mesh.count, gl.UNSIGNED_SHORT, 0);
  };

  const render = (time: number) => {
    ensureFbo();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(0, 0, fboW, fboH);
    const cr = broken ? 0.025 : 0.012;
    const cg = broken ? 0.045 : 0.018;
    const cb = broken ? 0.034 : 0.025;
    gl.clearColor(cr, cg, cb, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    mat4Perspective(proj, FOV, fboW / fboH, 0.1, 50);
    camPos[0] = 0;
    camPos[1] = CAM_Y;
    camPos[2] = CAM_Z + 0.12 * Math.sin(time * 0.45);
    if (broken) {
      const cameraShake = 1 - Math.min(breakT / 0.13, 1);
      camPos[0] = Math.sin(time * 91) * 0.12 * cameraShake;
      camPos[1] = CAM_Y + Math.cos(time * 84) * 0.08 * cameraShake;
    }
    mat4LookAt(view, camPos, [0, 0, 0], [0, 1, 0]);
    mat4Multiply(viewProj, proj, view);
    setWorld();
    const interiorColor = hexColor(settings.interiorColor);
    const lightColor = hexColor(settings.lightColor);
    const goopGlow = mixColor(interiorColor, lightColor, 0.62);
    const glassColor = mixColor(variant.glassColor, hexColor(settings.exteriorColor), 0.2);
    const rimColor = mixColor(variant.rimColor, lightColor, 0.55);
    const skinTint: Vec3 = [
      variant.skinTint[0] * (0.72 + lightColor[0] * 0.28),
      variant.skinTint[1] * (0.72 + lightColor[1] * 0.28),
      variant.skinTint[2] * (0.72 + lightColor[2] * 0.28),
    ];

    // Ground shadow.
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.useProgram(shadowP);
    mat4Translation(objM, [0.025, -1.82, 0]);
    gl.uniformMatrix4fv(uShadow.uMVP, false, mat4Multiply(mvp, viewProj, objM));
    gl.uniform1f(uShadow.uScale, 0.72 + bob[1] * 0.4);
    gl.uniform1f(uShadow.uAlpha, 0.42);
    gl.bindVertexArray(shadowMesh.vao);
    gl.drawElements(gl.TRIANGLES, shadowMesh.count, gl.UNSIGNED_SHORT, 0);
    gl.depthMask(true);
    gl.disable(gl.BLEND);

    // Opaque metal housing.
    gl.useProgram(solidP);
    gl.uniform3fv(uSolid.uLightDir, GLINT_DIR);
    gl.uniform3fv(uSolid.uCamPos, camPos);
    if (!broken) {
      for (const part of metalParts) drawSolid(part);
      // front indicator panel and pixel screws
      drawSolid({ mesh: panelDarkMesh, offset: [-0.25, 1.29, 0.405], base: BLACK, emissive: [0.0, 0.03, 0.01], spec: 0.2, shininess: 14, opacity: 1 });
      drawSolid({ mesh: panelMesh, offset: [-0.25, 1.29, 0.425], base: GREEN_LIGHT, emissive: [0.0, 0.7, 0.08], spec: 0.1, shininess: 8, opacity: 1 });
      drawSolid({ mesh: screwMesh, offset: [0.53, 1.28, 0.405], base: METAL_LIGHT, emissive: NONE, spec: 0.7, shininess: 35, opacity: 1 });
      drawSolid({ mesh: screwMesh, offset: [-0.53, -1.37, 0.405], base: METAL_LIGHT, emissive: NONE, spec: 0.7, shininess: 35, opacity: 1 });
      // pixel sparks around the chamber
      const sparks: Vec3[] = [
        [-0.73, 0.55, 0.18], [0.72, 0.42, 0.1], [-0.78, 0.12, 0.2],
        [0.77, -0.12, 0.1], [-0.72, -0.48, 0.17], [0.75, -0.62, 0.08],
        [-0.85, 0.72, 0.05], [0.86, 0.3, 0.04],
      ];
      for (let i = 0; i < sparks.length; i++) {
        const blink = 0.25 + 0.75 * Math.max(0, Math.sin(time * (1.7 + i * 0.21) + i));
        drawSolid({ mesh: sparkMesh, offset: sparks[i], base: GREEN_EDGE, emissive: [0.0, 0.55 * blink, 0.08 * blink], spec: 0, shininess: 1, opacity: blink });
      }
    }

    // Opaque green virus goop. It is a straight volume with a pixelated
    // meniscus and separate hanging drips, not a glass-colored shell.
    if (!broken) {
      gl.useProgram(liquidP);
      mat4FromEuler(tmpA, waxRotation[0], waxRotation[1], waxRotation[2]);
      mat4Translation(tmpB, waxOffset);
      mat4Multiply(liquidLocal, tmpB, tmpA);
      mat4Multiply(objM, world, liquidLocal);
      gl.uniformMatrix4fv(uLiquid.uMVP, false, mat4Multiply(mvp, viewProj, objM));
      gl.uniformMatrix4fv(uLiquid.uModel, false, objM);
      gl.uniform1f(uLiquid.uTime, time);
      gl.uniform1f(uLiquid.uScroll, scroll * variant.flowSpeed);
      gl.uniform1f(uLiquid.uAgitation, agitation);
      gl.uniform3fv(uLiquid.uCamPos, camPos);
      gl.uniform3fv(uLiquid.uBodyColor, interiorColor);
      gl.uniform3fv(uLiquid.uGlowColor, goopGlow);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, glyphTex);
      gl.uniform1i(uLiquid.uTex, 0);
      const drawLiquid = (mesh: GpuMesh, offset: Vec3) => {
        mat4Translation(tmpA, offset);
        mat4Multiply(objM, world, tmpA);
        mat4Multiply(objM, objM, liquidLocal);
        gl.uniformMatrix4fv(uLiquid.uMVP, false, mat4Multiply(mvp, viewProj, objM));
        gl.uniformMatrix4fv(uLiquid.uModel, false, objM);
        gl.bindVertexArray(mesh.vao);
        gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0);
      };
      drawLiquid(goopMesh, [0, goopCenterY, 0]);
      drawLiquid(goopTopMesh, [0, goopCenterY + goopHeight / 2, 0]);
      if (variant.dripMask[0]) drawLiquid(dripLeftMesh, [-0.25, 0.54, 0.02]);
      if (variant.dripMask[1]) drawLiquid(dripLongMesh, [-0.08, 0.38, 0.04]);
      if (variant.dripMask[2]) drawLiquid(dripRightMesh, [0.16, 0.57, 0.0]);
      if (variant.dripMask[3]) drawLiquid(dripThinMesh, [0.29, 0.49, 0.07]);
    }

    // Glass is the only translucent part of the canister.
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    if (!broken) {
      gl.useProgram(glassP);
      gl.uniformMatrix4fv(uGlass.uMVP, false, mat4Multiply(mvp, viewProj, world));
      gl.uniformMatrix4fv(uGlass.uModel, false, world);
      gl.uniform3fv(uGlass.uCamPos, camPos);
      gl.uniform3fv(uGlass.uLightDir, GLINT_DIR);
      gl.uniform3fv(uGlass.uGlassColor, glassColor);
      gl.uniform3fv(uGlass.uRimColor, rimColor);
      gl.uniform1f(uGlass.uOpacity, 0.32);
      gl.bindVertexArray(glassMesh.vao);
      gl.drawElements(gl.TRIANGLES, glassMesh.count, gl.UNSIGNED_SHORT, 0);

      // Wrapped game-style skin: the reference artwork is carried by a
      // cylindrical surface and mirrored automatically on the back half.
      if (referenceTex) {
        mat4Translation(tmpA, [0, 0.04, 0]);
        mat4Multiply(objM, world, tmpA);
        gl.useProgram(skinP);
        gl.uniformMatrix4fv(uSkin.uMVP, false, mat4Multiply(mvp, viewProj, objM));
        gl.uniform1f(uSkin.uOpacity, 0.94);
        gl.uniform3fv(uSkin.uTint, skinTint);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, referenceTex);
        gl.uniform1i(uSkin.uTex, 0);
        gl.bindVertexArray(skinMesh.vao);
        gl.drawElements(gl.TRIANGLES, skinMesh.count, gl.UNSIGNED_SHORT, 0);
      }
    }

    // Break shell: two pieces of the actual chamber silhouette.
    if (broken) {
      const k = easeOut(breakT / 0.25);
      const opacity = 0.55 * (1 - k * 0.7);
      gl.useProgram(glassP);
      gl.uniform3fv(uGlass.uCamPos, camPos);
      gl.uniform3fv(uGlass.uLightDir, GLINT_DIR);
      gl.uniform3fv(uGlass.uGlassColor, glassColor);
      gl.uniform3fv(uGlass.uRimColor, rimColor);
      gl.uniform1f(uGlass.uOpacity, opacity);
      mat4Translation(tmpA, [0, 0.34 * k, 0]);
      mat4FromEuler(tmpB, 0.22 * k, 0.3 * k, 0.18 * k);
      mat4Multiply(tmpA, tmpA, tmpB);
      mat4Multiply(objM, world, tmpA);
      gl.uniformMatrix4fv(uGlass.uMVP, false, mat4Multiply(mvp, viewProj, objM));
      gl.uniformMatrix4fv(uGlass.uModel, false, objM);
      gl.bindVertexArray(halfTopMesh.vao);
      gl.drawElements(gl.TRIANGLES, halfTopMesh.count, gl.UNSIGNED_SHORT, 0);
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
      gl.depthMask(false);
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

    // Pixelated framebuffer blit.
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

  let raf = 0;
  let last = performance.now();
  const loop = (now: number) => {
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    update(dt, now / 1000);
    advanceGlyphs();
    render(now / 1000);
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);

  return {
    setSettings(next: CanisterSettings) {
      settings = { ...next };
    },
    dispose() {
      cancelAnimationFrame(raf);
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
      canvas.removeEventListener('pointerenter', onEnter);
      canvas.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('resize', resize);
      for (const buffer of buffers) gl.deleteBuffer(buffer);
      for (const vao of vaos) gl.deleteVertexArray(vao);
      for (const program of programs) gl.deleteProgram(program);
      for (const texture of textures) gl.deleteTexture(texture);
      if (fboTex) gl.deleteTexture(fboTex);
      if (fboDepth) gl.deleteRenderbuffer(fboDepth);
      if (fbo) gl.deleteFramebuffer(fbo);
    },
  };
}
