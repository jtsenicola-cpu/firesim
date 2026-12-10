class_name ShatterableWindow
extends StaticBody3D
## Glazed Barangay window that shatters into flying RigidBody3D glass shards when shot, punched, or blasted.

var broken: bool = false

func _ready() -> void:
	add_to_group("shatterable_windows")

func setup_window(size: Vector3) -> void:
	collision_layer = 1
	collision_mask = 1 | 2

	# Outer white trim frame
	var frame := MeshInstance3D.new()
	var fbox := BoxMesh.new()
	fbox.size = Vector3(size.x + 0.08, size.y + 0.08, size.z + 0.04)
	frame.mesh = fbox
	var fmat := StandardMaterial3D.new()
	fmat.albedo_color = Color(0.92, 0.93, 0.95)
	fmat.roughness = 0.55
	frame.material_override = fmat
	# Hollow visual look: glass pane sits slightly forward
	var pane := MeshInstance3D.new()
	var pbox := BoxMesh.new()
	pbox.size = Vector3(size.x, size.y, maxf(0.04, size.z))
	pane.mesh = pbox
	pane.material_override = PBRMaterials.make_glass()
	add_child(pane)

	# Frame bars (top, bottom, left, right, center mullion)
	var bar_t := 0.07
	var bars := [
		[Vector3(0, size.y * 0.5, 0), Vector3(size.x + bar_t, bar_t, size.z + 0.05)],
		[Vector3(0, -size.y * 0.5, 0), Vector3(size.x + bar_t, bar_t, size.z + 0.05)],
		[Vector3(-size.x * 0.5, 0, 0), Vector3(bar_t, size.y, size.z + 0.05)],
		[Vector3(size.x * 0.5, 0, 0), Vector3(bar_t, size.y, size.z + 0.05)],
		[Vector3(0, 0, 0), Vector3(0.04, size.y, size.z + 0.03)],
	]
	for b in bars:
		var bm := MeshInstance3D.new()
		var bb := BoxMesh.new()
		bb.size = b[1]
		bm.mesh = bb
		bm.position = b[0]
		bm.material_override = fmat
		add_child(bm)

	var col := CollisionShape3D.new()
	var shape := BoxShape3D.new()
	shape.size = size
	col.shape = shape
	add_child(col)

func apply_structural_damage(_raw_amount: float, _damage_kind: String, hit_pos: Vector3) -> void:
	if broken:
		return
	broken = true
	SoundFX.play_3d("glass", global_position, -2.5, 0.14, 70)
	_spawn_glass_shards(hit_pos)
	queue_free()

func _spawn_glass_shards(origin: Vector3) -> void:
	var root := get_tree().current_scene
	if root == null:
		return
	var glass_mat := PBRMaterials.make_glass()
	for i in range(6):
		var rb := RigidBody3D.new()
		rb.collision_layer = 4
		rb.collision_mask = 1
		rb.mass = 0.25
		rb.global_position = origin + Vector3(randf_range(-0.35, 0.35), randf_range(-0.35, 0.35), randf_range(-0.15, 0.15))
		var m := MeshInstance3D.new()
		var bm := BoxMesh.new()
		bm.size = Vector3(randf_range(0.12, 0.26), randf_range(0.12, 0.24), 0.03)
		m.mesh = bm
		m.material_override = glass_mat
		rb.add_child(m)
		var cs := CollisionShape3D.new()
		var bs := BoxShape3D.new()
		bs.size = bm.size
		cs.shape = bs
		rb.add_child(cs)
		root.add_child(rb)
		rb.linear_velocity = Vector3(randf_range(-4.0, 4.0), randf_range(1.5, 4.5), randf_range(-4.0, 4.0))
		rb.angular_velocity = Vector3(randf_range(-8, 8), randf_range(-8, 8), randf_range(-8, 8))
		get_tree().create_timer(3.2).timeout.connect(rb.queue_free)
