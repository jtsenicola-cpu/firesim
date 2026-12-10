extends Node3D
## Builds the full Barangay San Isidro arena in Godot 4 Forward+:
## - Procedural PBR grass, cracked asphalt, sidewalks, crosswalks, basketball court, trees, streetlamps
## - 4 distinct 2-story destructible Barangay houses (shatterable windows, stairs, awnings, AC units, downspouts)
## - Shootable explosive Red LPG tanks + CHB street cover
## - Baked 3D NavMesh + 1 playable player fighter + 3 NavMesh AI fighters + crosshair/hitmarker HUD

const CrosshairHUDScript := preload("res://scripts/world/crosshair_hud.gd")
const DisasterManagerScript := preload("res://scripts/sim/disaster_manager.gd")
const JeepneyScript := preload("res://scripts/world/jeepney_vehicle.gd")
const MedkitScript := preload("res://scripts/world/medkit_pickup.gd")
const FireHazardScript := preload("res://scripts/sim/fire_sim.gd")
const SandboxControllerScript := preload("res://scripts/world/sandbox_controller.gd")
const TerrainDeformerScript := preload("res://scripts/world/terrain_deformer.gd")
const WaterGridScript := preload("res://scripts/sim/water_grid.gd")
const FurniturePropScript := preload("res://scripts/world/furniture_prop.gd")
const CompartmentThermalScript := preload("res://scripts/sim/compartment_thermal.gd")
const DestructiblePropScript := preload("res://scripts/world/destructible_prop.gd")

var _nav_region: NavigationRegion3D = null
var _disaster_mgr: Node3D = null
var _sandbox_ctrl: Node3D = null
var _player: FighterController = null
var _hud_hp: Label = null
var _hud_mode: Label = null
var _hud_weapon: Label = null
var _hud_controls: Label = null
var _hud_feed: Label = null
var _crosshair_hud: Control = null
var _cutaway_enabled: bool = false
var _front_facade_nodes: Array[Node3D] = []

func _ready() -> void:
	# Default to Deathmatch so player can test Rifle, RPG-7 wall breaches, Grenades & LPG tanks right away ([M] toggles Melee)
	WorldSim.set_mode(WorldSim.GameMode.DEATHMATCH)
	_setup_environment_and_sun()
	_setup_nav_region_and_world()
	_setup_disasters_and_vehicles()
	_sandbox_ctrl = SandboxControllerScript.new()
	_sandbox_ctrl.name = "SandboxController"
	add_child(_sandbox_ctrl)
	_sandbox_ctrl.tool_changed.connect(_on_sandbox_tool_changed)
	_sandbox_ctrl.status_message.connect(_on_disaster_status)
	_spawn_fighters()
	_setup_hud()
	_sync_mode_ui()
	WorldSim.mode_changed.connect(_on_mode_changed)
	WorldSim.kill_recorded.connect(_on_kill_recorded)
	WorldSim.building_collapsed.connect(_on_building_collapsed)
	if _player != null:
		_player.hit_confirmed.connect(_on_player_hit)
	_check_cli_screenshot()

func _check_cli_screenshot() -> void:
	var out_path := ""
	var test_ragdoll := false
	var test_sandbox := false
	var test_destruction := false
	var test_crater_water := false
	var test_upper_water := false
	var test_thermal_furn := false
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--screenshot="):
			out_path = arg.substr("--screenshot=".length())
		elif arg == "--test-ragdoll":
			test_ragdoll = true
		elif arg == "--sandbox":
			test_sandbox = true
		elif arg == "--test-destruction":
			test_destruction = true
		elif arg == "--test-crater-water":
			test_crater_water = true
		elif arg == "--test-upper-water":
			test_upper_water = true
		elif arg == "--test-thermal-furniture":
			test_thermal_furn = true
	var test_flames_closeup: bool = OS.get_cmdline_user_args().has("--test-flames-closeup")
	if out_path == "":
		return
	for _i in range(10):
		await get_tree().process_frame
	if test_flames_closeup:
		WorldSim.set_mode(WorldSim.GameMode.SANDBOX)
		for _s in range(6):
			await get_tree().process_frame
		# Move Sandbox God Camera right up close to House 1 & 2 facade + raging fires!
		if _sandbox_ctrl != null:
			_sandbox_ctrl.global_position = Vector3(-9.5, 4.2, 8.6)
			_sandbox_ctrl.look_at(Vector3(-8.4, 2.2, 0.2), Vector3.UP)
		WorldSim.trigger_explosion(Vector3(-7.8, 1.5, 1.2), 3.6, 175.0, 0.0, null, "C4")
		for fpos in [Vector3(-7.4, 0.15, 2.3), Vector3(-6.2, 0.25, 0.9), Vector3(-8.5, 0.2, 2.5)]:
			var fh := FireHazardScript.new()
			add_child(fh)
			fh.setup(fpos, 1.35, null)
		for _d in range(36):
			await get_tree().process_frame
	elif test_thermal_furn:
		WorldSim.set_mode(WorldSim.GameMode.SANDBOX)
		_cutaway_enabled = true
		for n in _front_facade_nodes:
			if is_instance_valid(n):
				n.visible = false
		# Ignite House 2 Floor 1 & 2 (ceiling smoke layer!) and flood House 3 Floor 2 (buoyant furniture!)
		var f1 := FireHazardScript.new()
		add_child(f1)
		f1.setup(Vector3(-5.0, 0.3, -1.6), 1.3, null)
		var f2 := FireHazardScript.new()
		add_child(f2)
		f2.setup(Vector3(-5.0, 3.3, -1.6), 1.3, null)
		for _w in range(10):
			WorldSim.add_water_at(Vector3(6.5, 3.5, -1.6), 5.0, 2.2)
			await get_tree().process_frame
		for _d in range(42):
			await get_tree().process_frame
	elif test_upper_water:
		WorldSim.set_mode(WorldSim.GameMode.SANDBOX)
		_cutaway_enabled = true
		for n in _front_facade_nodes:
			if is_instance_valid(n):
				n.visible = false
		for _s in range(6):
			await get_tree().process_frame
		# Flood Floor 3 & Floor 2 of House 3 (cutaway!) + fill a street crater with floating timber!
		for _w in range(8):
			WorldSim.add_water_at(Vector3(6.5, 6.5, -1.6), 4.5, 2.2)
			WorldSim.add_water_at(Vector3(6.5, 3.5, -1.6), 4.5, 2.2)
			await get_tree().process_frame
		WorldSim.trigger_explosion(Vector3(-2.5, 0.2, 7.5), 5.8, 140.0, 0.0, null, "C4")
		for _w2 in range(6):
			WorldSim.add_water_at(Vector3(-2.5, 0.0, 7.5), 6.5, 3.2)
			await get_tree().process_frame
		for _d in range(36):
			await get_tree().process_frame
	elif test_crater_water:
		WorldSim.set_mode(WorldSim.GameMode.SANDBOX)
		for _s in range(6):
			await get_tree().process_frame
		# Carve 2 deep blast craters right into the asphalt boulevard & pour shallow water into them!
		WorldSim.trigger_explosion(Vector3(-2.5, 0.2, 7.5), 6.2, 140.0, 0.0, null, "C4")
		WorldSim.trigger_explosion(Vector3(-2.5, 0.2, 7.5), 5.2, 120.0, 0.0, null, "C4")
		WorldSim.trigger_explosion(Vector3(5.5, 0.2, 7.5), 6.5, 140.0, 0.0, null, "Meteor")
		for _w in range(6):
			WorldSim.add_water_at(Vector3(-2.5, 0.0, 7.5), 5.5, 3.2)
			WorldSim.add_water_at(Vector3(5.5, 0.0, 7.5), 6.0, 3.4)
			await get_tree().process_frame
		for _d in range(36):
			await get_tree().process_frame
	elif test_destruction:
		WorldSim.set_mode(WorldSim.GameMode.SANDBOX)
		for _s in range(6):
			await get_tree().process_frame
		# 1) Single C4 on House 3 front wall -> Geo-Mod localized hole-punching!
		WorldSim.trigger_explosion(Vector3(6.2, 1.4, 1.3), 2.4, 150.0, 0.0, null, "C4")
		# 2) Heavy demolition on House 2 Ground Floor -> triggers staged Floor 2 & Roof pancake collapse!
		WorldSim.trigger_explosion(Vector3(-5.5, 1.4, -1.6), 7.2, 240.0, 0.0, null, "Demolition")
		for _d in range(65):
			await get_tree().process_frame
	elif test_sandbox:
		WorldSim.set_mode(WorldSim.GameMode.SANDBOX)
		for _s in range(12):
			await get_tree().process_frame
	elif test_ragdoll and WorldSim.fighters.size() >= 2:
		var victim: FighterController = WorldSim.fighters[1] as FighterController
		if victim != null:
			victim.global_position = Vector3(1.2, 0.15, 7.2)
			victim.spawn_protection = 0.0
			victim.take_damage(200.0, _player, Vector3.ZERO, "Assault Rifle", victim.global_position + Vector3(0.0, 1.35, 0.0), Vector3(0.0, 12.0, -68.0))
		for _j in range(110):
			await get_tree().process_frame
	else:
		for _i in range(8):
			await get_tree().process_frame
	await RenderingServer.frame_post_draw
	var img := get_viewport().get_texture().get_image()
	if img != null:
		img.save_png(out_path)
		print("[VERIFY] Saved screenshot: ", out_path, " FPS=", Engine.get_frames_per_second())
	get_tree().quit(0)

func _setup_environment_and_sun() -> void:
	var env := Environment.new()
	env.background_mode = Environment.BG_SKY
	var sky := Sky.new()
	var sky_mat := PanoramaSkyMaterial.new()
	var hdr_tex: Texture2D = load("res://assets/hdri/sky_2k.hdr")
	if hdr_tex != null:
		sky_mat.panorama = hdr_tex
	sky_mat.energy_multiplier = 0.32
	sky.sky_material = sky_mat
	env.sky = sky

	# Fast, crisp Forward+ Filmic Lighting (smooth 60 FPS on laptops & desktops)
	env.background_energy_multiplier = 0.85
	env.tonemap_mode = Environment.TONE_MAPPER_ACES
	env.tonemap_exposure = 0.92
	env.tonemap_white = 6.0
	env.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	env.ambient_light_sky_contribution = 0.52
	env.ambient_light_energy = 0.52
	env.sdfgi_enabled = false
	env.ssao_enabled = true
	env.ssao_radius = 1.25
	env.ssao_intensity = 1.15
	env.ssil_enabled = false
	env.ssr_enabled = false
	env.glow_enabled = false
	env.fog_enabled = true
	env.fog_light_color = Color(0.68, 0.78, 0.90)
	env.fog_density = 0.0018
	env.fog_sky_affect = 0.20

	var world_env := WorldEnvironment.new()
	world_env.name = "WorldEnvironment"
	world_env.environment = env
	add_child(world_env)

	var sun := DirectionalLight3D.new()
	sun.name = "SunLight"
	sun.light_color = Color(1.0, 0.94, 0.84)
	sun.light_energy = 1.25
	sun.shadow_enabled = true
	sun.directional_shadow_mode = DirectionalLight3D.SHADOW_PARALLEL_2_SPLITS
	sun.directional_shadow_max_distance = 85.0
	sun.rotation_degrees = Vector3(-34.0, 38.0, 0.0)
	add_child(sun)

func _setup_nav_region_and_world() -> void:
	_nav_region = NavigationRegion3D.new()
	_nav_region.name = "NavigationRegion3D"
	var nav_mesh := NavigationMesh.new()
	nav_mesh.agent_radius = 0.42
	nav_mesh.agent_height = 1.8
	nav_mesh.agent_max_climb = 0.40
	nav_mesh.agent_max_slope = 48.0
	nav_mesh.geometry_parsed_geometry_type = NavigationMesh.PARSED_GEOMETRY_STATIC_COLLIDERS
	_nav_region.navigation_mesh = nav_mesh
	add_child(_nav_region)
	WorldSim.register_nav_region(_nav_region)

	# Real-time Deformable Terrain (grass, sidewalks & asphalt boulevard baked into HeightMapShape3D) + Shallow-Water Fluid Grid!
	var terrain := TerrainDeformerScript.new()
	terrain.name = "TerrainDeformer"
	_nav_region.add_child(terrain)

	var water_grid := WaterGridScript.new()
	water_grid.name = "WaterGrid"
	add_child(water_grid)

	var thermal_sim := CompartmentThermalScript.new()
	thermal_sim.name = "CompartmentThermal"
	add_child(thermal_sim)
	thermal_sim.flashover_triggered.connect(func(hid: int, fl: int) -> void:
		_on_disaster_status("FLASHOVER in House %d Floor %d! Ventilation reignited the room!" % [hid + 1, fl + 1])
	)

	# Yellow boulevard center dashes & 3 pedestrian zebra crosswalks
	for i in range(-10, 11):
		_add_visual_box(_nav_region, Vector3(float(i) * 4.4, 0.048, 7.5), Vector3(2.1, 0.01, 0.15), Color(0.95, 0.80, 0.12), 0.78)
	for cx in [-16.0, 0.0, 16.0]:
		for bi in range(6):
			_add_visual_box(_nav_region, Vector3(cx, 0.052, 4.9 + bi * 1.05), Vector3(2.1, 0.01, 0.42), Color(0.88, 0.90, 0.92), 0.88)

	# 4 distinct 2-story destructible Barangay houses along the north side of the boulevard
	var house_specs := [
		{ "pos": Vector3(-16.5, 0.0, -1.6), "wall": Color(0.86, 0.80, 0.66), "roof": Color(0.18, 0.30, 0.52) },
		{ "pos": Vector3(-5.5, 0.0, -1.6), "wall": Color(0.88, 0.76, 0.68), "roof": Color(0.54, 0.22, 0.18) },
		{ "pos": Vector3(5.5, 0.0, -1.6), "wall": Color(0.74, 0.84, 0.78), "roof": Color(0.16, 0.42, 0.38) },
		{ "pos": Vector3(16.5, 0.0, -1.6), "wall": Color(0.82, 0.78, 0.72), "roof": Color(0.32, 0.28, 0.44) },
	]
	for idx in range(house_specs.size()):
		var hs: Dictionary = house_specs[idx]
		_build_barangay_house(hs.pos, hs.wall, hs.roof, idx)

	# Barangay Basketball Court on the south side of the boulevard
	_build_basketball_court(Vector3(0.0, 0.0, 19.5))

	# Streetlamps, tropical coconut palms, fiesta banderitas, utility power lines, CHB barriers & Red LPG tanks
	var pole_xs: Array[float] = [-22.0, -11.0, 0.0, 11.0, 22.0]
	for lx in pole_xs:
		_build_streetlamp(Vector3(lx, 0.10, 3.55))
	_build_barangay_banderitas_and_wires(pole_xs)
	for tpos in [
		Vector3(-25.0, 0.0, 1.0), Vector3(-24.0, 0.0, 15.0),
		Vector3(25.0, 0.0, 1.0), Vector3(24.0, 0.0, 15.0),
		Vector3(-12.5, 0.0, 16.5), Vector3(12.5, 0.0, 16.5),
		Vector3(-10.0, 0.0, -9.5), Vector3(10.0, 0.0, -9.5),
	]:
		_build_tropical_tree(tpos)

	# Destructible CHB street cover walls along the boulevard
	for chb_x in [-11.5, 11.5]:
		_add_destructible_wall(_nav_region, Vector3(chb_x, 0.65, 10.6), Vector3(2.8, 1.3, 0.26), Color(0.56, 0.56, 0.54))

	# 6 Shootable Explosive Red LPG Tanks near houses, alleys & court!
	for lpg_pos in [
		Vector3(-12.2, 0.10, 2.3),
		Vector3(-1.2, 0.10, 2.3),
		Vector3(9.8, 0.10, 2.3),
		Vector3(20.8, 0.10, 2.3),
		Vector3(-8.5, 0.10, 12.2),
		Vector3(8.5, 0.10, 12.2),
	]:
		var lpg := ExplosiveProp.new()
		lpg.position = lpg_pos
		add_child(lpg)

	# Update spawn points across the expanded 4-house neighborhood
	WorldSim.spawn_points = [
		Vector3(0.0, 0.2, 11.2),
		Vector3(-16.5, 0.2, 10.5),
		Vector3(16.5, 0.2, 10.5),
		Vector3(-11.0, 0.2, -7.8),
		Vector3(11.0, 0.2, -7.8),
		Vector3(0.0, 0.2, 18.0),
	]

	_nav_region.bake_navigation_mesh(true)

func _setup_disasters_and_vehicles() -> void:
	_disaster_mgr = DisasterManagerScript.new()
	_disaster_mgr.name = "DisasterManager"
	add_child(_disaster_mgr)
	_disaster_mgr.disaster_status_changed.connect(_on_disaster_status)

	# 2 Iconic Driveable Filipino Jeepneys parked along Barangay Boulevard ([E] to drive!)
	var j1 := JeepneyScript.new()
	j1.vehicle_name = "Bayanihan Jeepney"
	j1.body_color = Color(0.12, 0.42, 0.80)
	j1.stripe_color = Color(0.96, 0.80, 0.10)
	j1.position = Vector3(-9.5, 0.12, 7.6)
	j1.rotation_degrees.y = -90.0
	add_child(j1)

	var j2 := JeepneyScript.new()
	j2.vehicle_name = "Fiesta Express Jeepney"
	j2.body_color = Color(0.56, 0.18, 0.76)
	j2.stripe_color = Color(0.98, 0.86, 0.14)
	j2.position = Vector3(11.5, 0.12, 7.6)
	j2.rotation_degrees.y = 90.0
	add_child(j2)

	# 4 Respawning First-Aid Medkits
	for mpos in [
		Vector3(-19.0, 0.12, 11.8),
		Vector3(19.0, 0.12, 11.8),
		Vector3(0.0, 0.12, 19.5),
		Vector3(0.0, 0.12, -7.2),
	]:
		var mk := MedkitScript.new()
		mk.position = mpos
		add_child(mk)

	# 2 Tactical Starter Fire Hazards (extinguishable with [4] Watergun or Flash Flood!)
	for fpos in [Vector3(-13.2, 0.08, 4.2), Vector3(14.0, 0.08, 4.2)]:
		var fh := FireHazardScript.new()
		add_child(fh)
		fh.setup(fpos, 1.0, null)

func _unhandled_input(event: InputEvent) -> void:
	if _disaster_mgr != null:
		if event.is_action_pressed("disaster_tornado"):
			_disaster_mgr.trigger_tornado()
		elif event.is_action_pressed("disaster_quake"):
			_disaster_mgr.trigger_earthquake()
		elif event.is_action_pressed("disaster_flood"):
			_disaster_mgr.trigger_flash_flood()
		elif event.is_action_pressed("toggle_disasters"):
			_disaster_mgr.toggle_auto_disasters()
	if WorldSim.is_sandbox() and event is InputEventKey and event.pressed and not event.echo and event.physical_keycode == KEY_R:
		WorldSim.reset_world_tracking()
		get_tree().reload_current_scene()
	elif event is InputEventKey and event.pressed and not event.echo and event.physical_keycode == KEY_V:
		_cutaway_enabled = not _cutaway_enabled
		for n in _front_facade_nodes:
			if is_instance_valid(n):
				n.visible = not _cutaway_enabled
		_on_disaster_status("Cutaway Interior View: %s ([V] to toggle)" % ("ON" if _cutaway_enabled else "OFF"))

func _build_barangay_house(origin: Vector3, wall_col: Color, roof_col: Color, idx: int) -> void:
	var house := Node3D.new()
	house.position = origin
	_nav_region.add_child(house)

	var concrete_mat := PBRMaterials.make_concrete(Color(0.62, 0.60, 0.56))
	var trim_col := Color(0.92, 0.93, 0.95)
	var floor_h := 3.0

	# Floor 1 foundation + destructible Floor 2 & Floor 3 slabs + walkable stairs connecting all 3 stories!
	_add_static_box_mat(house, Vector3(0.0, 0.06, 0.0), Vector3(8.4, 0.12, 6.0), concrete_mat)
	var floor_slabs: Array[Node] = []
	for sf in range(2):
		var slab_y := float(sf + 1) * floor_h + 0.08
		var slab_node := _add_destructible_slab(house, Vector3(1.1, slab_y, 0.0), Vector3(6.2, 0.18, 5.8), Color(0.62, 0.60, 0.56), idx, sf, false)
		floor_slabs.append(slab_node)
		var stair := StaticBody3D.new()
		stair.position = Vector3(-2.9, float(sf) * floor_h + floor_h * 0.5, 0.2)
		stair.rotation_degrees.x = 34.0
		var sm := MeshInstance3D.new()
		var sb := BoxMesh.new()
		sb.size = Vector3(1.5, 0.18, 4.9)
		sm.mesh = sb
		sm.material_override = PBRMaterials.make_concrete(Color(0.52, 0.44, 0.36))
		stair.add_child(sm)
		var sc := CollisionShape3D.new()
		var ss := BoxShape3D.new()
		ss.size = sb.size
		sc.shape = ss
		stair.add_child(sc)
		house.add_child(stair)
		# Register ALL staircases (including Floor 0!) so they collapse cleanly and never float in mid-air!
		WorldSim.register_house_decor(idx, sf, stair)

	# Build 3 stories of Geo-Mod destructible textured walls + RC corner columns + furnished interior rooms!
	var sofa_colors := [Color(0.24, 0.42, 0.66), Color(0.68, 0.28, 0.26), Color(0.22, 0.52, 0.44), Color(0.52, 0.38, 0.64)]
	var sofa_col: Color = sofa_colors[idx % sofa_colors.size()]
	var col_tint := wall_col.darkened(0.10)
	for f in range(3):
		var by := float(f) * floor_h
		var wy := by + floor_h * 0.5 + 0.08
		# 4 Reinforced-concrete corner columns per floor (survive partial breaches & leave rebar stumps!)
		for cpos in [Vector3(-4.02, wy, -2.92), Vector3(4.02, wy, -2.92), Vector3(-4.02, wy, 2.92), Vector3(4.02, wy, 2.92)]:
			var pillar := _add_destructible_wall(house, cpos, Vector3(0.36, floor_h, 0.36), col_tint, idx, f)
			pillar.can_carve = false
			pillar.max_hp = 145.0
			pillar.hp = 145.0
		# Back, left, and right load-bearing walls
		var back_w := _add_destructible_wall(house, Vector3(0.0, wy, -2.9), Vector3(8.2, floor_h, 0.22), wall_col, idx, f)
		var left_w := _add_destructible_wall(house, Vector3(-4.0, wy, 0.0), Vector3(0.22, floor_h, 5.8), wall_col, idx, f)
		var right_w := _add_destructible_wall(house, Vector3(4.0, wy, 0.0), Vector3(0.22, floor_h, 5.8), wall_col, idx, f)
		var _keep_ref := [back_w, left_w, right_w]
		var front_anchor_wall: DestructibleWall = null
		var front_left_wall: DestructibleWall = null
		var front_right_wall: DestructibleWall = null

		# Furnish each floor so blown-out walls reveal rich living rooms, kitchens & bedrooms!
		var support_slab: Node = floor_slabs[f - 1] if (f > 0 and f - 1 < floor_slabs.size()) else null
		_furnish_house_floor(house, idx, f, by + 0.14, sofa_col, support_slab)

		if f == 0:
			# Front Ground Floor: Window on left (-1.8) + Entry Door on right (+2.4)
			front_left_wall = _add_destructible_wall(house, Vector3(-3.35, wy, 2.9), Vector3(1.3, floor_h, 0.22), wall_col, idx, f)
			_front_facade_nodes.append(front_left_wall)
			var sill_w := _add_destructible_wall(house, Vector3(-1.8, by + 0.55, 2.9), Vector3(1.8, 0.96, 0.22), wall_col, idx, f)
			var lint_w := _add_destructible_wall(house, Vector3(-1.8, by + 2.68, 2.9), Vector3(1.8, 0.72, 0.22), wall_col, idx, f)
			var w0 := _add_shatterable_window(house, Vector3(-1.8, by + 1.68, 2.9), Vector3(1.76, 1.32, 0.10))
			var s0 := _add_visual_box(house, Vector3(-1.8, by + 1.0, 3.04), Vector3(1.96, 0.08, 0.16), trim_col, 0.65)
			var l0 := _add_visual_box(house, Vector3(-1.8, by + 2.38, 3.04), Vector3(2.0, 0.10, 0.14), trim_col, 0.65)
			WorldSim.register_house_decor(idx, f, w0, sill_w)
			WorldSim.register_house_decor(idx, f, s0, sill_w)
			WorldSim.register_house_decor(idx, f, l0, lint_w)

			var mid_w := _add_destructible_wall(house, Vector3(0.4, wy, 2.9), Vector3(2.6, floor_h, 0.22), wall_col, idx, f)
			front_anchor_wall = mid_w
			var right_f := _add_destructible_wall(house, Vector3(3.55, wy, 2.9), Vector3(1.0, floor_h, 0.22), wall_col, idx, f)
			front_right_wall = right_f
			var door_lint := _add_destructible_wall(house, Vector3(2.38, by + 2.70, 2.9), Vector3(1.36, 0.70, 0.22), wall_col, idx, f)

			var door := HouseDoor.new()
			door.position = Vector3(2.38, 0.12, 2.9)
			house.add_child(door)
			WorldSim.register_house_decor(idx, f, door, door_lint)
			var awning := _add_visual_box(house, Vector3(2.38, 2.48, 3.24), Vector3(1.78, 0.10, 0.58), trim_col, 0.65)
			var plinth := _add_visual_box(house, Vector3(-1.1, 0.16, 3.02), Vector3(5.8, 0.24, 0.08), Color(0.55, 0.55, 0.53), 0.88)
			WorldSim.register_house_decor(idx, f, awning, door_lint)
			WorldSim.register_house_decor(idx, f, plinth, mid_w)
			for fn in [sill_w, lint_w, w0, s0, l0, mid_w, right_f, door_lint, door, awning, plinth]:
				_front_facade_nodes.append(fn)
		else:
			# Front 2nd & 3rd Floors: Two wide shatterable windows with sills & lintels bound to their walls
			var fl_l := _add_destructible_wall(house, Vector3(-3.4, wy, 2.9), Vector3(1.2, floor_h, 0.22), wall_col, idx, f)
			front_left_wall = fl_l
			front_anchor_wall = _add_destructible_wall(house, Vector3(0.0, wy, 2.9), Vector3(1.8, floor_h, 0.22), wall_col, idx, f)
			var fl_r := _add_destructible_wall(house, Vector3(3.4, wy, 2.9), Vector3(1.2, floor_h, 0.22), wall_col, idx, f)
			front_right_wall = fl_r
			_front_facade_nodes.append(fl_l)
			_front_facade_nodes.append(front_anchor_wall)
			_front_facade_nodes.append(fl_r)
			for wx in [-1.85, 1.85]:
				var sw := _add_destructible_wall(house, Vector3(wx, by + 0.55, 2.9), Vector3(1.9, 0.96, 0.22), wall_col, idx, f)
				var lw := _add_destructible_wall(house, Vector3(wx, by + 2.68, 2.9), Vector3(1.9, 0.72, 0.22), wall_col, idx, f)
				var w1 := _add_shatterable_window(house, Vector3(wx, by + 1.68, 2.9), Vector3(1.84, 1.32, 0.10))
				var s1 := _add_visual_box(house, Vector3(wx, by + 1.0, 3.04), Vector3(2.04, 0.08, 0.16), trim_col, 0.65)
				var l1 := _add_visual_box(house, Vector3(wx, by + 2.38, 3.04), Vector3(2.08, 0.10, 0.14), trim_col, 0.65)
				WorldSim.register_house_decor(idx, f, w1, sw)
				WorldSim.register_house_decor(idx, f, s1, sw)
				WorldSim.register_house_decor(idx, f, l1, lw)
				for fn in [sw, lw, w1, s1, l1]:
					_front_facade_nodes.append(fn)

		# Segmented floor-line cornice bands (each bound to its own wall so nothing EVER floats over a blown-out gap!)
		for cseg in [
			{ "x": -2.75, "w": 2.75, "wall": front_left_wall },
			{ "x": 0.0, "w": 2.80, "wall": front_anchor_wall },
			{ "x": 2.75, "w": 2.75, "wall": front_right_wall },
		]:
			var cornice := _add_visual_box(house, Vector3(float(cseg["x"]), by + floor_h + 0.05, 3.03), Vector3(float(cseg["w"]), 0.12, 0.10), trim_col, 0.68)
			WorldSim.register_house_decor(idx, f, cornice, cseg["wall"])
			_front_facade_nodes.append(cornice)

	# Destructible overhanging roof slab atop Floor 3 (collapses when lower floors fail!)
	var top_y := floor_h * 3.0 + 0.18
	var roof_slab := _add_destructible_slab(house, Vector3(0.0, top_y, 0.0), Vector3(8.8, 0.24, 6.4), roof_col, idx, 2, true)
	WorldSim.register_house_decor(idx, 2, _add_visual_box(house, Vector3(-4.15, top_y * 0.5, 2.96), Vector3(0.10, top_y, 0.10), Color(0.42, 0.46, 0.50), 0.55), roof_slab)
	var ac_side := -1.0 if idx % 2 == 0 else 1.0
	WorldSim.register_house_decor(idx, 1, _add_visual_box(house, Vector3(ac_side * 4.28, floor_h + 1.15, 0.8), Vector3(0.36, 0.52, 0.72), Color(0.55, 0.58, 0.62), 0.52), roof_slab)

func _furnish_house_floor(house: Node3D, hid: int, fl: int, fy: float, accent_col: Color, support_slab: Node = null) -> void:
	# Spawn real physical buoyant/flammable RigidBody3D furniture props (Gravity Gun & Flood buoyant!)
	if fl == 0:
		_spawn_furniture(house, "sofa", Vector3(0.6, fy + 0.05, -1.75), accent_col, hid, fl)
		_spawn_furniture(house, "coffee_table", Vector3(0.6, fy + 0.05, -0.45), accent_col, hid, fl)
		var rug := _add_visual_box(house, Vector3(0.6, fy + 0.02, -0.85), Vector3(2.8, 0.03, 2.2), accent_col.lightened(0.28), 0.96)
		WorldSim.register_house_decor(hid, fl, rug, support_slab)
	elif fl == 1:
		var counter := _add_visual_box(house, Vector3(2.1, fy + 0.45, -2.25), Vector3(2.8, 0.90, 0.75), Color(0.84, 0.84, 0.82), 0.65)
		WorldSim.register_house_decor(hid, fl, counter, support_slab)
		_spawn_furniture(house, "dining_table", Vector3(1.4, fy + 0.05, 0.65), accent_col, hid, fl)
		var part := _add_destructible_wall(house, Vector3(-0.3, fy + 1.42, -0.5), Vector3(0.16, 2.84, 3.2), Color(0.90, 0.88, 0.84), hid, fl)
		part.is_load_bearing = false
		WorldSim.register_house_decor(hid, fl, part, support_slab)
	else:
		_spawn_furniture(house, "bed", Vector3(1.8, fy + 0.05, -1.35), accent_col, hid, fl)
		_spawn_furniture(house, "dresser", Vector3(3.35, fy + 0.05, 1.25), accent_col, hid, fl)

func _spawn_furniture(house: Node3D, kind: String, local_pos: Vector3, accent_col: Color, hid: int, fl: int) -> void:
	var prop: RigidBody3D = FurniturePropScript.new()
	prop.position = local_pos
	house.add_child(prop)
	prop.setup_furniture(kind, accent_col, hid, fl)

func _build_basketball_court(origin: Vector3) -> void:
	var court := Node3D.new()
	court.position = origin
	_nav_region.add_child(court)
	_add_static_box_mat(court, Vector3(0.0, 0.04, 0.0), Vector3(14.5, 0.08, 9.2), PBRMaterials.make_concrete(Color(0.22, 0.44, 0.66)))
	_add_visual_box(court, Vector3(-4.6, 0.088, 0.0), Vector3(3.4, 0.01, 3.2), Color(0.76, 0.24, 0.22), 0.82)
	_add_visual_box(court, Vector3(4.6, 0.088, 0.0), Vector3(3.4, 0.01, 3.2), Color(0.76, 0.24, 0.22), 0.82)
	_add_visual_box(court, Vector3(0.0, 0.088, 0.0), Vector3(0.12, 0.01, 9.0), Color(0.95, 0.95, 0.95), 0.82)
	for sx in [-6.8, 6.8]:
		_add_static_box_mat(court, Vector3(sx, 1.85, 0.0), Vector3(0.18, 3.7, 0.18), PBRMaterials.make_concrete(Color(0.28, 0.30, 0.34)))
		_add_visual_box(court, Vector3(sx - signf(sx) * 0.32, 3.25, 0.0), Vector3(0.10, 1.05, 1.65), Color(0.94, 0.95, 0.97), 0.42)

func _build_streetlamp(pos: Vector3) -> void:
	var lamp: StaticBody3D = DestructiblePropScript.new()
	lamp.position = pos
	_nav_region.add_child(lamp)
	lamp.setup_prop("lamp")

func _build_tropical_tree(pos: Vector3) -> void:
	var tree: StaticBody3D = DestructiblePropScript.new()
	tree.position = pos
	_nav_region.add_child(tree)
	tree.setup_prop("palm")

func _build_barangay_banderitas_and_wires(pole_xs: Array[float]) -> void:
	# Iconic Filipino Barangay Fiesta banderitas (colorful triangular bunting) & overhead power lines!
	var wire_mat := StandardMaterial3D.new()
	wire_mat.albedo_color = Color(0.08, 0.08, 0.09)
	wire_mat.roughness = 0.75
	var flag_colors := [
		Color(0.95, 0.22, 0.20),
		Color(0.98, 0.80, 0.10),
		Color(0.16, 0.56, 0.96),
		Color(0.18, 0.76, 0.36),
		Color(0.94, 0.34, 0.74),
	]
	var flag_mats: Array[StandardMaterial3D] = []
	for fc in flag_colors:
		var fm := StandardMaterial3D.new()
		fm.albedo_color = fc
		fm.roughness = 0.72
		fm.cull_mode = BaseMaterial3D.CULL_DISABLED
		flag_mats.append(fm)

	var rope_mat := StandardMaterial3D.new()
	rope_mat.albedo_color = Color(0.86, 0.85, 0.80)
	rope_mat.roughness = 0.85

	for i in range(pole_xs.size() - 1):
		var x0: float = pole_xs[i]
		var x1: float = pole_xs[i + 1]
		# 2 parallel catenary-drooping overhead power lines connecting the concrete utility poles
		var wire_segs := 8
		for z_off in [-0.24, 0.24]:
			for si in range(wire_segs):
				var t0: float = float(si) / float(wire_segs)
				var t1: float = float(si + 1) / float(wire_segs)
				var p0 := Vector3(lerpf(x0, x1, t0), 5.05 - sin(t0 * PI) * 0.28, 3.55 + z_off)
				var p1 := Vector3(lerpf(x0, x1, t1), 5.05 - sin(t1 * PI) * 0.28, 3.55 + z_off)
				_add_catenary_seg(p0, p1, 0.028, wire_mat)
		# Colorful drooping fiesta banderitas + nylon rope connecting their tops!
		var flags_count := 10
		for fi in range(flags_count):
			var t0: float = float(fi) / float(flags_count)
			var t1: float = float(fi + 1) / float(flags_count)
			var rp0 := Vector3(lerpf(x0, x1, t0), 5.14 - sin(t0 * PI) * 0.65, 3.55)
			var rp1 := Vector3(lerpf(x0, x1, t1), 5.14 - sin(t1 * PI) * 0.65, 3.55)
			_add_catenary_seg(rp0, rp1, 0.018, rope_mat)
			var t: float = (float(fi) + 0.5) / float(flags_count)
			var sag: float = sin(t * PI) * 0.65
			var fx: float = lerpf(x0, x1, t)
			var fy: float = 4.95 - sag
			var flag := MeshInstance3D.new()
			var pm := PrismMesh.new()
			pm.size = Vector3(0.34, 0.42, 0.025)
			flag.mesh = pm
			flag.material_override = flag_mats[(i * flags_count + fi) % flag_mats.size()]
			flag.position = Vector3(fx, fy, 3.55)
			flag.rotation_degrees = Vector3(0.0, 0.0, 180.0)
			add_child(flag)

func _add_catenary_seg(p0: Vector3, p1: Vector3, thick: float, mat: Material) -> void:
	var diff := p1 - p0
	var seg_len := diff.length()
	if seg_len < 0.01:
		return
	var m := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = Vector3(thick, thick, seg_len + 0.02)
	m.mesh = bm
	m.material_override = mat
	add_child(m)
	m.global_position = p0.lerp(p1, 0.5)
	m.look_at(p1, Vector3.UP)

func _add_destructible_wall(parent: Node3D, pos: Vector3, size: Vector3, color: Color, p_house_id: int = -1, p_floor: int = 0) -> DestructibleWall:
	var wall := DestructibleWall.new()
	wall.position = pos
	parent.add_child(wall)
	wall.setup_box(size, color, p_house_id, p_floor, true, false, false, true)
	return wall

func _add_destructible_slab(parent: Node3D, pos: Vector3, size: Vector3, color: Color, p_house_id: int, p_floor: int, p_is_roof: bool) -> DestructibleWall:
	var slab := DestructibleWall.new()
	slab.position = pos
	parent.add_child(slab)
	slab.setup_box(size, color, p_house_id, p_floor, false, not p_is_roof, p_is_roof, false)
	return slab

func _add_shatterable_window(parent: Node3D, pos: Vector3, size: Vector3) -> ShatterableWindow:
	var win := ShatterableWindow.new()
	win.position = pos
	parent.add_child(win)
	win.setup_window(size)
	return win

func _add_static_box_mat(parent: Node3D, pos: Vector3, size: Vector3, mat: Material) -> void:
	var body := StaticBody3D.new()
	body.position = pos
	body.collision_layer = 1
	body.collision_mask = 1 | 2
	var mesh := MeshInstance3D.new()
	var box := BoxMesh.new()
	box.size = size
	mesh.mesh = box
	mesh.material_override = mat
	body.add_child(mesh)
	var col := CollisionShape3D.new()
	var shape := BoxShape3D.new()
	shape.size = size
	col.shape = shape
	body.add_child(col)
	parent.add_child(body)

func _add_visual_box(parent: Node3D, pos: Vector3, size: Vector3, color: Color, roughness: float) -> MeshInstance3D:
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
	return mesh

func _spawn_fighters() -> void:
	var configs := [
		{ "name": "Vanguard (You)", "player": true, "pos": Vector3(0.0, 0.2, 11.2), "col": Color(0.98, 0.80, 0.08) },
		{ "name": "Apex", "player": false, "pos": Vector3(-16.5, 0.2, 0.2), "col": Color(0.13, 0.83, 0.93) },
		{ "name": "Viper", "player": false, "pos": Vector3(5.5, 0.2, 0.2), "col": Color(0.96, 0.25, 0.37) },
		{ "name": "Nova", "player": false, "pos": Vector3(16.5, 0.2, 10.5), "col": Color(0.20, 0.83, 0.60) },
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

	# Dynamic tactical crosshair + target-hover color + CoD-style X hitmarker
	_crosshair_hud = CrosshairHUDScript.new()
	canvas.add_child(_crosshair_hud)

	var panel := PanelContainer.new()
	panel.position = Vector2(20, 20)
	panel.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var style := StyleBoxFlat.new()
	style.bg_color = Color(0.05, 0.07, 0.11, 0.76)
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
	_hud_mode.text = "MODE: %s  ([M] Toggle)" % WorldSim.get_mode_label()
	vbox.add_child(_hud_mode)

	_hud_hp = Label.new()
	_hud_hp.text = "HP: 100 / 100  |  Kills: 0  |  FPS: 60"
	vbox.add_child(_hud_hp)

	_hud_weapon = Label.new()
	_hud_weapon.text = "WEAPON: ASSAULT RIFLE   ([1] Fists | [2] Rifle | [3] RPG | [4] Water | [5] Flamer | [G] Grenade)"
	_hud_weapon.modulate = Color(0.55, 0.90, 1.0)
	vbox.add_child(_hud_weapon)

	_hud_controls = Label.new()
	_hud_controls.text = "WASD Move | Shift+C Slide | Space Jump/Vault | E Door/Jeepney | F1 Tornado | F2 Quake | F3 Flood | N Auto"
	_hud_controls.modulate = Color(0.76, 0.82, 0.90)
	vbox.add_child(_hud_controls)

	_hud_feed = Label.new()
	_hud_feed.text = "Shoot Red LPG Tanks or fire RPG-7 [3] to breach house walls!"
	_hud_feed.modulate = Color(0.98, 0.82, 0.32)
	vbox.add_child(_hud_feed)

func _process(_delta: float) -> void:
	if _player != null and is_instance_valid(_player):
		if _crosshair_hud != null:
			_crosshair_hud.visible = not WorldSim.is_sandbox()
			_crosshair_hud.set_aim_state(_player.is_hovering_enemy, _player.is_aiming_ads)
		if _hud_hp != null:
			if WorldSim.is_sandbox():
				_hud_hp.text = "SANDBOX GOD CAMERA  |  Fighters: %d  |  Fires: %d  |  FPS: %d" % [
					WorldSim.fighters.size(),
					get_tree().get_nodes_in_group("fire_hazards").size(),
					Engine.get_frames_per_second()
				]
			else:
				_hud_hp.text = "HP: %d / %d  |  Kills: %d  |  FPS: %d" % [
					int(round(_player.hp)),
					int(round(_player.max_hp)),
					int(WorldSim.scores.get(_player.fighter_name, 0)),
					Engine.get_frames_per_second()
				]
		if _hud_weapon != null:
			if WorldSim.is_sandbox() and _sandbox_ctrl != null:
				_hud_weapon.text = "SANDBOX TOOL: %s   ([1] Fire | [2] Water | [3] C4 | [4] LPG | [5] Spawn Bot | [6] Meteor)" % _sandbox_ctrl.get_tool_label()
			else:
				var veh_tag := " [DRIVING JEEPNEY]" if _player.driving_vehicle != null else ""
				var burn_tag := " [BURNING!]" if _player.burn_timer > 0.0 else ""
				_hud_weapon.text = "WEAPON: %s%s%s   ([1] Fists | [2] Rifle | [3] RPG | [4] Water | [5] Flamer | [6] GravGun | [F] Grapple)" % [_player.get_weapon_label(), veh_tag, burn_tag]

func _sync_mode_ui() -> void:
	var is_sb := WorldSim.is_sandbox()
	if _sandbox_ctrl != null:
		_sandbox_ctrl.set_sandbox_active(is_sb)
	if _player != null and is_instance_valid(_player):
		_player.set_player_camera_active(not is_sb)
	if _hud_mode != null:
		_hud_mode.text = "MODE: %s  ([M] Switch: Deathmatch / Melee / Sandbox)" % WorldSim.get_mode_label()
	if _hud_controls != null:
		if is_sb:
			_hud_controls.text = "LMB Tool | RMB-Drag Look | WASD+Q/E Fly | V Cutaway | P AI Combat | R Reset | F1-F3 Disasters"
		else:
			_hud_controls.text = "WASD Move | Shift+C Slide | Space Vault | E Door/Jeepney | V Cutaway | F1-F3 Disasters | N Auto"

func _on_sandbox_tool_changed(label: String) -> void:
	if _hud_weapon != null and WorldSim.is_sandbox():
		_hud_weapon.text = "SANDBOX TOOL: %s   ([1] Fire | [2] Water | [3] C4 | [4] LPG | [5] Spawn Bot | [6] Meteor)" % label

func _on_disaster_status(msg: String) -> void:
	if _hud_feed != null:
		_hud_feed.text = msg

func _on_player_hit(was_kill: bool) -> void:
	if _crosshair_hud != null:
		_crosshair_hud.trigger_hitmarker(was_kill)

func _on_mode_changed(_new_mode: int) -> void:
	_sync_mode_ui()

func _on_kill_recorded(killer_name: String, victim_name: String, weapon: String) -> void:
	if _hud_feed != null:
		_hud_feed.text = "%s eliminated %s (%s)" % [killer_name, victim_name, weapon]

func _on_building_collapsed(house_id: int, floor_index: int) -> void:
	if _hud_feed != null:
		_hud_feed.text = "HOUSE %d STRUCTURAL COLLAPSE! (Floor %d load-bearing failure!)" % [house_id + 1, floor_index + 1]
