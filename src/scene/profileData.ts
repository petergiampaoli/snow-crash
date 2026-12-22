// Exact geometry data extracted from "refrence image for canister/canister.png"
// via pixel analysis (see commit history). Pixel coordinates are converted to
// world units so the lathed silhouette matches the image 1:1.

const PX_SCALE = 0.00293; // pixels -> world units
const PX_CENTER_Y = 504.5; // vertical center of the flask in image pixels

const toWorld = (points: [number, number][]): [number, number][] =>
  points.map(([y, r]) => [(PX_CENTER_Y - y) * PX_SCALE, r * PX_SCALE]);

// Flask shell outline: narrow neck, flare, STRAIGHT body, rounded bottom.
// [image y, radius in px] — top to bottom. (The apparent "bulge" in the
// raw pixel outline was the liquid's glow bleeding past the glass edge.)
const SHELL_PX: [number, number][] = [
  [191, 0],
  [196, 90],
  [200, 93],
  [204, 94],
  [208, 94],
  [212, 94],
  [216, 94],
  [220, 93],
  [224, 120],
  [228, 155],
  [236, 166],
  [300, 166],
  [500, 166],
  [660, 166],
  [700, 165],
  [740, 156],
  [770, 138],
  [795, 105],
  [806, 60],
  [811, 25],
  [813, 0],
];

// Liquid mass: opaque wax filling from just below the neck's flare down
// into the bottom dome, with a rounded meniscus at the top.
const LIQUID_PX: [number, number][] = [
  [296, 0],
  [304, 19],
  [312, 80],
  [320, 80],
  [336, 114],
  [344, 150],
  [460, 150],
  [660, 148],
  [700, 150],
  [740, 145],
  [756, 110],
  [770, 70],
  [778, 30],
  [782, 0],
];

export const SHELL_PROFILE: [number, number][] = toWorld(SHELL_PX);
export const LIQUID_PROFILE: [number, number][] = toWorld(LIQUID_PX);

// Crack through the liquid, slightly below mid-body (image y=560).
export const CRACK_Y = (PX_CENTER_Y - 560) * PX_SCALE;

// Cast shadow below the flask (from the image: y 816-876, r ~224px,
// shifted slightly +x because the light comes from the left).
export const SHADOW_Y = (PX_CENTER_Y - 846) * PX_SCALE;
export const SHADOW_R = 224 * PX_SCALE;
export const SHADOW_X = 13 * PX_SCALE;
