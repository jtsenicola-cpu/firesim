class_name DestructibleProp
extends StaticBody3D
## Destructible Environmental Prop (Tropical Coconut Palm Trees & Concrete Barangay Streetlamps).
## - Multi-layered realistic silhouettes (arching palm fronds + coconuts / tapered concrete utility lamp)
## - Snaps near the base when blasted and topples over as a physical RigidBody3D!

var prop_kind: String = "palm"
var hp: float = 48.0
var is_snapped: bool = false
var _visual_root: Node3D = null
var _sway_phase: float = 0.0

func _ready() -> void:
	add_to_group("destructible_props")
	collision_layer = 1
	collision_mask = 1 | 2 | 4
	_sway_phase = randf_range(0.0, TAU)

func setup_prop(kind: String) -> void:
	prop_kind = kind
	_visual_root = Node3D.new()
	add_child(_visual_root)

	if kind == "palm":
		hp = 52.0
		_build_coconut_palm(_visual_root)
		var col := CollisionShape3D.new()
		var cs := CylinderShape3D.new()
		cs.radius = 0.24
		cs.height = 5.2
		col.shape = cs
		col.position = Vector3(0.0, 2.6, 0.0)
		add_child(col)
	else:
		hp = 60.0
		_build_streetlamp(_visual_root)
		var col := CollisionShape3D.new()
		var cs := BoxShape3D.new()
		cs.size = Vector3(0.22, 5.4, 0.22)
		col.shape = cs
		col.position = Vector3(0.0, 2.7, 0.0)
		add_child(col)

func _build_coconut_palm(root_node: Node3D) -> void:
	var bark_mat := StandardMaterial3D.new()
	bark_mat.albedo_color = Color(0.42, 0.31, 0.21)
	bark_mat.roughness = 0.94

	# Gently curving 4-segment coconut palm trunk
	var lean_x := randf_range(-0.22, 0.22)
	var lean_z := randf_range(-0.22, 0.22)
	var cur_pos := Vector3.ZERO
	var seg_h := 1.38
	for i in range(4):
		var seg := MeshInstance3D.new()
		var cm := CylinderMesh.new()
		cm.bottom_radius = lerpf(0.25, 0.13, float(i) / 4.0)
		cm.top_radius = lerpf(0.21, 0.11, float(i + 1) / 4.0)
		cm.height = seg_h
		cm.radial_segments = 8
		seg.mesh = cm
		seg.material_override = bark_mat
		var next_off := Vector3(lean_x * float(i + 1) * 0.28, seg_h, lean_z * float(i + 1) * 0.28)
		seg.position = cur_pos + next_off * 0.5
		seg.rotation = Vector3(lean_z * 0.16, 0.0, -lean_x * 0.16)
		root_node.add_child(seg)
		cur_pos += next_off

	# Cluster of coconuts right under the crown
	var coco_mat := StandardMaterial3D.new()
	coco_mat.albedo_color = Color(0.32, 0.22, 0.10)
	coco_mat.roughness = 0.85
	for ci in range(4):
		var a := float(ci) * (TAU / 4.0) + 0.3
		var coco := MeshInstance3D.new()
		var sm := SphereMesh.new()
		sm.radius = 0.14
		sm.height = 0.28
		sm.radial_segments = 8
		sm.rings = 6
		coco.mesh = sm
		coco.material_override = coco_mat
		coco.position = cur_pos + Vector3(cos(a) * 0.22, -0.18, sin(a) * 0.22)
		root_node.add_child(coco)

	# 8 lush arching palm fronds (inner + outer drooping leaf blades!)
	var leaf_dark := StandardMaterial3D.new()
	leaf_dark.albedo_color = Color(0.16, 0.44, 0.15)
	leaf_dark.roughness = 0.82
	var leaf_light := StandardMaterial3D.new()
	leaf_light.albedo_color = Color(0.24, 0.54, 0.18)
	leaf_light.roughness = 0.80

	for fi in range(8):
		var yaw := float(fi) * (TAU / 8.0) + randf_range(-0.12, 0.12)
		var frond := Node3D.new()
		frond.position = cur_pos + Vector3(0.0, 0.04, 0.0)
		frond.rotation.y = yaw
		var mat := leaf_light if (fi % 2 == 0) else leaf_dark
		# Base arching blade
		var b1 := MeshInstance3D.new()
		var p1 := PrismMesh.new()
		p1.size = Vector3(0.58, 0.10, 1.55)
		b1.mesh = p1
		b1.material_override = mat
		b1.position = Vector3(0.0, 0.24, 0.72)
		b1.rotation.x = -0.26
		frond.add_child(b1)
		# Drooping tip blade
		var b2 := MeshInstance3D.new()
		var p2 := PrismMesh.new()
		p2.size = Vector3(0.46, 0.08, 1.45)
		b2.mesh = p2
		b2.material_override = mat
		b2.position = Vector3(0.0, -0.14, 1.98)
		b2.rotation.x = 0.42
		frond.add_child(b2)
		root_node.add_child(frond)

func _build_streetlamp(root_node: Node3D) -> void:
	var pole_mat := PBRMaterials.make_concrete(Color(0.50, 0.52, 0.54))
	var metal_mat := StandardMaterial3D.new()
	metal_mat.albedo_color = Color(0.30, 0.33, 0.36)
	metal_mat.metallic = 0.68
	metal_mat.roughness = 0.45
	var glow_mat := StandardMaterial3D.new()
	glow_mat.albedo_color = Color(1.0, 0.92, 0.72)
	glow_mat.emission_enabled = true
	glow_mat.emission = Color(1.0, 0.86, 0.55)
	glow_mat.emission_energy_multiplier = 2.4

	# Tapered concrete utility pole
	var pole := MeshInstance3D.new()
	var pm := CylinderMesh.new()
	pm.bottom_radius = 0.12
	pm.top_radius = 0.08
	pm.height = 5.4
	pm.radial_segments = 8
	pole.mesh = pm
	pole.material_override = pole_mat
	pole.position = Vector3(0.0, 2.7, 0.0)
	root_node.add_child(pole)

	# Concrete base plinth
	var base := MeshInstance3D.new()
	var bb := BoxMesh.new()
	bb.size = Vector3(0.36, 0.34, 0.36)
	base.mesh = bb
	base.material_override = pole_mat
	base.position = Vector3(0.0, 0.17, 0.0)
	root_node.add_child(base)

	# Crossbar for power lines
	var cross := MeshInstance3D.new()
	var cb := BoxMesh.new()
	cb.size = Vector3(0.85, 0.08, 0.10)
	cross.mesh = cb
	cross.material_override = metal_mat
	cross.position = Vector3(0.0, 4.95, 0.0)
	root_node.add_child(cross)

	# Streetlamp arm + warm sodium luminaire head
	var arm := MeshInstance3D.new()
	var ab := BoxMesh.new()
	ab.size = Vector3(0.09, 0.09, 1.35)
	arm.mesh = ab
	arm.material_override = metal_mat
	arm.position = Vector3(0.0, 5.28, 0.62)
	root_node.add_child(arm)

	var lamp_head := MeshInstance3D.new()
	var lb := BoxMesh.new()
	lb.size = Vector3(0.28, 0.08, 0.42)
	lamp_head.mesh = lb
	lamp_head.material_override = glow_mat
	lamp_head.position = Vector3(0.0, 5.21, 1.22)
	root_node.add_child(lamp_head)

func _process(delta: float) -> void:
	if is_snapped or _visual_root == null or prop_kind != "palm":
		return
	_sway_phase += delta * 1.45
	_visual_root.rotation.z = sin(_sway_phase) * 0.028
	_visual_root.rotation.x = cos(_sway_phase * 0.8) * 0.022

func apply_structural_damage(raw_amount: float, damage_kind: String, hit_pos: Vector3) -> void:
	if is_snapped:
		return
	var scale := 1.0 if damage_kind == "explosive" else 0.25
	hp -= raw_amount * scale
	if hp <= 0.0:
		_snap_and_fall(hit_pos)

func _snap_and_fall(blast_pos: Vector3) -> void:
	if is_snapped:
		return
	is_snapped = true
	var root := get_tree().current_scene
	if root != null and _visual_root != null:
		var rb := RigidBody3D.new()
		rb.collision_layer = 4
		rb.collision_mask = 1 | 4
		rb.mass = 28.0 if prop_kind == "palm" else 36.0
		rb.linear_damp = 0.28
		rb.angular_damp = 0.35
		rb.set_meta("buoyant_density", 0.62 if prop_kind == "palm" else 2.2)

		# Reparent visual tree/pole onto the falling RigidBody3D!
		remove_child(_visual_root)
		_visual_root.position = Vector3(0.0, -2.2, 0.0)
		rb.add_child(_visual_root)

		var cs := CollisionShape3D.new()
		var shape := CylinderShape3D.new()
		shape.radius = 0.20
		shape.height = 4.6
		cs.shape = shape
		rb.add_child(cs)

		root.add_child(rb)
		rb.global_position = global_position + Vector3(0.0, 2.4, 0.0)
		var push := (global_position - blast_pos)
		push.y = 0.0
		push = push.normalized() if push.length_squared() > 0.01 else Vector3(1.0, 0.0, 0.0)
		rb.linear_velocity = push * 4.5 + Vector3(0.0, 2.2, 0.0)
		# Topple away from the blast!
		var topple_axis := Vector3.UP.cross(push).normalized()
		rb.angular_velocity = topple_axis * randf_range(2.6, 4.2)
		WorldSim.register_structural_slab(rb)
	queue_free()
