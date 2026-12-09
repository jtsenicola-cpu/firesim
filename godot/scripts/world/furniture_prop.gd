class_name FurnitureProp
extends RigidBody3D
## Physical, Buoyant, Flammable Interior Furniture Prop (Sofas, Tables, Beds, Dressers).
## - Floats & drifts in shallow water / upper-floor floods via Archimedes buoyant_density
## - Can be pulled & hurled with the Gravity Gun [6] to smash enemies & shatter windows
## - Ignites under high compartment temperature / nearby flames and chars black!

const FireHazardScript := preload("res://scripts/sim/fire_sim.gd")

var prop_name: String = "Furniture"
var house_id: int = -1
var floor_index: int = 0
var hp: float = 85.0
var is_broken: bool = false
var is_burning: bool = false
var fuel: float = 1.0
var gravity_held: bool = false
var thrown_by: Node = null
var _thrown_timer: float = 0.0
var _meshes: Array[MeshInstance3D] = []
var _base_colors: Array[Color] = []

func _ready() -> void:
	add_to_group("furniture_props")
	collision_layer = 4
	collision_mask = 1 | 2 | 4
	contact_monitor = true
	max_contacts_reported = 4
	body_entered.connect(_on_body_entered)

func setup_furniture(kind: String, accent_col: Color, p_house_id: int, p_floor: int) -> void:
	house_id = p_house_id
	floor_index = p_floor
	var wood_col := Color(0.46, 0.30, 0.17)
	var col_size := Vector3(1.2, 0.55, 0.7)

	match kind:
		"sofa":
			prop_name = "Fabric Sofa"
			mass = 24.0
			set_meta("buoyant_density", 0.92)
			col_size = Vector3(2.1, 0.78, 0.88)
			_add_part(Vector3(0.0, 0.22, 0.0), Vector3(2.1, 0.44, 0.86), accent_col, 0.92)
			_add_part(Vector3(0.0, 0.54, -0.32), Vector3(2.1, 0.46, 0.22), accent_col.darkened(0.12), 0.92)
		"coffee_table":
			prop_name = "Oak Coffee Table"
			mass = 12.0
			set_meta("buoyant_density", 0.56)
			col_size = Vector3(1.25, 0.46, 0.68)
			_add_part(Vector3(0.0, 0.38, 0.0), Vector3(1.25, 0.09, 0.68), wood_col, 0.72)
			for lx in [-0.52, 0.52]:
				for lz in [-0.24, 0.24]:
					_add_part(Vector3(lx, 0.18, lz), Vector3(0.08, 0.36, 0.08), wood_col.darkened(0.12), 0.78)
		"dining_table":
			prop_name = "Dining Table"
			mass = 18.0
			set_meta("buoyant_density", 0.58)
			col_size = Vector3(1.75, 0.74, 1.0)
			_add_part(Vector3(0.0, 0.68, 0.0), Vector3(1.75, 0.10, 1.0), wood_col, 0.70)
			for lx in [-0.75, 0.75]:
				for lz in [-0.38, 0.38]:
					_add_part(Vector3(lx, 0.32, lz), Vector3(0.09, 0.64, 0.09), wood_col.darkened(0.10), 0.75)
		"bed":
			prop_name = "Double Bed"
			mass = 30.0
			set_meta("buoyant_density", 0.62)
			col_size = Vector3(1.95, 0.58, 2.1)
			_add_part(Vector3(0.0, 0.18, 0.0), Vector3(1.95, 0.34, 2.1), wood_col, 0.78)
			_add_part(Vector3(0.0, 0.42, 0.20), Vector3(1.88, 0.22, 1.62), accent_col, 0.92)
			_add_part(Vector3(0.0, 0.52, -0.78), Vector3(1.60, 0.18, 0.42), Color(0.96, 0.96, 0.98), 0.92)
		_:
			prop_name = "Wooden Dresser"
			mass = 22.0
			set_meta("buoyant_density", 0.66)
			col_size = Vector3(0.68, 1.05, 1.35)
			_add_part(Vector3(0.0, 0.52, 0.0), Vector3(0.68, 1.04, 1.35), wood_col.darkened(0.10), 0.75)

	var cs := CollisionShape3D.new()
	var bs := BoxShape3D.new()
	bs.size = col_size
	cs.shape = bs
	cs.position = Vector3(0.0, col_size.y * 0.5, 0.0)
	add_child(cs)
	# Keep furniture independent of WorldSim's concrete rubble ring buffer so it NEVER vanishes!

func _add_part(pos: Vector3, sz: Vector3, col: Color, rough: float) -> void:
	var m := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = sz
	m.mesh = bm
	m.position = pos
	var mat := StandardMaterial3D.new()
	mat.albedo_color = col
	mat.roughness = rough
	m.material_override = mat
	add_child(m)
	_meshes.append(m)
	_base_colors.append(col)

func apply_structural_damage(raw_amount: float, damage_kind: String, hit_pos: Vector3) -> void:
	if is_broken:
		return
	var push := (global_position - hit_pos)
	var dist := maxf(0.4, push.length())
	var dir := push.normalized() if push.length_squared() > 0.01 else Vector3.UP
	# Blast impulse hurls furniture realistically across the room
	if damage_kind == "explosive":
		freeze = false
		apply_central_impulse((dir * 10.5 + Vector3.UP * 4.5) * mass * clampf(1.5 / dist, 0.35, 1.25))
		if raw_amount >= 60.0 and randf() < 0.45:
			ignite()
	hp -= raw_amount * (0.45 if damage_kind == "bullet" else 0.72)
	if hp <= 0.0:
		_shatter_into_wreckage(hit_pos)

func _shatter_into_wreckage(blast_pos: Vector3) -> void:
	if is_broken:
		return
	is_broken = true
	var root := get_tree().current_scene
	if root != null:
		var push_dir := (global_position - blast_pos)
		push_dir.y = 0.0
		push_dir = push_dir.normalized() if push_dir.length_squared() > 0.01 else Vector3(0.0, 0.0, 1.0)
		var char_t := clampf(1.0 - fuel, 0.0, 0.75)
		var wood_col := Color(0.48, 0.31, 0.16).darkened(char_t)
		var fabric_col := (_base_colors[0] if not _base_colors.is_empty() else Color(0.35, 0.45, 0.58)).darkened(char_t + 0.12)
		# Spawn 6 persistent physical wooden slats, broken legs & torn fabric cushions!
		for i in range(6):
			var is_cushion := (i < 2 and (prop_name == "Sofa" or prop_name == "Bed"))
			var rb := RigidBody3D.new()
			rb.collision_layer = 4
			rb.collision_mask = 1 | 4
			rb.mass = 1.6 if is_cushion else 1.2
			rb.linear_damp = 0.28
			rb.angular_damp = 0.42
			rb.set_meta("buoyant_density", 0.48 if is_cushion else 0.58)
			var sz := Vector3(randf_range(0.42, 0.72), randf_range(0.14, 0.24), randf_range(0.38, 0.62)) if is_cushion else Vector3(randf_range(0.55, 1.15), 0.07, randf_range(0.10, 0.22))
			var m := MeshInstance3D.new()
			var bm := BoxMesh.new()
			bm.size = sz
			m.mesh = bm
			var mat := StandardMaterial3D.new()
			mat.albedo_color = fabric_col if is_cushion else wood_col
			mat.roughness = 0.94 if is_cushion else 0.86
			m.material_override = mat
			rb.add_child(m)
			var col := CollisionShape3D.new()
			var bs := BoxShape3D.new()
			bs.size = sz * 0.92
			col.shape = bs
			rb.add_child(col)
			root.add_child(rb)
			rb.global_position = global_position + Vector3(randf_range(-0.45, 0.45), randf_range(0.15, 0.65), randf_range(-0.45, 0.45))
			rb.linear_velocity = linear_velocity * 0.5 + push_dir * randf_range(2.2, 6.2) + Vector3(randf_range(-1.8, 1.8), randf_range(1.6, 4.2), randf_range(-1.8, 1.8))
			rb.angular_velocity = Vector3(randf_range(-6.0, 6.0), randf_range(-6.0, 6.0), randf_range(-6.0, 6.0))
			WorldSim.register_rubble_piece(rb)
	queue_free()

func ignite(attacker: Node = null) -> void:
	if is_burning or fuel <= 0.05:
		return
	is_burning = true
	var root := get_tree().current_scene
	if root != null and get_tree().get_nodes_in_group("fire_hazards").size() < 24:
		var fh := FireHazardScript.new()
		root.add_child(fh)
		fh.setup(global_position + Vector3(0.0, 0.45, 0.0), 0.95, attacker)

func launch_from_gravity_gun(vel: Vector3, shooter: Node) -> void:
	gravity_held = false
	freeze = false
	thrown_by = shooter
	_thrown_timer = 2.0
	linear_velocity = vel
	angular_velocity = Vector3(randf_range(-5.0, 5.0), randf_range(-5.0, 5.0), randf_range(-5.0, 5.0))

func _physics_process(delta: float) -> void:
	if _thrown_timer > 0.0:
		_thrown_timer = maxf(0.0, _thrown_timer - delta)
		if _thrown_timer <= 0.0:
			thrown_by = null
	if is_burning:
		fuel = maxf(0.0, fuel - 0.045 * delta)
		var char_t := clampf(1.0 - fuel, 0.0, 0.85)
		for i in range(_meshes.size()):
			var mat := _meshes[i].material_override as StandardMaterial3D
			if mat != null:
				mat.albedo_color = _base_colors[i].darkened(char_t)
		if fuel <= 0.02:
			is_burning = false

func _on_body_entered(body: Node) -> void:
	var spd := linear_velocity.length()
	if _thrown_timer <= 0.0 or spd < 6.5:
		return
	if body is FighterController and body != thrown_by and not (body as FighterController).is_ko:
		var tf := body as FighterController
		var dir := linear_velocity.normalized()
		tf.take_damage(38.0, thrown_by, dir * 10.5 + Vector3.UP * 4.0, prop_name, tf.global_position + Vector3.UP, dir * 85.0)
		if is_burning:
			tf.ignite_burn(4.0, thrown_by)
		_thrown_timer = 0.0
	elif body is ShatterableWindow:
		body.apply_structural_damage(100.0, "explosive", global_position)
	elif body is ExplosiveProp:
		body.apply_structural_damage(100.0, "explosive", global_position, thrown_by)
