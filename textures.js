import * as THREE from 'three';

const loader = new THREE.TextureLoader();
const baseTextureCache = new Map();
const derivedTextureCache = new Map();
const proceduralCache = new Map();

let maxAnisotropy = 4;
export function setMaxTextureAnisotropy(max) {
  maxAnisotropy = Math.max(1, Math.min(8, max || 4));
}

function configureTexture(tex, repeat = [1, 1], srgb = true) {
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat[0], repeat[1]);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function loadExternalTexture(path, repeat = [1, 1], srgb = true) {
  const key = `${path}|${repeat[0]}x${repeat[1]}|${srgb ? 'srgb' : 'lin'}`;
  if (derivedTextureCache.has(key)) {
    return derivedTextureCache.get(key);
  }
  let entry = baseTextureCache.get(path);
  if (!entry) {
    entry = { tex: null, loaded: false, clones: [] };
    entry.tex = loader.load(path, () => {
      entry.loaded = true;
      for (const clone of entry.clones) {
        clone.needsUpdate = true;
      }
      entry.clones.length = 0;
    });
    baseTextureCache.set(path, entry);
  }
  const canReuseBase = repeat[0] === 1 && repeat[1] === 1 && srgb && !derivedTextureCache.has(`${path}|1x1|srgb`);
  const tex = canReuseBase ? entry.tex : entry.tex.clone();
  configureTexture(tex, repeat, srgb);
  if (tex !== entry.tex) {
    if (entry.loaded) {
      tex.needsUpdate = true;
    } else {
      entry.clones.push(tex);
    }
  }
  derivedTextureCache.set(key, tex);
  return tex;
}

function makeCanvasTexture(key, width, height, drawFn, repeat = [1, 1], srgb = true) {
  const cacheKey = `${key}|${repeat[0]}x${repeat[1]}|${srgb ? 'srgb' : 'lin'}`;
  if (proceduralCache.has(cacheKey)) {
    return proceduralCache.get(cacheKey);
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  drawFn(ctx, width, height);
  const tex = new THREE.CanvasTexture(canvas);
  configureTexture(tex, repeat, srgb);
  tex.needsUpdate = true;
  proceduralCache.set(cacheKey, tex);
  return tex;
}

function hash2(x, y, seed = 1) {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

/**
 * Generates a linear grayscale height/bump map (NoColorSpace) suited to each surface class.
 */
function createLinearHeightMap(kind, repeat = [2, 2]) {
  return makeCanvasTexture(`bump:${kind}`, 256, 256, (ctx, w, h) => {
    const img = ctx.createImageData(w, h);
    const data = img.data;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let v = 0.5;
        const u = x / w;
        const t = y / h;
        if (kind === 'wood') {
          const plank = Math.abs(((t * 6) % 1) - 0.5) < 0.47 ? 1.0 : 0.18;
          const grain = 0.5 + 0.3 * Math.sin((t * 48 + Math.sin(u * Math.PI * 4) * 0.6) * Math.PI * 2)
            + 0.14 * (hash2(x, Math.floor(y * 0.25), 3) - 0.5);
          v = plank * (0.35 + 0.65 * grain);
        } else if (kind === 'plaster') {
          const coarse = hash2(Math.floor(x / 4), Math.floor(y / 4), 7);
          const fine = hash2(x, y, 11);
          const trowel = 0.5 + 0.18 * Math.sin(u * Math.PI * 6 + Math.cos(t * Math.PI * 4));
          v = 0.42 * trowel + 0.34 * coarse + 0.24 * fine;
        } else if (kind === 'fabric') {
          const warp = Math.sin(u * Math.PI * 64) * 0.5 + 0.5;
          const weft = Math.sin(t * Math.PI * 64) * 0.5 + 0.5;
          const weave = ((Math.floor(x / 4) + Math.floor(y / 4)) & 1) ? warp : weft;
          v = 0.25 + 0.55 * weave + 0.2 * hash2(x, y, 19);
        } else if (kind === 'metal') {
          const streak = hash2(Math.floor(x / 16), y, 23);
          const micro = hash2(x, y, 29);
          v = 0.35 + 0.5 * streak + 0.15 * micro;
        } else if (kind === 'leather') {
          const cx = Math.floor(x / 6);
          const cy = Math.floor(y / 6);
          const fx = (x % 6) / 6 - 0.5;
          const fy = (y % 6) / 6 - 0.5;
          const pebble = 1.0 - Math.min(1.0, Math.sqrt(fx * fx + fy * fy) * 1.85);
          v = 0.28 + 0.52 * pebble * (0.7 + 0.3 * hash2(cx, cy, 31)) + 0.12 * hash2(x, y, 37);
        } else if (kind === 'asphalt') {
          const agg = hash2(Math.floor(x / 2), Math.floor(y / 2), 41);
          const fine = hash2(x, y, 43);
          v = 0.25 + 0.45 * agg + 0.3 * fine;
        }
        const byte = Math.max(0, Math.min(255, Math.round(v * 255)));
        const idx = (y * w + x) * 4;
        data[idx] = byte;
        data[idx + 1] = byte;
        data[idx + 2] = byte;
        data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }, repeat, false);
}

export function createWoodTextures(style = 'oak', repeat = [3, 2]) {
  const bumpMap = createLinearHeightMap('wood', repeat);
  if (style === 'birch') {
    const map = makeCanvasTexture('albedo:birch', 256, 256, (ctx, w, h) => {
      ctx.fillStyle = '#dec9a4';
      ctx.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y += 2) {
        const wave = Math.sin((y / h) * Math.PI * 16) * 10;
        const alpha = 0.05 + 0.06 * hash2(1, y, 5);
        ctx.fillStyle = `rgba(148, 114, 72, ${alpha.toFixed(3)})`;
        ctx.fillRect(0, y, w, 2);
        if (y % 42 === 0) {
          ctx.fillStyle = 'rgba(115, 84, 48, 0.22)';
          ctx.fillRect(0, y, w, 1);
        }
        if (y % 18 === 0) {
          ctx.fillStyle = 'rgba(255, 246, 230, 0.08)';
          ctx.fillRect(0, (y + wave + h) % h, w, 3);
        }
      }
    }, repeat, true);
    return { map, bumpMap };
  }
  const file = style === 'walnut'
    ? './assets/textures/walnut-wood.jpg'
    : './assets/textures/oak-floor.jpg';
  const map = loadExternalTexture(file, repeat, true);
  return { map, bumpMap };
}

export function createPlasterTextures(repeat = [2, 1]) {
  const map = loadExternalTexture('./assets/textures/plaster-wall.jpg', repeat, true);
  const bumpMap = createLinearHeightMap('plaster', repeat);
  return { map, bumpMap };
}

export function createFabricTexture(_baseHex = '#334155', repeat = [3, 3]) {
  const map = loadExternalTexture('./assets/textures/slate-fabric.jpg', repeat, true);
  const bumpMap = createLinearHeightMap('fabric', repeat);
  return { map, bumpMap };
}

export function createModernRugTexture() {
  return loadExternalTexture('./assets/textures/modern-rug.jpg', [1, 1], true);
}

export function createCardboardTexture() {
  return loadExternalTexture('./assets/textures/cardboard.jpg', [1, 1], true);
}

export function createBrushedMetalTexture(baseHex = '#334155', repeat = [2, 2]) {
  const map = makeCanvasTexture(`albedo:metal:${baseHex}`, 256, 256, (ctx, w, h) => {
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y++) {
      const lum = hash2(3, y, 53);
      ctx.fillStyle = lum > 0.5
        ? `rgba(255,255,255,${((lum - 0.5) * 0.22).toFixed(3)})`
        : `rgba(0,0,0,${((0.5 - lum) * 0.26).toFixed(3)})`;
      ctx.fillRect(0, y, w, 1);
    }
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, 'rgba(255,255,255,0.08)');
    grad.addColorStop(0.5, 'rgba(0,0,0,0.06)');
    grad.addColorStop(1, 'rgba(255,255,255,0.08)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }, repeat, true);
  return map;
}

export function createBrushedMetalBumpMap(repeat = [2, 2]) {
  return createLinearHeightMap('metal', repeat);
}

export function createModernArtTexture(bgHex = '#f8fafc', accentA = '#0284c7', accentB = '#f97316') {
  return makeCanvasTexture(`albedo:art:${bgHex}:${accentA}:${accentB}`, 256, 256, (ctx, w, h) => {
    ctx.fillStyle = bgHex;
    ctx.fillRect(0, 0, w, h);

    // Subtle linen canvas grain
    for (let i = 0; i < 64; i++) {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.03)';
      ctx.fillRect(0, i * 4, w, 1);
      ctx.fillRect(i * 4, 0, 1, h);
    }

    // Mid-century geometric abstract blocks
    ctx.fillStyle = accentA;
    ctx.beginPath();
    ctx.arc(w * 0.36, h * 0.44, w * 0.28, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = accentB;
    ctx.fillRect(w * 0.48, h * 0.32, w * 0.38, h * 0.46);

    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(w * 0.16, h * 0.78);
    ctx.lineTo(w * 0.84, h * 0.24);
    ctx.stroke();

    // Inner mat border
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.18)';
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, w - 10, h - 10);
  }, [1, 1], true);
}

export function createFoliageTexture() {
  return makeCanvasTexture('albedo:foliage', 256, 256, (ctx, w, h) => {
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#2d6a3e');
    grad.addColorStop(0.5, '#1f5630');
    grad.addColorStop(1, '#163d22');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Central leaf midrib and lateral veins
    ctx.strokeStyle = 'rgba(134, 239, 172, 0.35)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(w * 0.5, 0);
    ctx.lineTo(w * 0.5, h);
    ctx.stroke();

    ctx.lineWidth = 1.6;
    for (let y = 16; y < h; y += 22) {
      ctx.beginPath();
      ctx.moveTo(w * 0.5, y);
      ctx.lineTo(w * 0.08, y - 16);
      ctx.moveTo(w * 0.5, y);
      ctx.lineTo(w * 0.92, y - 16);
      ctx.stroke();
    }

    for (let i = 0; i < 400; i++) {
      const x = hash2(i, 1, 71) * w;
      const y = hash2(i, 2, 73) * h;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(167, 243, 208, 0.07)' : 'rgba(5, 46, 22, 0.12)';
      ctx.fillRect(x, y, 4, 4);
    }
  }, [1, 1], true);
}

export function createLeatherTexture(baseHex = '#7f1d1d', repeat = [2, 2]) {
  const map = makeCanvasTexture(`albedo:leather:${baseHex}`, 256, 256, (ctx, w, h) => {
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, w, h);
    for (let cy = 0; cy < h; cy += 6) {
      for (let cx = 0; cx < w; cx += 6) {
        const n = hash2(cx, cy, 83);
        ctx.fillStyle = n > 0.5
          ? `rgba(255,220,210,${((n - 0.5) * 0.16).toFixed(3)})`
          : `rgba(10,0,0,${((0.5 - n) * 0.24).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(cx + 3, cy + 3, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // Subtle vertical seam lines
    ctx.strokeStyle = 'rgba(0,0,0,0.22)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(w * 0.5, 0);
    ctx.lineTo(w * 0.5, h);
    ctx.stroke();
  }, repeat, true);
  return map;
}

export function createLeatherBumpMap(repeat = [2, 2]) {
  return createLinearHeightMap('leather', repeat);
}

export function createAsphaltTextures(repeat = [12, 3]) {
  const map = makeCanvasTexture('albedo:asphalt', 256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#1b202b';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 2400; i++) {
      const x = hash2(i, 1, 97) * w;
      const y = hash2(i, 2, 101) * h;
      const b = hash2(i, 3, 103);
      ctx.fillStyle = b > 0.55
        ? `rgba(148,163,184,${(0.05 + b * 0.08).toFixed(3)})`
        : `rgba(5,8,14,${(0.12 + (1 - b) * 0.16).toFixed(3)})`;
      ctx.fillRect(x, y, 2, 2);
    }
  }, repeat, true);
  const bumpMap = createLinearHeightMap('asphalt', repeat);
  return { map, bumpMap };
}

export function createGrassTextures(repeat = [18, 14]) {
  const map = makeCanvasTexture('albedo:grass', 256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#16261c';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 2200; i++) {
      const x = hash2(i, 1, 109) * w;
      const y = hash2(i, 2, 113) * h;
      const b = hash2(i, 3, 127);
      ctx.fillStyle = b > 0.5
        ? `rgba(52, 92, 58, ${(0.12 + b * 0.14).toFixed(3)})`
        : `rgba(12, 26, 17, ${(0.18 + (1 - b) * 0.18).toFixed(3)})`;
      ctx.fillRect(x, y, 2, 5);
    }
  }, repeat, true);
  const bumpMap = createLinearHeightMap('plaster', repeat);
  return { map, bumpMap };
}

export function createConcreteTextures(repeat = [4, 2]) {
  const map = makeCanvasTexture('albedo:concrete', 256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#313a4a';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 1200; i++) {
      const x = hash2(i, 1, 131) * w;
      const y = hash2(i, 2, 137) * h;
      const b = hash2(i, 3, 139);
      ctx.fillStyle = b > 0.5 ? 'rgba(226,232,240,0.06)' : 'rgba(15,23,42,0.1)';
      ctx.fillRect(x, y, 3, 3);
    }
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.35)';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, w - 2, h - 2);
  }, repeat, true);
  const bumpMap = createLinearHeightMap('plaster', repeat);
  return { map, bumpMap };
}
