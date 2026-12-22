// Decorative QR code tiles. The codes are random bit-matrices with
// randomized grid sizes, finder-pattern counts/sizes/positions, timing
// patterns, and occasional inversion — so they read as QR codes without
// encoding anything valid, and no two tiles look alike.

export const FLOOD_COLS = 50;
export const FLOOD_SCROLL_PX_PER_SEC = 260;

export interface QRGrid {
  n: number;
  grid: Uint8Array;
  inverted: boolean;
}

export function makeQRGrid(): QRGrid {
  const n = 17 + 2 * Math.floor(Math.random() * 4); // 17, 19, 21, 23
  const grid = new Uint8Array(n * n);
  for (let i = 0; i < grid.length; i++) grid[i] = Math.random() < 0.5 ? 1 : 0;

  const finderSize = Math.random() < 0.5 ? 5 : 7;

  const drawFinder = (r0: number, c0: number) => {
    const f = finderSize;
    for (let r = 0; r < f; r++) {
      for (let c = 0; c < f; c++) {
        const border = r === 0 || r === f - 1 || c === 0 || c === f - 1;
        const core = r >= 2 && r <= f - 3 && c >= 2 && c <= f - 3;
        grid[(r0 + r) * n + (c0 + c)] = border || core ? 1 : 0;
      }
    }
    // white separator ring
    for (let r = -1; r <= f; r++) {
      for (let c = -1; c <= f; c++) {
        const rr = r0 + r;
        const cc = c0 + c;
        if (rr < 0 || rr >= n || cc < 0 || cc >= n) continue;
        if (r < 0 || r > f - 1 || c < 0 || c > f - 1) grid[rr * n + cc] = 0;
      }
    }
  };

  // randomized subset of corners, in random order
  const corners: [number, number][] = [
    [0, 0],
    [0, n - finderSize],
    [n - finderSize, 0],
  ];
  for (let i = corners.length - 1; i > 0; i--) {
    const j = (Math.random() * (i + 1)) | 0;
    const tmp = corners[i];
    corners[i] = corners[j];
    corners[j] = tmp;
  }
  const roll = Math.random();
  let keep: number;
  if (roll < 0.12) keep = 0;
  else if (roll < 0.45) keep = 1;
  else if (roll < 0.8) keep = 2;
  else keep = 3;
  for (let i = 0; i < keep; i++) drawFinder(corners[i][0], corners[i][1]);

  // randomized timing pattern
  if (Math.random() < 0.7) {
    const t0 = 6;
    for (let i = 8; i < n - 8; i++) {
      grid[t0 * n + i] = i % 2 === 0 ? 1 : 0;
      grid[i * n + t0] = i % 2 === 0 ? 1 : 0;
    }
  }

  // occasional inversion: white modules on black
  const inverted = Math.random() < 0.18;
  if (inverted) {
    for (let i = 0; i < grid.length; i++) grid[i] = grid[i] === 1 ? 0 : 1;
  }

  return { n, grid, inverted };
}

export function makeTileCanvas(size = 84): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const { n, grid, inverted } = makeQRGrid();
  ctx.fillStyle = inverted ? '#000000' : '#ffffff';
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = inverted ? '#ffffff' : '#000000';
  const m = size / n;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (grid[r * n + c]) {
        ctx.fillRect(Math.floor(c * m), Math.floor(r * m), Math.ceil(m), Math.ceil(m));
      }
    }
  }
  return canvas;
}

export function makeTileSet(count = 48): HTMLCanvasElement[] {
  const tiles: HTMLCanvasElement[] = [];
  for (let i = 0; i < count; i++) tiles.push(makeTileCanvas(84));
  return tiles;
}

/** Fill a full-width row canvas with FLOOD_COLS random tiles. */
export function renderQRRow(
  row: HTMLCanvasElement,
  cell: number,
  tiles: HTMLCanvasElement[],
): void {
  const ctx = row.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, row.width, row.height);
  for (let i = 0; i < FLOOD_COLS; i++) {
    const tile = tiles[(Math.random() * tiles.length) | 0];
    ctx.drawImage(tile, Math.floor(i * cell), 0, Math.ceil(cell), row.height);
  }
}
