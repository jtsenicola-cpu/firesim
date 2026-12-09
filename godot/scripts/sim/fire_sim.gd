class_name FireHazard
extends Node3D
## Dynamic 3D Fire & Thermal Radiation Node (ported from engine/thermal.js).
## Radiates heat to ignite nearby fighters & Red LPG tanks, chars nearby walls,
## and can be suppressed/extinguished by the Watergun [4] or Flash Flood!

var intensity: float = 1.0 ## 0.0 -> extinguished, 1.0 -> full blaze
var radius: float = 1.95
var lifetime: float = 28.0
var owner_fighter: Node = null
var _flame_mesh: MeshInstance3D = null
var _inner_mesh: MeshInstance3D = null
var _light: OmniLight3D = null
var _time: float = 0.0
var _tick_accum: float = 0.0

func setup(world_pos: Vector3, initial_intensity: float = 1.0, shooter: Node = null) -> void:
	global_position = world_pos
	intensity = clampf(initial_intensity, 0.25, 1.4)
	owner_fighter = shooter
	add_to_group("fire_hazards")

	# Outer orange flame cone
	_flame_mesh = MeshInstance3D.new()
	var cone := CylinderMesh.new()
	cone.top_radius = 0.06
	cone.bottom_radius = 0.58
	cone.height = 1.35
	_flame_mesh.mesh = cone
	_flame_mesh.position = Vector3(0.0, 0.65, 0.0)
	_flame_mesh.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	var fmat := StandardMaterial3D.new()
	fmat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	fmat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	fmat.albedo_color = Color(1.0, 0.44, 0.06, 0.84)
	_flame_mesh.material_override = fmat
	add_child(_flame_mesh)

	# Bright yellow-white core flame
	_inner_mesh = MeshInstance3D.new()
	var icone := CylinderMesh.new()
	icone.top_radius = 0.03
	icone.bottom_radius = 0.30
	icone.height = 0.88
	_inner_mesh.mesh = icone
	_inner_mesh.position = Vector3(0.0, 0.44, 0.0)
	_inner_mesh.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	var imat := StandardMaterial3D.new()
	imat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	imat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	imat.albedo_color = Color(1.0, 0.92, 0.48, 0.92)
	_inner_mesh.material_override = imat
	add_child(_inner_mesh)

	# Flickering dynamic firelight
	_light = OmniLight3D.new()
	_light.position = Vector3(0.0, 1.05, 0.0)
	_light.light_color = Color(1.0, 0.52, 0.12)
	_light.light_energy = 2.6 * intensity
	_light.omni_range = 7.5
	add_child(_light)

func suppress_with_water(amount: float) -> void:
	intensity = maxf(0.0, intensity - amount)
	if intensity <= 0.05:
		queue_free()

func _process(delta: float) -> void:
	_time += delta
	lifetime -= delta
	if lifetime <= 0.0 or intensity <= 0.05:
		queue_free()
		return

	var flicker := 0.88 + 0.22 * sin(_time * 14.5 + global_position.x * 2.1)
	var sc := clampf(intensity, 0.2, 1.5)
	if _flame_mesh != null:
		_flame_mesh.scale = Vector3(sc * (0.95 + 0.1 * sin(_time * 11.0)), sc * flicker, sc * (0.95 + 0.1 * cos(_time * 10.0)))
	if _inner_mesh != null:
		_inner_mesh.scale = Vector3(sc, sc * (0.92 + 0.25 * cos(_time * 17.0)), sc)
	if _light != null:
		_light.light_energy = 2.4 * intensity * flicker

	# Thermal & ignition tick (4 Hz for fast performance)
	_tick_accum += delta
	if _tick_accum >= 0.25:
		var step_dt := _tick_accum
		_tick_accum = 0.0
		_step_thermal_effects(step_dt)

func _step_thermal_effects(step_dt: float) -> void:
	if not WorldSim.is_authority():
		return
	var r := radius * clampf(intensity, 0.5, 1.4)
	# Ignite & burn fighters inside thermal radius
	for f in WorldSim.fighters:
		if not is_instance_valid(f) or f.is_ko:
			continue
		var d: float = (f as Node3D).global_position.distance_to(global_position)
		if d <= r:
			if f.has_method("ignite_burn"):
				f.ignite_burn(3.2, owner_fighter)
			f.take_damage(9.5 * intensity * step_dt, owner_fighter, Vector3.ZERO, "Fire")

	# Heat nearby Red LPG tanks (BLEVE thermal rupture!)
	for prop in get_tree().get_nodes_in_group("explosive_props"):
		if not is_instance_valid(prop) or prop.detonated:
			continue
		if (prop as Node3D).global_position.distance_to(global_position) <= r * 1.15:
			prop.apply_structural_damage(42.0 * step_dt, "explosive", global_position, owner_fighter)

	# Radiate thermal heat into nearby structural walls (charring plaster & weakening integrity!)
	for wall in get_tree().get_nodes_in_group("destructible_walls"):
		if not is_instance_valid(wall) or bool(wall.get("is_destroyed")):
			continue
		var wd: float = (wall as Node3D).global_position.distance_to(global_position)
		if wd <= r * 1.45 and wall.has_method("apply_thermal_weakening"):
			var falloff := clampf(1.0 - wd / (r * 1.45), 0.2, 1.0)
			wall.apply_thermal_weakening(12.0 * intensity * falloff * step_dt)
