import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

const GLYPHS =
  'アイウエオカキクケコサシスセソタチツテトナニヌネノ0123456789ABCDEFXZ<>=+*#$%&';

const VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FRAG = /* glsl */ `
  uniform sampler2D uTex;
  uniform float uTime;
  uniform vec3 uColor;
  varying vec2 vUv;

  float hash(float n) { return fract(sin(n) * 43758.5453123); }

  void main() {
    vec2 uv = vUv;
    uv.y = fract(uv.y - uTime * 0.012);

    // chromatic aberration (horizontal)
    float ca = 0.0016 + 0.0007 * sin(uTime * 1.7);
    float r = texture2D(uTex, uv + vec2(ca, 0.0)).g;
    float g = texture2D(uTex, uv).g;
    float b = texture2D(uTex, uv - vec2(ca, 0.0)).g;

    // vintage CRT scanlines
    float sl = 0.76 + 0.24 * sin(fract(uv.y * 110.0) * 6.2831853);

    // soft phosphor flicker
    float flick = 0.88 + 0.12 * sin(uTime * 53.0 + hash(floor(uv.y * 110.0)) * 6.2831);

    vec3 col = vec3(r * 0.55, g, b * 0.45) * uColor;
    col *= sl * flick;
    float lum = max(max(r, g), b);
    gl_FragColor = vec4(col, lum * 0.85);
  }
`;

interface MatrixLiquidProps {
  /** 0..1 — the liquid shifts from green to red as pressure builds. */
  pressureRef: { current: number };
}

/**
 * Matrix-rain "liquid" inside the vial. Glyphs are drawn onto a small
 * canvas each frame (classic rain with fading trails) and wrapped around
 * an inner cylinder, then treated with CRT scanlines + aberration in the
 * shader. The CRT vintage look applies to the liquid only.
 */
export default function MatrixLiquid({ pressureRef }: MatrixLiquidProps) {
  const matRef = useRef<THREE.ShaderMaterial>(null);

  const { uniforms, advance } = useMemo(() => {
    const cols = 48;
    const rows = 72;
    const cell = 8;
    const canvas = document.createElement('canvas');
    canvas.width = cols * cell;
    canvas.height = rows * cell;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.font = 'bold 9px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const drops = new Float32Array(cols);
    for (let i = 0; i < cols; i++) drops[i] = (Math.random() * rows) | 0;

    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;

    const uniforms = {
      uTex: { value: texture },
      uTime: { value: 0 },
      uColor: { value: new THREE.Color('#3cff8f') },
    };

    const advance = () => {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.10)';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#0f0';
      for (let i = 0; i < cols; i++) {
        if (Math.random() < 0.45) drops[i] += Math.random() < 0.18 ? 2 : 1;
        if (drops[i] * cell > canvas.height + cell * 4) drops[i] = -4;
        const ch = GLYPHS[(Math.random() * GLYPHS.length) | 0];
        ctx.fillText(ch, i * cell + cell / 2, drops[i] * cell);
      }
      texture.needsUpdate = true;
    };

    return { uniforms, advance };
  }, []);

  const green = useMemo(() => new THREE.Color('#3cff8f'), []);
  const red = useMemo(() => new THREE.Color('#ff3b2f'), []);

  useFrame((state) => {
    advance();
    const mat = matRef.current;
    if (!mat) return;
    mat.uniforms.uTime.value = state.clock.elapsedTime;
    const p = Math.min(Math.max(pressureRef.current, 0), 1);
    (mat.uniforms.uColor.value as THREE.Color).lerpColors(green, red, p);
  });

  return (
    <mesh>
      <cylinderGeometry args={[0.6, 0.6, 1.72, 64, 1, true]} />
      <shaderMaterial
        ref={matRef}
        vertexShader={VERT}
        fragmentShader={FRAG}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        side={THREE.FrontSide}
      />
    </mesh>
  );
}
