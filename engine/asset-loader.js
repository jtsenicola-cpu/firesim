/**
 * Reusable GLTF/GLB (Draco), 360 HDRI (RGBE), and 4-Map Photoscanned PBR Asset Pipeline.
 *
 * Self-contained inside `engine/` (depends only on `three`):
 *  - Loads & caches Draco-compressed `.glb`/`.gltf` models with automatic height normalization & ground alignment
 *  - Clones skinned humanoid models cleanly via `SkeletonUtils.clone`
 *  - Loads real `.hdr` skies via `RGBELoader` + `PMREMGenerator` for photoreal IBL reflections
 *  - Loads 4-map PBR texture sets (`map`, `normalMap`, `roughnessMap`, `aoMap`, `metalnessMap`)
 *  - Drives `AnimationMixer` cross-fades for Mixamo / GLB characters via `SkinnedCharacterController`
 *  - Supports manifest-driven drop-in overrides (`loadManifest`) with graceful fallback
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

export class AssetPipeline {
  constructor(options = {}) {
    this.dracoDecoderPath = options.dracoDecoderPath || 'https://www.gstatic.com/draco/versioned/decoders/1.5.7/';
    this.maxAnisotropy = options.maxAnisotropy || 8;

    this._gltfLoader = new GLTFLoader();
    this._dracoLoader = new DRACOLoader();
    this._dracoLoader.setDecoderPath(this.dracoDecoderPath);
    this._gltfLoader.setDRACOLoader(this._dracoLoader);

    this._rgbeLoader = new RGBELoader();
    this._texLoader = new THREE.TextureLoader();

    this.models = new Map();       // key -> { gltf, meta }
    this.materials = new Map();    // key -> THREE.MeshStandardMaterial
    this.hdris = new Map();        // url -> THREE.Texture (PMREM)
    this.manifest = null;
  }

  /**
   * Loads and caches a `.glb` / `.gltf` model.
   * Options: `{ targetHeight, groundAlign = true, castShadow = true, receiveShadow = true, yawOffset = 0, yOffset = 0 }`
   */
  async loadModel(key, url, options = {}) {
    if (!url) return null;
    if (this.models.has(key)) return this.models.get(key);

    const gltf = await this._gltfLoader.loadAsync(url);
    const root = gltf.scene;

    // Normalize scale & align bottom bounding box to y = 0 for predictable drop-in placement
    const box = new THREE.Box3().setFromObject(root);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    let scaleFactor = 1.0;
    if (Number.isFinite(options.targetHeight) && options.targetHeight > 0 && size.y > 1e-4) {
      scaleFactor = options.targetHeight / size.y;
      root.scale.multiplyScalar(scaleFactor);
      box.setFromObject(root);
      box.getCenter(center);
    }

    if (options.groundAlign !== false) {
      root.position.x -= center.x;
      root.position.z -= center.z;
      root.position.y -= box.min.y;
    }
    if (Number.isFinite(options.yOffset)) {
      root.position.y += options.yOffset;
    }
    if (Number.isFinite(options.yawOffset)) {
      root.rotation.y += options.yawOffset;
    }

    const castShadow = options.castShadow !== false;
    const receiveShadow = options.receiveShadow !== false;
    root.traverse((obj) => {
      if (!obj.isMesh) return;
      obj.castShadow = castShadow;
      obj.receiveShadow = receiveShadow;
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (let i = 0; i < mats.length; i++) {
          const m = mats[i];
          if (m.map) m.map.anisotropy = this.maxAnisotropy;
          if (m.normalMap) m.normalMap.anisotropy = this.maxAnisotropy;
          if (m.roughnessMap) m.roughnessMap.anisotropy = this.maxAnisotropy;
          if (Number.isFinite(options.envMapIntensity) && 'envMapIntensity' in m) {
            m.envMapIntensity = options.envMapIntensity;
          }
        }
      }
    });

    const entry = {
      key,
      url,
      gltf,
      animations: gltf.animations || [],
      meta: { ...options, scaleFactor }
    };
    this.models.set(key, entry);
    return entry;
  }

  /**
   * Instantiates a cached `.glb` model cleanly (handles both static and SkinnedMesh rigs).
   */
  instantiateModel(key) {
    const entry = this.models.get(key);
    if (!entry) return null;
    const wrapper = new THREE.Group();
    const cloned = SkeletonUtils.clone(entry.gltf.scene);
    wrapper.add(cloned);
    return {
      root: wrapper,
      model: cloned,
      animations: entry.animations
    };
  }

  /**
   * Loads a 360-degree `.hdr` equirectangular sky and prefilters it with PMREMGenerator.
   */
  async loadHDRI(url, renderer, options = {}) {
    if (!url || !renderer) return null;
    if (this.hdris.has(url)) return this.hdris.get(url);

    const rawTex = await this._rgbeLoader.loadAsync(url);
    rawTex.mapping = THREE.EquirectangularReflectionMapping;

    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    const envTex = pmrem.fromEquirectangular(rawTex).texture;
    pmrem.dispose();

    const result = {
      envMap: envTex,
      backgroundMap: options.keepBackground ? rawTex : envTex
    };
    if (!options.keepBackground) {
      rawTex.dispose();
    }
    this.hdris.set(url, result);
    return result;
  }

  /**
   * Loads a 4-map photoscanned PBR texture set (Albedo + Normal + Roughness + AO + optional Metalness).
   */
  async loadPBRMaterial(key, maps = {}, options = {}) {
    if (this.materials.has(key)) return this.materials.get(key);

    const repeatX = options.repeatX ?? 1;
    const repeatY = options.repeatY ?? 1;
    const loadTex = async (url, isColor = false) => {
      if (!url) return null;
      const tex = await this._texLoader.loadAsync(url);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(repeatX, repeatY);
      tex.anisotropy = this.maxAnisotropy;
      tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      tex.needsUpdate = true;
      return tex;
    };

    const [map, normalMap, roughnessMap, aoMap, metalnessMap] = await Promise.all([
      loadTex(maps.map, true),
      loadTex(maps.normalMap, false),
      loadTex(maps.roughnessMap, false),
      loadTex(maps.aoMap, false),
      loadTex(maps.metalnessMap, false)
    ]);

    const mat = new THREE.MeshStandardMaterial({
      color: options.color ?? 0xffffff,
      map,
      normalMap,
      normalScale: new THREE.Vector2(options.normalScale ?? 1.0, options.normalScale ?? 1.0),
      roughnessMap,
      roughness: options.roughness ?? (roughnessMap ? 1.0 : 0.78),
      aoMap,
      aoMapIntensity: options.aoMapIntensity ?? 1.0,
      metalnessMap,
      metalness: options.metalness ?? (metalnessMap ? 1.0 : 0.04)
    });

    this.materials.set(key, mat);
    return mat;
  }

  /**
   * Loads a JSON asset manifest (`public/assets/manifest.json`), preloading any populated
   * HDRI, PBR material sets, and `.glb` models while gracefully ignoring null/missing slots.
   */
  async loadManifest(manifestUrl, { renderer = null } = {}) {
    const summary = { loadedModels: [], loadedMaterials: [], hdri: null, errors: [] };
    if (typeof fetch !== 'function') return summary;

    let data;
    try {
      const res = await fetch(manifestUrl);
      if (!res.ok) return summary;
      data = await res.json();
    } catch {
      return summary;
    }
    this.manifest = data;

    if (data.hdri && data.hdri.url && renderer) {
      try {
        summary.hdri = await this.loadHDRI(data.hdri.url, renderer, data.hdri);
      } catch (err) {
        summary.errors.push(`hdri: ${err?.message || err}`);
      }
    }

    if (data.materials && typeof data.materials === 'object') {
      for (const [key, cfg] of Object.entries(data.materials)) {
        if (!cfg || (!cfg.map && !cfg.normalMap && !cfg.roughnessMap)) continue;
        try {
          await this.loadPBRMaterial(key, cfg, cfg);
          summary.loadedMaterials.push(key);
        } catch (err) {
          summary.errors.push(`material:${key}: ${err?.message || err}`);
        }
      }
    }

    if (data.models && typeof data.models === 'object') {
      for (const [key, cfg] of Object.entries(data.models)) {
        if (!cfg || !cfg.url) continue;
        try {
          await this.loadModel(key, cfg.url, cfg);
          summary.loadedModels.push(key);
        } catch (err) {
          summary.errors.push(`model:${key}: ${err?.message || err}`);
        }
      }
    }

    return summary;
  }

  dispose() {
    this._dracoLoader.dispose();
    for (const h of this.hdris.values()) {
      h.envMap?.dispose?.();
      if (h.backgroundMap && h.backgroundMap !== h.envMap) h.backgroundMap.dispose?.();
    }
    this.hdris.clear();
    for (const m of this.materials.values()) {
      m.map?.dispose?.();
      m.normalMap?.dispose?.();
      m.roughnessMap?.dispose?.();
      m.aoMap?.dispose?.();
      m.metalnessMap?.dispose?.();
      m.dispose?.();
    }
    this.materials.clear();
    this.models.clear();
  }
}

/**
 * Mixamo / Skinned GLB Animation State Controller.
 * Maps lightweight multiplayer fighter states to smooth `AnimationMixer` cross-fades.
 */
export class SkinnedCharacterController {
  constructor(modelRoot, animations = []) {
    this.mixer = new THREE.AnimationMixer(modelRoot);
    this.actions = new Map();
    this.currentName = null;

    for (let i = 0; i < animations.length; i++) {
      const clip = animations[i];
      const name = String(clip.name || `clip_${i}`).toLowerCase();
      this.actions.set(name, this.mixer.clipAction(clip));
    }
  }

  _findAction(candidates) {
    for (let i = 0; i < candidates.length; i++) {
      const needle = candidates[i];
      for (const [name, action] of this.actions.entries()) {
        if (name.includes(needle)) return { name, action };
      }
    }
    return null;
  }

  playState(fighterState, horizSpd = 0, crouching = false, fadeSec = 0.16, opts = {}) {
    let candidates = ['rifle_idle', 'idle', 'stand'];
    let loopOnce = false;
    let timeScale = 1.0;

    if (fighterState === 'ko' || fighterState === 'knockdown') {
      candidates = ['death', 'die', 'fall', 'idle'];
      loopOnce = true;
    } else if (fighterState === 'attack_strike') {
      candidates = ['punch', 'melee', 'attack', 'aiming', 'idle'];
      timeScale = 1.35;
    } else if (fighterState === 'sliding' || fighterState === 'driving') {
      candidates = ['slide', 'crouching', 'kneel', 'crouch', 'idle'];
    } else if (fighterState === 'vaulting' || fighterState === 'airborne') {
      candidates = ['jump', 'vault', 'fall'];
    } else if (crouching || fighterState === 'in_cover' || fighterState === 'seek_cover') {
      candidates = horizSpd > 0.6
        ? ['crouch_walk', 'crouching', 'crouch', 'walk', 'run_forward']
        : ['crouching', 'crouch_idle', 'kneel', 'crouch', 'idle'];
    } else if (horizSpd > 0.55) {
      // 8-way directional locomotion when clip set supports directional runs (e.g. soldier.glb)
      const lf = Number.isFinite(opts.localForward) ? opts.localForward : horizSpd;
      const lr = Number.isFinite(opts.localRight) ? opts.localRight : 0;
      const absF = Math.abs(lf);
      const absR = Math.abs(lr);
      if (lf >= 0) {
        if (absR > absF * 1.45) {
          candidates = lr > 0 ? ['run_right', 'strafe_right', 'run_forward', 'run'] : ['run_left', 'strafe_left', 'run_forward', 'run'];
        } else if (absR > absF * 0.45) {
          candidates = lr > 0 ? ['run_forward_right', 'run_forward', 'run'] : ['run_forward_left', 'run_forward', 'run'];
        } else {
          candidates = ['run_forward', 'sprint', 'run', 'jog', 'walk'];
        }
      } else {
        if (absR > absF * 1.45) {
          candidates = lr > 0 ? ['run_right', 'run_backward', 'run'] : ['run_left', 'run_backward', 'run'];
        } else if (absR > absF * 0.45) {
          candidates = lr > 0 ? ['run_backward_right', 'run_backward', 'run'] : ['run_backward_left', 'run_backward', 'run'];
        } else {
          candidates = ['run_backward', 'run_forward', 'run', 'walk'];
        }
      }
      timeScale = Math.max(0.72, Math.min(1.45, horizSpd / 5.4));
    } else if (opts.firing || fighterState === 'firing_weapon' || fighterState === 'peek_fire') {
      candidates = ['idle_aiming', 'aiming', 'rifle_idle', 'idle'];
    }

    const found = this._findAction(candidates);
    if (!found) return;
    found.action.timeScale = timeScale;
    if (found.name === this.currentName) return;

    const prev = this.currentName ? this.actions.get(this.currentName) : null;
    if (prev) prev.fadeOut(fadeSec);
    found.action.reset();
    if (loopOnce) {
      found.action.setLoop(THREE.LoopOnce, 1);
      found.action.clampWhenFinished = true;
    } else {
      found.action.setLoop(THREE.LoopRepeat, Infinity);
      found.action.clampWhenFinished = false;
    }
    found.action.fadeIn(fadeSec).play();
    this.currentName = found.name;
  }

  update(dt) {
    this.mixer.update(dt);
  }
}
