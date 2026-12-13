extends Node
## 5-Role Multi-Lane Tactical Squad AI Brain + Anti-Sniper Cover & Combat Sense:
## - Roles: "assault" (Boulevard), "north_flank" (North Market St), "south_flank" (South Quarter),
##   "sniper" (Sniper Rifle -> Elevated Watchtower), "demo" (Civic Plaza RPG Breacher)
## - Anti-Sniper Survival: Detects being sniped/suppressed in the open, raycast-verifies hard cover behind
##   buildings/CHB walls/Jeepneys, sprint-slides into cover, crouches to break lock & regen, then flanks!
## - Smart Threat Awareness: Instantly reacts to shooters from behind/flanks, enforces max 2 weapons,
##   strafe-dodges, seeks Medkits, opens doors, and counter-fires RPGs/Sniper rifles at elevated threats.

var _fighter: FighterController = null
var _nav_agent: NavigationAgent3D = null
var _repath_timer: float = 0.0
var _target: FighterController = null
var _move_goal: Vector3 = Vector3.ZERO
var _has_move_goal: bool = false
var _assigned_perch: Vector3 = Vector3.INF
var _assigned_perch_route: Dictionary = {}
var _climbing_ramp: bool = false
var _cover_pos: Vector3 = Vector3.INF
var _cover_timer: float = 0.0
var _cover_hold_timer: float = 0.0
var _route_points: Array[Vector3] = []
var _route_idx: int = 0
var _strafe_dir: float = 1.0
var _strafe_timer: float = 0.0
var _burst_timer: float = 0.65
var _burst_firing: bool = true
var _cover_reenter_cd: float = 0.0
var _door_check_timer: float = 0.0
var _los_check_timer: float = 0.0
var _cached_los: bool = false
var _last_seen_target_pos: Vector3 = Vector3.INF
var _last_seen_timer: float = 0.0
var _suppress_timer: float = 0.0
var _jeep_stuck_timer: float = 0.0
var _danger_check_timer: float = 0.0
var _danger_escape_dir: Vector3 = Vector3.ZERO
var _danger_escape_timer: float = 0.0
var _lpg_check_timer: float = 0.0
var _lpg_trap_pos: Vector3 = Vector3.INF
var _aim_cur_yaw: float = 0.0
var _aim_cur_pitch: float = 0.0
var _aim_initialized: bool = false
var _target_acquire_timer: float = 0.0
var _last_target_id: int = 0
var _perch_idle_timer: float = 0.0
var _perch_cooldown: float = 0.0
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
	# Stagger AI sensor timers so all 9 AI bots never spike CPU on the same frame!
	_repath_timer = randf_range(0.08, 0.55)
	_los_check_timer = randf_range(0.04, 0.20)
	_danger_check_timer = randf_range(0.04, 0.22)
	_door_check_timer = randf_range(0.05, 0.28)
	_lpg_check_timer = randf_range(0.10, 0.45)
	_build_role_route()

func _build_role_route() -> void:
	_route_points.clear()
	_route_idx = 0
	if _fighter == null:
		return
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
			if is_blue:
				_route_points = [Vector3(-56.0, 0.2, 9.5), Vector3(-22.0, 0.2, 9.5), Vector3(16.0, 0.2, 9.5), Vector3(56.0, 0.2, 9.5)]
			else:
				_route_points = [Vector3(56.0, 0.2, 9.5), Vector3(22.0, 0.2, 9.5), Vector3(-16.0, 0.2, 9.5), Vector3(-56.0, 0.2, 9.5)]

func compute_command(delta: float) -> InputCommand:
	var cmd := InputCommand.new()
	if _fighter == null or _nav_agent == null or not _nav_agent.is_inside_tree() or _fighter.is_ko or _fighter.is_crippled:
		_cover_timer = 0.0
		_cover_hold_timer = 0.0
		_cover_pos = Vector3.INF
		_climbing_ramp = false
		return cmd
	# Always finish climbing a ladder once latched (never freeze mid-ladder due to cover/repath interrupts!)
	if _fighter.is_climbing_ladder:
		cmd.move_dir = Vector2(0.0, -1.0)
		return cmd
	if WorldSim.is_sandbox() and not WorldSim.sandbox_ai_hostile:
		return cmd

	# JEEPNEY SQUAD PUSH DRIVING MODE: steer down boulevard & dismount cleanly at combat range!
	if _fighter.driving_vehicle != null and is_instance_valid(_fighter.driving_vehicle):
		var veh := _fighter.driving_vehicle as Node3D
		var my_vpos := veh.global_position
		var dist_enemy := my_vpos.distance_to(_target.global_position) if (_target != null and is_instance_valid(_target) and not _target.is_ko) else 999.0
		var veh_hp := float(veh.get("hp")) if veh.get("hp") != null else 100.0
		if bool(veh.get("is_wrecked")) or veh_hp < 65.0 or dist_enemy < 24.0:
			cmd.interact_pressed = true
			_jeep_stuck_timer = 0.0
			return cmd
		if my_vpos.distance_squared_to(_last_pos) < 0.02:
			_jeep_stuck_timer += delta
			if _jeep_stuck_timer > 1.6:
				cmd.interact_pressed = true
				_jeep_stuck_timer = 0.0
				return cmd
		else:
			_jeep_stuck_timer = maxf(0.0, _jeep_stuck_timer - delta * 2.0)
		_last_pos = my_vpos
		var drive_goal := _target.global_position if (_target != null and is_instance_valid(_target)) else (_route_points[_route_idx] if not _route_points.is_empty() else Vector3.ZERO)
		var to_goal := drive_goal - my_vpos
		to_goal.y = 0.0
		if to_goal.length_squared() > 1.0:
			var desired_dir := to_goal.normalized()
			var veh_fwd := -veh.global_transform.basis.z
			var veh_right := veh.global_transform.basis.x
			var steer_dot := clampf(desired_dir.dot(veh_right) * 2.2, -1.0, 1.0)
			var fwd_dot := desired_dir.dot(veh_fwd)
			cmd.move_dir = Vector2(steer_dot, -1.0 if fwd_dot > -0.2 else 0.7)
		return cmd

	var my_pos := _fighter.global_position
	var melee_only: bool = WorldSim.is_melee_only()

	if _cover_timer > 0.0:
		_cover_timer = maxf(0.0, _cover_timer - delta)
	if _cover_hold_timer > 0.0:
		_cover_hold_timer = maxf(0.0, _cover_hold_timer - delta)
	if _cover_reenter_cd > 0.0:
		_cover_reenter_cd = maxf(0.0, _cover_reenter_cd - delta)
	if _last_seen_timer > 0.0:
		_last_seen_timer = maxf(0.0, _last_seen_timer - delta)
	if _suppress_timer > 0.0:
		_suppress_timer = maxf(0.0, _suppress_timer - delta)
	if _danger_escape_timer > 0.0:
		_danger_escape_timer = maxf(0.0, _danger_escape_timer - delta)
	if _target_acquire_timer > 0.0:
		_target_acquire_timer = maxf(0.0, _target_acquire_timer - delta)
	if _perch_cooldown > 0.0:
		_perch_cooldown = maxf(0.0, _perch_cooldown - delta)

	# 0a. DANGER-ZONE AWARENESS: Evade live Frag Grenades (combat roll/sprint away!) & active FireHazard blazes!
	_danger_check_timer -= delta
	if _danger_check_timer <= 0.0:
		_danger_check_timer = 0.18
		var escape_vec := Vector3.ZERO
		var urgent_grenade := false
		for g in get_tree().get_nodes_in_group("live_grenades"):
			if not is_instance_valid(g):
				continue
			var gp := (g as Node3D).global_position
			var gd := my_pos.distance_to(gp)
			if gd < 6.4:
				var away := my_pos - gp
				away.y = 0.0
				escape_vec += (away.normalized() if away.length_squared() > 0.01 else Vector3.BACK) * 2.5
				urgent_grenade = true
		for fh in get_tree().get_nodes_in_group("fire_hazards"):
			if not is_instance_valid(fh):
				continue
			var fp := (fh as Node3D).global_position
			var fd := my_pos.distance_to(fp)
			if fd < 3.4:
				var away_f := my_pos - fp
				away_f.y = 0.0
				escape_vec += (away_f.normalized() if away_f.length_squared() > 0.01 else Vector3.RIGHT)
		if escape_vec.length_squared() > 0.04:
			_danger_escape_dir = escape_vec.normalized()
			_danger_escape_timer = 1.15 if urgent_grenade else 0.75
			if urgent_grenade and _fighter.roll_timer <= 0.0 and _fighter.roll_cooldown <= 0.0 and _fighter.is_on_floor():
				_fighter.exit_cover()
				_fighter._start_combat_roll(_danger_escape_dir)
	if _danger_escape_timer > 0.0 and _danger_escape_dir.length_squared() > 0.04:
		_fighter.exit_cover()
		cmd.aim_yaw = atan2(-_danger_escape_dir.x, -_danger_escape_dir.z)
		cmd.move_dir = Vector2(0.0, -1.0)
		cmd.sprint = true
		return cmd

	# Controlled tactical burst-fire rhythm (slower, deliberate firefights instead of non-stop spray!)
	_burst_timer -= delta
	if _burst_timer <= 0.0:
		_burst_firing = not _burst_firing
		_burst_timer = randf_range(0.55, 0.92) if _burst_firing else randf_range(0.95, 1.55)

	_strafe_timer -= delta
	if _strafe_timer <= 0.0:
		_strafe_timer = randf_range(0.85, 2.0)
		_strafe_dir = -_strafe_dir

	# Throttled door-open check (4 Hz instead of 60 Hz across all 9 AI!)
	_door_check_timer -= delta
	if _door_check_timer <= 0.0:
		_door_check_timer = 0.25
		for door in get_tree().get_nodes_in_group("house_doors"):
			if is_instance_valid(door) and (door as Node3D).global_position.distance_to(my_pos) <= 2.6 and not door.is_open:
				door.open_door()

	# ANTI-SNIPER / OPEN-GROUND SUPPRESSION DETECTION!
	# Trigger immediate cover-seeking if sniped or taking long-range fire in the open without hard cover!
	if not melee_only and _fighter._time_since_damage < 0.35 and _fighter.last_hit_from.is_finite():
		var shooter_dist := my_pos.distance_to(_fighter.last_hit_from)
		var being_sniped := (_fighter.last_hit_weapon == "Sniper Rifle") or (shooter_dist > 34.0) or (_fighter.hp < 58.0)
		var can_counter_snipe := _fighter.has_weapon(FighterController.WeaponSlot.SNIPER) and _fighter.hp >= 65.0
		if being_sniped and not can_counter_snipe and _cover_timer <= 0.2:
			# Pop a tactical Smoke Grenade between self & sniper to break sightline while diving to cover!
			if _fighter.smoke_cooldown <= 0.0 and shooter_dist > 14.0:
				var screen_pt := my_pos.lerp(_fighter.last_hit_from, 0.32)
				_fighter.throw_smoke_grenade(screen_pt)
			var found_cover := _find_verified_cover_from(_fighter.last_hit_from)
			if found_cover.is_finite():
				_cover_pos = found_cover
				_cover_timer = 4.2
				_cover_hold_timer = 0.0
				_set_goal(_cover_pos)

	# Periodic tactical brain refresh
	_repath_timer -= delta
	if _repath_timer <= 0.0 or _target == null or not is_instance_valid(_target) or _target.is_ko or WorldSim.are_allies(_fighter, _target):
		_repath_timer = 0.55
		_target = _pick_best_target()
		if _cover_timer <= 0.0:
			_update_tactical_goal(melee_only)

	# 0. ACTIVE ANTI-SNIPER COVER EVASION & HIDING!
	if _cover_timer > 0.0 and _cover_pos.is_finite():
		var dist_to_cover := my_pos.distance_to(_cover_pos)
		if dist_to_cover > 2.2:
			# Sprint + tactical slide into verified hard cover!
			var next_c: Vector3 = _nav_agent.get_next_path_position()
			var cvec: Vector3 = next_c - my_pos
			cvec.y = 0.0
			if cvec.length_squared() > 0.04:
				var cdir := cvec.normalized()
				cmd.aim_yaw = atan2(-cdir.x, -cdir.z)
				cmd.move_dir = Vector2(_strafe_dir * 0.28, -1.0).normalized()
				cmd.sprint = true
				# Trigger tactical sprint-slide when diving the last few meters into cover!
				if dist_to_cover < 7.5 and _fighter.slide_cooldown <= 0.0:
					cmd.crouch = true
			return cmd
		else:
			# Reached verified hard cover! Snap into real cover behind the wall/barrier to break lock & regen!
			if _cover_hold_timer <= 0.0:
				_cover_hold_timer = randf_range(2.0, 3.2)
			var threat_dir := (_fighter.last_hit_from - my_pos) if _fighter.last_hit_from.is_finite() else Vector3.ZERO
			if not _fighter.is_in_cover:
				_fighter.try_enter_cover(threat_dir)
			cmd.crouch = true
			if _fighter.last_hit_from.is_finite():
				var look_threat := _fighter.last_hit_from - my_pos
				cmd.aim_yaw = atan2(-look_threat.x, -look_threat.z)
			if _cover_hold_timer <= 0.12:
				# Done hiding — break cover cleanly and advance to next flanking waypoint!
				_fighter.exit_cover()
				_cover_timer = 0.0
				_cover_pos = Vector3.INF
				_cover_reenter_cd = 3.5
				if not _route_points.is_empty():
					_route_idx = (_route_idx + 1) % _route_points.size()
			return cmd

	var has_sniper: bool = (not melee_only) and _fighter.has_weapon(FighterController.WeaponSlot.SNIPER)
	var has_rifle: bool = (not melee_only) and _fighter.has_weapon(FighterController.WeaponSlot.RIFLE)
	var has_rpg: bool = (not melee_only) and _fighter.has_weapon(FighterController.WeaponSlot.RPG)
	var has_flamer: bool = (not melee_only) and _fighter.has_weapon(FighterController.WeaponSlot.FLAMETHROWER)
	var has_ranged: bool = (not melee_only) and _fighter.has_any_ranged_weapon()

	var target_dist := 999.0
	var to_target := Vector3.ZERO
	var has_los := false
	_los_check_timer -= delta
	if _target != null and is_instance_valid(_target) and not _target.is_ko:
		var tid := _target.get_instance_id()
		if tid != _last_target_id:
			_last_target_id = tid
			_target_acquire_timer = randf_range(0.16, 0.28)
		to_target = _target.global_position - my_pos
		target_dist = to_target.length()
		if _los_check_timer <= 0.0:
			_los_check_timer = 0.14
			_cached_los = _has_line_of_sight(_target)
		has_los = _cached_los
		if has_los:
			_last_seen_target_pos = _target.global_position
			_last_seen_timer = 3.2
		# Opportunistic Red LPG Trap Check: shoot explosive Red LPG tanks standing right next to the enemy!
		_lpg_check_timer -= delta
		if _lpg_check_timer <= 0.0:
			_lpg_check_timer = 0.45
			_lpg_trap_pos = _find_lpg_trap_near(_target.global_position, my_pos)
	else:
		_cached_los = false
		_lpg_trap_pos = Vector3.INF

	# 1. Perched Sniper Overwatch: crouch on watchtower deck & pick off enemies, rotating off if idle >10s or wounded!
	var on_perch := _fighter.ai_role == "sniper" and has_sniper and _perch_cooldown <= 0.0 and _assigned_perch.is_finite() and my_pos.y >= (_assigned_perch.y - 1.0) and my_pos.distance_to(_assigned_perch) < 3.0
	if on_perch:
		_climbing_ramp = false
		_stuck_timer = 0.0
		_last_pos = my_pos
		if _fighter.hp < 60.0 or _perch_idle_timer > 10.5:
			# Rotate off the watchtower instead of camping forever!
			_perch_cooldown = 18.0
			_perch_idle_timer = 0.0
			_assigned_perch = Vector3.INF
			_assigned_perch_route = {}
			if not _route_points.is_empty():
				_set_goal(_route_points[_route_idx])
		else:
			cmd.crouch = true
			cmd.weapon_slot = FighterController.WeaponSlot.SNIPER
			if _target != null and has_los and target_dist <= FighterController.SNIPER_RANGE * 0.94:
				_perch_idle_timer = 0.0
				var aim_pt := _lpg_trap_pos if _lpg_trap_pos.is_finite() else (_target.global_position + Vector3(0.0, 0.12, 0.0))
				var sn_vec := aim_pt - my_pos
				var desired_y := atan2(-sn_vec.x, -sn_vec.z)
				var desired_p := clampf(atan2(sn_vec.y, maxf(0.1, Vector2(sn_vec.x, sn_vec.z).length())), -0.62, 0.52)
				var slewed := _slew_aim(desired_y, desired_p, 6.2, delta)
				cmd.aim_yaw = slewed.x
				cmd.aim_pitch = slewed.y
				cmd.secondary_held = true
				cmd.primary_pressed = (_target_acquire_timer <= 0.0 and absf(wrapf(desired_y - slewed.x, -PI, PI)) < 0.16)
			else:
				_perch_idle_timer += delta
			return cmd

	# 1b. Vertical Ladder Climb Execution when ascending a Sniper Watchtower!
	if not melee_only and not _assigned_perch_route.is_empty():
		var p_deck: Vector3 = _assigned_perch_route["deck"]
		var p_bot: Vector3 = _assigned_perch_route["ladder_bottom"]
		if _fighter.is_climbing_ladder:
			cmd.move_dir = Vector2(0.0, -1.0)
			return cmd
		if my_pos.y < p_deck.y - 0.75:
			var bot_xz := Vector2(my_pos.x - p_bot.x, my_pos.z - p_bot.z).length()
			var deck_xz := Vector2(my_pos.x - p_deck.x, my_pos.z - p_deck.z).length()
			if bot_xz < 2.2:
				_fighter.start_ladder_climb(_assigned_perch_route)
				cmd.move_dir = Vector2(0.0, -1.0)
				return cmd
			# Commit to reaching the foot of the ladder when close to the tower!
			if deck_xz < 28.0:
				if not _has_move_goal or _move_goal.distance_to(p_bot) > 1.0:
					_set_goal(p_bot)
				var next_e: Vector3 = _nav_agent.get_next_path_position()
				var ev: Vector3 = next_e - my_pos
				ev.y = 0.0
				if ev.length_squared() > 0.04:
					var edir := ev.normalized()
					cmd.aim_yaw = atan2(-edir.x, -edir.z)
					cmd.move_dir = Vector2(0.0, -1.0)
					cmd.sprint = true
				return cmd
		else:
			# Already at deck elevation — step smoothly into deck center!
			_climbing_ramp = false
			var to_deck := p_deck - my_pos
			to_deck.y = 0.0
			if to_deck.length() > 1.1:
				var ddir := to_deck.normalized()
				cmd.aim_yaw = atan2(-ddir.x, -ddir.z)
				cmd.move_dir = Vector2(0.0, -1.0)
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
			elif has_rpg and target_dist > 14.0 and target_dist < 54.0 and (_fighter.ai_role == "demo" or _target.global_position.y > 2.5 or randf() < 0.15):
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
				# Human-like smooth angular aim slew + velocity leading for RPG rockets + Red LPG trap targeting!
				var aim_world := _target.global_position
				if _lpg_trap_pos.is_finite() and (chosen_slot == FighterController.WeaponSlot.RIFLE or chosen_slot == FighterController.WeaponSlot.SNIPER):
					aim_world = _lpg_trap_pos
				elif chosen_slot == FighterController.WeaponSlot.RPG:
					var lead_t := clampf(target_dist / 26.0, 0.0, 0.95)
					aim_world = _target.global_position + _target.velocity * lead_t
				var aim_vec := aim_world - my_pos
				var desired_y := atan2(-aim_vec.x, -aim_vec.z)
				var desired_p := clampf(atan2(aim_vec.y, maxf(0.1, Vector2(aim_vec.x, aim_vec.z).length())), -0.48, 0.48)
				var slew_spd := 6.5 if chosen_slot == FighterController.WeaponSlot.SNIPER else (12.5 if target_dist < 10.0 else 9.5)
				var slewed := _slew_aim(desired_y, desired_p, slew_spd, delta)
				cmd.aim_yaw = slewed.x
				cmd.aim_pitch = slewed.y
				var aim_aligned := absf(wrapf(desired_y - slewed.x, -PI, PI)) < 0.24

				# Reload-in-Cover & Mid/Long-Range Cover Snapping!
				if _fighter.reload_timer > 0.0:
					if not _fighter.is_in_cover:
						_fighter.try_enter_cover(to_target)
					cmd.crouch = true
					if not _fighter.is_in_cover:
						# Crouch-retreat & strafe while reloading if no wall is right beside us!
						cmd.move_dir = Vector2(_strafe_dir * 0.65, 0.72).normalized()
				else:
					if not _fighter.is_in_cover and _cover_reenter_cd <= 0.0 and target_dist > 11.0 and _fighter.try_enter_cover(to_target):
						_cover_reenter_cd = 4.5
					elif _fighter.is_in_cover and target_dist < 7.5:
						_fighter.exit_cover()
						_cover_reenter_cd = 3.0

				# Controlled burst-fire + peek-from-cover cadence (respecting natural reaction acquisition & aim slew!)
				var want_fire := _burst_firing and _fighter.reload_timer <= 0.0 and _target_acquire_timer <= 0.0 and aim_aligned
				if _fighter.is_in_cover:
					if want_fire:
						cmd.secondary_held = true
						cmd.primary_pressed = true
						cmd.primary_held = true
					# Otherwise stay hunkered behind cover (especially while reloading!)
				else:
					cmd.secondary_held = want_fire
					cmd.primary_pressed = want_fire
					cmd.primary_held = want_fire
					if _fighter.reload_timer <= 0.0:
						if chosen_slot == FighterController.WeaponSlot.SNIPER and target_dist > 34.0:
							cmd.crouch = true
						elif target_dist > 6.0 and target_dist < 44.0:
							var sep_local := _get_ally_separation_local(cmd.aim_yaw)
							cmd.move_dir = (Vector2(_strafe_dir * 0.68, -0.15 if target_dist > 20.0 else 0.14) + sep_local * 0.55).limit_length(1.0)
				# Throw Frag Grenade to flush enemies hunkered in cover (or mid-range clusters)!
				var enemy_in_cover := _target.is_in_cover
				var frag_chance := 0.045 if enemy_in_cover else 0.008
				if target_dist > 8.5 and target_dist < 22.0 and _fighter.grenade_cooldown <= 0.0 and randf() < frag_chance:
					cmd.grenade_pressed = true
	elif not melee_only and has_rifle and (_fighter.ai_role == "assault" or _fighter.ai_role == "demo") and _target != null and not has_los and _last_seen_timer > 0.0 and _last_seen_target_pos.is_finite() and target_dist > 10.0 and target_dist < 42.0:
		# SUPPRESS-AND-FLANK: Pin the enemy's cover edge with suppressive Rifle bursts so flanking teammates can push the alley!
		if _suppress_timer <= 0.0:
			_suppress_timer = 2.4
			WorldSim.report_squad_suppression(_fighter.team_id, _target, _last_seen_target_pos, _fighter)
		var to_sup := _last_seen_target_pos - my_pos
		cmd.weapon_slot = FighterController.WeaponSlot.RIFLE
		cmd.aim_yaw = atan2(-to_sup.x, -to_sup.z)
		cmd.aim_pitch = clampf(atan2(to_sup.y, maxf(0.1, Vector2(to_sup.x, to_sup.z).length())), -0.42, 0.42)
		var sup_fire := _burst_firing and _fighter.reload_timer <= 0.0
		cmd.secondary_held = sup_fire
		cmd.primary_pressed = sup_fire
		cmd.primary_held = sup_fire
		engaging = true
	elif _fighter.is_in_cover:
		# No visible target -> break cover cleanly to flank/advance
		_fighter.exit_cover()
		_cover_reenter_cd = 2.5

	# 3. Full-Map NavMesh Navigation (deliberate tactical pace when closing in!)
	if not engaging and _has_move_goal:
		var next_pos: Vector3 = _nav_agent.get_next_path_position()
		var move_vec: Vector3 = next_pos - my_pos
		move_vec.y = 0.0
		if move_vec.length_squared() > 0.04:
			var world_dir := move_vec.normalized()
			var nav_yaw := atan2(-world_dir.x, -world_dir.z)
			var slewed_nav := _slew_aim(nav_yaw, 0.0, 10.5, delta)
			cmd.aim_yaw = slewed_nav.x
			var sep_local := _get_ally_separation_local(cmd.aim_yaw)
			cmd.move_dir = (Vector2(0.0, -1.0) + sep_local * 0.65).normalized()
			cmd.sprint = (target_dist > 26.0)
		# Smart Unstuck Detector: ONLY triggers while actively navigating far from goal (never while perched, in cover, or next to a watchtower wall!)
		if not _fighter.is_in_cover and _fighter.reload_timer <= 0.0 and my_pos.distance_to(_move_goal) > 2.4 and my_pos.distance_squared_to(_last_pos) < 0.008:
			_stuck_timer += delta
			if _stuck_timer > 1.15:
				_stuck_timer = 0.0
				_cover_pos = Vector3.INF
				var near_tower := false
				for perch in WorldSim.sniper_perches:
					if Vector2(my_pos.x - perch.x, my_pos.z - perch.z).length() < 5.2:
						near_tower = true
						break
				if not near_tower:
					cmd.jump_pressed = true
				if not _route_points.is_empty():
					_route_idx = (_route_idx + 1) % _route_points.size()
					_set_goal(_route_points[_route_idx])
		else:
			_stuck_timer = maxf(0.0, _stuck_timer - delta * 2.0)
		if not melee_only and _target != null and not has_los and target_dist > 7.5 and target_dist < 19.0 and _fighter.grenade_cooldown <= 0.0 and randf() < 0.022:
			var g_lead := _target.global_position + _target.velocity * clampf(target_dist / 14.0, 0.0, 0.75) - my_pos
			cmd.aim_yaw = atan2(-g_lead.x, -g_lead.z)
			cmd.grenade_pressed = true
	else:
		_stuck_timer = 0.0
	_last_pos = my_pos

	return cmd

func _find_verified_cover_from(threat_pos: Vector3) -> Vector3:
	# Sample 12 nearby candidate spots around the AI and raycast-verify hard occlusion from the sniper!
	var my_pos := _fighter.global_position
	var away := my_pos - threat_pos
	away.y = 0.0
	away = away.normalized() if away.length_squared() > 0.04 else Vector3.BACK
	var side := Vector3(-away.z, 0.0, away.x)
	var space := _fighter.get_world_3d().direct_space_state
	var threat_eye := threat_pos + Vector3(0.0, 1.55, 0.0)

	var best_spot := Vector3.INF
	var best_dist := 1e9
	var radii: Array[float] = [7.5, 13.5, 19.0]
	for ring_r in radii:
		for i in range(8):
			var ang := float(i) * (TAU / 8.0)
			# Bias candidate ring perpendicular & away from the sniper's firing lane
			var offset: Vector3 = (side * cos(ang) + away * (sin(ang) * 0.75 + 0.35)).normalized() * ring_r
			var cand := Vector3(clampf(my_pos.x + offset.x, -122.0, 122.0), my_pos.y, clampf(my_pos.z + offset.z, -82.0, 72.0))
			# Never pick cover directly underneath a sniper watchtower!
			var under_tower := false
			for perch in WorldSim.sniper_perches:
				if Vector2(cand.x - perch.x, cand.z - perch.z).length() < 4.8:
					under_tower = true
					break
			if under_tower:
				continue
			# Raycast from candidate eye-height to sniper: if blocked by wall/barrier/Jeepney, it's HARD COVER!
			var q := PhysicsRayQueryParameters3D.create(cand + Vector3(0.0, 1.15, 0.0), threat_eye)
			q.collision_mask = 1
			var hit := space.intersect_ray(q)
			if hit:
				var d := my_pos.distance_to(cand)
				if d < best_dist:
					best_dist = d
					best_spot = cand
		if best_spot.is_finite():
			break
	return best_spot

func _update_tactical_goal(melee_only: bool) -> void:
	var my_pos := _fighter.global_position
	var has_ranged_for_goal := _fighter.has_any_ranged_weapon()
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
			var wp_pos := best_wp.global_position
			# If this weapon pickup sits atop a Sniper Watchtower, route to its ladder foot first!
			if wp_pos.y > 2.5:
				var match_route := _find_route_for_elevated_pos(wp_pos)
				if not match_route.is_empty():
					_assigned_perch_route = match_route
					_assigned_perch = match_route["deck"]
					_set_goal(match_route["ladder_bottom"])
					return
			_assigned_perch_route = {}
			_climbing_ramp = false
			_set_goal(wp_pos)
			return

	# Priority 3: Designated Sniper role ONLY (max 1 per watchtower, with rotation cooldown so nobody camps forever!)
	if not melee_only and _fighter.ai_role == "sniper" and _perch_cooldown <= 0.0 and _fighter.has_weapon(FighterController.WeaponSlot.SNIPER) and not WorldSim.sniper_perch_routes.is_empty():
		if _assigned_perch_route.is_empty():
			_assigned_perch_route = _pick_sniper_perch_route()
			_assigned_perch = _assigned_perch_route["deck"] if not _assigned_perch_route.is_empty() else Vector3.INF
		if not _assigned_perch_route.is_empty():
			if my_pos.y < _assigned_perch.y - 0.85:
				_set_goal(_assigned_perch_route["ladder_bottom"])
			else:
				_set_goal(_assigned_perch)
			return
	else:
		_assigned_perch = Vector3.INF
		_assigned_perch_route = {}
		_climbing_ramp = false

	# Priority 3b: Jeepney Squad Push! Assault/Demo bots with a ranged weapon board nearby unoccupied Jeepneys for fast boulevard pushes!
	if not melee_only and has_ranged_for_goal and (_fighter.ai_role == "assault" or _fighter.ai_role == "demo") and _target != null and is_instance_valid(_target) and my_pos.distance_to(_target.global_position) > 42.0:
		for veh in get_tree().get_nodes_in_group("driveable_vehicles"):
			if is_instance_valid(veh) and veh.driver == null and not bool(veh.get("is_wrecked")) and float(veh.get("hp")) >= 85.0:
				var vd := my_pos.distance_to((veh as Node3D).global_position)
				if vd <= 3.4:
					_fighter.enter_vehicle(veh)
					return
				elif vd < 15.0:
					_set_goal((veh as Node3D).global_position)
					return

	# Priority 3c: Coordinated Squad Flank! If an ally is suppressing an enemy behind cover, swing wide around the side alley!
	if not melee_only and _fighter.ai_role != "sniper":
		var sup_ord := WorldSim.get_squad_suppression(_fighter.team_id)
		if not sup_ord.is_empty() and sup_ord["suppressor"] != _fighter and is_instance_valid(sup_ord["suppressor"]):
			var sup_pos: Vector3 = sup_ord["pos"]
			var sup_from: Vector3 = (sup_ord["suppressor"] as Node3D).global_position
			if my_pos.distance_to(sup_pos) < 58.0 and my_pos.distance_to(sup_pos) > 7.0:
				var line_dir := (sup_pos - sup_from)
				line_dir.y = 0.0
				line_dir = line_dir.normalized() if line_dir.length_squared() > 0.04 else Vector3.FORWARD
				var perp := Vector3(-line_dir.z, 0.0, line_dir.x) * (1.0 if _fighter.ai_role == "north_flank" else -1.0)
				var flank_pt := Vector3(clampf(sup_pos.x + perp.x * 13.5, -120.0, 120.0), sup_pos.y, clampf(sup_pos.z + perp.z * 13.5, -80.0, 70.0))
				_set_goal(flank_pt)
				return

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

func _find_route_for_elevated_pos(pos: Vector3) -> Dictionary:
	for route in WorldSim.sniper_perch_routes:
		var deck: Vector3 = route["deck"]
		if deck.distance_to(pos) < 3.5:
			return route
	return {}

func _pick_sniper_perch_route() -> Dictionary:
	var best: Dictionary = {}
	var best_d := 1e9
	var my_pos := _fighter.global_position
	for route in WorldSim.sniper_perch_routes:
		var perch: Vector3 = route["deck"]
		var occupied := false
		for f in WorldSim.fighters:
			if f == _fighter or not is_instance_valid(f) or f.is_ko:
				continue
			var fp: Vector3 = (f as Node3D).global_position
			if fp.y >= perch.y - 1.0 and fp.distance_to(perch) < 3.2:
				occupied = true
				break
		if occupied:
			continue
		var d := my_pos.distance_to(perch)
		if d < best_d:
			best_d = d
			best = route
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
		# Immediate threat awareness: prioritize whoever just shot us!
		if _fighter._time_since_damage < 2.2 and f == _fighter.last_attacker:
			score += 55.0
		# 2-Man Buddy Support: turn & cover any nearby ally (<18m) who just took fire or got crippled!
		for ally in WorldSim.fighters:
			if ally == _fighter or not is_instance_valid(ally) or ally.is_ko or not WorldSim.are_allies(_fighter, ally):
				continue
			if (ally._time_since_damage < 1.8 or ally.is_crippled) and ally.last_attacker == f and _fighter.global_position.distance_to((ally as Node3D).global_position) < 18.0:
				score += 48.0
				break
		if f == _target:
			score += 8.0
		if score > best_score:
			best_score = score
			best = f
	return best

func _slew_aim(desired_yaw: float, desired_pitch: float, speed: float, delta: float) -> Vector2:
	if not _aim_initialized:
		_aim_cur_yaw = desired_yaw
		_aim_cur_pitch = desired_pitch
		_aim_initialized = true
	else:
		var t := clampf(speed * delta, 0.0, 1.0)
		_aim_cur_yaw = lerp_angle(_aim_cur_yaw, desired_yaw, t)
		_aim_cur_pitch = lerpf(_aim_cur_pitch, desired_pitch, t)
	return Vector2(_aim_cur_yaw, _aim_cur_pitch)

func _get_ally_separation_local(ref_yaw: float) -> Vector2:
	var my_pos := _fighter.global_position
	var push := Vector3.ZERO
	for ally in WorldSim.fighters:
		if ally == _fighter or not is_instance_valid(ally) or ally.is_ko or not WorldSim.are_allies(_fighter, ally):
			continue
		var diff := my_pos - (ally as Node3D).global_position
		diff.y = 0.0
		var d2 := diff.length_squared()
		if d2 > 0.01 and d2 < 6.76: # 2.6m separation radius
			var d := sqrt(d2)
			push += (diff / d) * ((2.6 - d) / 2.6)
	if push.length_squared() < 0.01:
		return Vector2.ZERO
	var local_p := Basis(Vector3.UP, ref_yaw).inverse() * push
	return Vector2(local_p.x, local_p.z).limit_length(1.0)

func _find_lpg_trap_near(enemy_pos: Vector3, my_pos: Vector3) -> Vector3:
	for prop in get_tree().get_nodes_in_group("explosive_props"):
		if not is_instance_valid(prop) or bool(prop.get("detonated")):
			continue
		var pp := (prop as Node3D).global_position + Vector3(0.0, 0.5, 0.0)
		if pp.distance_to(enemy_pos) <= 4.8 and pp.distance_to(my_pos) > 7.0:
			var space := _fighter.get_world_3d().direct_space_state
			var q := PhysicsRayQueryParameters3D.create(my_pos + Vector3(0.0, 1.45, 0.0), pp)
			q.exclude = [_fighter]
			var res := space.intersect_ray(q)
			if res and res.collider == prop:
				return pp
	return Vector3.INF

func _has_line_of_sight(other: FighterController) -> bool:
	var space := _fighter.get_world_3d().direct_space_state
	var a := _fighter.global_position + Vector3(0.0, 1.45, 0.0)
	var b := other.global_position + Vector3(0.0, 1.25, 0.0)
	# Volumetric tactical Smoke Grenades genuinely break AI sightlines!
	if WorldSim.is_segment_blocked_by_smoke(a, b):
		return false
	var q := PhysicsRayQueryParameters3D.create(a, b)
	q.exclude = [_fighter]
	var res := space.intersect_ray(q)
	return (not res) or res.collider == other
