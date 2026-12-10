class_name WeaponPickup
extends Area3D
## World-Scattered Weapon Pickup Crate (Assault Rifle, Sniper Rifle, RPG-7, Water Cannon, Flamethrower, Gravity Gun).
## Fighters spawn with Fists only and scavenge these across the Barangay Town & Sniper Perches!

var weapon_slot: int = 1 ## Matches FighterController.WeaponSlot (1..6)
var weapon_label: String = "Assault Rifle"
var is_available: bool = true
var respawn_timer: float = 0.0
var _visual: Node3D = null
var _spin_t: float = 0.0

func _ready() -> void:
	add_to_group("weapon_pickups")
	collision_layer = 0
	collision_mask = 2
	monitoring = true
	body_entered.connect(_on_body_entered)

func setup_pickup(slot: int, label: String, accent: Color) -> void:
	weapon_slot = slot
	weapon_label = label

	var cs := CollisionShape3D.new()
	var sp := SphereShape3D.new()
	sp.radius = 1.45
	cs.shape = sp
	cs.position = Vector3(0.0, 0.55, 0.0)
	add_child(cs)

	_visual = Node3D.new()
	add_child(_visual)

	# Glowing tactical loot ring on the ground
	var ring := MeshInstance3D.new()
	var tm := TorusMesh.new()
	tm.inner_radius = 0.45
	tm.outer_radius = 0.58
	tm.rings = 16
	tm.ring_segments = 8
	ring.mesh = tm
	ring.position = Vector3(0.0, 0.08, 0.0)
	var rmat := StandardMaterial3D.new()
	rmat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	rmat.albedo_color = accent
	rmat.emission_enabled = true
	rmat.emission = accent
	rmat.emission_energy_multiplier = 2.4
	ring.material_override = rmat
	_visual.add_child(ring)

	# Floating weapon silhouette (distinct proportions per weapon!)
	var gun := Node3D.new()
	gun.name = "GunMesh"
	gun.position = Vector3(0.0, 0.68, 0.0)
	_visual.add_child(gun)

	var body_mat := StandardMaterial3D.new()
	body_mat.albedo_color = Color(0.16, 0.17, 0.19)
	body_mat.metallic = 0.72
	body_mat.roughness = 0.36
	var acc_mat := StandardMaterial3D.new()
	acc_mat.albedo_color = accent
	acc_mat.roughness = 0.40
	acc_mat.metallic = 0.35
	acc_mat.emission_enabled = true
	acc_mat.emission = accent
	acc_mat.emission_energy_multiplier = 0.8

	var body_len := 1.15 if slot == 6 else (1.05 if slot == 2 else 0.72)
	var bm := MeshInstance3D.new()
	var box := BoxMesh.new()
	box.size = Vector3(0.10, 0.14, body_len)
	bm.mesh = box
	bm.material_override = body_mat
	gun.add_child(bm)

	var stripe := MeshInstance3D.new()
	var sb := BoxMesh.new()
	sb.size = Vector3(0.12, 0.07, body_len * 0.52)
	stripe.mesh = sb
	stripe.position = Vector3(0.0, 0.06, 0.0)
	stripe.material_override = acc_mat
	gun.add_child(stripe)

	if slot == 6:
		# Sniper scope silhouette on top!
		var sc := MeshInstance3D.new()
		var cm := CylinderMesh.new()
		cm.top_radius = 0.042
		cm.bottom_radius = 0.042
		cm.height = 0.38
		sc.mesh = cm
		sc.rotation_degrees.x = 90.0
		sc.position = Vector3(0.0, 0.14, -0.05)
		sc.material_override = acc_mat
		gun.add_child(sc)

func _process(delta: float) -> void:
	if not is_available:
		respawn_timer -= delta
		if respawn_timer <= 0.0:
			is_available = true
			if _visual != null:
				_visual.visible = true
		return
	if _visual != null:
		_spin_t += delta
		var gun: Node3D = _visual.get_node_or_null("GunMesh")
		if gun != null:
			gun.rotation.y = _spin_t * 1.9
			gun.position.y = 0.68 + sin(_spin_t * 3.0) * 0.10

func _on_body_entered(body: Node) -> void:
	if not is_available or WorldSim.is_melee_only():
		return
	if body is FighterController and not (body as FighterController).is_ko:
		var f := body as FighterController
		if f.has_method("grant_weapon"):
			if f.grant_weapon(weapon_slot, weapon_label):
				is_available = false
				respawn_timer = 16.0
				if _visual != null:
					_visual.visible = false
				SoundFX.play_3d("pickup", global_position, -2.0)
