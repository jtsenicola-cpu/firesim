class_name TerrainDeformer
extends StaticBody3D
## Real-time Blast Crater Terrain Deformer (ported from engine/terrain.js).
## Uses a subdivided ArrayMesh + live HeightMapShape3D collision covering the entire Barangay arena
## (grass, sidewalks, and asphalt boulevard baked into vertex colors so blasts carve straight through the road!).

const TerrainShader := preload("res://shaders/terrain_pbr.gdshader")
const GRID_RES: int = 112 ## 112x112 cells (~3.0m spacing over 340m Barangay town!)
const WORLD_SIZE: float = 340.0
const HALF_SIZE: float = WORLD_SIZE * 0.5
const MAX_CRATER_DEPTH: float = -2.4

var _heights: PackedFloat32Array = PackedFloat32Array()
var _base_heights: PackedFloat32Array = PackedFloat32Array()
var _scorch: PackedFloat32Array = PackedFloat32Array()
var _base_colors: PackedColorArray = PackedColorArray()

var _mesh_inst: MeshInstance3D = null
var _array_mesh: ArrayMesh = null
var _col_shape: CollisionShape3D = null
var _hm_shape: HeightMapShape3D = null
var _dirty: bool = false

func _ready() -> void:
	collision_layer = 1
	collision_mask = 1 | 2 | 4 | 8
	_init_grid()
	_build_nodes()
	_rebuild_mesh_and_collider()
	WorldSim.register_terrain(self)

func _init_grid() -> void:
	var verts_per_side := GRID_RES + 1
	var total := verts_per_side * verts_per_side
	_heights.resize(total)
	_base_heights.resize(total)
	_scorch.resize(total)
	_base_colors.resize(total)

	var grass_col := Color(0.27, 0.41, 0.19)
	var asphalt_col := Color(0.18, 0.19, 0.21)
	var sidewalk_col := Color(0.60, 0.60, 0.58)
	var curb_col := Color(0.50, 0.50, 0.49)

	for iz in range(verts_per_side):
		var wz := -HALF_SIZE + (float(iz) / float(GRID_RES)) * WORLD_SIZE
		for ix in range(verts_per_side):
			var wx := -HALF_SIZE + (float(ix) / float(GRID_RES)) * WORLD_SIZE
			var idx := iz * verts_per_side + ix
			var h := 0.0
			var col := grass_col
			var grain := 0.94 + 0.12 * sin(wx * 1.7 + wz * 2.3) * cos(wx * 0.9 - wz * 1.4)

			# Bake full multi-block Barangay Town road network:
			# 1) Main East-West Barangay Boulevard (z: 4.5..14.5, x: -140..140)
			# 2) North Market Street (z: -56..-48, x: -120..120)
			# 3) Central Cross Avenue (x: -5.0..5.0, z: -115..115)
			# 4) West & East Side Avenues (x: -72..-64 & 64..72, z: -100..100)
			var on_ew_main := (wz >= 4.5 and wz <= 14.5 and absf(wx) <= 140.0)
			var on_ew_north := (wz >= -56.0 and wz <= -48.0 and absf(wx) <= 120.0)
			var on_ns_center := (wx >= -5.0 and wx <= 5.0 and absf(wz) <= 115.0)
			var on_ns_sides := ((wx >= -72.0 and wx <= -64.0) or (wx >= 64.0 and wx <= 72.0)) and absf(wz) <= 100.0

			var on_walk_ew := ((wz >= 2.5 and wz < 4.5) or (wz > 14.5 and wz <= 16.5)) and absf(wx) <= 140.0
			var on_walk_ns := ((wx >= -6.8 and wx < -5.0) or (wx > 5.0 and wx <= 6.8)) and absf(wz) <= 115.0

			if on_ew_main or on_ew_north or on_ns_center or on_ns_sides:
				h = 0.02
				col = asphalt_col * (0.92 + 0.10 * grain)
			elif on_walk_ew or on_walk_ns:
				h = 0.09
				col = sidewalk_col * (0.95 + 0.08 * grain)
			else:
				col = grass_col * grain
				# Gentle natural tropical valley hills around the outer town perimeter (r > 124m)
				var edge_dist := maxf(absf(wx), absf(wz)) - 124.0
				if edge_dist > 0.0:
					var t_hill := clampf(edge_dist / 44.0, 0.0, 1.0)
					h = t_hill * t_hill * (4.5 + 2.2 * sin(wx * 0.05) * cos(wz * 0.05))
					col = grass_col.darkened(t_hill * 0.16) * grain

			_heights[idx] = h
			_base_heights[idx] = h
			_scorch[idx] = 0.0
			_base_colors[idx] = col

func _build_nodes() -> void:
	_mesh_inst = MeshInstance3D.new()
	_mesh_inst.name = "TerrainMesh"
	_array_mesh = ArrayMesh.new()
	_mesh_inst.mesh = _array_mesh
	var mat := ShaderMaterial.new()
	mat.shader = TerrainShader
	_mesh_inst.material_override = mat
	add_child(_mesh_inst)

	_col_shape = CollisionShape3D.new()
	_col_shape.name = "TerrainCollider"
	_hm_shape = HeightMapShape3D.new()
	_hm_shape.map_width = GRID_RES + 1
	_hm_shape.map_depth = GRID_RES + 1
	var cell := WORLD_SIZE / float(GRID_RES)
	_col_shape.scale = Vector3(cell, 1.0, cell)
	_col_shape.shape = _hm_shape
	add_child(_col_shape)

func carve_crater(world_pos: Vector3, radius: float, depth: float = 1.15) -> void:
	var verts_per_side := GRID_RES + 1
	var cell := WORLD_SIZE / float(GRID_RES)
	var r := clampf(radius, 1.8, 10.5)
	var rim_r := r * 1.38
	var min_ix := maxi(1, int(floor((world_pos.x - rim_r + HALF_SIZE) / cell)))
	var max_ix := mini(GRID_RES - 1, int(ceil((world_pos.x + rim_r + HALF_SIZE) / cell)))
	var min_iz := maxi(1, int(floor((world_pos.z - rim_r + HALF_SIZE) / cell)))
	var max_iz := mini(GRID_RES - 1, int(ceil((world_pos.z + rim_r + HALF_SIZE) / cell)))

	var changed := false
	for iz in range(min_iz, max_iz + 1):
		var wz := -HALF_SIZE + float(iz) * cell
		for ix in range(min_ix, max_ix + 1):
			var wx := -HALF_SIZE + float(ix) * cell
			var d := Vector2(wx - world_pos.x, wz - world_pos.z).length()
			if d > rim_r:
				continue
			var idx := iz * verts_per_side + ix
			if d < r:
				# Smooth parabolic crater bowl
				var t := 1.0 - (d / r)
				var carve := depth * (t * t)
				_heights[idx] = maxf(MAX_CRATER_DEPTH, _heights[idx] - carve)
				_scorch[idx] = clampf(_scorch[idx] + t * 0.92, 0.0, 1.0)
				changed = true
			else:
				# Subtle raised displaced earth/asphalt rim around the crater lip
				var rt := 1.0 - (d - r) / (rim_r - r)
				var rim_h := depth * 0.14 * sin(rt * PI)
				_heights[idx] = minf(_base_heights[idx] + 0.32, _heights[idx] + rim_h)
				_scorch[idx] = clampf(_scorch[idx] + rt * 0.25, 0.0, 1.0)
				changed = true

	if changed:
		_dirty = true

func get_height_at(wx: float, wz: float) -> float:
	var verts_per_side := GRID_RES + 1
	var fx := clampf((wx + HALF_SIZE) / WORLD_SIZE * float(GRID_RES), 0.0, float(GRID_RES) - 0.001)
	var fz := clampf((wz + HALF_SIZE) / WORLD_SIZE * float(GRID_RES), 0.0, float(GRID_RES) - 0.001)
	var ix := int(floor(fx))
	var iz := int(floor(fz))
	var tx := fx - float(ix)
	var tz := fz - float(iz)
	var h00 := _heights[iz * verts_per_side + ix]
	var h10 := _heights[iz * verts_per_side + ix + 1]
	var h01 := _heights[(iz + 1) * verts_per_side + ix]
	var h11 := _heights[(iz + 1) * verts_per_side + ix + 1]
	return lerpf(lerpf(h00, h10, tx), lerpf(h01, h11, tx), tz)

func _process(_delta: float) -> void:
	if _dirty:
		_dirty = false
		_rebuild_mesh_and_collider()

func _rebuild_mesh_and_collider() -> void:
	var n := GRID_RES + 1
	var total := n * n
	var cell := WORLD_SIZE / float(GRID_RES)

	var verts := PackedVector3Array()
	var norms := PackedVector3Array()
	var cols := PackedColorArray()
	verts.resize(total)
	norms.resize(total)
	cols.resize(total)

	var scorch_col := Color(0.08, 0.075, 0.07)
	var dirt_col := Color(0.28, 0.22, 0.16)

	for iz in range(n):
		var wz := -HALF_SIZE + float(iz) * cell
		for ix in range(n):
			var wx := -HALF_SIZE + float(ix) * cell
			var idx := iz * n + ix
			var h := _heights[idx]
			verts[idx] = Vector3(wx, h, wz)

			# Blend base grass/asphalt -> exposed soil -> deep blast scorch
			var sc := _scorch[idx]
			var c := _base_colors[idx]
			if sc > 0.01:
				c = c.lerp(dirt_col, clampf(sc * 0.75, 0.0, 0.75))
				c = c.lerp(scorch_col, clampf(sc * sc * 0.85, 0.0, 0.88))
			cols[idx] = c

	# Compute smooth per-vertex normals from height differences
	for iz in range(n):
		var iz0 := maxi(0, iz - 1)
		var iz1 := mini(n - 1, iz + 1)
		for ix in range(n):
			var ix0 := maxi(0, ix - 1)
			var ix1 := mini(n - 1, ix + 1)
			var hL := _heights[iz * n + ix0]
			var hR := _heights[iz * n + ix1]
			var hD := _heights[iz0 * n + ix]
			var hU := _heights[iz1 * n + ix]
			norms[iz * n + ix] = Vector3(hL - hR, 2.0 * cell, hD - hU).normalized()

	var indices := PackedInt32Array()
	indices.resize(GRID_RES * GRID_RES * 6)
	var ptr := 0
	for iz in range(GRID_RES):
		for ix in range(GRID_RES):
			var a := iz * n + ix
			var b := a + 1
			var c_i := a + n
			var d := c_i + 1
			indices[ptr] = a; ptr += 1
			indices[ptr] = b; ptr += 1
			indices[ptr] = c_i; ptr += 1
			indices[ptr] = b; ptr += 1
			indices[ptr] = d; ptr += 1
			indices[ptr] = c_i; ptr += 1

	var arrays := []
	arrays.resize(Mesh.ARRAY_MAX)
	arrays[Mesh.ARRAY_VERTEX] = verts
	arrays[Mesh.ARRAY_NORMAL] = norms
	arrays[Mesh.ARRAY_COLOR] = cols
	arrays[Mesh.ARRAY_INDEX] = indices

	_array_mesh.clear_surfaces()
	_array_mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)

	# Update live physics HeightMapShape3D so fighters, ragdolls, rubble & Jeepneys dip into craters!
	_hm_shape.map_data = _heights
