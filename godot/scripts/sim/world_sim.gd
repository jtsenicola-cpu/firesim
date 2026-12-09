extends Node
## Autoloaded Single-Player / Listen-Server Authority ("WorldSim").
## Owns match mode, kills, respawns, wall damage rules, and NavMesh rebake requests.
## Designed so multiplayer drops in later via ENetMultiplayerPeer without rewriting gameplay.

enum GameMode { DEATHMATCH, MELEE, SANDBOX }

signal mode_changed(new_mode: int)
signal kill_recorded(killer_name: String, victim_name: String, weapon: String)
signal wall_breached(world_pos: Vector3)
signal explosion_occurred(world_pos: Vector3, radius: float)
signal building_collapsed(house_id: int, floor_index: int)

var mode: int = GameMode.DEATHMATCH
var sandbox_ai_hostile: bool = false
var kill_limit: int = 20
var fighters: Array[Node] = []
var spawn_points: Array[Vector3] = [
	Vector3(0.0, 0.2, 11.5),
	Vector3(-12.0, 0.2, 8.5),
	Vector3(12.5, 0.2, 8.5),
	Vector3(0.0, 0.2, -10.5),
	Vector3(-15.0, 0.2, -6.0),
	Vector3(15.0, 0.2, -6.0),
]
var scores: Dictionary = {}
var house_structures: Dictionary = {} ## house_id -> { initial_span: {floor: float}, elements: Array[Node], collapsed: {floor: bool} }
var _nav_region: NavigationRegion3D = null
var _rebake_queued: bool = false

func reset_world_tracking() -> void:
	fighters.clear()
	house_structures.clear()
	_nav_region = null
	_rebake_queued = false

func register_structural_element(elem: Node) -> void:
	var hid: int = int(elem.get("house_id"))
	if hid < 0:
		return
	if not house_structures.has(hid):
		house_structures[hid] = {
			"initial_span": { 0: 0.0, 1: 0.0, 2: 0.0 },
			"elements": [],
			"decor": [],
			"collapsed": { 0: false, 1: false, 2: false }
		}
	var entry: Dictionary = house_structures[hid]
	var elems: Array = entry["elements"]
	if not elems.has(elem):
		elems.append(elem)
	if bool(elem.get("is_load_bearing")) and bool(elem.get("can_carve")):
		var fl: int = int(elem.get("floor_index"))
		var spans: Dictionary = entry["initial_span"]
		spans[fl] = float(spans.get(fl, 0.0)) + float(elem.get_structural_span())

func register_house_decor(hid: int, fl: int, node: Node, support_wall: Node = null) -> void:
	if hid < 0 or node == null:
		return
	if not house_structures.has(hid):
		house_structures[hid] = {
			"initial_span": { 0: 0.0, 1: 0.0, 2: 0.0 },
			"elements": [],
			"decor": [],
			"collapsed": { 0: false, 1: false, 2: false }
		}
	var entry: Dictionary = house_structures[hid]
	(entry["decor"] as Array).append({ "node": node, "floor": fl, "wall": support_wall })

func notify_structural_destroyed(elem: Node, world_pos: Vector3, _carved_hole: bool = false) -> void:
	notify_wall_breached(world_pos)
	var hid: int = int(elem.get("house_id"))
	if hid < 0 or not house_structures.has(hid):
		return
	_cleanup_orphaned_decor(hid, elem)
	if not bool(elem.get("is_load_bearing")):
		return
	var fl: int = int(elem.get("floor_index"))
	_evaluate_house_load_path(hid, fl, world_pos)

func _cleanup_orphaned_decor(hid: int, destroyed_wall: Node) -> void:
	var entry: Dictionary = house_structures.get(hid, {})
	if entry.is_empty():
		return
	var decors: Array = entry.get("decor", [])
	for d in decors:
		if not is_instance_valid(d["node"]):
			continue
		if d["wall"] == destroyed_wall:
			(d["node"] as Node).queue_free()

func _has_vertical_support_below(hid: int, upper_elem: Node) -> bool:
	var entry: Dictionary = house_structures.get(hid, {})
	if entry.is_empty():
		return true
	var u_pos: Vector3 = (upper_elem as Node3D).global_position
	var u_size: Vector3 = upper_elem.get("_wall_size")
	var u_fl: int = int(upper_elem.get("floor_index"))
	var below_fl := u_fl - 1
	if below_fl < 0:
		return true
	var elems: Array = entry["elements"]
	for e in elems:
		if not is_instance_valid(e) or bool(e.get("is_destroyed")):
			continue
		if not bool(e.get("is_load_bearing")) or int(e.get("floor_index")) != below_fl:
			continue
		var e_pos: Vector3 = (e as Node3D).global_position
		var e_size: Vector3 = e.get("_wall_size")
		var overlap_x := absf(u_pos.x - e_pos.x) <= (u_size.x + e_size.x) * 0.48 + 0.25
		var overlap_z := absf(u_pos.z - e_pos.z) <= (u_size.z + e_size.z) * 0.48 + 0.25
		if overlap_x and overlap_z:
			return true
	return false

func _evaluate_house_load_path(hid: int, fl: int, breach_pos: Vector3) -> void:
	var entry: Dictionary = house_structures.get(hid, {})
	if entry.is_empty():
		return
	var collapsed: Dictionary = entry["collapsed"]
	var elems: Array = entry["elements"]

	# 1. Per-wall gravity check: any upper wall directly above a missing lower wall collapses immediately!
	if fl < 2:
		var upper_fl := fl + 1
		for e in elems:
			if not is_instance_valid(e) or bool(e.get("is_destroyed")):
				continue
			if bool(e.get("is_load_bearing")) and int(e.get("floor_index")) == upper_fl:
				if not _has_vertical_support_below(hid, e):
					var orphan_wall: Node = e
					get_tree().create_timer(0.14).timeout.connect(func() -> void:
						if is_instance_valid(orphan_wall) and not bool(orphan_wall.get("is_destroyed")):
							orphan_wall.collapse_now(breach_pos, Vector3(0.0, -3.5, 0.0))
					)

	if bool(collapsed.get(fl, false)):
		return
	var init_span: float = float((entry["initial_span"] as Dictionary).get(fl, 0.0))
	if init_span <= 0.1:
		return

	var remaining_span: float = 0.0
	for e in elems:
		if not is_instance_valid(e) or bool(e.get("is_destroyed")):
			continue
		if bool(e.get("is_load_bearing")) and int(e.get("floor_index")) == fl:
			remaining_span += float(e.get_structural_span())

	var support_ratio := remaining_span / init_span
	if support_ratio < 0.74 and support_ratio >= 0.56:
		# Progressive structural warning sag on supported upper slab / roof!
		var sag := (0.74 - support_ratio) * 0.65
		for e in elems:
			if not is_instance_valid(e) or bool(e.get("is_destroyed")):
				continue
			if (bool(e.get("is_slab")) or bool(e.get("is_roof"))) and int(e.get("floor_index")) >= fl:
				e.apply_sag(sag)
	elif support_ratio < 0.56:
		# Trigger full staged pancake collapse of upper floor, roof & all attached trims/windows!
		collapsed[fl] = true
		building_collapsed.emit(hid, fl)
		explosion_occurred.emit(breach_pos, 9.0)
		var decors: Array = entry.get("decor", [])
		for d in decors:
			if is_instance_valid(d["node"]) and int(d["floor"]) >= fl:
				(d["node"] as Node).queue_free()
		var delay_idx := 0
		for e in elems:
			if not is_instance_valid(e) or bool(e.get("is_destroyed")):
				continue
			var e_fl: int = int(e.get("floor_index"))
			var supported_above := (e_fl > fl) or (e_fl == fl and (bool(e.get("is_slab")) or bool(e.get("is_roof"))))
			if supported_above:
				var delay := 0.10 + float(delay_idx) * 0.045 + (0.18 if bool(e.get("is_roof")) else 0.0)
				delay_idx += 1
				var target_e: Node = e
				get_tree().create_timer(minf(delay, 0.95)).timeout.connect(func() -> void:
					if is_instance_valid(target_e) and not bool(target_e.get("is_destroyed")):
						target_e.collapse_now(breach_pos, Vector3(0.0, -3.5, 0.0))
				)

func is_authority() -> bool:
	# Single-player runs as local server; in multiplayer only the host/server mutates state.
	if multiplayer.multiplayer_peer == null:
		return true
	return multiplayer.is_server()

func register_nav_region(region: NavigationRegion3D) -> void:
	_nav_region = region

func register_fighter(fighter: Node) -> void:
	if not fighters.has(fighter):
		fighters.append(fighter)
		scores[fighter.fighter_name] = 0

func set_mode(new_mode: int) -> void:
	if not is_authority():
		return
	mode = new_mode
	mode_changed.emit(mode)

func cycle_mode() -> void:
	if mode == GameMode.DEATHMATCH:
		set_mode(GameMode.MELEE)
	elif mode == GameMode.MELEE:
		set_mode(GameMode.SANDBOX)
	else:
		set_mode(GameMode.DEATHMATCH)

func is_melee_only() -> bool:
	return mode == GameMode.MELEE

func is_sandbox() -> bool:
	return mode == GameMode.SANDBOX

func get_mode_label() -> String:
	match mode:
		GameMode.MELEE:
			return "MELEE BRAWL"
		GameMode.DEATHMATCH:
			return "DEATHMATCH"
		_:
			return "SANDBOX"

func compute_wall_damage(raw_damage: float, damage_kind: String) -> float:
	# Ported hardened masonry rules from FireSim JS:
	# Normal bullets and bare-hand melee never tear down concrete walls easily;
	# explosives (RPG / Grenade / LPG) are required to breach load-bearing masonry.
	match damage_kind:
		"explosive":
			return raw_damage
		"bullet":
			return 0.0
		"melee", "body_slam":
			return minf(raw_damage * 0.08, 0.10 if is_melee_only() else 0.16)
		_:
			return raw_damage * 0.15

func report_kill(killer: Node, victim: Node, weapon_label: String = "Fists") -> void:
	if not is_authority():
		return
	var killer_name: String = killer.fighter_name if killer != null else "Environment"
	var victim_name: String = victim.fighter_name if victim != null else "Fighter"
	if killer != null and killer != victim:
		scores[killer_name] = int(scores.get(killer_name, 0)) + 1
	kill_recorded.emit(killer_name, victim_name, weapon_label)

func pick_respawn_point(exclude_fighter: Node = null) -> Vector3:
	var best_pos: Vector3 = spawn_points[0]
	var best_min_dist: float = -1.0
	for sp in spawn_points:
		var min_d: float = 999.0
		for f in fighters:
			if f == exclude_fighter or not is_instance_valid(f) or f.is_ko:
				continue
			min_d = minf(min_d, sp.distance_to(f.global_position))
		if min_d > best_min_dist:
			best_min_dist = min_d
			best_pos = sp
	return best_pos

func notify_wall_breached(world_pos: Vector3) -> void:
	wall_breached.emit(world_pos)
	if _nav_region != null and not _rebake_queued:
		_rebake_queued = true
		call_deferred("_rebake_navmesh")

func trigger_explosion(center: Vector3, radius: float, wall_damage: float, fighter_damage: float, attacker: Node = null, weapon_label: String = "Explosion") -> void:
	if not is_authority():
		return
	explosion_occurred.emit(center, radius)
	_spawn_explosion_vfx(center, radius)

	# 1. Damage & launch fighters inside blast radius
	for f in fighters:
		if not is_instance_valid(f) or f.is_ko:
			continue
		var diff: Vector3 = (f.global_position + Vector3(0.0, 0.9, 0.0)) - center
		var dist := diff.length()
		if dist <= radius:
			var falloff := clampf(1.0 - (dist / radius) * 0.72, 0.25, 1.0)
			var dir := diff.normalized() if dist > 0.05 else Vector3.UP
			var kb := dir * (13.5 * falloff) + Vector3.UP * (6.0 * falloff)
			f.take_damage(fighter_damage * falloff, attacker, kb, weapon_label, center, kb * 12.5)

	# 2. Breach destructible walls, shatter windows, and chain-detonate nearby LPG tanks!
	var root := get_tree().current_scene
	if root != null:
		for wall in get_tree().get_nodes_in_group("destructible_walls"):
			if not is_instance_valid(wall):
				continue
			var d: float = (wall as Node3D).global_position.distance_to(center)
			if d <= radius + 1.6:
				var falloff: float = clampf(1.0 - (d / (radius + 1.6)) * 0.65, 0.35, 1.0)
				wall.apply_structural_damage(wall_damage * falloff, "explosive", center)

		for win in get_tree().get_nodes_in_group("shatterable_windows"):
			if not is_instance_valid(win):
				continue
			if win.global_position.distance_to(center) <= radius + 1.8:
				win.apply_structural_damage(100.0, "explosive", center)

		for prop in get_tree().get_nodes_in_group("explosive_props"):
			if not is_instance_valid(prop) or prop.detonated:
				continue
			if prop.global_position.distance_to(center) <= radius * 0.95:
				prop.call_deferred("apply_structural_damage", 100.0, "explosive", center, attacker)

func _spawn_explosion_vfx(center: Vector3, radius: float) -> void:
	var root := get_tree().current_scene
	if root == null:
		return
	# Expanding fiery blast sphere + bright transient OmniLight3D
	var fx := Node3D.new()
	fx.global_position = center
	root.add_child(fx)

	var orb := MeshInstance3D.new()
	var sm := SphereMesh.new()
	sm.radius = 0.6
	sm.height = 1.2
	orb.mesh = sm
	var mat := StandardMaterial3D.new()
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mat.albedo_color = Color(1.0, 0.56, 0.14, 0.90)
	orb.material_override = mat
	fx.add_child(orb)

	var light := OmniLight3D.new()
	light.light_color = Color(1.0, 0.58, 0.18)
	light.light_energy = 7.5
	light.omni_range = radius * 2.2
	fx.add_child(light)

	var tw := fx.create_tween()
	tw.set_parallel(true)
	tw.tween_property(orb, "scale", Vector3.ONE * (radius * 0.85), 0.32).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_OUT)
	tw.tween_property(mat, "albedo_color:a", 0.0, 0.36)
	tw.tween_property(light, "light_energy", 0.0, 0.36)
	tw.chain().tween_callback(fx.queue_free)

func _rebake_navmesh() -> void:
	_rebake_queued = false
	if _nav_region != null and is_instance_valid(_nav_region):
		_nav_region.bake_navigation_mesh(true)
