import { useEffect, useRef } from 'react';
import { FLOOD_COLS, FLOOD_SCROLL_PX_PER_SEC, makeTileSet, renderQRRow } from '../qr/tiles';

/**
 * Full-screen, forced-scrolling wall of decorative QR codes.
 * Renders with a ring buffer of row canvases: the scroll is visually
 * infinite but memory stays constant. Pauses while the tab is hidden.
 */
export default function QRFlood() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const tiles = makeTileSet(48);
    let rows: HTMLCanvasElement[] = [];
    let offset = 0;
    let cell = 0;
    let raf = 0;
    let last = performance.now();
    let running = true;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.floor(window.innerWidth * dpr);
      canvas.height = Math.floor(window.innerHeight * dpr);
      cell = canvas.width / FLOOD_COLS;
      const rowCount = Math.ceil(canvas.height / cell) + 2;
      rows = [];
      for (let i = 0; i < rowCount; i++) {
        const row = document.createElement('canvas');
        row.width = canvas.width;
        row.height = Math.ceil(cell);
        renderQRRow(row, cell, tiles);
        rows.push(row);
      }
      offset = 0;
    };

    const frame = (now: number) => {
      if (!running) return;
      const dt = Math.min((now - last) / 1000, 0.1);
      last = now;
      offset += FLOOD_SCROLL_PX_PER_SEC * dt;
      if (offset >= cell) {
        offset -= cell;
        const recycled = rows.shift();
        if (recycled) {
          renderQRRow(recycled, cell, tiles);
          rows.push(recycled);
        }
      }
      ctx.imageSmoothingEnabled = false;
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      for (let i = 0; i < rows.length; i++) {
        ctx.drawImage(rows[i], 0, i * cell - offset);
      }
      raf = requestAnimationFrame(frame);
    };

    const onVisibility = () => {
      if (document.hidden) {
        running = false;
        cancelAnimationFrame(raf);
      } else if (!running) {
        running = true;
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    };

    resize();
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', onVisibility);
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  return (
    <div className="flood">
      <canvas ref={canvasRef} className="flood-canvas" />
    </div>
  );
}
