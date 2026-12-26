import type { ProbeGroup } from './collectors';

export interface CanisterVariant {
  seed: string;
  sizeScale: number;
  chamberScale: number;
  capScale: number;
  segmentCount: number;
  goopFill: number;
  dripScale: number;
  dripMask: [boolean, boolean, boolean, boolean];
  flowSpeed: number;
  metalTint: [number, number, number];
  glassColor: [number, number, number];
  rimColor: [number, number, number];
  goopBodyColor: [number, number, number];
  goopGlowColor: [number, number, number];
  skinTint: [number, number, number];
}

function hashGroups(groups: ProbeGroup[]): number {
  let hash = 2166136261;
  const source = groups
    .map((group) => `${group.id}:${group.title}:${group.rows.map((row) => `${row.label}=${row.value}`).join('|')}`)
    .join('||');
  for (let i = 0; i < source.length; i++) {
    hash ^= source.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function random(seed: number) {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const mix = (a: number, b: number, amount: number) => a + (b - a) * amount;

export function deriveCanisterVariant(groups: ProbeGroup[]): CanisterVariant {
  const seedNumber = hashGroups(groups);
  const next = random(seedNumber);
  const palette = [
    {
      body: [0.0, 0.31, 0.07] as [number, number, number],
      glow: [0.04, 1.0, 0.14] as [number, number, number],
      rim: [0.08, 0.9, 0.78] as [number, number, number],
      glass: [0.012, 0.1, 0.06] as [number, number, number],
    },
    {
      body: [0.0, 0.25, 0.12] as [number, number, number],
      glow: [0.08, 0.95, 0.3] as [number, number, number],
      rim: [0.05, 0.78, 0.95] as [number, number, number],
      glass: [0.01, 0.09, 0.08] as [number, number, number],
    },
    {
      body: [0.04, 0.3, 0.025] as [number, number, number],
      glow: [0.35, 1.0, 0.03] as [number, number, number],
      rim: [0.08, 1.0, 0.55] as [number, number, number],
      glass: [0.02, 0.12, 0.05] as [number, number, number],
    },
  ][Math.floor(next() * 3)];

  const metal = 0.86 + next() * 0.24;
  const mask: [boolean, boolean, boolean, boolean] = [
    next() > 0.08,
    next() > 0.18,
    next() > 0.3,
    next() > 0.42,
  ];

  return {
    seed: seedNumber.toString(16).padStart(8, '0'),
    sizeScale: mix(0.92, 1.1, next()),
    chamberScale: mix(0.94, 1.08, next()),
    capScale: mix(0.92, 1.1, next()),
    segmentCount: [12, 16, 20, 24][Math.floor(next() * 4)],
    goopFill: mix(0.72, 0.98, next()),
    dripScale: mix(0.7, 1.35, next()),
    dripMask: mask,
    flowSpeed: mix(0.65, 1.45, next()),
    metalTint: [metal, metal * (0.9 + next() * 0.16), metal * (0.88 + next() * 0.18)],
    glassColor: palette.glass,
    rimColor: palette.rim,
    goopBodyColor: palette.body,
    goopGlowColor: palette.glow,
    skinTint: [0.94 + next() * 0.1, 0.94 + next() * 0.1, 0.9 + next() * 0.12],
  };
}
