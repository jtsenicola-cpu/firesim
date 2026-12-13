extends Node3D
## Builds the full Barangay San Isidro arena in Godot 4 Forward+:
## - Procedural PBR grass, cracked asphalt, sidewalks, crosswalks, basketball court, trees, streetlamps
## - 4 distinct 2-story destructible Barangay houses (shatterable windows, stairs, awnings, AC units, downspouts)
## - Shootable explosive Red LPG tanks + CHB street cover
## - Baked 3D NavMesh + 1 playable player fighter + 3 NavMesh AI fighters + crosshair/hitmarker HUD

const CrosshairHUDScript := preload("res://scripts/world/crosshair_hud.gd")
const MinimapHUDScript := preload("res://scripts/world/minimap_hud.gd")
const ScoreboardHUDScript := preload("res://scripts/world/scoreboard_hud.gd")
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
const WeaponPickupScript := preload("res://scripts/world/weapon_pickup.gd")
const LiquidGlassShader := preload("res://shaders/liquid_glass.gdshader")
const GrassTuftShader := preload("res://shaders/grass_tuft.gdshader")

var _nav_region: NavigationRegion3D = null
var _disaster_mgr: Node3D = null
var _sandbox_ctrl: Node3D = null
var _player: FighterController = null
var _hud_hp: Label = null
var _hud_mode: Label = null
var _hud_weapon: Label = null
var _visual_mat_cache: Dictionary = {}
var _building_pads: Array[Rect2] = [] ## World XZ footprints of all building foundations (prevents grass/bushes clipping!)
var _world_env: Environment = null
var _sun_light: DirectionalLight3D = null
var _grass_mmi: MultiMeshInstance3D = null
var _gfx_preset: int = 1 ## 2 = ULTRA (SSAO), 1 = HIGH (Default 60+ FPS), 0 = LOW (MAX FPS)
var _hud_controls: Label = null
var _hud_feed: Label = null
var _hud_score_pill: PanelContainer = null
var _hud_blue_score: Label = null
var _hud_red_score: Label = null
var _hud_ammo_card: PanelContainer = null
var _hud_ammo_weapon: Label = null
var _hud_ammo_count: Label = null
var _hud_hp_bar_fill: ColorRect = null
var _hud_ammo_glass_mat: ShaderMaterial = null
var _feed_lines: Array[String] = []
var _crosshair_hud: Control = null
var _cutaway_enabled: bool = false
var _front_facade_nodes: Array[Node3D] = []
const BLDG_SCALE: float = 1.5
var _bldg_scale: float = 1.0

func _ready() -> void:
	# Default to 5v5 Team Deathmatch with opposite-end bases & tactical squad roles!
	WorldSim.set_mode(WorldSim.GameMode.TDM)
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
		_player.damage_taken.connect(_on_player_damaged)
		_player.combat_callout.connect(_on_player_callout)
		_player.directional_hit.connect(_on_player_dir_hit)
		_player.shell_shocked.connect(_on_player_shell_shocked)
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
	var test_village: bool = OS.get_cmdline_user_args().has("--test-village")
	var test_tdm: bool = OS.get_cmdline_user_args().has("--test-tdm")
	if out_path == "":
		return
	for _i in range(10):
		await get_tree().process_frame
	if test_tdm:
		WorldSim.set_mode(WorldSim.GameMode.TDM)
		for _s in range(24):
			await get_tree().process_frame
	elif test_village:
		WorldSim.set_mode(WorldSim.GameMode.SANDBOX)
		for _s in range(12):
			await get_tree().process_frame
	elif test_flames_closeup:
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
	env.ssao_enabled = false
	env.ssao_radius = 1.35
	env.ssao_intensity = 1.35
	env.ssil_enabled = false
	env.ssr_enabled = false
	env.glow_enabled = true
	env.glow_bloom = 0.16
	env.glow_intensity = 0.72
	env.glow_hdr_threshold = 1.08
	env.adjustment_enabled = true
	env.adjustment_brightness = 1.01
	env.adjustment_contrast = 1.12
	env.adjustment_saturation = 1.15
	env.fog_enabled = true
	env.fog_light_color = Color(0.84, 0.80, 0.82)
	env.fog_sun_scatter = 0.42
	env.fog_density = 0.0020
	env.fog_aerial_perspective = 0.55
	env.fog_sky_affect = 0.28

	var world_env := WorldEnvironment.new()
	world_env.name = "WorldEnvironment"
	world_env.environment = env
	_world_env = env
	add_child(world_env)

	var sun := DirectionalLight3D.new()
	sun.name = "SunLight"
	sun.light_color = Color(1.0, 0.88, 0.70)
	sun.light_energy = 1.52
	sun.shadow_enabled = true
	sun.directional_shadow_mode = DirectionalLight3D.SHADOW_PARALLEL_2_SPLITS
	sun.directional_shadow_max_distance = 145.0
	sun.directional_shadow_fade_start = 0.80
	sun.rotation_degrees = Vector3(-24.0, 38.0, 0.0)
	_sun_light = sun
	add_child(sun)
	_build_horizon_mountains_and_clouds()

func _build_horizon_mountains_and_clouds() -> void:
	# 1. 360-degree Distant Philippine Mountain & Volcano Silhouette Ring (eliminates empty flat horizon!)
	var horizon := Node3D.new()
	horizon.name = "DistantHorizon"
	add_child(horizon)

	var near_ridge_mat := StandardMaterial3D.new()
	near_ridge_mat.albedo_color = Color(0.24, 0.34, 0.28)
	near_ridge_mat.roughness = 0.96
	var far_ridge_mat := StandardMaterial3D.new()
	far_ridge_mat.albedo_color = Color(0.32, 0.38, 0.46)
	far_ridge_mat.roughness = 0.98

	for i in range(28):
		var ang := float(i) * (TAU / 28.0) + sin(float(i) * 2.1) * 0.08
		var is_far := (i % 2 == 1)
		var dist := 305.0 if is_far else 235.0
		var is_volcano := (i == 5)
		var h := 88.0 if is_volcano else (54.0 + sin(float(i) * 1.7) * 20.0 if is_far else 30.0 + cos(float(i) * 2.3) * 12.0)
		var rad := 78.0 if is_volcano else (64.0 + float(i % 3) * 16.0)
		var m := MeshInstance3D.new()
		var cone := CylinderMesh.new()
		cone.top_radius = 6.5 if is_volcano else randf_range(4.0, 14.0)
		cone.bottom_radius = rad
		cone.height = h
		cone.radial_segments = 7
		cone.rings = 1
		m.mesh = cone
		m.material_override = far_ridge_mat if (is_far or is_volcano) else near_ridge_mat
		m.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		m.position = Vector3(cos(ang) * dist, h * 0.42 - 4.0, sin(ang) * dist)
		m.rotation_degrees.y = float(i) * 37.0
		horizon.add_child(m)

	# 2. Sunlit Tropical Cumulus Cloud Layer floating high over the valley
	var cloud_mat := StandardMaterial3D.new()
	cloud_mat.albedo_color = Color(0.98, 0.94, 0.88, 0.78)
	cloud_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	cloud_mat.roughness = 0.95
	cloud_mat.shading_mode = BaseMaterial3D.SHADING_MODE_PER_VERTEX
	for ci in range(16):
		var cang := float(ci) * (TAU / 16.0)
		var cdist := 115.0 + float(ci % 3) * 58.0
		var cy := 66.0 + float(ci % 4) * 9.0
		var cluster := Node3D.new()
		cluster.position = Vector3(cos(cang) * cdist, cy, sin(cang) * cdist)
		cluster.rotation_degrees.y = float(ci) * 41.0
		horizon.add_child(cluster)
		for p_off in [Vector3(0.0, 0.0, 0.0), Vector3(11.0, -1.5, 3.0), Vector3(-10.5, -1.2, -2.5), Vector3(4.0, 2.8, -3.0)]:
			var puff := MeshInstance3D.new()
			var sm := SphereMesh.new()
			sm.radius = 12.0 if p_off == Vector3.ZERO else 8.8
			sm.height = sm.radius * 0.72
			sm.radial_segments = 8
			sm.rings = 5
			puff.mesh = sm
			puff.position = p_off
			puff.material_override = cloud_mat
			puff.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
			cluster.add_child(puff)

	# 3. Sunlit Floating Atmospheric Dust Motes across the central Barangay
	var motes := GPUParticles3D.new()
	motes.name = "AtmosphericDustMotes"
	motes.amount = 45
	motes.lifetime = 8.0
	motes.preprocess = 4.0
	var mp := ParticleProcessMaterial.new()
	mp.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_BOX
	mp.emission_box_extents = Vector3(70.0, 7.0, 55.0)
	mp.gravity = Vector3(0.18, 0.04, 0.08)
	mp.initial_velocity_min = 0.15
	mp.initial_velocity_max = 0.45
	mp.scale_min = 0.05
	mp.scale_max = 0.11
	var mg := Gradient.new()
	mg.add_point(0.0, Color(1.0, 0.94, 0.78, 0.0))
	mg.add_point(0.3, Color(1.0, 0.94, 0.78, 0.45))
	mg.add_point(0.75, Color(1.0, 0.92, 0.76, 0.35))
	mg.add_point(1.0, Color(1.0, 0.90, 0.72, 0.0))
	var mgt := GradientTexture1D.new()
	mgt.gradient = mg
	mp.color_ramp = mgt
	motes.process_material = mp
	var mq := QuadMesh.new()
	mq.size = Vector2(0.16, 0.16)
	var mmat := StandardMaterial3D.new()
	mmat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mmat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mmat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	mmat.billboard_mode = BaseMaterial3D.BILLBOARD_PARTICLES
	mmat.vertex_color_use_as_albedo = true
	mmat.albedo_texture = WorldSim.get_soft_puff_texture()
	mq.material = mmat
	motes.draw_pass_1 = mq
	motes.position = Vector3(0.0, 5.5, 0.0)
	add_child(motes)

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

	# GPU-Instanced Yellow center dashes & zebra crosswalks (2 MultiMesh draw calls instead of ~125 nodes!)
	var dash_xforms: Array[Transform3D] = []
	for i in range(-30, 31):
		var dx := float(i) * 4.5
		if absf(dx) > 5.8 and absf(absf(dx) - 68.0) > 5.0:
			dash_xforms.append(Transform3D(Basis.IDENTITY, Vector3(dx, 0.048, 9.5)))
			if absf(dx) <= 115.0:
				dash_xforms.append(Transform3D(Basis.IDENTITY, Vector3(dx, 0.048, -52.0)))
	for j in range(-22, 23):
		var dz := float(j) * 4.6
		if (dz < 3.5 or dz > 15.5) and (dz < -57.0 or dz > -47.0):
			dash_xforms.append(Transform3D(Basis(Vector3.UP, PI * 0.5), Vector3(0.0, 0.048, dz)))
	var dash_mat := StandardMaterial3D.new()
	dash_mat.albedo_color = Color(0.95, 0.80, 0.12)
	dash_mat.roughness = 0.78
	_spawn_box_multimesh(_nav_region, "RoadDashesMMI", Vector3(2.2, 0.01, 0.16), dash_mat, dash_xforms)

	var zebra_xforms: Array[Transform3D] = []
	for cx in [-42.0, -7.2, 7.2, 42.0]:
		for bi in range(6):
			zebra_xforms.append(Transform3D(Basis.IDENTITY, Vector3(cx, 0.052, 6.2 + bi * 1.3)))
	for cz in [2.6, 16.4]:
		for bi in range(6):
			zebra_xforms.append(Transform3D(Basis(Vector3.UP, PI * 0.5), Vector3(-3.2 + bi * 1.28, 0.052, cz)))
	var zebra_mat := StandardMaterial3D.new()
	zebra_mat.albedo_color = Color(0.88, 0.90, 0.92)
	zebra_mat.roughness = 0.88
	_spawn_box_multimesh(_nav_region, "CrosswalkStripesMMI", Vector3(2.4, 0.01, 0.48), zebra_mat, zebra_xforms)

	# =========================================================================
	# 22 FURNISHED DESTRUCTIBLE BUILDINGS AT 1.5x HUMAN-PROPORTIONAL SCALE!
	# =========================================================================
	_bldg_scale = BLDG_SCALE

	# Type A: 6 Three-Story Barangay Rowhouses (12.6m x 9.0m, 13.5m tall!)
	var rowhouse_specs := [
		{ "pos": Vector3(-48.0, 0.0, -3.8),  "wall": Color(0.86, 0.80, 0.66), "roof": Color(0.18, 0.30, 0.52), "hid": 0 },
		{ "pos": Vector3(-31.5, 0.0, -3.8),  "wall": Color(0.88, 0.76, 0.68), "roof": Color(0.54, 0.22, 0.18), "hid": 1 },
		{ "pos": Vector3(22.0, 0.0, -3.8),   "wall": Color(0.74, 0.84, 0.78), "roof": Color(0.16, 0.42, 0.38), "hid": 2 },
		{ "pos": Vector3(38.5, 0.0, -3.8),   "wall": Color(0.82, 0.78, 0.72), "roof": Color(0.32, 0.28, 0.44), "hid": 3 },
		{ "pos": Vector3(-104.0, 0.0, -3.8), "wall": Color(0.84, 0.82, 0.72), "roof": Color(0.22, 0.36, 0.50), "hid": 9 },
		{ "pos": Vector3(104.0, 0.0, -3.8),  "wall": Color(0.90, 0.80, 0.70), "roof": Color(0.50, 0.24, 0.20), "hid": 11 },
		{ "pos": Vector3(-24.0, 0.0, -66.0), "wall": Color(0.78, 0.86, 0.80), "roof": Color(0.18, 0.40, 0.36), "hid": 15 },
	]
	for hs in rowhouse_specs:
		_build_barangay_house(hs["pos"], hs["wall"], hs["roof"], int(hs["hid"]))

	# Type B: 6 Sari-Sari Corner Stores & Carenderias (11.4m x 8.7m, striped awnings!)
	_build_sari_sari_store(Vector3(-14.5, 0.0, -3.8),  Color(0.94, 0.84, 0.54), Color(0.62, 0.20, 0.16), Color(0.86, 0.18, 0.16), 4, 0.0)
	_build_sari_sari_store(Vector3(54.5, 0.0, -3.8),   Color(0.72, 0.88, 0.86), Color(0.16, 0.38, 0.56), Color(0.14, 0.46, 0.82), 5, 0.0)
	_build_sari_sari_store(Vector3(14.5, 0.0, -18.5),  Color(0.92, 0.84, 0.64), Color(0.48, 0.26, 0.18), Color(0.18, 0.62, 0.36), 6, -90.0)
	_build_sari_sari_store(Vector3(-15.5, 0.0, 23.5),  Color(0.92, 0.76, 0.64), Color(0.52, 0.28, 0.16), Color(0.92, 0.58, 0.12), 19, 180.0)
	_build_sari_sari_store(Vector3(-44.0, 0.0, -66.0), Color(0.94, 0.82, 0.58), Color(0.58, 0.22, 0.18), Color(0.84, 0.20, 0.20), 16, 0.0)
	_build_sari_sari_store(Vector3(44.0, 0.0, -66.0),  Color(0.76, 0.86, 0.90), Color(0.18, 0.34, 0.54), Color(0.18, 0.48, 0.84), 18, 0.0)

	# Type C: 2 Grand 2-Story Barangay Halls / Civic Centers (18.6m x 13.8m, pillared colonnades!)
	_build_barangay_hall(Vector3(-24.0, 0.0, -30.5), Color(0.92, 0.90, 0.84), Color(0.14, 0.28, 0.54), 7, 0.0)
	_build_barangay_hall(Vector3(28.0, 0.0, -30.5),  Color(0.88, 0.90, 0.86), Color(0.16, 0.42, 0.34), 12, 0.0)

	# Type D: 7 Rural Concrete Bungalow Villas (15.9m x 11.4m, veranda porches & carports!)
	_build_bungalow_villa(Vector3(-84.0, 0.0, -4.5),  Color(0.78, 0.84, 0.74), Color(0.18, 0.40, 0.26), 8, 0.0)
	_build_bungalow_villa(Vector3(84.0, 0.0, -4.5),   Color(0.90, 0.85, 0.76), Color(0.58, 0.26, 0.18), 10, 0.0)
	_build_bungalow_villa(Vector3(-48.0, 0.0, -28.0), Color(0.86, 0.82, 0.74), Color(0.46, 0.24, 0.20), 13, 0.0)
	_build_bungalow_villa(Vector3(52.0, 0.0, -28.0),  Color(0.84, 0.88, 0.82), Color(0.20, 0.38, 0.50), 14, 0.0)
	_build_bungalow_villa(Vector3(24.0, 0.0, -66.0),  Color(0.90, 0.84, 0.74), Color(0.54, 0.24, 0.18), 17, 0.0)
	_build_bungalow_villa(Vector3(19.0, 0.0, 24.5),   Color(0.88, 0.82, 0.70), Color(0.24, 0.36, 0.52), 20, 180.0)
	_build_bungalow_villa(Vector3(41.0, 0.0, 24.5),   Color(0.88, 0.78, 0.76), Color(0.48, 0.20, 0.26), 21, 180.0)

	# Type E: 5 All-Wood Traditional Filipino Timber Houses (100% flammable hardwood — can burn completely down!)
	_build_wooden_house(Vector3(-34.0, 0.0, 22.0), Color(0.58, 0.38, 0.22), Color(0.42, 0.28, 0.16), 22, 180.0)
	_build_wooden_house(Vector3(3.0, 0.0, 24.0),   Color(0.54, 0.34, 0.19), Color(0.38, 0.24, 0.14), 23, 180.0)
	_build_wooden_house(Vector3(-64.0, 0.0, -28.0),Color(0.62, 0.42, 0.24), Color(0.44, 0.28, 0.16), 24, 90.0)
	_build_wooden_house(Vector3(68.0, 0.0, -28.0), Color(0.52, 0.33, 0.18), Color(0.36, 0.23, 0.14), 25, -90.0)
	_build_wooden_house(Vector3(0.0, 0.0, -66.0),  Color(0.60, 0.40, 0.22), Color(0.40, 0.26, 0.15), 26, 0.0)

	_bldg_scale = 1.0

	# Barangay Basketball Court in the South-West Village Plaza (right beside the Carenderia!)
	_build_basketball_court(Vector3(-41.0, 0.0, 29.0))

	# Extended Streetlamps, Fiesta Banderitas & Catenary Power Lines along the entire boulevard!
	var pole_xs_west: Array[float] = [-96.0, -80.0, -58.0, -42.0, -26.0, -8.0]
	var pole_xs_east: Array[float] = [8.0, 26.0, 42.0, 58.0, 80.0, 96.0]
	for lx in pole_xs_west:
		_build_streetlamp(Vector3(lx, 0.10, 4.2))
	for lx in pole_xs_east:
		_build_streetlamp(Vector3(lx, 0.10, 4.2))
	_build_barangay_banderitas_and_wires(pole_xs_west)
	_build_barangay_banderitas_and_wires(pole_xs_east)
	_build_barangay_banderitas_and_wires([-8.0, 8.0])

	# 34 Swaying Destructible Coconut Palm Trees scattered across the entire 340m Barangay Town!
	for tpos in [
		Vector3(-116.0, 0.0, 1.0), Vector3(-112.0, 0.0, 20.0), Vector3(-94.0, 0.0, 20.0),
		Vector3(-76.0, 0.0, 20.0), Vector3(-76.0, 0.0, -18.0), Vector3(-58.0, 0.0, 20.0),
		Vector3(-58.0, 0.0, -16.0), Vector3(-36.0, 0.0, -15.5), Vector3(-26.0, 0.0, 22.0),
		Vector3(-8.5, 0.0, -16.0), Vector3(-8.5, 0.0, 36.0), Vector3(-8.5, 0.0, -44.0),
		Vector3(9.5, 0.0, 36.0), Vector3(9.5, 0.0, -44.0), Vector3(30.0, 0.0, -15.5),
		Vector3(54.0, 0.0, 22.0), Vector3(76.0, 0.0, 20.0), Vector3(76.0, 0.0, -18.0),
		Vector3(94.0, 0.0, 20.0), Vector3(114.0, 0.0, 1.0), Vector3(112.0, 0.0, 20.0),
		Vector3(-56.0, 0.0, -42.0), Vector3(-36.0, 0.0, -44.0), Vector3(36.0, 0.0, -44.0),
		Vector3(56.0, 0.0, -42.0), Vector3(-58.0, 0.0, -78.0), Vector3(-12.0, 0.0, -78.0),
		Vector3(12.0, 0.0, -78.0), Vector3(58.0, 0.0, -78.0), Vector3(-54.0, 0.0, 38.0),
		Vector3(-24.0, 0.0, 42.0), Vector3(24.0, 0.0, 42.0), Vector3(54.0, 0.0, 38.0),
		Vector3(-92.0, 0.0, -26.0),
	]:
		_build_tropical_tree(tpos)

	# Street-Level Filipino Barangay Dressing: Motorized Tricycles, Street-Food Carts & Tropical Bushes!
	for tri in [
		{ "pos": Vector3(-19.5, 0.1, 3.2), "yaw": 12.0, "col": Color(0.14, 0.46, 0.84) },
		{ "pos": Vector3(19.5, 0.1, 3.2),  "yaw": -15.0,"col": Color(0.86, 0.22, 0.20) },
		{ "pos": Vector3(-52.0, 0.1, 15.2),"yaw": 175.0,"col": Color(0.18, 0.62, 0.34) },
		{ "pos": Vector3(48.0, 0.1, 15.2), "yaw": 185.0,"col": Color(0.92, 0.64, 0.14) },
		{ "pos": Vector3(-12.0, 0.1, -46.5),"yaw": 8.0, "col": Color(0.54, 0.24, 0.72) },
		{ "pos": Vector3(14.0, 0.1, -46.5),"yaw": -10.0,"col": Color(0.16, 0.56, 0.64) },
	]:
		_build_street_tricycle(tri["pos"], float(tri["yaw"]), tri["col"])

	for cart in [
		{ "pos": Vector3(-10.5, 0.1, 3.0),  "col": Color(0.94, 0.28, 0.20) },
		{ "pos": Vector3(12.0, 0.1, 3.0),   "col": Color(0.16, 0.62, 0.94) },
		{ "pos": Vector3(-32.0, 0.1, 21.5), "col": Color(0.96, 0.76, 0.14) },
		{ "pos": Vector3(26.0, 0.1, 16.0),  "col": Color(0.20, 0.72, 0.38) },
		{ "pos": Vector3(-28.0, 0.1, -46.5),"col": Color(0.92, 0.38, 0.62) },
		{ "pos": Vector3(28.0, 0.1, -46.5), "col": Color(0.96, 0.54, 0.16) },
	]:
		_build_food_cart(cart["pos"], cart["col"])

	for bpos in [
		Vector3(-96.0, 0.0, 26.0), Vector3(-78.0, 0.0, 24.0), Vector3(-56.0, 0.0, 22.0),
		Vector3(-28.0, 0.0, 17.0), Vector3(-8.0, 0.0, 20.0),  Vector3(8.0, 0.0, 20.0),
		Vector3(32.0, 0.0, 17.0),  Vector3(56.0, 0.0, 22.0),  Vector3(78.0, 0.0, 24.0),
		Vector3(-42.0, 0.0, -14.0), Vector3(-14.0, 0.0, -14.0), Vector3(14.0, 0.0, -14.0),
		Vector3(42.0, 0.0, -14.0), Vector3(-36.0, 0.0, -58.0), Vector3(36.0, 0.0, -58.0),
		Vector3(96.0, 0.0, -50.0), Vector3(78.0, 0.0, -48.0), Vector3(-88.0, 0.0, 34.0),
	]:
		_build_bush_cluster(bpos)

	# Glossy rain puddles reflecting the golden sky along the asphalt roads & intersections!
	for pspec in [
		{ "pos": Vector3(-52.0, 0.058, 9.2),  "sz": Vector2(4.2, 2.6) },
		{ "pos": Vector3(-18.0, 0.058, 10.4), "sz": Vector2(5.0, 2.8) },
		{ "pos": Vector3(2.5,   0.058, 8.8),  "sz": Vector2(4.6, 3.2) },
		{ "pos": Vector3(26.0,  0.058, 10.2), "sz": Vector2(4.4, 2.5) },
		{ "pos": Vector3(62.0,  0.058, 9.5),  "sz": Vector2(4.8, 2.8) },
		{ "pos": Vector3(-68.0, 0.058, -14.0),"sz": Vector2(3.4, 4.6) },
		{ "pos": Vector3(68.0,  0.058, -18.0),"sz": Vector2(3.6, 4.4) },
		{ "pos": Vector3(-22.0, 0.058, -52.0),"sz": Vector2(4.5, 2.4) },
		{ "pos": Vector3(24.0,  0.058, -52.0),"sz": Vector2(4.2, 2.6) },
		{ "pos": Vector3(0.0,   0.058, -28.0),"sz": Vector2(3.8, 4.2) },
	]:
		_build_road_puddle(pspec["pos"], pspec["sz"])

	# GPU-instanced 3D swaying tropical grass tufts (single MultiMesh draw call!) + Boulevard curbs, drains & street clutter!
	_build_instanced_grass_tufts()
	_build_boulevard_curbs_and_clutter()

	# 10 Destructible CHB tactical cover walls around the town streets & intersections
	for chb_pos in [
		Vector3(-42.0, 0.65, 13.6), Vector3(-16.5, 0.65, 13.6),
		Vector3(16.5, 0.65, 13.6),  Vector3(42.0, 0.65, 13.6),
		Vector3(-80.0, 0.65, 13.6), Vector3(80.0, 0.65, 13.6),
		Vector3(-3.8, 0.65, -16.0), Vector3(3.8, 0.65, 28.0),
		Vector3(-32.0, 0.65, -48.0), Vector3(32.0, 0.65, -48.0),
	]:
		_add_destructible_wall(_nav_region, chb_pos, Vector3(3.2, 1.35, 0.28), Color(0.56, 0.56, 0.54))

	# 16 Shootable Explosive Red LPG Tanks spread across stores, houses, alleys & plazas!
	for lpg_pos in [
		Vector3(-56.0, 0.10, 3.0), Vector3(-39.5, 0.10, 3.0),
		Vector3(-22.5, 0.10, 3.0), Vector3(-8.5, 0.10, 3.0),
		Vector3(14.0, 0.10, 3.0),  Vector3(30.5, 0.10, 3.0),
		Vector3(47.0, 0.10, 3.0),  Vector3(75.0, 0.10, 3.0),
		Vector3(-75.0, 0.10, 3.0), Vector3(-23.0, 0.10, 15.8),
		Vector3(11.0, 0.10, 15.8), Vector3(31.0, 0.10, 15.8),
		Vector3(-12.0, 0.10, -23.0), Vector3(12.0, 0.10, -23.0),
		Vector3(-34.0, 0.10, -58.0), Vector3(34.0, 0.10, -58.0),
	]:
		var lpg := ExplosiveProp.new()
		lpg.position = lpg_pos
		add_child(lpg)

	# 2 Contested Central Plaza Sniper Watchtowers (removed outer spawn-side towers for cleaner base exits!)
	_build_sniper_perch(Vector3(-9.5, 0.0, -25.0), 0.0)
	_build_sniper_perch(Vector3(10.5, 0.0, -25.0), 0.0)

	# 18 Scattered Weapon Pickups across the 340m town (everyone spawns with Fists only!)
	var loot_table := [
		# Near SW Blue Base & NE Red Base (quick initial rifles, RPGs & base Snipers!)
		{ "pos": Vector3(-94.0, 0.1, 36.0),  "slot": 1, "label": "Assault Rifle", "col": Color(0.95, 0.80, 0.18) },
		{ "pos": Vector3(-102.0, 0.1, 30.0), "slot": 6, "label": "Sniper Rifle",  "col": Color(0.26, 0.95, 0.56) },
		{ "pos": Vector3(-86.0, 0.1, 28.0),  "slot": 1, "label": "Assault Rifle", "col": Color(0.95, 0.80, 0.18) },
		{ "pos": Vector3(-82.0, 0.1, 42.0),  "slot": 2, "label": "RPG-7",         "col": Color(0.96, 0.34, 0.14) },
		{ "pos": Vector3(94.0, 0.1, -60.0),  "slot": 1, "label": "Assault Rifle", "col": Color(0.95, 0.80, 0.18) },
		{ "pos": Vector3(102.0, 0.1, -54.0), "slot": 6, "label": "Sniper Rifle",  "col": Color(0.26, 0.95, 0.56) },
		{ "pos": Vector3(86.0, 0.1, -52.0),  "slot": 1, "label": "Assault Rifle", "col": Color(0.95, 0.80, 0.18) },
		{ "pos": Vector3(82.0, 0.1, -66.0),  "slot": 2, "label": "RPG-7",         "col": Color(0.96, 0.34, 0.14) },
		# Central Boulevard, Stores, Alleys & Civic Plaza
		{ "pos": Vector3(-38.0, 0.1, 12.0),  "slot": 1, "label": "Assault Rifle", "col": Color(0.95, 0.80, 0.18) },
		{ "pos": Vector3(38.0, 0.1, 12.0),   "slot": 1, "label": "Assault Rifle", "col": Color(0.95, 0.80, 0.18) },
		{ "pos": Vector3(-14.5, 0.1, 2.2),   "slot": 4, "label": "Flamethrower",  "col": Color(1.0, 0.45, 0.08) },
		{ "pos": Vector3(14.5, 0.1, 2.2),    "slot": 3, "label": "Water Cannon",  "col": Color(0.18, 0.78, 1.0) },
		{ "pos": Vector3(0.0, 0.1, -12.0),   "slot": 5, "label": "Gravity Gun",   "col": Color(0.24, 0.94, 1.0) },
		{ "pos": Vector3(-24.0, 0.1, -20.5), "slot": 6, "label": "Sniper Rifle",  "col": Color(0.26, 0.95, 0.56) },
		{ "pos": Vector3(28.0, 0.1, -20.5),  "slot": 6, "label": "Sniper Rifle",  "col": Color(0.26, 0.95, 0.56) },
		{ "pos": Vector3(-41.0, 0.1, 29.0),  "slot": 2, "label": "RPG-7",         "col": Color(0.96, 0.34, 0.14) },
		{ "pos": Vector3(28.0, 0.1, 18.0),   "slot": 4, "label": "Flamethrower",  "col": Color(1.0, 0.45, 0.08) },
		# North Market Street flanking loot!
		{ "pos": Vector3(-34.0, 0.1, -52.0), "slot": 1, "label": "Assault Rifle", "col": Color(0.95, 0.80, 0.18) },
		{ "pos": Vector3(0.0, 0.1, -52.0),   "slot": 6, "label": "Sniper Rifle",  "col": Color(0.26, 0.95, 0.56) },
		{ "pos": Vector3(34.0, 0.1, -52.0),  "slot": 2, "label": "RPG-7",         "col": Color(0.96, 0.34, 0.14) },
	]
	for lt in loot_table:
		var wp: Area3D = WeaponPickupScript.new()
		wp.position = lt["pos"]
		add_child(wp)
		wp.setup_pickup(int(lt["slot"]), String(lt["label"]), lt["col"])

	# 16 Full-Map Tactical Flank Waypoints so AI squads utilize every street & quarter!
	WorldSim.flank_waypoints = [
		Vector3(-68.0, 0.2, 9.5),   Vector3(68.0, 0.2, 9.5),
		Vector3(-68.0, 0.2, -26.0), Vector3(68.0, 0.2, -26.0),
		Vector3(-68.0, 0.2, -52.0), Vector3(68.0, 0.2, -52.0),
		Vector3(-34.0, 0.2, -52.0), Vector3(34.0, 0.2, -52.0),
		Vector3(0.0, 0.2, -52.0),   Vector3(0.0, 0.2, -22.0),
		Vector3(0.0, 0.2, 9.5),     Vector3(0.0, 0.2, 32.0),
		Vector3(-41.0, 0.2, 22.0),  Vector3(30.0, 0.2, 18.0),
		Vector3(-32.0, 0.2, 12.0),  Vector3(32.0, 0.2, 12.0),
	]

	# Diagonally Opposite, Sightline-Shielded Team Strongholds (Zero Spawn-Killing!):
	# - BLUE BASE: South-West Corner (-106, +44), facing North-East behind protective concrete walls!
	# - RED BASE:  North-East Corner (+106, -68), facing South-West behind protective concrete walls!
	_build_team_base_arch(Vector3(-106.0, 0.0, 44.0), Color(0.14, 0.56, 0.98), -45.0)
	_build_team_base_arch(Vector3(106.0, 0.0, -68.0), Color(0.92, 0.18, 0.16), 135.0)

	# Diagonally Opposite Team Spawn Pools (5v5 TDM: SW Blue Base vs NE Red Base!)
	WorldSim.blue_spawn_points = [
		Vector3(-108.0, 0.2, 46.0),
		Vector3(-102.0, 0.2, 48.0),
		Vector3(-112.0, 0.2, 40.0),
		Vector3(-100.0, 0.2, 40.0),
		Vector3(-108.0, 0.2, 36.0),
	]
	WorldSim.red_spawn_points = [
		Vector3(108.0, 0.2, -70.0),
		Vector3(102.0, 0.2, -72.0),
		Vector3(112.0, 0.2, -64.0),
		Vector3(100.0, 0.2, -64.0),
		Vector3(108.0, 0.2, -60.0),
	]

	# 14 Fighter Spawn Points across the massive 340m Barangay Town (FFA / Melee)
	WorldSim.spawn_points = [
		Vector3(0.0, 0.2, 14.0),
		Vector3(-24.0, 0.2, 13.0),
		Vector3(24.0, 0.2, 13.0),
		Vector3(-52.0, 0.2, 13.0),
		Vector3(52.0, 0.2, 13.0),
		Vector3(-82.0, 0.2, 12.0),
		Vector3(82.0, 0.2, 12.0),
		Vector3(0.0, 0.2, -20.0),
		Vector3(-24.0, 0.2, -16.0),
		Vector3(28.0, 0.2, -16.0),
		Vector3(-41.0, 0.2, 22.0),
		Vector3(28.0, 0.2, 17.5),
		Vector3(-24.0, 0.2, -52.0),
		Vector3(24.0, 0.2, -52.0),
	]

	_nav_region.bake_navigation_mesh(true)

func _setup_disasters_and_vehicles() -> void:
	_disaster_mgr = DisasterManagerScript.new()
	_disaster_mgr.name = "DisasterManager"
	add_child(_disaster_mgr)
	_disaster_mgr.disaster_status_changed.connect(_on_disaster_status)

	# 4 Iconic Driveable Filipino Jeepneys (including 1 at SW Blue Base & 1 at NE Red Base!)
	var j1 := JeepneyScript.new()
	j1.vehicle_name = "Blue Base Bayanihan Jeepney"
	j1.body_color = Color(0.12, 0.42, 0.84)
	j1.stripe_color = Color(0.96, 0.80, 0.10)
	j1.position = Vector3(-92.0, 0.12, 42.0)
	j1.rotation_degrees.y = -45.0
	add_child(j1)

	var j2 := JeepneyScript.new()
	j2.vehicle_name = "Red Base Fiesta Jeepney"
	j2.body_color = Color(0.82, 0.16, 0.16)
	j2.stripe_color = Color(0.98, 0.86, 0.14)
	j2.position = Vector3(92.0, 0.12, -66.0)
	j2.rotation_degrees.y = 135.0
	add_child(j2)

	var j3 := JeepneyScript.new()
	j3.vehicle_name = "Barangay Patrol Jeepney"
	j3.body_color = Color(0.12, 0.52, 0.34)
	j3.stripe_color = Color(0.96, 0.84, 0.16)
	j3.position = Vector3(0.0, 0.12, -22.0)
	j3.rotation_degrees.y = 0.0
	add_child(j3)

	var j4 := JeepneyScript.new()
	j4.vehicle_name = "Manila Sunset Jeepney"
	j4.body_color = Color(0.84, 0.24, 0.16)
	j4.stripe_color = Color(0.98, 0.86, 0.22)
	j4.position = Vector3(-68.0, 0.12, -24.0)
	j4.rotation_degrees.y = 0.0
	add_child(j4)

	# 8 Respawning First-Aid Medkits across the town
	for mpos in [
		Vector3(-48.0, 0.12, 15.2),
		Vector3(-14.0, 0.12, 15.2),
		Vector3(30.0, 0.12, 15.2),
		Vector3(78.0, 0.12, 15.2),
		Vector3(-41.0, 0.12, 29.0),
		Vector3(-24.0, 0.12, -19.0),
		Vector3(28.0, 0.12, -19.0),
		Vector3(0.0, 0.12, -52.0),
	]:
		var mk := MedkitScript.new()
		mk.position = mpos
		add_child(mk)

	# 4 Tactical Starter Fire Hazards (extinguishable with [4] Watergun or Flash Flood!)
	for fpos in [Vector3(-26.0, 0.08, 5.2), Vector3(26.0, 0.08, 5.2), Vector3(-2.5, 0.08, -16.0), Vector3(-42.0, 0.08, -50.0)]:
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
	if (WorldSim.is_sandbox() or WorldSim.match_over) and event is InputEventKey and event.pressed and not event.echo and event.physical_keycode == KEY_R:
		WorldSim.reset_world_tracking()
		get_tree().reload_current_scene()
	elif event is InputEventKey and event.pressed and not event.echo and event.physical_keycode == KEY_V:
		_cutaway_enabled = not _cutaway_enabled
		for n in _front_facade_nodes:
			if is_instance_valid(n):
				n.visible = not _cutaway_enabled
		_on_disaster_status("Cutaway Interior View: %s ([V] to toggle)" % ("ON" if _cutaway_enabled else "OFF"))
	elif event is InputEventKey and event.pressed and not event.echo and event.physical_keycode == KEY_F4:
		_cycle_graphics_preset()

func _cycle_graphics_preset() -> void:
	_gfx_preset = (_gfx_preset + 1) % 3 # Cycles HIGH (1) -> ULTRA SSAO (2) -> LOW MAX FPS (0) -> HIGH (1)
	var label := "HIGH"
	if _gfx_preset == 2:
		label = "ULTRA (SSAO)"
		if _world_env != null:
			_world_env.ssao_enabled = true
			_world_env.glow_enabled = true
		if _sun_light != null:
			_sun_light.directional_shadow_max_distance = 145.0
		if _grass_mmi != null:
			_grass_mmi.visible = true
			_grass_mmi.visibility_range_end = 78.0
	elif _gfx_preset == 1:
		label = "HIGH (FAST)"
		if _world_env != null:
			_world_env.ssao_enabled = false
			_world_env.glow_enabled = true
		if _sun_light != null:
			_sun_light.directional_shadow_max_distance = 120.0
		if _grass_mmi != null:
			_grass_mmi.visible = true
			_grass_mmi.visibility_range_end = 68.0
	else:
		label = "LOW (MAX FPS)"
		if _world_env != null:
			_world_env.ssao_enabled = false
			_world_env.glow_enabled = false
		if _sun_light != null:
			_sun_light.directional_shadow_max_distance = 55.0
		if _grass_mmi != null:
			_grass_mmi.visible = false
	_on_disaster_status("Graphics Preset: %s ([F4] to cycle)" % label)
	if _crosshair_hud != null:
		_crosshair_hud.trigger_callout("GRAPHICS: %s" % label, Color(0.45, 0.90, 1.0))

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
		stair.position = Vector3(-2.9, float(sf) * floor_h + floor_h * 0.5, 0.2) * _bldg_scale
		stair.rotation_degrees.x = 34.0
		var sm := MeshInstance3D.new()
		var sb := BoxMesh.new()
		sb.size = Vector3(1.5, 0.18, 4.9) * _bldg_scale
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
		# Traditional Bahay-na-Bato mix: odd rowhouses have a flammable hardwood 3rd story over fireproof concrete lower floors!
		var is_wood_floor := (f == 2 and idx % 2 == 1)
		var f_wall_col := Color(0.56, 0.36, 0.20) if is_wood_floor else wall_col
		var f_col_tint := f_wall_col.darkened(0.12)
		# 4 corner columns per floor (concrete on lower floors, hardwood timber posts on wood upper story!)
		for cpos in [Vector3(-4.02, wy, -2.92), Vector3(4.02, wy, -2.92), Vector3(-4.02, wy, 2.92), Vector3(4.02, wy, 2.92)]:
			var pillar := _add_destructible_wall(house, cpos, Vector3(0.36, floor_h, 0.36), f_col_tint, idx, f, is_wood_floor)
			pillar.can_carve = false
			pillar.max_hp = 110.0 if is_wood_floor else 145.0
			pillar.hp = pillar.max_hp
		# Back, left, and right load-bearing walls
		var back_w := _add_destructible_wall(house, Vector3(0.0, wy, -2.9), Vector3(8.2, floor_h, 0.22), f_wall_col, idx, f, is_wood_floor)
		var left_w := _add_destructible_wall(house, Vector3(-4.0, wy, 0.0), Vector3(0.22, floor_h, 5.8), f_wall_col, idx, f, is_wood_floor)
		var right_w := _add_destructible_wall(house, Vector3(4.0, wy, 0.0), Vector3(0.22, floor_h, 5.8), f_wall_col, idx, f, is_wood_floor)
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
			door.position = Vector3(2.38, 0.12, 2.9) * _bldg_scale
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
			var fl_l := _add_destructible_wall(house, Vector3(-3.4, wy, 2.9), Vector3(1.2, floor_h, 0.22), f_wall_col, idx, f, is_wood_floor)
			front_left_wall = fl_l
			front_anchor_wall = _add_destructible_wall(house, Vector3(0.0, wy, 2.9), Vector3(1.8, floor_h, 0.22), f_wall_col, idx, f, is_wood_floor)
			var fl_r := _add_destructible_wall(house, Vector3(3.4, wy, 2.9), Vector3(1.2, floor_h, 0.22), f_wall_col, idx, f, is_wood_floor)
			front_right_wall = fl_r
			_front_facade_nodes.append(fl_l)
			_front_facade_nodes.append(front_anchor_wall)
			_front_facade_nodes.append(fl_r)
			for wx in [-1.85, 1.85]:
				var sw := _add_destructible_wall(house, Vector3(wx, by + 0.55, 2.9), Vector3(1.9, 0.96, 0.22), f_wall_col, idx, f, is_wood_floor)
				var lw := _add_destructible_wall(house, Vector3(wx, by + 2.68, 2.9), Vector3(1.9, 0.72, 0.22), f_wall_col, idx, f, is_wood_floor)
				var w1 := _add_shatterable_window(house, Vector3(wx, by + 1.68, 2.9), Vector3(1.84, 1.32, 0.10))
				var s1 := _add_visual_box(house, Vector3(wx, by + 1.0, 3.04), Vector3(2.04, 0.08, 0.16), trim_col, 0.65)
				var l1 := _add_visual_box(house, Vector3(wx, by + 2.38, 3.04), Vector3(2.08, 0.10, 0.14), trim_col, 0.65)
				WorldSim.register_house_decor(idx, f, w1, sw)
				WorldSim.register_house_decor(idx, f, s1, sw)
				WorldSim.register_house_decor(idx, f, l1, lw)
				for fn in [sw, lw, w1, s1, l1]:
					_front_facade_nodes.append(fn)
			# Wall-mounted outdoor AC condenser unit on Floor 2 front facade for authentic Filipino rowhouse silhouette!
			if f == 1:
				var ac_box := _add_visual_box(house, Vector3(0.0, by + 1.55, 3.16), Vector3(0.76, 0.52, 0.34), Color(0.84, 0.84, 0.82), 0.62)
				var ac_fan := _add_visual_box(house, Vector3(-0.14, by + 1.55, 3.34), Vector3(0.36, 0.36, 0.04), Color(0.16, 0.17, 0.19), 0.78)
				WorldSim.register_house_decor(idx, f, ac_box, front_anchor_wall)
				WorldSim.register_house_decor(idx, f, ac_fan, front_anchor_wall)
				_front_facade_nodes.append(ac_box)
				_front_facade_nodes.append(ac_fan)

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
	# Weathered concrete base plinth trim + Rooftop Water Tank & TV Antenna for rich Barangay skyline!
	_add_visual_box(house, Vector3(0.0, 0.18, 0.0), Vector3(8.36, 0.34, 6.16), Color(0.34, 0.33, 0.31), 0.92)
	if idx % 2 == 0:
		var tank_x := 2.4 if idx % 4 == 0 else -2.4
		var tank := MeshInstance3D.new()
		var tc := CylinderMesh.new()
		tc.top_radius = 0.58 * _bldg_scale
		tc.bottom_radius = 0.58 * _bldg_scale
		tc.height = 1.25 * _bldg_scale
		tc.radial_segments = 12
		tank.mesh = tc
		tank.position = Vector3(tank_x, top_y + 0.85, -1.4) * _bldg_scale
		var tmat := StandardMaterial3D.new()
		tmat.albedo_color = Color(0.14, 0.42, 0.66)
		tmat.roughness = 0.38
		tmat.metallic = 0.45
		tank.material_override = tmat
		house.add_child(tank)
		WorldSim.register_house_decor(idx, 2, tank, roof_slab)
	var ant_mast := _add_visual_box(house, Vector3(-ac_side * 2.8, top_y + 1.15, 1.5), Vector3(0.05, 2.1, 0.05), Color(0.45, 0.48, 0.52), 0.45)
	var ant_bar := _add_visual_box(house, Vector3(-ac_side * 2.8, top_y + 2.05, 1.5), Vector3(1.1, 0.04, 0.04), Color(0.55, 0.58, 0.62), 0.40)
	WorldSim.register_house_decor(idx, 2, ant_mast, roof_slab)
	WorldSim.register_house_decor(idx, 2, ant_bar, roof_slab)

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
	prop.position = local_pos * _bldg_scale
	house.add_child(prop)
	prop.setup_furniture(kind, accent_col, hid, fl)

func _build_sari_sari_store(origin: Vector3, wall_col: Color, roof_col: Color, awning_col: Color, idx: int, yaw_deg: float = 0.0) -> void:
	# Type B: 1-Story Filipino Sari-Sari Corner Store & Carenderia (striped awning, counter, stocked shelves & tables!)
	var shop := Node3D.new()
	shop.position = origin
	shop.rotation_degrees.y = yaw_deg
	_nav_region.add_child(shop)

	var concrete_mat := PBRMaterials.make_concrete(Color(0.60, 0.58, 0.54))
	var trim_col := Color(0.95, 0.94, 0.90)
	var h := 3.1
	var wy := h * 0.5 + 0.08

	_add_static_box_mat(shop, Vector3(0.0, 0.06, 0.0), Vector3(7.6, 0.12, 5.8), concrete_mat)
	# 4 RC corner columns
	for cpos in [Vector3(-3.65, wy, -2.75), Vector3(3.65, wy, -2.75), Vector3(-3.65, wy, 2.75), Vector3(3.65, wy, 2.75)]:
		var p := _add_destructible_wall(shop, cpos, Vector3(0.32, h, 0.32), wall_col.darkened(0.10), idx, 0)
		p.can_carve = false
		p.max_hp = 135.0
		p.hp = 135.0

	# Back, left, right load-bearing walls
	_add_destructible_wall(shop, Vector3(0.0, wy, -2.75), Vector3(7.4, h, 0.22), wall_col, idx, 0)
	_add_destructible_wall(shop, Vector3(-3.65, wy, 0.0), Vector3(0.22, h, 5.5), wall_col, idx, 0)
	_add_destructible_wall(shop, Vector3(3.65, wy, 0.0), Vector3(0.22, h, 5.5), wall_col, idx, 0)

	# Front storefront: flammable wooden service counter on left (-0.85) + concrete entry surround on right (+2.25)
	var fl := _add_destructible_wall(shop, Vector3(-3.1, wy, 2.75), Vector3(1.1, h, 0.22), wall_col, idx, 0)
	var counter_wall := _add_destructible_wall(shop, Vector3(-0.85, 0.62, 2.75), Vector3(3.3, 1.08, 0.26), Color(0.52, 0.34, 0.18), idx, 0, true)
	var front_lintel := _add_destructible_wall(shop, Vector3(-0.85, 2.74, 2.75), Vector3(3.3, 0.72, 0.22), wall_col, idx, 0)
	var shop_glass := _add_shatterable_window(shop, Vector3(-0.85, 1.78, 2.75), Vector3(3.2, 1.22, 0.08))
	var counter_top := _add_visual_box(shop, Vector3(-0.85, 1.18, 2.86), Vector3(3.5, 0.08, 0.42), Color(0.46, 0.30, 0.16), 0.78)
	WorldSim.register_house_decor(idx, 0, shop_glass, counter_wall)
	WorldSim.register_house_decor(idx, 0, counter_top, counter_wall)

	var mid_p := _add_destructible_wall(shop, Vector3(1.15, wy, 2.75), Vector3(0.8, h, 0.22), wall_col, idx, 0)
	var door_lint := _add_destructible_wall(shop, Vector3(2.25, 2.76, 2.75), Vector3(1.38, 0.68, 0.22), wall_col, idx, 0)
	var fr := _add_destructible_wall(shop, Vector3(3.3, wy, 2.75), Vector3(0.75, h, 0.22), wall_col, idx, 0)
	var door := HouseDoor.new()
	door.position = Vector3(2.25, 0.12, 2.75) * _bldg_scale
	shop.add_child(door)
	WorldSim.register_house_decor(idx, 0, door, door_lint)

	# Iconic striped sari-sari storefront awning (bound to front lintel!)
	for si in range(7):
		var sx := -2.85 + float(si) * 0.92
		var stripe_col := awning_col if (si % 2 == 0) else trim_col
		var aw := _add_visual_box(shop, Vector3(sx, 2.52, 3.42), Vector3(0.90, 0.09, 1.35), stripe_col, 0.68)
		aw.rotation_degrees.x = 18.0
		WorldSim.register_house_decor(idx, 0, aw, front_lintel)
		_front_facade_nodes.append(aw)

	# Signboard above awning
	var sign_board := _add_visual_box(shop, Vector3(-0.3, 3.22, 2.94), Vector3(4.6, 0.54, 0.12), awning_col.darkened(0.12), 0.55)
	WorldSim.register_house_decor(idx, 0, sign_board, front_lintel)
	for fn in [fl, counter_wall, front_lintel, shop_glass, counter_top, mid_p, door_lint, fr, door, sign_board]:
		_front_facade_nodes.append(fn)

	# Furnished Interior: stocked back shelves + colorful goods + physical FurnitureProp tables & dresser!
	var shelf := _add_visual_box(shop, Vector3(-0.4, 1.15, -2.25), Vector3(4.8, 2.05, 0.45), Color(0.52, 0.34, 0.18), 0.84)
	WorldSim.register_house_decor(idx, 0, shelf)
	var goods_cols := [Color(0.88, 0.22, 0.18), Color(0.95, 0.78, 0.12), Color(0.18, 0.56, 0.86), Color(0.22, 0.70, 0.34)]
	for gi in range(8):
		var g := _add_visual_box(shop, Vector3(-2.4 + float(gi) * 0.62, 1.05 + float(gi % 2) * 0.62, -2.02), Vector3(0.36, 0.28, 0.26), goods_cols[gi % goods_cols.size()], 0.65)
		WorldSim.register_house_decor(idx, 0, g)
	_spawn_furniture(shop, "dining_table", Vector3(-1.4, 0.18, 0.35), awning_col, idx, 0)
	_spawn_furniture(shop, "coffee_table", Vector3(1.5, 0.18, -0.35), awning_col, idx, 0)
	_spawn_furniture(shop, "dresser", Vector3(2.9, 0.18, -1.85), awning_col, idx, 0)

	# Destructible overhanging corrugated roof slab
	_add_destructible_slab(shop, Vector3(0.0, h + 0.18, 0.15), Vector3(8.4, 0.24, 6.6), roof_col, idx, 0, true)

func _build_wooden_house(origin: Vector3, timber_col: Color, roof_col: Color, idx: int, yaw_deg: float = 0.0) -> void:
	# Type E: 100% All-Wood Traditional Filipino Timber House (Bahay Kubo / Hardwood Cottage)
	# Every wall, timber post, veranda rail, and pitched roof deck is flammable wood — a single blaze can burn the whole structure down!
	var cabin := Node3D.new()
	cabin.position = origin
	cabin.rotation_degrees.y = yaw_deg
	_nav_region.add_child(cabin)

	var h := 3.0
	var wy := h * 0.5 + 0.26
	var post_col := timber_col.darkened(0.24)
	var trim_col := timber_col.darkened(0.32)

	# Elevated timber floor deck + porch steps
	_add_destructible_slab(cabin, Vector3(0.0, 0.16, 0.45), Vector3(7.4, 0.22, 6.6), post_col, idx, 0, false, true)
	# 4 Solid hardwood corner posts + 2 front veranda posts
	for cpos in [
		Vector3(-3.45, wy, -2.55), Vector3(3.45, wy, -2.55),
		Vector3(-3.45, wy, 2.45),  Vector3(3.45, wy, 2.45),
		Vector3(-3.45, wy, 3.65),  Vector3(3.45, wy, 3.65),
	]:
		var post := _add_destructible_wall(cabin, cpos, Vector3(0.28, h, 0.28), post_col, idx, 0, true)
		post.can_carve = false

	# Back, left, and right load-bearing hardwood plank walls (all flammable wood!)
	_add_destructible_wall(cabin, Vector3(0.0, wy, -2.55), Vector3(6.9, h, 0.20), timber_col, idx, 0, true)
	_add_destructible_wall(cabin, Vector3(-3.45, wy, -0.05), Vector3(0.20, h, 5.0), timber_col, idx, 0, true)
	_add_destructible_wall(cabin, Vector3(3.45, wy, -0.05), Vector3(0.20, h, 5.0), timber_col, idx, 0, true)

	# Front hardwood facade: wide window (-1.45) + wooden swing door (+1.75)
	_add_destructible_wall(cabin, Vector3(-2.95, wy, 2.45), Vector3(1.0, h, 0.20), timber_col, idx, 0, true)
	var sill := _add_destructible_wall(cabin, Vector3(-1.45, 0.72, 2.45), Vector3(2.0, 0.94, 0.20), timber_col, idx, 0, true)
	var lint := _add_destructible_wall(cabin, Vector3(-1.45, 2.86, 2.45), Vector3(2.0, 0.72, 0.20), timber_col, idx, 0, true)
	var win := _add_shatterable_window(cabin, Vector3(-1.45, 1.84, 2.45), Vector3(1.94, 1.32, 0.08))
	var w_sill_trim := _add_visual_box(cabin, Vector3(-1.45, 1.20, 2.56), Vector3(2.12, 0.08, 0.14), trim_col, 0.85)
	WorldSim.register_house_decor(idx, 0, win, sill)
	WorldSim.register_house_decor(idx, 0, w_sill_trim, sill)

	_add_destructible_wall(cabin, Vector3(0.28, wy, 2.45), Vector3(1.5, h, 0.20), timber_col, idx, 0, true)
	var d_lint := _add_destructible_wall(cabin, Vector3(1.75, 2.88, 2.45), Vector3(1.42, 0.68, 0.20), timber_col, idx, 0, true)
	_add_destructible_wall(cabin, Vector3(2.96, wy, 2.45), Vector3(1.0, h, 0.20), timber_col, idx, 0, true)

	var door := HouseDoor.new()
	door.position = Vector3(1.75, 0.27, 2.45) * _bldg_scale
	cabin.add_child(door)
	WorldSim.register_house_decor(idx, 0, door, d_lint)

	# Front wooden veranda balustrade rail
	_add_destructible_wall(cabin, Vector3(-1.25, 0.72, 3.65), Vector3(4.2, 0.90, 0.16), post_col, idx, 0, true)

	# Furnished warm wooden cabin interior
	var accent := Color(0.76, 0.42, 0.20) if (idx % 2 == 0) else Color(0.26, 0.56, 0.44)
	_spawn_furniture(cabin, "sofa", Vector3(-1.6, 0.30, -1.65), accent, idx, 0)
	_spawn_furniture(cabin, "coffee_table", Vector3(-1.6, 0.30, -0.35), accent, idx, 0)
	_spawn_furniture(cabin, "dining_table", Vector3(1.6, 0.30, -1.25), accent, idx, 0)
	_spawn_furniture(cabin, "dresser", Vector3(2.7, 0.30, -2.05), accent, idx, 0)

	# All-wood overhanging roof deck (burns & collapses cleanly when walls burn through!)
	_add_destructible_slab(cabin, Vector3(0.0, h + 0.36, 0.55), Vector3(8.2, 0.24, 7.2), roof_col, idx, 0, true, true)
	# Decorative timber ridge beam along the roof peak
	var ridge := _add_visual_box(cabin, Vector3(0.0, h + 0.64, 0.55), Vector3(8.4, 0.26, 0.42), trim_col, 0.88)
	WorldSim.register_house_decor(idx, 0, ridge)

func _build_barangay_hall(origin: Vector3, wall_col: Color, roof_col: Color, idx: int, yaw_deg: float = 0.0) -> void:
	# Type C: Grand 2-Story Barangay Hall / Civic Center Landmark (pillared front colonnade, flagpole & meeting halls!)
	var hall := Node3D.new()
	hall.position = origin
	hall.rotation_degrees.y = yaw_deg
	_nav_region.add_child(hall)

	var concrete_mat := PBRMaterials.make_concrete(Color(0.62, 0.61, 0.58))
	var trim_col := Color(0.94, 0.94, 0.96)
	var gold_col := Color(0.92, 0.74, 0.18)
	var floor_h := 3.1

	# Wide civic foundation + front steps
	_add_static_box_mat(hall, Vector3(0.0, 0.08, 0.5), Vector3(12.8, 0.16, 9.2), concrete_mat)
	# Floor 2 destructible concrete slab + interior staircase
	var f2_slab := _add_destructible_slab(hall, Vector3(1.1, floor_h + 0.10, -0.4), Vector3(10.0, 0.20, 7.2), Color(0.62, 0.60, 0.56), idx, 0, false)
	var stair := StaticBody3D.new()
	stair.position = Vector3(-4.8, floor_h * 0.5 + 0.08, 0.0) * _bldg_scale
	stair.rotation_degrees.x = 34.0
	var sm := MeshInstance3D.new()
	var sb := BoxMesh.new()
	sb.size = Vector3(1.5, 0.18, 5.1) * _bldg_scale
	sm.mesh = sb
	sm.material_override = PBRMaterials.make_concrete(Color(0.54, 0.48, 0.42))
	stair.add_child(sm)
	var sc := CollisionShape3D.new()
	var ss := BoxShape3D.new()
	ss.size = sb.size
	sc.shape = ss
	stair.add_child(sc)
	hall.add_child(stair)
	WorldSim.register_house_decor(idx, 0, stair)

	# 4 Destructible Front Colonnade Porch Columns + Upper Porch Balcony Slab!
	for px in [-5.2, -2.0, 2.0, 5.2]:
		var col_p := _add_destructible_wall(hall, Vector3(px, floor_h * 0.5 + 0.12, 4.65), Vector3(0.42, floor_h, 0.42), trim_col, idx, 0)
		col_p.can_carve = false
		col_p.max_hp = 155.0
		col_p.hp = 155.0
	_add_destructible_slab(hall, Vector3(0.0, floor_h + 0.14, 3.95), Vector3(12.2, 0.22, 2.0), trim_col.darkened(0.08), idx, 0, false)

	# Philippine-inspired Barangay Flagpole in front of the civic plaza!
	var fp := _add_visual_box(hall, Vector3(5.6, 3.4, 5.6), Vector3(0.10, 6.6, 0.10), Color(0.75, 0.78, 0.82), 0.35)
	var flag_blue := _add_visual_box(hall, Vector3(6.35, 6.25, 5.6), Vector3(1.4, 0.38, 0.04), Color(0.08, 0.28, 0.72), 0.75)
	var flag_red := _add_visual_box(hall, Vector3(6.35, 5.87, 5.6), Vector3(1.4, 0.38, 0.04), Color(0.82, 0.14, 0.16), 0.75)
	var flag_sun := _add_visual_box(hall, Vector3(5.82, 6.06, 5.6), Vector3(0.36, 0.74, 0.05), gold_col, 0.65)
	for fn in [fp, flag_blue, flag_red, flag_sun]:
		WorldSim.register_house_decor(idx, 0, fn)

	for f in range(2):
		var by := float(f) * floor_h + 0.12
		var wy := by + floor_h * 0.5
		# 4 RC corner columns per floor
		for cpos in [Vector3(-6.05, wy, -3.95), Vector3(6.05, wy, -3.95), Vector3(-6.05, wy, 3.15), Vector3(6.05, wy, 3.15)]:
			var p := _add_destructible_wall(hall, cpos, Vector3(0.40, floor_h, 0.40), wall_col.darkened(0.10), idx, f)
			p.can_carve = false
			p.max_hp = 160.0
			p.hp = 160.0
		# Back, left, right load-bearing walls
		_add_destructible_wall(hall, Vector3(0.0, wy, -3.95), Vector3(12.2, floor_h, 0.24), wall_col, idx, f)
		_add_destructible_wall(hall, Vector3(-6.05, wy, -0.4), Vector3(0.24, floor_h, 7.1), wall_col, idx, f)
		_add_destructible_wall(hall, Vector3(6.05, wy, -0.4), Vector3(0.24, floor_h, 7.1), wall_col, idx, f)

		# Front facade: grand center doorway (Floor 1) or center window (Floor 2) + wide side windows
		var w_l := _add_destructible_wall(hall, Vector3(-5.1, wy, 3.15), Vector3(1.8, floor_h, 0.24), wall_col, idx, f)
		var w_r := _add_destructible_wall(hall, Vector3(5.1, wy, 3.15), Vector3(1.8, floor_h, 0.24), wall_col, idx, f)
		_front_facade_nodes.append(w_l)
		_front_facade_nodes.append(w_r)
		for wx in [-3.1, 3.1]:
			var sw := _add_destructible_wall(hall, Vector3(wx, by + 0.55, 3.15), Vector3(2.2, 1.0, 0.24), wall_col, idx, f)
			var lw := _add_destructible_wall(hall, Vector3(wx, by + 2.72, 3.15), Vector3(2.2, 0.74, 0.24), wall_col, idx, f)
			var win := _add_shatterable_window(hall, Vector3(wx, by + 1.72, 3.15), Vector3(2.14, 1.34, 0.10))
			WorldSim.register_house_decor(idx, f, win, sw)
			for fn in [sw, lw, win]:
				_front_facade_nodes.append(fn)
		var c_l := _add_destructible_wall(hall, Vector3(-1.35, wy, 3.15), Vector3(1.3, floor_h, 0.24), wall_col, idx, f)
		var c_r := _add_destructible_wall(hall, Vector3(1.35, wy, 3.15), Vector3(1.3, floor_h, 0.24), wall_col, idx, f)
		_front_facade_nodes.append(c_l)
		_front_facade_nodes.append(c_r)
		if f == 0:
			var dl := _add_destructible_wall(hall, Vector3(0.0, by + 2.74, 3.15), Vector3(1.45, 0.70, 0.24), wall_col, idx, f)
			var door := HouseDoor.new()
			door.position = Vector3(0.0, 0.14, 3.15) * _bldg_scale
			hall.add_child(door)
			WorldSim.register_house_decor(idx, f, door, dl)
			_front_facade_nodes.append(dl)
			_front_facade_nodes.append(door)
			# Floor 1 Town Meeting Hall Furniture!
			var podium := _add_visual_box(hall, Vector3(0.0, by + 0.55, -2.85), Vector3(2.6, 1.0, 0.8), Color(0.42, 0.26, 0.14), 0.78)
			WorldSim.register_house_decor(idx, 0, podium)
			_spawn_furniture(hall, "dining_table", Vector3(-2.4, by + 0.08, -0.5), roof_col, idx, 0)
			_spawn_furniture(hall, "dining_table", Vector3(2.4, by + 0.08, -0.5), roof_col, idx, 0)
			_spawn_furniture(hall, "sofa", Vector3(3.6, by + 0.08, 1.65), roof_col, idx, 0)
		else:
			var sw2 := _add_destructible_wall(hall, Vector3(0.0, by + 0.55, 3.15), Vector3(1.5, 1.0, 0.24), wall_col, idx, f)
			var lw2 := _add_destructible_wall(hall, Vector3(0.0, by + 2.72, 3.15), Vector3(1.5, 0.74, 0.24), wall_col, idx, f)
			var win2 := _add_shatterable_window(hall, Vector3(0.0, by + 1.72, 3.15), Vector3(1.44, 1.34, 0.10))
			WorldSim.register_house_decor(idx, f, win2, sw2)
			for fn in [sw2, lw2, win2]:
				_front_facade_nodes.append(fn)
			# Floor 2 Captain's Office & Conference Hall Furniture!
			_spawn_furniture(hall, "dining_table", Vector3(0.8, by + 0.08, -0.8), gold_col, idx, 1)
			_spawn_furniture(hall, "sofa", Vector3(-2.2, by + 0.08, -2.4), roof_col, idx, 1)
			_spawn_furniture(hall, "dresser", Vector3(4.6, by + 0.08, -2.6), roof_col, idx, 1)
			var part := _add_destructible_wall(hall, Vector3(2.8, by + 1.48, -0.8), Vector3(0.16, 2.94, 4.2), Color(0.92, 0.90, 0.86), idx, 1)
			part.is_load_bearing = false
			WorldSim.register_house_decor(idx, 1, part, f2_slab)

	# Grand overhanging civic roof + gold pediment trim
	var roof_y := floor_h * 2.0 + 0.24
	var roof := _add_destructible_slab(hall, Vector3(0.0, roof_y, -0.2), Vector3(13.2, 0.26, 8.4), roof_col, idx, 1, true)
	var crest := _add_visual_box(hall, Vector3(0.0, roof_y + 0.28, 3.92), Vector3(4.8, 0.42, 0.18), gold_col, 0.48)
	WorldSim.register_house_decor(idx, 1, crest, roof)

func _build_bungalow_villa(origin: Vector3, wall_col: Color, roof_col: Color, idx: int, yaw_deg: float = 0.0) -> void:
	# Type D: 1-Story Filipino Suburban Bungalow Villa (covered veranda porch, side carport & furnished home!)
	var villa := Node3D.new()
	villa.position = origin
	villa.rotation_degrees.y = yaw_deg
	_nav_region.add_child(villa)

	var concrete_mat := PBRMaterials.make_concrete(Color(0.60, 0.58, 0.54))
	var trim_col := Color(0.93, 0.92, 0.88)
	var h := 3.1
	var wy := h * 0.5 + 0.08

	# Main house + porch + side carport concrete foundation
	_add_static_box_mat(villa, Vector3(0.0, 0.06, 0.0), Vector3(10.6, 0.12, 7.6), concrete_mat)

	# 4 RC corner columns around main living enclosure (x: -4.8..+2.2, z: -3.4..+2.0)
	for cpos in [Vector3(-4.8, wy, -3.4), Vector3(2.2, wy, -3.4), Vector3(-4.8, wy, 2.0), Vector3(2.2, wy, 2.0)]:
		var p := _add_destructible_wall(villa, cpos, Vector3(0.34, h, 0.34), wall_col.darkened(0.10), idx, 0)
		p.can_carve = false
		p.max_hp = 140.0
		p.hp = 140.0
	# 2 Front Porch Pillars + 2 Side Carport Pillars
	for px in [Vector3(-4.6, wy, 3.55), Vector3(-1.2, wy, 3.55), Vector3(4.85, wy, -3.2), Vector3(4.85, wy, 2.0)]:
		var pp := _add_destructible_wall(villa, px, Vector3(0.30, h, 0.30), trim_col, idx, 0)
		pp.can_carve = false
		pp.max_hp = 125.0
		pp.hp = 125.0

	# Low decorative CHB veranda porch railing wall
	_add_destructible_wall(villa, Vector3(-2.9, 0.55, 3.55), Vector3(3.2, 0.92, 0.20), wall_col.darkened(0.08), idx, 0)

	# Main load-bearing walls (Back, Left, Right)
	_add_destructible_wall(villa, Vector3(-1.3, wy, -3.4), Vector3(7.0, h, 0.22), wall_col, idx, 0)
	_add_destructible_wall(villa, Vector3(-4.8, wy, -0.7), Vector3(0.22, h, 5.4), wall_col, idx, 0)
	_add_destructible_wall(villa, Vector3(2.2, wy, -0.7), Vector3(0.22, h, 5.4), wall_col, idx, 0)

	# Front facade: wide living-room window on left (-3.0) + entry door on right (+0.5)
	var fl := _add_destructible_wall(villa, Vector3(-4.35, wy, 2.0), Vector3(0.9, h, 0.22), wall_col, idx, 0)
	var sw := _add_destructible_wall(villa, Vector3(-2.8, 0.58, 2.0), Vector3(2.2, 0.98, 0.22), wall_col, idx, 0)
	var lw := _add_destructible_wall(villa, Vector3(-2.8, 2.74, 2.0), Vector3(2.2, 0.72, 0.22), wall_col, idx, 0)
	var win := _add_shatterable_window(villa, Vector3(-2.8, 1.72, 2.0), Vector3(2.14, 1.32, 0.10))
	WorldSim.register_house_decor(idx, 0, win, sw)
	var mid := _add_destructible_wall(villa, Vector3(-1.05, wy, 2.0), Vector3(1.3, h, 0.22), wall_col, idx, 0)
	var dl := _add_destructible_wall(villa, Vector3(0.45, 2.74, 2.0), Vector3(1.42, 0.72, 0.22), wall_col, idx, 0)
	var fr := _add_destructible_wall(villa, Vector3(1.65, wy, 2.0), Vector3(1.1, h, 0.22), wall_col, idx, 0)
	var door := HouseDoor.new()
	door.position = Vector3(0.45, 0.12, 2.0) * _bldg_scale
	villa.add_child(door)
	WorldSim.register_house_decor(idx, 0, door, dl)
	for fn in [fl, sw, lw, win, mid, dl, fr, door]:
		_front_facade_nodes.append(fn)

	# Interior bedroom partition + rich physical FurnitureProp home interior!
	var part := _add_destructible_wall(villa, Vector3(-1.3, wy, -1.65), Vector3(0.16, h - 0.1, 3.2), Color(0.92, 0.90, 0.86), idx, 0)
	part.is_load_bearing = false
	_spawn_furniture(villa, "sofa", Vector3(-3.0, 0.18, 0.45), roof_col, idx, 0)
	_spawn_furniture(villa, "coffee_table", Vector3(-3.0, 0.18, -0.75), roof_col, idx, 0)
	_spawn_furniture(villa, "bed", Vector3(0.45, 0.18, -2.05), roof_col, idx, 0)
	_spawn_furniture(villa, "dresser", Vector3(-4.1, 0.18, -2.45), roof_col, idx, 0)
	_spawn_furniture(villa, "dining_table", Vector3(0.55, 0.18, 0.35), roof_col, idx, 0)

	# Stepped 2-level destructible bungalow roof (main house + lower carport/veranda extension!)
	_add_destructible_slab(villa, Vector3(-1.2, h + 0.18, -0.1), Vector3(8.0, 0.24, 7.6), roof_col, idx, 0, true)
	_add_destructible_slab(villa, Vector3(3.65, h - 0.04, -0.6), Vector3(3.1, 0.20, 6.0), roof_col.darkened(0.12), idx, 0, true)

func _build_sniper_perch(origin: Vector3, yaw_deg: float = 0.0) -> void:
	# Elevated 4.2m Barangay Sniper Watchtower with wide, seamless 21-deg NavMesh ramp, parapet cover & Sniper Rifle!
	var tower := Node3D.new()
	tower.position = origin
	tower.rotation_degrees.y = yaw_deg
	_nav_region.add_child(tower)

	var wood_mat := PBRMaterials.make_concrete(Color(0.46, 0.34, 0.22))
	var deck_mat := PBRMaterials.make_concrete(Color(0.54, 0.44, 0.32))
	var plat_h := 4.2
	# Fortified solid concrete guardhouse base underneath the deck (physically blocks anyone from walking/stalling under the tower!)
	var bunker_base_mat := PBRMaterials.make_concrete(Color(0.48, 0.47, 0.44))
	_add_static_box_mat(tower, Vector3(0.0, (plat_h - 0.14) * 0.5, 0.0), Vector3(3.75, plat_h - 0.14, 3.75), bunker_base_mat)
	_add_visual_box(tower, Vector3(0.0, 1.15, 1.90), Vector3(1.10, 2.20, 0.08), Color(0.24, 0.26, 0.28), 0.55)
	# 4 corner timber/steel support posts
	for px in [-2.0, 2.0]:
		for pz in [-2.0, 2.0]:
			_add_static_box_mat(tower, Vector3(px, plat_h * 0.5, pz), Vector3(0.28, plat_h, 0.28), wood_mat)
	# Wide elevated sniper deck (4.4m x 4.4m)
	_add_static_box_mat(tower, Vector3(0.0, plat_h, 0.0), Vector3(4.4, 0.28, 4.4), deck_mat)

	# Vertical Tactical Steel Ladder mounted on the rear face (z = -2.26) — triggers climbing animation for Player & AI!
	var dark_wood := Color(0.32, 0.22, 0.14)
	var steel_col := Color(0.24, 0.27, 0.30)
	var rung_col := Color(0.56, 0.58, 0.60)
	for lx in [-0.36, 0.36]:
		_add_visual_box(tower, Vector3(lx, (plat_h + 0.45) * 0.5, -2.26), Vector3(0.07, plat_h + 0.45, 0.07), steel_col, 0.42)
		# Wall stand-off brackets bolting the ladder to the watchtower
		for by in [0.9, 2.3, 3.8]:
			_add_visual_box(tower, Vector3(lx, by, -2.06), Vector3(0.06, 0.06, 0.36), steel_col, 0.45)
	for ri in range(13):
		var ry := 0.28 + float(ri) * 0.32
		_add_visual_box(tower, Vector3(0.0, ry, -2.26), Vector3(0.72, 0.045, 0.045), rung_col, 0.36)

	# Diagonal X-bracing timber struts between the side support posts
	for sx in [-2.0, 2.0]:
		var br1 := _add_visual_box(tower, Vector3(sx, plat_h * 0.5, 0.0), Vector3(0.12, 0.14, 5.4), dark_wood, 0.85)
		br1.rotation_degrees.x = 42.0
		var br2 := _add_visual_box(tower, Vector3(sx, plat_h * 0.5, 0.0), Vector3(0.12, 0.14, 5.4), dark_wood, 0.85)
		br2.rotation_degrees.x = -42.0
	# Destructible chest-high CHB/sandbag sniper parapet walls on front, left & right sides!
	var front_parapet := _add_destructible_wall(tower, Vector3(0.0, plat_h + 0.62, 2.05), Vector3(4.2, 1.08, 0.22), Color(0.58, 0.54, 0.46))
	_add_destructible_wall(tower, Vector3(-2.05, plat_h + 0.62, 0.0), Vector3(0.22, 1.08, 4.2), Color(0.58, 0.54, 0.46))
	_add_destructible_wall(tower, Vector3(2.05, plat_h + 0.62, 0.0), Vector3(0.22, 1.08, 4.2), Color(0.58, 0.54, 0.46))
	# Parent the 5 sandbags directly to front_parapet so they NEVER float in mid-air if the parapet is destroyed!
	for sbi in range(5):
		var sbx := -1.55 + float(sbi) * 0.78
		_add_visual_box(front_parapet, Vector3(sbx, 0.62, 0.0), Vector3(0.66, 0.24, 0.34), Color(0.64, 0.58, 0.44), 0.94)
	# Lightweight corrugated roof canopy above the sniper nest
	_add_visual_box(tower, Vector3(-2.0, plat_h + 1.6, 2.0), Vector3(0.14, 3.1, 0.14), Color(0.35, 0.36, 0.38), 0.6)
	_add_visual_box(tower, Vector3(2.0, plat_h + 1.6, 2.0), Vector3(0.14, 3.1, 0.14), Color(0.35, 0.36, 0.38), 0.6)
	_add_visual_box(tower, Vector3(-2.0, plat_h + 1.6, -2.0), Vector3(0.14, 3.1, 0.14), Color(0.35, 0.36, 0.38), 0.6)
	_add_visual_box(tower, Vector3(2.0, plat_h + 1.6, -2.0), Vector3(0.14, 3.1, 0.14), Color(0.35, 0.36, 0.38), 0.6)
	_add_visual_box(tower, Vector3(0.0, plat_h + 3.15, 0.0), Vector3(4.9, 0.16, 4.9), Color(0.28, 0.38, 0.32), 0.72)

	# Guaranteed Sniper Rifle pickup right on the elevated perch!
	var sniper_wp: Area3D = WeaponPickupScript.new()
	sniper_wp.position = origin + Vector3(0.0, plat_h + 0.25, 0.0)
	add_child(sniper_wp)
	sniper_wp.setup_pickup(6, "Sniper Rifle", Color(0.26, 0.95, 0.56))

	# Register perch vantage position AND vertical ladder climb route for Player & AI snipers!
	var rot_b := Basis(Vector3.UP, deg_to_rad(yaw_deg))
	var deck_pt := origin + Vector3(0.0, plat_h + 0.30, 0.0)
	var ladder_bot := origin + rot_b * Vector3(0.0, 0.12, -2.68)
	var ladder_top := origin + rot_b * Vector3(0.0, plat_h + 0.28, -2.52)
	var face_vec := origin - ladder_bot
	var face_yaw := atan2(-face_vec.x, -face_vec.z)
	WorldSim.sniper_perches.append(deck_pt)
	WorldSim.sniper_perch_routes.append({
		"deck": deck_pt,
		"ladder_bottom": ladder_bot,
		"ladder_top": ladder_top,
		"face_yaw": face_yaw,
	})

func _build_team_base_arch(origin: Vector3, team_col: Color, yaw_deg: float = 0.0) -> void:
	# Sightline-Shielded Team Stronghold Archway + Protective Anti-Spawn-Kill Concrete Bunker Walls!
	var arch := Node3D.new()
	arch.position = origin
	arch.rotation_degrees.y = yaw_deg
	_nav_region.add_child(arch)
	var concrete := PBRMaterials.make_concrete(Color(0.82, 0.82, 0.84))
	var bunker_mat := PBRMaterials.make_concrete(Color(0.56, 0.56, 0.54))
	_add_static_box_mat(arch, Vector3(-5.8, 3.6, 0.0), Vector3(0.75, 7.2, 0.75), concrete)
	_add_static_box_mat(arch, Vector3(5.8, 3.6, 0.0),  Vector3(0.75, 7.2, 0.75), concrete)
	_add_visual_box(arch, Vector3(0.0, 6.9, 0.0), Vector3(12.6, 1.15, 0.9), team_col, 0.45)
	# Protective L-shaped anti-spawn-kill concrete walls flanking the base exit (blocks long-range sniping!)
	_add_static_box_mat(arch, Vector3(-6.2, 1.45, -5.2), Vector3(4.6, 2.9, 0.45), bunker_mat)
	_add_static_box_mat(arch, Vector3(6.2, 1.45, -5.2),  Vector3(4.6, 2.9, 0.45), bunker_mat)
	_add_static_box_mat(arch, Vector3(0.0, 1.45, 5.8),   Vector3(14.0, 2.9, 0.45), bunker_mat)
	# Glowing team beacon bar on top of the archway (pops with Filmic Bloom!)
	var beacon := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = Vector3(11.4, 0.25, 0.35)
	beacon.mesh = bm
	beacon.position = Vector3(0.0, 7.62, 0.0)
	var bmat := StandardMaterial3D.new()
	bmat.albedo_color = team_col.lightened(0.3)
	bmat.emission_enabled = true
	bmat.emission = team_col
	bmat.emission_energy_multiplier = 3.2
	beacon.material_override = bmat
	arch.add_child(beacon)

func _build_street_tricycle(origin: Vector3, yaw_deg: float, accent: Color) -> void:
	# Iconic Filipino Motorized Tricycle (motorcycle + sidecar canopy + wheels!)
	var tri := Node3D.new()
	tri.position = origin
	tri.rotation_degrees.y = yaw_deg
	_nav_region.add_child(tri)
	var body_mat := StandardMaterial3D.new()
	body_mat.albedo_color = accent
	body_mat.roughness = 0.42
	body_mat.metallic = 0.35
	_add_static_box_mat(tri, Vector3(0.45, 0.62, 0.0), Vector3(1.05, 0.72, 1.65), body_mat)
	_add_visual_box(tri, Vector3(0.45, 1.52, 0.0), Vector3(1.12, 0.10, 1.72), Color(0.92, 0.94, 0.96), 0.5)
	_add_visual_box(tri, Vector3(-0.35, 0.58, 0.0), Vector3(0.32, 0.62, 1.85), Color(0.14, 0.15, 0.16), 0.5)
	for wp in [Vector3(-0.35, 0.28, -0.75), Vector3(-0.35, 0.28, 0.75), Vector3(0.98, 0.28, 0.10)]:
		_add_visual_box(tri, wp, Vector3(0.14, 0.56, 0.56), Color(0.10, 0.10, 0.11), 0.90)

func _build_food_cart(origin: Vector3, umbrella_col: Color) -> void:
	# Filipino Street-Food / Fishball Cart with colorful beach umbrella!
	var cart := Node3D.new()
	cart.position = origin
	_nav_region.add_child(cart)
	_add_static_box_mat(cart, Vector3(0.0, 0.58, 0.0), Vector3(1.45, 0.92, 0.82), PBRMaterials.make_concrete(Color(0.56, 0.36, 0.18)))
	_add_visual_box(cart, Vector3(0.0, 1.08, 0.0), Vector3(1.52, 0.08, 0.88), Color(0.84, 0.86, 0.88), 0.35)
	_add_visual_box(cart, Vector3(0.0, 1.75, 0.0), Vector3(0.07, 1.45, 0.07), Color(0.75, 0.76, 0.78), 0.40)
	var umb := MeshInstance3D.new()
	var cm := CylinderMesh.new()
	cm.top_radius = 0.08
	cm.bottom_radius = 1.25
	cm.height = 0.42
	cm.radial_segments = 8
	umb.mesh = cm
	umb.position = Vector3(0.0, 2.52, 0.0)
	var umat := StandardMaterial3D.new()
	umat.albedo_color = umbrella_col
	umat.roughness = 0.72
	umb.material_override = umat
	cart.add_child(umb)

func _is_inside_building_pad(wx: float, wz: float, margin: float = 0.85) -> bool:
	var pt := Vector2(wx, wz)
	for r in _building_pads:
		if r.grow(margin).has_point(pt):
			return true
	return false

func _build_bush_cluster(origin: Vector3) -> void:
	if _is_inside_building_pad(origin.x, origin.z, 1.1):
		return
	# Multi-tone layered tropical fern/shrub frond clusters (replaces plain spheres!)
	var bush := Node3D.new()
	bush.position = origin
	add_child(bush)
	var deep_leaf := StandardMaterial3D.new()
	deep_leaf.albedo_color = Color(0.12, 0.34, 0.12)
	deep_leaf.roughness = 0.84
	var bright_leaf := StandardMaterial3D.new()
	bright_leaf.albedo_color = Color(0.22, 0.48, 0.16)
	bright_leaf.roughness = 0.78
	for i in range(11):
		var ang := float(i) * (TAU / 11.0) + randf_range(-0.15, 0.15)
		var is_upper := (i % 2 == 0)
		var frond := MeshInstance3D.new()
		var bm := BoxMesh.new()
		var flen := randf_range(0.75, 1.15) if not is_upper else randf_range(0.55, 0.88)
		bm.size = Vector3(0.24, 0.05, flen)
		frond.mesh = bm
		frond.material_override = bright_leaf if is_upper else deep_leaf
		var dist := flen * 0.42
		frond.position = Vector3(sin(ang) * dist, 0.42 if is_upper else 0.22, cos(ang) * dist)
		frond.rotation_degrees = Vector3(-28.0 if is_upper else -10.0, rad_to_deg(ang), randf_range(-10.0, 10.0))
		frond.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		bush.add_child(frond)

func _build_road_puddle(pos: Vector3, sz: Vector2) -> void:
	var pud := MeshInstance3D.new()
	var qm := QuadMesh.new()
	qm.size = sz
	pud.mesh = qm
	pud.rotation_degrees.x = -90.0
	pud.position = pos
	pud.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color(0.14, 0.19, 0.25, 0.54)
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mat.roughness = 0.04
	mat.metallic = 0.28
	var grad := GradientTexture2D.new()
	grad.fill = GradientTexture2D.FILL_RADIAL
	grad.fill_from = Vector2(0.5, 0.5)
	grad.fill_to = Vector2(0.5, 0.02)
	var g := Gradient.new()
	g.set_color(0, Color(1, 1, 1, 1))
	g.add_point(0.68, Color(1, 1, 1, 0.85))
	g.set_color(1, Color(1, 1, 1, 0))
	grad.gradient = g
	mat.albedo_texture = grad
	pud.material_override = mat
	add_child(pud)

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
				var p0 := Vector3(lerpf(x0, x1, t0), 5.05 - sin(t0 * PI) * 0.28, 4.2 + z_off)
				var p1 := Vector3(lerpf(x0, x1, t1), 5.05 - sin(t1 * PI) * 0.28, 4.2 + z_off)
				_add_catenary_seg(p0, p1, 0.028, wire_mat)
		# Colorful drooping fiesta banderitas + nylon rope connecting their tops!
		var flags_count := 10
		for fi in range(flags_count):
			var t0: float = float(fi) / float(flags_count)
			var t1: float = float(fi + 1) / float(flags_count)
			var rp0 := Vector3(lerpf(x0, x1, t0), 5.14 - sin(t0 * PI) * 0.65, 4.2)
			var rp1 := Vector3(lerpf(x0, x1, t1), 5.14 - sin(t1 * PI) * 0.65, 4.2)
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
			flag.position = Vector3(fx, fy, 4.2)
			flag.rotation_degrees = Vector3(0.0, 0.0, 180.0)
			flag.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
			add_child(flag)

	# Warm golden-hour streetlamp light pools along the central intersection boulevard
	for lx in [-26.0, -8.0, 8.0, 26.0]:
		var lamp := OmniLight3D.new()
		lamp.light_color = Color(1.0, 0.80, 0.48)
		lamp.light_energy = 1.65
		lamp.omni_range = 14.5
		lamp.omni_attenuation = 1.6
		lamp.shadow_enabled = false
		lamp.distance_fade_enabled = true
		lamp.distance_fade_begin = 32.0
		lamp.distance_fade_length = 12.0
		lamp.position = Vector3(lx, 5.1, 4.2)
		add_child(lamp)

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
	m.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(m)
	m.global_position = p0.lerp(p1, 0.5)
	m.look_at(p1, Vector3.UP)

func _build_instanced_grass_tufts() -> void:
	# Single GPU-instanced MultiMeshInstance3D draw call for 1,400 swaying 3D tropical grass tufts!
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var w := 0.34
	var h := 0.32
	for ang_deg in [0.0, 60.0, 120.0]:
		var rad := deg_to_rad(ang_deg)
		var dx := cos(rad) * w * 0.5
		var dz := sin(rad) * w * 0.5
		var p0 := Vector3(-dx, 0.0, -dz)
		var p1 := Vector3(dx, 0.0, dz)
		var p2 := Vector3(dx, h, dz)
		var p3 := Vector3(-dx, h, -dz)
		st.set_uv(Vector2(0.0, 1.0)); st.add_vertex(p0)
		st.set_uv(Vector2(1.0, 1.0)); st.add_vertex(p1)
		st.set_uv(Vector2(1.0, 0.0)); st.add_vertex(p2)
		st.set_uv(Vector2(0.0, 1.0)); st.add_vertex(p0)
		st.set_uv(Vector2(1.0, 0.0)); st.add_vertex(p2)
		st.set_uv(Vector2(0.0, 0.0)); st.add_vertex(p3)
	st.generate_normals()
	var grass_mesh := st.commit()
	var gmat := ShaderMaterial.new()
	gmat.shader = GrassTuftShader
	grass_mesh.surface_set_material(0, gmat)

	var positions: Array[Vector3] = []
	var rng := RandomNumberGenerator.new()
	rng.seed = 424242
	for _attempt in range(3600):
		if positions.size() >= 1400:
			break
		var gx := rng.randf_range(-118.0, 118.0)
		var gz := rng.randf_range(-78.0, 54.0)
		# Keep off asphalt roads, sidewalks, basketball court & immediate house pads
		if gz >= 1.8 and gz <= 17.2:
			continue
		if gz >= -57.5 and gz <= -46.5:
			continue
		if absf(gx) <= 7.8 or (absf(absf(gx) - 68.0) <= 5.8):
			continue
		if gx >= -53.0 and gx <= -29.0 and gz >= 18.0 and gz <= 40.0:
			continue
		if gz >= -12.5 and gz <= 2.5 and absf(gx) < 112.0:
			continue
		if gz >= -40.0 and gz <= -18.0 and absf(gx) < 62.0 and absf(gx) > 10.0:
			continue
		if _is_inside_building_pad(gx, gz, 0.95):
			continue
		positions.append(Vector3(gx, 0.02, gz))

	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.use_colors = true
	mm.mesh = grass_mesh
	mm.instance_count = positions.size()
	for i in range(positions.size()):
		var yaw := rng.randf_range(0.0, TAU)
		var sc := rng.randf_range(0.75, 1.55)
		var basis := Basis(Vector3.UP, yaw).scaled(Vector3(sc, sc * rng.randf_range(0.82, 1.25), sc))
		mm.set_instance_transform(i, Transform3D(basis, positions[i]))
		var tint := Color(rng.randf_range(0.84, 1.15), rng.randf_range(0.88, 1.16), rng.randf_range(0.75, 1.05))
		mm.set_instance_color(i, tint)

	var mmi := MultiMeshInstance3D.new()
	mmi.name = "InstancedGrassTufts"
	mmi.multimesh = mm
	mmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	mmi.visibility_range_end = 78.0
	mmi.visibility_range_end_margin = 10.0
	_grass_mmi = mmi
	add_child(mmi)

func _spawn_box_multimesh(parent: Node3D, mesh_name: String, box_size: Vector3, mat: Material, xforms: Array[Transform3D], vis_end: float = 0.0) -> MultiMeshInstance3D:
	var bm := BoxMesh.new()
	bm.size = box_size
	bm.material = mat
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.mesh = bm
	mm.instance_count = xforms.size()
	for i in range(xforms.size()):
		mm.set_instance_transform(i, xforms[i])
	var mmi := MultiMeshInstance3D.new()
	mmi.name = mesh_name
	mmi.multimesh = mm
	mmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	if vis_end > 0.0:
		mmi.visibility_range_end = vis_end
	parent.add_child(mmi)
	return mmi

func _build_boulevard_curbs_and_clutter() -> void:
	# GPU-Instanced concrete curb stones & dark iron storm-drain grates (2 MultiMesh draw calls!)
	var curb_mat := PBRMaterials.make_concrete(Color(0.54, 0.54, 0.52))
	var drain_mat := StandardMaterial3D.new()
	drain_mat.albedo_color = Color(0.14, 0.15, 0.16)
	drain_mat.roughness = 0.58
	drain_mat.metallic = 0.72
	var curb_xforms: Array[Transform3D] = []
	var drain_xforms: Array[Transform3D] = []
	for seg_x in [-108.0, -86.0, -40.0, -22.0, 22.0, 40.0, 86.0, 108.0]:
		for cz in [4.38, 14.62]:
			curb_xforms.append(Transform3D(Basis.IDENTITY, Vector3(seg_x, 0.08, cz)))
			drain_xforms.append(Transform3D(Basis.IDENTITY, Vector3(seg_x, 0.045, cz + (0.34 if cz < 9.5 else -0.34))))
	_spawn_box_multimesh(self, "BoulevardCurbsMMI", Vector3(16.0, 0.14, 0.24), curb_mat, curb_xforms)
	_spawn_box_multimesh(self, "StormDrainsMMI", Vector3(0.72, 0.03, 0.44), drain_mat, drain_xforms, 75.0)

	# Street-level wooden crates & terracotta potted plants outside Sari-Sari stores, timber houses & villas!
	var crate_mat := StandardMaterial3D.new()
	crate_mat.albedo_color = Color(0.56, 0.39, 0.22)
	crate_mat.roughness = 0.88
	var pot_mat := StandardMaterial3D.new()
	pot_mat.albedo_color = Color(0.68, 0.32, 0.18)
	pot_mat.roughness = 0.82
	var leaf_mat := StandardMaterial3D.new()
	leaf_mat.albedo_color = Color(0.18, 0.46, 0.16)
	leaf_mat.roughness = 0.84
	for cpos in [
		Vector3(-19.0, 0.10, 2.2), Vector3(-11.2, 0.10, 2.2), Vector3(18.0, 0.10, 2.2),
		Vector3(50.2, 0.10, 2.2),  Vector3(-34.0, 0.10, 16.5), Vector3(4.5, 0.10, 17.0),
		Vector3(-44.0, 0.10, -60.0), Vector3(44.0, 0.10, -60.0), Vector3(-24.0, 0.10, -21.5),
		Vector3(28.0, 0.10, -21.5),
	]:
		var cr := MeshInstance3D.new()
		var cm := BoxMesh.new()
		cm.size = Vector3(0.72, 0.62, 0.72)
		cr.mesh = cm
		cr.material_override = crate_mat
		cr.position = cpos + Vector3(0.0, 0.31, 0.0)
		cr.rotation_degrees.y = randf_range(-18.0, 18.0)
		add_child(cr)
		var pot := MeshInstance3D.new()
		var pm := CylinderMesh.new()
		pm.top_radius = 0.24
		pm.bottom_radius = 0.17
		pm.height = 0.36
		pm.radial_segments = 8
		pot.mesh = pm
		pot.material_override = pot_mat
		pot.position = cpos + Vector3(0.75, 0.18, 0.15)
		pot.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		pot.visibility_range_end = 65.0
		add_child(pot)
		var plant := MeshInstance3D.new()
		var sm := SphereMesh.new()
		sm.radius = 0.28
		sm.height = 0.42
		sm.radial_segments = 7
		sm.rings = 4
		plant.mesh = sm
		plant.material_override = leaf_mat
		plant.position = cpos + Vector3(0.75, 0.48, 0.15)
		plant.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		plant.visibility_range_end = 65.0
		add_child(plant)

func _add_destructible_wall(parent: Node3D, pos: Vector3, size: Vector3, color: Color, p_house_id: int = -1, p_floor: int = 0, p_is_wood: bool = false) -> DestructibleWall:
	var wall := DestructibleWall.new()
	wall.position = pos * _bldg_scale
	parent.add_child(wall)
	wall.setup_box(size * _bldg_scale, color, p_house_id, p_floor, true, false, false, true, p_is_wood)
	return wall

func _add_destructible_slab(parent: Node3D, pos: Vector3, size: Vector3, color: Color, p_house_id: int, p_floor: int, p_is_roof: bool, p_is_wood: bool = false) -> DestructibleWall:
	var slab := DestructibleWall.new()
	slab.position = pos * _bldg_scale
	parent.add_child(slab)
	var scaled_sz := size * _bldg_scale
	slab.setup_box(scaled_sz, color, p_house_id, p_floor, false, not p_is_roof, p_is_roof, false, p_is_wood)
	if not p_is_roof and pos.y < 1.0 and scaled_sz.x >= 3.0 and scaled_sz.z >= 3.0:
		var wp := slab.global_position
		var pad_w := maxf(scaled_sz.x, scaled_sz.z) if absf(parent.rotation_degrees.y) > 40.0 else scaled_sz.x
		var pad_d := maxf(scaled_sz.x, scaled_sz.z) if absf(parent.rotation_degrees.y) > 40.0 else scaled_sz.z
		_building_pads.append(Rect2(wp.x - pad_w * 0.5, wp.z - pad_d * 0.5, pad_w, pad_d))
	return slab

func _add_shatterable_window(parent: Node3D, pos: Vector3, size: Vector3) -> ShatterableWindow:
	var win := ShatterableWindow.new()
	win.position = pos * _bldg_scale
	parent.add_child(win)
	win.setup_window(size * _bldg_scale)
	return win

func _add_static_box_mat(parent: Node3D, pos: Vector3, size: Vector3, mat: Material) -> void:
	var body := StaticBody3D.new()
	body.position = pos * _bldg_scale
	body.collision_layer = 1
	body.collision_mask = 1 | 2
	var mesh := MeshInstance3D.new()
	var box := BoxMesh.new()
	var scaled_sz := size * _bldg_scale
	box.size = scaled_sz
	mesh.mesh = box
	mesh.material_override = mat
	body.add_child(mesh)
	var col := CollisionShape3D.new()
	var shape := BoxShape3D.new()
	shape.size = scaled_sz
	col.shape = shape
	body.add_child(col)
	parent.add_child(body)
	# Record ground-level building foundation footprints so grass & bushes NEVER poke through concrete slabs!
	if body.position.y < 1.2 and scaled_sz.x >= 3.0 and scaled_sz.z >= 3.0:
		var wp := body.global_position
		var pad_w := maxf(scaled_sz.x, scaled_sz.z) if absf(parent.rotation_degrees.y) > 40.0 else scaled_sz.x
		var pad_d := maxf(scaled_sz.x, scaled_sz.z) if absf(parent.rotation_degrees.y) > 40.0 else scaled_sz.z
		_building_pads.append(Rect2(wp.x - pad_w * 0.5, wp.z - pad_d * 0.5, pad_w, pad_d))

func _add_visual_box(parent: Node3D, pos: Vector3, size: Vector3, color: Color, roughness: float) -> MeshInstance3D:
	var mesh := MeshInstance3D.new()
	mesh.position = pos * _bldg_scale
	var scaled_sz := size * _bldg_scale
	var box := BoxMesh.new()
	box.size = scaled_sz
	mesh.mesh = box
	var mat_key := "%s_%.2f" % [color.to_html(false), roughness]
	var mat: StandardMaterial3D
	if _visual_mat_cache.has(mat_key):
		mat = _visual_mat_cache[mat_key]
	else:
		mat = StandardMaterial3D.new()
		mat.albedo_color = color
		mat.roughness = roughness
		_visual_mat_cache[mat_key] = mat
	mesh.material_override = mat
	# Auto-cull shadow pass on flat road markings, thin trim, and tiny decorative boxes (huge GPU win!)
	if scaled_sz.y <= 0.16 or maxf(scaled_sz.x, maxf(scaled_sz.y, scaled_sz.z)) <= 0.85:
		mesh.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	parent.add_child(mesh)
	return mesh

func _spawn_fighters() -> void:
	# 10 Fighters (5v5 Default TDM): Diagonally Opposite Shielded Bases (SW Blue vs NE Red) + 5 Tactical Roles!
	var configs := [
		# BLUE SQUAD (Team 0 — South-West Shielded Corner Base, facing North-East!)
		{ "name": "Vanguard (You)", "player": true,  "team": 0, "role": "assault",     "pos": Vector3(-108.0, 0.2, 46.0),  "col": Color(0.16, 0.68, 1.0) },
		{ "name": "Apex",           "player": false, "team": 0, "role": "north_flank", "pos": Vector3(-102.0, 0.2, 48.0),  "col": Color(0.16, 0.68, 1.0) },
		{ "name": "Nova",           "player": false, "team": 0, "role": "south_flank", "pos": Vector3(-112.0, 0.2, 40.0),  "col": Color(0.16, 0.68, 1.0) },
		{ "name": "Ghost",          "player": false, "team": 0, "role": "sniper",      "pos": Vector3(-100.0, 0.2, 40.0),  "col": Color(0.16, 0.68, 1.0) },
		{ "name": "Echo",           "player": false, "team": 0, "role": "demo",        "pos": Vector3(-108.0, 0.2, 36.0),  "col": Color(0.16, 0.68, 1.0) },
		# RED SQUAD (Team 1 — North-East Shielded Corner Base, facing South-West!)
		{ "name": "Viper",          "player": false, "team": 1, "role": "assault",     "pos": Vector3(108.0, 0.2, -70.0),  "col": Color(0.96, 0.22, 0.22) },
		{ "name": "Blaze",          "player": false, "team": 1, "role": "north_flank", "pos": Vector3(102.0, 0.2, -72.0),  "col": Color(0.96, 0.22, 0.22) },
		{ "name": "Titan",          "player": false, "team": 1, "role": "south_flank", "pos": Vector3(112.0, 0.2, -64.0),  "col": Color(0.96, 0.22, 0.22) },
		{ "name": "Reaper",         "player": false, "team": 1, "role": "sniper",      "pos": Vector3(100.0, 0.2, -64.0),  "col": Color(0.96, 0.22, 0.22) },
		{ "name": "Havoc",          "player": false, "team": 1, "role": "demo",        "pos": Vector3(108.0, 0.2, -60.0),  "col": Color(0.96, 0.22, 0.22) },
	]
	for cfg in configs:
		var f := FighterController.new()
		f.fighter_name = cfg.name
		f.is_player = cfg.player
		f.team_id = int(cfg.team)
		f.ai_role = String(cfg.role)
		f.accent_color = cfg.col
		f.position = cfg.pos
		add_child(f)
		if cfg.player:
			_player = f
			_player.weapon_picked_up.connect(func(wlabel: String) -> void:
				_on_disaster_status("EQUIPPED %s! (Max 2 weapons — [1]-[7] to switch)" % wlabel.to_upper())
			)

func _make_liquid_glass_panel(corner_r: float, tint: Color, rim_col: Color, pad_h: int = 16, pad_v: int = 10) -> Dictionary:
	var panel := PanelContainer.new()
	panel.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var empty_sb := StyleBoxEmpty.new()
	panel.add_theme_stylebox_override("panel", empty_sb)

	var glass_bg := ColorRect.new()
	glass_bg.mouse_filter = Control.MOUSE_FILTER_IGNORE
	glass_bg.color = Color.WHITE
	var mat := ShaderMaterial.new()
	mat.shader = LiquidGlassShader
	mat.set_shader_parameter("glass_tint", tint)
	mat.set_shader_parameter("rim_color", rim_col)
	mat.set_shader_parameter("corner_radius", corner_r)
	mat.set_shader_parameter("blur_lod", 2.8)
	mat.set_shader_parameter("blur_radius", 4.2)
	mat.set_shader_parameter("refraction_strength", 0.0055)
	glass_bg.material = mat
	glass_bg.resized.connect(func() -> void:
		mat.set_shader_parameter("panel_size", glass_bg.size)
	)
	panel.add_child(glass_bg)

	var margin := MarginContainer.new()
	margin.mouse_filter = Control.MOUSE_FILTER_IGNORE
	margin.add_theme_constant_override("margin_left", pad_h)
	margin.add_theme_constant_override("margin_right", pad_h)
	margin.add_theme_constant_override("margin_top", pad_v)
	margin.add_theme_constant_override("margin_bottom", pad_v)
	panel.add_child(margin)
	return { "panel": panel, "content": margin, "mat": mat }

func _style_glass_label(lbl: Label, font_size: int = 13) -> void:
	lbl.add_theme_font_size_override("font_size", font_size)
	lbl.add_theme_color_override("font_shadow_color", Color(0.0, 0.0, 0.0, 0.72))
	lbl.add_theme_constant_override("shadow_offset_x", 1)
	lbl.add_theme_constant_override("shadow_offset_y", 1)

func _setup_hud() -> void:
	var canvas := CanvasLayer.new()
	add_child(canvas)

	# Dynamic tactical crosshair + target-hover color + CoD-style X hitmarker
	_crosshair_hud = CrosshairHUDScript.new()
	canvas.add_child(_crosshair_hud)

	# Live Battlefield-style Tactical Minimap Radar (Top-Right Liquid Glass!)
	var minimap: Control = MinimapHUDScript.new()
	minimap.set("player", _player)
	canvas.add_child(minimap)

	# Hold-[TAB] 5v5 Tactical Scoreboard & First-to-30 Victory Banner!
	var scoreboard: Control = ScoreboardHUDScript.new()
	canvas.add_child(scoreboard)

	# --- LIQUID GLASS TOP-LEFT STATUS & KILL-FEED CARD ---
	var tl_glass := _make_liquid_glass_panel(16.0, Color(0.06, 0.10, 0.16, 0.44), Color(0.92, 0.97, 1.0, 0.52), 16, 11)
	var panel: PanelContainer = tl_glass["panel"]
	panel.position = Vector2(18, 16)
	canvas.add_child(panel)

	var vbox := VBoxContainer.new()
	vbox.add_theme_constant_override("separation", 3)
	(tl_glass["content"] as MarginContainer).add_child(vbox)

	_hud_mode = Label.new()
	_style_glass_label(_hud_mode, 13)
	_hud_mode.text = "MODE: %s  [M] Switch" % WorldSim.get_mode_label()
	vbox.add_child(_hud_mode)

	_hud_hp = Label.new()
	_style_glass_label(_hud_hp, 13)
	_hud_hp.text = "Kills: 0  |  FPS: 60"
	vbox.add_child(_hud_hp)

	_hud_weapon = Label.new()
	_style_glass_label(_hud_weapon, 13)
	_hud_weapon.text = "[1] Fists (0/2 Weapons — Scavenge!)"
	_hud_weapon.modulate = Color(0.65, 0.94, 1.0)
	vbox.add_child(_hud_weapon)

	_hud_controls = Label.new()
	_style_glass_label(_hud_controls, 12)
	_hud_controls.text = "WASD | Q Cover | RMB+C Roll | T Smoke | G Frag | R Reload | TAB Score | E Use"
	_hud_controls.modulate = Color(0.84, 0.90, 0.96)
	vbox.add_child(_hud_controls)

	_hud_feed = Label.new()
	_style_glass_label(_hud_feed, 12)
	_hud_feed.text = "Scavenge weapons or breach walls with LPG & RPG-7!"
	_hud_feed.modulate = Color(1.0, 0.86, 0.40)
	vbox.add_child(_hud_feed)

	# --- LIQUID GLASS TOP-CENTER COMPACT 5v5 SCORE PILL ---
	var pill_glass := _make_liquid_glass_panel(22.0, Color(0.06, 0.10, 0.16, 0.42), Color(0.95, 0.98, 1.0, 0.60), 22, 8)
	_hud_score_pill = pill_glass["panel"]
	_hud_score_pill.set_anchors_preset(Control.PRESET_CENTER_TOP)
	_hud_score_pill.offset_left = -172.0
	_hud_score_pill.offset_right = 172.0
	_hud_score_pill.offset_top = 14.0
	_hud_score_pill.offset_bottom = 56.0
	canvas.add_child(_hud_score_pill)

	var pill_hb := HBoxContainer.new()
	pill_hb.alignment = BoxContainer.ALIGNMENT_CENTER
	pill_hb.add_theme_constant_override("separation", 14)
	(pill_glass["content"] as MarginContainer).add_child(pill_hb)

	_hud_blue_score = Label.new()
	_hud_blue_score.text = "BLUE  0"
	_style_glass_label(_hud_blue_score, 18)
	_hud_blue_score.modulate = Color(0.36, 0.84, 1.0)
	pill_hb.add_child(_hud_blue_score)

	var pill_mid := Label.new()
	pill_mid.text = "|  FIRST TO 30  |"
	_style_glass_label(pill_mid, 12)
	pill_mid.modulate = Color(0.90, 0.94, 0.98, 0.90)
	pill_hb.add_child(pill_mid)

	_hud_red_score = Label.new()
	_hud_red_score.text = "0  RED"
	_style_glass_label(_hud_red_score, 18)
	_hud_red_score.modulate = Color(1.0, 0.42, 0.38)
	pill_hb.add_child(_hud_red_score)

	# --- LIQUID GLASS BOTTOM-RIGHT WEAPON, AMMO & HP CARD ---
	var card_glass := _make_liquid_glass_panel(18.0, Color(0.06, 0.10, 0.16, 0.42), Color(0.70, 0.92, 1.0, 0.56), 16, 12)
	_hud_ammo_card = card_glass["panel"]
	_hud_ammo_glass_mat = card_glass["mat"]
	_hud_ammo_card.set_anchors_preset(Control.PRESET_BOTTOM_RIGHT)
	_hud_ammo_card.offset_left = -268.0
	_hud_ammo_card.offset_right = -18.0
	_hud_ammo_card.offset_top = -106.0
	_hud_ammo_card.offset_bottom = -18.0
	canvas.add_child(_hud_ammo_card)

	var card_vb := VBoxContainer.new()
	card_vb.add_theme_constant_override("separation", 7)
	(card_glass["content"] as MarginContainer).add_child(card_vb)

	var card_top := HBoxContainer.new()
	card_vb.add_child(card_top)

	_hud_ammo_weapon = Label.new()
	_hud_ammo_weapon.text = "FISTS"
	_hud_ammo_weapon.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_style_glass_label(_hud_ammo_weapon, 15)
	_hud_ammo_weapon.modulate = Color(0.84, 0.95, 1.0)
	card_top.add_child(_hud_ammo_weapon)

	_hud_ammo_count = Label.new()
	_hud_ammo_count.text = "∞"
	_style_glass_label(_hud_ammo_count, 22)
	_hud_ammo_count.modulate = Color(1.0, 0.96, 0.84)
	card_top.add_child(_hud_ammo_count)

	var hp_bg := ColorRect.new()
	hp_bg.custom_minimum_size = Vector2(216, 8)
	hp_bg.color = Color(1.0, 1.0, 1.0, 0.16)
	card_vb.add_child(hp_bg)

	_hud_hp_bar_fill = ColorRect.new()
	_hud_hp_bar_fill.position = Vector2.ZERO
	_hud_hp_bar_fill.size = Vector2(216, 8)
	_hud_hp_bar_fill.color = Color(0.24, 0.92, 0.56)
	hp_bg.add_child(_hud_hp_bar_fill)

func _process(_delta: float) -> void:
	if _player != null and is_instance_valid(_player):
		if _crosshair_hud != null:
			_crosshair_hud.visible = not WorldSim.is_sandbox()
			_crosshair_hud.set_aim_state(_player.is_hovering_enemy, _player.is_aiming_ads, _player.weapon_slot == FighterController.WeaponSlot.SNIPER)
		if _hud_hp != null:
			if WorldSim.is_sandbox():
				_hud_hp.text = "SANDBOX GOD CAMERA  |  Fighters: %d  |  Fires: %d  |  FPS: %d" % [
					WorldSim.fighters.size(),
					get_tree().get_nodes_in_group("fire_hazards").size(),
					Engine.get_frames_per_second()
				]
			elif WorldSim.is_tdm():
				var shield_tag := "  [SHIELD %.1fs]" % _player.spawn_protection if _player.spawn_protection > 0.0 else ""
				var ko_tag := "  [RESPAWN %.1fs]" % _player.respawn_timer if _player.is_ko else ""
				_hud_hp.text = "Kills: %d  |  HP: %d%%  |  FPS: %d%s%s" % [
					int(WorldSim.scores.get(_player.fighter_name, 0)),
					int(round(_player.hp)),
					Engine.get_frames_per_second(),
					shield_tag,
					ko_tag
				]
				_hud_hp.modulate = Color(0.45, 0.94, 1.0) if _player.spawn_protection > 0.0 else (Color(1.0, 0.32, 0.26) if _player.hp < 35.0 else Color.WHITE)
			else:
				var shield_tag_dm := "  [SHIELD %.1fs]" % _player.spawn_protection if _player.spawn_protection > 0.0 else ""
				_hud_hp.text = "Kills: %d  |  HP: %d%%  |  FPS: %d%s" % [
					int(WorldSim.scores.get(_player.fighter_name, 0)),
					int(round(_player.hp)),
					Engine.get_frames_per_second(),
					shield_tag_dm
				]
		if _hud_weapon != null:
			if WorldSim.is_sandbox() and _sandbox_ctrl != null:
				_hud_weapon.text = "SANDBOX: %s  ([1]-[6] Tools)" % _sandbox_ctrl.get_tool_label()
			else:
				var veh_tag := " [JEEPNEY]" if _player.driving_vehicle != null else ""
				var cover_tag := " [IN COVER — RMB PEEK]" if _player.is_in_cover else ""
				var burn_tag := " [BURNING!]" if _player.burn_timer > 0.0 else ""
				_hud_weapon.text = "%s%s%s%s" % [_player.get_inventory_hud_text(), cover_tag, veh_tag, burn_tag]
		if _hud_score_pill != null:
			_hud_score_pill.visible = WorldSim.is_tdm() and not WorldSim.is_sandbox()
			if _hud_blue_score != null:
				_hud_blue_score.text = "BLUE  %d" % int(WorldSim.team_scores.get(0, 0))
			if _hud_red_score != null:
				_hud_red_score.text = "%d  RED" % int(WorldSim.team_scores.get(1, 0))
		if _hud_ammo_card != null:
			_hud_ammo_card.visible = not WorldSim.is_sandbox()
			if _hud_ammo_weapon != null:
				_hud_ammo_weapon.text = _player.get_weapon_label()
			if _hud_ammo_count != null:
				if _player.reload_timer > 0.0:
					_hud_ammo_count.text = "RELOAD..."
					_hud_ammo_count.modulate = Color(1.0, 0.65, 0.22)
				elif FighterController.MAG_CAPACITIES.has(_player.weapon_slot):
					var cur_m: int = int(_player.ammo_in_mag.get(_player.weapon_slot, 0))
					var max_m: int = int(FighterController.MAG_CAPACITIES[_player.weapon_slot])
					_hud_ammo_count.text = "%d / %d" % [cur_m, max_m]
					_hud_ammo_count.modulate = Color(1.0, 0.30, 0.26) if cur_m <= maxi(1, max_m / 5) else Color(1.0, 0.96, 0.82)
				else:
					_hud_ammo_count.text = "∞"
					_hud_ammo_count.modulate = Color(0.65, 0.92, 1.0)
			if _hud_hp_bar_fill != null:
				var hp_frac := clampf(_player.hp / maxf(1.0, _player.max_hp), 0.0, 1.0)
				_hud_hp_bar_fill.size.x = 216.0 * hp_frac
				if _player.spawn_protection > 0.0:
					_hud_hp_bar_fill.color = Color(0.32, 0.88, 1.0)
				else:
					_hud_hp_bar_fill.color = Color(1.0, 0.28, 0.24) if hp_frac < 0.35 else (Color(1.0, 0.78, 0.20) if hp_frac < 0.65 else Color(0.24, 0.92, 0.56))
			if _hud_ammo_glass_mat != null:
				if _player.spawn_protection > 0.0:
					_hud_ammo_glass_mat.set_shader_parameter("rim_color", Color(0.40, 0.92, 1.0, 0.85))
				else:
					_hud_ammo_glass_mat.set_shader_parameter("rim_color", Color(0.75, 0.92, 1.0, 0.56))

func _sync_mode_ui() -> void:
	var is_sb := WorldSim.is_sandbox()
	if _sandbox_ctrl != null:
		_sandbox_ctrl.set_sandbox_active(is_sb)
	if _player != null and is_instance_valid(_player):
		_player.set_player_camera_active(not is_sb)
	if _hud_mode != null:
		_hud_mode.text = "MODE: %s  [M] Switch" % WorldSim.get_mode_label()
	if _hud_controls != null:
		if is_sb:
			_hud_controls.text = "LMB Tool | RMB Look | WASD+Q/E Fly | V Cut | P AI | R Reset"
		else:
			_hud_controls.text = "WASD | Q Cover | RMB+C Roll | T Smoke | G Frag | R Reload | TAB Score | E Use"

func _on_sandbox_tool_changed(label: String) -> void:
	if _hud_weapon != null and WorldSim.is_sandbox():
		_hud_weapon.text = "SANDBOX TOOL: %s   ([1] Fire | [2] Water | [3] C4 | [4] LPG | [5] Spawn Bot | [6] Meteor)" % label

func _push_feed(msg: String) -> void:
	_feed_lines.append(msg)
	while _feed_lines.size() > 3:
		_feed_lines.pop_front()
	if _hud_feed != null:
		_hud_feed.text = "\n".join(_feed_lines)

func _on_disaster_status(msg: String) -> void:
	_push_feed(msg)

func _on_player_hit(was_kill: bool, is_headshot: bool = false) -> void:
	if _crosshair_hud != null:
		_crosshair_hud.trigger_hitmarker(was_kill, is_headshot)

func _on_player_damaged(amount: float) -> void:
	if _crosshair_hud != null:
		_crosshair_hud.trigger_damage_vignette(clampf(amount / 40.0, 0.35, 1.0))

func _on_player_callout(text: String, col: Color) -> void:
	if _crosshair_hud != null:
		_crosshair_hud.trigger_callout(text, col)

func _on_player_dir_hit(rel_angle: float) -> void:
	if _crosshair_hud != null:
		_crosshair_hud.trigger_directional_damage(rel_angle)

func _on_player_shell_shocked(strength: float) -> void:
	if _crosshair_hud != null:
		_crosshair_hud.trigger_shell_shock_flash(strength)

func _on_mode_changed(_new_mode: int) -> void:
	_sync_mode_ui()

func _on_kill_recorded(killer_name: String, victim_name: String, weapon: String) -> void:
	_push_feed("%s eliminated %s (%s)" % [killer_name, victim_name, weapon])
	if _player != null and killer_name != _player.fighter_name:
		SoundFX.play_ui("radio_chirp", -13.5, randf_range(0.94, 1.06))

func _on_building_collapsed(house_id: int, floor_index: int) -> void:
	_push_feed("HOUSE %d STRUCTURAL COLLAPSE! (Floor %d load-bearing failure!)" % [house_id + 1, floor_index + 1])
	SoundFX.play_ui("radio_chirp", -11.0, 0.88)
