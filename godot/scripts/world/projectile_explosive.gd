class_name ExplosiveProjectile
extends Node3D
## Handles both RPG-7 Rockets (fast linear flight + impact detonation) and Frag Grenades (arcing bounce + 1.7s fuse).

var is_grenade: bool = false
var velocity: Vector3 = Vector3.ZERO
var owner_fighter: Node = null
var fuse: float = 1.7
var age: float = 0.0
var _detonated: bool = false

func launch(origin: Vector3, vel: Vector3, shooter: Node, grenade_mode: bool = false) -> void:
	global_position = origin
	velocity = vel
	owner_fighter = shooter
	is_grenade = grenade_mode
	fuse = 1.65 if grenade_mode else 4.0
	if is_grenade:
		add_to_group("live_grenades")

	var mesh := MeshInstance3D.new()
	if is_grenade:
		var sm := SphereMesh.new()
		sm.radius = 0.11
		sm.height = 0.22
		mesh.mesh = sm
		var mat := StandardMaterial3D.new()
		mat.albedo_color = Color(0.22, 0.32, 0.20)
		mat.roughness = 0.55
		mat.metallic = 0.35
		mesh.material_override = mat
	else:
		var cm := CylinderMesh.new()
		cm.top_radius = 0.04
		cm.bottom_radius = 0.065
		cm.height = 0.55
		mesh.mesh = cm
		mesh.rotation_degrees.x = 90.0
		var mat := StandardMaterial3D.new()
		mat.albedo_color = Color(0.32, 0.36, 0.28)
		mat.emission_enabled = true
		mat.emission = Color(1.0, 0.45, 0.08)
		mat.emission_energy_multiplier = 1.6
		mesh.material_override = mat
		var light := OmniLight3D.new()
		light.light_color = Color(1.0, 0.52, 0.14)
		light.light_energy = 2.8
		light.omni_range = 6.5
		add_child(light)
	add_child(mesh)

func _physics_process(delta: float) -> void:
	if _detonated:
		return
	age += delta
	fuse -= delta

	if is_grenade:
		velocity.y -= 18.5 * delta
	else:
		velocity.y -= 1.2 * delta
		if velocity.length_squared() > 0.1:
			look_at(global_position + velocity.normalized(), Vector3.UP)

	var next_pos := global_position + velocity * delta
	var space := get_world_3d().direct_space_state
	var q := PhysicsRayQueryParameters3D.create(global_position, next_pos)
	if owner_fighter != null and is_instance_valid(owner_fighter):
		q.exclude = [owner_fighter]
	var hit := space.intersect_ray(q)

	if hit:
		if is_grenade:
			global_position = hit.position + hit.normal * 0.12
			velocity = velocity.bounce(hit.normal) * 0.48
			if velocity.length() < 0.8:
				velocity = Vector3.ZERO
		else:
			global_position = hit.position
			_detonate()
			return
	else:
		global_position = next_pos

	if fuse <= 0.0:
		_detonate()

func _detonate() -> void:
	if _detonated:
		return
	_detonated = true
	var radius := 5.0 if is_grenade else 6.0
	var wall_dmg := 105.0 if is_grenade else 145.0
	var f_dmg := 68.0 if is_grenade else 82.0
	var label := "Frag Grenade" if is_grenade else "RPG-7"
	WorldSim.trigger_explosion(global_position, radius, wall_dmg, f_dmg, owner_fighter, label)
	queue_free()
