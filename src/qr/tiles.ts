// Decorative QR code tiles. The codes are random bit-matrices with finder
// patterns, so they read as QR codes but do not encode anything valid.

export const QR_MODULES = 21;
export const FLOOD_COLS = 50;
export const FLOOD_SCROLL_PX_PER_SEC = 130;

export function makeQRGrid(): Uint8Array {
  const n = QR_MODULES;
  const g = new Uint8Array(n * n);
  for (let i = 0; i < g.length; i++) g[i] = Math.random() < 0.5 ? 1 : 0;

  const drawFinder = (r0: number, c0: number) => {
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 7; c++) {
        const border = r === 0 || r === 6 || c === 0 || c === 6;
        const core = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        g[(r0 + r) * n + (c0 + c)] = border || core ? 1 : 0;
      }
    }
    // white separator ring
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const rr = r0 + r;
        const cc = c0 + c;
        if (rr < 0 || rr >= n || cc < 0 || cc >= n) continue;
        if (r < 0 || r > 6 || c < 0 || c > 6) g[rr * n + cc] = 0;
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, n - 7);
  drawFinder(n - 7, 0);

  // timing patterns
  for (let i = 8; i < n - 8; i++) {
    g[6 * n + i] = i % 2 === 0 ? 1 : 0;
    g[i * n + 6] = i % 2 === 0 ? 1 : 0;
  }

  return g;
}

export function makeTileCanvas(size = 84): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);
  const grid = makeQRGrid();
  const m = size / QR_MODULES;
  ctx.fillStyle = '#000000';
  for (let r = 0; r < QR_MODULES; r++) {
    for (let c = 0; c < QR_MODULES; c++) {
      if (grid[r * QR_MODULES + c]) {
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
