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
uniform float uTime;
uniform float uAgitation;
out vec2 vUV;
out vec3 vNormal;
out vec3 vWorldPos;
void main() {
  vUV = aUV;
  // hot-wax motion: slow viscous waves concentrated at the meniscus
  // (v=0 is the liquid surface)
  float surf = smoothstep(0.3, 0.0, aUV.y);
  float w = sin(uTime * 0.8 + aPos.y * 12.0) * 0.5
    + sin(uTime * 0.5 + aPos.x * 9.0 + aPos.z * 7.0) * 0.5;
  vec3 p = aPos;
  p.y += w * 0.05 * surf * (0.6 + uAgitation * 0.7);
  p.x *= 1.0 + 0.02 * sin(uTime * 0.6 + aPos.y * 10.0) * surf;
  p.z *= 1.0 + 0.02 * cos(uTime * 0.7 + aPos.y * 11.0) * surf;
  vNormal = mat3(uModel) * aNormal;
  vWorldPos = (uModel * vec4(p, 1.0)).xyz;
  gl_Position = uMVP * vec4(p, 1.0);
}
`;

export const LIQUID_FRAG = `#version 300 es
precision highp float;
in vec2 vUV;
in vec3 vNormal;
in vec3 vWorldPos;
uniform sampler2D uTex;
uniform float uTime;
uniform float uScroll;
uniform float uAgitation;
uniform vec3 uCamPos;
uniform vec3 uBodyColor;
uniform vec3 uGlowColor;
out vec4 fragColor;
float hash(float n) { return fract(sin(n) * 43758.5453123); }
void main() {
  vec2 uv = vUV;
  uv.y = fract(uv.y - uScroll * (1.0 + uAgitation * 2.0));

  // horizontal chromatic aberration
  float ca = 0.0022;
  float r = texture(uTex, uv + vec2(ca, 0.0)).g;
  float g = texture(uTex, uv).g;
  float b = texture(uTex, uv - vec2(ca, 0.0)).g;

  // vintage CRT scanlines + phosphor flicker (agitated liquid churns)
  float sl = 0.8 + 0.2 * sin(fract(uv.y * 150.0) * 6.2831853);
  float flick = 0.92
    + 0.08 * sin(uTime * 53.0 + hash(floor(uv.y * 150.0)) * 6.2831)
    + uAgitation * 0.25 * sin(uTime * 37.0 + hash(floor(uv.x * 80.0)) * 6.2831);

  // dense bright green liquid mass
  float lum = max(max(r, g), b);
  vec3 body = uBodyColor;
  vec3 glow = uGlowColor;
  vec3 col = mix(body, glow, min(lum * 1.3, 1.0));

  // vertical distribution: dimmer at the meniscus, brightest low, with a
  // yellow-green tint near the base (matches the reference)
  float depth = vUV.y;
  col *= 0.72 + 0.95 * smoothstep(0.02, 1.0, depth);
  vec3 lowTint = vec3(0.62, 0.92, 0.15);
  col = mix(col, col * lowTint * 1.35, smoothstep(0.5, 0.95, depth) * 0.75);

  // fresnel darkening at the liquid's silhouette + cyan rim glint
  vec3 n = normalize(vNormal);
  vec3 v = normalize(uCamPos - vWorldPos);
  float ndv = abs(dot(n, v));
  float fres = pow(1.0 - ndv, 2.5);
  col = mix(col, body * 0.5, fres * 0.8);
  col += vec3(0.13, 0.97, 0.92) * pow(fres, 4.5) * 1.2;

  col *= sl * flick;
  col *= 1.0 + uAgitation * 0.3;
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
uniform vec3 uLightDir;
uniform vec3 uGlassColor;
uniform vec3 uRimColor;
uniform float uOpacity;
out vec4 fragColor;
void main() {
  vec3 n = normalize(vNormal);
  if (!gl_FrontFacing) n = -n;
  vec3 v = normalize(uCamPos - vWorldPos);
  float fres = pow(1.0 - abs(dot(n, v)), 2.2);
  // directional rim glint: cyan reflections favor the lit side, so they
  // sweep around the flask as it rotates
  float dir = max(dot(n, normalize(uLightDir)), 0.0);
  float glint = fres * (0.3 + 0.8 * pow(dir, 1.6));
  // glass is clearly translucent: visible tint at the center, brighter rim
  float alpha = clamp(uOpacity * (0.55 + fres * 1.8), 0.08, 0.95);
  // dark green glass shell with cyan rim highlights
  vec3 col = mix(uGlassColor, uRimColor, glint);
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
uniform vec3 uTint;
out vec4 fragColor;
void main() {
  vec4 c = texture(uTex, vUV);
  fragColor = vec4(c.rgb * uTint, c.a * uOpacity);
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

export const SHADOW_VERT = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec2 aUV;
uniform mat4 uMVP;
uniform float uScale;
out vec2 vUV;
void main() {
  vUV = aUV;
  gl_Position = uMVP * vec4(aPos * uScale, 1.0);
}
`;

export const SHADOW_FRAG = `#version 300 es
precision highp float;
in vec2 vUV;
uniform float uAlpha;
out vec4 fragColor;
void main() {
  float d = distance(vUV, vec2(0.5));
  float a = smoothstep(0.5, 0.06, d) * uAlpha;
  fragColor = vec4(vec3(0.008, 0.05, 0.03), a);
}
`;

/** Pixel-art reference skin wrapped around the rotatable cylinder. */
export const SKIN_VERT = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec2 aUV;
uniform mat4 uMVP;
out vec2 vUV;
void main() {
  vUV = aUV;
  gl_Position = uMVP * vec4(aPos, 1.0);
}
`;

export const SKIN_FRAG = `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uTex;
uniform float uOpacity;
out vec4 fragColor;
void main() {
  // The texture is a single continuous [front | mirrored-back] atlas.
  // Sampling the atlas directly avoids a seam at either half junction.
  vec4 c = texture(uTex, vUV);
  fragColor = vec4(c.rgb, c.a * uOpacity);
}
`;
