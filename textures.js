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

function drawInkSplat(ctx, cx, cy, r, color, seed = 1) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  const lobes = 14;
  for (let i = 0; i <= lobes; i++) {
    const a = (i / lobes) * Math.PI * 2;
    const rad = r * (0.68 + 0.45 * hash2(i, seed, 19));
    const px = cx + Math.cos(a) * rad;
    const py = cy + Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  for (let d = 0; d < 7; d++) {
    const a = hash2(d, seed, 29) * Math.PI * 2;
    const dist = r * (1.05 + 0.58 * hash2(d, seed, 37));
    const dr = r * (0.09 + 0.14 * hash2(d, seed, 43));
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * dist, cy + Math.sin(a) * dist, dr, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

export function createModernArtTexture(bgHex = '#fffdf5', accentA = '#00d4ff', accentB = '#ff1e8a') {
  return makeCanvasTexture(`albedo:art:splat:${bgHex}:${accentA}:${accentB}`, 256, 256, (ctx, w, h) => {
    ctx.fillStyle = bgHex;
    ctx.fillRect(0, 0, w, h);

    // Subtle diagonal Splatoon street-poster halftone stripes
    ctx.fillStyle = 'rgba(15, 23, 42, 0.06)';
    for (let i = -h; i < w + h; i += 18) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + 8, 0);
      ctx.lineTo(i - h + 8, h);
      ctx.lineTo(i - h, h);
      ctx.closePath();
      ctx.fill();
    }

    // Bold Splatoon ink splatters + graphic arrow decals
    drawInkSplat(ctx, w * 0.34, h * 0.42, w * 0.24, accentA, 3);
    drawInkSplat(ctx, w * 0.68, h * 0.62, w * 0.20, accentB, 7);
    drawInkSplat(ctx, w * 0.72, h * 0.24, w * 0.10, '#ffe600', 11);

    // Chunky graphic slash + street-art chevron accents
    ctx.strokeStyle = '#14151f';
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(w * 0.14, h * 0.80);
    ctx.lineTo(w * 0.86, h * 0.22);
    ctx.stroke();

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(w * 0.14, h * 0.80);
    ctx.lineTo(w * 0.86, h * 0.22);
    ctx.stroke();

    // Bold ink frame border
    ctx.strokeStyle = '#14151f';
    ctx.lineWidth = 12;
    ctx.strokeRect(6, 6, w - 12, h - 12);
  }, [1, 1], true);
}

export function createFoliageTexture() {
  return makeCanvasTexture('albedo:foliage:splat', 256, 256, (ctx, w, h) => {
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#5ef56c');
    grad.addColorStop(0.5, '#22d35e');
    grad.addColorStop(1, '#0d9458');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Crisp cel-style leaf midrib and graphic veins
    ctx.strokeStyle = 'rgba(217, 255, 168, 0.65)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(w * 0.5, 0);
    ctx.lineTo(w * 0.5, h);
    ctx.stroke();

    ctx.lineWidth = 2.4;
    for (let y = 18; y < h; y += 26) {
      ctx.beginPath();
      ctx.moveTo(w * 0.5, y);
      ctx.lineTo(w * 0.08, y - 16);
      ctx.moveTo(w * 0.5, y);
      ctx.lineTo(w * 0.92, y - 16);
      ctx.stroke();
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
  const map = makeCanvasTexture('albedo:asphalt:splat', 256, 256, (ctx, w, h) => {
    // Clean sunlit Inkopolis blue-slate skatepark asphalt with crisp graphic texture & subtle street paint flecks
    ctx.fillStyle = '#47556b';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 1400; i++) {
      const x = hash2(i, 1, 97) * w;
      const y = hash2(i, 2, 101) * h;
      const b = hash2(i, 3, 103);
      ctx.fillStyle = b > 0.52
        ? `rgba(186, 214, 245, ${(0.06 + b * 0.09).toFixed(3)})`
        : `rgba(28, 36, 56, ${(0.09 + (1 - b) * 0.12).toFixed(3)})`;
      ctx.fillRect(x, y, 3, 3);
    }
    // Playful subtle Splatoon street-art paint drips along asphalt
    drawInkSplat(ctx, w * 0.24, h * 0.30, 12, 'rgba(255, 30, 138, 0.22)', 5);
    drawInkSplat(ctx, w * 0.76, h * 0.72, 14, 'rgba(0, 212, 255, 0.22)', 9);
    drawInkSplat(ctx, w * 0.62, h * 0.22, 9, 'rgba(163, 255, 0, 0.20)', 13);
  }, repeat, true);
  const bumpMap = createLinearHeightMap('asphalt', repeat);
  return { map, bumpMap };
}

export function createGrassTextures(repeat = [18, 14]) {
  const map = makeCanvasTexture('albedo:grass:splat', 256, 256, (ctx, w, h) => {
    // Vibrant sun-drenched Splatoon park turf with clean diagonal mower stripes & painterly grass strokes
    ctx.fillStyle = '#38c958';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#4ce06b';
    for (let y = 0; y < h; y += 64) {
      ctx.fillRect(0, y, w, 32);
    }
    for (let i = 0; i < 1200; i++) {
      const x = hash2(i, 1, 109) * w;
      const y = hash2(i, 2, 113) * h;
      const b = hash2(i, 3, 127);
      ctx.fillStyle = b > 0.5
        ? `rgba(163, 255, 92, ${(0.16 + b * 0.16).toFixed(3)})`
        : `rgba(18, 130, 72, ${(0.14 + (1 - b) * 0.16).toFixed(3)})`;
      ctx.fillRect(x, y, 3, 7);
    }
  }, repeat, true);
  const bumpMap = createLinearHeightMap('plaster', repeat);
  return { map, bumpMap };
}

export function createConcreteTextures(repeat = [4, 2]) {
  const map = makeCanvasTexture('albedo:concrete:splat', 256, 256, (ctx, w, h) => {
    // Bright crisp sunlit Inkopolis skatepark concrete tiles with bold panel seams
    ctx.fillStyle = '#d5dfeb';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 700; i++) {
      const x = hash2(i, 1, 131) * w;
      const y = hash2(i, 2, 137) * h;
      const b = hash2(i, 3, 139);
      ctx.fillStyle = b > 0.5 ? 'rgba(255,255,255,0.16)' : 'rgba(56,74,104,0.08)';
      ctx.fillRect(x, y, 4, 4);
    }
    ctx.strokeStyle = 'rgba(42, 56, 84, 0.34)';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, w - 4, h - 4);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.lineWidth = 2;
    ctx.strokeRect(6, 6, w - 12, h - 12);
  }, repeat, true);
  const bumpMap = createLinearHeightMap('plaster', repeat);
  return { map, bumpMap };
}
