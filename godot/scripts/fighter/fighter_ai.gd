extends Node
## 5-Role Multi-Lane Tactical Squad AI Brain:
## - Roles: "assault" (Boulevard), "north_flank" (North Market St), "south_flank" (South Quarter),
##   "sniper" (Sniper Rifle -> Elevated Watchtower), "demo" (Civic Plaza RPG Breacher)
## - Enforces max 2 carried weapons, actively scavenges role-preferred loot, strafe-dodges, seeks Medkits,
##   and uses multi-stage lane routes so squads never bunch up in a single lane!

var _fighter: FighterController = null
var _nav_agent: NavigationAgent3D = null
var _repath_timer: float = 0.0
var _target: FighterController = null
var _move_goal: Vector3 = Vector3.ZERO
var _has_move_goal: bool = false
var _assigned_perch: Vector3 = Vector3.INF
var _route_points: Array[Vector3] = []
var _route_idx: int = 0
var _strafe_dir: float = 1.0
var _strafe_timer: float = 0.0
var _stuck_timer: float = 0.0
var _last_pos: Vector3 = Vector3.ZERO

func _ready() -> void:
	_fighter = get_parent() as FighterController
	_nav_agent = NavigationAgent3D.new()
	_nav_agent.path_desired_distance = 1.15
	_nav_agent.target_desired_distance = 1.75
	_nav_agent.radius = 0.42
	_nav_agent.height = 1.8
	_nav_agent.avoidance_enabled = false
	_fighter.add_child.call_deferred(_nav_agent)
	_strafe_dir = 1.0 if randf() < 0.5 else -1.0
	_build_role_route()

func _build_role_route() -> void:
	_route_points.clear()
	_route_idx = 0
	if _fighter == null:
		return
	# Blue Squad (team 0) advances West -> East; Red Squad (team 1) advances East -> West!
	var is_blue := (_fighter.team_id == 0)
	var role := _fighter.ai_role
	match role:
		"north_flank":
			if is_blue:
				_route_points = [Vector3(-68.0, 0.2, -26.0), Vector3(-68.0, 0.2, -52.0), Vector3(0.0, 0.2, -52.0), Vector3(68.0, 0.2, -52.0), Vector3(68.0, 0.2, -12.0)]
			else:
				_route_points = [Vector3(68.0, 0.2, -26.0), Vector3(68.0, 0.2, -52.0), Vector3(0.0, 0.2, -52.0), Vector3(-68.0, 0.2, -52.0), Vector3(-68.0, 0.2, -12.0)]
		"south_flank":
			if is_blue:
				_route_points = [Vector3(-64.0, 0.2, 26.0), Vector3(-36.0, 0.2, 34.0), Vector3(0.0, 0.2, 34.0), Vector3(44.0, 0.2, 30.0), Vector3(68.0, 0.2, 16.0)]
			else:
				_route_points = [Vector3(64.0, 0.2, 26.0), Vector3(36.0, 0.2, 34.0), Vector3(0.0, 0.2, 34.0), Vector3(-44.0, 0.2, 30.0), Vector3(-68.0, 0.2, 16.0)]
		"demo":
			if is_blue:
				_route_points = [Vector3(-54.0, 0.2, -16.0), Vector3(-24.0, 0.2, -19.0), Vector3(0.0, 0.2, -18.0), Vector3(28.0, 0.2, -19.0), Vector3(58.0, 0.2, -12.0)]
			else:
				_route_points = [Vector3(54.0, 0.2, -16.0), Vector3(28.0, 0.2, -19.0), Vector3(0.0, 0.2, -18.0), Vector3(-24.0, 0.2, -19.0), Vector3(-58.0, 0.2, -12.0)]
		"sniper":
			if is_blue:
				_route_points = [Vector3(-60.0, 0.2, 14.0), Vector3(-16.0, 0.2, -16.0), Vector3(0.0, 0.2, -24.0)]
			else:
				_route_points = [Vector3(60.0, 0.2, 14.0), Vector3(16.0, 0.2, -16.0), Vector3(0.0, 0.2, -24.0)]
		_:
			# Assault pushes Main Barangay Boulevard with mid-street cover points
			if is_blue:
				_route_points = [Vector3(-56.0, 0.2, 9.5), Vector3(-22.0, 0.2, 9.5), Vector3(16.0, 0.2, 9.5), Vector3(56.0, 0.2, 9.5)]
			else:
				_route_points = [Vector3(56.0, 0.2, 9.5), Vector3(22.0, 0.2, 9.5), Vector3(-16.0, 0.2, 9.5), Vector3(-56.0, 0.2, 9.5)]

func compute_command(delta: float) -> InputCommand:
	var cmd := InputCommand.new()
	if _fighter == null or _nav_agent == null or not _nav_agent.is_inside_tree() or _fighter.is_ko:
		return cmd
	if WorldSim.is_sandbox() and not WorldSim.sandbox_ai_hostile:
		return cmd

	var my_pos := _fighter.global_position
	var melee_only: bool = WorldSim.is_melee_only()

	# Unstuck detector: vault/jump or advance route index if blocked by rubble
	if _has_move_goal and my_pos.distance_squared_to(_last_pos) < 0.008:
		_stuck_timer += delta
		if _stuck_timer > 0.90:
			cmd.jump_pressed = true
			_stuck_timer = 0.0
			if not _route_points.is_empty():
				_route_idx = (_route_idx + 1) % _route_points.size()
	else:
		_stuck_timer = maxf(0.0, _stuck_timer - delta * 2.0)
	_last_pos = my_pos

	_strafe_timer -= delta
	if _strafe_timer <= 0.0:
		_strafe_timer = randf_range(0.85, 2.0)
		_strafe_dir = -_strafe_dir

	# Automatically open any closed house door right in front of the AI
	for door in get_tree().get_nodes_in_group("house_doors"):
		if is_instance_valid(door) and (door as Node3D).global_position.distance_to(my_pos) <= 2.6 and not door.is_open:
			door.open_door()

	_repath_timer -= delta
	if _repath_timer <= 0.0 or _target == null or not is_instance_valid(_target) or _target.is_ko or WorldSim.are_allies(_fighter, _target):
		_repath_timer = 0.40
		_target = _pick_best_target()
		_update_tactical_goal(melee_only)

	var has_sniper: bool = (not melee_only) and _fighter.has_weapon(FighterController.WeaponSlot.SNIPER)
	var has_rifle: bool = (not melee_only) and _fighter.has_weapon(FighterController.WeaponSlot.RIFLE)
	var has_rpg: bool = (not melee_only) and _fighter.has_weapon(FighterController.WeaponSlot.RPG)
	var has_flamer: bool = (not melee_only) and _fighter.has_weapon(FighterController.WeaponSlot.FLAMETHROWER)
	var has_ranged: bool = (not melee_only) and _fighter.has_any_ranged_weapon()

	var target_dist := 999.0
	var to_target := Vector3.ZERO
	var has_los := false
	if _target != null and is_instance_valid(_target) and not _target.is_ko:
		to_target = _target.global_position - my_pos
		target_dist = to_target.length()
		has_los = _has_line_of_sight(_target)

	# 1. Perched Sniper Overwatch: crouch on the watchtower deck & pick off enemies across the map!
	var on_perch := has_sniper and _assigned_perch.is_finite() and my_pos.distance_to(_assigned_perch) < 3.0
	if on_perch:
		cmd.crouch = true
		cmd.weapon_slot = FighterController.WeaponSlot.SNIPER
		if _target != null and has_los and target_dist <= FighterController.SNIPER_RANGE * 0.94:
			cmd.aim_yaw = atan2(-to_target.x, -to_target.z)
			cmd.aim_pitch = clampf(atan2(to_target.y + 0.12, maxf(0.1, Vector2(to_target.x, to_target.z).length())), -0.62, 0.52)
			cmd.secondary_held = true
			cmd.primary_pressed = true
		return cmd

	# 2. Active Combat Engagement + Role-Smart Weapon Switching & Strafe-Dodging!
	var engaging := false
	if _target != null and has_los:
		if melee_only or not has_ranged:
			cmd.weapon_slot = FighterController.WeaponSlot.FISTS
			if target_dist <= FighterController.MELEE_RANGE:
				engaging = true
				cmd.aim_yaw = atan2(-to_target.x, -to_target.z)
				cmd.primary_pressed = true
				if _fighter.grapple_cooldown <= 0.0 and randf() < 0.22:
					cmd.grapple_pressed = true
		else:
			var chosen_slot := _fighter.weapon_slot
			if has_sniper and target_dist > 26.0:
				chosen_slot = FighterController.WeaponSlot.SNIPER
			elif has_flamer and target_dist < 11.5:
				chosen_slot = FighterController.WeaponSlot.FLAMETHROWER
			elif has_rpg and target_dist > 14.0 and target_dist < 48.0 and (_fighter.ai_role == "demo" or randf() < 0.15):
				chosen_slot = FighterController.WeaponSlot.RPG
			elif has_rifle:
				chosen_slot = FighterController.WeaponSlot.RIFLE
			elif has_sniper:
				chosen_slot = FighterController.WeaponSlot.SNIPER
			elif has_rpg and target_dist > 10.0:
				chosen_slot = FighterController.WeaponSlot.RPG

			var max_range := FighterController.SNIPER_RANGE * 0.90 if chosen_slot == FighterController.WeaponSlot.SNIPER else FighterController.RIFLE_RANGE * 0.88
			if target_dist <= max_range:
				engaging = true
				cmd.weapon_slot = chosen_slot
				cmd.aim_yaw = atan2(-to_target.x, -to_target.z)
				cmd.aim_pitch = clampf(atan2(to_target.y, maxf(0.1, Vector2(to_target.x, to_target.z).length())), -0.48, 0.48)
				cmd.secondary_held = true
				cmd.primary_pressed = true
				cmd.primary_held = true
				# Strafe-dodge while firing; crouch briefly when sniping on flat ground
				if chosen_slot == FighterController.WeaponSlot.SNIPER and target_dist > 34.0:
					cmd.crouch = true
				elif target_dist > 6.0 and target_dist < 44.0:
					cmd.move_dir = Vector2(_strafe_dir * 0.82, -0.22 if target_dist > 18.0 else 0.16)
				if target_dist > 9.0 and target_dist < 22.0 and _fighter.grenade_cooldown <= 0.0 and randf() < 0.016:
					cmd.grenade_pressed = true

	# 3. Full-Map NavMesh Navigation
	if not engaging and _has_move_goal:
		var next_pos: Vector3 = _nav_agent.get_next_path_position()
		var move_vec: Vector3 = next_pos - my_pos
		move_vec.y = 0.0
		if move_vec.length_squared() > 0.04:
			var world_dir := move_vec.normalized()
			cmd.aim_yaw = atan2(-world_dir.x, -world_dir.z)
			cmd.move_dir = Vector2(0.0, -1.0)
			cmd.sprint = true
		# Demo/Assault lobbing grenades or RPG at enemies hiding behind destructible walls!
		if not melee_only and _target != null and not has_los and target_dist > 7.5 and target_dist < 18.0 and _fighter.grenade_cooldown <= 0.0 and randf() < 0.012:
			cmd.aim_yaw = atan2(-to_target.x, -to_target.z)
			cmd.grenade_pressed = true

	return cmd

func _update_tactical_goal(melee_only: bool) -> void:
	var my_pos := _fighter.global_position
	_has_move_goal = false

	# Priority 1: Wounded (< 42 HP) -> grab nearest Medkit!
	if _fighter.hp < 42.0:
		var best_mk: Node3D = null
		var best_d := 50.0
		for mk in get_tree().get_nodes_in_group("medkits"):
			if is_instance_valid(mk) and (mk as Node3D).visible:
				var d := my_pos.distance_to((mk as Node3D).global_position)
				if d < best_d:
					best_d = d
					best_mk = mk as Node3D
		if best_mk != null:
			_set_goal(best_mk.global_position)
			return

	# Priority 2: Weapon Scavenging (respecting MAX 2 weapons + role preferences!)
	var needs_weapon: bool = (not melee_only) and (_fighter.carried_weapons.is_empty() or (_fighter.ai_role == "sniper" and not _fighter.has_weapon(FighterController.WeaponSlot.SNIPER)) or (_fighter.ai_role == "demo" and not _fighter.has_weapon(FighterController.WeaponSlot.RPG) and _fighter.carried_weapons.size() < 2))
	if needs_weapon:
		var best_wp := _find_best_weapon_pickup(my_pos)
		if best_wp != null:
			_set_goal(best_wp.global_position)
			return

	# Priority 3: Designated Sniper with Sniper Rifle -> climb onto nearest unoccupied Sniper Watchtower!
	if not melee_only and _fighter.has_weapon(FighterController.WeaponSlot.SNIPER) and not WorldSim.sniper_perches.is_empty():
		if not _assigned_perch.is_finite():
			_assigned_perch = _pick_sniper_perch()
		if _assigned_perch.is_finite():
			_set_goal(_assigned_perch)
			return
	else:
		_assigned_perch = Vector3.INF

	# Priority 4: Close-range / visible enemy engagement vs. Role Lane Flanking!
	var under_fire: bool = _fighter._time_since_damage < 2.5
	if _target != null and is_instance_valid(_target):
		var d := my_pos.distance_to(_target.global_position)
		var engage_dist := 34.0 if (_fighter.ai_role == "north_flank" or _fighter.ai_role == "south_flank") else 46.0
		if d < engage_dist or _has_line_of_sight(_target) or under_fire or melee_only:
			_set_goal(_target.global_position)
			return

	# Priority 5: Commit to Role-Specific Multi-Lane Route across the 340m Barangay Town!
	if _route_points.is_empty():
		_build_role_route()
	if not _route_points.is_empty():
		var wp := _route_points[_route_idx]
		if my_pos.distance_to(wp) < 5.5:
			_route_idx = (_route_idx + 1) % _route_points.size()
			wp = _route_points[_route_idx]
		_set_goal(wp)
	elif _target != null:
		_set_goal(_target.global_position)

func _find_best_weapon_pickup(my_pos: Vector3) -> Node3D:
	var best_wp: Node3D = null
	var best_score := -1e9
	for wp in get_tree().get_nodes_in_group("weapon_pickups"):
		if not is_instance_valid(wp) or not bool(wp.get("is_available")):
			continue
		var slot: int = int(wp.get("weapon_slot"))
		if _fighter.has_weapon(slot):
			continue
		var wp_pos := (wp as Node3D).global_position
		var d := my_pos.distance_to(wp_pos)
		var pref := 10.0
		if _fighter.ai_role == "sniper" and slot == FighterController.WeaponSlot.SNIPER:
			pref = 85.0
		elif _fighter.ai_role == "demo" and slot == FighterController.WeaponSlot.RPG:
			pref = 60.0
		elif slot == FighterController.WeaponSlot.RIFLE:
			pref = 28.0
		# Prefer ground-level pickups slightly over 5m towers when unarmed, unless specifically Sniper role
		if wp_pos.y > 2.5 and _fighter.ai_role != "sniper":
			pref -= 20.0
		var sc := pref - d
		if sc > best_score:
			best_score = sc
			best_wp = wp as Node3D
	return best_wp

func _set_goal(pos: Vector3) -> void:
	_move_goal = pos
	_has_move_goal = true
	if _nav_agent != null and _nav_agent.is_inside_tree():
		_nav_agent.target_position = pos

func _pick_sniper_perch() -> Vector3:
	var best := Vector3.INF
	var best_d := 1e9
	var my_pos := _fighter.global_position
	for perch in WorldSim.sniper_perches:
		var occupied := false
		for f in WorldSim.fighters:
			if f == _fighter or not is_instance_valid(f) or f.is_ko:
				continue
			if (f as Node3D).global_position.distance_to(perch) < 3.2:
				occupied = true
				break
		if occupied:
			continue
		var d := my_pos.distance_to(perch)
		if d < best_d:
			best_d = d
			best = perch
	return best

func _pick_best_target() -> FighterController:
	var best: FighterController = null
	var best_score: float = -1e9
	for f in WorldSim.fighters:
		if f == _fighter or not is_instance_valid(f) or f.is_ko:
			continue
		if WorldSim.are_allies(_fighter, f):
			continue
		var d: float = _fighter.global_position.distance_to((f as Node3D).global_position)
		var score: float = 160.0 - d * 1.25
		if _has_line_of_sight(f):
			score += 42.0
		if f == _target:
			score += 8.0
		if score > best_score:
			best_score = score
			best = f
	return best

func _has_line_of_sight(other: FighterController) -> bool:
	var space := _fighter.get_world_3d().direct_space_state
	var a := _fighter.global_position + Vector3(0.0, 1.45, 0.0)
	var b := other.global_position + Vector3(0.0, 1.25, 0.0)
	var q := PhysicsRayQueryParameters3D.create(a, b)
	q.exclude = [_fighter]
	var res := space.intersect_ray(q)
	return (not res) or res.collider == other
