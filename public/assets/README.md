# High-Fidelity `.glb`, `.hdr` & PBR Asset Drop-In Guide

This folder connects directly to `engine/asset-loader.js` (`AssetPipeline`). Any asset you drop in and reference in `manifest.json` automatically replaces its procedural placeholder at startup — no code changes required.

## Recommended Free CC0 Sources (Photoreal WebGL Quality)
- **360° `.hdr` Skies (IBL):** [Poly Haven HDRIs](https://polyhaven.com/hdris) — download **2K `.hdr`** (e.g., `kloofendal_48d_partly_cloudy_puresky_2k.hdr`), save to `public/assets/hdri/sky_2k.hdr`, and set `"hdri": { "url": "/assets/hdri/sky_2k.hdr" }`.
- **2K Photoscanned PBR Textures:** [Poly Haven Textures](https://polyhaven.com/textures) or [AmbientCG](https://ambientcg.com) — download **1K/2K JPG** sets (`Color` -> `map`, `NormalGL` -> `normalMap`, `Roughness` -> `roughnessMap`, `AmbientOcclusion` -> `aoMap`) into `public/assets/textures/` for `grass`, `asphalt`, and `concrete`.
- **Characters (Skinned `.glb`):** [Mixamo](https://www.mixamo.com) (export as GLB via Blender with `Idle`, `Run`, `Jump`, `Punch`, `Crouch`, `Death` clips) -> `public/assets/models/fighter.glb`.
- **Buildings, Vehicles & Trees (`.glb`):** [Poly Haven Models](https://polyhaven.com/models), [Quaternius](https://quaternius.com), or Blender Draco-compressed `.glb` exports (`gltf-transform draco input.glb output.glb`).

## Live Hot-Swap in Browser Console
You can test any asset live without restarting:
```js
await window.__firesim.loadHDRI('/assets/hdri/sky_2k.hdr');
await window.__firesim.loadModel('jeepney', '/assets/models/jeepney.glb', { targetHeight: 2.25 });
```
