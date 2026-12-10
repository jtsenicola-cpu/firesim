class_name GoreSystem
extends Node
## Modular Gore, Dismemberment & Blood Pool System for soldier.glb.
## Supports Sniper Rifle & Explosive limb severing (Head, Left/Right Arm, Left/Right Leg):
## - Collapses severed bone chains to 0.001 scale (synced with EuphoriaRagdoll so limbs stay severed)
## - Attaches wet crimson flesh & exposed bone stumps + pulsing arterial blood spray
## - Launches physical detached limbs (RigidBody3D) and spawns expanding glossy ground blood pools

const LIMB_CHAINS := {
	"head":  { "root": "Head_6",    "parent": "Neck_7",  "bones": ["Head_6"],                         "len": 0.24, "rad": 0.11, "col": Color(0.55, 0.10, 0.08) },
	"arm_l": { "root": "ArmL_2",    "parent": "Chest_8", "bones": ["ArmL_2", "ForeL_1", "HandL_0"],   "len": 0.56, "rad": 0.065,"col": Color(0.24, 0.30, 0.18) },
	"arm_r": { "root": "ArmR_5",    "parent": "Chest_8", "bones": ["ArmR_5", "ForeR_4", "HandR_3"],   "len": 0.56, "rad": 0.065,"col": Color(0.24, 0.30, 0.18) },
	"leg_l": { "root": "ThighL_12", "parent": "Hips_16", "bones": ["ThighL_12", "ShinL_11", "FootL_10"], "len": 0.78, "rad": 0.085,"col": Color(0.20, 0.18, 0.15) },
	"leg_r": { "root": "ThighR_15", "parent": "Hips_16", "bones": ["ThighR_15", "ShinR_14", "FootR_13"], "len": 0.78, "rad": 0.085,"col": Color(0.20, 0.18, 0.15) },
}

var _skeleton: Skeleton3D = null
var _ragdoll: Node = null
var severed_limbs: Dictionary = {} ## limb_key -> true
var severed_bone_indices: Dictionary = {} ## bone_idx -> true
var _stump_nodes: Array[Node] = []

func setup(skeleton: Skeleton3D, ragdoll: Node) -> void:
	_skeleton = skeleton
	_ragdoll = ragdoll

func is_limb_severed(limb_key: String) -> bool:
	return bool(severed_limbs.get(limb_key, false))

func has_severed_leg() -> bool:
	return is_limb_severed("leg_l") or is_limb_severed("leg_r")

func detect_limb_from_hit(hit_world_pos: Vector3, is_explosive: bool, is_lethal: bool) -> String:
	if _skeleton == null:
		return ""
	# Check closest unsevered limb bone to the exact bullet/blast impact point
	if hit_world_pos.is_finite():
		var best_limb := ""
		var best_dist := 0.52 if not is_explosive else 0.75
		for lkey in LIMB_CHAINS.keys():
			if is_limb_severed(lkey):
				continue
			var spec: Dictionary = LIMB_CHAINS[lkey]
			for bname in spec["bones"]:
				var bidx := _skeleton.find_bone(String(bname))
				if bidx < 0:
					continue
				var bpos := _skeleton.global_transform * _skeleton.get_bone_global_pose(bidx).origin
				var d := bpos.distance_to(hit_world_pos)
				if d < best_dist:
					best_dist = d
					best_limb = String(lkey)
		if best_limb != "":
			return best_limb
	# Explosive blasts without a pinpointed limb hit can tear off a random limb (or head on lethal hit)
	if is_explosive:
		var cands: Array[String] = ["leg_l", "leg_r", "arm_l", "arm_r"]
		if is_lethal:
			cands.append("head")
		cands.shuffle()
		for c in cands:
			if not is_limb_severed(c):
				return c
	return ""

func sever_limb(limb_key: String, impulse_dir: Vector3, body_origin: Vector3) -> void:
	if _skeleton == null or not LIMB_CHAINS.has(limb_key) or is_limb_severed(limb_key):
		return
	var spec: Dictionary = LIMB_CHAINS[limb_key]
	severed_limbs[limb_key] = true

	var root_idx := _skeleton.find_bone(String(spec["root"]))
	var sever_world_pos := body_origin + Vector3(0.0, 1.0, 0.0)
	if root_idx >= 0:
		sever_world_pos = _skeleton.global_transform * _skeleton.get_bone_global_pose(root_idx).origin

	for bname in spec["bones"]:
		var bidx := _skeleton.find_bone(String(bname))
		if bidx >= 0:
			severed_bone_indices[bidx] = true
			_skeleton.set_bone_pose_scale(bidx, Vector3(0.001, 0.001, 0.001))

	if _ragdoll != null and _ragdoll.has_method("set_severed_bones"):
		_ragdoll.set_severed_bones(severed_bone_indices)

	# 1. Attach wet crimson flesh + bone stump cap & pulsing arterial spray to parent bone
	_attach_stump(String(spec["parent"]), String(spec["root"]), float(spec["rad"]))

	# 2. Spawn detached flying physical limb (or head-burst skull chunks!)
	var dir := impulse_dir.normalized() if impulse_dir.length_squared() > 0.01 else Vector3.UP
	if limb_key == "head":
		_spawn_head_burst(sever_world_pos, dir)
	else:
		_spawn_detached_limb(sever_world_pos, dir, float(spec["len"]), float(spec["rad"]), spec["col"], limb_key.begins_with("leg"))

	# 3. Spawn permanent glossy crimson blood pool on the ground beneath (persists until end of match!)
	spawn_blood_pool(body_origin, 1.55 if limb_key == "head" else 1.25)

func apply_severed_scales() -> void:
	if _skeleton == null or severed_bone_indices.is_empty():
		return
	for bidx in severed_bone_indices.keys():
		_skeleton.set_bone_pose_scale(int(bidx), Vector3(0.001, 0.001, 0.001))

func reset_all() -> void:
	if _skeleton != null:
		for bidx in severed_bone_indices.keys():
			_skeleton.set_bone_pose_scale(int(bidx), Vector3.ONE)
	severed_limbs.clear()
	severed_bone_indices.clear()
	if _ragdoll != null and _ragdoll.has_method("set_severed_bones"):
		_ragdoll.set_severed_bones({})
	for n in _stump_nodes:
		if is_instance_valid(n):
			n.queue_free()
	_stump_nodes.clear()

func _attach_stump(parent_bone: String, child_bone: String, radius: float) -> void:
	if _skeleton == null:
		return
	var p_idx := _skeleton.find_bone(parent_bone)
	var c_idx := _skeleton.find_bone(child_bone)
	if p_idx < 0:
		return
	var ba := BoneAttachment3D.new()
	ba.bone_name = parent_bone
	_skeleton.add_child(ba)
	_stump_nodes.append(ba)

	var local_off := Vector3.ZERO
	if c_idx >= 0:
		var p_rest := _skeleton.get_bone_global_rest(p_idx)
		var c_rest := _skeleton.get_bone_global_rest(c_idx)
		local_off = p_rest.affine_inverse() * c_rest.origin

	# Wet crimson flesh stump
	var flesh := MeshInstance3D.new()
	var fm := SphereMesh.new()
	fm.radius = radius * 0.72
	fm.height = radius * 1.1
	fm.radial_segments = 8
	fm.rings = 5
	flesh.mesh = fm
	var fmat := StandardMaterial3D.new()
	fmat.albedo_color = Color(0.42, 0.02, 0.02)
	fmat.roughness = 0.16
	flesh.material_override = fmat
	flesh.position = local_off
	ba.add_child(flesh)

	# Exposed white marrow bone core
	var bone := MeshInstance3D.new()
	var bm := CylinderMesh.new()
	bm.top_radius = radius * 0.24
	bm.bottom_radius = radius * 0.26
	bm.height = radius * 0.85
	bm.radial_segments = 6
	bone.mesh = bm
	var bmat := StandardMaterial3D.new()
	bmat.albedo_color = Color(0.88, 0.84, 0.76)
	bmat.roughness = 0.45
	bone.material_override = bmat
	bone.position = local_off
	ba.add_child(bone)

	# Arterial blood spray particles from the severed stump
	var spray := GPUParticles3D.new()
	spray.amount = 22
	spray.lifetime = 0.55
	spray.position = local_off
	var pm := ParticleProcessMaterial.new()
	pm.direction = Vector3(0.0, 1.0, 0.0)
	pm.spread = 48.0
	pm.gravity = Vector3(0.0, -14.0, 0.0)
	pm.initial_velocity_min = 1.6
	pm.initial_velocity_max = 4.2
	pm.scale_min = 0.06
	pm.scale_max = 0.14
	var mg := Gradient.new()
	mg.add_point(0.0, Color(0.68, 0.02, 0.02, 0.95))
	mg.add_point(0.7, Color(0.40, 0.01, 0.01, 0.70))
	mg.add_point(1.0, Color(0.22, 0.01, 0.01, 0.0))
	var mgt := GradientTexture1D.new()
	mgt.gradient = mg
	pm.color_ramp = mgt
	spray.process_material = pm
	var qm := QuadMesh.new()
	qm.size = Vector2(0.16, 0.16)
	var smat := StandardMaterial3D.new()
	smat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	smat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	smat.billboard_mode = BaseMaterial3D.BILLBOARD_PARTICLES
	smat.vertex_color_use_as_albedo = true
	smat.albedo_texture = WorldSim.get_soft_puff_texture()
	qm.material = smat
	spray.draw_pass_1 = qm
	ba.add_child(spray)
	get_tree().create_timer(5.0).timeout.connect(func() -> void:
		if is_instance_valid(spray):
			spray.emitting = false
	)

func _spawn_detached_limb(world_pos: Vector3, dir: Vector3, length: float, rad: float, cloth_col: Color, is_leg: bool) -> void:
	var root := get_tree().current_scene
	if root == null:
		return
	var rb := RigidBody3D.new()
	rb.collision_layer = 8
	rb.collision_mask = 1
	rb.mass = 4.2 if is_leg else 2.4

	# Main severed limb segment (uniform cloth + boot/glove tip + crimson cut end)
	var limb_m := MeshInstance3D.new()
	var cm := CapsuleMesh.new()
	cm.radius = rad
	cm.height = length
	cm.radial_segments = 8
	limb_m.mesh = cm
	var lmat := StandardMaterial3D.new()
	lmat.albedo_color = cloth_col
	lmat.roughness = 0.78
	limb_m.material_override = lmat
	rb.add_child(limb_m)

	# Wet crimson severed cross-section cap
	var cap := MeshInstance3D.new()
	var sp := SphereMesh.new()
	sp.radius = rad * 0.92
	sp.height = rad * 0.8
	cap.mesh = sp
	var cmat := StandardMaterial3D.new()
	cmat.albedo_color = Color(0.52, 0.02, 0.02)
	cmat.roughness = 0.15
	cap.material_override = cmat
	cap.position = Vector3(0.0, length * 0.45, 0.0)
	rb.add_child(cap)

	# Boot or tactical glove at far end
	var end_m := MeshInstance3D.new()
	var em := BoxMesh.new()
	em.size = Vector3(rad * 1.9, rad * 1.4, rad * 2.8) if is_leg else Vector3(rad * 1.5, rad * 1.6, rad * 1.4)
	end_m.mesh = em
	var emat := StandardMaterial3D.new()
	emat.albedo_color = Color(0.18, 0.13, 0.09) if is_leg else Color(0.12, 0.12, 0.13)
	emat.roughness = 0.72
	end_m.material_override = emat
	end_m.position = Vector3(0.0, -length * 0.46, rad * 0.4 if is_leg else 0.0)
	rb.add_child(end_m)

	var cs := CollisionShape3D.new()
	var sh := CapsuleShape3D.new()
	sh.radius = rad
	sh.height = length
	cs.shape = sh
	rb.add_child(cs)

	root.add_child(rb)
	rb.global_position = world_pos
	rb.linear_velocity = dir * randf_range(5.5, 10.5) + Vector3(randf_range(-2.2, 2.2), randf_range(3.0, 6.2), randf_range(-2.2, 2.2))
	rb.angular_velocity = Vector3(randf_range(-12.0, 12.0), randf_range(-10.0, 10.0), randf_range(-12.0, 12.0))
	get_tree().create_timer(12.0).timeout.connect(func() -> void:
		if is_instance_valid(rb):
			rb.queue_free()
	)

func _spawn_head_burst(world_pos: Vector3, dir: Vector3) -> void:
	var root := get_tree().current_scene
	if root == null:
		return
	# Dramatic crimson head-pop mist burst
	var mist := GPUParticles3D.new()
	mist.one_shot = true
	mist.explosiveness = 0.96
	mist.amount = 28
	mist.lifetime = 0.65
	var mp := ParticleProcessMaterial.new()
	mp.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_SPHERE
	mp.emission_sphere_radius = 0.12
	mp.direction = dir
	mp.spread = 85.0
	mp.gravity = Vector3(0.0, -11.0, 0.0)
	mp.initial_velocity_min = 2.5
	mp.initial_velocity_max = 7.5
	mp.scale_min = 0.18
	mp.scale_max = 0.46
	var mg := Gradient.new()
	mg.add_point(0.0, Color(0.66, 0.02, 0.02, 0.96))
	mg.add_point(0.6, Color(0.38, 0.01, 0.01, 0.60))
	mg.add_point(1.0, Color(0.18, 0.01, 0.01, 0.0))
	var mgt := GradientTexture1D.new()
	mgt.gradient = mg
	mp.color_ramp = mgt
	mist.process_material = mp
	var qm := QuadMesh.new()
	qm.size = Vector2(0.45, 0.45)
	var mmat := StandardMaterial3D.new()
	mmat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mmat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mmat.billboard_mode = BaseMaterial3D.BILLBOARD_PARTICLES
	mmat.vertex_color_use_as_albedo = true
	mmat.albedo_texture = WorldSim.get_soft_puff_texture()
	qm.material = mmat
	mist.draw_pass_1 = qm
	root.add_child(mist)
	mist.global_position = world_pos
	mist.emitting = true
	get_tree().create_timer(0.9).timeout.connect(mist.queue_free)

	# 5 flying gore / bone fragments
	for _i in range(5):
		var chunk := RigidBody3D.new()
		chunk.collision_layer = 8
		chunk.collision_mask = 1
		chunk.mass = 0.35
		var mi := MeshInstance3D.new()
		var bm := BoxMesh.new()
		bm.size = Vector3(randf_range(0.06, 0.11), randf_range(0.05, 0.09), randf_range(0.06, 0.11))
		mi.mesh = bm
		var cmat := StandardMaterial3D.new()
		cmat.albedo_color = Color(0.55, 0.03, 0.03) if _i % 2 == 0 else Color(0.84, 0.78, 0.70)
		cmat.roughness = 0.22
		mi.material_override = cmat
		chunk.add_child(mi)
		var cs := CollisionShape3D.new()
		var sh := BoxShape3D.new()
		sh.size = bm.size
		cs.shape = sh
		chunk.add_child(cs)
		root.add_child(chunk)
		chunk.global_position = world_pos + Vector3(randf_range(-0.08, 0.08), randf_range(-0.08, 0.08), randf_range(-0.08, 0.08))
		chunk.linear_velocity = dir * randf_range(4.5, 9.5) + Vector3(randf_range(-3.0, 3.0), randf_range(2.2, 5.8), randf_range(-3.0, 3.0))
		chunk.angular_velocity = Vector3(randf_range(-16.0, 16.0), randf_range(-16.0, 16.0), randf_range(-16.0, 16.0))
		get_tree().create_timer(10.0).timeout.connect(func() -> void:
			if is_instance_valid(chunk):
				chunk.queue_free()
		)

static var _shared_blood_mat: StandardMaterial3D = null

func _get_blood_decal_mat() -> StandardMaterial3D:
	if _shared_blood_mat != null:
		return _shared_blood_mat
	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color(0.34, 0.012, 0.012, 0.90)
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mat.roughness = 0.10
	mat.metallic = 0.12
	var grad := GradientTexture2D.new()
	grad.fill = GradientTexture2D.FILL_RADIAL
	grad.fill_from = Vector2(0.5, 0.5)
	grad.fill_to = Vector2(0.5, 0.02)
	var g := Gradient.new()
	g.set_color(0, Color(1, 1, 1, 1))
	g.add_point(0.58, Color(1, 1, 1, 0.94))
	g.add_point(0.82, Color(1, 1, 1, 0.45))
	g.set_color(1, Color(1, 1, 1, 0))
	grad.gradient = g
	mat.albedo_texture = grad
	_shared_blood_mat = mat
	return _shared_blood_mat

func _raycast_ground_y(world_pos: Vector3) -> float:
	var root := get_tree().current_scene
	if root == null or not (root is Node3D):
		return world_pos.y + 0.03
	var space := (root as Node3D).get_world_3d().direct_space_state
	var q := PhysicsRayQueryParameters3D.create(world_pos + Vector3(0.0, 0.85, 0.0), world_pos + Vector3(0.0, -5.0, 0.0))
	q.collision_mask = 1
	var hit := space.intersect_ray(q)
	if hit:
		return float(hit.position.y) + 0.028
	return maxf(0.028, world_pos.y + 0.028)

func spawn_hit_blood_splatter(world_pos: Vector3, shot_dir: Vector3 = Vector3.ZERO, heavy: bool = false) -> void:
	# Permanent organic multi-drop blood spatter on the floor/street/roof until the end of the match!
	var root := get_tree().current_scene
	if root == null:
		return
	var gy := _raycast_ground_y(world_pos)
	var push := Vector3(shot_dir.x, 0.0, shot_dir.z)
	if push.length_squared() > 0.01:
		push = push.normalized() * randf_range(0.25, 0.95)
	var center := Vector3(world_pos.x + push.x, gy, world_pos.z + push.z)

	var cluster := Node3D.new()
	root.add_child(cluster)
	cluster.global_position = center
	var mat := _get_blood_decal_mat()
	var drop_count := 4 if heavy else 2
	for di in range(drop_count):
		var drop := MeshInstance3D.new()
		var qm := QuadMesh.new()
		var r := randf_range(0.32, 0.68) if di == 0 else randf_range(0.14, 0.34)
		if heavy:
			r *= 1.35
		qm.size = Vector2(r * 2.0, r * 2.0 * randf_range(0.72, 1.28))
		drop.mesh = qm
		drop.material_override = mat
		drop.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		var off := Vector3.ZERO if di == 0 else Vector3(randf_range(-0.48, 0.48), float(di) * 0.001, randf_range(-0.48, 0.48))
		drop.position = off
		drop.rotation_degrees = Vector3(-90.0, randf_range(0.0, 360.0), 0.0)
		cluster.add_child(drop)
	WorldSim.register_blood_decal(cluster)

func spawn_blood_pool(ground_pos: Vector3, radius: float = 1.25) -> void:
	# Permanent expanding wet crimson pool (stays on the battlefield until match reset!)
	var root := get_tree().current_scene
	if root == null:
		return
	var gy := _raycast_ground_y(ground_pos)
	var cluster := Node3D.new()
	root.add_child(cluster)
	cluster.global_position = Vector3(ground_pos.x, gy, ground_pos.z)
	var mat := _get_blood_decal_mat()

	# Main irregular pool + 2 satellite lobes for organic wet-blood silhouette
	for i in range(3):
		var pool := MeshInstance3D.new()
		var qm := QuadMesh.new()
		var rad := radius if i == 0 else radius * randf_range(0.42, 0.65)
		qm.size = Vector2(rad * 2.0, rad * 2.0 * randf_range(0.82, 1.18))
		pool.mesh = qm
		pool.material_override = mat
		pool.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		pool.position = Vector3.ZERO if i == 0 else Vector3(randf_range(-0.55, 0.55), float(i) * 0.001, randf_range(-0.55, 0.55))
		pool.rotation_degrees = Vector3(-90.0, randf_range(0.0, 360.0), 0.0)
		cluster.add_child(pool)

	cluster.scale = Vector3(0.24, 1.0, 0.24)
	var tw := cluster.create_tween()
	tw.tween_property(cluster, "scale", Vector3.ONE, 1.6).set_trans(Tween.TRANS_SINE).set_ease(Tween.EASE_OUT)
	WorldSim.register_blood_decal(cluster)
