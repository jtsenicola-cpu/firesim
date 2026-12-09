class_name DestructibleWall
extends StaticBody3D
## Load-bearing masonry wall segment with hardened melee durability & dynamic NavMesh rebake on breach.

@export var max_hp: float = 100.0
var hp: float = 100.0
var is_destroyed: bool = false
var _mesh: MeshInstance3D = null
var _base_color: Color = Color(0.86, 0.82, 0.72)

func setup_box(size: Vector3, color: Color) -> void:
	_base_color = color
	hp = max_hp
	collision_layer = 1
	collision_mask = 1 | 2

	_mesh = MeshInstance3D.new()
	var box := BoxMesh.new()
	box.size = size
	_mesh.mesh = box
	var mat := StandardMaterial3D.new()
	mat.albedo_color = color
	mat.roughness = 0.86
	mat.metallic = 0.02
	_mesh.material_override = mat
	add_child(_mesh)

	var col := CollisionShape3D.new()
	var shape := BoxShape3D.new()
	shape.size = size
	col.shape = shape
	add_child(col)

func apply_structural_damage(raw_amount: float, damage_kind: String, _hit_pos: Vector3) -> void:
	if is_destroyed or not WorldSim.is_authority():
		return
	var scaled := WorldSim.compute_wall_damage(raw_amount, damage_kind)
	if scaled <= 0.001:
		return
	hp = maxf(0.0, hp - scaled)
	# Visually darken wall slightly as structural wear builds
	if _mesh != null and _mesh.material_override is StandardMaterial3D:
		var ratio := hp / max_hp
		(_mesh.material_override as StandardMaterial3D).albedo_color = _base_color.darkened((1.0 - ratio) * 0.45)

	if hp <= 0.0:
		is_destroyed = true
		var breach_pos := global_position
		WorldSim.notify_wall_breached(breach_pos)
		queue_free()
