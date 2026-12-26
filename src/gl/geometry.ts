// Procedural geometry for the renderer: cylinders and the two jagged
// halves of the shattered vial. All meshes use Uint16 indices.

export interface MeshData {
  positions: Float32Array<ArrayBuffer>;
  normals: Float32Array<ArrayBuffer>;
  uvs: Float32Array<ArrayBuffer>;
  indices: Uint16Array<ArrayBuffer>;
}

export function computeNormals(
  positions: Float32Array<ArrayBuffer>,
  indices: Uint16Array<ArrayBuffer>,
): Float32Array<ArrayBuffer> {
  const normals = new Float32Array(positions.length);
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 3;
    const b = indices[i + 1] * 3;
    const c = indices[i + 2] * 3;
    const ax = positions[a], ay = positions[a + 1], az = positions[a + 2];
    const ux = positions[b] - ax, uy = positions[b + 1] - ay, uz = positions[b + 2] - az;
    const vx = positions[c] - ax, vy = positions[c + 1] - ay, vz = positions[c + 2] - az;
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (len > 0) {
      nx /= len;
      ny /= len;
      nz /= len;
    }
    normals[a] += nx;
    normals[a + 1] += ny;
    normals[a + 2] += nz;
    normals[b] += nx;
    normals[b + 1] += ny;
    normals[b + 2] += nz;
    normals[c] += nx;
    normals[c + 1] += ny;
    normals[c + 2] += nz;
  }
  for (let i = 0; i < normals.length; i += 3) {
    const l = Math.hypot(normals[i], normals[i + 1], normals[i + 2]);
    if (l > 0) {
      normals[i] /= l;
      normals[i + 1] /= l;
      normals[i + 2] /= l;
    }
  }
  return normals;
}

/** Cylinder centered on the origin. Side UVs: u around the rim, v = 0 at the top. */
export function buildCylinder(
  radius: number,
  height: number,
  segs: number,
  opts: { caps?: boolean } = {},
): MeshData {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const hh = height / 2;

  // side wall
  for (let i = 0; i <= 1; i++) {
    const y = i === 0 ? hh : -hh;
    for (let j = 0; j <= segs; j++) {
      const theta = (j / segs) * Math.PI * 2;
      const nx = Math.cos(theta);
      const nz = Math.sin(theta);
      positions.push(nx * radius, y, nz * radius);
      normals.push(nx, 0, nz);
      uvs.push(j / segs, i === 0 ? 0 : 1);
    }
  }
  for (let j = 0; j < segs; j++) {
    const a = j;
    const b = j + segs + 1;
    indices.push(a, b, a + 1, b, b + 1, a + 1);
  }

  if (opts.caps) {
    for (let side = 0; side < 2; side++) {
      const y = side === 0 ? hh : -hh;
      const ny = side === 0 ? 1 : -1;
      const base = positions.length / 3;
      positions.push(0, y, 0);
      normals.push(0, ny, 0);
      uvs.push(0.5, side === 0 ? 0 : 1);
      for (let j = 0; j <= segs; j++) {
        const theta = (j / segs) * Math.PI * 2;
        positions.push(Math.cos(theta) * radius, y, Math.sin(theta) * radius);
        normals.push(0, ny, 0);
        uvs.push(0.5 + 0.5 * Math.cos(theta), side === 0 ? 0 : 1);
      }
      for (let j = 0; j < segs; j++) {
        indices.push(base, base + 1 + j, base + 1 + j + 1);
      }
    }
  }

  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    uvs: new Float32Array(uvs),
    indices: new Uint16Array(indices),
  };
}

/**
 * Low-poly chamfered rectangular prism. The eight-sided perimeter keeps the
 * industrial pixel-art silhouette while giving the object real 3D sides for
 * orbiting. UV v=0 is the top ring and v=1 is the bottom ring.
 */
export function buildBeveledBox(
  width: number,
  height: number,
  depth: number,
  bevel = 0.04,
): MeshData {
  const hw = width / 2;
  const hd = depth / 2;
  const b = Math.min(bevel, hw * 0.45, hd * 0.45);
  const ring: [number, number][] = [
    [-hw + b, -hd],
    [hw - b, -hd],
    [hw, -hd + b],
    [hw, hd - b],
    [hw - b, hd],
    [-hw + b, hd],
    [-hw, hd - b],
    [-hw, -hd + b],
  ];
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const bottom = -height / 2;
  const top = height / 2;

  for (const y of [top, bottom]) {
    for (let i = 0; i < ring.length; i++) {
      positions.push(ring[i][0], y, ring[i][1]);
      uvs.push(i / ring.length, y === top ? 0 : 1);
    }
  }
  for (let i = 0; i < ring.length; i++) {
    const n = (i + 1) % ring.length;
    const a = i;
    const btm = n;
    const c = ring.length + n;
    const d = ring.length + i;
    indices.push(a, btm, d, btm, c, d);
  }

  const topCenter = positions.length / 3;
  positions.push(0, top, 0);
  uvs.push(0.5, 0);
  const bottomCenter = positions.length / 3;
  positions.push(0, bottom, 0);
  uvs.push(0.5, 1);
  for (let i = 0; i < ring.length; i++) {
    const n = (i + 1) % ring.length;
    indices.push(topCenter, n, i);
    indices.push(bottomCenter, ring.length + i, ring.length + n);
  }

  const pos = new Float32Array(positions);
  const idx = new Uint16Array(indices);
  return {
    positions: pos,
    normals: computeNormals(pos, idx),
    uvs: new Float32Array(uvs),
    indices: idx,
  };
}

/** Lat-long sphere, optionally squashed on Y to form a liquid blob. */
export function buildSphere(
  radius: number,
  latSegs = 16,
  longSegs = 24,
  yScale = 1,
): MeshData {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= latSegs; i++) {
    const v = i / latSegs;
    const theta = v * Math.PI;
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);
    for (let j = 0; j <= longSegs; j++) {
      const u = j / longSegs;
      const phi = u * Math.PI * 2;
      const x = sinT * Math.cos(phi);
      const y = cosT;
      const z = sinT * Math.sin(phi);
      positions.push(x * radius, y * radius * yScale, z * radius);
      let nx = x / radius;
      let ny = y / (radius * yScale);
      let nz = z / radius;
      const nl = Math.hypot(nx, ny, nz);
      nx /= nl;
      ny /= nl;
      nz /= nl;
      normals.push(nx, ny, nz);
      uvs.push(u, v);
    }
  }

  for (let i = 0; i < latSegs; i++) {
    for (let j = 0; j < longSegs; j++) {
      const a = i * (longSegs + 1) + j;
      const b = a + longSegs + 1;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }

  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    uvs: new Float32Array(uvs),
    indices: new Uint16Array(indices),
  };
}

const crackNoise = (theta: number) =>
  0.06 * Math.sin(3 * theta + 1.3) +
  0.04 * Math.sin(7 * theta + 2.7) +
  0.025 * Math.sin(13 * theta + 0.4) +
  0.015 * Math.sin(23 * theta + 4.2);

/**
 * Lathe a [y, r] profile (top -> bottom, world units) into a surface of
 * revolution. Closed naturally where the profile ends at r = 0.
 */
export function buildLathe(
  profile: [number, number][],
  segs = 48,
): MeshData {
  const n = profile.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < n; i++) {
    const y = profile[i][0];
    const r = profile[i][1];
    for (let j = 0; j <= segs; j++) {
      const u = j / segs;
      const phi = u * Math.PI * 2;
      positions.push(Math.cos(phi) * r, y, Math.sin(phi) * r);
      uvs.push(u, i / (n - 1));
    }
  }
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < segs; j++) {
      const a = i * (segs + 1) + j;
      const b = a + segs + 1;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }

  const pos = new Float32Array(positions);
  const idx = new Uint16Array(indices);
  return {
    positions: pos,
    normals: computeNormals(pos, idx),
    uvs: new Float32Array(uvs),
    indices: idx,
  };
}

/** Radius of a lathe profile at height y (linear interpolation). */
export function profileRadius(profile: [number, number][], y: number): number {
  const n = profile.length;
  if (y >= profile[0][0]) return profile[0][1];
  if (y <= profile[n - 1][0]) return profile[n - 1][1];
  for (let i = 0; i < n - 1; i++) {
    const y0 = profile[i][0];
    const y1 = profile[i + 1][0];
    if (y <= y0 && y >= y1) {
      const t = (y0 - y) / (y0 - y1);
      return profile[i][1] + (profile[i + 1][1] - profile[i][1]) * t;
    }
  }
  return profile[n - 1][1];
}

/**
 * One half of a shattered lathe: rings from the jagged crack plane to one
 * end, following the profile. Both halves share the same crackNoise so
 * their jagged edges interlock.
 */
export function buildLatheHalf(
  profile: [number, number][],
  crackY: number,
  top: boolean,
  segs = 48,
  rings = 14,
): MeshData {
  const end = top ? profile[0][0] : profile[profile.length - 1][0];
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    const y = top ? crackY + (end - crackY) * t : crackY - (crackY - end) * t;
    const r = profileRadius(profile, y);
    for (let j = 0; j <= segs; j++) {
      const theta = (j / segs) * Math.PI * 2;
      let vy = y;
      if (i === 0) vy = crackY + crackNoise(theta) * Math.min(1, r * 2.2);
      positions.push(Math.cos(theta) * r, vy, Math.sin(theta) * r);
      uvs.push(j / segs, t);
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < segs; j++) {
      const a = i * (segs + 1) + j;
      const b = a + segs + 1;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }

  const pos = new Float32Array(positions);
  const idx = new Uint16Array(indices);
  return {
    positions: pos,
    normals: computeNormals(pos, idx),
    uvs: new Float32Array(uvs),
    indices: idx,
  };
}
function capsuleRadius(yAbs: number, radius: number, midH: number): number {
  if (yAbs <= midH) return radius;
  const t = Math.min((yAbs - midH) / radius, 1);
  return radius * Math.sqrt(Math.max(0, 1 - t * t));
}

/**
 * Smooth capsule (pill) surface: cylindrical mid-section closed by
 * spherical domes at both ends. Normals computed from faces.
 */
export function buildCapsule(radius: number, height: number, segs = 48, rings = 36): MeshData {
  const midH = height / 2 - radius;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= rings; i++) {
    const v = i / rings;
    const y = -height / 2 + v * height;
    const r = capsuleRadius(Math.abs(y), radius, midH);
    for (let j = 0; j <= segs; j++) {
      const u = j / segs;
      const phi = u * Math.PI * 2;
      positions.push(Math.cos(phi) * r, y, Math.sin(phi) * r);
      uvs.push(u, v);
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < segs; j++) {
      const a = i * (segs + 1) + j;
      const b = a + segs + 1;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }

  const pos = new Float32Array(positions);
  const idx = new Uint16Array(indices);
  return {
    positions: pos,
    normals: computeNormals(pos, idx),
    uvs: new Float32Array(uvs),
    indices: idx,
  };
}

/**
 * One half of a shattered capsule: rings from the jagged crack plane to
 * one dome apex (which closes the surface naturally). Both halves share
 * the same crackNoise so their jagged edges interlock.
 */
export function buildCapsuleHalf(
  radius: number,
  height: number,
  crackY: number,
  top: boolean,
  segs = 48,
  rings = 16,
): MeshData {
  const midH = height / 2 - radius;
  const end = top ? height / 2 : -height / 2;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    const y = top ? crackY + (end - crackY) * t : crackY - (crackY - end) * t;
    const r = capsuleRadius(Math.abs(y), radius, midH);
    for (let j = 0; j <= segs; j++) {
      const theta = (j / segs) * Math.PI * 2;
      let vy = y;
      if (i === 0) vy = crackY + crackNoise(theta);
      positions.push(Math.cos(theta) * r, vy, Math.sin(theta) * r);
      uvs.push(j / segs, t);
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < segs; j++) {
      const a = i * (segs + 1) + j;
      const b = a + segs + 1;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }

  const pos = new Float32Array(positions);
  const idx = new Uint16Array(indices);
  return {
    positions: pos,
    normals: computeNormals(pos, idx),
    uvs: new Float32Array(uvs),
    indices: idx,
  };
}

/**
 * One half of the shattered vial: an open glass shell from the jagged
 * crack plane to one end, plus a flat end-cap disc.
 * Both halves share the same crackNoise so their edges interlock.
 */
export function buildHalf(
  radius: number,
  crackY: number,
  top: boolean,
  segs = 48,
  yEnd?: number,
): MeshData {
  const RINGS = 12;
  const end = yEnd ?? (top ? 1.7 : -1.7);
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= RINGS; i++) {
    const t = i / RINGS;
    const y = top ? crackY + (end - crackY) * t : crackY - (crackY - end) * t;
    for (let j = 0; j <= segs; j++) {
      const theta = (j / segs) * Math.PI * 2;
      let vy = y;
      if (i === 0) vy = crackY + crackNoise(theta);
      positions.push(Math.cos(theta) * radius, vy, Math.sin(theta) * radius);
      uvs.push(j / segs, t);
    }
  }
  for (let i = 0; i < RINGS; i++) {
    for (let j = 0; j < segs; j++) {
      const a = i * (segs + 1) + j;
      const b = a + segs + 1;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }

  // end cap disc
  const capCenter = positions.length / 3;
  positions.push(0, end, 0);
  uvs.push(0.5, 0.5);
  for (let j = 0; j <= segs; j++) {
    const theta = (j / segs) * Math.PI * 2;
    positions.push(Math.cos(theta) * radius, end, Math.sin(theta) * radius);
    uvs.push(0.5 + 0.5 * Math.cos(theta), 0.5 + 0.5 * Math.sin(theta));
  }
  for (let j = 0; j < segs; j++) {
    indices.push(capCenter, capCenter + 1 + j, capCenter + 1 + j + 1);
  }

  const pos = new Float32Array(positions);
  const idx = new Uint16Array(indices);
  return {
    positions: pos,
    normals: computeNormals(pos, idx),
    uvs: new Float32Array(uvs),
    indices: idx,
  };
}
