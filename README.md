# snow-crash

An interactive pixel-art WebGL piece: a rotatable 3D containment canister rendered at low resolution and upscaled with nearest-neighbor filtering, modeled on the reference art in `refrence image for canister/`.

## The design

- **Industrial canister** — layered dark metal top and bottom housings, a straight translucent glass chamber, side rails, top block, indicator panel, and pixel sparks.
- **Virus goop** — opaque neon-green matrix liquid with a flat meniscus and hanging drips; slow hot-wax deformation follows orbit momentum.
- **Reference fidelity** — the supplied canister artwork is cropped into a cylindrical skin: the front half maps left-to-right and the back half mirrors it around the real 3D structure.
- **Pixelated** — the scene renders into a low-res framebuffer (~30% size) and is blitted up with NEAREST filtering, so the whole piece reads as pixel art.
- Background near-black with a faint blue tint.

## Interaction

- **Hold the canister** — pressure builds invisibly; the vial shakes harder.
- **Drag while holding** — directly orbit the canister in 3D; release springs it back to the idle pose.
- **Fully rotatable** — orbit around the complete 3D object with drag; the reference-facing view preserves the supplied artwork exactly.
- **Tuning panel** — adjust hold and orbit sensitivity live. Releasing the pointer smoothly returns the canister to its 15° idle pose.
- **6.66 seconds of uninterrupted hold** — the canister cracks like an egg into two pieces and spills QR codes.
- The spill becomes a **full-screen wall of black-and-white QR codes, 50 across, scrolling forever**.

There is no exit button and no countdown. To stop the piece, close the tab or navigate away.

Press **I** to toggle the source reference image as a visual alignment overlay.

The **SYS://CACHE** directory opens by default in the upper-right. It reads
browser-exposed values locally only, makes no requests, and never asks for
permissions. Press **D** to hide/show it; use **FULL DUMP** for the extended
same-origin enumeration.

The canister derives a bounded visual seed from the local enumeration. Size,
faceting, glass tint, rim color, goop palette, fill, drip pattern, and flow
rate can therefore differ per browser profile without sending or storing the
underlying values.

The **FORM://MATERIAL** panel provides live controls for length/depth, width,
height, exterior/interior/light colors, and round/square/triangle/hex glass
geometry.

## Details

- Hold time always runs while the pointer is down — spinning does not pause the countdown.
- QR codes are decorative: random bit-matrices with finder patterns. They do not encode anything valid.
- The QR flood uses a recycled ring-buffer renderer: visually infinite, memory-constant, pauses when the tab is hidden.
- No audio, no remote requests; the reference image is bundled locally.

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
