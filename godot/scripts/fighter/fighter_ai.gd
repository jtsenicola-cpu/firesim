extends Node
## Native Godot NavigationAgent3D AI Brain.
## Uses baked 3D NavMesh to smoothly walk around houses, through doorways, and engage visible targets.

var _fighter: FighterController = null
var _nav_agent: NavigationAgent3D = null
var _repath_timer: float = 0.0
var _target: FighterController = null

func _ready() -> void:
	_fighter = get_parent() as FighterController
	_nav_agent = NavigationAgent3D.new()
	_nav_agent.path_desired_distance = 0.65
	_nav_agent.target_desired_distance = 1.65
	_nav_agent.radius = 0.42
	_nav_agent.height = 1.8
	_nav_agent.avoidance_enabled = false
	_fighter.add_child.call_deferred(_nav_agent)

func compute_command(delta: float) -> InputCommand:
	var cmd := InputCommand.new()
	if _fighter == null or _nav_agent == null or not _nav_agent.is_inside_tree() or _fighter.is_ko:
		return cmd
	if WorldSim.is_sandbox() and not WorldSim.sandbox_ai_hostile:
		return cmd

	_repath_timer -= delta
	if _repath_timer <= 0.0 or _target == null or not is_instance_valid(_target) or _target.is_ko or WorldSim.are_allies(_fighter, _target):
		_repath_timer = 0.35
		_target = _pick_best_target()
		if _target != null:
			_nav_agent.target_position = _target.global_position

	if _target == null:
		return cmd

	var to_target: Vector3 = _target.global_position - _fighter.global_position
	var dist := to_target.length()
	var has_los := _has_line_of_sight(_target)

	# Automatically open any closed house door right in front of the AI
	for door in get_tree().get_nodes_in_group("house_doors"):
		if door.global_position.distance_to(_fighter.global_position) <= 2.3 and not door.is_open:
			door.open_door()

	# Navigate along the baked 3D NavMesh (smoothly routes through doors & around walls!)
	var next_pos: Vector3 = _nav_agent.get_next_path_position()
	var move_vec: Vector3 = next_pos - _fighter.global_position
	move_vec.y = 0.0
	var melee_only: bool = WorldSim.is_melee_only()
	var stop_dist: float = 1.65 if melee_only else (12.0 if has_los else 1.8)

	if dist > stop_dist and move_vec.length_squared() > 0.02:
		var world_dir := move_vec.normalized()
		cmd.aim_yaw = atan2(-world_dir.x, -world_dir.z)
		cmd.move_dir = Vector2(0.0, -1.0)
		cmd.sprint = dist > 6.0
	else:
		cmd.aim_yaw = atan2(-to_target.x, -to_target.z)
		cmd.secondary_held = not melee_only

	# Engage target when in range & clear sightline (or lob grenade / RPG at enemies behind cover!)
	if melee_only:
		cmd.weapon_slot = FighterController.WeaponSlot.FISTS
		if dist <= FighterController.MELEE_RANGE and has_los:
			cmd.aim_yaw = atan2(-to_target.x, -to_target.z)
			cmd.primary_pressed = true
	else:
		if has_los and dist <= FighterController.RIFLE_RANGE * 0.72:
			cmd.weapon_slot = FighterController.WeaponSlot.RIFLE
			cmd.aim_yaw = atan2(-to_target.x, -to_target.z)
			cmd.aim_pitch = clampf(atan2(to_target.y, maxf(0.1, Vector2(to_target.x, to_target.z).length())), -0.45, 0.45)
			cmd.secondary_held = true
			cmd.primary_pressed = true
			cmd.primary_held = true
			# Occasionally lob a Frag Grenade at medium range
			if dist > 7.5 and dist < 17.0 and _fighter.grenade_cooldown <= 0.0 and randf() < 0.015:
				cmd.grenade_pressed = true
		elif not has_los and dist > 6.0 and dist < 14.0 and _fighter.grenade_cooldown <= 0.0 and randf() < 0.012:
			cmd.aim_yaw = atan2(-to_target.x, -to_target.z)
			cmd.grenade_pressed = true

	return cmd

func _pick_best_target() -> FighterController:
	var best: FighterController = null
	var best_score: float = -1e9
	for f in WorldSim.fighters:
		if f == _fighter or not is_instance_valid(f) or f.is_ko:
			continue
		if WorldSim.are_allies(_fighter, f):
			continue
		var d: float = _fighter.global_position.distance_to((f as Node3D).global_position)
		var score: float = 100.0 - d * 3.0
		if _has_line_of_sight(f):
			score += 28.0
		if f == _target:
			score += 6.0
		if score > best_score:
			best_score = score
			best = f
	return best

func _has_line_of_sight(other: FighterController) -> bool:
	var space := _fighter.get_world_3d().direct_space_state
	var a := _fighter.global_position + Vector3(0.0, 1.3, 0.0)
	var b := other.global_position + Vector3(0.0, 1.2, 0.0)
	var q := PhysicsRayQueryParameters3D.create(a, b)
	q.exclude = [_fighter]
	var res := space.intersect_ray(q)
	return (not res) or res.collider == other
