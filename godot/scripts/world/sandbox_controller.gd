extends Node3D
## Sandbox God-Mode Camera & Click-to-Interact Tool Controller.
## Active whenever WorldSim.is_sandbox() is true:
## - Free-fly camera (WASD + Q/E vertical + RMB drag to look + Shift fast fly)
## - LMB clicks anywhere in the 3D world to apply the active tool ([1]..[6])

const FireHazardScript := preload("res://scripts/sim/fire_sim.gd")
const ExplosivePropScript := preload("res://scripts/world/explosive_prop.gd")
const FighterScript := preload("res://scripts/fighter/fighter_controller.gd")

enum SandboxTool { FIRE = 0, WATER = 1, EXPLOSION = 2, SPAWN_LPG = 3, SPAWN_AI = 4, METEOR = 5 }

signal tool_changed(label: String)
signal status_message(msg: String)

var active: bool = false
var current_tool: int = SandboxTool.FIRE
var _cam: Camera3D = null
var _yaw: float = 0.0
var _pitch: float = -0.52
var _tool_cooldown: float = 0.0

func _ready() -> void:
	_cam = Camera3D.new()
	_cam.name = "SandboxCamera"
	_cam.fov = 65.0
	_cam.position = Vector3(0.0, 16.5, 24.0)
	_cam.rotation = Vector3(_pitch, _yaw, 0.0)
	add_child(_cam)

func set_sandbox_active(enabled: bool) -> void:
	active = enabled
	if _cam != null:
		_cam.current = enabled
	if enabled:
		Input.set_mouse_mode(Input.MOUSE_MODE_VISIBLE)
		tool_changed.emit(get_tool_label())
		status_message.emit("SANDBOX MODE: Click anywhere to use tools! RMB-drag to look, WASD+Q/E to fly.")

func get_tool_label() -> String:
	match current_tool:
		SandboxTool.FIRE:
			return "IGNITE FIRE"
		SandboxTool.WATER:
			return "WATER HOSE"
		SandboxTool.EXPLOSION:
			return "C4 EXPLOSION"
		SandboxTool.SPAWN_LPG:
			return "SPAWN RED LPG"
		SandboxTool.SPAWN_AI:
			return "SPAWN AI FIGHTER"
		SandboxTool.METEOR:
			return "METEOR STRIKE"
		_:
			return "IGNITE FIRE"

func _input(event: InputEvent) -> void:
	if not active:
		return
	if event is InputEventMouseMotion and Input.is_mouse_button_pressed(MOUSE_BUTTON_RIGHT):
		_yaw -= event.relative.x * 0.0032
		_pitch = clampf(_pitch - event.relative.y * 0.0028, -1.42, 0.35)
		_cam.rotation = Vector3(_pitch, _yaw, 0.0)
	elif event is InputEventKey and event.pressed and not event.echo:
		match event.physical_keycode:
			KEY_1:
				current_tool = SandboxTool.FIRE
				tool_changed.emit(get_tool_label())
			KEY_2:
				current_tool = SandboxTool.WATER
				tool_changed.emit(get_tool_label())
			KEY_3:
				current_tool = SandboxTool.EXPLOSION
				tool_changed.emit(get_tool_label())
			KEY_4:
				current_tool = SandboxTool.SPAWN_LPG
				tool_changed.emit(get_tool_label())
			KEY_5:
				current_tool = SandboxTool.SPAWN_AI
				tool_changed.emit(get_tool_label())
			KEY_6:
				current_tool = SandboxTool.METEOR
				tool_changed.emit(get_tool_label())
			KEY_P:
				WorldSim.sandbox_ai_hostile = not WorldSim.sandbox_ai_hostile
				status_message.emit("Sandbox AI Combat: %s" % ("HOSTILE" if WorldSim.sandbox_ai_hostile else "PEACEFUL"))
	elif event is InputEventMouseButton and event.button_index == MOUSE_BUTTON_LEFT and event.pressed:
		if current_tool != SandboxTool.WATER:
			_apply_tool_at_mouse(event.position)

func _process(delta: float) -> void:
	if not active or _cam == null:
		return
	_tool_cooldown = maxf(0.0, _tool_cooldown - delta)

	# Smooth free-fly camera movement (WASD + Q/E vertical + Shift turbo)
	var move_2d := Input.get_vector("move_left", "move_right", "move_forward", "move_back")
	var vert := 0.0
	if Input.is_physical_key_pressed(KEY_E):
		vert += 1.0
	if Input.is_physical_key_pressed(KEY_Q):
		vert -= 1.0
	var spd := 26.0 if Input.is_action_pressed("sprint") else 14.0
	var basis := _cam.global_transform.basis
	var dir := (basis.x * move_2d.x + basis.z * move_2d.y + Vector3.UP * vert)
	if dir.length_squared() > 0.001:
		_cam.global_position += dir.normalized() * spd * delta
		_cam.global_position.y = clampf(_cam.global_position.y, 1.8, 48.0)

	# Continuous Water Hose spray while holding LMB
	if current_tool == SandboxTool.WATER and Input.is_mouse_button_pressed(MOUSE_BUTTON_LEFT) and _tool_cooldown <= 0.0:
		_tool_cooldown = 0.07
		_apply_tool_at_mouse(get_viewport().get_mouse_position())

func _apply_tool_at_mouse(screen_pos: Vector2) -> void:
	var from := _cam.project_ray_origin(screen_pos)
	var ray_dir := _cam.project_ray_normal(screen_pos)
	var space := get_world_3d().direct_space_state
	var q := PhysicsRayQueryParameters3D.create(from, from + ray_dir * 140.0)
	var hit := space.intersect_ray(q)
	if not hit:
		return
	var pt: Vector3 = hit.position
	var root := get_tree().current_scene
	if root == null:
		return

	match current_tool:
		SandboxTool.FIRE:
			if get_tree().get_nodes_in_group("fire_hazards").size() < 24:
				var fh := FireHazardScript.new()
				root.add_child(fh)
				fh.setup(pt, 1.15, null)
				status_message.emit("Ignited fire at (%.1f, %.1f)" % [pt.x, pt.z])
		SandboxTool.WATER:
			WorldSim.add_water_at(pt, 2.2, 2.2)
			for fire in get_tree().get_nodes_in_group("fire_hazards"):
				if is_instance_valid(fire) and (fire as Node3D).global_position.distance_to(pt) <= 3.6:
					fire.suppress_with_water(0.75)
			for f in WorldSim.fighters:
				if is_instance_valid(f) and not f.is_ko and (f as Node3D).global_position.distance_to(pt) <= 3.2:
					if f.has_method("extinguish_burn"):
						f.extinguish_burn()
					(f as CharacterBody3D).velocity += Vector3(randf_range(-2, 2), 2.5, randf_range(-2, 2))
			_spawn_water_splash(pt)
		SandboxTool.EXPLOSION:
			WorldSim.trigger_explosion(pt + Vector3(0.0, 0.35, 0.0), 6.8, 165.0, 85.0, null, "Sandbox C4")
			status_message.emit("Detonated C4 charge!")
		SandboxTool.SPAWN_LPG:
			var lpg := ExplosivePropScript.new()
			root.add_child(lpg)
			lpg.global_position = pt + Vector3(0.0, 0.05, 0.0)
			status_message.emit("Placed Explosive Red LPG Tank!")
		SandboxTool.SPAWN_AI:
			if WorldSim.fighters.size() < 12:
				var ai := FighterScript.new()
				ai.fighter_name = "Bot-%d" % WorldSim.fighters.size()
				ai.is_player = false
				ai.position = pt + Vector3(0.0, 0.25, 0.0)
				root.add_child(ai)
				status_message.emit("Spawned %s!" % ai.fighter_name)
		SandboxTool.METEOR:
			_spawn_meteor_strike(pt)
			status_message.emit("INCOMING METEOR STRIKE!")

func _spawn_water_splash(pt: Vector3) -> void:
	var root := get_tree().current_scene
	if root == null:
		return
	var orb := MeshInstance3D.new()
	var sm := SphereMesh.new()
	sm.radius = 0.55
	sm.height = 1.1
	orb.mesh = sm
	var mat := StandardMaterial3D.new()
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mat.albedo_color = Color(0.24, 0.78, 1.0, 0.55)
	orb.material_override = mat
	root.add_child(orb)
	orb.global_position = pt + Vector3(0.0, 0.2, 0.0)
	var tw := orb.create_tween()
	tw.set_parallel(true)
	tw.tween_property(orb, "scale", Vector3(2.4, 0.5, 2.4), 0.22)
	tw.tween_property(mat, "albedo_color:a", 0.0, 0.24)
	tw.chain().tween_callback(orb.queue_free)

func _spawn_meteor_strike(target_pt: Vector3) -> void:
	var root := get_tree().current_scene
	if root == null:
		return
	var start_pt := target_pt + Vector3(-14.0, 34.0, -10.0)
	var meteor := MeshInstance3D.new()
	var sm := SphereMesh.new()
	sm.radius = 1.05
	sm.height = 2.1
	meteor.mesh = sm
	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color(0.25, 0.16, 0.12)
	mat.emission_enabled = true
	mat.emission = Color(1.0, 0.42, 0.06)
	mat.emission_energy_multiplier = 2.6
	meteor.material_override = mat
	root.add_child(meteor)
	meteor.global_position = start_pt

	var tw := meteor.create_tween()
	tw.tween_property(meteor, "global_position", target_pt, 0.55).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_IN)
	tw.tween_callback(func() -> void:
		WorldSim.trigger_explosion(target_pt + Vector3(0.0, 0.5, 0.0), 9.2, 220.0, 120.0, null, "Meteor Strike")
		for _k in range(3):
			if get_tree().get_nodes_in_group("fire_hazards").size() < 24:
				var fh := FireHazardScript.new()
				root.add_child(fh)
				fh.setup(target_pt + Vector3(randf_range(-2.4, 2.4), 0.0, randf_range(-2.4, 2.4)), 1.25, null)
		meteor.queue_free()
	)
