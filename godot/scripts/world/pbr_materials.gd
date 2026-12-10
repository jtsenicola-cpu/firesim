class_name PBRMaterials
extends RefCounted
## Lightweight procedural PBR material generator using Godot's built-in FastNoiseLite + NoiseTexture2D.
## Uses subtle tonal gradients (no harsh black/white speckle) + gentle normal relief at fast 128x128 resolution.

static var _cache: Dictionary = {}

static func _make_noise_tex(seed_val: int, freq: float, octaves: int, as_normal: bool = false, low_val: float = 0.86, high_val: float = 1.0, size: int = 128) -> NoiseTexture2D:
	var n := FastNoiseLite.new()
	n.seed = seed_val
	n.noise_type = FastNoiseLite.TYPE_SIMPLEX_SMOOTH
	n.frequency = freq
	n.fractal_octaves = octaves
	var tex := NoiseTexture2D.new()
	tex.width = size
	tex.height = size
	tex.seamless = true
	tex.as_normal_map = as_normal
	tex.bump_strength = 2.2 if as_normal else 1.0
	if not as_normal:
		var grad := Gradient.new()
		grad.set_color(0, Color(low_val, low_val, low_val, 1.0))
		grad.set_color(1, Color(high_val, high_val, high_val, 1.0))
		tex.color_ramp = grad
	tex.noise = n
	return tex

static func make_plaster(tint: Color, key_suffix: String = "") -> StandardMaterial3D:
	var key := "plaster_" + key_suffix + "_" + tint.to_html(false)
	if _cache.has(key):
		return _cache[key]
	var mat := StandardMaterial3D.new()
	mat.albedo_color = tint
	mat.albedo_texture = _make_noise_tex(101, 0.042, 4, false, 0.78, 1.0, 128)
	mat.normal_enabled = true
	mat.normal_texture = _make_noise_tex(102, 0.085, 4, true, 0.0, 1.0, 128)
	mat.normal_scale = 0.42
	mat.roughness = 0.90
	mat.roughness_texture = _make_noise_tex(103, 0.05, 3, false, 0.75, 1.0, 128)
	mat.metallic = 0.02
	mat.uv1_triplanar = true
	mat.uv1_scale = Vector3(0.35, 0.35, 0.35)
	_cache[key] = mat
	return mat

static func make_asphalt() -> StandardMaterial3D:
	if _cache.has("asphalt"):
		return _cache["asphalt"]
	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color(0.20, 0.21, 0.23)
	mat.albedo_texture = _make_noise_tex(201, 0.08, 3, false, 0.80, 1.0, 128)
	mat.normal_enabled = true
	mat.normal_texture = _make_noise_tex(202, 0.11, 3, true, 0.0, 1.0, 128)
	mat.normal_scale = 0.28
	mat.roughness = 0.84
	mat.metallic = 0.04
	mat.uv1_triplanar = true
	mat.uv1_scale = Vector3(0.32, 0.32, 0.32)
	_cache["asphalt"] = mat
	return mat

static func make_grass() -> StandardMaterial3D:
	if _cache.has("grass"):
		return _cache["grass"]
	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color(0.28, 0.42, 0.20)
	mat.albedo_texture = _make_noise_tex(301, 0.05, 3, false, 0.82, 1.0, 128)
	mat.normal_enabled = true
	mat.normal_texture = _make_noise_tex(302, 0.12, 3, true, 0.0, 1.0, 128)
	mat.normal_scale = 0.24
	mat.roughness = 0.94
	mat.metallic = 0.0
	mat.uv1_triplanar = true
	mat.uv1_scale = Vector3(0.22, 0.22, 0.22)
	_cache["grass"] = mat
	return mat

static func make_concrete(tint: Color = Color(0.62, 0.62, 0.60)) -> StandardMaterial3D:
	var key := "concrete_" + tint.to_html(false)
	if _cache.has(key):
		return _cache[key]
	var mat := StandardMaterial3D.new()
	mat.albedo_color = tint
	mat.albedo_texture = _make_noise_tex(401, 0.065, 4, false, 0.76, 1.0, 128)
	mat.normal_enabled = true
	mat.normal_texture = _make_noise_tex(402, 0.11, 4, true, 0.0, 1.0, 128)
	mat.normal_scale = 0.44
	mat.roughness = 0.91
	mat.roughness_texture = _make_noise_tex(403, 0.06, 3, false, 0.78, 1.0, 128)
	mat.metallic = 0.02
	mat.uv1_triplanar = true
	mat.uv1_scale = Vector3(0.4, 0.4, 0.4)
	_cache[key] = mat
	return mat

static func make_glass() -> StandardMaterial3D:
	if _cache.has("glass"):
		return _cache["glass"]
	var mat := StandardMaterial3D.new()
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mat.albedo_color = Color(0.68, 0.84, 0.95, 0.36)
	mat.roughness = 0.08
	mat.metallic = 0.15
	_cache["glass"] = mat
	return mat
