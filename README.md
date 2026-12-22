# snow-crash

An interactive WebGL art piece: a containment canister (TCRI homage) holding a matrix-rain liquid rendered with a vintage CRT look. Hold it long enough and it breaches.

## Interaction

- **Hold the canister** — pressure builds invisibly; the vial shakes harder and the liquid shifts green to red.
- **Drag while holding** — spin the vial in 3D; it keeps floating with inertia, 360° on any axis.
- **6.66 seconds of uninterrupted hold** — the vial cracks like an egg into two pieces and spills QR codes like liquid.
- The spill becomes a **full-screen wall of black-and-white QR codes, 50 across, scrolling forever**.

There is no exit button and no countdown. To stop the piece, close the tab or navigate away.

## Details

- Hold time always runs while the pointer is down — spinning does not pause the countdown.
- QR codes are decorative: random bit-matrices with finder patterns. They do not encode anything valid.
- The QR flood uses a recycled ring-buffer renderer: visually infinite, memory-constant, pauses when the tab is hidden.
- No audio, no external assets, no network requests.

## Stack

- Vite + React + TypeScript
- Custom WebGL2 renderer (~10 KB of hand-rolled GL — no 3D framework)
- Procedural GLSL matrix liquid (scanlines, chromatic aberration, phosphor flicker)
- Canvas-based QR flood engine

## Run

```sh
npm install
npm run dev
```

Build for production:

```sh
npm run build
npm run preview
```
