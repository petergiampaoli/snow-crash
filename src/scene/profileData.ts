// Exact geometry data extracted from "refrence image for canister/canister.png"
// via pixel analysis (see commit history). Pixel coordinates are converted to
// world units so the lathed silhouette matches the image 1:1.

const PX_SCALE = 0.00293; // pixels -> world units
const PX_CENTER_Y = 504.5; // vertical center of the flask in image pixels

const toWorld = (points: [number, number][]): [number, number][] =>
  points.map(([y, r]) => [(PX_CENTER_Y - y) * PX_SCALE, r * PX_SCALE]);

// Flask shell outline: narrow neck, flare, barrel body, rounded bottom.
// [image y, radius in px] — top to bottom.
const SHELL_PX: [number, number][] = [
  [191, 0],
  [196, 90],
  [200, 93],
  [204, 94],
  [208, 94],
  [212, 94],
  [216, 94],
  [220, 93],
  [224, 127],
  [228, 157],
  [236, 162],
  [244, 166],
  [276, 165],
  [300, 164],
  [332, 164],
  [356, 169],
  [388, 186],
  [428, 193],
  [468, 198],
  [528, 201],
  [592, 197],
  [660, 197],
  [700, 192],
  [748, 176],
  [784, 158],
  [800, 157],
  [807, 90],
  [811, 40],
  [813, 0],
];

// Liquid mass: bright-region envelope. Fills from just below the neck's
// flare down into the bottom dome, with a rounded meniscus at the top.
const LIQUID_PX: [number, number][] = [
  [296, 0],
  [304, 19],
  [312, 80],
  [320, 80],
  [336, 114],
  [344, 150],
  [400, 150],
  [460, 152],
  [560, 148],
  [660, 148],
  [700, 155],
  [740, 154],
  [748, 120],
  [756, 80],
  [764, 60],
  [772, 40],
  [780, 20],
  [784, 0],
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
