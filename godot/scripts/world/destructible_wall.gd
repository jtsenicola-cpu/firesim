class_name DestructibleWall
extends StaticBody3D
## Load-bearing textured masonry wall segment with hardened melee durability,
## flying RigidBody3D masonry rubble on breach, and automatic NavMesh rebake!

@export var max_hp: float = 100.0
var hp: float = 100.0
var is_destroyed: bool = false
var _mesh: MeshInstance3D = null
var _base_color: Color = Color(0.86, 0.82, 0.72)
var _wall_size: Vector3 = Vector3(2.0, 3.0, 0.22)

func _ready() -> void:
	add_to_group("destructible_walls")

func setup_box(size: Vector3, color: Color) -> void:
	_wall_size = size
	_base_color = color
	hp = max_hp
	collision_layer = 1
	collision_mask = 1 | 2

	_mesh = MeshInstance3D.new()
	var box := BoxMesh.new()
	box.size = size
	_mesh.mesh = box
	var mat: StandardMaterial3D = PBRMaterials.make_plaster(color).duplicate()
	_mesh.material_override = mat
	add_child(_mesh)

	var col := CollisionShape3D.new()
	var shape := BoxShape3D.new()
	shape.size = size
	col.shape = shape
	add_child(col)

func apply_structural_damage(raw_amount: float, damage_kind: String, hit_pos: Vector3) -> void:
	if is_destroyed or not WorldSim.is_authority():
		return
	var scaled := WorldSim.compute_wall_damage(raw_amount, damage_kind)
	if scaled <= 0.001:
		return
	hp = maxf(0.0, hp - scaled)
	if _mesh != null and _mesh.material_override is StandardMaterial3D:
		var ratio := hp / max_hp
		(_mesh.material_override as StandardMaterial3D).albedo_color = _base_color.darkened((1.0 - ratio) * 0.45)

	if hp <= 0.0:
		is_destroyed = true
		var breach_pos := global_position
		_spawn_rubble_chunks(breach_pos, hit_pos)
		WorldSim.notify_wall_breached(breach_pos)
		queue_free()

func _spawn_rubble_chunks(wall_pos: Vector3, blast_pos: Vector3) -> void:
	var root := get_tree().current_scene
	if root == null:
		return
	var rubble_mat := PBRMaterials.make_concrete(_base_color.darkened(0.22))
	var push_dir := (wall_pos - blast_pos)
	push_dir.y = 0.0
	push_dir = push_dir.normalized() if push_dir.length_squared() > 0.01 else Vector3(0.0, 0.0, 1.0)

	for i in range(7):
		var rb := RigidBody3D.new()
		rb.collision_layer = 4
		rb.collision_mask = 1
		rb.mass = 2.4
		var spread := Vector3(
			randf_range(-_wall_size.x * 0.35, _wall_size.x * 0.35),
			randf_range(-_wall_size.y * 0.30, _wall_size.y * 0.30),
			randf_range(-_wall_size.z * 0.35, _wall_size.z * 0.35)
		)
		rb.global_position = wall_pos + spread
		var m := MeshInstance3D.new()
		var bm := BoxMesh.new()
		bm.size = Vector3(randf_range(0.22, 0.48), randf_range(0.18, 0.40), randf_range(0.16, 0.30))
		m.mesh = bm
		m.material_override = rubble_mat
		rb.add_child(m)

		var cs := CollisionShape3D.new()
		var bs := BoxShape3D.new()
		bs.size = bm.size
		cs.shape = bs
		rb.add_child(cs)

		root.add_child(rb)
		rb.linear_velocity = push_dir * randf_range(5.5, 11.5) + Vector3(randf_range(-3.0, 3.0), randf_range(2.2, 6.2), randf_range(-3.0, 3.0))
		rb.angular_velocity = Vector3(randf_range(-7.0, 7.0), randf_range(-7.0, 7.0), randf_range(-7.0, 7.0))
		get_tree().create_timer(4.5).timeout.connect(rb.queue_free)
