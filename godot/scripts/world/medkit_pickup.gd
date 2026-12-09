class_name MedkitPickup
extends Node3D
## Respawning First-Aid Medkit (+45 HP & extinguishes burning).

var available: bool = true
var _respawn_timer: float = 0.0
var _visual: Node3D = null
var _time: float = 0.0

func _ready() -> void:
	_visual = Node3D.new()
	add_child(_visual)

	var box := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = Vector3(0.52, 0.30, 0.36)
	box.mesh = bm
	var wmat := StandardMaterial3D.new()
	wmat.albedo_color = Color(0.96, 0.98, 0.99)
	wmat.roughness = 0.38
	box.material_override = wmat
	_visual.add_child(box)

	var rmat := StandardMaterial3D.new()
	rmat.albedo_color = Color(0.90, 0.12, 0.14)
	rmat.emission_enabled = true
	rmat.emission = Color(0.85, 0.10, 0.10)
	rmat.emission_energy_multiplier = 0.65
	for sz in [Vector3(0.24, 0.04, 0.08), Vector3(0.08, 0.04, 0.24)]:
		var bar := MeshInstance3D.new()
		var b := BoxMesh.new()
		b.size = sz
		bar.mesh = b
		bar.position = Vector3(0.0, 0.16, 0.0)
		bar.material_override = rmat
		_visual.add_child(bar)

func _process(delta: float) -> void:
	_time += delta
	if not available:
		_respawn_timer -= delta
		if _respawn_timer <= 0.0:
			available = true
			_visual.visible = true
		return

	_visual.position.y = 0.32 + sin(_time * 3.0) * 0.08
	_visual.rotation.y += delta * 1.6

	for f in WorldSim.fighters:
		if not is_instance_valid(f) or f.is_ko:
			continue
		if f.hp >= f.max_hp - 1.0 and not (f.get("burn_timer") != null and float(f.get("burn_timer")) > 0.0):
			continue
		if (f as Node3D).global_position.distance_to(global_position) <= 1.45:
			f.hp = minf(f.max_hp, f.hp + 45.0)
			if f.has_method("extinguish_burn"):
				f.extinguish_burn()
			available = false
			_respawn_timer = 14.0
			_visual.visible = false
			break
