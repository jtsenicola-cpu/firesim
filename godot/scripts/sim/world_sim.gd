extends Node
## Autoloaded Single-Player / Listen-Server Authority ("WorldSim").
## Owns match mode, kills, respawns, wall damage rules, and NavMesh rebake requests.
## Designed so multiplayer drops in later via ENetMultiplayerPeer without rewriting gameplay.

enum GameMode { DEATHMATCH, MELEE, SANDBOX }

signal mode_changed(new_mode: int)
signal kill_recorded(killer_name: String, victim_name: String, weapon: String)
signal wall_breached(world_pos: Vector3)

var mode: int = GameMode.MELEE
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
var _nav_region: NavigationRegion3D = null
var _rebake_queued: bool = false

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
	if mode == GameMode.MELEE:
		set_mode(GameMode.DEATHMATCH)
	else:
		set_mode(GameMode.MELEE)

func is_melee_only() -> bool:
	return mode == GameMode.MELEE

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

func _rebake_navmesh() -> void:
	_rebake_queued = false
	if _nav_region != null and is_instance_valid(_nav_region):
		_nav_region.bake_navigation_mesh(true)
