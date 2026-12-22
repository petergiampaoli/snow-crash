// GLSL ES 3.00 shaders for the minimal WebGL2 renderer.

export const SOLID_VERT = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
uniform mat4 uMVP;
uniform mat4 uModel;
out vec3 vNormal;
out vec3 vWorldPos;
void main() {
  vNormal = mat3(uModel) * aNormal;
  vWorldPos = (uModel * vec4(aPos, 1.0)).xyz;
  gl_Position = uMVP * vec4(aPos, 1.0);
}
`;

export const SOLID_FRAG = `#version 300 es
precision highp float;
in vec3 vNormal;
in vec3 vWorldPos;
uniform vec3 uLightDir;
uniform vec3 uCamPos;
uniform vec3 uBaseColor;
uniform vec3 uEmissive;
uniform float uSpecStrength;
uniform float uShininess;
uniform float uOpacity;
out vec4 fragColor;
void main() {
  vec3 n = normalize(vNormal);
  vec3 l = normalize(uLightDir);
  vec3 v = normalize(uCamPos - vWorldPos);
  float diff = max(dot(n, l), 0.0);
  vec3 h = normalize(l + v);
  float spec = pow(max(dot(n, h), 0.0), uShininess) * uSpecStrength;
  vec3 col = uBaseColor * (0.22 + 0.88 * diff) + uEmissive + vec3(spec * 0.9);
  fragColor = vec4(col, uOpacity);
}
`;

export const LIQUID_VERT = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUV;
uniform mat4 uMVP;
uniform mat4 uModel;
out vec2 vUV;
out vec3 vNormal;
void main() {
  vUV = aUV;
  vNormal = mat3(uModel) * aNormal;
  gl_Position = uMVP * vec4(aPos, 1.0);
}
`;

export const LIQUID_FRAG = `#version 300 es
precision highp float;
in vec2 vUV;
in vec3 vNormal;
uniform sampler2D uTex;
uniform float uTime;
uniform float uScroll;
uniform float uAgitation;
uniform vec3 uLightDir;
out vec4 fragColor;
float hash(float n) { return fract(sin(n) * 43758.5453123); }
void main() {
  vec2 uv = vUV;
  uv.y = fract(uv.y - uScroll * (1.0 + uAgitation * 2.5));

  // horizontal chromatic aberration
  float ca = 0.0022;
  float r = texture(uTex, uv + vec2(ca, 0.0)).g;
  float g = texture(uTex, uv).g;
  float b = texture(uTex, uv - vec2(ca, 0.0)).g;

  // vintage CRT scanlines + phosphor flicker (agitated liquid churns)
  float sl = 0.74 + 0.26 * sin(fract(uv.y * 130.0) * 6.2831853);
  float flick = 0.9
    + 0.1 * sin(uTime * 53.0 + hash(floor(uv.y * 130.0)) * 6.2831)
    + uAgitation * 0.3 * sin(uTime * 37.0 + hash(floor(uv.x * 64.0)) * 6.2831);

  // green liquid mass: deep green body, phosphor-green glyphs
  float lum = max(max(r, g), b);
  vec3 body = vec3(0.012, 0.24, 0.11);
  vec3 glow = vec3(0.06, 1.0, 0.17);
  vec3 col = mix(body, glow, lum);
  col *= 1.15 + uAgitation * 0.4;
  col *= sl * flick;

  // cylindrical shading so the opaque liquid reads as a solid mass
  float diff = 0.35 + 0.75 * max(dot(normalize(vNormal), normalize(uLightDir)), 0.0);
  col *= diff;

  fragColor = vec4(col, 1.0);
}
`;

export const GLASS_VERT = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
uniform mat4 uMVP;
uniform mat4 uModel;
out vec3 vNormal;
out vec3 vWorldPos;
void main() {
  vNormal = mat3(uModel) * aNormal;
  vWorldPos = (uModel * vec4(aPos, 1.0)).xyz;
  gl_Position = uMVP * vec4(aPos, 1.0);
}
`;

export const GLASS_FRAG = `#version 300 es
precision highp float;
in vec3 vNormal;
in vec3 vWorldPos;
uniform vec3 uCamPos;
uniform float uOpacity;
out vec4 fragColor;
void main() {
  vec3 n = normalize(vNormal);
  if (!gl_FrontFacing) n = -n;
  vec3 v = normalize(uCamPos - vWorldPos);
  float fres = pow(1.0 - abs(dot(n, v)), 2.2);
  float alpha = clamp(uOpacity * (0.3 + fres * 2.0), 0.03, 0.95);
  // dark green glass shell with cyan rim highlights
  vec3 col = mix(vec3(0.03, 0.16, 0.10), vec3(0.13, 0.97, 0.92), fres * 0.9);
  fragColor = vec4(col, alpha);
}
`;

export const SPILL_VERT = `#version 300 es
layout(location = 0) in vec2 aPos;
layout(location = 1) in vec2 aUV;
layout(location = 2) in vec3 aOffset;
layout(location = 3) in float aScale;
layout(location = 4) in float aSpin;
uniform mat4 uMVP;
out vec2 vUV;
void main() {
  float c = cos(aSpin);
  float s = sin(aSpin);
  vec2 p = vec2(aPos.x * c - aPos.y * s, aPos.x * s + aPos.y * c) * aScale;
  gl_Position = uMVP * vec4(p.x + aOffset.x, p.y + aOffset.y, aOffset.z, 1.0);
  vUV = aUV;
}
`;

export const SPILL_FRAG = `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uTex;
uniform float uOpacity;
out vec4 fragColor;
void main() {
  vec4 c = texture(uTex, vUV);
  fragColor = vec4(c.rgb, c.a * uOpacity);
}
`;

export const FULL_VERT = `#version 300 es
layout(location = 0) in vec2 aPos;
layout(location = 1) in vec2 aUV;
out vec2 vUV;
void main() {
  vUV = aUV;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

export const FULL_FRAG = `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uTex;
out vec4 fragColor;
void main() {
  fragColor = texture(uTex, vUV);
}
`;
