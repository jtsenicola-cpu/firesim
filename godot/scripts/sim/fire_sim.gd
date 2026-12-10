class_name FireHazard
extends Node3D
## Realistic 3-Layer GPUParticles3D Fire & Thermal Radiation Node:
## 1) Rising turbulent flames (white-hot core -> bright orange -> deep red -> fade)
## 2) Billowing dark charcoal smoke plume rising above the blaze
## 3) Glowing golden embers drifting upward in the thermal updraft
## Radiates heat to ignite fighters, trigger BLEVE on Red LPG tanks, and char/weaken walls.

const FlameShader := preload("res://shaders/flame_particle.gdshader")
const SmokeShader := preload("res://shaders/smoke_particle.gdshader")

static var _soft_puff_tex: ImageTexture = null
static var _flame_mat_shared: ShaderMaterial = null
static var _smoke_mat_shared: ShaderMaterial = null

var intensity: float = 1.0
var radius: float = 1.95
var lifetime: float = 32.0
var owner_fighter: Node = null

var _flame_particles: GPUParticles3D = null
var _smoke_particles: GPUParticles3D = null
var _ember_particles: GPUParticles3D = null
var _light: OmniLight3D = null
var _time: float = 0.0
var _tick_accum: float = 0.0
var _spread_timer: float = 5.5

static func _get_soft_puff_texture() -> ImageTexture:
	if _soft_puff_tex != null:
		return _soft_puff_tex
	var size := 64
	var img := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var half := float(size - 1) * 0.5
	for y in range(size):
		for x in range(size):
			var dx := (float(x) - half) / half
			var dy := (float(y) - half) / half
			var d := sqrt(dx * dx + dy * dy)
			var alpha := clampf(1.0 - smoothstep(0.15, 1.0, d), 0.0, 1.0)
			alpha = alpha * alpha
			img.set_pixel(x, y, Color(1.0, 1.0, 1.0, alpha))
	_soft_puff_tex = ImageTexture.create_from_image(img)
	return _soft_puff_tex

func setup(world_pos: Vector3, initial_intensity: float = 1.0, shooter: Node = null) -> void:
	global_position = world_pos
	intensity = clampf(initial_intensity, 0.25, 1.4)
	owner_fighter = shooter
	add_to_group("fire_hazards")

	var puff_tex := _get_soft_puff_texture()

	# 1. Rising Turbulent Flames (additive billboarded soft sprites with blackbody color ramp)
	_flame_particles = GPUParticles3D.new()
	_flame_particles.amount = 42
	_flame_particles.lifetime = 0.72
	_flame_particles.preprocess = 0.5
	_flame_particles.position = Vector3(0.0, 0.12, 0.0)
	var fproc := ParticleProcessMaterial.new()
	fproc.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_SPHERE
	fproc.emission_sphere_radius = 0.42
	fproc.direction = Vector3(0.0, 1.0, 0.0)
	fproc.spread = 22.0
	fproc.gravity = Vector3(0.0, 2.2, 0.0)
	fproc.initial_velocity_min = 1.2
	fproc.initial_velocity_max = 2.6
	fproc.scale_min = 0.65
	fproc.scale_max = 1.28
	fproc.turbulence_enabled = true
	fproc.turbulence_noise_strength = 1.4
	fproc.turbulence_noise_scale = 2.8
	var fgrad := Gradient.new()
	fgrad.add_point(0.0, Color(1.0, 0.98, 0.88, 0.95))
	fgrad.add_point(0.32, Color(1.0, 0.78, 0.45, 0.92))
	fgrad.add_point(0.72, Color(0.95, 0.42, 0.16, 0.68))
	fgrad.add_point(1.0, Color(0.45, 0.10, 0.02, 0.0))
	var fgrad_tex := GradientTexture1D.new()
	fgrad_tex.gradient = fgrad
	fproc.color_ramp = fgrad_tex
	var fscale := Curve.new()
	fscale.add_point(Vector2(0.0, 0.65))
	fscale.add_point(Vector2(0.35, 1.15))
	fscale.add_point(Vector2(1.0, 0.18))
	var fscale_tex := CurveTexture.new()
	fscale_tex.curve = fscale
	fproc.scale_curve = fscale_tex
	_flame_particles.process_material = fproc

	if _flame_mat_shared == null:
		_flame_mat_shared = ShaderMaterial.new()
		_flame_mat_shared.shader = FlameShader
	var fquad := QuadMesh.new()
	fquad.size = Vector2(1.08, 1.62)
	fquad.material = _flame_mat_shared
	_flame_particles.draw_pass_1 = fquad
	add_child(_flame_particles)

	# 2. Billowing Dark Charcoal Smoke Plume rising above the flames
	_smoke_particles = GPUParticles3D.new()
	_smoke_particles.amount = 22
	_smoke_particles.lifetime = 2.1
	_smoke_particles.preprocess = 1.2
	_smoke_particles.position = Vector3(0.0, 0.95, 0.0)
	var sproc := ParticleProcessMaterial.new()
	sproc.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_SPHERE
	sproc.emission_sphere_radius = 0.45
	sproc.direction = Vector3(0.15, 1.0, 0.0)
	sproc.spread = 28.0
	sproc.gravity = Vector3(0.25, 0.85, 0.0)
	sproc.initial_velocity_min = 1.0
	sproc.initial_velocity_max = 1.9
	sproc.scale_min = 0.85
	sproc.scale_max = 1.55
	var sgrad := Gradient.new()
	sgrad.add_point(0.0, Color(0.16, 0.15, 0.14, 0.0))
	sgrad.add_point(0.22, Color(0.14, 0.13, 0.13, 0.48))
	sgrad.add_point(0.75, Color(0.22, 0.21, 0.20, 0.28))
	sgrad.add_point(1.0, Color(0.28, 0.28, 0.28, 0.0))
	var sgrad_tex := GradientTexture1D.new()
	sgrad_tex.gradient = sgrad
	sproc.color_ramp = sgrad_tex
	var sscale := Curve.new()
	sscale.add_point(Vector2(0.0, 0.55))
	sscale.add_point(Vector2(1.0, 2.25))
	var sscale_tex := CurveTexture.new()
	sscale_tex.curve = sscale
	sproc.scale_curve = sscale_tex
	_smoke_particles.process_material = sproc

	if _smoke_mat_shared == null:
		_smoke_mat_shared = ShaderMaterial.new()
		_smoke_mat_shared.shader = SmokeShader
	var squad := QuadMesh.new()
	squad.size = Vector2(1.35, 1.35)
	squad.material = _smoke_mat_shared
	_smoke_particles.draw_pass_1 = squad
	add_child(_smoke_particles)

	# 3. Rising Glowing Embers / Sparks
	_ember_particles = GPUParticles3D.new()
	_ember_particles.amount = 16
	_ember_particles.lifetime = 1.35
	_ember_particles.preprocess = 0.5
	_ember_particles.position = Vector3(0.0, 0.35, 0.0)
	var eproc := ParticleProcessMaterial.new()
	eproc.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_SPHERE
	eproc.emission_sphere_radius = 0.55
	eproc.direction = Vector3(0.0, 1.0, 0.0)
	eproc.spread = 35.0
	eproc.gravity = Vector3(0.2, 1.4, 0.0)
	eproc.initial_velocity_min = 1.8
	eproc.initial_velocity_max = 3.8
	eproc.turbulence_enabled = true
	eproc.turbulence_noise_strength = 2.0
	var egrad := Gradient.new()
	egrad.add_point(0.0, Color(1.0, 0.92, 0.55, 1.0))
	egrad.add_point(0.7, Color(1.0, 0.42, 0.08, 0.9))
	egrad.add_point(1.0, Color(0.6, 0.12, 0.02, 0.0))
	var egrad_tex := GradientTexture1D.new()
	egrad_tex.gradient = egrad
	eproc.color_ramp = egrad_tex
	_ember_particles.process_material = eproc

	var equad := QuadMesh.new()
	equad.size = Vector2(0.09, 0.09)
	var emat := StandardMaterial3D.new()
	emat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	emat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	emat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	emat.billboard_mode = BaseMaterial3D.BILLBOARD_PARTICLES
	emat.vertex_color_use_as_albedo = true
	emat.albedo_texture = puff_tex
	equad.material = emat
	_ember_particles.draw_pass_1 = equad
	add_child(_ember_particles)

	# Warm flickering dynamic firelight
	_light = OmniLight3D.new()
	_light.position = Vector3(0.0, 1.05, 0.0)
	_light.light_color = Color(1.0, 0.52, 0.12)
	_light.light_energy = 2.8 * intensity
	_light.omni_range = 8.5
	add_child(_light)

func suppress_with_water(amount: float) -> void:
	intensity = maxf(0.0, intensity - amount)
	if intensity <= 0.05:
		queue_free()

func _process(delta: float) -> void:
	_time += delta
	lifetime -= delta
	if lifetime <= 0.0 or intensity <= 0.05:
		queue_free()
		return

	var flicker := 0.84 + 0.26 * sin(_time * 15.5 + global_position.x * 2.1) + 0.12 * cos(_time * 23.0)
	if _light != null:
		_light.light_energy = 2.6 * intensity * flicker
	if _flame_particles != null:
		_flame_particles.scale = Vector3.ONE * clampf(intensity, 0.35, 1.5)

	_tick_accum += delta
	if _tick_accum >= 0.25:
		var step_dt := _tick_accum
		_tick_accum = 0.0
		_step_thermal_effects(step_dt)

func _step_thermal_effects(step_dt: float) -> void:
	if not WorldSim.is_authority():
		return
	var r := radius * clampf(intensity, 0.5, 1.4)
	for f in WorldSim.fighters:
		if not is_instance_valid(f) or f.is_ko:
			continue
		var d: float = (f as Node3D).global_position.distance_to(global_position)
		if d <= r:
			if f.has_method("ignite_burn"):
				f.ignite_burn(3.2, owner_fighter)
			f.take_damage(9.5 * intensity * step_dt, owner_fighter, Vector3.ZERO, "Fire")

	for prop in get_tree().get_nodes_in_group("explosive_props"):
		if not is_instance_valid(prop) or prop.detonated:
			continue
		if (prop as Node3D).global_position.distance_to(global_position) <= r * 1.15:
			prop.apply_structural_damage(42.0 * step_dt, "explosive", global_position, owner_fighter)

	var nearest_wood_pos := Vector3.INF
	var nearest_wood_d := 5.8
	for wall in get_tree().get_nodes_in_group("destructible_walls"):
		if not is_instance_valid(wall) or bool(wall.get("is_destroyed")):
			continue
		var wp := (wall as Node3D).global_position
		var wd: float = wp.distance_to(global_position)
		if wd <= r * 1.45 and wall.has_method("apply_thermal_weakening"):
			var falloff := clampf(1.0 - wd / (r * 1.45), 0.2, 1.0)
			wall.apply_thermal_weakening(12.0 * intensity * falloff * step_dt)
		# Track nearby flammable WOOD surfaces so fire spreads across wooden buildings!
		if bool(wall.get("is_wood")) and wd > 1.25 and wd < nearest_wood_d:
			nearest_wood_d = wd
			nearest_wood_pos = wp

	# Realistic Wood-Only Fire Propagation: fire ONLY spreads to adjacent flammable wood walls/roofs/floors!
	# Concrete/masonry buildings will NOT catch fire and burn down from a single flame!
	_spread_timer -= step_dt
	if _spread_timer <= 0.0 and intensity >= 0.72 and nearest_wood_pos.is_finite():
		_spread_timer = randf_range(3.2, 5.8)
		var existing := get_tree().get_nodes_in_group("fire_hazards")
		if existing.size() < 24:
			var next_pos := global_position.lerp(nearest_wood_pos, 0.72) + Vector3(randf_range(-0.4, 0.4), 0.0, randf_range(-0.4, 0.4))
			var too_close := false
			for ef in existing:
				if is_instance_valid(ef) and (ef as Node3D).global_position.distance_to(next_pos) < 1.35:
					too_close = true
					break
			if not too_close:
				var root := get_tree().current_scene
				if root != null:
					var child_fire: Node = (get_script() as Script).new()
					root.add_child(child_fire)
					child_fire.setup(next_pos, clampf(intensity * 0.94, 0.7, 1.25), owner_fighter)
