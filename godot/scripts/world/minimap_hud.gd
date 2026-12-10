extends Control
## Sleek Battlefield-style Tactical Minimap Radar (Top-Right HUD).
## Displays the 340m Barangay Town road grid, Blue/Red Team Bases, live allies/enemies, fires, and player heading.

const MAP_SIZE: float = 192.0
const WORLD_SPAN: float = 280.0 ## Covers -140..+140m across the Barangay Town
const LiquidGlassShader := preload("res://shaders/liquid_glass.gdshader")

var player: Node = null

func _ready() -> void:
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	set_anchors_preset(Control.PRESET_TOP_RIGHT)
	offset_left = -(MAP_SIZE + 18.0)
	offset_top = 14.0
	offset_right = -18.0
	offset_bottom = 14.0 + MAP_SIZE

	# Real-time frosted Liquid Glass backdrop behind the tactical radar
	var glass := ColorRect.new()
	glass.mouse_filter = Control.MOUSE_FILTER_IGNORE
	glass.show_behind_parent = true
	glass.set_anchors_preset(Control.PRESET_FULL_RECT)
	var mat := ShaderMaterial.new()
	mat.shader = LiquidGlassShader
	mat.set_shader_parameter("glass_tint", Color(0.05, 0.09, 0.15, 0.46))
	mat.set_shader_parameter("rim_color", Color(0.86, 0.95, 1.0, 0.60))
	mat.set_shader_parameter("corner_radius", 20.0)
	mat.set_shader_parameter("blur_lod", 2.8)
	mat.set_shader_parameter("blur_radius", 4.2)
	mat.set_shader_parameter("panel_size", Vector2(MAP_SIZE, MAP_SIZE))
	glass.material = mat
	add_child(glass)

func _process(_delta: float) -> void:
	queue_redraw()

func _world_to_map(wx: float, wz: float) -> Vector2:
	var nx := clampf((wx / WORLD_SPAN) + 0.5, 0.04, 0.96)
	var nz := clampf((wz / WORLD_SPAN) + 0.5, 0.04, 0.96)
	return Vector2(nx * MAP_SIZE, nz * MAP_SIZE)

func _draw() -> void:
	# Road grid (Main Boulevard, North Market St, Central & Side Avenues)
	var road_col := Color(0.86, 0.92, 0.98, 0.28)
	var ew_main_y := _world_to_map(0.0, 9.5).y
	var ew_north_y := _world_to_map(0.0, -52.0).y
	var ns_c_x := _world_to_map(0.0, 0.0).x
	var ns_w_x := _world_to_map(-68.0, 0.0).x
	var ns_e_x := _world_to_map(68.0, 0.0).x
	draw_line(Vector2(6.0, ew_main_y), Vector2(MAP_SIZE - 6.0, ew_main_y), road_col, 7.0)
	draw_line(Vector2(18.0, ew_north_y), Vector2(MAP_SIZE - 18.0, ew_north_y), road_col, 4.5)
	draw_line(Vector2(ns_c_x, 12.0), Vector2(ns_c_x, MAP_SIZE - 12.0), road_col, 6.0)
	draw_line(Vector2(ns_w_x, 22.0), Vector2(ns_w_x, MAP_SIZE - 22.0), road_col, 4.0)
	draw_line(Vector2(ns_e_x, 22.0), Vector2(ns_e_x, MAP_SIZE - 22.0), road_col, 4.0)

	# Diagonally Opposite Stronghold Markers (SW Blue Base & NE Red Base!)
	var blue_base := _world_to_map(-106.0, 44.0)
	var red_base := _world_to_map(106.0, -68.0)
	draw_circle(blue_base, 8.5, Color(0.14, 0.58, 1.0, 0.32))
	draw_arc(blue_base, 8.5, 0.0, TAU, 18, Color(0.24, 0.72, 1.0, 0.95), 1.6)
	draw_circle(red_base, 8.5, Color(0.95, 0.18, 0.18, 0.32))
	draw_arc(red_base, 8.5, 0.0, TAU, 18, Color(1.0, 0.28, 0.24, 0.95), 1.6)

	# Elevated Sniper Perches (crisp white diamond icons!)
	for perch in WorldSim.sniper_perches:
		var pp := _world_to_map(perch.x, perch.z)
		var dpts := PackedVector2Array([pp + Vector2(0, -4.5), pp + Vector2(4.5, 0), pp + Vector2(0, 4.5), pp + Vector2(-4.5, 0)])
		draw_colored_polygon(dpts, Color(0.95, 0.98, 1.0, 0.92))

	# Available Weapon Pickups (small gold loot blips!)
	for wp in get_tree().get_nodes_in_group("weapon_pickups"):
		if is_instance_valid(wp) and bool(wp.get("is_available")):
			var wpos := (wp as Node3D).global_position
			draw_circle(_world_to_map(wpos.x, wpos.z), 2.1, Color(1.0, 0.88, 0.22, 0.85))

	# Active fires (orange blips)
	for fire in get_tree().get_nodes_in_group("fire_hazards"):
		if is_instance_valid(fire):
			var fp := (fire as Node3D).global_position
			draw_circle(_world_to_map(fp.x, fp.z), 3.0, Color(1.0, 0.56, 0.12, 0.9))

	# Driveable Jeepneys (light gray-gold rectangles)
	for veh in get_tree().get_nodes_in_group("driveable_vehicles"):
		if is_instance_valid(veh):
			var vp := (veh as Node3D).global_position
			var mp := _world_to_map(vp.x, vp.z)
			draw_rect(Rect2(mp - Vector2(3.5, 2.2), Vector2(7.0, 4.4)), Color(0.92, 0.88, 0.65, 0.9), true)

	# Live fighters (Blue allies, Red enemies, Gold directional player arrow!)
	for f in WorldSim.fighters:
		if not is_instance_valid(f) or f.is_ko:
			continue
		var p3 := (f as Node3D).global_position
		var mp := _world_to_map(p3.x, p3.z)
		if f == player:
			var yaw: float = float(f.get("_aim_yaw"))
			var fwd := Vector2(-sin(yaw), -cos(yaw)).normalized()
			var right := Vector2(-fwd.y, fwd.x)
			var pts := PackedVector2Array([
				mp + fwd * 7.5,
				mp - fwd * 5.0 + right * 4.8,
				mp - fwd * 5.0 - right * 4.8,
			])
			draw_colored_polygon(pts, Color(1.0, 0.86, 0.14, 1.0))
		else:
			var is_enemy := (not WorldSim.is_tdm()) or (int(f.get("team_id")) == 1)
			var blip_col := Color(1.0, 0.22, 0.20, 0.98) if is_enemy else Color(0.18, 0.76, 1.0, 0.98)
			draw_circle(mp, 4.0, blip_col)
			draw_arc(mp, 4.0, 0.0, TAU, 12, Color(0.05, 0.07, 0.10, 0.9), 1.0)
