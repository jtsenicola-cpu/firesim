class_name EuphoriaRagdoll
extends Node
## Stable Euphoria-style Active Ragdoll for soldier.glb using Godot 4's PhysicalBoneSimulator3D.
## - Unbroken anatomical bone chain (including Neck_7) aligned to true bone rest segments (zero mesh stretching)
## - World-only collision mask (zero self-collision explosions)
## - Mass-proportional impact impulses + high angular damping + gentle decaying Euphoria brace curl

const BONE_SPECS := [
	# Anatomical 6DOF limits in DEGREES (Godot 4 PhysicalBone3D converts degrees->radians internally in set()!):
	# Tight axial twist (Y) prevents linear-blend-skinning "candy-wrapper" pinching (skinny arms/waist)!
	{ "name": "Hips_16",   "child": "Spine_9",   "radius": 0.16, "len": 0.24, "mass": 18.0, "joint": "none" },
	{ "name": "Spine_9",   "child": "Chest_8",   "radius": 0.16, "len": 0.24, "mass": 14.0, "joint": "6dof", "lo": Vector3(-16, -6, -12),   "hi": Vector3(20, 6, 12) },
	{ "name": "Chest_8",   "child": "Neck_7",    "radius": 0.21, "len": 0.30, "mass": 18.0, "joint": "6dof", "lo": Vector3(-14, -6, -12),   "hi": Vector3(18, 6, 12) },
	{ "name": "Neck_7",    "child": "Head_6",    "radius": 0.08, "len": 0.12, "mass": 2.8,  "joint": "6dof", "lo": Vector3(-22, -24, -16),  "hi": Vector3(24, 24, 16) },
	{ "name": "Head_6",    "child": "",          "radius": 0.12, "len": 0.22, "mass": 5.0,  "joint": "6dof", "lo": Vector3(-18, -20, -14),  "hi": Vector3(20, 20, 14) },
	{ "name": "ArmL_2",    "child": "ForeL_1",   "radius": 0.075,"len": 0.28, "mass": 3.5,  "joint": "6dof", "lo": Vector3(-95, -18, -95),  "hi": Vector3(95, 18, 95) },
	{ "name": "ForeL_1",   "child": "HandL_0",   "radius": 0.06, "len": 0.26, "mass": 2.4,  "joint": "6dof", "lo": Vector3(-15, -8, -14),   "hi": Vector3(100, 8, 14) },
	{ "name": "ArmR_5",    "child": "ForeR_4",   "radius": 0.075,"len": 0.28, "mass": 3.5,  "joint": "6dof", "lo": Vector3(-95, -18, -95),  "hi": Vector3(95, 18, 95) },
	{ "name": "ForeR_4",   "child": "HandR_3",   "radius": 0.06, "len": 0.26, "mass": 2.4,  "joint": "6dof", "lo": Vector3(-15, -8, -14),   "hi": Vector3(100, 8, 14) },
	{ "name": "ThighL_12", "child": "ShinL_11",  "radius": 0.095,"len": 0.40, "mass": 9.0,  "joint": "6dof", "lo": Vector3(-62, -10, -26),  "hi": Vector3(32, 10, 22) },
	{ "name": "ShinL_11",  "child": "FootL_10",  "radius": 0.075,"len": 0.38, "mass": 5.2,  "joint": "6dof", "lo": Vector3(-6, -6, -8),     "hi": Vector3(100, 6, 8) },
	{ "name": "ThighR_15", "child": "ShinR_14",  "radius": 0.095,"len": 0.40, "mass": 9.0,  "joint": "6dof", "lo": Vector3(-62, -10, -22),  "hi": Vector3(32, 10, 26) },
	{ "name": "ShinR_14",  "child": "FootR_13",  "radius": 0.075,"len": 0.38, "mass": 5.2,  "joint": "6dof", "lo": Vector3(-6, -6, -8),     "hi": Vector3(100, 6, 8) },
]

const MIXAMO_BONE_SPECS := [
	{ "name": "mixamorig_Hips",          "child": "mixamorig_Spine",        "radius": 0.16, "len": 0.22, "mass": 18.0, "joint": "none" },
	{ "name": "mixamorig_Spine",         "child": "mixamorig_Spine2",       "radius": 0.16, "len": 0.26, "mass": 14.0, "joint": "6dof", "lo": Vector3(-16, -6, -12),   "hi": Vector3(20, 6, 12) },
	{ "name": "mixamorig_Spine2",        "child": "mixamorig_Neck",         "radius": 0.20, "len": 0.26, "mass": 18.0, "joint": "6dof", "lo": Vector3(-14, -6, -12),   "hi": Vector3(18, 6, 12) },
	{ "name": "mixamorig_Neck",          "child": "mixamorig_Head",         "radius": 0.08, "len": 0.10, "mass": 2.8,  "joint": "6dof", "lo": Vector3(-22, -24, -16),  "hi": Vector3(24, 24, 16) },
	{ "name": "mixamorig_Head",          "child": "",                       "radius": 0.12, "len": 0.22, "mass": 5.0,  "joint": "6dof", "lo": Vector3(-18, -20, -14),  "hi": Vector3(20, 20, 14) },
	{ "name": "mixamorig_LeftArm",       "child": "mixamorig_LeftForeArm",  "radius": 0.075,"len": 0.28, "mass": 3.5,  "joint": "6dof", "lo": Vector3(-95, -18, -95),  "hi": Vector3(95, 18, 95) },
	{ "name": "mixamorig_LeftForeArm",   "child": "mixamorig_LeftHand",     "radius": 0.06, "len": 0.26, "mass": 2.4,  "joint": "6dof", "lo": Vector3(-15, -8, -14),   "hi": Vector3(100, 8, 14) },
	{ "name": "mixamorig_RightArm",      "child": "mixamorig_RightForeArm", "radius": 0.075,"len": 0.28, "mass": 3.5,  "joint": "6dof", "lo": Vector3(-95, -18, -95),  "hi": Vector3(95, 18, 95) },
	{ "name": "mixamorig_RightForeArm",  "child": "mixamorig_RightHand",    "radius": 0.06, "len": 0.26, "mass": 2.4,  "joint": "6dof", "lo": Vector3(-15, -8, -14),   "hi": Vector3(100, 8, 14) },
	{ "name": "mixamorig_LeftUpLeg",     "child": "mixamorig_LeftLeg",      "radius": 0.095,"len": 0.40, "mass": 9.0,  "joint": "6dof", "lo": Vector3(-62, -10, -26),  "hi": Vector3(32, 10, 22) },
	{ "name": "mixamorig_LeftLeg",       "child": "mixamorig_LeftFoot",     "radius": 0.075,"len": 0.38, "mass": 5.2,  "joint": "6dof", "lo": Vector3(-6, -6, -8),     "hi": Vector3(100, 6, 8) },
	{ "name": "mixamorig_RightUpLeg",    "child": "mixamorig_RightLeg",     "radius": 0.095,"len": 0.40, "mass": 9.0,  "joint": "6dof", "lo": Vector3(-62, -10, -22),  "hi": Vector3(32, 10, 26) },
	{ "name": "mixamorig_RightLeg",      "child": "mixamorig_RightFoot",    "radius": 0.075,"len": 0.38, "mass": 5.2,  "joint": "6dof", "lo": Vector3(-6, -6, -8),     "hi": Vector3(100, 6, 8) },
]

var is_active: bool = false
var _is_mixamo: bool = false
var muscle_strength: float = 0.0
var _skeleton: Skeleton3D = null
var _simulator: PhysicalBoneSimulator3D = null
var _phys_bones: Dictionary = {} ## bone_name -> PhysicalBone3D
var _bone_indices: Array[int] = []
var _rest_positions: Dictionary = {} ## bone_idx -> Vector3 (exact rest local origin, locks zero stretching!)
var _severed_bones: Dictionary = {} ## bone_idx -> true (keeps dismembered limbs collapsed at 0.001 scale!)
var _hips_idx: int = -1
var _elapsed: float = 0.0
var _hit_local_dir: Vector3 = Vector3(0.0, 0.0, 1.0)
var _brace_side: float = 1.0
var _is_explosive_launch: bool = false

func setup(skeleton: Skeleton3D) -> bool:
	if skeleton == null:
		return false
	_skeleton = skeleton
	_is_mixamo = (_skeleton.find_bone("mixamorig_Hips") >= 0)
	_simulator = PhysicalBoneSimulator3D.new()
	_simulator.name = "EuphoriaBoneSimulator"
	_skeleton.add_child(_simulator)

	var active_specs: Array = MIXAMO_BONE_SPECS if _is_mixamo else BONE_SPECS
	for spec in active_specs:
		var bname: String = spec["name"]
		var bone_idx := _skeleton.find_bone(bname)
		if bone_idx < 0:
			continue

		var pb := PhysicalBone3D.new()
		pb.name = "Phys_" + bname
		pb.bone_name = bname
		pb.mass = float(spec["mass"])
		pb.friction = 0.88
		pb.bounce = 0.04
		pb.linear_damp = 0.22
		pb.angular_damp = 1.65
		pb.collision_layer = 8
		pb.collision_mask = 1 # World only — never self-collide between limbs!

		# Align body_offset along the bone's actual rest segment toward its child bone
		var seg_len: float = float(spec["len"])
		var child_name: String = spec["child"]
		var bone_rest := _skeleton.get_bone_global_rest(bone_idx)
		var local_dir := Vector3.UP
		if child_name != "":
			var cidx := _skeleton.find_bone(child_name)
			if cidx >= 0:
				var child_rest := _skeleton.get_bone_global_rest(cidx)
				var delta_local := bone_rest.affine_inverse() * child_rest.origin
				if delta_local.length() > 0.04:
					seg_len = clampf(delta_local.length(), 0.12, 0.44)
					local_dir = delta_local.normalized()

		var rot_q := Quaternion(Vector3.UP, local_dir)
		pb.body_offset = Transform3D(Basis(rot_q), local_dir * (seg_len * 0.5))
		pb.joint_offset = Transform3D.IDENTITY

		var col := CollisionShape3D.new()
		var cap := CapsuleShape3D.new()
		cap.radius = float(spec["radius"])
		cap.height = maxf(seg_len, float(spec["radius"]) * 2.1)
		col.shape = cap
		pb.add_child(col)

		if String(spec["joint"]) == "6dof":
			pb.joint_type = PhysicalBone3D.JOINT_TYPE_6DOF
			var lo: Vector3 = spec["lo"]
			var hi: Vector3 = spec["hi"]
			for axis in ["x", "y", "z"]:
				pb.set("joint_constraints/%s/linear_limit_enabled" % axis, true)
				pb.set("joint_constraints/%s/linear_limit_lower" % axis, 0.0)
				pb.set("joint_constraints/%s/linear_limit_upper" % axis, 0.0)
				pb.set("joint_constraints/%s/linear_limit_softness" % axis, 0.01)
				pb.set("joint_constraints/%s/linear_limit_damping" % axis, 1.0)
				pb.set("joint_constraints/%s/angular_limit_enabled" % axis, true)
				pb.set("joint_constraints/%s/angular_limit_softness" % axis, 0.72)
				pb.set("joint_constraints/%s/angular_limit_restitution" % axis, 0.0)
				pb.set("joint_constraints/%s/angular_limit_damping" % axis, 1.4)
			# Pass DEGREES directly (Godot 4 PhysicalBone3D stores 6DOF angular limits in degrees!)
			pb.set("joint_constraints/x/angular_limit_lower", lo.x)
			pb.set("joint_constraints/x/angular_limit_upper", hi.x)
			pb.set("joint_constraints/y/angular_limit_lower", lo.y)
			pb.set("joint_constraints/y/angular_limit_upper", hi.y)
			pb.set("joint_constraints/z/angular_limit_lower", lo.z)
			pb.set("joint_constraints/z/angular_limit_upper", hi.z)

		_simulator.add_child(pb)
		_phys_bones[bname] = pb
		_bone_indices.append(bone_idx)
		_rest_positions[bone_idx] = _skeleton.get_bone_rest(bone_idx).origin
		if bname == "Hips_16" or bname == "mixamorig_Hips":
			_hips_idx = bone_idx

	# CRITICAL FIX:
	# 1) Restore every bone's local scale to Vector3.ONE (fixes Sketchfab_model 1.614x shrinking!)
	# 2) Lock every child bone's local position to its exact rest origin (makes neck/arm stretching
	#    and detached elbows 100% mathematically IMPOSSIBLE while keeping full Euphoria physics rotation!)
	_simulator.modification_processed.connect(_restore_bone_scales)
	_simulator.active = false
	return _phys_bones.size() > 0

func set_severed_bones(bones_map: Dictionary) -> void:
	_severed_bones = bones_map.duplicate()

func _restore_bone_scales() -> void:
	if not is_active or _skeleton == null:
		return
	for bidx in _bone_indices:
		if _severed_bones.has(bidx):
			_skeleton.set_bone_pose_scale(bidx, Vector3(0.001, 0.001, 0.001))
		else:
			_skeleton.set_bone_pose_scale(bidx, Vector3.ONE)
		if bidx != _hips_idx:
			_skeleton.set_bone_pose_position(bidx, _rest_positions[bidx])

func activate(initial_vel: Vector3, hit_impulse: Vector3, hit_world_pos: Vector3, is_explosive: bool = false) -> void:
	if _simulator == null or _phys_bones.is_empty():
		return
	is_active = true
	_elapsed = 0.0
	muscle_strength = 1.0
	_brace_side = -1.0 if randf() < 0.5 else 1.0
	_is_explosive_launch = is_explosive
	_hit_local_dir = hit_impulse.normalized() if hit_impulse.length_squared() > 0.01 else Vector3(0.0, 0.0, 1.0)

	_simulator.active = true
	_simulator.physical_bones_start_simulation()

	# Find the closest struck bone for realistic localized stagger (headshot vs torso vs leg)
	var closest_pb: PhysicalBone3D = null
	var closest_dist: float = 999.0
	var base_vel := initial_vel.limit_length(7.5)
	for pb in _phys_bones.values():
		var p: PhysicalBone3D = pb
		p.linear_velocity = base_vel * 0.72
		p.angular_velocity = Vector3.ZERO
		var d: float = p.global_position.distance_to(hit_world_pos)
		if d < closest_dist:
			closest_dist = d
			closest_pb = p

	var kick_dir := hit_impulse.normalized() if hit_impulse.length_squared() > 0.01 else Vector3(0.0, 0.1, 1.0)
	var kick_speed := clampf(hit_impulse.length() * (0.145 if is_explosive else 0.055), 1.4, 15.5 if is_explosive else 4.6)

	if is_explosive:
		# High-momentum Euphoria explosion launch: sends fighter tumbling airborne into walls/cars!
		var whole_kick := kick_dir * (kick_speed * 0.92) + Vector3.UP * clampf(kick_speed * 0.52, 4.2, 7.6)
		var spin_axis := Vector3.UP.cross(kick_dir)
		spin_axis = spin_axis.normalized() if spin_axis.length_squared() > 0.01 else Vector3.RIGHT
		for pb in _phys_bones.values():
			var p: PhysicalBone3D = pb
			p.linear_velocity += whole_kick
			p.angular_velocity += spin_axis * randf_range(3.8, 6.8) + Vector3.UP * randf_range(-2.6, 2.6)
	else:
		# Bullet / Melee handoff: apply COHERENT linear velocity across all bones (zero joint pulling!)
		# and express the localized hit stagger as pure rotational torque!
		var coherent_vel := kick_dir * (kick_speed * 0.42) + Vector3(0.0, -0.85, 0.0)
		var recoil_axis := Vector3.UP.cross(kick_dir)
		recoil_axis = recoil_axis.normalized() if recoil_axis.length_squared() > 0.01 else Vector3.RIGHT
		for pb in _phys_bones.values():
			var p: PhysicalBone3D = pb
			p.linear_velocity += coherent_vel
		if closest_pb != null:
			closest_pb.angular_velocity += recoil_axis * clampf(kick_speed * 0.85, 1.8, 4.2)
		var chest_key := "mixamorig_Spine2" if _is_mixamo else "Chest_8"
		if _phys_bones.has(chest_key):
			(_phys_bones[chest_key] as PhysicalBone3D).angular_velocity += recoil_axis * clampf(kick_speed * 0.55, 1.2, 2.8)

	# Subtle organic limb-relaxation angular velocity so arms & knees never freeze stiff
	var relax_limbs: Array = ["mixamorig_LeftArm", "mixamorig_RightArm", "mixamorig_LeftForeArm", "mixamorig_RightForeArm", "mixamorig_LeftLeg", "mixamorig_RightLeg"] if _is_mixamo else ["ArmL_2", "ArmR_5", "ForeL_1", "ForeR_4", "ShinL_11", "ShinR_14"]
	for limb_name in relax_limbs:
		if _phys_bones.has(limb_name):
			var lpb := _phys_bones[limb_name] as PhysicalBone3D
			lpb.angular_velocity += Vector3(randf_range(-1.8, 1.8), randf_range(-1.4, 1.4), randf_range(-1.8, 1.8))

func get_hips_world_pos() -> Vector3:
	var hips_pb: PhysicalBone3D = _phys_bones.get("mixamorig_Hips" if _is_mixamo else "Hips_16", null)
	if hips_pb != null and is_instance_valid(hips_pb):
		return hips_pb.global_position
	return Vector3.INF

func deactivate() -> void:
	if _simulator == null:
		return
	is_active = false
	muscle_strength = 0.0
	_simulator.physical_bones_stop_simulation()
	_simulator.active = false

func _physics_process(delta: float) -> void:
	if not is_active or _skeleton == null or _phys_bones.is_empty():
		return
	_elapsed += delta
	# Smooth 0.95s neuromuscular consciousness decay: active bracing -> visible limp exhale on the ground!
	muscle_strength = clampf(1.0 - (_elapsed / 0.95), 0.0, 1.0)

	var hips_pb: PhysicalBone3D = _phys_bones.get("mixamorig_Hips" if _is_mixamo else "Hips_16", null)
	var hips_basis: Basis = hips_pb.global_transform.basis.orthonormalized() if hips_pb != null else Basis.IDENTITY
	var hips_up: Vector3 = hips_basis.y

	# 1. TRUE EUPHORIA ACTIVE MUSCLE REACTIONS (pure rotational torque ONLY — zero linear bone stretching!)
	if muscle_strength > 0.05:
		var m := muscle_strength
		var flail_osc := sin(_elapsed * 16.0) if (_is_explosive_launch and _elapsed < 0.85) else 0.0
		var head_pb: PhysicalBone3D = _phys_bones.get("mixamorig_Head" if _is_mixamo else "Head_6", null)
		if head_pb != null:
			head_pb.angular_velocity += hips_basis.x * (2.6 * m * delta)
		var chest_pb: PhysicalBone3D = _phys_bones.get("mixamorig_Spine2" if _is_mixamo else "Chest_8", null)
		if chest_pb != null:
			chest_pb.angular_velocity += hips_basis.x * (2.0 * m * delta) + hips_up * (1.4 * _brace_side * m * delta)
		var arm_pairs: Array = [["mixamorig_LeftArm", -1.0], ["mixamorig_RightArm", 1.0]] if _is_mixamo else [["ArmL_2", -1.0], ["ArmR_5", 1.0]]
		for arm_info in arm_pairs:
			var apb: PhysicalBone3D = _phys_bones.get(arm_info[0], null)
			if apb != null:
				var side: float = float(arm_info[1])
				if absf(flail_osc) > 0.01:
					# Airborne windmill flailing during explosion launch!
					apb.angular_velocity += hips_basis.x * (side * flail_osc * 11.0 * m * delta) + hips_basis.z * (side * 4.5 * m * delta)
				apb.angular_velocity += hips_basis.x * (2.4 * m * delta) + hips_up * (1.6 * side * m * delta)
		var fore_names: Array = ["mixamorig_LeftForeArm", "mixamorig_RightForeArm"] if _is_mixamo else ["ForeL_1", "ForeR_4"]
		for fore_name in fore_names:
			var fpb: PhysicalBone3D = _phys_bones.get(fore_name, null)
			if fpb != null:
				fpb.angular_velocity += hips_basis.x * (3.2 * m * delta)
		var shin_names: Array = ["mixamorig_LeftLeg", "mixamorig_RightLeg"] if _is_mixamo else ["ShinL_11", "ShinR_14"]
		for shin_name in shin_names:
			var spb: PhysicalBone3D = _phys_bones.get(shin_name, null)
			if spb != null:
				spb.angular_velocity += hips_basis.x * (2.4 * m * delta)

	# 2. Hard velocity clamps + restful ground settling (zero jelly jitter, zero stretched limbs!)
	for pb in _phys_bones.values():
		var p: PhysicalBone3D = pb
		if p.angular_velocity.length_squared() > 36.0:
			p.angular_velocity = p.angular_velocity.limit_length(6.0)
		if p.linear_velocity.length_squared() > 196.0:
			p.linear_velocity = p.linear_velocity.limit_length(14.0)
		if muscle_strength > 0.02:
			p.angular_velocity *= exp(-2.0 * muscle_strength * delta)
		elif _elapsed > 1.45 and p.linear_velocity.length_squared() < 0.24:
			p.linear_velocity *= exp(-5.5 * delta)
			p.angular_velocity *= exp(-9.5 * delta)
