class_name EuphoriaRagdoll
extends Node
## Euphoria-style Active Ragdoll for soldier.glb using Godot 4's PhysicalBoneSimulator3D.
## Combines 12 anatomically constrained PhysicalBone3D limbs with decaying PD muscle-spring torques
## (reactive protective curl/brace during the first 0.95s, then natural limp relaxation over terrain).

const BONE_SPECS := [
	{ "name": "Hips_16",   "radius": 0.14, "height": 0.28, "mass": 14.0, "joint": "none" },
	{ "name": "Spine_9",   "radius": 0.13, "height": 0.24, "mass": 10.0, "joint": "cone", "swing": 32.0, "twist": 24.0 },
	{ "name": "Chest_8",   "radius": 0.15, "height": 0.30, "mass": 14.0, "joint": "cone", "swing": 30.0, "twist": 26.0 },
	{ "name": "Head_6",    "radius": 0.11, "height": 0.24, "mass": 4.8,  "joint": "cone", "swing": 42.0, "twist": 40.0 },
	{ "name": "ArmL_2",    "radius": 0.065, "height": 0.28, "mass": 3.2, "joint": "cone", "swing": 72.0, "twist": 45.0 },
	{ "name": "ForeL_1",   "radius": 0.055, "height": 0.26, "mass": 2.2, "joint": "cone", "swing": 65.0, "twist": 20.0 },
	{ "name": "ArmR_5",    "radius": 0.065, "height": 0.28, "mass": 3.2, "joint": "cone", "swing": 72.0, "twist": 45.0 },
	{ "name": "ForeR_4",   "radius": 0.055, "height": 0.26, "mass": 2.2, "joint": "cone", "swing": 65.0, "twist": 20.0 },
	{ "name": "ThighL_12", "radius": 0.085, "height": 0.40, "mass": 7.5, "joint": "cone", "swing": 65.0, "twist": 25.0 },
	{ "name": "ShinL_11",  "radius": 0.068, "height": 0.38, "mass": 4.5, "joint": "cone", "swing": 62.0, "twist": 14.0 },
	{ "name": "ThighR_15", "radius": 0.085, "height": 0.40, "mass": 7.5, "joint": "cone", "swing": 65.0, "twist": 25.0 },
	{ "name": "ShinR_14",  "radius": 0.068, "height": 0.38, "mass": 4.5, "joint": "cone", "swing": 62.0, "twist": 14.0 },
]

var is_active: bool = false
var muscle_strength: float = 0.0
var _skeleton: Skeleton3D = null
var _simulator: PhysicalBoneSimulator3D = null
var _phys_bones: Dictionary = {} ## bone_name -> PhysicalBone3D
var _target_local_rot: Dictionary = {} ## bone_name -> Quaternion (protective Euphoria curl pose)
var _elapsed: float = 0.0
var _rng_curl: float = 1.0

func setup(skeleton: Skeleton3D) -> bool:
	if skeleton == null:
		return false
	_skeleton = skeleton
	_simulator = PhysicalBoneSimulator3D.new()
	_simulator.name = "EuphoriaBoneSimulator"
	_skeleton.add_child(_simulator)

	for spec in BONE_SPECS:
		var bname: String = spec["name"]
		var bone_idx := _skeleton.find_bone(bname)
		if bone_idx < 0:
			continue
		var pb := PhysicalBone3D.new()
		pb.name = "Phys_" + bname
		pb.bone_name = bname
		pb.mass = float(spec["mass"])
		pb.friction = 0.78
		pb.bounce = 0.08
		pb.linear_damp = 0.65
		pb.angular_damp = 1.85
		pb.collision_layer = 8
		pb.collision_mask = 1 # Collides cleanly with ground, sidewalks, stairs & walls

		# Position capsule along the bone toward its first child (or default length)
		var col := CollisionShape3D.new()
		var cap := CapsuleShape3D.new()
		cap.radius = float(spec["radius"])
		cap.height = float(spec["height"])
		col.shape = cap
		pb.add_child(col)

		var jtype: String = spec["joint"]
		if jtype == "cone":
			pb.joint_type = PhysicalBone3D.JOINT_TYPE_CONE
			pb.set("joint_constraints/swing_span", float(spec["swing"]))
			pb.set("joint_constraints/twist_span", float(spec["twist"]))
			pb.set("joint_constraints/bias", 0.35)
			pb.set("joint_constraints/softness", 0.75)
			pb.set("joint_constraints/relaxation", 0.85)

		_simulator.add_child(pb)
		_phys_bones[bname] = pb

	_build_protective_pose_targets()
	_simulator.active = false
	return _phys_bones.size() > 0

func _build_protective_pose_targets() -> void:
	# Subtle reactive brace pose: arms tuck inward toward chest/face, torso curls slightly, knees flex
	_target_local_rot["Spine_9"] = Quaternion.from_euler(Vector3(0.28, 0.0, 0.0))
	_target_local_rot["Chest_8"] = Quaternion.from_euler(Vector3(0.32, 0.0, 0.0))
	_target_local_rot["Head_6"] = Quaternion.from_euler(Vector3(0.35, 0.0, 0.0))
	_target_local_rot["ArmL_2"] = Quaternion.from_euler(Vector3(0.55, 0.35, -0.45))
	_target_local_rot["ForeL_1"] = Quaternion.from_euler(Vector3(0.85, 0.0, 0.0))
	_target_local_rot["ArmR_5"] = Quaternion.from_euler(Vector3(0.55, -0.35, 0.45))
	_target_local_rot["ForeR_4"] = Quaternion.from_euler(Vector3(0.85, 0.0, 0.0))
	_target_local_rot["ThighL_12"] = Quaternion.from_euler(Vector3(-0.32, 0.0, 0.08))
	_target_local_rot["ShinL_11"] = Quaternion.from_euler(Vector3(0.55, 0.0, 0.0))
	_target_local_rot["ThighR_15"] = Quaternion.from_euler(Vector3(-0.28, 0.0, -0.08))
	_target_local_rot["ShinR_14"] = Quaternion.from_euler(Vector3(0.48, 0.0, 0.0))

func activate(initial_vel: Vector3, hit_impulse: Vector3, hit_world_pos: Vector3) -> void:
	if _simulator == null or _phys_bones.is_empty():
		return
	is_active = true
	_elapsed = 0.0
	muscle_strength = 1.0
	_rng_curl = -1.0 if randf() < 0.5 else 1.0

	_simulator.active = true
	_simulator.physical_bones_start_simulation()

	# Find the bone closest to the impact point for localized Euphoria hit reaction!
	var closest_pb: PhysicalBone3D = null
	var closest_dist: float = 999.0
	for pb in _phys_bones.values():
		var p: PhysicalBone3D = pb
		p.linear_velocity = initial_vel * 0.75
		p.angular_velocity = Vector3(randf_range(-1.8, 1.8), randf_range(-2.2, 2.2), randf_range(-1.8, 1.8))
		var d: float = p.global_position.distance_to(hit_world_pos)
		if d < closest_dist:
			closest_dist = d
			closest_pb = p

	# Apply strong localized impulse to the struck limb/torso + broader momentum to chest & hips
	var clamped_imp := hit_impulse.limit_length(160.0)
	if closest_pb != null:
		closest_pb.apply_central_impulse(clamped_imp * 0.85)
	if _phys_bones.has("Chest_8"):
		(_phys_bones["Chest_8"] as PhysicalBone3D).apply_central_impulse(clamped_imp * 0.45 + Vector3.UP * 14.0)
	if _phys_bones.has("Hips_16"):
		(_phys_bones["Hips_16"] as PhysicalBone3D).apply_central_impulse(clamped_imp * 0.35)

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
	# Euphoria muscle stiffness decays smoothly from active bracing (1.0) -> limp ragdoll (0.0) over 0.95s
	muscle_strength = maxf(0.0, 1.0 - (_elapsed / 0.95))
	if muscle_strength <= 0.01:
		return

	# Apply gentle PD reactive muscle torques so arms/head/torso curl & brace realistically during the fall
	var hips_pb: PhysicalBone3D = _phys_bones.get("Hips_16", null)
	if hips_pb == null:
		return
	var hips_basis := hips_pb.global_transform.basis.orthonormalized()

	for bname in _target_local_rot.keys():
		var pb: PhysicalBone3D = _phys_bones.get(bname, null)
		if pb == null:
			continue
		var target_q: Quaternion = _target_local_rot[bname]
		var desired_basis := hips_basis * Basis(target_q)
		var cur_basis := pb.global_transform.basis.orthonormalized()
		var rot_diff := (desired_basis * cur_basis.inverse()).get_rotation_quaternion()
		var axis := rot_diff.get_axis()
		var angle := rot_diff.get_angle()
		if angle > PI:
			angle -= TAU
		if axis.is_normalized() and absf(angle) > 0.02:
			var stiffness := 18.0 * muscle_strength * pb.mass
			var damping := 2.4 * muscle_strength * pb.mass
			var torque := axis * (angle * stiffness) - pb.angular_velocity * damping
			pb.apply_torque(torque.limit_length(55.0 * pb.mass))
			# Subtle reactive arm reach / stagger curl during first 0.45s
			if _elapsed < 0.45 and (bname == "ForeL_1" or bname == "ForeR_4"):
				pb.apply_central_force(Vector3.UP * (18.0 * muscle_strength) + hips_basis.z * (-14.0 * _rng_curl * muscle_strength))
