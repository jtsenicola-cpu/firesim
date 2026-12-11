class_name ShatterableWindow
extends StaticBody3D
## Glazed Barangay window that shatters into flying RigidBody3D glass shards when shot, punched, or blasted.

var broken: bool = false

func _ready() -> void:
	add_to_group("shatterable_windows")

func setup_window(size: Vector3) -> void:
	collision_layer = 1
	collision_mask = 1 | 2

	var fmat := StandardMaterial3D.new()
	fmat.albedo_color = Color(0.24, 0.26, 0.29)
	fmat.roughness = 0.42
	fmat.metallic = 0.58

	var sill_mat := StandardMaterial3D.new()
	sill_mat.albedo_color = Color(0.84, 0.85, 0.86)
	sill_mat.roughness = 0.65

	# Glazed main pane with subtle sky reflection + warm interior ambient tint
	var pane := MeshInstance3D.new()
	var pbox := BoxMesh.new()
	pbox.size = Vector3(size.x, size.y, maxf(0.04, size.z))
	pane.mesh = pbox
	pane.material_override = PBRMaterials.make_glass()
	pane.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(pane)

	# Deep recessed architectural shadow surround + dark aluminum frame bars & center mullion
	var bar_t := 0.075
	var depth := size.z + 0.14
	var bars := [
		[Vector3(0, size.y * 0.5, 0), Vector3(size.x + bar_t, bar_t, depth)],
		[Vector3(0, -size.y * 0.5, 0), Vector3(size.x + bar_t, bar_t, depth)],
		[Vector3(-size.x * 0.5, 0, 0), Vector3(bar_t, size.y, depth)],
		[Vector3(size.x * 0.5, 0, 0), Vector3(bar_t, size.y, depth)],
		[Vector3(0, 0, 0), Vector3(0.05, size.y, size.z + 0.08)],
	]
	for b in bars:
		var bm := MeshInstance3D.new()
		var bb := BoxMesh.new()
		bb.size = b[1]
		bm.mesh = bb
		bm.position = b[0]
		bm.material_override = fmat
		bm.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		add_child(bm)

	# Authentic Filipino Jalousie horizontal louver slats (angled subtle slats for real facade texture!)
	var slat_count := clampi(int(size.y / 0.28), 3, 6)
	for si in range(slat_count):
		var sy := -size.y * 0.42 + (float(si) + 0.5) * (size.y * 0.84 / float(slat_count))
		var slat := MeshInstance3D.new()
		var sb := BoxMesh.new()
		sb.size = Vector3(size.x - 0.08, 0.035, 0.07)
		slat.mesh = sb
		slat.position = Vector3(0.0, sy, 0.02)
		slat.rotation_degrees.x = 24.0
		slat.material_override = sill_mat
		slat.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		add_child(slat)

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
