class_name CompartmentThermal
extends Node3D
## Multi-Story Compartment Thermal, Oxygen Depletion, Ventilation Flashover & Ceiling Smoke Layer Solver
## (ported from engine/thermal.js + building.js smokeLayers).
## - Tracks Temperature (C), Oxygen (0.06..0.21), and Descending Ceiling Smoke Layer per (house_id, floor)
## - Sealed fires deplete O2 & fill rooms with dark smoke; breaking a window or wall restores O2 -> FLASHOVER!

signal flashover_triggered(house_id: int, floor_index: int)

const HOUSE_CENTERS_X := [-34.0, -22.5, 16.0, 27.5]
const HOUSE_CENTER_Z: float = -1.6
const FLOOR_HEIGHT: float = 3.0
const AMBIENT_TEMP: float = 22.0
const FLASHOVER_TEMP: float = 480.0

var rooms: Dictionary = {} ## "hid_fl" -> { hid, fl, temp, o2, smoke, flashover_done, smoke_mesh, smoke_mat }
var _accum: float = 0.0

func _ready() -> void:
	for hid in range(HOUSE_CENTERS_X.size()):
		var hx: float = HOUSE_CENTERS_X[hid]
		for fl in range(3):
			var key := "%d_%d" % [hid, fl]
			var ceil_y := float(fl + 1) * FLOOR_HEIGHT - 0.12
			var sm := MeshInstance3D.new()
			var bm := BoxMesh.new()
			bm.size = Vector3(7.7, 0.20, 5.4)
			sm.mesh = bm
			sm.position = Vector3(hx, ceil_y, HOUSE_CENTER_Z)
			sm.visible = false
			sm.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
			var mat := StandardMaterial3D.new()
			mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
			mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
			mat.albedo_color = Color(0.08, 0.08, 0.09, 0.0)
			sm.material_override = mat
			add_child(sm)
			rooms[key] = {
				"hid": hid,
				"fl": fl,
				"temp": AMBIENT_TEMP,
				"o2": 0.21,
				"smoke": 0.0,
				"flashover_done": false,
				"ceil_y": ceil_y,
				"smoke_mesh": sm,
				"smoke_mat": mat
			}
	WorldSim.register_compartment_thermal(self)

func get_room_state_at(pos: Vector3) -> Dictionary:
	var hid := _find_house(pos.x, pos.z)
	if hid < 0 or pos.y < -0.2 or pos.y > 9.5:
		return {}
	var fl := clampi(int(floor(pos.y / FLOOR_HEIGHT)), 0, 2)
	return rooms.get("%d_%d" % [hid, fl], {})

func _find_house(wx: float, wz: float) -> int:
	if absf(wz - HOUSE_CENTER_Z) > 3.1:
		return -1
	for i in range(HOUSE_CENTERS_X.size()):
		if absf(wx - HOUSE_CENTERS_X[i]) <= 4.3:
			return i
	return -1

func _count_ventilation(hid: int, fl: int) -> float:
	# Sealed room = 0.15; each broken window or destroyed wall increases O2 inflow!
	var intact_windows := 0
	var hx: float = HOUSE_CENTERS_X[hid]
	var min_y := float(fl) * FLOOR_HEIGHT
	var max_y := min_y + FLOOR_HEIGHT
	for win in get_tree().get_nodes_in_group("shatterable_windows"):
		if is_instance_valid(win):
			var wp := (win as Node3D).global_position
			if absf(wp.x - hx) <= 4.3 and wp.y >= min_y and wp.y <= max_y:
				intact_windows += 1
	var expected_wins := 1 if fl == 0 else 2
	var broken_wins := maxi(0, expected_wins - intact_windows)
	return clampf(0.16 + float(broken_wins) * 0.42, 0.16, 1.0)

func _physics_process(delta: float) -> void:
	_accum += delta
	if _accum < 0.25:
		return
	var dt := _accum
	_accum = 0.0

	# Count active fires per compartment
	var fire_power: Dictionary = {}
	for fire in get_tree().get_nodes_in_group("fire_hazards"):
		if not is_instance_valid(fire):
			continue
		var fp := (fire as Node3D).global_position
		var hid := _find_house(fp.x, fp.z)
		if hid >= 0 and fp.y >= -0.2 and fp.y <= 9.2:
			var fl := clampi(int(floor(fp.y / FLOOR_HEIGHT)), 0, 2)
			var k := "%d_%d" % [hid, fl]
			fire_power[k] = float(fire_power.get(k, 0.0)) + float(fire.get("intensity"))

	for key in rooms.keys():
		var r: Dictionary = rooms[key]
		var hid: int = int(r["hid"])
		var fl: int = int(r["fl"])
		var f_pow: float = float(fire_power.get(key, 0.0))
		var vent := _count_ventilation(hid, fl)
		var o2: float = float(r["o2"])
		var temp: float = float(r["temp"])
		var smoke: float = float(r["smoke"])

		# Oxygen balance: fire consumes O2, broken windows/breaches replenish O2
		var burn_factor := clampf((o2 - 0.06) / 0.15, 0.12, 1.0)
		o2 = clampf(o2 - f_pow * 0.022 * burn_factor * dt + (0.21 - o2) * (0.14 + vent * 0.72) * dt, 0.06, 0.21)

		# Heat buildup & convective cooling
		var heat_in := f_pow * 155.0 * burn_factor
		# Convective heat rise from floor below!
		if fl > 0:
			var below_r: Dictionary = rooms.get("%d_%d" % [hid, fl - 1], {})
			if not below_r.is_empty():
				var below_t: float = float(below_r["temp"])
				if below_t > temp + 15.0:
					heat_in += (below_t - temp) * 0.32
		var cool := (temp - AMBIENT_TEMP) * (0.06 + vent * 0.14)
		temp = clampf(temp + (heat_in - cool) * dt, AMBIENT_TEMP, 920.0)

		# Descending ceiling smoke layer (thickens in low-O2 fires, vents out when windows shatter!)
		var smoke_in := f_pow * (0.28 + (1.0 - burn_factor) * 0.25)
		smoke = clampf(smoke + (smoke_in - smoke * (0.08 + vent * 0.22)) * dt, 0.0, 1.0)

		# Flashover / Backdraft check: hot room gets fresh O2 -> ignites all furniture on this floor!
		if temp >= FLASHOVER_TEMP and o2 >= 0.15 and not bool(r["flashover_done"]):
			r["flashover_done"] = true
			flashover_triggered.emit(hid, fl)
			for furn in get_tree().get_nodes_in_group("furniture_props"):
				if is_instance_valid(furn) and int(furn.get("house_id")) == hid and int(furn.get("floor_index")) == fl:
					furn.ignite(null)

		r["o2"] = o2
		r["temp"] = temp
		r["smoke"] = smoke

		# Update descending ceiling smoke layer visual
		var sm: MeshInstance3D = r["smoke_mesh"]
		var mat: StandardMaterial3D = r["smoke_mat"]
		if smoke > 0.04:
			sm.visible = true
			var thick := clampf(smoke * 1.45, 0.15, 1.55)
			sm.scale.y = thick / 0.20
			sm.position.y = float(r["ceil_y"]) - thick * 0.5
			mat.albedo_color = Color(0.08, 0.075, 0.075, clampf(smoke * 0.64, 0.0, 0.68))
		else:
			sm.visible = false
