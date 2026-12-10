class_name SmokeGrenade
extends Node3D
## Tactical M18 Volumetric 3D Smoke Grenade:
## - Arcing physics canister that bounces off streets & walls
## - Pops after 1.05s into a thick billowing smoke screen (radius 5.4m, 11.5s)
## - Registers in WorldSim so AI snipers & riflemen genuinely lose line-of-sight through the cloud!

const SmokeParticleShader := preload("res://shaders/smoke_particle.gdshader")
static var _smoke_mat_shared: ShaderMaterial = null

var velocity: Vector3 = Vector3.ZERO
var owner_fighter: Node = null
var fuse: float = 1.05
var _popped: bool = false
var _cloud_timer: float = 0.0
var _smoke_fx: GPUParticles3D = null

func launch(origin: Vector3, vel: Vector3, shooter: Node) -> void:
	global_position = origin
	velocity = vel
	owner_fighter = shooter
	fuse = 1.05

	# Olive-gray tactical canister with bright yellow identification band
	var body := MeshInstance3D.new()
	var cm := CylinderMesh.new()
	cm.top_radius = 0.055
	cm.bottom_radius = 0.055
	cm.height = 0.22
	cm.radial_segments = 10
	body.mesh = cm
	var bmat := StandardMaterial3D.new()
	bmat.albedo_color = Color(0.26, 0.30, 0.26)
	bmat.roughness = 0.55
	bmat.metallic = 0.35
	body.material_override = bmat
	add_child(body)

	var band := MeshInstance3D.new()
	var bcm := CylinderMesh.new()
	bcm.top_radius = 0.058
	bcm.bottom_radius = 0.058
	bcm.height = 0.045
	bcm.radial_segments = 10
	band.mesh = bcm
	var ymat := StandardMaterial3D.new()
	ymat.albedo_color = Color(0.95, 0.80, 0.16)
	ymat.roughness = 0.4
	band.material_override = ymat
	band.position = Vector3(0.0, 0.04, 0.0)
	add_child(band)

func _physics_process(delta: float) -> void:
	if _popped:
		_cloud_timer -= delta
		if _cloud_timer <= 2.2 and _smoke_fx != null:
			_smoke_fx.emitting = false
		if _cloud_timer <= 0.0:
			queue_free()
		return

	fuse -= delta
	velocity.y -= 18.5 * delta
	rotation += Vector3(6.5, 4.2, 5.1) * delta

	var next_pos := global_position + velocity * delta
	var space := get_world_3d().direct_space_state
	var q := PhysicsRayQueryParameters3D.create(global_position, next_pos)
	if owner_fighter != null and is_instance_valid(owner_fighter):
		q.exclude = [owner_fighter]
	var hit := space.intersect_ray(q)
	if hit:
		global_position = hit.position + hit.normal * 0.10
		velocity = velocity.bounce(hit.normal) * 0.42
		if velocity.length() < 0.7:
			velocity = Vector3.ZERO
	else:
		global_position = next_pos

	if fuse <= 0.0:
		_pop_smoke()

func _pop_smoke() -> void:
	if _popped:
		return
	_popped = true
	_cloud_timer = 12.0
	velocity = Vector3.ZERO
	WorldSim.register_smoke_cloud(global_position + Vector3(0.0, 1.5, 0.0), 5.4, 11.2)
	SoundFX.play_3d("water", global_position + Vector3(0.0, 0.4, 0.0), -2.5, 0.12, 180)

	_smoke_fx = GPUParticles3D.new()
	_smoke_fx.amount = 44
	_smoke_fx.lifetime = 3.4
	_smoke_fx.preprocess = 0.85
	_smoke_fx.position = Vector3(0.0, 0.35, 0.0)
	var pm := ParticleProcessMaterial.new()
	pm.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_SPHERE
	pm.emission_sphere_radius = 1.65
	pm.direction = Vector3(0.0, 1.0, 0.0)
	pm.spread = 72.0
	pm.gravity = Vector3(0.18, 0.35, 0.0)
	pm.initial_velocity_min = 0.9
	pm.initial_velocity_max = 2.4
	pm.damping_min = 1.2
	pm.damping_max = 2.2
	pm.scale_min = 2.6
	pm.scale_max = 4.6
	var grad := Gradient.new()
	grad.add_point(0.0, Color(0.84, 0.86, 0.88, 0.0))
	grad.add_point(0.18, Color(0.82, 0.84, 0.86, 0.84))
	grad.add_point(0.76, Color(0.76, 0.78, 0.80, 0.72))
	grad.add_point(1.0, Color(0.72, 0.74, 0.76, 0.0))
	var gt := GradientTexture1D.new()
	gt.gradient = grad
	pm.color_ramp = gt
	_smoke_fx.process_material = pm

	if _smoke_mat_shared == null:
		_smoke_mat_shared = ShaderMaterial.new()
		_smoke_mat_shared.shader = SmokeParticleShader
	var qm := QuadMesh.new()
	qm.size = Vector2(2.6, 2.6)
	qm.material = _smoke_mat_shared
	_smoke_fx.draw_pass_1 = qm
	add_child(_smoke_fx)
	_smoke_fx.emitting = true
