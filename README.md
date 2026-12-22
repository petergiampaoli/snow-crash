# snow-crash

An interactive pixel-art WebGL piece: a glowing green containment capsule rendered at low resolution and upscaled with nearest-neighbor filtering, modeled on the reference art in `refrence image for canister/`.

## The design

- **Capsule (pill) body** — dark green glass shell with cyan rim highlights, no metal caps or seams.
- **Glowing core** — a bright neon-green liquid mass fills the capsule; matrix glyphs rain inside with a vintage CRT treatment (scanlines, chromatic aberration, phosphor flicker).
- **Pixelated** — the scene renders into a low-res framebuffer (~30% size) and is blitted up with NEAREST filtering, so the whole piece reads as pixel art.
- Background near-black with a faint blue tint.

## Interaction

- **Hold the canister** — pressure builds invisibly; the vial shakes harder.
- **Drag while holding** — spin the capsule in 3D; it keeps floating with inertia.
- **6.66 seconds of uninterrupted hold** — the capsule cracks like an egg into two pieces and spills QR codes.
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
