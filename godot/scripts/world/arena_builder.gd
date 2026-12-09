extends Node3D
## Builds the UE5-style Forward+ Barangay Arena, HDRI + SDFGI lighting, 2 enterable destructible houses,
## baked 3D NavMesh, 1 playable player fighter + 3 NavMesh AI fighters, and glassmorphic HUD.

var _nav_region: NavigationRegion3D = null
var _player: FighterController = null
var _hud_hp: Label = null
var _hud_mode: Label = null
var _hud_feed: Label = null

func _ready() -> void:
	_setup_environment_and_sun()
	_setup_nav_region_and_world()
	_spawn_fighters()
	_setup_hud()
	WorldSim.mode_changed.connect(_on_mode_changed)
	WorldSim.kill_recorded.connect(_on_kill_recorded)

func _setup_environment_and_sun() -> void:
	var env := Environment.new()
	env.background_mode = Environment.BG_SKY
	var sky := Sky.new()
	var sky_mat := PanoramaSkyMaterial.new()
	var hdr_tex: Texture2D = load("res://assets/hdri/sky_2k.hdr")
	if hdr_tex != null:
		sky_mat.panorama = hdr_tex
	sky.sky_material = sky_mat
	env.sky = sky

	# UE5-grade Forward+ Post-Processing & Global Illumination
	env.tonemap_mode = Environment.TONE_MAPPER_ACES
	env.tonemap_exposure = 0.92
	env.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	env.ambient_light_sky_contribution = 0.62
	env.sdfgi_enabled = true
	env.sdfgi_use_occlusion = true
	env.sdfgi_bounce_feedback = 0.45
	env.ssao_enabled = true
	env.ssao_intensity = 1.65
	env.ssil_enabled = true
	env.ssr_enabled = true
	env.glow_enabled = true
	env.glow_intensity = 0.32
	env.glow_bloom = 0.14
	env.volumetric_fog_enabled = true
	env.volumetric_fog_density = 0.008
	env.volumetric_fog_albedo = Color(0.86, 0.90, 0.96)

	var world_env := WorldEnvironment.new()
	world_env.name = "WorldEnvironment"
	world_env.environment = env
	add_child(world_env)

	# Golden-hour key sun with crisp 4-split PSSM cascaded shadows
	var sun := DirectionalLight3D.new()
	sun.name = "SunLight"
	sun.light_color = Color(1.0, 0.94, 0.84)
	sun.light_energy = 2.4
	sun.shadow_enabled = true
	sun.directional_shadow_mode = DirectionalLight3D.SHADOW_PARALLEL_4_SPLITS
	sun.directional_shadow_max_distance = 120.0
	sun.rotation_degrees = Vector3(-34.0, 38.0, 0.0)
	add_child(sun)

func _setup_nav_region_and_world() -> void:
	_nav_region = NavigationRegion3D.new()
	_nav_region.name = "NavigationRegion3D"
	var nav_mesh := NavigationMesh.new()
	nav_mesh.agent_radius = 0.42
	nav_mesh.agent_height = 1.8
	nav_mesh.agent_max_climb = 0.35
	nav_mesh.geometry_parsed_geometry_type = NavigationMesh.PARSED_GEOMETRY_STATIC_COLLIDERS
	_nav_region.navigation_mesh = nav_mesh
	add_child(_nav_region)
	WorldSim.register_nav_region(_nav_region)

	# Ground terrain & asphalt boulevard
	_add_static_box(_nav_region, Vector3(0.0, -0.25, 0.0), Vector3(90.0, 0.5, 90.0), Color(0.24, 0.34, 0.18), 0.94)
	_add_static_box(_nav_region, Vector3(0.0, 0.01, 7.5), Vector3(90.0, 0.06, 8.2), Color(0.16, 0.17, 0.19), 0.84)
	_add_static_box(_nav_region, Vector3(0.0, 0.05, 3.0), Vector3(90.0, 0.10, 1.8), Color(0.56, 0.57, 0.56), 0.90)
	_add_static_box(_nav_region, Vector3(0.0, 0.05, 12.0), Vector3(90.0, 0.10, 1.8), Color(0.56, 0.57, 0.56), 0.90)

	# Zebra crosswalk bars on the boulevard
	for bi in range(6):
		_add_visual_box(_nav_region, Vector3(0.0, 0.055, 4.9 + bi * 1.05), Vector3(2.2, 0.01, 0.42), Color(0.88, 0.90, 0.92), 0.88)

	# Two enterable destructible Barangay houses with real open doorways & architectural trim
	_build_barangay_house(Vector3(-6.0, 0.0, -1.6), Color(0.84, 0.79, 0.66), Color(0.18, 0.30, 0.52))
	_build_barangay_house(Vector3(6.0, 0.0, -1.6), Color(0.76, 0.84, 0.78), Color(0.52, 0.24, 0.20))

	# Bake 3D NavMesh so AI smoothly paths around houses and right through open doorways!
	_nav_region.bake_navigation_mesh(true)

func _build_barangay_house(origin: Vector3, wall_col: Color, roof_col: Color) -> void:
	var house := Node3D.new()
	house.position = origin
	_nav_region.add_child(house)

	# Concrete floor slab
	_add_static_box(house, Vector3(0.0, 0.06, 0.0), Vector3(8.4, 0.12, 6.0), Color(0.62, 0.60, 0.56), 0.88)

	# Back, left, and right destructible load-bearing masonry walls
	_add_destructible_wall(house, Vector3(0.0, 1.55, -2.9), Vector3(8.2, 3.0, 0.22), wall_col)
	_add_destructible_wall(house, Vector3(-4.0, 1.55, 0.0), Vector3(0.22, 3.0, 5.8), wall_col)
	_add_destructible_wall(house, Vector3(4.0, 1.55, 0.0), Vector3(0.22, 3.0, 5.8), wall_col)

	# Front wall with 1.3m doorway cutout at local X = +2.4
	_add_destructible_wall(house, Vector3(-1.1, 1.55, 2.9), Vector3(5.6, 3.0, 0.22), wall_col)
	_add_destructible_wall(house, Vector3(3.55, 1.55, 2.9), Vector3(1.0, 3.0, 0.22), wall_col)
	_add_destructible_wall(house, Vector3(2.38, 2.68, 2.9), Vector3(1.36, 0.74, 0.22), wall_col)

	# Hinged door + entry rain awning + overhanging roof eave + cornice trim
	var door := HouseDoor.new()
	door.position = Vector3(2.38, 0.12, 2.9)
	house.add_child(door)

	_add_visual_box(house, Vector3(2.38, 2.48, 3.22), Vector3(1.75, 0.10, 0.56), Color(0.92, 0.93, 0.95), 0.65)
	_add_static_box(house, Vector3(0.0, 3.16, 0.0), Vector3(8.8, 0.24, 6.4), roof_col, 0.82)
	_add_visual_box(house, Vector3(0.0, 3.0, 0.0), Vector3(8.5, 0.12, 6.1), Color(0.90, 0.90, 0.92), 0.70)

func _add_destructible_wall(parent: Node3D, pos: Vector3, size: Vector3, color: Color) -> void:
	var wall := DestructibleWall.new()
	wall.position = pos
	parent.add_child(wall)
	wall.setup_box(size, color)

func _add_static_box(parent: Node3D, pos: Vector3, size: Vector3, color: Color, roughness: float) -> void:
	var body := StaticBody3D.new()
	body.position = pos
	body.collision_layer = 1
	body.collision_mask = 1 | 2
	var mesh := MeshInstance3D.new()
	var box := BoxMesh.new()
	box.size = size
	mesh.mesh = box
	var mat := StandardMaterial3D.new()
	mat.albedo_color = color
	mat.roughness = roughness
	mesh.material_override = mat
	body.add_child(mesh)
	var col := CollisionShape3D.new()
	var shape := BoxShape3D.new()
	shape.size = size
	col.shape = shape
	body.add_child(col)
	parent.add_child(body)

func _add_visual_box(parent: Node3D, pos: Vector3, size: Vector3, color: Color, roughness: float) -> void:
	var mesh := MeshInstance3D.new()
	mesh.position = pos
	var box := BoxMesh.new()
	box.size = size
	mesh.mesh = box
	var mat := StandardMaterial3D.new()
	mat.albedo_color = color
	mat.roughness = roughness
	mesh.material_override = mat
	parent.add_child(mesh)

func _spawn_fighters() -> void:
	var configs := [
		{ "name": "Vanguard (You)", "player": true, "pos": Vector3(0.0, 0.2, 10.5), "col": Color(0.98, 0.80, 0.08) },
		{ "name": "Apex", "player": false, "pos": Vector3(-6.0, 0.2, 0.2), "col": Color(0.13, 0.83, 0.93) },
		{ "name": "Viper", "player": false, "pos": Vector3(6.0, 0.2, 0.2), "col": Color(0.96, 0.25, 0.37) },
		{ "name": "Nova", "player": false, "pos": Vector3(0.0, 0.2, -7.5), "col": Color(0.20, 0.83, 0.60) },
	]
	for cfg in configs:
		var f := FighterController.new()
		f.fighter_name = cfg.name
		f.is_player = cfg.player
		f.accent_color = cfg.col
		f.position = cfg.pos
		add_child(f)
		if cfg.player:
			_player = f

func _setup_hud() -> void:
	var canvas := CanvasLayer.new()
	add_child(canvas)

	var panel := PanelContainer.new()
	panel.position = Vector2(20, 20)
	var style := StyleBoxFlat.new()
	style.bg_color = Color(0.05, 0.07, 0.11, 0.72)
	style.corner_radius_top_left = 10
	style.corner_radius_top_right = 10
	style.corner_radius_bottom_left = 10
	style.corner_radius_bottom_right = 10
	style.content_margin_left = 16
	style.content_margin_right = 16
	style.content_margin_top = 12
	style.content_margin_bottom = 12
	panel.add_theme_stylebox_override("panel", style)
	canvas.add_child(panel)

	var vbox := VBoxContainer.new()
	panel.add_child(vbox)

	_hud_mode = Label.new()
	_hud_mode.text = "MODE: %s  (Press [M] to toggle)" % WorldSim.get_mode_label()
	vbox.add_child(_hud_mode)

	_hud_hp = Label.new()
	_hud_hp.text = "HP: 100 / 100"
	vbox.add_child(_hud_hp)

	var controls := Label.new()
	controls.text = "Click to Aim | WASD Move | Shift Sprint | C Crouch | Space Jump | LMB Attack | E Door | Esc Cursor"
	controls.modulate = Color(0.78, 0.84, 0.92)
	vbox.add_child(controls)

	_hud_feed = Label.new()
	_hud_feed.text = "NavMesh AI active inside & outside Barangay houses!"
	_hud_feed.modulate = Color(0.98, 0.82, 0.32)
	vbox.add_child(_hud_feed)

func _process(_delta: float) -> void:
	if _player != null and is_instance_valid(_player) and _hud_hp != null:
		_hud_hp.text = "HP: %d / %d  |  Kills: %d" % [
			int(round(_player.hp)),
			int(round(_player.max_hp)),
			int(WorldSim.scores.get(_player.fighter_name, 0))
		]

func _on_mode_changed(_new_mode: int) -> void:
	if _hud_mode != null:
		_hud_mode.text = "MODE: %s  (Press [M] to toggle)" % WorldSim.get_mode_label()

func _on_kill_recorded(killer_name: String, victim_name: String, weapon: String) -> void:
	if _hud_feed != null:
		_hud_feed.text = "%s eliminated %s (%s)" % [killer_name, victim_name, weapon]
