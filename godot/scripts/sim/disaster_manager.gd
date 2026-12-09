extends Node3D
## Natural Disasters Director (ported from engine/tornado.js, engine/earthquake.js, engine/flash-flood.js).
## Supports manual triggers ([F1] Tornado, [F2] Earthquake, [F3] Flash Flood) and periodic auto-disasters ([N] toggle).

signal disaster_status_changed(text: String)

var auto_disasters_enabled: bool = false
var _auto_timer: float = 28.0

# Tornado state (Rankine vortex funnel)
var _tornado_node: Node3D = null
var _tornado_timer: float = 0.0
var _tornado_vel: Vector3 = Vector3(3.4, 0.0, 0.4)

# Earthquake state (P-wave + S-wave seismic shaking)
var _quake_timer: float = 0.0
var _quake_tick: float = 0.0

# Flash Flood state (surging translucent water sheet across the Barangay boulevard)
var _flood_mesh: MeshInstance3D = null
var _flood_timer: float = 0.0
var _flood_level: float = -0.35

func _ready() -> void:
	_setup_flood_plane()

func _setup_flood_plane() -> void:
	_flood_mesh = MeshInstance3D.new()
	var pm := PlaneMesh.new()
	pm.size = Vector2(108.0, 108.0)
	_flood_mesh.mesh = pm
	_flood_mesh.position = Vector3(0.0, -0.35, 0.0)
	_flood_mesh.visible = false
	_flood_mesh.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	var mat := StandardMaterial3D.new()
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mat.albedo_color = Color(0.14, 0.44, 0.56, 0.62)
	mat.roughness = 0.12
	mat.metallic = 0.10
	_flood_mesh.material_override = mat
	add_child(_flood_mesh)

func toggle_auto_disasters() -> bool:
	auto_disasters_enabled = not auto_disasters_enabled
	_auto_timer = 20.0
	disaster_status_changed.emit("Auto Disasters: %s" % ("ON" if auto_disasters_enabled else "OFF"))
	return auto_disasters_enabled

func trigger_tornado() -> void:
	if _tornado_node != null and is_instance_valid(_tornado_node):
		_tornado_node.queue_free()
	_tornado_node = Node3D.new()
	_tornado_node.position = Vector3(-22.0, 0.0, 7.5)
	_tornado_vel = Vector3(3.6, 0.0, 0.0)
	_tornado_timer = 16.0

	# Multi-tier spinning funnel cloud
	var funnel_mat := StandardMaterial3D.new()
	funnel_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	funnel_mat.albedo_color = Color(0.32, 0.36, 0.40, 0.58)
	funnel_mat.roughness = 0.95
	for i in range(6):
		var ring := MeshInstance3D.new()
		var cyl := CylinderMesh.new()
		cyl.bottom_radius = 0.9 + float(i) * 0.65
		cyl.top_radius = 1.55 + float(i) * 0.78
		cyl.height = 3.2
		ring.mesh = cyl
		ring.position = Vector3(0.0, 1.5 + float(i) * 2.8, 0.0)
		ring.material_override = funnel_mat
		_tornado_node.add_child(ring)

	add_child(_tornado_node)
	disaster_status_changed.emit("TORNADO touching down on Barangay Blvd!")

func trigger_earthquake() -> void:
	_quake_timer = 9.0
	_quake_tick = 0.0
	disaster_status_changed.emit("EARTHQUAKE! Seismic S-waves shaking Barangay San Isidro!")

func trigger_flash_flood() -> void:
	_flood_timer = 18.0
	if _flood_mesh != null:
		_flood_mesh.visible = true
	disaster_status_changed.emit("FLASH FLOOD surging across the Barangay street!")

func get_flood_surface_y() -> float:
	return _flood_level if _flood_timer > 0.0 else -10.0

func _physics_process(delta: float) -> void:
	if auto_disasters_enabled and _tornado_timer <= 0.0 and _quake_timer <= 0.0 and _flood_timer <= 0.0:
		_auto_timer -= delta
		if _auto_timer <= 0.0:
			_auto_timer = 26.0
			var roll := randi() % 3
			if roll == 0:
				trigger_tornado()
			elif roll == 1:
				trigger_earthquake()
			else:
				trigger_flash_flood()

	_step_tornado(delta)
	_step_earthquake(delta)
	_step_flash_flood(delta)

func _step_tornado(delta: float) -> void:
	if _tornado_timer <= 0.0:
		if _tornado_node != null and is_instance_valid(_tornado_node):
			_tornado_node.queue_free()
			_tornado_node = null
		return
	_tornado_timer -= delta
	if _tornado_node == null or not is_instance_valid(_tornado_node):
		return

	_tornado_node.position += _tornado_vel * delta
	_tornado_node.position.z = 7.5 + sin(_tornado_timer * 0.9) * 3.8
	_tornado_node.rotation.y += delta * 5.8
	if _tornado_node.position.x > 26.0:
		_tornado_vel.x = -absf(_tornado_vel.x)
	elif _tornado_node.position.x < -26.0:
		_tornado_vel.x = absf(_tornado_vel.x)

	# Rankine vortex suction + cyclonic swirl + updraft on fighters
	var center := _tornado_node.global_position
	for f in WorldSim.fighters:
		if not is_instance_valid(f) or f.is_ko:
			continue
		var fc := f as CharacterBody3D
		var to_core := center - fc.global_position
		to_core.y = 0.0
		var dist := to_core.length()
		if dist < 11.0 and dist > 0.15:
			var pull := clampf(1.0 - dist / 11.0, 0.0, 1.0)
			var radial := to_core / dist
			var tangent := Vector3(-radial.z, 0.0, radial.x)
			fc.velocity += (radial * 16.0 + tangent * 20.0 + Vector3.UP * (18.0 if dist < 4.5 else 6.0)) * pull * delta

func _step_earthquake(delta: float) -> void:
	if _quake_timer <= 0.0:
		return
	_quake_timer -= delta
	_quake_tick += delta
	# Continuous seismic camera shake
	for f in WorldSim.fighters:
		if is_instance_valid(f) and f.is_player and f.has_method("add_trauma"):
			f.add_trauma(0.28 * delta * 6.0)
	# Periodic structural stress damage on walls
	if _quake_tick >= 0.85:
		_quake_tick = 0.0
		var walls := get_tree().get_nodes_in_group("destructible_walls")
		if walls.size() > 0:
			var pick: Node = walls[randi() % walls.size()]
			if is_instance_valid(pick) and pick.has_method("apply_structural_damage"):
				pick.apply_structural_damage(36.0, "explosive", (pick as Node3D).global_position)

func _step_flash_flood(delta: float) -> void:
	if _flood_timer <= 0.0:
		if _flood_mesh != null and _flood_mesh.visible:
			_flood_level = lerpf(_flood_level, -0.35, clampf(delta * 1.5, 0.0, 1.0))
			_flood_mesh.position.y = _flood_level
			if _flood_level <= -0.25:
				_flood_mesh.visible = false
		return
	_flood_timer -= delta
	var target_h := 0.82 if _flood_timer > 4.0 else -0.20
	_flood_level = lerpf(_flood_level, target_h, clampf(delta * 1.1, 0.0, 1.0))
	if _flood_mesh != null:
		_flood_mesh.visible = true
		_flood_mesh.position.y = _flood_level

	# Extinguish ground fires & apply buoyant hydrodynamic drag/current to wading fighters
	if _flood_level > 0.15:
		for fire in get_tree().get_nodes_in_group("fire_hazards"):
			if is_instance_valid(fire) and (fire as Node3D).global_position.y < _flood_level + 0.3:
				fire.suppress_with_water(2.5 * delta)
		for f in WorldSim.fighters:
			if not is_instance_valid(f) or f.is_ko:
				continue
			var fc := f as CharacterBody3D
			var depth := _flood_level - fc.global_position.y
			if depth > 0.15:
				if f.has_method("extinguish_burn"):
					f.extinguish_burn()
				fc.velocity.x += 4.2 * delta # Eastward flood current
				if depth > 0.55:
					fc.velocity.y = maxf(fc.velocity.y, (depth - 0.55) * 6.5)
