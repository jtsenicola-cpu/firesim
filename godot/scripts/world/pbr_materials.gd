class_name PBRMaterials
extends RefCounted
## Lightweight procedural PBR material generator using Godot's built-in FastNoiseLite + NoiseTexture2D.
## Gives walls, asphalt, sidewalks, grass, and roofs tactile normal-map & roughness micro-detail (zero external files).

static var _cache: Dictionary = {}

static func _make_noise_tex(seed_val: int, freq: float, octaves: int, as_normal: bool = false, size: int = 256) -> NoiseTexture2D:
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
	tex.bump_strength = 4.5 if as_normal else 1.0
	tex.noise = n
	return tex

static func make_plaster(tint: Color, key_suffix: String = "") -> StandardMaterial3D:
	var key := "plaster_" + key_suffix + "_" + tint.to_html(false)
	if _cache.has(key):
		return _cache[key]
	var mat := StandardMaterial3D.new()
	mat.albedo_color = tint
	mat.albedo_texture = _make_noise_tex(101, 0.045, 4, false, 256)
	mat.normal_enabled = true
	mat.normal_texture = _make_noise_tex(102, 0.08, 4, true, 256)
	mat.normal_scale = 0.42
	mat.roughness = 0.88
	mat.metallic = 0.02
	mat.uv1_triplanar = true
	mat.uv1_scale = Vector3(0.45, 0.45, 0.45)
	_cache[key] = mat
	return mat

static func make_asphalt() -> StandardMaterial3D:
	if _cache.has("asphalt"):
		return _cache["asphalt"]
	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color(0.22, 0.23, 0.25)
	mat.albedo_texture = _make_noise_tex(201, 0.09, 5, false, 256)
	mat.normal_enabled = true
	mat.normal_texture = _make_noise_tex(202, 0.12, 4, true, 256)
	mat.normal_scale = 0.55
	mat.roughness = 0.84
	mat.metallic = 0.04
	mat.uv1_triplanar = true
	mat.uv1_scale = Vector3(0.35, 0.35, 0.35)
	_cache["asphalt"] = mat
	return mat

static func make_grass() -> StandardMaterial3D:
	if _cache.has("grass"):
		return _cache["grass"]
	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color(0.30, 0.44, 0.22)
	mat.albedo_texture = _make_noise_tex(301, 0.06, 4, false, 256)
	mat.normal_enabled = true
	mat.normal_texture = _make_noise_tex(302, 0.14, 3, true, 256)
	mat.normal_scale = 0.38
	mat.roughness = 0.94
	mat.metallic = 0.0
	mat.uv1_triplanar = true
	mat.uv1_scale = Vector3(0.25, 0.25, 0.25)
	_cache["grass"] = mat
	return mat

static func make_concrete(tint: Color = Color(0.62, 0.62, 0.60)) -> StandardMaterial3D:
	var key := "concrete_" + tint.to_html(false)
	if _cache.has(key):
		return _cache[key]
	var mat := StandardMaterial3D.new()
	mat.albedo_color = tint
	mat.albedo_texture = _make_noise_tex(401, 0.07, 4, false, 256)
	mat.normal_enabled = true
	mat.normal_texture = _make_noise_tex(402, 0.10, 4, true, 256)
	mat.normal_scale = 0.48
	mat.roughness = 0.90
	mat.metallic = 0.02
	mat.uv1_triplanar = true
	mat.uv1_scale = Vector3(0.5, 0.5, 0.5)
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
