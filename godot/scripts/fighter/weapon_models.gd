class_name WeaponModels
extends BoneAttachment3D
## Visible 3D Procedural Held Weapon Rigs attached to soldier.glb's HandR_3 bone.
## Builds 5 distinct tactical models (Assault Rifle, RPG-7, Water Cannon, Flamethrower, Gravity Gun)
## and toggles visibility instantaneously when switching weapon slots [1]..[6].

var _models: Dictionary = {} ## WeaponSlot int -> Node3D
var _holder: Node3D = null
var _base_pos: Vector3 = Vector3(0.02, 0.06, 0.02)
var _base_rot_deg: Vector3 = Vector3(88.0, -18.0, -90.0)
var _slot_offsets: Dictionary = {
	1: { "pos": Vector3(0.02, 0.06, 0.02),  "rot": Vector3(88.0, -18.0, -90.0) },
	2: { "pos": Vector3(0.04, 0.09, 0.05),  "rot": Vector3(86.0, -14.0, -90.0) },
	3: { "pos": Vector3(0.02, 0.06, 0.02),  "rot": Vector3(88.0, -18.0, -90.0) },
	4: { "pos": Vector3(0.02, 0.06, 0.03),  "rot": Vector3(88.0, -18.0, -90.0) },
	5: { "pos": Vector3(0.02, 0.06, 0.02),  "rot": Vector3(88.0, -18.0, -90.0) },
	6: { "pos": Vector3(0.01, 0.05, 0.08),  "rot": Vector3(89.0, -12.0, -90.0) },
}
var _recoil_z: float = 0.0
var _recoil_pitch: float = 0.0
var _muzzle_flash: MeshInstance3D = null
var _flash_timer: float = 0.0
var _rifle_mag: MeshInstance3D = null
var _rifle_mag_base: Vector3 = Vector3(0.0, -0.075, -0.11)
var _sniper_mag: MeshInstance3D = null
var _sniper_mag_base: Vector3 = Vector3(0.0, -0.055, -0.10)
var _sniper_bolt: MeshInstance3D = null
var _sniper_bolt_base: Vector3 = Vector3(0.045, 0.065, 0.02)
var _rpg_warhead: Node3D = null
var _reload_timer: float = 0.0
var _reload_duration: float = 1.45
var _reload_slot: int = 1
var _mag_dropped: bool = false
var _bolt_racked: bool = false
var _equip_timer: float = 0.0
var _equip_duration: float = 0.34
var _bolt_cycle_timer: float = 0.0
var _bolt_cycle_duration: float = 0.72
var _current_slot: int = 0
const FOREGRIP_LOCAL := {
	1: Vector3(0.0, -0.015, -0.30),
	2: Vector3(0.0, -0.015, 0.16),
	3: Vector3(0.0, -0.01, -0.22),
	4: Vector3(0.0, -0.02, -0.22),
	5: Vector3(0.0, 0.02, -0.24),
	6: Vector3(0.0, 0.015, -0.32),
}

func setup(skeleton: Skeleton3D) -> void:
	if skeleton == null:
		return
	var target_hand := "mixamorig_RightHand"
	if skeleton.find_bone(target_hand) < 0:
		target_hand = "HandR_3"
	if skeleton.find_bone(target_hand) < 0:
		return
	var is_mixamo := (target_hand == "mixamorig_RightHand")
	name = "HeldWeaponAttachment"
	bone_name = target_hand
	skeleton.add_child(self)

	# Compensate for Sketchfab_model's 1.614x scale (or 1.0 for Mixamo Ch15!) so weapons are exact real-world meters!
	var holder := Node3D.new()
	holder.name = "WeaponHolder"
	_holder = holder
	var inv_s := 1.0 / maxf(0.1, skeleton.global_transform.basis.get_scale().x)
	holder.scale = Vector3.ONE * clampf(inv_s, 0.52, 1.05)
	if is_mixamo:
		_slot_offsets = {
			1: { "pos": Vector3(0.0, 0.08, 0.03),  "rot": Vector3(90.0, 0.0, 90.0) },
			2: { "pos": Vector3(0.02, 0.10, 0.05), "rot": Vector3(90.0, 0.0, 90.0) },
			3: { "pos": Vector3(0.0, 0.08, 0.03),  "rot": Vector3(90.0, 0.0, 90.0) },
			4: { "pos": Vector3(0.0, 0.08, 0.04),  "rot": Vector3(90.0, 0.0, 90.0) },
			5: { "pos": Vector3(0.0, 0.08, 0.03),  "rot": Vector3(90.0, 0.0, 90.0) },
			6: { "pos": Vector3(0.0, 0.07, 0.07),  "rot": Vector3(90.0, 0.0, 90.0) },
		}
		_base_pos = _slot_offsets[1]["pos"]
		_base_rot_deg = _slot_offsets[1]["rot"]
	holder.position = _base_pos
	holder.rotation_degrees = _base_rot_deg
	add_child(holder)

	_models[1] = _build_assault_rifle(holder)
	_models[2] = _build_rpg_launcher(holder)
	_models[3] = _build_water_cannon(holder)
	_models[4] = _build_flamethrower(holder)
	_models[5] = _build_gravity_gun(holder)
	_models[6] = _build_sniper_rifle(holder)

	# Crisp transient muzzle flash star at the rifle/flamer barrel tip
	_muzzle_flash = MeshInstance3D.new()
	var sp := SphereMesh.new()
	sp.radius = 0.09
	sp.height = 0.22
	_muzzle_flash.mesh = sp
	var mf_mat := StandardMaterial3D.new()
	mf_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mf_mat.albedo_color = Color(1.0, 0.90, 0.45)
	mf_mat.emission_enabled = true
	mf_mat.emission = Color(1.0, 0.72, 0.20)
	mf_mat.emission_energy_multiplier = 4.0
	_muzzle_flash.material_override = mf_mat
	_muzzle_flash.position = Vector3(0.0, 0.05, -0.58)
	_muzzle_flash.rotation_degrees.x = 90.0
	_muzzle_flash.visible = false
	holder.add_child(_muzzle_flash)

	set_weapon_slot(1)

func set_weapon_slot(slot: int) -> void:
	var changed := (slot != _current_slot)
	_current_slot = slot
	if _slot_offsets.has(slot):
		var cfg: Dictionary = _slot_offsets[slot]
		_base_pos = cfg["pos"]
		_base_rot_deg = cfg["rot"]
	cancel_reload()
	_bolt_cycle_timer = 0.0
	if _sniper_bolt != null:
		_sniper_bolt.position = _sniper_bolt_base
		_sniper_bolt.rotation_degrees = Vector3.ZERO
	for k in _models.keys():
		var m: Node3D = _models[k]
		if is_instance_valid(m):
			m.visible = (int(k) == slot)
	if changed and slot > 0:
		_equip_timer = _equip_duration

func trigger_bolt_cycle(duration: float = 0.72) -> void:
	_bolt_cycle_duration = maxf(0.35, duration)
	_bolt_cycle_timer = _bolt_cycle_duration

func get_foregrip_world_pos(slot: int) -> Vector3:
	if _holder == null or not _holder.is_inside_tree() or not FOREGRIP_LOCAL.has(slot):
		return Vector3.INF
	return _holder.to_global(FOREGRIP_LOCAL[slot] as Vector3)

func trigger_muzzle_flash() -> void:
	if _muzzle_flash != null:
		_muzzle_flash.visible = true
		_flash_timer = 0.05

func trigger_recoil(kick_z: float = 0.045, kick_pitch_deg: float = 7.5) -> void:
	_recoil_z = minf(0.11, _recoil_z + kick_z)
	_recoil_pitch = minf(22.0, _recoil_pitch + kick_pitch_deg)

func trigger_reload(duration: float, slot: int) -> void:
	_reload_duration = maxf(0.4, duration)
	_reload_timer = _reload_duration
	_reload_slot = slot
	_mag_dropped = false
	_bolt_racked = false

func cancel_reload() -> void:
	_reload_timer = 0.0
	if _rifle_mag != null:
		_rifle_mag.position = _rifle_mag_base
		_rifle_mag.visible = true
	if _sniper_mag != null:
		_sniper_mag.position = _sniper_mag_base
		_sniper_mag.visible = true
	if _rpg_warhead != null:
		_rpg_warhead.position = Vector3.ZERO
		_rpg_warhead.visible = true
	if _holder != null:
		_holder.position = _base_pos
		_holder.rotation_degrees = _base_rot_deg

func _drop_empty_mag(src_mag: MeshInstance3D) -> void:
	if src_mag == null or not src_mag.is_inside_tree():
		return
	var root := get_tree().current_scene
	if root == null:
		return
	var rb := RigidBody3D.new()
	rb.collision_layer = 0
	rb.collision_mask = 1
	rb.mass = 0.25
	var mi := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = Vector3(0.032, 0.16, 0.062)
	mi.mesh = bm
	mi.material_override = src_mag.material_override
	rb.add_child(mi)
	var cs := CollisionShape3D.new()
	var sh := BoxShape3D.new()
	sh.size = bm.size
	cs.shape = sh
	rb.add_child(cs)
	root.add_child(rb)
	rb.global_transform = src_mag.global_transform
	rb.linear_velocity = Vector3(randf_range(-0.6, 0.6), -1.2, randf_range(-0.6, 0.6))
	rb.angular_velocity = Vector3(randf_range(-6.0, 6.0), randf_range(-6.0, 6.0), randf_range(-6.0, 6.0))
	get_tree().create_timer(3.5).timeout.connect(rb.queue_free)

func _process(delta: float) -> void:
	if _flash_timer > 0.0:
		_flash_timer -= delta
		if _flash_timer <= 0.0 and _muzzle_flash != null:
			_muzzle_flash.visible = false
	if _holder == null:
		return

	# Multi-phase 3D Reload Animation (tilt -> mag drop -> fresh mag insert -> bolt rack)
	if _reload_timer > 0.0:
		_reload_timer = maxf(0.0, _reload_timer - delta)
		var p := 1.0 - clampf(_reload_timer / maxf(0.01, _reload_duration), 0.0, 1.0)
		# Smooth bell curve for weapon cant/tilt during reload
		var tilt_env := 0.0
		if p < 0.20:
			tilt_env = smoothstep(0.0, 0.20, p)
		elif p < 0.80:
			tilt_env = 1.0
		else:
			tilt_env = 1.0 - smoothstep(0.80, 1.0, p)

		var bump_y := 0.0
		var bolt_kick := 0.0
		var active_mag: MeshInstance3D = _rifle_mag if _reload_slot == 1 else (_sniper_mag if _reload_slot == 6 else null)
		var mag_base: Vector3 = _rifle_mag_base if _reload_slot == 1 else _sniper_mag_base

		if active_mag != null:
			if p < 0.22:
				active_mag.visible = true
				active_mag.position = mag_base
			elif p < 0.42:
				var out_t := (p - 0.22) / 0.20
				active_mag.visible = true
				active_mag.position = mag_base + Vector3(0.0, -0.24 * out_t, 0.0)
			elif p < 0.56:
				if not _mag_dropped:
					_mag_dropped = true
					_drop_empty_mag(active_mag)
				active_mag.visible = false
			elif p < 0.78:
				var in_t := (p - 0.56) / 0.22
				active_mag.visible = true
				active_mag.position = mag_base + Vector3(0.0, -0.24 * (1.0 - in_t), 0.0)
				if in_t > 0.82:
					bump_y = sin((in_t - 0.82) / 0.18 * PI) * 0.032
			else:
				active_mag.visible = true
				active_mag.position = mag_base
				if not _bolt_racked and p >= 0.82:
					_bolt_racked = true
				bolt_kick = sin(clampf((p - 0.80) / 0.14, 0.0, 1.0) * PI) * 0.045
		elif _reload_slot == 2 and _rpg_warhead != null:
			if p < 0.35:
				_rpg_warhead.visible = false
			elif p < 0.80:
				var slide_t := (p - 0.35) / 0.45
				_rpg_warhead.visible = true
				_rpg_warhead.position = Vector3(0.0, 0.0, -0.36 * (1.0 - slide_t))
			else:
				_rpg_warhead.visible = true
				_rpg_warhead.position = Vector3.ZERO
				bump_y = sin(clampf((p - 0.80) / 0.14, 0.0, 1.0) * PI) * 0.025

		_holder.position = _base_pos + Vector3(0.03 * tilt_env, -0.05 * tilt_env + bump_y, bolt_kick)
		_holder.rotation_degrees = _base_rot_deg + Vector3(-24.0 * tilt_env + bolt_kick * 120.0, 14.0 * tilt_env, 36.0 * tilt_env)
		if _reload_timer <= 0.0:
			cancel_reload()
		return

	# Smooth Equip / Draw from sling animation when switching weapons!
	if _equip_timer > 0.0:
		_equip_timer = maxf(0.0, _equip_timer - delta)
		var ep := 1.0 - clampf(_equip_timer / maxf(0.01, _equip_duration), 0.0, 1.0)
		var inv := pow(1.0 - ep, 2.2)
		var settle := sin(ep * PI) * 0.015
		_holder.position = _base_pos + Vector3(0.05 * inv, -0.22 * inv + settle, 0.14 * inv)
		_holder.rotation_degrees = _base_rot_deg + Vector3(-48.0 * inv, 22.0 * inv, 34.0 * inv)
		if _equip_timer <= 0.0:
			_holder.position = _base_pos
			_holder.rotation_degrees = _base_rot_deg
		return

	# Crisp Sniper Bolt-Action Cycling animation (cant -> lift bolt -> pull back -> chamber forward -> lock)
	if _bolt_cycle_timer > 0.0:
		_bolt_cycle_timer = maxf(0.0, _bolt_cycle_timer - delta)
		var bp := 1.0 - clampf(_bolt_cycle_timer / maxf(0.01, _bolt_cycle_duration), 0.0, 1.0)
		var cant := 0.0
		if bp < 0.18:
			cant = smoothstep(0.0, 0.18, bp)
		elif bp < 0.78:
			cant = 1.0
		else:
			cant = 1.0 - smoothstep(0.78, 1.0, bp)
		var pull := 0.0
		var lift := 0.0
		if bp >= 0.16 and bp < 0.42:
			var t := (bp - 0.16) / 0.26
			lift = smoothstep(0.0, 0.35, t)
			pull = smoothstep(0.25, 1.0, t)
		elif bp >= 0.42 and bp < 0.72:
			var t := (bp - 0.42) / 0.30
			pull = 1.0 - smoothstep(0.0, 0.75, t)
			lift = 1.0 - smoothstep(0.65, 1.0, t)
		if _sniper_bolt != null:
			_sniper_bolt.position = _sniper_bolt_base + Vector3(0.0, lift * 0.018, pull * 0.095)
			_sniper_bolt.rotation_degrees = Vector3(0.0, 0.0, lift * 42.0)
		_recoil_z = lerpf(_recoil_z, 0.0, clampf(delta * 14.0, 0.0, 1.0))
		_recoil_pitch = lerpf(_recoil_pitch, 0.0, clampf(delta * 12.0, 0.0, 1.0))
		_holder.position = _base_pos + Vector3(0.015 * cant, -0.018 * cant - _recoil_z * 0.4, _recoil_z + pull * 0.025)
		_holder.rotation_degrees = _base_rot_deg + Vector3(_recoil_pitch - 8.0 * cant, 10.0 * cant, 20.0 * cant)
		if _bolt_cycle_timer <= 0.0 and _sniper_bolt != null:
			_sniper_bolt.position = _sniper_bolt_base
			_sniper_bolt.rotation_degrees = Vector3.ZERO
		return

	if _recoil_z > 0.0005 or _recoil_pitch > 0.05:
		_recoil_z = lerpf(_recoil_z, 0.0, clampf(delta * 16.0, 0.0, 1.0))
		_recoil_pitch = lerpf(_recoil_pitch, 0.0, clampf(delta * 14.0, 0.0, 1.0))
		_holder.position = _base_pos + Vector3(0.0, -_recoil_z * 0.5, _recoil_z)
		_holder.rotation_degrees = _base_rot_deg + Vector3(_recoil_pitch, 0.0, 0.0)

func _make_mat(col: Color, rough: float = 0.48, metal: float = 0.35, emit: Color = Color.BLACK, emit_e: float = 0.0) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = col
	m.roughness = rough
	m.metallic = metal
	if emit_e > 0.01:
		m.emission_enabled = true
		m.emission = emit
		m.emission_energy_multiplier = emit_e
	return m

func _add_box(p: Node3D, pos: Vector3, sz: Vector3, mat: Material, rot_deg: Vector3 = Vector3.ZERO) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = sz
	mi.mesh = bm
	mi.material_override = mat
	mi.position = pos
	mi.rotation_degrees = rot_deg
	p.add_child(mi)
	return mi

func _add_cyl(p: Node3D, pos: Vector3, r_bot: float, r_top: float, h: float, mat: Material, rot_deg: Vector3 = Vector3(90.0, 0.0, 0.0)) -> void:
	var mi := MeshInstance3D.new()
	var cm := CylinderMesh.new()
	cm.bottom_radius = r_bot
	cm.top_radius = r_top
	cm.height = h
	cm.radial_segments = 10
	mi.mesh = cm
	mi.material_override = mat
	mi.position = pos
	mi.rotation_degrees = rot_deg
	p.add_child(mi)

func _build_assault_rifle(parent: Node3D) -> Node3D:
	var root := Node3D.new()
	parent.add_child(root)
	var gunmetal := _make_mat(Color(0.14, 0.15, 0.17), 0.42, 0.72)
	var polymer := _make_mat(Color(0.18, 0.19, 0.20), 0.78, 0.10)
	var tan_rail := _make_mat(Color(0.46, 0.40, 0.30), 0.72, 0.12)
	# Upper/lower receiver + barrel + muzzle brake
	_add_box(root, Vector3(0.0, 0.05, -0.06), Vector3(0.055, 0.085, 0.34), gunmetal)
	_add_box(root, Vector3(0.0, 0.055, -0.32), Vector3(0.048, 0.062, 0.22), tan_rail)
	_add_cyl(root, Vector3(0.0, 0.06, -0.49), 0.014, 0.014, 0.26, gunmetal)
	# Stock, pistol grip & curved magazine
	_add_box(root, Vector3(0.0, 0.04, 0.22), Vector3(0.044, 0.105, 0.24), polymer)
	_add_box(root, Vector3(0.0, -0.045, 0.04), Vector3(0.036, 0.11, 0.045), polymer, Vector3(-18.0, 0.0, 0.0))
	_rifle_mag = _add_box(root, _rifle_mag_base, Vector3(0.032, 0.17, 0.062), gunmetal, Vector3(14.0, 0.0, 0.0))
	# Holo optic sight with glowing crimson reticle dot, tactical foregrip & muzzle brake!
	var holo_dot := _make_mat(Color(1.0, 0.18, 0.14), 0.15, 0.10, Color(1.0, 0.22, 0.16), 3.0)
	_add_box(root, Vector3(0.0, 0.115, -0.05), Vector3(0.042, 0.048, 0.085), polymer)
	_add_box(root, Vector3(0.0, 0.118, -0.04), Vector3(0.012, 0.012, 0.012), holo_dot)
	_add_box(root, Vector3(0.0, 0.095, -0.28), Vector3(0.032, 0.012, 0.26), gunmetal)
	_add_box(root, Vector3(0.0, -0.015, -0.30), Vector3(0.030, 0.085, 0.036), polymer, Vector3(12.0, 0.0, 0.0))
	_add_cyl(root, Vector3(0.0, 0.06, -0.63), 0.020, 0.020, 0.055, gunmetal)
	return root

func _build_rpg_launcher(parent: Node3D) -> Node3D:
	var root := Node3D.new()
	parent.add_child(root)
	var steel := _make_mat(Color(0.22, 0.26, 0.20), 0.48, 0.65)
	var wood := _make_mat(Color(0.48, 0.28, 0.14), 0.76, 0.05)
	var warhead := _make_mat(Color(0.26, 0.36, 0.18), 0.42, 0.45)
	var brass := _make_mat(Color(0.82, 0.68, 0.26), 0.32, 0.85)
	# Long launch tube + wooden heat shield + flared rear venturi bell
	_add_cyl(root, Vector3(0.0, 0.08, -0.05), 0.036, 0.036, 0.96, steel)
	_add_cyl(root, Vector3(0.0, 0.08, -0.08), 0.046, 0.046, 0.36, wood)
	_add_cyl(root, Vector3(0.0, 0.08, 0.46), 0.056, 0.034, 0.16, steel)
	# Pistol grip, foregrip & flip-up iron sights
	_add_box(root, Vector3(0.0, -0.02, -0.02), Vector3(0.036, 0.12, 0.045), wood, Vector3(-16.0, 0.0, 0.0))
	_add_box(root, Vector3(0.0, -0.015, 0.16), Vector3(0.032, 0.10, 0.040), steel, Vector3(10.0, 0.0, 0.0))
	_add_box(root, Vector3(0.0, 0.135, -0.36), Vector3(0.016, 0.055, 0.014), steel)
	_add_box(root, Vector3(0.0, 0.125, -0.06), Vector3(0.022, 0.042, 0.014), steel)
	# Iconic PG-7V conical warhead protruding from muzzle! (animated on reload)
	_rpg_warhead = Node3D.new()
	root.add_child(_rpg_warhead)
	_add_cyl(_rpg_warhead, Vector3(0.0, 0.08, -0.58), 0.038, 0.068, 0.16, warhead)
	_add_cyl(_rpg_warhead, Vector3(0.0, 0.08, -0.73), 0.068, 0.012, 0.16, warhead)
	_add_cyl(_rpg_warhead, Vector3(0.0, 0.08, -0.82), 0.014, 0.008, 0.05, brass)
	return root

func _build_water_cannon(parent: Node3D) -> Node3D:
	var root := Node3D.new()
	parent.add_child(root)
	var yellow := _make_mat(Color(0.95, 0.78, 0.12), 0.36, 0.25)
	var cyan := _make_mat(Color(0.14, 0.72, 0.96), 0.28, 0.30, Color(0.12, 0.65, 0.95), 0.5)
	var brass := _make_mat(Color(0.84, 0.68, 0.22), 0.30, 0.85)
	_add_cyl(root, Vector3(0.0, 0.06, -0.14), 0.058, 0.058, 0.42, yellow)
	_add_cyl(root, Vector3(0.0, 0.13, -0.10), 0.042, 0.042, 0.28, cyan)
	_add_cyl(root, Vector3(0.0, 0.06, -0.44), 0.024, 0.034, 0.22, brass)
	_add_box(root, Vector3(0.0, -0.03, 0.02), Vector3(0.04, 0.11, 0.05), yellow)
	return root

func _build_flamethrower(parent: Node3D) -> Node3D:
	var root := Node3D.new()
	parent.add_child(root)
	var red_tank := _make_mat(Color(0.76, 0.14, 0.10), 0.38, 0.45)
	var dark_iron := _make_mat(Color(0.16, 0.17, 0.19), 0.52, 0.78)
	var pilot := _make_mat(Color(1.0, 0.55, 0.10), 0.2, 0.1, Color(1.0, 0.48, 0.08), 3.2)
	_add_box(root, Vector3(0.0, 0.06, -0.10), Vector3(0.075, 0.085, 0.38), dark_iron)
	_add_cyl(root, Vector3(0.0, -0.04, -0.18), 0.055, 0.055, 0.32, red_tank)
	_add_cyl(root, Vector3(0.0, 0.065, -0.44), 0.028, 0.028, 0.36, dark_iron)
	_add_cyl(root, Vector3(0.0, 0.04, -0.63), 0.016, 0.012, 0.05, pilot)
	return root

func _build_gravity_gun(parent: Node3D) -> Node3D:
	var root := Node3D.new()
	parent.add_child(root)
	var titanium := _make_mat(Color(0.24, 0.26, 0.30), 0.36, 0.78)
	var cyan_core := _make_mat(Color(0.20, 0.92, 1.0), 0.18, 0.15, Color(0.18, 0.88, 1.0), 3.4)
	_add_box(root, Vector3(0.0, 0.06, -0.08), Vector3(0.11, 0.10, 0.36), titanium)
	# Glowing zero-point energy core
	var core := MeshInstance3D.new()
	var sm := SphereMesh.new()
	sm.radius = 0.068
	sm.height = 0.136
	core.mesh = sm
	core.material_override = cyan_core
	core.position = Vector3(0.0, 0.06, -0.32)
	root.add_child(core)
	# 3 angled forward energy prongs
	for ang in [0.0, 120.0, 240.0]:
		var rad := deg_to_rad(ang)
		var px := cos(rad) * 0.075
		var py := 0.06 + sin(rad) * 0.075
		_add_box(root, Vector3(px, py, -0.44), Vector3(0.024, 0.024, 0.22), titanium)
	return root

func _build_sniper_rifle(parent: Node3D) -> Node3D:
	var root := Node3D.new()
	parent.add_child(root)
	var gunmetal := _make_mat(Color(0.12, 0.13, 0.15), 0.36, 0.80)
	var chassis := _make_mat(Color(0.32, 0.36, 0.26), 0.65, 0.18)
	var lens := _make_mat(Color(0.18, 0.72, 1.0), 0.12, 0.25, Color(0.14, 0.65, 1.0), 1.6)
	# Long precision chassis, heavy fluted barrel & suppressor
	_add_box(root, Vector3(0.0, 0.05, -0.04), Vector3(0.052, 0.082, 0.42), chassis)
	_add_box(root, Vector3(0.0, 0.035, 0.26), Vector3(0.042, 0.11, 0.26), chassis)
	_add_cyl(root, Vector3(0.0, 0.065, -0.52), 0.015, 0.014, 0.62, gunmetal)
	_add_cyl(root, Vector3(0.0, 0.065, -0.86), 0.024, 0.024, 0.22, gunmetal)
	# High-magnification optical scope with elevation turrets, bolt handle, cheek riser & folded bipod!
	_add_cyl(root, Vector3(0.0, 0.145, -0.10), 0.024, 0.028, 0.34, gunmetal)
	_add_cyl(root, Vector3(0.0, 0.145, -0.28), 0.028, 0.028, 0.02, lens)
	_add_cyl(root, Vector3(0.0, 0.178, -0.08), 0.012, 0.012, 0.024, gunmetal, Vector3.ZERO)
	_sniper_bolt = _add_box(root, _sniper_bolt_base, Vector3(0.055, 0.016, 0.016), gunmetal)
	_add_box(root, Vector3(0.0, 0.088, 0.24), Vector3(0.046, 0.034, 0.15), chassis)
	for bx in [-0.042, 0.042]:
		_add_cyl(root, Vector3(bx, 0.012, -0.44), 0.008, 0.008, 0.24, gunmetal)
	# Magazine & pistol grip
	_sniper_mag = _add_box(root, _sniper_mag_base, Vector3(0.036, 0.12, 0.075), gunmetal)
	_add_box(root, Vector3(0.0, -0.045, 0.06), Vector3(0.036, 0.11, 0.045), gunmetal, Vector3(-18.0, 0.0, 0.0))
	return root
