extends Node
## Autoloaded Single-Player / Listen-Server Authority ("WorldSim").
## Owns match mode, kills, respawns, wall damage rules, and NavMesh rebake requests.
## Designed so multiplayer drops in later via ENetMultiplayerPeer without rewriting gameplay.

enum GameMode { DEATHMATCH, TDM, MELEE, SANDBOX }

signal mode_changed(new_mode: int)
signal kill_recorded(killer_name: String, victim_name: String, weapon: String)
signal team_score_changed(blue_score: int, red_score: int)
signal match_ended(winner_team: int)
signal wall_breached(world_pos: Vector3)
signal explosion_occurred(world_pos: Vector3, radius: float)
signal building_collapsed(house_id: int, floor_index: int)

var mode: int = GameMode.TDM
var sandbox_ai_hostile: bool = false
var kill_limit: int = 20
var tdm_kill_limit: int = 30
var match_over: bool = false
var winner_team: int = -1
var fighters: Array[Node] = []
var spawn_points: Array[Vector3] = [
	Vector3(0.0, 0.2, 11.5),
	Vector3(-12.0, 0.2, 8.5),
	Vector3(12.5, 0.2, 8.5),
	Vector3(0.0, 0.2, -10.5),
	Vector3(-15.0, 0.2, -6.0),
	Vector3(15.0, 0.2, -6.0),
]
var blue_spawn_points: Array[Vector3] = []
var red_spawn_points: Array[Vector3] = []
var sniper_perches: Array[Vector3] = []
var sniper_perch_routes: Array[Dictionary] = []
var flank_waypoints: Array[Vector3] = []
var active_smoke_clouds: Array[Dictionary] = [] ## { pos: Vector3, radius: float, expire_ms: int }
var squad_suppress_orders: Dictionary = {} ## team_id -> { target: Node, pos: Vector3, suppressor: Node, expire_ms: int }
var scores: Dictionary = {}
var deaths: Dictionary = {}
var team_scores: Dictionary = { 0: 0, 1: 0 } ## 0 = Blue Squad (You + 4 AI), 1 = Red Squad (5 Enemy AI)
var house_structures: Dictionary = {} ## house_id -> { initial_span: {floor: float}, elements: Array[Node], decor: Array, collapsed: {floor: bool} }
var _persistent_rubble: Array[Node] = []
var _persistent_slabs: Array[Node] = []
var match_blood_decals: Array[Node] = []
var match_impact_decals: Array[Node] = []
const MAX_PERSISTENT_RUBBLE: int = 180
const MAX_PERSISTENT_SLABS: int = 84
const MAX_MATCH_BLOOD_DECALS: int = 360
const MAX_MATCH_IMPACT_DECALS: int = 280
const ImpactDecalShader := preload("res://shaders/impact_decals.gdshader")
var _bullet_hole_mats: Array[ShaderMaterial] = []
var _scorch_mats: Array[ShaderMaterial] = []
const FlameParticleShader := preload("res://shaders/flame_particle.gdshader")
const SmokeParticleShader := preload("res://shaders/smoke_particle.gdshader")
var _flame_shader_mat: ShaderMaterial = null
var _smoke_shader_mat: ShaderMaterial = null
var _nav_region: NavigationRegion3D = null
var _terrain: Node = null
var _water_grid: Node = null
var _compartment_thermal: Node = null
var _rebake_queued: bool = false
var _puff_tex: ImageTexture = null

func register_smoke_cloud(pos: Vector3, radius: float, duration: float) -> void:
	var now_ms := Time.get_ticks_msec()
	active_smoke_clouds.append({ "pos": pos, "radius": radius, "expire_ms": now_ms + int(duration * 1000.0) })
	while active_smoke_clouds.size() > 12:
		active_smoke_clouds.pop_front()

func is_segment_blocked_by_smoke(a: Vector3, b: Vector3) -> bool:
	if active_smoke_clouds.is_empty():
		return false
	var now_ms := Time.get_ticks_msec()
	var ab := b - a
	var ab_len_sq := ab.length_squared()
	if ab_len_sq < 0.001:
		return false
	for i in range(active_smoke_clouds.size() - 1, -1, -1):
		var sc: Dictionary = active_smoke_clouds[i]
		if now_ms > int(sc["expire_ms"]):
			active_smoke_clouds.remove_at(i)
			continue
		var center: Vector3 = sc["pos"]
		var r: float = float(sc["radius"])
		var t := clampf((center - a).dot(ab) / ab_len_sq, 0.0, 1.0)
		var closest := a + ab * t
		if closest.distance_squared_to(center) <= r * r:
			return true
	return false

func report_squad_suppression(team_id: int, target: Node, pos: Vector3, suppressor: Node) -> void:
	squad_suppress_orders[team_id] = {
		"target": target,
		"pos": pos,
		"suppressor": suppressor,
		"expire_ms": Time.get_ticks_msec() + 4500
	}

func get_squad_suppression(team_id: int) -> Dictionary:
	if not squad_suppress_orders.has(team_id):
		return {}
	var ord: Dictionary = squad_suppress_orders[team_id]
	if Time.get_ticks_msec() > int(ord["expire_ms"]):
		squad_suppress_orders.erase(team_id)
		return {}
	return ord

func register_terrain(t: Node) -> void:
	_terrain = t

func get_terrain() -> Node:
	return _terrain

func register_water_grid(w: Node) -> void:
	_water_grid = w

func get_water_grid() -> Node:
	return _water_grid

func register_compartment_thermal(ct: Node) -> void:
	_compartment_thermal = ct

func get_compartment_thermal() -> Node:
	return _compartment_thermal

func add_water_at(world_pos: Vector3, volume_m3: float, splash_radius: float = 1.6) -> void:
	if _water_grid != null and is_instance_valid(_water_grid):
		_water_grid.add_water_at(world_pos, volume_m3, splash_radius)

func sample_water_at(wx: float, wz: float, wy: float = 0.0) -> Dictionary:
	if _water_grid != null and is_instance_valid(_water_grid):
		return _water_grid.sample_water_at(wx, wz, wy)
	return { "depth": 0.0, "surface_y": -10.0, "flow_x": 0.0, "flow_z": 0.0 }

func get_soft_puff_texture() -> ImageTexture:
	if _puff_tex != null:
		return _puff_tex
	var size := 64
	var img := Image.create(size, size, false, Image.FORMAT_RGBA8)
	var half := float(size - 1) * 0.5
	for y in range(size):
		for x in range(size):
			var dx := (float(x) - half) / half
			var dy := (float(y) - half) / half
			var d := sqrt(dx * dx + dy * dy)
			var a := clampf(1.0 - smoothstep(0.12, 1.0, d), 0.0, 1.0)
			img.set_pixel(x, y, Color(1.0, 1.0, 1.0, a * a))
	_puff_tex = ImageTexture.create_from_image(img)
	return _puff_tex

func register_rubble_piece(rb: Node) -> void:
	_persistent_rubble.append(rb)
	while _persistent_rubble.size() > MAX_PERSISTENT_RUBBLE:
		var oldest: Node = _persistent_rubble.pop_front()
		if is_instance_valid(oldest):
			oldest.queue_free()

func register_structural_slab(slab_node: Node) -> void:
	_persistent_slabs.append(slab_node)
	while _persistent_slabs.size() > MAX_PERSISTENT_SLABS:
		var oldest: Node = _persistent_slabs.pop_front()
		if is_instance_valid(oldest):
			oldest.queue_free()

func get_persistent_rubble() -> Array[Node]:
	return _persistent_rubble

func reset_world_tracking() -> void:
	fighters.clear()
	house_structures.clear()
	_persistent_rubble.clear()
	_persistent_slabs.clear()
	team_scores = { 0: 0, 1: 0 }
	scores.clear()
	deaths.clear()
	match_over = false
	winner_team = -1
	sniper_perches.clear()
	sniper_perch_routes.clear()
	clear_match_blood_decals()
	flank_waypoints.clear()
	_nav_region = null
	_terrain = null
	_water_grid = null
	_compartment_thermal = null
	_rebake_queued = false

func register_blood_decal(node: Node) -> void:
	if node == null:
		return
	match_blood_decals.append(node)
	while match_blood_decals.size() > MAX_MATCH_BLOOD_DECALS:
		var old: Node = match_blood_decals.pop_front()
		if is_instance_valid(old):
			old.queue_free()

func clear_match_blood_decals() -> void:
	for d in match_blood_decals:
		if is_instance_valid(d):
			d.queue_free()
	match_blood_decals.clear()
	for idc in match_impact_decals:
		if is_instance_valid(idc):
			idc.queue_free()
	match_impact_decals.clear()

func _register_impact_decal(node: Node) -> void:
	match_impact_decals.append(node)
	while match_impact_decals.size() > MAX_MATCH_IMPACT_DECALS:
		var old: Node = match_impact_decals.pop_front()
		if is_instance_valid(old):
			old.queue_free()

func _get_impact_mat(is_scorch: bool) -> ShaderMaterial:
	if _bullet_hole_mats.is_empty():
		for i in range(4):
			var bm := ShaderMaterial.new()
			bm.shader = ImpactDecalShader
			bm.set_shader_parameter("seed", 1.1 + float(i) * 3.37)
			bm.set_shader_parameter("decal_type", 0)
			_bullet_hole_mats.append(bm)
			var sm := ShaderMaterial.new()
			sm.shader = ImpactDecalShader
			sm.set_shader_parameter("seed", 2.7 + float(i) * 4.19)
			sm.set_shader_parameter("decal_type", 1)
			_scorch_mats.append(sm)
	var arr: Array[ShaderMaterial] = _scorch_mats if is_scorch else _bullet_hole_mats
	return arr[randi() % arr.size()]

func spawn_bullet_hole(pos: Vector3, normal: Vector3, heavy: bool = false) -> void:
	var root := get_tree().current_scene
	if root == null or normal.length_squared() < 0.01:
		return
	var n := normal.normalized()
	var m := MeshInstance3D.new()
	var qm := QuadMesh.new()
	var sz := randf_range(0.24, 0.34) if heavy else randf_range(0.14, 0.22)
	qm.size = Vector2(sz, sz)
	m.mesh = qm
	m.material_override = _get_impact_mat(false)
	m.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	root.add_child(m)
	m.global_position = pos + n * 0.018
	var up_ref := Vector3.UP if absf(n.y) < 0.92 else Vector3.FORWARD
	m.look_at(m.global_position + n, up_ref)
	m.rotate_object_local(Vector3.FORWARD, randf_range(0.0, TAU))
	_register_impact_decal(m)

func spawn_blast_scorch(pos: Vector3, radius: float = 4.5) -> void:
	var root := get_tree().current_scene
	if root == null or not (root is Node3D):
		return
	var space := (root as Node3D).get_world_3d().direct_space_state
	var q := PhysicsRayQueryParameters3D.create(pos + Vector3(0.0, 1.0, 0.0), pos + Vector3(0.0, -5.0, 0.0))
	q.collision_mask = 1
	var hit := space.intersect_ray(q)
	var gy := float(hit.position.y) + 0.022 if hit else maxf(0.022, pos.y + 0.022)
	var m := MeshInstance3D.new()
	var qm := QuadMesh.new()
	var sz := clampf(radius * 1.35, 2.4, 7.5)
	qm.size = Vector2(sz, sz)
	m.mesh = qm
	m.material_override = _get_impact_mat(true)
	m.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	root.add_child(m)
	m.global_position = Vector3(pos.x, gy, pos.z)
	m.rotation = Vector3(-PI * 0.5, randf_range(0.0, TAU), 0.0)
	_register_impact_decal(m)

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
	if support_ratio < 0.76 and support_ratio >= 0.48:
		# Progressive structural warning sag + lean tilt toward the damaged side!
		var sag := (0.76 - support_ratio) * 0.82
		for e in elems:
			if not is_instance_valid(e) or bool(e.get("is_destroyed")):
				continue
			if (bool(e.get("is_slab")) or bool(e.get("is_roof"))) and int(e.get("floor_index")) >= fl:
				var lean_sign := -1.0 if breach_pos.x < (e as Node3D).global_position.x else 1.0
				e.apply_sag(sag, lean_sign * sag * 0.30)
	elif support_ratio < 0.48:
		# Trigger full staged pancake collapse of upper floor, roof & all attached trims/windows!
		collapsed[fl] = true
		building_collapsed.emit(hid, fl)
		SoundFX.play_3d("collapse", breach_pos, 4.5, 0.08, 220)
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
		deaths[fighter.fighter_name] = 0

func set_mode(new_mode: int) -> void:
	if not is_authority():
		return
	mode = new_mode
	mode_changed.emit(mode)

func cycle_mode() -> void:
	if mode == GameMode.DEATHMATCH:
		set_mode(GameMode.TDM)
	elif mode == GameMode.TDM:
		set_mode(GameMode.MELEE)
	elif mode == GameMode.MELEE:
		set_mode(GameMode.SANDBOX)
	else:
		set_mode(GameMode.DEATHMATCH)

func is_tdm() -> bool:
	return mode == GameMode.TDM

func are_allies(a: Node, b: Node) -> bool:
	if not is_tdm() or a == null or b == null or a == b:
		return false
	if not is_instance_valid(a) or not is_instance_valid(b):
		return false
	var ta = a.get("team_id")
	var tb = b.get("team_id")
	if ta == null or tb == null:
		return false
	return int(ta) == int(tb)

func is_melee_only() -> bool:
	return mode == GameMode.MELEE

func is_sandbox() -> bool:
	return mode == GameMode.SANDBOX

func get_mode_label() -> String:
	match mode:
		GameMode.TDM:
			return "TEAM DEATHMATCH (5v5)"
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
	deaths[victim_name] = int(deaths.get(victim_name, 0)) + 1
	if killer != null and killer != victim:
		scores[killer_name] = int(scores.get(killer_name, 0)) + 1
		if is_tdm() and not are_allies(killer, victim) and not match_over:
			var kt: int = int(killer.get("team_id"))
			team_scores[kt] = int(team_scores.get(kt, 0)) + 1
			team_score_changed.emit(int(team_scores.get(0, 0)), int(team_scores.get(1, 0)))
			if int(team_scores[kt]) >= tdm_kill_limit:
				match_over = true
				winner_team = kt
				match_ended.emit(kt)
	kill_recorded.emit(killer_name, victim_name, weapon_label)

func pick_respawn_point(exclude_fighter: Node = null) -> Vector3:
	var pool: Array[Vector3] = spawn_points
	if is_tdm() and exclude_fighter != null and is_instance_valid(exclude_fighter):
		var tid: int = int(exclude_fighter.get("team_id"))
		if tid == 0 and not blue_spawn_points.is_empty():
			pool = blue_spawn_points
		elif tid == 1 and not red_spawn_points.is_empty():
			pool = red_spawn_points
	var best_pos: Vector3 = pool[0]
	var best_min_dist: float = -1.0
	for sp in pool:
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
	SoundFX.play_3d("explosion", center, 4.0, 0.10, 120)
	_spawn_explosion_vfx(center, radius)
	spawn_blast_scorch(center, radius)

	# 0. Carve real 3D blast crater into TerrainDeformer & refresh WaterGrid bed so water pools inside!
	if _terrain != null and is_instance_valid(_terrain) and center.y < 3.2:
		_terrain.carve_crater(center, radius * 0.56, clampf(radius * 0.17, 0.55, 1.55))
		if _water_grid != null and is_instance_valid(_water_grid):
			_water_grid.refresh_bed_from_terrain()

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

		for furn in get_tree().get_nodes_in_group("furniture_props"):
			if not is_instance_valid(furn):
				continue
			var fd: float = (furn as Node3D).global_position.distance_to(center)
			if fd <= radius + 1.4:
				var ffall: float = clampf(1.0 - (fd / (radius + 1.4)) * 0.65, 0.30, 1.0)
				furn.apply_structural_damage(wall_damage * ffall, "explosive", center)

		for dprop in get_tree().get_nodes_in_group("destructible_props"):
			if not is_instance_valid(dprop):
				continue
			var pd: float = (dprop as Node3D).global_position.distance_to(center)
			if pd <= radius + 1.8:
				var pfall: float = clampf(1.0 - (pd / (radius + 1.8)) * 0.60, 0.35, 1.0)
				dprop.apply_structural_damage(wall_damage * pfall, "explosive", center)

		for veh in get_tree().get_nodes_in_group("driveable_vehicles"):
			if not is_instance_valid(veh) or bool(veh.get("is_wrecked")):
				continue
			var vd: float = (veh as Node3D).global_position.distance_to(center)
			if vd <= radius + 2.2 and veh.has_method("apply_structural_damage"):
				var vfall: float = clampf(1.0 - (vd / (radius + 2.2)) * 0.55, 0.35, 1.0)
				veh.call_deferred("apply_structural_damage", wall_damage * vfall, "explosive", center, attacker)

func _spawn_explosion_vfx(center: Vector3, radius: float) -> void:
	var root := get_tree().current_scene
	if root == null:
		return
	var fx := Node3D.new()
	root.add_child(fx)
	fx.global_position = center
	var puff_tex := get_soft_puff_texture()

	# 0. Persistent Ground Scorch Mark!
	if center.y < 2.2:
		var scorch := MeshInstance3D.new()
		var scq := QuadMesh.new()
		scq.size = Vector2(radius * 1.15, radius * 1.15)
		scorch.mesh = scq
		var smat := StandardMaterial3D.new()
		smat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		smat.albedo_texture = puff_tex
		smat.albedo_color = Color(0.05, 0.04, 0.04, 0.72)
		smat.roughness = 0.98
		scorch.material_override = smat
		root.add_child(scorch)
		var gy := 0.06
		if _terrain != null and is_instance_valid(_terrain) and _terrain.has_method("get_height_at"):
			gy = float(_terrain.get_height_at(center.x, center.z)) + 0.06
		scorch.global_position = Vector3(center.x, gy, center.z)
		scorch.rotation_degrees.x = -90.0
		register_rubble_piece(scorch)

	# 1. Billowing Fireball GPUParticles3D burst (replaces sphere orb!)
	var fire_p := GPUParticles3D.new()
	fire_p.one_shot = true
	fire_p.explosiveness = 0.92
	fire_p.amount = 34
	fire_p.lifetime = 0.62
	var fp := ParticleProcessMaterial.new()
	fp.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_SPHERE
	fp.emission_sphere_radius = 0.45
	fp.direction = Vector3(0.0, 1.0, 0.0)
	fp.spread = 180.0
	fp.gravity = Vector3(0.0, 2.8, 0.0)
	fp.initial_velocity_min = 2.5
	fp.initial_velocity_max = maxf(4.5, radius * 1.15)
	fp.damping_min = 4.5
	fp.damping_max = 6.5
	fp.scale_min = 1.1
	fp.scale_max = 2.4
	var fg := Gradient.new()
	fg.add_point(0.0, Color(1.0, 0.96, 0.75, 1.0))
	fg.add_point(0.32, Color(1.0, 0.52, 0.08, 0.92))
	fg.add_point(0.75, Color(0.55, 0.12, 0.02, 0.55))
	fg.add_point(1.0, Color(0.12, 0.10, 0.10, 0.0))
	var fgt := GradientTexture1D.new()
	fgt.gradient = fg
	fp.color_ramp = fgt
	fire_p.process_material = fp
	if _flame_shader_mat == null:
		_flame_shader_mat = ShaderMaterial.new()
		_flame_shader_mat.shader = FlameParticleShader
	var fq := QuadMesh.new()
	fq.size = Vector2(1.45, 2.05)
	fq.material = _flame_shader_mat
	fire_p.draw_pass_1 = fq
	fx.add_child(fire_p)
	fire_p.emitting = true

	# 2. Dark Blast Smoke Plume GPUParticles3D
	var smoke_p := GPUParticles3D.new()
	smoke_p.one_shot = true
	smoke_p.explosiveness = 0.85
	smoke_p.amount = 24
	smoke_p.lifetime = 1.85
	var sp := ParticleProcessMaterial.new()
	sp.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_SPHERE
	sp.emission_sphere_radius = 0.75
	sp.direction = Vector3(0.0, 1.0, 0.0)
	sp.spread = 110.0
	sp.gravity = Vector3(0.0, 1.2, 0.0)
	sp.initial_velocity_min = 1.5
	sp.initial_velocity_max = maxf(3.2, radius * 0.75)
	sp.damping_min = 2.0
	sp.damping_max = 3.5
	sp.scale_min = 1.6
	sp.scale_max = 3.2
	var sg := Gradient.new()
	sg.add_point(0.0, Color(0.16, 0.15, 0.14, 0.65))
	sg.add_point(0.65, Color(0.24, 0.23, 0.22, 0.35))
	sg.add_point(1.0, Color(0.28, 0.28, 0.28, 0.0))
	var sgt := GradientTexture1D.new()
	sgt.gradient = sg
	sp.color_ramp = sgt
	smoke_p.process_material = sp
	if _smoke_shader_mat == null:
		_smoke_shader_mat = ShaderMaterial.new()
		_smoke_shader_mat.shader = SmokeParticleShader
	var sq := QuadMesh.new()
	sq.size = Vector2(2.05, 2.05)
	sq.material = _smoke_shader_mat
	smoke_p.draw_pass_1 = sq
	fx.add_child(smoke_p)
	smoke_p.emitting = true

	# 3. Bright transient blast flash light
	var light := OmniLight3D.new()
	light.light_color = Color(1.0, 0.58, 0.18)
	light.light_energy = 9.0
	light.omni_range = radius * 2.4
	fx.add_child(light)

	var tw := fx.create_tween()
	tw.tween_property(light, "light_energy", 0.0, 0.38)
	get_tree().create_timer(2.1).timeout.connect(fx.queue_free)

func _rebake_navmesh() -> void:
	_rebake_queued = false
	if _nav_region != null and is_instance_valid(_nav_region):
		_nav_region.bake_navigation_mesh(true)
