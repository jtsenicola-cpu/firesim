class_name DestructibleWall
extends StaticBody3D
## Geo-Mod Destructible Wall / Slab / Roof Panel (ported from engine/destruction.js + shaders.js).
## - Real-time Voronoi hairline cracks, concrete spalling, stucco weathering, charring & glowing embers (.gdshader)
## - Localized hole-punching leaving jambs, upper lintel & lower sill
## - Multi-material debris (masonry chunks + splintered wooden timber planks) + dust bursts + NavMesh rebake

const DestructionShader := preload("res://shaders/wall_destruction.gdshader")

@export var max_hp: float = 100.0
var hp: float = 100.0
var is_destroyed: bool = false
var house_id: int = -1
var floor_index: int = 0
var is_load_bearing: bool = true
var is_slab: bool = false
var is_roof: bool = false
var can_carve: bool = true
var char_amount: float = 0.0
var heat_amount: float = 0.0
var stress_amount: float = 0.0
var sag_offset: float = 0.0

var _mesh: MeshInstance3D = null
var _shader_mat: ShaderMaterial = null
var _base_color: Color = Color(0.86, 0.82, 0.72)
var _wall_size: Vector3 = Vector3(2.0, 3.0, 0.22)
var _orig_y: float = 0.0

func _ready() -> void:
	add_to_group("destructible_walls")

func setup_box(size: Vector3, color: Color, p_house_id: int = -1, p_floor: int = 0, p_load_bearing: bool = true, p_slab: bool = false, p_roof: bool = false, p_can_carve: bool = true) -> void:
	_wall_size = size
	_base_color = color
	house_id = p_house_id
	floor_index = p_floor
	is_load_bearing = p_load_bearing
	is_slab = p_slab
	is_roof = p_roof
	can_carve = p_can_carve and not p_slab and not p_roof
	hp = max_hp * (1.35 if (p_slab or p_roof) else 1.0)
	max_hp = hp
	_orig_y = position.y
	collision_layer = 1
	collision_mask = 1 | 2

	_mesh = MeshInstance3D.new()
	var box := BoxMesh.new()
	box.size = size
	_mesh.mesh = box
	_shader_mat = ShaderMaterial.new()
	_shader_mat.shader = DestructionShader
	_shader_mat.set_shader_parameter("albedo_tint", color)
	_shader_mat.set_shader_parameter("u_is_concrete", 1.0 if (p_slab or p_roof) else 0.0)
	_mesh.material_override = _shader_mat
	add_child(_mesh)

	var col := CollisionShape3D.new()
	var shape := BoxShape3D.new()
	shape.size = size
	col.shape = shape
	add_child(col)

	if house_id >= 0:
		WorldSim.register_structural_element(self)

func get_structural_span() -> float:
	return maxf(_wall_size.x, _wall_size.z)

func apply_sag(amount: float, tilt_rad: float = 0.0) -> void:
	sag_offset = clampf(amount, 0.0, 0.48)
	stress_amount = clampf(amount * 2.8, 0.0, 1.0)
	position.y = _orig_y - sag_offset
	rotation.z = clampf(tilt_rad, -0.14, 0.14)
	_refresh_damage_tint()

func apply_thermal_weakening(heat_delta: float) -> void:
	if is_destroyed or not WorldSim.is_authority():
		return
	char_amount = clampf(char_amount + heat_delta * 0.015, 0.0, 0.95)
	heat_amount = clampf(heat_amount + heat_delta * 0.03, 0.0, 1.0)
	hp = maxf(0.0, hp - heat_delta)
	_refresh_damage_tint()
	if hp <= 0.0:
		collapse_now(global_position, Vector3(0.0, -2.5, 0.0))

func apply_structural_damage(raw_amount: float, damage_kind: String, hit_pos: Vector3) -> void:
	if is_destroyed or not WorldSim.is_authority():
		return
	var scaled := WorldSim.compute_wall_damage(raw_amount, damage_kind)
	if scaled <= 0.001:
		return
	hp = maxf(0.0, hp - scaled)
	_refresh_damage_tint()

	if hp <= 0.0:
		is_destroyed = true
		var breach_pos := hit_pos if hit_pos.is_finite() else global_position
		var carved := false
		if can_carve and damage_kind == "explosive":
			carved = _try_geomod_hole_punch(breach_pos)
		_spawn_rubble_chunks(breach_pos, hit_pos, 9 if (is_slab or is_roof) else 7)
		_spawn_dust_burst(breach_pos)
		WorldSim.notify_structural_destroyed(self, breach_pos, carved)
		queue_free()

func collapse_now(impact_origin: Vector3, extra_vel: Vector3 = Vector3.ZERO) -> void:
	if is_destroyed:
		return
	is_destroyed = true
	_spawn_rubble_chunks(global_position, impact_origin, 10 if (is_slab or is_roof) else 6, extra_vel)
	_spawn_dust_burst(global_position)
	# Crush any fighter standing directly underneath a collapsing slab/roof!
	if is_slab or is_roof:
		for f in WorldSim.fighters:
			if not is_instance_valid(f) or f.is_ko:
				continue
			var fp := (f as Node3D).global_position
			if absf(fp.x - global_position.x) < _wall_size.x * 0.52 and absf(fp.z - global_position.z) < _wall_size.z * 0.52 and fp.y < global_position.y + 0.5:
				f.take_damage(58.0, null, Vector3(0.0, -4.0, 0.0), "Building Collapse", fp + Vector3.UP, Vector3(0.0, -35.0, 0.0))
	WorldSim.notify_structural_destroyed(self, global_position, false)
	queue_free()

func _try_geomod_hole_punch(world_hit_pos: Vector3) -> bool:
	# Port of computeWallHoleSubBoxes from engine/destruction.js:
	# Carve a localized breach hole around the explosion impact, keeping jambs, upper lintel & lower sill!
	var is_x_aligned := _wall_size.x >= _wall_size.z
	var span := _wall_size.x if is_x_aligned else _wall_size.z
	var thick := _wall_size.z if is_x_aligned else _wall_size.x
	var h := _wall_size.y
	if span < 2.4 or h < 1.8:
		return false

	var local_hit := to_local(world_hit_pos)
	var hole_w := clampf(span * 0.42, 1.45, 2.35)
	var hole_h := clampf(h * 0.62, 1.45, 2.05)
	var along := clampf(local_hit.x if is_x_aligned else local_hit.z, -span * 0.5 + hole_w * 0.42, span * 0.5 - hole_w * 0.42)
	var hit_y := clampf(local_hit.y, -h * 0.5 + hole_h * 0.45, h * 0.5 - hole_h * 0.45)

	var hole_min_a := maxf(-span * 0.5, along - hole_w * 0.5)
	var hole_max_a := minf(span * 0.5, along + hole_w * 0.5)
	var hole_min_y := maxf(-h * 0.5, hit_y - hole_h * 0.5)
	var hole_max_y := minf(h * 0.5, hit_y + hole_h * 0.5)

	var parent_node := get_parent()
	if parent_node == null:
		return false

	var sub_specs: Array[Dictionary] = []
	# Left jamb
	var left_w := hole_min_a - (-span * 0.5)
	if left_w >= 0.42:
		var ca := -span * 0.5 + left_w * 0.5
		sub_specs.append({ "a": ca, "y": 0.0, "w": left_w, "h": h })
	# Right jamb
	var right_w := (span * 0.5) - hole_max_a
	if right_w >= 0.42:
		var ca := hole_max_a + right_w * 0.5
		sub_specs.append({ "a": ca, "y": 0.0, "w": right_w, "h": h })
	# Upper lintel arch above the breach
	var top_h := (h * 0.5) - hole_max_y
	var mid_w := hole_max_a - hole_min_a
	if top_h >= 0.36 and mid_w >= 0.5:
		var ca := (hole_min_a + hole_max_a) * 0.5
		var cy := hole_max_y + top_h * 0.5
		sub_specs.append({ "a": ca, "y": cy, "w": mid_w, "h": top_h })
	# Lower sill below the breach
	var bot_h := hole_min_y - (-h * 0.5)
	if bot_h >= 0.32 and mid_w >= 0.5:
		var ca := (hole_min_a + hole_max_a) * 0.5
		var cy := -h * 0.5 + bot_h * 0.5
		sub_specs.append({ "a": ca, "y": cy, "w": mid_w, "h": bot_h })

	if sub_specs.is_empty():
		return false

	var wall_script: Script = get_script()
	for sp in sub_specs:
		var piece: DestructibleWall = wall_script.new()
		var sub_size := Vector3(float(sp["w"]), float(sp["h"]), thick) if is_x_aligned else Vector3(thick, float(sp["h"]), float(sp["w"]))
		var offset := Vector3(float(sp["a"]), float(sp["y"]), 0.0) if is_x_aligned else Vector3(0.0, float(sp["y"]), float(sp["a"]))
		piece.position = position + offset
		piece.max_hp = max_hp * 0.65
		parent_node.add_child(piece)
		piece.setup_box(sub_size, _base_color.darkened(0.14), house_id, floor_index, is_load_bearing, false, false, false)
		piece.char_amount = minf(0.92, char_amount + 0.18)
		piece._refresh_damage_tint()
	return true

func _refresh_damage_tint() -> void:
	if _shader_mat != null:
		var dmg_ratio := clampf(1.0 - (hp / maxf(1.0, max_hp)), 0.0, 1.0)
		_shader_mat.set_shader_parameter("u_damage", dmg_ratio)
		_shader_mat.set_shader_parameter("u_stress", stress_amount)
		_shader_mat.set_shader_parameter("u_char", char_amount)
		_shader_mat.set_shader_parameter("u_heat", heat_amount)

func _spawn_rubble_chunks(wall_pos: Vector3, blast_pos: Vector3, count: int = 7, extra_vel: Vector3 = Vector3.ZERO) -> void:
	var root := get_tree().current_scene
	if root == null:
		return
	var rubble_mat := PBRMaterials.make_concrete(_base_color.darkened(0.24 + char_amount * 0.4))
	var timber_mat := StandardMaterial3D.new()
	timber_mat.albedo_color = Color(0.46, 0.30, 0.16).darkened(char_amount * 0.65)
	timber_mat.roughness = 0.92
	var push_dir := (wall_pos - blast_pos)
	push_dir.y = 0.0
	push_dir = push_dir.normalized() if push_dir.length_squared() > 0.01 else Vector3(0.0, 0.0, 1.0)

	for i in range(count):
		var is_timber := (i % 3 == 2)
		var is_wedge := (i % 3 == 1)
		var rb := RigidBody3D.new()
		rb.collision_layer = 4
		rb.collision_mask = 1
		rb.mass = 1.4 if is_timber else (4.8 if (is_slab or is_roof) else 2.4)
		# Archimedes buoyancy density: wood (0.55) floats on water & drifts; concrete masonry (2.2) sinks with drag
		rb.set_meta("buoyant_density", 0.55 if is_timber else 2.2)
		var spread := Vector3(
			randf_range(-minf(1.6, _wall_size.x * 0.4), minf(1.6, _wall_size.x * 0.4)),
			randf_range(-minf(1.0, _wall_size.y * 0.35), minf(1.0, _wall_size.y * 0.35)),
			randf_range(-minf(1.6, _wall_size.z * 0.4), minf(1.6, _wall_size.z * 0.4))
		)
		var m := MeshInstance3D.new()
		var col_size := Vector3(0.35, 0.25, 0.30)
		if is_timber:
			# Splintered structural wooden framing plank!
			var bm := BoxMesh.new()
			col_size = Vector3(randf_range(0.75, 1.45), 0.07, 0.13)
			bm.size = col_size
			m.mesh = bm
			m.material_override = timber_mat
		elif is_wedge:
			# Jagged fractured triangular masonry wedge (breaks up boxy cube silhouette!)
			var pm := PrismMesh.new()
			var scale_mul := 1.55 if (is_slab or is_roof) else 1.0
			col_size = Vector3(randf_range(0.32, 0.68) * scale_mul, randf_range(0.22, 0.46) * scale_mul, randf_range(0.18, 0.34) * scale_mul)
			pm.size = col_size
			pm.left_to_right = randf_range(0.15, 0.85)
			m.mesh = pm
			m.material_override = rubble_mat
		else:
			var bm := BoxMesh.new()
			var scale_mul := 1.65 if (is_slab or is_roof) else 1.0
			col_size = Vector3(randf_range(0.26, 0.64) * scale_mul, randf_range(0.14, 0.32) * scale_mul, randf_range(0.22, 0.54) * scale_mul)
			bm.size = col_size
			m.mesh = bm
			m.material_override = rubble_mat
		rb.add_child(m)

		var cs := CollisionShape3D.new()
		var bs := BoxShape3D.new()
		bs.size = col_size * 0.92
		cs.shape = bs
		rb.add_child(cs)

		root.add_child(rb)
		rb.global_position = wall_pos + spread
		if is_slab or is_roof:
			rb.linear_velocity = extra_vel + Vector3(randf_range(-2.8, 2.8), randf_range(-1.5, 1.8), randf_range(-2.8, 2.8))
		else:
			rb.linear_velocity = extra_vel + push_dir * randf_range(5.0, 11.0) + Vector3(randf_range(-2.8, 2.8), randf_range(2.0, 5.8), randf_range(-2.8, 2.8))
		rb.angular_velocity = Vector3(randf_range(-6.0, 6.0), randf_range(-6.0, 6.0), randf_range(-6.0, 6.0))
		# Keep rubble permanently on the ground as real ruins (ring-buffered in WorldSim!)
		WorldSim.register_rubble_piece(rb)

func _spawn_dust_burst(origin: Vector3) -> void:
	var root := get_tree().current_scene
	if root == null:
		return
	# True GPUParticles3D masonry dust plume (zero gray sphere bubbles!)
	var dust := GPUParticles3D.new()
	dust.one_shot = true
	dust.explosiveness = 0.88
	dust.amount = 22 if (is_slab or is_roof) else 14
	dust.lifetime = 1.45
	var dp := ParticleProcessMaterial.new()
	dp.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_SPHERE
	dp.emission_sphere_radius = 0.85 if (is_slab or is_roof) else 0.45
	dp.direction = Vector3(0.0, 1.0, 0.0)
	dp.spread = 115.0
	dp.gravity = Vector3(0.0, 0.45, 0.0)
	dp.initial_velocity_min = 1.2
	dp.initial_velocity_max = 3.6
	dp.damping_min = 2.2
	dp.damping_max = 3.8
	dp.scale_min = 1.3
	dp.scale_max = 2.6
	var dg := Gradient.new()
	dg.add_point(0.0, Color(0.76, 0.73, 0.68, 0.52))
	dg.add_point(0.65, Color(0.68, 0.66, 0.62, 0.24))
	dg.add_point(1.0, Color(0.62, 0.60, 0.58, 0.0))
	var dgt := GradientTexture1D.new()
	dgt.gradient = dg
	dp.color_ramp = dgt
	dust.process_material = dp

	var dq := QuadMesh.new()
	dq.size = Vector2(1.45, 1.45)
	var dm := StandardMaterial3D.new()
	dm.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	dm.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	dm.billboard_mode = BaseMaterial3D.BILLBOARD_PARTICLES
	dm.vertex_color_use_as_albedo = true
	dm.albedo_texture = WorldSim.get_soft_puff_texture()
	dq.material = dm
	dust.draw_pass_1 = dq
	root.add_child(dust)
	dust.global_position = origin
	dust.emitting = true
	get_tree().create_timer(1.75).timeout.connect(dust.queue_free)
