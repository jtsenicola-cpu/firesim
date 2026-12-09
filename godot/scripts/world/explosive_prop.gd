class_name ExplosiveProp
extends StaticBody3D
## Shootable Red Filipino LPG Tank — detonates on bullet/explosive hit, breaching nearby walls & launching fighters!

var detonated: bool = false
var _last_attacker: Node = null

func _ready() -> void:
	add_to_group("explosive_props")
	collision_layer = 1
	collision_mask = 1 | 2

	# Red cylindrical LPG tank body + collar ring + brass valve
	var body := MeshInstance3D.new()
	var cyl := CylinderMesh.new()
	cyl.top_radius = 0.21
	cyl.bottom_radius = 0.21
	cyl.height = 0.62
	body.mesh = cyl
	body.position = Vector3(0.0, 0.31, 0.0)
	var mat := StandardMaterial3D.new()
	mat.albedo_color = Color(0.84, 0.11, 0.11)
	mat.roughness = 0.36
	mat.metallic = 0.45
	body.material_override = mat
	add_child(body)

	var collar := MeshInstance3D.new()
	var cc := CylinderMesh.new()
	cc.top_radius = 0.13
	cc.bottom_radius = 0.15
	cc.height = 0.12
	collar.mesh = cc
	collar.position = Vector3(0.0, 0.66, 0.0)
	collar.material_override = mat
	add_child(collar)

	var valve := MeshInstance3D.new()
	var vc := CylinderMesh.new()
	vc.top_radius = 0.04
	vc.bottom_radius = 0.04
	vc.height = 0.09
	valve.mesh = vc
	valve.position = Vector3(0.0, 0.72, 0.0)
	var bmat := StandardMaterial3D.new()
	bmat.albedo_color = Color(0.85, 0.68, 0.24)
	bmat.metallic = 0.85
	bmat.roughness = 0.28
	valve.material_override = bmat
	add_child(valve)

	var col := CollisionShape3D.new()
	var shape := CylinderShape3D.new()
	shape.radius = 0.24
	shape.height = 0.76
	col.shape = shape
	col.position = Vector3(0.0, 0.38, 0.0)
	add_child(col)

func apply_structural_damage(raw_amount: float, damage_kind: String, _hit_pos: Vector3, attacker: Node = null) -> void:
	if detonated or not WorldSim.is_authority():
		return
	if damage_kind == "melee" and raw_amount < 30.0:
		return
	detonated = true
	_last_attacker = attacker
	var blast_pos := global_position + Vector3(0.0, 0.45, 0.0)
	WorldSim.trigger_explosion(blast_pos, 6.2, 135.0, 72.0, _last_attacker, "LPG Tank")
	queue_free()
