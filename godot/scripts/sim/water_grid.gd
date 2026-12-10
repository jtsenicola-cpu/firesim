class_name WaterGrid
extends Node3D
## Volume-Conserving Shallow-Water Heightfield Simulation (ported from engine/fluid-grid.js).
## Coupled directly to TerrainDeformer so water sprayed from the Watergun [4], Sandbox Water Hose [2],
## or Flash Flood [F3] physically spreads, flows downhill into blast craters, pools, extinguishes fires,
## and drives wading/swimming currents & buoyancy!

const NX: int = 64
const NZ: int = 64
const MIN_X: float = -110.0
const MAX_X: float = 110.0
const MIN_Z: float = -90.0
const MAX_Z: float = 95.0
const CELL_X: float = (MAX_X - MIN_X) / float(NX)
const CELL_Z: float = (MAX_Z - MIN_Z) / float(NZ)

const HOUSE_CENTERS_X := [-48.0, -31.5, 22.0, 38.5]
const HOUSE_CENTER_Z: float = -3.8
const FLOOR_HEIGHT: float = 4.5

var _depth: PackedFloat32Array = PackedFloat32Array()
var _bed: PackedFloat32Array = PackedFloat32Array()
var _qx: PackedFloat32Array = PackedFloat32Array() ## (NX+1) * NZ horizontal flux
var _qz: PackedFloat32Array = PackedFloat32Array() ## NX * (NZ+1) vertical flux
var _has_water: bool = false
var _mesh_inst: MeshInstance3D = null
var _array_mesh: ArrayMesh = null
var _upper_pools: Dictionary = {} ## "hid_fl" -> { hid, fl, depth, mesh, waterfall }
var _sim_accum: float = 0.0
var _fire_accum: float = 0.0

func _ready() -> void:
	_depth.resize(NX * NZ)
	_bed.resize(NX * NZ)
	_qx.resize((NX + 1) * NZ)
	_qz.resize(NX * (NZ + 1))
	refresh_bed_from_terrain()

	_mesh_inst = MeshInstance3D.new()
	_mesh_inst.name = "ShallowWaterMesh"
	_mesh_inst.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	_array_mesh = ArrayMesh.new()
	_mesh_inst.mesh = _array_mesh
	var mat := StandardMaterial3D.new()
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mat.vertex_color_use_as_albedo = true
	mat.roughness = 0.08
	mat.metallic = 0.14
	mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	_mesh_inst.material_override = mat
	add_child(_mesh_inst)
	_init_upper_floor_pools()

	WorldSim.register_water_grid(self)

func _init_upper_floor_pools() -> void:
	var pool_mat := StandardMaterial3D.new()
	pool_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	pool_mat.albedo_color = Color(0.16, 0.58, 0.78, 0.68)
	pool_mat.roughness = 0.08
	pool_mat.metallic = 0.14

	var fall_mat := StandardMaterial3D.new()
	fall_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	fall_mat.albedo_color = Color(0.58, 0.88, 0.98, 0.56)
	fall_mat.roughness = 0.10

	for hid in range(HOUSE_CENTERS_X.size()):
		var hx: float = HOUSE_CENTERS_X[hid]
		for fl in [1, 2]:
			var key := "%d_%d" % [hid, fl]
			var floor_y := float(fl) * FLOOR_HEIGHT + 0.18
			var pm := MeshInstance3D.new()
			var bm := BoxMesh.new()
			bm.size = Vector3(6.1, 0.10, 5.65)
			pm.mesh = bm
			pm.position = Vector3(hx + 1.1, floor_y, HOUSE_CENTER_Z)
			pm.visible = false
			pm.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
			pm.material_override = pool_mat
			add_child(pm)

			# Cascading waterfall sheet at stairwell lip when upper floor drains downward!
			var wf := MeshInstance3D.new()
			var wb := BoxMesh.new()
			wb.size = Vector3(0.28, FLOOR_HEIGHT, 1.8)
			wf.mesh = wb
			wf.position = Vector3(hx - 2.0, floor_y - FLOOR_HEIGHT * 0.5, HOUSE_CENTER_Z + 0.2)
			wf.visible = false
			wf.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
			wf.material_override = fall_mat
			add_child(wf)

			_upper_pools[key] = { "hid": hid, "fl": fl, "depth": 0.0, "floor_y": floor_y, "mesh": pm, "waterfall": wf }

func _find_house_index_at(wx: float, wz: float) -> int:
	if absf(wz - HOUSE_CENTER_Z) > 3.1:
		return -1
	for i in range(HOUSE_CENTERS_X.size()):
		if absf(wx - HOUSE_CENTERS_X[i]) <= 4.3:
			return i
	return -1

func _is_upper_slab_intact(hid: int, fl: int) -> bool:
	var entry: Dictionary = WorldSim.house_structures.get(hid, {})
	if entry.is_empty():
		return true
	var collapsed: Dictionary = entry.get("collapsed", {})
	if bool(collapsed.get(fl - 1, false)):
		return false
	for e in entry.get("elements", []):
		if is_instance_valid(e) and not bool(e.get("is_destroyed")):
			if bool(e.get("is_slab")) and int(e.get("floor_index")) == fl - 1:
				return true
	return false

func refresh_bed_from_terrain() -> void:
	var terr: Node = WorldSim.get_terrain()
	for iz in range(NZ):
		var wz := MIN_Z + (float(iz) + 0.5) * CELL_Z
		for ix in range(NX):
			var wx := MIN_X + (float(ix) + 0.5) * CELL_X
			var h: float = terr.get_height_at(wx, wz) if (terr != null and is_instance_valid(terr)) else 0.0
			_bed[iz * NX + ix] = h

func add_water_at(world_pos: Vector3, volume_m3: float, splash_radius: float = 1.6) -> void:
	# Route upper-story water onto Floor 2 or Floor 3 pools if sprayed onto an upper floor!
	if world_pos.y >= 2.2:
		var hid := _find_house_index_at(world_pos.x, world_pos.z)
		if hid >= 0:
			var fl := 2 if world_pos.y >= 5.2 else 1
			var key := "%d_%d" % [hid, fl]
			if _upper_pools.has(key) and _is_upper_slab_intact(hid, fl):
				var pool: Dictionary = _upper_pools[key]
				var area := 6.1 * 5.65
				pool["depth"] = minf(1.25, float(pool["depth"]) + volume_m3 / area * 2.2)
				return

	var r := maxf(0.8, splash_radius)
	var min_ix := maxi(0, int(floor((world_pos.x - r - MIN_X) / CELL_X)))
	var max_ix := mini(NX - 1, int(ceil((world_pos.x + r - MIN_X) / CELL_X)))
	var min_iz := maxi(0, int(floor((world_pos.z - r - MIN_Z) / CELL_Z)))
	var max_iz := mini(NZ - 1, int(ceil((world_pos.z + r - MIN_Z) / CELL_Z)))
	var weights: Array[float] = []
	var indices: Array[int] = []
	var sum_w := 0.0
	for iz in range(min_iz, max_iz + 1):
		var wz := MIN_Z + (float(iz) + 0.5) * CELL_Z
		for ix in range(min_ix, max_ix + 1):
			var wx := MIN_X + (float(ix) + 0.5) * CELL_X
			var d := Vector2(wx - world_pos.x, wz - world_pos.z).length()
			if d <= r:
				var w := 1.0 - (d / r) * 0.65
				weights.append(w)
				indices.append(iz * NX + ix)
				sum_w += w
	if sum_w <= 0.0001:
		return
	var cell_area := CELL_X * CELL_Z
	for k in range(indices.size()):
		var add_h := (volume_m3 * (weights[k] / sum_w)) / cell_area
		_depth[indices[k]] = minf(3.2, _depth[indices[k]] + add_h)
	_has_water = true

func inject_flash_flood_bore(depth_add: float = 0.68) -> void:
	# Inject a surging flood wave along the western edge & boulevard!
	for iz in range(NZ):
		var wz := MIN_Z + (float(iz) + 0.5) * CELL_Z
		var on_street := wz >= 1.5 and wz <= 14.5
		for ix in range(0, 14):
			var idx := iz * NX + ix
			_depth[idx] = minf(2.6, _depth[idx] + depth_add * (1.25 if on_street else 0.72))
			_qx[iz * (NX + 1) + ix + 1] += 3.8 if on_street else 1.8
	_has_water = true

func sample_water_at(wx: float, wz: float, wy: float = 0.0) -> Dictionary:
	# Check upper-story floor pools first if sampling at upper-floor elevation!
	if wy >= 2.2:
		var hid := _find_house_index_at(wx, wz)
		if hid >= 0:
			var fl := 2 if wy >= 5.2 else 1
			var key := "%d_%d" % [hid, fl]
			if _upper_pools.has(key):
				var pool: Dictionary = _upper_pools[key]
				var d_up: float = float(pool["depth"])
				if d_up > 0.015:
					return { "depth": d_up, "surface_y": float(pool["floor_y"]) + d_up, "flow_x": -0.6, "flow_z": 0.0 }

	if not _has_water or wx < MIN_X or wx > MAX_X or wz < MIN_Z or wz > MAX_Z:
		return { "depth": 0.0, "surface_y": -10.0, "flow_x": 0.0, "flow_z": 0.0 }
	var ix := clampi(int(floor((wx - MIN_X) / CELL_X)), 0, NX - 1)
	var iz := clampi(int(floor((wz - MIN_Z) / CELL_Z)), 0, NZ - 1)
	var idx := iz * NX + ix
	var d := _depth[idx]
	if d <= 0.01:
		return { "depth": 0.0, "surface_y": _bed[idx], "flow_x": 0.0, "flow_z": 0.0 }
	var fx := 0.5 * (_qx[iz * (NX + 1) + ix] + _qx[iz * (NX + 1) + ix + 1]) / maxf(0.15, d)
	var fz := 0.5 * (_qz[iz * NX + ix] + _qz[(iz + 1) * NX + ix]) / maxf(0.15, d)
	return {
		"depth": d,
		"surface_y": _bed[idx] + d,
		"flow_x": clampf(fx, -8.0, 8.0),
		"flow_z": clampf(fz, -8.0, 8.0)
	}

func _physics_process(delta: float) -> void:
	_step_upper_floor_pools(delta)
	_step_object_buoyancy(delta)

	if not _has_water:
		return
	_sim_accum += delta
	if _sim_accum >= 0.04:
		var dt := minf(_sim_accum, 0.05)
		_sim_accum = 0.0
		_step_shallow_water(dt * 0.5)
		_step_shallow_water(dt * 0.5)
		_rebuild_water_mesh()

	# Suppress ground & upper-floor fires standing in water (4 Hz)
	_fire_accum += delta
	if _fire_accum >= 0.25:
		_fire_accum = 0.0
		for fire in get_tree().get_nodes_in_group("fire_hazards"):
			if not is_instance_valid(fire):
				continue
			var fp := (fire as Node3D).global_position
			var w := sample_water_at(fp.x, fp.z, fp.y)
			if float(w["depth"]) > 0.03 and fp.y <= float(w["surface_y"]) + 0.35:
				fire.suppress_with_water(0.95)

func _step_upper_floor_pools(delta: float) -> void:
	for key in _upper_pools.keys():
		var pool: Dictionary = _upper_pools[key]
		var d: float = float(pool["depth"])
		var pm: MeshInstance3D = pool["mesh"]
		var wf: MeshInstance3D = pool["waterfall"]
		if d <= 0.01:
			pm.visible = false
			wf.visible = false
			continue

		var hid: int = int(pool["hid"])
		var fl: int = int(pool["fl"])
		var intact := _is_upper_slab_intact(hid, fl)
		var drain_rate := 0.0
		if not intact:
			# Breached floor slab drains rapidly downward into the story below!
			drain_rate = minf(d, 0.85 * delta)
		elif d > 0.22:
			# Stairwell overflow drains gently into the lower floor as a cascading waterfall!
			drain_rate = minf(d - 0.20, 0.14 * delta)

		if drain_rate > 0.0005:
			d = maxf(0.0, d - drain_rate)
			var vol := drain_rate * (6.1 * 5.65)
			var hx: float = HOUSE_CENTERS_X[hid]
			if fl == 2:
				add_water_at(Vector3(hx + 1.0, 3.5, HOUSE_CENTER_Z), vol, 2.2)
			else:
				add_water_at(Vector3(hx - 1.5, 0.1, HOUSE_CENTER_Z + 0.2), vol, 2.6)
			wf.visible = true
		else:
			wf.visible = false

		pool["depth"] = maxf(0.0, d - 0.002 * delta)
		if float(pool["depth"]) > 0.012:
			pm.visible = true
			var h_vis := maxf(0.04, float(pool["depth"]))
			pm.scale.y = h_vis / 0.10
			pm.position.y = float(pool["floor_y"]) + h_vis * 0.5
		else:
			pm.visible = false
			wf.visible = false

func _step_object_buoyancy(delta: float) -> void:
	# Archimedes Buoyancy & hydrodynamic drag/current on RigidBody3D rubble, timber planks & ragdolls!
	# Ported from engine/buoyancy.js: wood (density ~0.55) floats & drifts; concrete (density ~2.2) sinks with drag.
	var rubble_list: Array = []
	rubble_list.append_array(WorldSim.get_persistent_rubble())
	rubble_list.append_array(get_tree().get_nodes_in_group("furniture_props"))
	for rb in rubble_list:
		if not is_instance_valid(rb) or not (rb is RigidBody3D):
			continue
		var body := rb as RigidBody3D
		var pos := body.global_position
		var w := sample_water_at(pos.x, pos.z, pos.y)
		var depth: float = float(w["depth"])
		if depth <= 0.04:
			continue
		var surf_y: float = float(w["surface_y"])
		var submerge := surf_y - pos.y
		if submerge <= -0.05:
			continue
		var density: float = float(body.get_meta("buoyant_density", 1.8))
		var sub_frac := clampf((submerge + 0.12) / 0.28, 0.0, 1.0)
		# Upward Archimedes buoyancy force: (water_density / body_density) * mass * g * sub_frac
		var buoy_accel := (1.0 / maxf(0.25, density)) * 9.81 * sub_frac
		body.apply_central_force(Vector3.UP * (buoy_accel * body.mass))
		# Hydrodynamic water drag & flow-current advection
		var flow := Vector3(float(w["flow_x"]), 0.0, float(w["flow_z"]))
		var rel_vel := flow - body.linear_velocity
		body.apply_central_force(Vector3(rel_vel.x, -body.linear_velocity.y * 1.4, rel_vel.z) * (body.mass * 2.8 * sub_frac))
		body.angular_velocity *= exp(-3.2 * sub_frac * delta)

	# Also float active Euphoria ragdoll chests/hips in deep water!
	for f in WorldSim.fighters:
		if not is_instance_valid(f) or not f.is_ko:
			continue
		var rag: Node = f.get("_ragdoll")
		if rag == null or not bool(rag.get("is_active")):
			continue
		var pbs: Dictionary = rag.get("_phys_bones")
		for bname in ["Hips_16", "Chest_8", "Head_6"]:
			var pb: PhysicalBone3D = pbs.get(bname, null)
			if pb == null or not is_instance_valid(pb):
				continue
			var w := sample_water_at(pb.global_position.x, pb.global_position.z, pb.global_position.y)
			var surf_y: float = float(w["surface_y"])
			if float(w["depth"]) > 0.25 and pb.global_position.y < surf_y - 0.08:
				var lift := clampf((surf_y - pb.global_position.y) * 14.0, 0.0, 12.0)
				pb.linear_velocity.y = lerpf(pb.linear_velocity.y, lift * 0.35, clampf(delta * 6.0, 0.0, 1.0))
				pb.linear_velocity.x = lerpf(pb.linear_velocity.x, float(w["flow_x"]) * 0.7, clampf(delta * 3.0, 0.0, 1.0))
				pb.linear_velocity.z = lerpf(pb.linear_velocity.z, float(w["flow_z"]) * 0.7, clampf(delta * 3.0, 0.0, 1.0))

func _step_shallow_water(dt: float) -> void:
	var g := 9.81
	var damp := exp(-1.35 * dt)
	var max_d := 0.0

	# 1. Update X fluxes between horizontally adjacent cells
	for iz in range(NZ):
		var row_c := iz * NX
		var row_q := iz * (NX + 1)
		for ix in range(1, NX):
			var dL := _depth[row_c + ix - 1]
			var dR := _depth[row_c + ix]
			if dL <= 0.002 and dR <= 0.002:
				_qx[row_q + ix] = 0.0
				continue
			var hL := _bed[row_c + ix - 1] + dL
			var hR := _bed[row_c + ix] + dR
			var avg_d := maxf(0.02, 0.5 * (dL + dR))
			var q := _qx[row_q + ix] * damp - g * avg_d * ((hR - hL) / CELL_X) * dt
			var max_q := 0.42 * (dL if q > 0.0 else dR) * CELL_X / maxf(0.005, dt)
			_qx[row_q + ix] = clampf(q, -max_q, max_q)

	# 2. Update Z fluxes between vertically adjacent cells
	for iz in range(1, NZ):
		var row_u := (iz - 1) * NX
		var row_d := iz * NX
		for ix in range(NX):
			var dU := _depth[row_u + ix]
			var dD := _depth[row_d + ix]
			if dU <= 0.002 and dD <= 0.002:
				_qz[row_d + ix] = 0.0
				continue
			var hU := _bed[row_u + ix] + dU
			var hD := _bed[row_d + ix] + dD
			var avg_d := maxf(0.02, 0.5 * (dU + dD))
			var q := _qz[row_d + ix] * damp - g * avg_d * ((hD - hU) / CELL_Z) * dt
			var max_q := 0.42 * (dU if q > 0.0 else dD) * CELL_Z / maxf(0.005, dt)
			_qz[row_d + ix] = clampf(q, -max_q, max_q)

	# 3. Integrate depth conservatively + gentle drainage/evaporation on open map edges
	for iz in range(NZ):
		var row_c := iz * NX
		var row_q := iz * (NX + 1)
		var is_edge_z := (iz == 0 or iz == NZ - 1)
		for ix in range(NX):
			var idx := row_c + ix
			var q_in_x := _qx[row_q + ix] - _qx[row_q + ix + 1]
			var q_in_z := _qz[idx] - _qz[idx + NX]
			var nd := _depth[idx] + (q_in_x / CELL_X + q_in_z / CELL_Z) * dt
			if is_edge_z or ix == 0 or ix == NX - 1:
				nd *= exp(-0.85 * dt)
			else:
				# Gentle soil seepage so small puddles slowly dry while deep crater pools linger
				nd = maxf(0.0, nd - 0.004 * dt)
			_depth[idx] = clampf(nd, 0.0, 3.2)
			if _depth[idx] > max_d:
				max_d = _depth[idx]

	if max_d < 0.008:
		_has_water = false
		_array_mesh.clear_surfaces()

func _rebuild_water_mesh() -> void:
	var verts := PackedVector3Array()
	var norms := PackedVector3Array()
	var cols := PackedColorArray()

	var shallow_col := Color(0.55, 0.84, 0.94, 0.52)
	var deep_col := Color(0.08, 0.36, 0.52, 0.82)

	for iz in range(NZ - 1):
		var wz0 := MIN_Z + (float(iz) + 0.5) * CELL_Z
		var wz1 := wz0 + CELL_Z
		for ix in range(NX - 1):
			var i00 := iz * NX + ix
			var i10 := i00 + 1
			var i01 := i00 + NX
			var i11 := i01 + 1
			var d00 := _depth[i00]
			var d10 := _depth[i10]
			var d01 := _depth[i01]
			var d11 := _depth[i11]
			if d00 < 0.015 and d10 < 0.015 and d01 < 0.015 and d11 < 0.015:
				continue

			var wx0 := MIN_X + (float(ix) + 0.5) * CELL_X
			var wx1 := wx0 + CELL_X
			var y00 := _bed[i00] + maxf(d00, 0.005) + 0.02
			var y10 := _bed[i10] + maxf(d10, 0.005) + 0.02
			var y01 := _bed[i01] + maxf(d01, 0.005) + 0.02
			var y11 := _bed[i11] + maxf(d11, 0.005) + 0.02

			var v00 := Vector3(wx0, y00, wz0)
			var v10 := Vector3(wx1, y10, wz0)
			var v01 := Vector3(wx0, y01, wz1)
			var v11 := Vector3(wx1, y11, wz1)

			var c00 := shallow_col.lerp(deep_col, clampf(d00 / 0.85, 0.0, 1.0))
			var c10 := shallow_col.lerp(deep_col, clampf(d10 / 0.85, 0.0, 1.0))
			var c01 := shallow_col.lerp(deep_col, clampf(d01 / 0.85, 0.0, 1.0))
			var c11 := shallow_col.lerp(deep_col, clampf(d11 / 0.85, 0.0, 1.0))
			c00.a *= clampf(d00 / 0.05, 0.0, 1.0)
			c10.a *= clampf(d10 / 0.05, 0.0, 1.0)
			c01.a *= clampf(d01 / 0.05, 0.0, 1.0)
			c11.a *= clampf(d11 / 0.05, 0.0, 1.0)

			var nA := (v10 - v00).cross(v01 - v00).normalized()
			if nA.y < 0.0:
				nA = -nA
			var nB := (v10 - v11).cross(v01 - v11).normalized()
			if nB.y < 0.0:
				nB = -nB

			verts.append(v00); verts.append(v10); verts.append(v01)
			norms.append(nA);  norms.append(nA);  norms.append(nA)
			cols.append(c00);  cols.append(c10);  cols.append(c01)

			verts.append(v10); verts.append(v11); verts.append(v01)
			norms.append(nB);  norms.append(nB);  norms.append(nB)
			cols.append(c10);  cols.append(c11);  cols.append(c01)

	_array_mesh.clear_surfaces()
	if verts.is_empty():
		return
	var arrays := []
	arrays.resize(Mesh.ARRAY_MAX)
	arrays[Mesh.ARRAY_VERTEX] = verts
	arrays[Mesh.ARRAY_NORMAL] = norms
	arrays[Mesh.ARRAY_COLOR] = cols
	_array_mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
