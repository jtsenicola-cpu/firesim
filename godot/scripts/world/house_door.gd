class_name HouseDoor
extends Node3D
## Smoothly hinged 3D house door opened by player [E] or automatically by NavMesh AI fighters.

var is_open: bool = false
var _target_angle: float = 0.0
var _auto_close_timer: float = 0.0
var _pivot: Node3D = null

func _ready() -> void:
	add_to_group("house_doors")
	_pivot = Node3D.new()
	_pivot.position = Vector3(-0.87, 0.0, 0.0)
	add_child(_pivot)

	var body := StaticBody3D.new()
	body.collision_layer = 1
	body.collision_mask = 0 # Visual/raycast door; NavMesh paths smoothly through the open frame
	var mesh := MeshInstance3D.new()
	var box := BoxMesh.new()
	box.size = Vector3(1.74, 3.38, 0.10)
	mesh.mesh = box
	mesh.position = Vector3(0.87, 1.69, 0.0)
	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color(0.24, 0.16, 0.12)
	mat.roughness = 0.62
	mesh.material_override = mat
	body.add_child(mesh)

	# Brass door handle
	var handle := MeshInstance3D.new()
	var hbox := BoxMesh.new()
	hbox.size = Vector3(0.18, 0.05, 0.20)
	handle.mesh = hbox
	handle.position = Vector3(1.52, 1.48, 0.0)
	var hmat := StandardMaterial3D.new()
	hmat.albedo_color = Color(0.85, 0.68, 0.25)
	hmat.metallic = 0.85
	hmat.roughness = 0.25
	handle.material_override = hmat
	body.add_child(handle)
	_pivot.add_child(body)

func toggle_door() -> void:
	SoundFX.play_3d("door", global_position, -4.0, 0.10, 100)
	if is_open:
		close_door()
	else:
		open_door()

func open_door() -> void:
	is_open = true
	_target_angle = deg_to_rad(-104.0)
	_auto_close_timer = 3.2

func close_door() -> void:
	is_open = false
	_target_angle = 0.0
	_auto_close_timer = 0.0

func _process(delta: float) -> void:
	if is_open and _auto_close_timer > 0.0:
		_auto_close_timer -= delta
		if _auto_close_timer <= 0.0:
			close_door()
	if _pivot != null:
		_pivot.rotation.y = lerpf(_pivot.rotation.y, _target_angle, clampf(delta * 9.0, 0.0, 1.0))
