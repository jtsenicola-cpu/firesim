class_name JeepneyVehicle
extends CharacterBody3D
## Iconic Driveable Filipino Jeepney (press [E] to enter/exit, WASD to drive & ram enemies!).

@export var vehicle_name: String = "Barangay Jeepney"
@export var body_color: Color = Color(0.14, 0.42, 0.78)
@export var stripe_color: Color = Color(0.96, 0.80, 0.10)

const MAX_SPEED: float = 17.5
const ACCEL: float = 16.0
const TURN_SPEED: float = 2.2
const GRAVITY: float = 19.6

var driver: Node = null
var forward_speed: float = 0.0

func _ready() -> void:
	add_to_group("driveable_vehicles")
	collision_layer = 1
	collision_mask = 1 | 2
	_build_jeepney_mesh()
	_setup_collider()

func _setup_collider() -> void:
	var col := CollisionShape3D.new()
	var box := BoxShape3D.new()
	box.size = Vector3(2.05, 1.85, 4.95)
	col.shape = box
	col.position = Vector3(0.0, 1.12, 0.0)
	add_child(col)

func _build_jeepney_mesh() -> void:
	var body_mat := StandardMaterial3D.new()
	body_mat.albedo_color = body_color
	body_mat.roughness = 0.36
	body_mat.metallic = 0.25

	var stripe_mat := StandardMaterial3D.new()
	stripe_mat.albedo_color = stripe_color
	stripe_mat.roughness = 0.32
	stripe_mat.metallic = 0.22

	var chrome_mat := StandardMaterial3D.new()
	chrome_mat.albedo_color = Color(0.84, 0.87, 0.90)
	chrome_mat.roughness = 0.22
	chrome_mat.metallic = 0.82

	var roof_mat := StandardMaterial3D.new()
	roof_mat.albedo_color = Color(0.92, 0.94, 0.96)
	roof_mat.roughness = 0.42

	var wheel_mat := StandardMaterial3D.new()
	wheel_mat.albedo_color = Color(0.12, 0.13, 0.14)
	wheel_mat.roughness = 0.88

	# Lower chassis + vibrant fiesta side stripe + chrome hood/bumper
	_add_box(Vector3(0.0, 0.88, 0.15), Vector3(1.96, 0.88, 4.65), body_mat)
	_add_box(Vector3(0.0, 0.96, 0.25), Vector3(2.00, 0.24, 4.45), stripe_mat)
	_add_box(Vector3(0.0, 0.94, -1.95), Vector3(1.65, 0.72, 1.15), chrome_mat)
	_add_box(Vector3(0.0, 0.48, -2.52), Vector3(2.04, 0.22, 0.16), chrome_mat)

	# Roof canopy + 6 vertical support pillars (open-air jeepney cab so seated driver stays visible!)
	_add_box(Vector3(0.0, 2.18, 0.45), Vector3(1.98, 0.14, 3.85), roof_mat)
	for sx in [-0.90, 0.90]:
		for sz in [-1.25, 0.45, 2.20]:
			_add_box(Vector3(sx, 1.72, sz), Vector3(0.09, 0.88, 0.09), chrome_mat)

	# Glowing twin headlights + red brake taillights (pops with ACES Filmic Bloom!)
	var hl_mat := StandardMaterial3D.new()
	hl_mat.albedo_color = Color(1.0, 0.96, 0.80)
	hl_mat.emission_enabled = true
	hl_mat.emission = Color(1.0, 0.94, 0.72)
	hl_mat.emission_energy_multiplier = 2.8
	var tl_mat := StandardMaterial3D.new()
	tl_mat.albedo_color = Color(0.95, 0.14, 0.12)
	tl_mat.emission_enabled = true
	tl_mat.emission = Color(1.0, 0.16, 0.12)
	tl_mat.emission_energy_multiplier = 2.6
	for sx in [-0.66, 0.66]:
		_add_box(Vector3(sx, 0.92, -2.54), Vector3(0.24, 0.18, 0.06), hl_mat)
		_add_box(Vector3(sx, 0.88, 2.50), Vector3(0.24, 0.14, 0.06), tl_mat)

	# 4 grounded wheels with clean clearance
	for sx in [-0.96, 0.96]:
		for sz in [-1.52, 1.55]:
			var w := MeshInstance3D.new()
			var cyl := CylinderMesh.new()
			cyl.top_radius = 0.42
			cyl.bottom_radius = 0.42
			cyl.height = 0.28
			w.mesh = cyl
			w.rotation_degrees.z = 90.0
			w.position = Vector3(sx, 0.42, sz)
			w.material_override = wheel_mat
			add_child(w)

func _add_box(pos: Vector3, size: Vector3, mat: Material) -> void:
	var m := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = size
	m.mesh = bm
	m.position = pos
	m.material_override = mat
	add_child(m)

func get_driver_seat_world_pos() -> Vector3:
	return global_transform * Vector3(-0.42, 0.62, -0.75)

func get_exit_world_pos() -> Vector3:
	return global_transform * Vector3(-1.85, 0.15, -0.55)

func drive_with_input(throttle: float, steer: float, delta: float) -> void:
	var target_spd := throttle * MAX_SPEED
	var rate := ACCEL if absf(throttle) > 0.05 else 9.0
	forward_speed = move_toward(forward_speed, target_spd, rate * delta)
	if absf(forward_speed) > 0.35:
		var dir_sign := 1.0 if forward_speed >= 0.0 else -1.0
		rotation.y -= steer * TURN_SPEED * dir_sign * clampf(absf(forward_speed) / 6.0, 0.25, 1.0) * delta

func _physics_process(delta: float) -> void:
	if driver == null:
		forward_speed = move_toward(forward_speed, 0.0, 11.0 * delta)
	var fwd := -global_transform.basis.z
	velocity.x = fwd.x * forward_speed
	velocity.z = fwd.z * forward_speed
	if not is_on_floor():
		velocity.y -= GRAVITY * delta
	else:
		velocity.y = 0.0
	move_and_slide()

	# High-speed vehicle ramming launches enemy fighters into Euphoria ragdolls!
	if absf(forward_speed) > 6.5 and driver != null:
		for f in WorldSim.fighters:
			if f == driver or not is_instance_valid(f) or f.is_ko:
				continue
			var d: float = (f as Node3D).global_position.distance_to(global_position)
			if d < 2.65:
				var hit_dir: Vector3 = ((f as Node3D).global_position - global_position).normalized()
				var ram_kb := (hit_dir * 0.55 + fwd * 0.45).normalized() * (absf(forward_speed) * 1.1) + Vector3.UP * 5.2
				f.take_damage(48.0, driver, ram_kb, vehicle_name, (f as Node3D).global_position + Vector3.UP, ram_kb * 10.0)
