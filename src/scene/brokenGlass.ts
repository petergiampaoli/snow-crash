import * as THREE from 'three';

/**
 * Jagged crack line shared by both halves, so the two pieces interlock
 * like an eggshell break before separating.
 */
const crackNoise = (theta: number) =>
  0.1 * Math.sin(3 * theta + 1.3) +
  0.06 * Math.sin(7 * theta + 2.7) +
  0.035 * Math.sin(13 * theta + 0.4) +
  0.02 * Math.sin(23 * theta + 4.2);

/**
 * Build one half of the shattered vial: an open glass cylinder running
 * from the jagged crack plane to one end cap, plus a flat end cap disc.
 */
export function buildHalf(
  radius: number,
  crackY: number,
  top: boolean,
  segs = 72,
): THREE.BufferGeometry {
  const RINGS = 10;
  const yEnd = top ? 0.95 : -0.95;

  const positions: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= RINGS; i++) {
    const t = i / RINGS;
    const y = top ? crackY + (yEnd - crackY) * t : crackY - (crackY - yEnd) * t;
    for (let j = 0; j <= segs; j++) {
      const theta = (j / segs) * Math.PI * 2;
      let vy = y;
      if (i === 0) vy = crackY + crackNoise(theta); // jagged crack ring
      positions.push(Math.cos(theta) * radius, vy, Math.sin(theta) * radius);
    }
  }

  for (let i = 0; i < RINGS; i++) {
    for (let j = 0; j < segs; j++) {
      const a = i * (segs + 1) + j;
      const b = a + segs + 1;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }

  // flat end-cap disc
  const capCenter = positions.length / 3;
  positions.push(0, yEnd, 0);
  for (let j = 0; j <= segs; j++) {
    const theta = (j / segs) * Math.PI * 2;
    positions.push(Math.cos(theta) * radius, yEnd, Math.sin(theta) * radius);
  }
  for (let j = 0; j < segs; j++) {
    const a = capCenter;
    const b = capCenter + 1 + j;
    const c = capCenter + 1 + j + 1;
    if (top) indices.push(a, c, b);
    else indices.push(a, b, c);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}
