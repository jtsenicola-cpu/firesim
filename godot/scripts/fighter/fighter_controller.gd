class_name FighterController
extends CharacterBody3D
## Unified Fighter CharacterBody3D driven solely by InputCommand (Player, AI, or future Multiplayer RPC).
## Loads res://assets/models/soldier.glb, drives 8-way directional mocap animations, combat, doors, and respawn.

@export var fighter_name: String = "Vanguard"
@export var is_player: bool = false
@export var team_id: int = 0 ## 0 = Blue Squad (Allies), 1 = Red Squad (Enemies)
@export var ai_role: String = "assault" ## assault | north_flank | south_flank | sniper | demo
@export var accent_color: Color = Color(0.98, 0.80, 0.08)
@export var max_hp: float = 135.0
@export var walk_speed: float = 4.3
@export var sprint_speed: float = 6.2
@export var crouch_speed: float = 2.5
@export var jump_velocity: float = 6.2
@export var model_yaw_offset: float = 0.0 ## Faces away from over-the-shoulder camera (-Z)

const EuphoriaRagdollScript := preload("res://scripts/fighter/euphoria_ragdoll.gd")
const GoreSystemScript := preload("res://scripts/fighter/gore_system.gd")
const FireHazardScript := preload("res://scripts/sim/fire_sim.gd")
const WeaponModelsScript := preload("res://scripts/fighter/weapon_models.gd")
const SmokeGrenadeScript := preload("res://scripts/world/smoke_grenade.gd")

const GRAVITY: float = 19.6
const MELEE_RANGE: float = 2.35
const MELEE_DAMAGE: float = 16.0
const RIFLE_RANGE: float = 58.0
const RIFLE_DAMAGE: float = 11.0
const SNIPER_RANGE: float = 165.0
const SNIPER_DAMAGE: float = 72.0

enum WeaponSlot { FISTS = 0, RIFLE = 1, RPG = 2, WATERGUN = 3, FLAMETHROWER = 4, GRAVITY_GUN = 5, SNIPER = 6 }

signal hit_confirmed(was_kill: bool, is_headshot: bool)
signal weapon_picked_up(label: String)
signal damage_taken(amount: float)
signal combat_callout(text: String, col: Color)
signal directional_hit(rel_angle: float)
signal shell_shocked(strength: float)

var hp: float = 100.0
var _time_since_damage: float = 10.0
var last_attacker: Node = null
var last_hit_from: Vector3 = Vector3.INF
var last_hit_weapon: String = ""
const SPAWN_PROTECTION_DURATION: float = 10.0
var is_ko: bool = false
var is_crippled: bool = false
var is_climbing_ladder: bool = false
var is_in_cover: bool = false
var is_peeking_cover: bool = false
var cover_type: String = "" ## "low" | "high"
var cover_normal: Vector3 = Vector3.ZERO
var _cover_peek_side: float = 1.0
var _cover_toggle_cd: float = 0.0
var _cover_lean_offset: Vector3 = Vector3.ZERO
var _ladder_route: Dictionary = {}
var _ladder_phase: float = 0.0
var _ladder_step_timer: float = 0.0
var _ladder_cooldown: float = 0.0
var _cripple_time: float = 0.0
var _cripple_bleed_decal_timer: float = 0.0
var _crippled_limb: String = "leg_l"
var _cripple_attacker: Node = null
var _cripple_weapon: String = ""
var spawn_protection: float = SPAWN_PROTECTION_DURATION
var respawn_timer: float = 0.0
var attack_cooldown: float = 0.0
var grenade_cooldown: float = 0.0
var smoke_cooldown: float = 0.0
var hit_flash_timer: float = 0.0
var burn_timer: float = 0.0
var _burn_attacker: Node = null
var slide_timer: float = 0.0
var slide_cooldown: float = 0.0
var _slide_dir: Vector3 = Vector3.ZERO
var roll_timer: float = 0.0
var roll_cooldown: float = 0.0
var _roll_dir: Vector3 = Vector3.ZERO
var _roll_local_dir: Vector2 = Vector2(0.0, -1.0)
var _vault_active: bool = false
var _vault_t: float = 0.0
var _vault_duration: float = 0.38
var _vault_start: Vector3 = Vector3.ZERO
var _vault_peak: Vector3 = Vector3.ZERO
var _vault_end: Vector3 = Vector3.ZERO
var _vault_is_mantle: bool = false
var driving_vehicle: Node = null
var _grav_held_body: RigidBody3D = null
var grapple_cooldown: float = 0.0
var _death_handoff_token: int = 0
const MAX_CARRIED_WEAPONS: int = 2
const MAG_CAPACITIES := { 1: 30, 2: 1, 6: 5 }

var weapon_slot: int = WeaponSlot.FISTS
var unlocked_weapons: Dictionary = { 0: true } ## Fists [0] always available + max 2 scavenged weapons!
var carried_weapons: Array[int] = [] ## Ordered list of up to 2 scavenged WeaponSlot ints
var ammo_in_mag: Dictionary = { 1: 30, 2: 1, 6: 5 }
var reload_timer: float = 0.0
var is_hovering_enemy: bool = false
var is_aiming_ads: bool = false
var _shake_trauma: float = 0.0
var _kill_streak: int = 0
var _multi_kill_count: int = 0
var _multi_kill_timer: float = 0.0
var _step_timer: float = 0.0
var _cam_roll: float = 0.0
var _upper_recoil: float = 0.0
var _gta_time: float = 0.0
var _gta_bank: float = 0.0
var _gta_lean: float = 0.0
var _prev_body_yaw: float = 0.0
var _was_on_floor: bool = true
var _air_fall_speed: float = 0.0
var _landing_absorb: float = 0.0
var _flinch_timer: float = 0.0
var _flinch_duration: float = 0.26
var _flinch_bone: String = "Chest_8"
var _flinch_rot: Vector3 = Vector3.ZERO
var _punch_timer: float = 0.0
var _punch_side: float = 1.0
var _brake_timer: float = 0.0
var _slope_tilt: Vector2 = Vector2.ZERO
var _aim_yaw: float = 0.0
var _aim_pitch: float = -0.15
var _current_anim: String = ""
var _anim_player: AnimationPlayer = null
var _anim_tree: AnimationTree = null
var _loco_blend_vec: Vector2 = Vector2.ZERO
var _upper_aim_blend: float = 0.0
var _crouch_blend: float = 0.0
var _hip_ik_drop: float = 0.0
var _foot_l_lift: float = 0.0
var _foot_r_lift: float = 0.0
var _grenade_anim_timer: float = 0.0
var _vault_anim_timer: float = 0.0
var _door_push_timer: float = 0.0
var _stumble_timer: float = 0.0
var _stumble_dir: float = 1.0
var _equip_anim_timer: float = 0.0
var _bolt_cycle_timer: float = 0.0
var _blast_ragdoll_timer: float = 0.0
var _limp_phase: float = 0.0
static var _casing_pool: Array[RigidBody3D] = []
static var _casing_pool_idx: int = 0
static var _spark_pool: Array[GPUParticles3D] = []
static var _spark_pool_idx: int = 0
static var _blood_pool: Array[GPUParticles3D] = []
static var _blood_pool_idx: int = 0

var _anim_lod_tick: int = 0
var _model_root: Node3D = null
var _camera_pivot: Node3D = null
var _spring_arm: SpringArm3D = null
var _camera: Camera3D = null
var _ai_brain: Node = null
var _meshes: Array[MeshInstance3D] = []
var _surface_mats: Array[Dictionary] = [] ## [{ mat: StandardMaterial3D, base_col: Color }]
var _team_ring: MeshInstance3D = null
var _hit_flash_mat: StandardMaterial3D = null
var _body_collider: CollisionShape3D = null
var _contact_shadow: MeshInstance3D = null
var _weapon_models: Node = null
var _last_visual_slot: int = -1
var _skeleton: Skeleton3D = null
var _is_mixamo_rig: bool = false
var _mixamo_gait_phase: float = 0.0
var _ragdoll: Node = null
var _gore: Node = null
static var _mixamo_anim_cache: Dictionary = {} ## clip_stem -> Animation (loaded once from res://assets/animations/*.fbx)
static var _mixamo_cache_loaded: bool = false

func _ready() -> void:
	hp = max_hp
	collision_layer = 2
	collision_mask = 1 | 2
	_hit_flash_mat = StandardMaterial3D.new()
	_hit_flash_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	_hit_flash_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	_hit_flash_mat.albedo_color = Color(1.0, 0.22, 0.16, 0.22)
	_setup_collider()
	_setup_soldier_model()
	_setup_contact_shadow()
	if is_player:
		_setup_player_camera()
		WorldSim.explosion_occurred.connect(_on_world_explosion)
	else:
		var ai_script: Script = load("res://scripts/fighter/fighter_ai.gd")
		_ai_brain = ai_script.new()
		_ai_brain.name = "AIBrain"
		add_child(_ai_brain)
	weapon_slot = WeaponSlot.FISTS
	unlocked_weapons = { 0: true }
	carried_weapons.clear()
	if WorldSim.is_tdm():
		_aim_yaw = -PI * 0.25 if team_id == 0 else PI * 0.75
		rotation.y = _aim_yaw
	_setup_team_ring()
	WorldSim.mode_changed.connect(_on_world_mode_changed)
	refresh_team_visuals()
	WorldSim.register_fighter(self)

func _setup_collider() -> void:
	_body_collider = CollisionShape3D.new()
	var cap := CapsuleShape3D.new()
	cap.radius = 0.36
	cap.height = 1.76
	_body_collider.shape = cap
	_body_collider.position = Vector3(0.0, 0.88, 0.0)
	add_child(_body_collider)

func _setup_soldier_model() -> void:
	_model_root = Node3D.new()
	_model_root.name = "ModelRoot"
	add_child(_model_root)

	# Prefer lightweight compressed Mixamo fighter.glb if present; otherwise use fast 5.8 MB soldier.glb with 18 built-in mocap clips!
	var packed: PackedScene = load("res://assets/animations/fighter.glb") if ResourceLoader.exists("res://assets/animations/fighter.glb") else null
	var using_fbx := (packed != null)
	if packed == null:
		packed = load("res://assets/models/soldier.glb")
	if packed != null:
		var inst: Node3D = packed.instantiate()
		inst.rotation.y = (PI + model_yaw_offset) if using_fbx else model_yaw_offset
		_model_root.add_child(inst)
		_anim_player = _find_animation_player(inst)
		if using_fbx:
			_load_mixamo_fbx_animations(inst)
		_strip_horizontal_root_motion(_anim_player)
		_collect_meshes(inst)
		_skeleton = _find_skeleton(inst)
		if _skeleton != null:
			_is_mixamo_rig = (_skeleton.find_bone("mixamorig_Hips") >= 0)
			if not _is_mixamo_rig and _anim_player != null:
				_setup_animation_tree(inst)
			_ragdoll = EuphoriaRagdollScript.new()
			_ragdoll.name = "EuphoriaRagdoll"
			add_child(_ragdoll)
			_ragdoll.setup(_skeleton)
			_gore = GoreSystemScript.new()
			_gore.name = "GoreSystem"
			add_child(_gore)
			_gore.setup(_skeleton, _ragdoll)
			_weapon_models = WeaponModelsScript.new()
			_weapon_models.setup(_skeleton)
			_weapon_models.set_weapon_slot(weapon_slot)
			_last_visual_slot = weapon_slot
	else:
		# Clean fallback capsule if GLB/FBX is missing
		var fallback := MeshInstance3D.new()
		var cm := CapsuleMesh.new()
		cm.radius = 0.34
		cm.height = 1.72
		fallback.mesh = cm
		fallback.position = Vector3(0.0, 0.86, 0.0)
		var mat := StandardMaterial3D.new()
		mat.albedo_color = accent_color
		fallback.material_override = mat
		_model_root.add_child(fallback)
		_meshes.append(fallback)

func _setup_animation_tree(model_inst: Node3D) -> void:
	# Continuous 360-degree 2D BlendSpace locomotion + upper-body aiming/reload mask + smooth crouch blend!
	if _anim_player == null or _skeleton == null:
		return
	var tree := AnimationTree.new()
	tree.name = "FighterAnimTree"
	model_inst.add_child(tree)
	tree.anim_player = tree.get_path_to(_anim_player)

	var root := AnimationNodeBlendTree.new()

	var bs := AnimationNodeBlendSpace2D.new()
	bs.blend_mode = AnimationNodeBlendSpace2D.BLEND_MODE_INTERPOLATED
	bs.min_space = Vector2(-1.1, -1.1)
	bs.max_space = Vector2(1.1, 1.1)
	var pts := [
		[Vector2(0.0, 0.0),   "rifle_idle"],
		[Vector2(0.0, 1.0),   "rifle_run_forward"],
		[Vector2(0.7, 0.7),   "rifle_run_forward_right"],
		[Vector2(-0.7, 0.7),  "rifle_run_forward_left"],
		[Vector2(1.0, 0.0),   "rifle_run_right"],
		[Vector2(-1.0, 0.0),  "rifle_run_left"],
		[Vector2(0.0, -1.0),  "rifle_run_backward"],
		[Vector2(0.7, -0.7),  "rifle_run_backward_right"],
		[Vector2(-0.7, -0.7), "rifle_run_backward_left"],
	]
	for pt in pts:
		var matched := _resolve_anim_name(String(pt[1]))
		if matched != "":
			var an := AnimationNodeAnimation.new()
			an.animation = matched
			var anim_res := _anim_player.get_animation(matched)
			if anim_res != null:
				anim_res.loop_mode = Animation.LOOP_LINEAR
			bs.add_blend_point(an, pt[0])

	var loco_scale := AnimationNodeTimeScale.new()
	var upper_anim := AnimationNodeAnimation.new()
	var aim_clip := _resolve_anim_name("rifle_idle_aiming")
	if aim_clip != "":
		upper_anim.animation = aim_clip
		var ares := _anim_player.get_animation(aim_clip)
		if ares != null:
			ares.loop_mode = Animation.LOOP_LINEAR

	var upper_blend := AnimationNodeBlend2.new()
	upper_blend.filter_enabled = true
	var skel_rel := String(model_inst.get_path_to(_skeleton))
	for ub in ["Spine_9", "Chest_8", "Neck_7", "Head_6", "ArmL_2", "ForeL_1", "HandL_0", "ArmR_5", "ForeR_4", "HandR_3"]:
		if _skeleton.find_bone(ub) >= 0:
			upper_blend.set_filter_path(NodePath(skel_rel + ":" + ub), true)

	var crouch_anim := AnimationNodeAnimation.new()
	var cr_clip := _resolve_anim_name("rifle_idle_crouching")
	if cr_clip != "":
		crouch_anim.animation = cr_clip
		var cres := _anim_player.get_animation(cr_clip)
		if cres != null:
			cres.loop_mode = Animation.LOOP_LINEAR
	var crouch_blend := AnimationNodeBlend2.new()

	root.add_node("loco", bs, Vector2(-420, -40))
	root.add_node("loco_scale", loco_scale, Vector2(-220, -40))
	root.add_node("upper_aim", upper_anim, Vector2(-220, 140))
	root.add_node("upper_blend", upper_blend, Vector2(-20, 20))
	root.add_node("crouch_anim", crouch_anim, Vector2(-20, 200))
	root.add_node("crouch_blend", crouch_blend, Vector2(180, 60))

	root.connect_node("loco_scale", 0, "loco")
	root.connect_node("upper_blend", 0, "loco_scale")
	root.connect_node("upper_blend", 1, "upper_aim")
	root.connect_node("crouch_blend", 0, "upper_blend")
	root.connect_node("crouch_blend", 1, "crouch_anim")
	root.connect_node("output", 0, "crouch_blend")

	tree.tree_root = root
	tree.active = true
	_anim_tree = tree

func _set_anim_tree_active(enabled: bool) -> void:
	if _anim_tree != null and _anim_tree.active != enabled:
		_anim_tree.active = enabled

func _load_mixamo_fbx_animations(inst: Node3D) -> void:
	if _anim_player == null:
		_anim_player = AnimationPlayer.new()
		_anim_player.name = "AnimationPlayer"
		inst.add_child(_anim_player)
	if not _mixamo_cache_loaded:
		_mixamo_cache_loaded = true
		var dir := DirAccess.open("res://assets/animations")
		if dir != null:
			dir.list_dir_begin()
			var fname := dir.get_next()
			while fname != "":
				if not dir.current_is_dir() and fname.to_lower().ends_with(".fbx") and fname.to_lower() != "fighter.fbx":
					var p: PackedScene = load("res://assets/animations/" + fname)
					if p != null:
						var tmp := p.instantiate()
						var tap := _find_animation_player(tmp)
						if tap != null:
							for aname in tap.get_animation_list():
								var src := tap.get_animation(aname)
								if src != null and src.get_track_count() > 4:
									var stem := fname.get_basename().to_lower()
									_mixamo_anim_cache[stem] = src.duplicate()
									break
						tmp.queue_free()
				fname = dir.get_next()
			dir.list_dir_end()
	if not _mixamo_anim_cache.is_empty():
		var lib := AnimationLibrary.new()
		for stem in _mixamo_anim_cache.keys():
			lib.add_animation(String(stem), (_mixamo_anim_cache[stem] as Animation).duplicate())
		if _anim_player.has_animation_library("mixamo"):
			_anim_player.remove_animation_library("mixamo")
		_anim_player.add_animation_library("mixamo", lib)

func _setup_contact_shadow() -> void:
	# Grounded ambient contact shadow under boots (UE5 grounded feel)
	var shadow_mesh := MeshInstance3D.new()
	var quad := QuadMesh.new()
	quad.size = Vector2(1.15, 1.15)
	shadow_mesh.mesh = quad
	shadow_mesh.rotation_degrees.x = -90.0
	shadow_mesh.position = Vector3(0.0, 0.03, 0.0)
	shadow_mesh.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	var mat := StandardMaterial3D.new()
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mat.albedo_color = Color(0.03, 0.05, 0.08, 0.45)
	var grad := GradientTexture2D.new()
	grad.fill = GradientTexture2D.FILL_RADIAL
	grad.fill_from = Vector2(0.5, 0.5)
	grad.fill_to = Vector2(0.5, 0.0)
	var g := Gradient.new()
	g.set_color(0, Color(1, 1, 1, 1))
	g.set_color(1, Color(1, 1, 1, 0))
	grad.gradient = g
	mat.albedo_texture = grad
	shadow_mesh.material_override = mat
	_contact_shadow = shadow_mesh
	add_child(shadow_mesh)

func _setup_player_camera() -> void:
	_camera_pivot = Node3D.new()
	_camera_pivot.name = "CameraPivot"
	_camera_pivot.top_level = true
	_camera_pivot.position = global_position + Vector3(0.0, 1.62, 0.0)
	add_child(_camera_pivot)

	_spring_arm = SpringArm3D.new()
	_spring_arm.spring_length = 2.75
	_spring_arm.margin = 0.25
	_spring_arm.collision_mask = 1
	_spring_arm.add_excluded_object(get_rid())
	_spring_arm.position = Vector3(0.95, 0.28, 0.0)
	_camera_pivot.add_child(_spring_arm)

	_camera = Camera3D.new()
	_camera.fov = 68.0
	_camera.current = true
	_spring_arm.add_child(_camera)

	# Auto-capture mouse on start (skip during headless/CLI --screenshot checks)
	var is_cli_shot := false
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--screenshot="):
			is_cli_shot = true
			break
	if not is_cli_shot:
		Input.set_mouse_mode(Input.MOUSE_MODE_CAPTURED)

func _input(event: InputEvent) -> void:
	if not is_player:
		return
	if event.is_action_pressed("toggle_mode"):
		WorldSim.cycle_mode()
		return
	if WorldSim.is_sandbox():
		return
	if event is InputEventMouseButton and event.pressed:
		if Input.get_mouse_mode() != Input.MOUSE_MODE_CAPTURED:
			Input.set_mouse_mode(Input.MOUSE_MODE_CAPTURED)
	elif event.is_action_pressed("ui_cancel"):
		Input.set_mouse_mode(Input.MOUSE_MODE_VISIBLE)
	elif event is InputEventMouseMotion:
		if Input.get_mouse_mode() == Input.MOUSE_MODE_CAPTURED or Input.is_mouse_button_pressed(MOUSE_BUTTON_RIGHT):
			var sens_mult := 0.36 if (is_aiming_ads and weapon_slot == WeaponSlot.SNIPER) else (0.68 if is_aiming_ads else 1.0)
			_aim_yaw -= event.relative.x * 0.0030 * sens_mult
			_aim_pitch = clampf(_aim_pitch - event.relative.y * 0.0025 * sens_mult, -0.85, 0.65)

func set_player_camera_active(enabled: bool) -> void:
	if _camera != null:
		_camera.current = enabled
	if enabled:
		var is_cli_shot := false
		for arg in OS.get_cmdline_user_args():
			if arg.begins_with("--screenshot="):
				is_cli_shot = true
				break
		if not is_cli_shot:
			Input.set_mouse_mode(Input.MOUSE_MODE_CAPTURED)

func _process(delta: float) -> void:
	if is_player:
		# Arrow keys also rotate camera smoothly as a fallback
		var key_yaw := Input.get_axis("ui_right", "ui_left")
		var key_pitch := Input.get_axis("ui_down", "ui_up")
		if absf(key_yaw) > 0.01 or absf(key_pitch) > 0.01:
			_aim_yaw += key_yaw * 2.2 * delta
			_aim_pitch = clampf(_aim_pitch + key_pitch * 1.6 * delta, -0.85, 0.65)
		is_aiming_ads = Input.is_action_pressed("secondary_action")
		if _camera != null:
			var ads_fov := 13.0 if weapon_slot == WeaponSlot.SNIPER else 48.0
			var horiz_spd := Vector2(velocity.x, velocity.z).length()
			var sprint_boost := 6.0 if (not is_aiming_ads and (slide_timer > 0.0 or (is_on_floor() and horiz_spd > walk_speed + 0.8))) else 0.0
			var target_fov := ads_fov if is_aiming_ads else (68.0 + sprint_boost)
			_camera.fov = lerpf(_camera.fov, target_fov, clampf(delta * 11.0, 0.0, 1.0))
		if _spring_arm != null:
			var target_len := 2.05 if is_aiming_ads else 2.75
			_spring_arm.spring_length = lerpf(_spring_arm.spring_length, target_len, clampf(delta * 12.0, 0.0, 1.0))
		var target_roll := 0.055 if slide_timer > 0.0 else 0.0
		_cam_roll = lerpf(_cam_roll, target_roll, clampf(delta * 10.0, 0.0, 1.0))
	if _camera_pivot != null:
		var cover_y_off := -0.34 if (is_in_cover and cover_type == "low" and not is_peeking_cover) else 0.0
		_camera_pivot.global_position = global_position + Vector3(0.0, 1.62 + cover_y_off, 0.0) + _cover_lean_offset
		_camera_pivot.rotation = Vector3(_aim_pitch, _aim_yaw, _cam_roll)
	if is_player and _camera != null and not is_ko:
		var hover_range := SNIPER_RANGE if weapon_slot == WeaponSlot.SNIPER else RIFLE_RANGE
		var hover_info := _query_camera_aim(hover_range)
		is_hovering_enemy = bool(hover_info["enemy_hover"])
	else:
		is_hovering_enemy = false
	if _upper_recoil > 0.001:
		_upper_recoil = lerpf(_upper_recoil, 0.0, clampf(delta * 14.0, 0.0, 1.0))
	_gta_time += delta
	if _landing_absorb > 0.001:
		_landing_absorb = lerpf(_landing_absorb, 0.0, clampf(delta * 8.5, 0.0, 1.0))
	if _flinch_timer > 0.0:
		_flinch_timer = maxf(0.0, _flinch_timer - delta)
	if _punch_timer > 0.0:
		_punch_timer = maxf(0.0, _punch_timer - delta)
	if _brake_timer > 0.0:
		_brake_timer = maxf(0.0, _brake_timer - delta)
	if _grenade_anim_timer > 0.0:
		_grenade_anim_timer = maxf(0.0, _grenade_anim_timer - delta)
	if _vault_anim_timer > 0.0:
		_vault_anim_timer = maxf(0.0, _vault_anim_timer - delta)
	if _door_push_timer > 0.0:
		_door_push_timer = maxf(0.0, _door_push_timer - delta)
	if _stumble_timer > 0.0:
		_stumble_timer = maxf(0.0, _stumble_timer - delta)
	if _equip_anim_timer > 0.0:
		_equip_anim_timer = maxf(0.0, _equip_anim_timer - delta)
	if _bolt_cycle_timer > 0.0:
		_bolt_cycle_timer = maxf(0.0, _bolt_cycle_timer - delta)
	if not is_ko and not is_crippled and not is_climbing_ladder and driving_vehicle == null and _blast_ragdoll_timer <= 0.0:
		if _is_mixamo_rig and _mixamo_anim_cache.is_empty():
			_update_procedural_mixamo_pose(delta)
		_update_per_foot_ground_ik(delta)
		var wounded_limp_dip := 0.0
		if hp > 0.0 and hp < max_hp * 0.30 and is_on_floor():
			var h_spd_l := Vector2(velocity.x, velocity.z).length()
			if h_spd_l > 0.4:
				_limp_phase += delta * (4.2 + h_spd_l * 1.35)
				wounded_limp_dip = maxf(0.0, sin(_limp_phase)) * 0.10
		if _model_root != null:
			if roll_timer > 0.0:
				var rp := 1.0 - clampf(roll_timer / 0.48, 0.0, 1.0)
				var roll_ang := rp * 360.0
				var dip := sin(rp * PI) * 0.42
				_model_root.position.y = -dip
				# Forward/back rolls pitch on X; left/right side rolls tumble on Z!
				_model_root.rotation_degrees.x = _roll_local_dir.y * roll_ang
				_model_root.rotation_degrees.z = -_roll_local_dir.x * roll_ang
			elif _vault_active:
				var vp := clampf(_vault_t / maxf(0.01, _vault_duration), 0.0, 1.0)
				var tuck := sin(vp * PI)
				_model_root.position.y = tuck * 0.14
				_model_root.rotation_degrees.x = lerpf(_model_root.rotation_degrees.x, -22.0 * tuck if _vault_is_mantle else -32.0 * tuck, clampf(delta * 16.0, 0.0, 1.0))
				_model_root.rotation_degrees.z = lerpf(_model_root.rotation_degrees.z, 18.0 * tuck, clampf(delta * 16.0, 0.0, 1.0))
			else:
				_model_root.position.y = -_landing_absorb * 0.22 + _hip_ik_drop - wounded_limp_dip
				_model_root.rotation_degrees.x = lerpf(_model_root.rotation_degrees.x, _slope_tilt.x, clampf(delta * 10.0, 0.0, 1.0))
				_model_root.rotation_degrees.z = lerpf(_model_root.rotation_degrees.z, _slope_tilt.y, clampf(delta * 10.0, 0.0, 1.0))
		# Only layer additive upper-body deltas when AnimationTree (or procedural Mixamo) writes fresh poses every frame!
		# Prevents compounding bone twists while jumping or playing non-looping clips!
		# Distant AI Animation LOD: throttle procedural bone math to 30 Hz for AI > 45m from camera!
		if is_on_floor() and roll_timer <= 0.0 and not _vault_active and ((_anim_tree != null and _anim_tree.active) or (_is_mixamo_rig and _mixamo_anim_cache.is_empty())):
			var run_upper := true
			if not is_player:
				var cam := get_viewport().get_camera_3d()
				if cam != null and cam.global_position.distance_squared_to(global_position) > 2025.0:
					_anim_lod_tick += 1
					run_upper = (_anim_lod_tick % 2 == 0)
			if run_upper:
				_apply_upper_body_aim_offset()
	if _gore != null:
		_gore.apply_severed_scales()

func _physics_process(delta: float) -> void:
	attack_cooldown = maxf(0.0, attack_cooldown - delta)
	grenade_cooldown = maxf(0.0, grenade_cooldown - delta)
	smoke_cooldown = maxf(0.0, smoke_cooldown - delta)
	grapple_cooldown = maxf(0.0, grapple_cooldown - delta)
	if reload_timer > 0.0:
		reload_timer = maxf(0.0, reload_timer - delta)
		if reload_timer <= 0.0 and MAG_CAPACITIES.has(weapon_slot):
			ammo_in_mag[weapon_slot] = int(MAG_CAPACITIES[weapon_slot])
	if is_player and not WorldSim.is_sandbox() and not is_ko and not is_crippled and Input.is_key_pressed(KEY_R):
		_start_reload()
	if is_player and not WorldSim.is_sandbox() and not WorldSim.is_melee_only() and not is_ko and not is_crippled and not is_climbing_ladder and driving_vehicle == null and smoke_cooldown <= 0.0 and Input.is_key_pressed(KEY_T):
		throw_smoke_grenade()
	if _cover_toggle_cd > 0.0:
		_cover_toggle_cd = maxf(0.0, _cover_toggle_cd - delta)
	if is_player and not WorldSim.is_sandbox() and not is_ko and not is_crippled and not is_climbing_ladder and driving_vehicle == null and _cover_toggle_cd <= 0.0 and Input.is_key_pressed(KEY_Q):
		_cover_toggle_cd = 0.32
		if is_in_cover:
			exit_cover()
		else:
			var cam_fwd := -Basis(Vector3.UP, _aim_yaw).z
			try_enter_cover(cam_fwd)
	spawn_protection = maxf(0.0, spawn_protection - delta)
	slide_cooldown = maxf(0.0, slide_cooldown - delta)
	roll_cooldown = maxf(0.0, roll_cooldown - delta)
	_ladder_cooldown = maxf(0.0, _ladder_cooldown - delta)
	if _multi_kill_timer > 0.0:
		_multi_kill_timer = maxf(0.0, _multi_kill_timer - delta)
		if _multi_kill_timer <= 0.0:
			_multi_kill_count = 0
	if not is_ko and driving_vehicle == null and is_on_floor() and slide_timer <= 0.0:
		var step_spd := Vector2(velocity.x, velocity.z).length()
		if step_spd > 1.6:
			_step_timer -= delta
			if _step_timer <= 0.0:
				_step_timer = 0.30 if step_spd > walk_speed + 0.6 else 0.44
				SoundFX.play_3d("footstep", global_position + Vector3(0.0, 0.1, 0.0), -8.5 if is_player else -16.0, 0.14, 180)
		else:
			_step_timer = 0.08
	if not is_ko:
		_time_since_damage += delta
		if _time_since_damage >= 5.0 and hp < max_hp and burn_timer <= 0.0:
			hp = minf(max_hp, hp + 6.5 * delta)
	if burn_timer > 0.0 and not is_ko:
		burn_timer = maxf(0.0, burn_timer - delta)
		take_damage(7.0 * delta, _burn_attacker, Vector3.ZERO, "Fire")
	if hit_flash_timer > 0.0:
		hit_flash_timer = maxf(0.0, hit_flash_timer - delta)
		_update_hit_flash()
	if _camera != null:
		if _shake_trauma > 0.001:
			_shake_trauma = maxf(0.0, _shake_trauma - delta * 2.4)
			var s := _shake_trauma * _shake_trauma * 0.28
			_camera.h_offset = randf_range(-s, s)
			_camera.v_offset = randf_range(-s, s)
		else:
			_camera.h_offset = 0.0
			_camera.v_offset = 0.0

	if is_ko:
		respawn_timer -= delta
		if respawn_timer <= 0.0 and WorldSim.is_authority():
			_respawn()
		return

	if is_crippled:
		_update_crippled_flailing(delta)
		return

	# Non-lethal Euphoria explosion knockdown ragdoll -> scramble back up where hips landed!
	if _blast_ragdoll_timer > 0.0:
		_blast_ragdoll_timer = maxf(0.0, _blast_ragdoll_timer - delta)
		if _blast_ragdoll_timer <= 0.0:
			var land_pos: Vector3 = _ragdoll.get_hips_world_pos() if _ragdoll != null else Vector3.INF
			if _ragdoll != null:
				_ragdoll.deactivate()
			if land_pos.is_finite():
				global_position = Vector3(clampf(land_pos.x, -165.0, 165.0), maxf(0.02, land_pos.y - 0.15), clampf(land_pos.z, -165.0, 165.0))
			if _body_collider != null:
				_body_collider.disabled = false
			velocity = Vector3.ZERO
			_landing_absorb = 0.72
			_stumble_timer = 0.42
			_set_anim_tree_active(true)
		return

	var cmd: InputCommand
	if is_player:
		if WorldSim.is_sandbox():
			cmd = InputCommand.new()
			cmd.aim_yaw = _aim_yaw
			cmd.aim_pitch = _aim_pitch
		else:
			cmd = _sample_local_player_input()
	elif _ai_brain != null:
		cmd = _ai_brain.compute_command(delta)
	else:
		cmd = InputCommand.new()

	apply_command(cmd, delta)

func _sample_local_player_input() -> InputCommand:
	var cmd := InputCommand.new()
	cmd.move_dir = Input.get_vector("move_left", "move_right", "move_forward", "move_back")
	cmd.aim_yaw = _aim_yaw
	cmd.aim_pitch = _aim_pitch
	cmd.sprint = Input.is_action_pressed("sprint")
	cmd.crouch = Input.is_action_pressed("crouch")
	cmd.jump_pressed = Input.is_action_just_pressed("jump")
	cmd.primary_pressed = Input.is_action_just_pressed("primary_action")
	cmd.primary_held = Input.is_action_pressed("primary_action")
	cmd.secondary_held = Input.is_action_pressed("secondary_action")
	cmd.interact_pressed = Input.is_action_just_pressed("interact")
	cmd.grenade_pressed = Input.is_action_just_pressed("throw_grenade")
	cmd.grapple_pressed = Input.is_action_just_pressed("grapple_throw")
	if Input.is_action_just_pressed("slot_1"):
		cmd.weapon_slot = WeaponSlot.FISTS
	elif Input.is_action_just_pressed("slot_2"):
		cmd.weapon_slot = WeaponSlot.RIFLE
	elif Input.is_action_just_pressed("slot_3"):
		cmd.weapon_slot = WeaponSlot.RPG
	elif Input.is_action_just_pressed("slot_4"):
		cmd.weapon_slot = WeaponSlot.WATERGUN
	elif Input.is_action_just_pressed("slot_5"):
		cmd.weapon_slot = WeaponSlot.FLAMETHROWER
	elif Input.is_action_just_pressed("slot_6"):
		cmd.weapon_slot = WeaponSlot.GRAVITY_GUN
	elif Input.is_action_just_pressed("slot_7"):
		cmd.weapon_slot = WeaponSlot.SNIPER
	return cmd

func apply_command(cmd: InputCommand, delta: float) -> void:
	_aim_yaw = cmd.aim_yaw
	_aim_pitch = cmd.aim_pitch

	# Vertical Ladder Climbing Mode (Player & AI Snipers!)
	if is_climbing_ladder:
		_update_ladder_climb(cmd, delta)
		return

	# Contextual One-Hand Obstacle Vaulting / Mantling Arc (over fences, walls & Jeepneys!)
	if _vault_active:
		_vault_t += delta
		var vp := clampf(_vault_t / maxf(0.01, _vault_duration), 0.0, 1.0)
		var q1 := _vault_start.lerp(_vault_peak, vp)
		var q2 := _vault_peak.lerp(_vault_end, vp)
		global_position = q1.lerp(q2, vp)
		velocity = (_vault_end - _vault_start) / maxf(0.1, _vault_duration)
		_set_anim_tree_active(false)
		_play_anim("rifle_jump", 0.06, false, 1.15)
		if vp >= 1.0:
			_vault_active = false
			global_position = _vault_end
			velocity = (_vault_end - _vault_start).normalized() * 3.2
			_landing_absorb = 0.45
			SoundFX.play_3d("footstep", global_position + Vector3(0.0, 0.1, 0.0), -6.0 if is_player else -13.0, 0.12, 120)
		return

	# Tactical Wall-Edge & Low-Obstacle Cover System (Player & AI!)
	if is_in_cover:
		if _update_cover_state(cmd, delta):
			return

	# Update smooth cover camera lean back to zero when out of cover
	_cover_lean_offset = _cover_lean_offset.lerp(Vector3.ZERO, clampf(delta * 10.0, 0.0, 1.0))

	# Auto-latch Player onto a watchtower ladder when walking right up to its base!
	if is_player and _ladder_cooldown <= 0.0 and driving_vehicle == null and not is_crippled and cmd.move_dir.y < -0.5:
		for lroute in WorldSim.sniper_perch_routes:
			var lbot: Vector3 = lroute["ladder_bottom"]
			if global_position.distance_to(lbot) < 1.25 and global_position.y < lbot.y + 1.2:
				start_ladder_climb(lroute)
				return

	# Vehicle driving mode: keep soldier visibly seated in Jeepney cab and route WASD to vehicle!
	if driving_vehicle != null and is_instance_valid(driving_vehicle):
		if cmd.interact_pressed:
			_exit_vehicle()
			return
		var throttle := -cmd.move_dir.y
		var steer := cmd.move_dir.x
		driving_vehicle.drive_with_input(throttle, steer, delta)
		global_position = driving_vehicle.get_driver_seat_world_pos()
		rotation.y = (driving_vehicle as Node3D).rotation.y
		velocity = Vector3.ZERO
		_set_anim_tree_active(false)
		_play_anim("rifle_idle_crouching", 0.16, true)
		return

	# Build horizontal movement vector in camera/aim yaw space
	var basis_yaw := Basis(Vector3.UP, _aim_yaw)
	var wish_dir := (basis_yaw * Vector3(cmd.move_dir.x, 0.0, cmd.move_dir.y))
	wish_dir.y = 0.0
	if wish_dir.length_squared() > 0.001:
		wish_dir = wish_dir.normalized()

	# GTA / Max Payne Directional Combat Roll (press C while aiming RMB, or press Alt while moving!)
	var roll_pressed := is_player and (Input.is_key_pressed(KEY_ALT) or (cmd.secondary_held and Input.is_action_just_pressed("crouch")))
	if roll_timer <= 0.0 and roll_cooldown <= 0.0 and slide_timer <= 0.0 and is_on_floor() and roll_pressed:
		var rdir := wish_dir if wish_dir.length_squared() > 0.05 else (-Basis(Vector3.UP, _aim_yaw).z)
		_start_combat_roll(rdir)

	if roll_timer > 0.0:
		roll_timer = maxf(0.0, roll_timer - delta)
		velocity.x = lerpf(velocity.x, _roll_dir.x * 7.8, clampf(10.0 * delta, 0.0, 1.0))
		velocity.z = lerpf(velocity.z, _roll_dir.z * 7.8, clampf(10.0 * delta, 0.0, 1.0))
		if not is_on_floor():
			velocity.y -= GRAVITY * delta
		move_and_slide()
		if roll_timer <= 0.0:
			_restore_roll_collider()
		return

	# Apex/Titanfall Momentum Sprint-Slide (press C while sprinting!)
	var horiz_spd := Vector2(velocity.x, velocity.z).length()
	if slide_timer <= 0.0 and slide_cooldown <= 0.0 and cmd.crouch and is_on_floor() and horiz_spd >= 6.0 and wish_dir.length_squared() > 0.1:
		slide_timer = 0.58
		slide_cooldown = 1.15
		_slide_dir = wish_dir
		velocity.x = _slide_dir.x * 11.4
		velocity.z = _slide_dir.z * 11.4

	if slide_timer > 0.0:
		slide_timer = maxf(0.0, slide_timer - delta)
		velocity.x = lerpf(velocity.x, _slide_dir.x * 5.0, clampf(2.4 * delta, 0.0, 1.0))
		velocity.z = lerpf(velocity.z, _slide_dir.z * 5.0, clampf(2.4 * delta, 0.0, 1.0))
		if cmd.jump_pressed and is_on_floor():
			# Slide-jump boost!
			slide_timer = 0.0
			velocity.y = jump_velocity * 1.16
			velocity.x *= 1.15
			velocity.z *= 1.15
	else:
		# GTA V/VI Weighted Momentum: deliberate start acceleration & natural plant-and-stop braking!
		var target_speed := crouch_speed if cmd.crouch else (sprint_speed if cmd.sprint else walk_speed)
		if hp > 0.0 and hp < max_hp * 0.30:
			target_speed *= 0.84 # Visible wounded limp speed drop below 30% HP!
		var is_braking := wish_dir.length_squared() < 0.01
		var accel := (9.2 if is_braking else 7.2) if is_on_floor() else 3.2
		velocity.x = lerpf(velocity.x, wish_dir.x * target_speed, clampf(accel * delta, 0.0, 1.0))
		velocity.z = lerpf(velocity.z, wish_dir.z * target_speed, clampf(accel * delta, 0.0, 1.0))

	if not is_on_floor():
		velocity.y -= GRAVITY * delta
		_air_fall_speed = maxf(_air_fall_speed, -velocity.y)
	else:
		if not _was_on_floor and _air_fall_speed > 4.2:
			# GTA Heavy Landing Knee-Absorb + Camera Thump + Boot Impact SFX!
			var impact := clampf((_air_fall_speed - 3.5) / 9.0, 0.25, 1.0)
			_landing_absorb = maxf(_landing_absorb, impact)
			if is_player:
				_shake_trauma = minf(1.0, _shake_trauma + impact * 0.24)
			SoundFX.play_3d("footstep", global_position + Vector3(0.0, 0.1, 0.0), -4.5 if is_player else -12.0, 0.12, 120)
		_air_fall_speed = 0.0
		if cmd.jump_pressed:
			# Contextual Parkour One-Hand Vault / Mantle over low barriers, fences, sandbags & Jeepneys!
			if wish_dir.length_squared() > 0.1 and _try_contextual_vault_or_mantle(wish_dir):
				return
			velocity.y = jump_velocity
	_was_on_floor = is_on_floor()

	# Shallow-water wading, flow current, fire extinguishing & waist-deep swimming buoyancy (ground + upper floors)!
	var water_sample := WorldSim.sample_water_at(global_position.x, global_position.z, global_position.y)
	var w_depth: float = float(water_sample["depth"])
	if w_depth > 0.15 and global_position.y <= float(water_sample["surface_y"]) + 0.15:
		extinguish_burn()
		velocity.x += float(water_sample["flow_x"]) * 1.8 * delta
		velocity.z += float(water_sample["flow_z"]) * 1.8 * delta
		if w_depth > 0.72:
			# Waist-deep swimming drag + upward buoyancy toward water surface
			velocity.x *= exp(-2.8 * delta)
			velocity.z *= exp(-2.8 * delta)
			var target_y := float(water_sample["surface_y"]) - 0.85
			if global_position.y < target_y:
				velocity.y = maxf(velocity.y, (target_y - global_position.y) * 9.0)

	# GTA-style body rotation: faces travel direction smoothly when running freely,
	# snaps crisply to crosshair aim when aiming (RMB) or firing (LMB)!
	var combat_aiming := cmd.secondary_held or cmd.primary_held or cmd.primary_pressed or (attack_cooldown > 0.02)
	var face_yaw := _aim_yaw
	if not combat_aiming and wish_dir.length_squared() > 0.04:
		face_yaw = atan2(-wish_dir.x, -wish_dir.z)
	var turn_rate := 16.5 if combat_aiming else 7.8
	var prev_y := rotation.y
	rotation.y = lerp_angle(rotation.y, face_yaw, clampf(turn_rate * delta, 0.0, 1.0))

	# Compute GTA corner turn-banking, hard-brake reverse lean & sprint forward lean!
	var yaw_vel := wrapf(rotation.y - prev_y, -PI, PI) / maxf(0.001, delta)
	var h_vel := Vector3(velocity.x, 0.0, velocity.z)
	var h_spd := h_vel.length()
	var spd_norm := clampf(h_spd / maxf(1.0, sprint_speed), 0.0, 1.0)
	if is_on_floor() and _brake_timer <= 0.0 and h_spd > 4.4 and wish_dir.length_squared() > 0.2:
		if wish_dir.dot(h_vel.normalized()) < -0.45:
			_brake_timer = 0.28
			_spawn_boot_dust_scuff()
			SoundFX.play_3d("footstep", global_position + Vector3(0.0, 0.1, 0.0), -6.5 if is_player else -14.0, 0.15, 160)
	var target_bank := clampf(yaw_vel * 0.065 * spd_norm, -0.26, 0.26)
	var target_lean := -0.18 if _brake_timer > 0.0 else (spd_norm * 0.14 if (not combat_aiming and not cmd.crouch) else 0.0)
	_gta_bank = lerpf(_gta_bank, target_bank, clampf(delta * 8.0, 0.0, 1.0))
	_gta_lean = lerpf(_gta_lean, target_lean, clampf(delta * 7.0, 0.0, 1.0))
	_prev_body_yaw = rotation.y

	move_and_slide()

	# Grounded slope alignment on uneven rubble, craters & stairs
	if is_on_floor():
		var fn := get_floor_normal()
		if fn.y > 0.72:
			var local_n := global_transform.basis.inverse() * fn
			_slope_tilt = Vector2(clampf(rad_to_deg(asin(clampf(local_n.z, -0.3, 0.3))) * 0.55, -10.0, 10.0), clampf(rad_to_deg(asin(clampf(-local_n.x, -0.3, 0.3))) * 0.55, -10.0, 10.0))
		else:
			_slope_tilt = Vector2.ZERO
	else:
		_slope_tilt = Vector2.ZERO

	if cmd.interact_pressed:
		_try_interact_world()

	if WorldSim.is_melee_only():
		weapon_slot = WeaponSlot.FISTS
	elif cmd.weapon_slot >= 0 and has_weapon(cmd.weapon_slot):
		if cmd.weapon_slot != weapon_slot:
			reload_timer = 0.0
			_bolt_cycle_timer = 0.0
			if cmd.weapon_slot != WeaponSlot.FISTS:
				_equip_anim_timer = 0.34
				SoundFX.play_3d("reload", global_position + Vector3(0.0, 1.35, 0.0), -11.0 if is_player else -18.0, 0.08, 120)
		weapon_slot = cmd.weapon_slot

	if cmd.grapple_pressed and grapple_cooldown <= 0.0:
		_perform_grapple_throw()

	if cmd.grenade_pressed and not WorldSim.is_melee_only() and grenade_cooldown <= 0.0:
		_throw_frag_grenade()

	# Gravity Gun [6] tractor pull while holding RMB (or release when switching weapon)
	if weapon_slot == WeaponSlot.GRAVITY_GUN and not WorldSim.is_melee_only():
		_step_gravity_gun_hold(cmd.secondary_held, delta)
	elif _grav_held_body != null and is_instance_valid(_grav_held_body):
		_grav_held_body.freeze = false
		_grav_held_body = null

	var auto_weapon := (weapon_slot == WeaponSlot.RIFLE or weapon_slot == WeaponSlot.WATERGUN or weapon_slot == WeaponSlot.FLAMETHROWER)
	var fire_trigger := cmd.primary_held if auto_weapon else cmd.primary_pressed
	if fire_trigger and attack_cooldown <= 0.0:
		match weapon_slot:
			WeaponSlot.FISTS:
				_perform_melee_attack()
			WeaponSlot.RIFLE:
				_perform_rifle_shot()
			WeaponSlot.RPG:
				_fire_rpg_rocket()
			WeaponSlot.WATERGUN:
				_fire_watergun_stream()
			WeaponSlot.FLAMETHROWER:
				_fire_flamethrower_stream()
			WeaponSlot.GRAVITY_GUN:
				_fire_gravity_gun_launch()
			WeaponSlot.SNIPER:
				_perform_sniper_shot()

	_update_mocap_animation(cmd)
	var active_vis_slot := WeaponSlot.FISTS if (WorldSim.is_melee_only() or driving_vehicle != null) else weapon_slot
	if _weapon_models != null and active_vis_slot != _last_visual_slot:
		_last_visual_slot = active_vis_slot
		_weapon_models.set_weapon_slot(active_vis_slot)

func has_weapon(slot: int) -> bool:
	return bool(unlocked_weapons.get(slot, false))

func has_any_ranged_weapon() -> bool:
	for s in [WeaponSlot.RIFLE, WeaponSlot.SNIPER, WeaponSlot.RPG, WeaponSlot.FLAMETHROWER, WeaponSlot.WATERGUN, WeaponSlot.GRAVITY_GUN]:
		if has_weapon(s):
			return true
	return false

func grant_weapon(slot: int, label: String) -> bool:
	if slot == WeaponSlot.FISTS or has_weapon(slot):
		return false
	# Enforce max 2 carried weapons (Fists [1] is always free):
	# - AI stops picking up once full (unless a Sniper role is swapping for a Sniper Rifle!)
	# - Player swaps out their currently equipped weapon (or oldest carried weapon) seamlessly!
	if carried_weapons.size() >= MAX_CARRIED_WEAPONS:
		if not is_player:
			if ai_role == "sniper" and slot == WeaponSlot.SNIPER:
				var drop_s: int = carried_weapons.pop_front()
				unlocked_weapons.erase(drop_s)
			else:
				return false
		else:
			var drop_slot: int = weapon_slot if (weapon_slot != WeaponSlot.FISTS and carried_weapons.has(weapon_slot)) else carried_weapons[0]
			carried_weapons.erase(drop_slot)
			unlocked_weapons.erase(drop_slot)
	carried_weapons.append(slot)
	unlocked_weapons[slot] = true
	if MAG_CAPACITIES.has(slot):
		ammo_in_mag[slot] = int(MAG_CAPACITIES[slot])
	reload_timer = 0.0
	if not WorldSim.is_melee_only():
		weapon_slot = slot
		_equip_anim_timer = 0.34
		_bolt_cycle_timer = 0.0
	if is_player:
		SoundFX.play_ui("pickup", -3.0)
	weapon_picked_up.emit(label)
	return true

func get_inventory_hud_text() -> String:
	var tags: Array[String] = ["[1] Fists"]
	if has_weapon(WeaponSlot.RIFLE): tags.append("[2] Rifle")
	if has_weapon(WeaponSlot.RPG): tags.append("[3] RPG")
	if has_weapon(WeaponSlot.WATERGUN): tags.append("[4] Water")
	if has_weapon(WeaponSlot.FLAMETHROWER): tags.append("[5] Flamer")
	if has_weapon(WeaponSlot.GRAVITY_GUN): tags.append("[6] GravGun")
	if has_weapon(WeaponSlot.SNIPER): tags.append("[7] Sniper")
	if carried_weapons.is_empty():
		return "[1] Fists (0/2 Weapons — Scavenge around town!)"
	return "%d/%d Weapons: %s" % [carried_weapons.size(), MAX_CARRIED_WEAPONS, " | ".join(tags)]

func get_weapon_label() -> String:
	if WorldSim.is_melee_only() or weapon_slot == WeaponSlot.FISTS:
		return "FISTS"
	match weapon_slot:
		WeaponSlot.RPG:
			return "RPG-7"
		WeaponSlot.WATERGUN:
			return "WATERGUN"
		WeaponSlot.FLAMETHROWER:
			return "FLAMETHROWER"
		WeaponSlot.GRAVITY_GUN:
			return "GRAVITY GUN"
		WeaponSlot.SNIPER:
			return "SNIPER RIFLE"
		_:
			return "ASSAULT RIFLE"

func add_trauma(amount: float) -> void:
	_shake_trauma = minf(1.0, _shake_trauma + amount)

func ignite_burn(duration: float, attacker: Node = null) -> void:
	if is_ko or spawn_protection > 0.0:
		return
	burn_timer = maxf(burn_timer, duration)
	_burn_attacker = attacker

func extinguish_burn() -> void:
	burn_timer = 0.0
	_burn_attacker = null

func _on_world_explosion(world_pos: Vector3, radius: float) -> void:
	var d := global_position.distance_to(world_pos)
	if d < radius * 4.5:
		var strength := clampf(1.0 - d / (radius * 4.5), 0.15, 1.0)
		_shake_trauma = minf(1.0, _shake_trauma + strength * 0.85)
	var shock_range := maxf(13.0, radius * 2.2)
	if d < shock_range and not WorldSim.is_sandbox():
		var shock_str := clampf(1.0 - d / shock_range, 0.25, 1.0)
		SoundFX.trigger_shell_shock(shock_str)
		shell_shocked.emit(shock_str)

func _check_bullet_flyby_crack(seg_start: Vector3, seg_end: Vector3, is_sniper: bool) -> void:
	if is_player:
		return
	for f in WorldSim.fighters:
		if not is_instance_valid(f) or not f.is_player or f.is_ko:
			continue
		var p_head: Vector3 = (f as Node3D).global_position + Vector3(0.0, 1.5, 0.0)
		if seg_start.distance_to(p_head) < 2.2:
			continue
		var closest := Geometry3D.get_closest_point_to_segment(p_head, seg_start, seg_end)
		var d := closest.distance_to(p_head)
		if d > 0.55 and d <= 4.6:
			SoundFX.play_3d("bullet_crack", closest, 2.5 if is_sniper else -0.5, 0.10, 85)
			(f as FighterController).add_trauma(0.11 if is_sniper else 0.05)
		elif d > 4.6 and d <= 9.8:
			SoundFX.play_3d("bullet_whiz", closest, -3.5 if is_sniper else -6.5, 0.12, 110)

func _try_interact_world() -> void:
	# 0. Check nearby Watchtower Ladders first!
	if is_climbing_ladder:
		stop_ladder_climb()
		return
	for lroute in WorldSim.sniper_perch_routes:
		var lbot: Vector3 = lroute["ladder_bottom"]
		var ltop: Vector3 = lroute["ladder_top"]
		if global_position.distance_to(lbot) <= 2.4 or global_position.distance_to(ltop) <= 2.4:
			start_ladder_climb(lroute)
			return
	# 1. Check nearby driveable Jeepneys first
	for veh in get_tree().get_nodes_in_group("driveable_vehicles"):
		if is_instance_valid(veh) and veh.driver == null and not bool(veh.get("is_wrecked")) and (veh as Node3D).global_position.distance_to(global_position) <= 3.6:
			enter_vehicle(veh)
			return
	# 2. Otherwise toggle nearby house door (with physical Door-Push hand animation!)
	for door in get_tree().get_nodes_in_group("house_doors"):
		if (door as Node3D).global_position.distance_to(global_position) <= 2.9:
			door.toggle_door()
			_door_push_timer = 0.34
			return

func enter_vehicle(veh: Node) -> bool:
	if veh == null or not is_instance_valid(veh) or veh.driver != null or bool(veh.get("is_wrecked")) or driving_vehicle != null:
		return false
	exit_cover()
	stop_ladder_climb()
	driving_vehicle = veh
	veh.driver = self
	if _body_collider != null:
		_body_collider.disabled = true
	if _contact_shadow != null:
		_contact_shadow.visible = false
	return true

func throw_smoke_grenade(target_pos: Vector3 = Vector3.INF) -> void:
	if smoke_cooldown > 0.0 or is_ko or is_crippled:
		return
	smoke_cooldown = 10.5
	_grenade_anim_timer = 0.44
	var root := get_tree().current_scene
	if root == null:
		return
	var origin := global_position + Vector3(0.0, 1.50, 0.0)
	var throw_dir: Vector3
	if target_pos.is_finite():
		var diff := target_pos - origin
		diff.y = 0.0
		throw_dir = diff.normalized() if diff.length_squared() > 0.04 else (-Basis(Vector3.UP, _aim_yaw).z)
	else:
		throw_dir = (Basis(Vector3.UP, _aim_yaw) * Basis(Vector3.RIGHT, _aim_pitch) * Vector3.FORWARD).normalized()
	var sg: Node = SmokeGrenadeScript.new()
	root.add_child(sg)
	var dist_speed := clampf(origin.distance_to(target_pos) * 0.95, 8.0, 15.5) if target_pos.is_finite() else 13.5
	sg.launch(origin + throw_dir * 0.55, throw_dir * dist_speed + Vector3.UP * 5.2, self)
	SoundFX.play_3d("melee", origin, -5.0 if is_player else -11.0, 0.10, 120)

func _exit_vehicle() -> void:
	if driving_vehicle == null:
		return
	var exit_pos: Vector3 = driving_vehicle.get_exit_world_pos()
	driving_vehicle.driver = null
	driving_vehicle = null
	global_position = exit_pos
	if _body_collider != null:
		_body_collider.disabled = false
	if _contact_shadow != null:
		_contact_shadow.visible = true
	if _team_ring != null:
		_team_ring.visible = WorldSim.is_tdm() and not is_player

func _perform_melee_attack() -> void:
	attack_cooldown = 0.36
	_punch_side = -_punch_side
	_punch_timer = 0.30
	var forward := -global_transform.basis.z
	var hit_target: FighterController = null
	var best_dist: float = MELEE_RANGE

	for f in WorldSim.fighters:
		if f == self or not is_instance_valid(f) or f.is_ko or WorldSim.are_allies(self, f):
			continue
		var to_f: Vector3 = f.global_position - global_position
		var dist := to_f.length()
		if dist <= best_dist and to_f.normalized().dot(forward) > 0.25:
			best_dist = dist
			hit_target = f

	if hit_target != null:
		var kb := (hit_target.global_position - global_position).normalized() * 7.5 + Vector3.UP * 2.5
		var killed: bool = hit_target.hp - MELEE_DAMAGE <= 0.0
		var hit_pos := hit_target.global_position + Vector3(0.0, 1.25, 0.0)
		hit_target.take_damage(MELEE_DAMAGE, self, kb, "Fists", hit_pos, kb * 9.5)
		SoundFX.play_3d("melee", hit_pos, -1.0)
		_emit_hit_confirmed(killed)
	else:
		# Check if punching a wall — WorldSim enforces hardened masonry rules!
		var space := get_world_3d().direct_space_state
		var origin := global_position + Vector3(0.0, 1.2, 0.0)
		var q := PhysicsRayQueryParameters3D.create(origin, origin + forward * 1.85)
		q.exclude = [self]
		var res := space.intersect_ray(q)
		if res and res.collider != null and res.collider.has_method("apply_structural_damage"):
			res.collider.apply_structural_damage(MELEE_DAMAGE, "melee", res.position)

func _query_camera_aim(max_range: float) -> Dictionary:
	var fallback_dir := (Basis(Vector3.UP, _aim_yaw) * Basis(Vector3.RIGHT, _aim_pitch) * Vector3.FORWARD).normalized()
	if _camera == null or not _camera.is_inside_tree():
		return { "point": global_position + Vector3(0.0, 1.44, 0.0) + fallback_dir * max_range, "enemy_hover": false }
	var cam_from := _camera.global_position
	var cam_dir := -_camera.global_transform.basis.z
	var cam_to := cam_from + cam_dir * max_range
	var space := get_world_3d().direct_space_state
	var q := PhysicsRayQueryParameters3D.create(cam_from, cam_to)
	q.exclude = [self]
	var res := space.intersect_ray(q)
	if res:
		var col: Object = res.collider
		var is_enemy := (col is FighterController and col != self and not (col as FighterController).is_ko and not WorldSim.are_allies(self, col as FighterController)) or (col is ExplosiveProp)
		return { "point": res.position, "enemy_hover": is_enemy }
	return { "point": cam_to, "enemy_hover": false }

func _emit_hit_confirmed(killed: bool, is_headshot: bool = false) -> void:
	hit_confirmed.emit(killed, is_headshot)
	if not is_player:
		return
	if killed:
		if is_headshot:
			# Layered CoD headshot kill: crisp metallic helmet-dink + deep bass kill-confirm thump!
			SoundFX.play_ui("headshot_bell", -1.0, randf_range(0.98, 1.04))
			SoundFX.play_ui("kill_chime", -2.2)
		else:
			SoundFX.play_ui("kill_chime", -1.8)
		# Crisp 35ms AAA kill hit-stop micro-freeze (ignores time_scale so it always restores cleanly)
		if Engine.time_scale > 0.9:
			Engine.time_scale = 0.38
			get_tree().create_timer(0.035, true, false, true).timeout.connect(func() -> void:
				Engine.time_scale = 1.0
			)
		_kill_streak += 1
		_multi_kill_count += 1
		_multi_kill_timer = 4.2
		if _multi_kill_count >= 4:
			SoundFX.play_ui("killstreak", -1.5)
			combat_callout.emit("MEGA KILL! (%dx)" % _multi_kill_count, Color(1.0, 0.30, 0.18))
		elif _multi_kill_count == 3:
			SoundFX.play_ui("killstreak", -2.0)
			combat_callout.emit("TRIPLE KILL!", Color(1.0, 0.55, 0.15))
		elif _multi_kill_count == 2:
			SoundFX.play_ui("killstreak", -3.0)
			combat_callout.emit("DOUBLE KILL!", Color(1.0, 0.85, 0.22))
		elif _kill_streak >= 5 and _kill_streak % 2 == 1:
			SoundFX.play_ui("killstreak", -1.5)
			combat_callout.emit("RAMPAGE! (%d STREAK)" % _kill_streak, Color(1.0, 0.24, 0.20))
		elif _kill_streak == 3:
			SoundFX.play_ui("killstreak", -2.5)
			combat_callout.emit("KILLING SPREE! (3)", Color(0.98, 0.72, 0.18))
		elif is_headshot:
			combat_callout.emit("HEADSHOT!", Color(1.0, 0.34, 0.22))
	else:
		if is_headshot:
			SoundFX.play_ui("headshot_bell", -2.2, randf_range(0.98, 1.05))
			combat_callout.emit("HEADSHOT!", Color(1.0, 0.78, 0.24))
		else:
			SoundFX.play_ui("hitmarker", -3.2, randf_range(0.96, 1.05))

func _start_reload() -> void:
	if reload_timer > 0.0 or not MAG_CAPACITIES.has(weapon_slot):
		return
	var cap: int = int(MAG_CAPACITIES[weapon_slot])
	if int(ammo_in_mag.get(weapon_slot, cap)) >= cap:
		return
	reload_timer = 1.9 if weapon_slot == WeaponSlot.SNIPER else (2.0 if weapon_slot == WeaponSlot.RPG else 1.45)
	SoundFX.play_3d("reload", global_position + Vector3(0.0, 1.4, 0.0), -2.0 if is_player else -8.0, 0.06, 200)
	if _weapon_models != null:
		_weapon_models.trigger_reload(reload_timer, weapon_slot)

func get_ammo_hud_text() -> String:
	if reload_timer > 0.0:
		return " [RELOADING...]"
	if MAG_CAPACITIES.has(weapon_slot):
		return " [%d/%d]" % [int(ammo_in_mag.get(weapon_slot, 0)), int(MAG_CAPACITIES[weapon_slot])]
	return ""

func _spawn_brass_casing() -> void:
	var root := get_tree().current_scene
	if root == null or not is_player:
		return
	# Ring-pooled brass shell casings (zero mid-firefight node/material allocations!)
	if not _casing_pool.is_empty() and not is_instance_valid(_casing_pool[0]):
		_casing_pool.clear()
		_casing_pool_idx = 0
	var rb: RigidBody3D
	if _casing_pool.size() < 14:
		rb = RigidBody3D.new()
		rb.collision_layer = 0
		rb.collision_mask = 1
		rb.mass = 0.05
		var m := MeshInstance3D.new()
		var cm := CylinderMesh.new()
		cm.top_radius = 0.010
		cm.bottom_radius = 0.011
		cm.height = 0.048
		cm.radial_segments = 6
		m.mesh = cm
		var mat := StandardMaterial3D.new()
		mat.albedo_color = Color(0.92, 0.74, 0.24)
		mat.metallic = 0.88
		mat.roughness = 0.26
		m.material_override = mat
		m.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		rb.add_child(m)
		var cs := CollisionShape3D.new()
		var sh := BoxShape3D.new()
		sh.size = Vector3(0.02, 0.05, 0.02)
		cs.shape = sh
		rb.add_child(cs)
		root.add_child(rb)
		_casing_pool.append(rb)
	else:
		rb = _casing_pool[_casing_pool_idx]
		_casing_pool_idx = (_casing_pool_idx + 1) % _casing_pool.size()
	var right_dir := Basis(Vector3.UP, _aim_yaw) * Vector3.RIGHT
	rb.global_position = global_position + Vector3(0.0, 1.44, 0.0) + right_dir * 0.28
	rb.linear_velocity = velocity + right_dir * randf_range(2.2, 3.8) + Vector3.UP * randf_range(1.6, 2.8)
	rb.angular_velocity = Vector3(randf_range(-14.0, 14.0), randf_range(-14.0, 14.0), randf_range(-14.0, 14.0))

func _perform_rifle_shot() -> void:
	if reload_timer > 0.0:
		return
	var cur_ammo: int = int(ammo_in_mag.get(WeaponSlot.RIFLE, 30))
	if cur_ammo <= 0:
		_start_reload()
		return
	ammo_in_mag[WeaponSlot.RIFLE] = cur_ammo - 1
	if cur_ammo - 1 <= 0:
		_start_reload()
	attack_cooldown = 0.145
	_shake_trauma = minf(1.0, _shake_trauma + 0.12)
	_upper_recoil = minf(0.24, _upper_recoil + 0.065)
	SoundFX.play_3d("rifle_shot", global_position + Vector3(0.0, 1.4, 0.0), -2.5 if is_player else -6.0, 0.09, 55)
	if _weapon_models != null:
		_weapon_models.trigger_muzzle_flash()
		_weapon_models.trigger_recoil(0.036, 5.5)
	_spawn_brass_casing()
	var origin := global_position + Vector3(0.0, 1.44, 0.0) + (Basis(Vector3.UP, _aim_yaw) * Vector3(0.22, 0.0, -0.45))
	var dir: Vector3
	if is_player and _camera != null:
		var aim_pt: Vector3 = _query_camera_aim(RIFLE_RANGE)["point"]
		dir = (aim_pt - origin).normalized()
	else:
		dir = (Basis(Vector3.UP, _aim_yaw) * Basis(Vector3.RIGHT, _aim_pitch) * Vector3.FORWARD).normalized()
	var end_pos := origin + dir * RIFLE_RANGE
	var space := get_world_3d().direct_space_state
	var q := PhysicsRayQueryParameters3D.create(origin, end_pos)
	q.exclude = [self]
	var res := space.intersect_ray(q)
	if res:
		end_pos = res.position
		var col: Object = res.collider
		if col is FighterController and not (col as FighterController).is_ko:
			var target_f := col as FighterController
			var is_headshot: bool = (res.position.y - target_f.global_position.y) >= 1.42
			var dmg := RIFLE_DAMAGE * (1.45 if is_headshot else 1.0)
			var killed: bool = target_f.hp - dmg <= 0.0
			target_f.take_damage(dmg, self, Vector3.ZERO, "Assault Rifle", res.position, dir * 72.0 + Vector3.UP * 14.0)
			_spawn_hit_blood_mist(res.position, dir, is_headshot)
			_emit_hit_confirmed(killed, is_headshot)
		elif col != null and col.has_method("apply_structural_damage"):
			if col is ExplosiveProp:
				col.apply_structural_damage(RIFLE_DAMAGE, "bullet", res.position, self)
				hit_confirmed.emit(false, false)
			else:
				col.apply_structural_damage(RIFLE_DAMAGE, "bullet", res.position)
			_spawn_impact_sparks(res.position, res.normal)
			WorldSim.spawn_bullet_hole(res.position, res.normal, false)
		else:
			_spawn_impact_sparks(res.position, res.normal)
			WorldSim.spawn_bullet_hole(res.position, res.normal, false)
	_check_bullet_flyby_crack(origin, end_pos, false)
	_spawn_tracer_and_muzzle(origin, end_pos)

func _spawn_impact_sparks(pos: Vector3, normal: Vector3) -> void:
	var root := get_tree().current_scene
	if root == null:
		return
	# Ring-pooled bullet impact sparks (zero mid-firefight GPUParticles3D allocations!)
	if not _spark_pool.is_empty() and not is_instance_valid(_spark_pool[0]):
		_spark_pool.clear()
		_spark_pool_idx = 0
	var sp: GPUParticles3D
	if _spark_pool.size() < 12:
		sp = GPUParticles3D.new()
		sp.one_shot = true
		sp.explosiveness = 0.95
		sp.amount = 8
		sp.lifetime = 0.24
		var pm := ParticleProcessMaterial.new()
		pm.spread = 58.0
		pm.gravity = Vector3(0.0, -14.0, 0.0)
		pm.initial_velocity_min = 2.8
		pm.initial_velocity_max = 6.5
		pm.scale_min = 0.05
		pm.scale_max = 0.11
		var grad := Gradient.new()
		grad.add_point(0.0, Color(1.0, 0.92, 0.55, 1.0))
		grad.add_point(1.0, Color(0.95, 0.42, 0.08, 0.0))
		var gt := GradientTexture1D.new()
		gt.gradient = grad
		pm.color_ramp = gt
		sp.process_material = pm
		var q := QuadMesh.new()
		q.size = Vector2(0.14, 0.14)
		var mat := StandardMaterial3D.new()
		mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		mat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
		mat.billboard_mode = BaseMaterial3D.BILLBOARD_PARTICLES
		mat.vertex_color_use_as_albedo = true
		mat.albedo_texture = WorldSim.get_soft_puff_texture()
		q.material = mat
		sp.draw_pass_1 = q
		root.add_child(sp)
		_spark_pool.append(sp)
	else:
		sp = _spark_pool[_spark_pool_idx]
		_spark_pool_idx = (_spark_pool_idx + 1) % _spark_pool.size()
	(sp.process_material as ParticleProcessMaterial).direction = normal if normal.length_squared() > 0.1 else Vector3.UP
	sp.global_position = pos + normal * 0.04
	sp.restart()
	sp.emitting = true

func _spawn_hit_blood_mist(pos: Vector3, bullet_dir: Vector3, heavy: bool = false) -> void:
	var root := get_tree().current_scene
	if root == null:
		return
	# Ring-pooled arterial blood-mist puffs (zero mid-firefight GPUParticles3D allocations!)
	if not _blood_pool.is_empty() and not is_instance_valid(_blood_pool[0]):
		_blood_pool.clear()
		_blood_pool_idx = 0
	var mist: GPUParticles3D
	if _blood_pool.size() < 12:
		mist = GPUParticles3D.new()
		mist.one_shot = true
		mist.explosiveness = 0.94
		mist.amount = 12
		mist.lifetime = 0.28
		var pm := ParticleProcessMaterial.new()
		pm.spread = 44.0
		pm.gravity = Vector3(0.0, -9.8, 0.0)
		pm.initial_velocity_min = 2.0
		pm.initial_velocity_max = 5.2
		pm.scale_min = 0.12
		pm.scale_max = 0.28
		var grad := Gradient.new()
		grad.add_point(0.0, Color(0.76, 0.03, 0.04, 0.94))
		grad.add_point(0.55, Color(0.42, 0.01, 0.02, 0.68))
		grad.add_point(1.0, Color(0.18, 0.0, 0.01, 0.0))
		var gt := GradientTexture1D.new()
		gt.gradient = grad
		pm.color_ramp = gt
		mist.process_material = pm
		var q := QuadMesh.new()
		q.size = Vector2(0.28, 0.28)
		var mat := StandardMaterial3D.new()
		mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		mat.billboard_mode = BaseMaterial3D.BILLBOARD_PARTICLES
		mat.vertex_color_use_as_albedo = true
		mat.albedo_texture = WorldSim.get_soft_puff_texture()
		q.material = mat
		mist.draw_pass_1 = q
		root.add_child(mist)
		_blood_pool.append(mist)
	else:
		mist = _blood_pool[_blood_pool_idx]
		_blood_pool_idx = (_blood_pool_idx + 1) % _blood_pool.size()
	var spray_dir := (bullet_dir * 0.65 + Vector3.UP * 0.35).normalized()
	(mist.process_material as ParticleProcessMaterial).direction = spray_dir
	mist.scale = Vector3.ONE * (1.30 if heavy else 0.92)
	mist.global_position = pos + bullet_dir * 0.06
	mist.restart()
	mist.emitting = true

func _perform_sniper_shot() -> void:
	if reload_timer > 0.0:
		return
	var cur_ammo: int = int(ammo_in_mag.get(WeaponSlot.SNIPER, 5))
	if cur_ammo <= 0:
		_start_reload()
		return
	ammo_in_mag[WeaponSlot.SNIPER] = cur_ammo - 1
	if cur_ammo - 1 <= 0:
		_start_reload()
	else:
		_bolt_cycle_timer = 0.72
		if _weapon_models != null:
			_weapon_models.trigger_bolt_cycle(0.72)
	attack_cooldown = 1.25
	_shake_trauma = minf(1.0, _shake_trauma + 0.34)
	_upper_recoil = minf(0.32, _upper_recoil + 0.18)
	SoundFX.play_3d("sniper_shot", global_position + Vector3(0.0, 1.45, 0.0), 1.5 if is_player else -1.5, 0.05, 100)
	if _weapon_models != null:
		_weapon_models.trigger_muzzle_flash()
		_weapon_models.trigger_recoil(0.095, 16.0)
	_spawn_brass_casing()
	var origin := global_position + Vector3(0.0, 1.48, 0.0) + (Basis(Vector3.UP, _aim_yaw) * Vector3(0.20, 0.0, -0.55))
	var dir: Vector3
	if is_player and _camera != null:
		var aim_pt: Vector3 = _query_camera_aim(SNIPER_RANGE)["point"]
		dir = (aim_pt - origin).normalized()
	else:
		dir = (Basis(Vector3.UP, _aim_yaw) * Basis(Vector3.RIGHT, _aim_pitch) * Vector3.FORWARD).normalized()
	var end_pos := origin + dir * SNIPER_RANGE
	var space := get_world_3d().direct_space_state
	var q := PhysicsRayQueryParameters3D.create(origin, end_pos)
	q.exclude = [self]
	var res := space.intersect_ray(q)
	if res:
		end_pos = res.position
		var col: Object = res.collider
		if col is FighterController and not (col as FighterController).is_ko and not WorldSim.are_allies(self, col as FighterController):
			var target_f := col as FighterController
			var is_headshot: bool = (res.position.y - target_f.global_position.y) >= 1.42
			var dmg := SNIPER_DAMAGE * (1.6 if is_headshot else 1.0)
			var killed: bool = target_f.hp - dmg <= 0.0
			target_f.take_damage(dmg, self, dir * 4.0, "Sniper Rifle", res.position, dir * 115.0 + Vector3.UP * 18.0)
			_spawn_hit_blood_mist(res.position, dir, true)
			_emit_hit_confirmed(killed, is_headshot)
		elif col != null and col.has_method("apply_structural_damage"):
			if col is ExplosiveProp:
				col.apply_structural_damage(80.0, "bullet", res.position, self)
				_emit_hit_confirmed(false)
			else:
				col.apply_structural_damage(45.0, "bullet", res.position)
			_spawn_impact_sparks(res.position, res.normal)
			WorldSim.spawn_bullet_hole(res.position, res.normal, true)
		else:
			_spawn_impact_sparks(res.position, res.normal)
			WorldSim.spawn_bullet_hole(res.position, res.normal, true)
	_check_bullet_flyby_crack(origin, end_pos, true)
	_spawn_stream_beam(origin, end_pos, Color(1.0, 0.96, 0.80), 0.024)

func _fire_rpg_rocket() -> void:
	if reload_timer > 0.0:
		return
	var cur_ammo: int = int(ammo_in_mag.get(WeaponSlot.RPG, 1))
	if cur_ammo <= 0:
		_start_reload()
		return
	ammo_in_mag[WeaponSlot.RPG] = 0
	_start_reload()
	attack_cooldown = 1.65
	_shake_trauma = minf(1.0, _shake_trauma + 0.45)
	_upper_recoil = minf(0.35, _upper_recoil + 0.24)
	SoundFX.play_3d("rpg_launch", global_position + Vector3(0.0, 1.4, 0.0), 1.5)
	if _weapon_models != null:
		_weapon_models.trigger_recoil(0.10, 18.0)
	var root := get_tree().current_scene
	if root == null:
		return
	var origin := global_position + Vector3(0.0, 1.45, 0.0) + (Basis(Vector3.UP, _aim_yaw) * Vector3(0.26, 0.0, -0.65))
	var dir: Vector3
	if is_player and _camera != null:
		var aim_pt: Vector3 = _query_camera_aim(60.0)["point"]
		dir = (aim_pt - origin).normalized()
	else:
		dir = (Basis(Vector3.UP, _aim_yaw) * Basis(Vector3.RIGHT, _aim_pitch) * Vector3.FORWARD).normalized()
	var proj := ExplosiveProjectile.new()
	root.add_child(proj)
	proj.launch(origin, dir * 28.0, self, false)

func _throw_frag_grenade() -> void:
	grenade_cooldown = 2.4
	_grenade_anim_timer = 0.44
	var root := get_tree().current_scene
	if root == null:
		return
	var origin := global_position + Vector3(0.0, 1.52, 0.0) + (Basis(Vector3.UP, _aim_yaw) * Vector3(0.24, 0.0, -0.45))
	var dir: Vector3
	if is_player and _camera != null:
		var aim_pt: Vector3 = _query_camera_aim(40.0)["point"]
		dir = (aim_pt - origin).normalized()
	else:
		dir = (Basis(Vector3.UP, _aim_yaw) * Basis(Vector3.RIGHT, _aim_pitch) * Vector3.FORWARD).normalized()
	var proj := ExplosiveProjectile.new()
	root.add_child(proj)
	proj.launch(origin, dir * 15.5 + Vector3.UP * 4.8, self, true)

func _fire_watergun_stream() -> void:
	attack_cooldown = 0.08
	SoundFX.play_3d("water", global_position + Vector3(0.0, 1.4, 0.0), -6.0, 0.12, 130)
	var origin := global_position + Vector3(0.0, 1.40, 0.0) + (Basis(Vector3.UP, _aim_yaw) * Vector3(0.22, 0.0, -0.45))
	var aim_pt: Vector3 = _query_camera_aim(16.0)["point"] if (is_player and _camera != null) else (origin + (Basis(Vector3.UP, _aim_yaw) * Vector3.FORWARD) * 16.0)
	var dir := (aim_pt - origin).normalized()
	var end_pos := origin + dir * 16.0
	var space := get_world_3d().direct_space_state
	var q := PhysicsRayQueryParameters3D.create(origin, end_pos)
	q.exclude = [self]
	var res := space.intersect_ray(q)
	if res:
		end_pos = res.position
		var col: Object = res.collider
		if col is FighterController and not (col as FighterController).is_ko:
			var tf := col as FighterController
			tf.extinguish_burn()
			tf.velocity += dir * 4.5 + Vector3.UP * 0.8
			hit_confirmed.emit(false, false)
	# Suppress any fire hazards near the water stream impact point & deposit real shallow water!
	WorldSim.add_water_at(end_pos, 0.55, 1.5)
	for fire in get_tree().get_nodes_in_group("fire_hazards"):
		if is_instance_valid(fire) and (fire as Node3D).global_position.distance_to(end_pos) <= 2.6:
			fire.suppress_with_water(0.45)
	_spawn_stream_beam(origin, end_pos, Color(0.22, 0.78, 1.0), 0.045)

func _fire_flamethrower_stream() -> void:
	attack_cooldown = 0.09
	SoundFX.play_3d("flame", global_position + Vector3(0.0, 1.4, 0.0), -4.0, 0.10, 140)
	var origin := global_position + Vector3(0.0, 1.40, 0.0) + (Basis(Vector3.UP, _aim_yaw) * Vector3(0.22, 0.0, -0.45))
	var aim_pt: Vector3 = _query_camera_aim(12.5)["point"] if (is_player and _camera != null) else (origin + (Basis(Vector3.UP, _aim_yaw) * Vector3.FORWARD) * 12.5)
	var dir := (aim_pt - origin).normalized()
	var end_pos := origin + dir * 12.5
	var space := get_world_3d().direct_space_state
	var q := PhysicsRayQueryParameters3D.create(origin, end_pos)
	q.exclude = [self]
	var res := space.intersect_ray(q)
	if res:
		end_pos = res.position
		var col: Object = res.collider
		if col is FighterController and not (col as FighterController).is_ko:
			var tf := col as FighterController
			tf.ignite_burn(4.2, self)
			var killed: bool = tf.hp - 5.5 <= 0.0
			tf.take_damage(5.5, self, Vector3.ZERO, "Flamethrower", res.position, dir * 32.0)
			hit_confirmed.emit(killed, false)
		elif col is ExplosiveProp:
			col.apply_structural_damage(40.0, "explosive", res.position, self)
			hit_confirmed.emit(false, false)
		elif col != null and col.has_method("ignite"):
			col.ignite(1.0)
			hit_confirmed.emit(false, false)
		# Spawn a lingering 3D FireHazard patch on the ground/wall (capped at 12 active fires)
		if get_tree().get_nodes_in_group("fire_hazards").size() < 12 and randf() < 0.28:
			var root := get_tree().current_scene
			if root != null:
				var fh := FireHazardScript.new()
				root.add_child(fh)
				fh.setup(res.position, 0.95, self)
	_spawn_stream_beam(origin, end_pos, Color(1.0, 0.45, 0.08), 0.07)

func _perform_grapple_throw() -> void:
	var forward := -global_transform.basis.z
	var target: FighterController = null
	var best_dist: float = 2.75
	for f in WorldSim.fighters:
		if f == self or not is_instance_valid(f) or f.is_ko or WorldSim.are_allies(self, f):
			continue
		var to_f: Vector3 = f.global_position - global_position
		var dist: float = to_f.length()
		if dist <= best_dist and to_f.normalized().dot(forward) > 0.2:
			best_dist = dist
			target = f
	if target == null:
		return
	grapple_cooldown = 1.8
	attack_cooldown = 0.42
	_shake_trauma = minf(1.0, _shake_trauma + 0.26)
	var throw_dir: Vector3 = (Basis(Vector3.UP, _aim_yaw) * Vector3.FORWARD).normalized()
	var kb: Vector3 = throw_dir * 13.5 + Vector3.UP * 5.2
	var dmg: float = 18.0
	var killed: bool = target.hp - dmg <= 0.0
	target.take_damage(dmg, self, kb, "Grapple Throw", target.global_position + Vector3(0.0, 1.15, 0.0), kb * 12.0)
	SoundFX.play_3d("melee", target.global_position + Vector3(0.0, 1.1, 0.0), 1.0)
	_emit_hit_confirmed(killed)

func _release_gravity_body() -> void:
	if _grav_held_body != null and is_instance_valid(_grav_held_body):
		_grav_held_body.freeze = false
	_grav_held_body = null

func _step_gravity_gun_hold(holding: bool, delta: float) -> void:
	if is_ko or weapon_slot != WeaponSlot.GRAVITY_GUN:
		_release_gravity_body()
		return
	if not holding:
		_release_gravity_body()
		return
	var origin: Vector3 = global_position + Vector3(0.0, 1.45, 0.0) + (Basis(Vector3.UP, _aim_yaw) * Vector3(0.22, 0.0, -0.45))
	var aim_pt: Vector3 = _query_camera_aim(16.0)["point"] if (is_player and _camera != null) else (origin + (Basis(Vector3.UP, _aim_yaw) * Vector3.FORWARD) * 16.0)
	var aim_dir: Vector3 = (aim_pt - origin).normalized()
	if _grav_held_body == null or not is_instance_valid(_grav_held_body):
		_grav_held_body = null
		var best_body: RigidBody3D = null
		var best_score: float = 999.0
		var candidates: Array = []
		candidates.append_array(get_tree().get_nodes_in_group("furniture_props"))
		candidates.append_array(WorldSim.get_persistent_rubble())
		for raw_node in candidates:
			if not is_instance_valid(raw_node) or not (raw_node is RigidBody3D):
				continue
			var rb := raw_node as RigidBody3D
			var to_rb: Vector3 = rb.global_position - origin
			var d: float = to_rb.length()
			if d > 14.0 or d < 0.4:
				continue
			var align: float = to_rb.normalized().dot(aim_dir)
			if align < 0.72:
				continue
			var score: float = d * (1.35 - align)
			if score < best_score:
				best_score = score
				best_body = rb
		if best_body != null:
			_grav_held_body = best_body
			_grav_held_body.freeze = true
	if _grav_held_body != null and is_instance_valid(_grav_held_body):
		var hold_pos: Vector3 = origin + aim_dir * 3.1
		_grav_held_body.global_position = _grav_held_body.global_position.lerp(hold_pos, minf(1.0, delta * 12.0))
		_grav_held_body.rotate_y(delta * 1.4)
		_spawn_stream_beam(origin, _grav_held_body.global_position, Color(0.18, 0.92, 1.0), 0.032)

func _fire_gravity_gun_launch() -> void:
	attack_cooldown = 0.45
	_shake_trauma = minf(1.0, _shake_trauma + 0.28)
	SoundFX.play_3d("gravity", global_position + Vector3(0.0, 1.4, 0.0), -1.0)
	var origin: Vector3 = global_position + Vector3(0.0, 1.45, 0.0) + (Basis(Vector3.UP, _aim_yaw) * Vector3(0.22, 0.0, -0.45))
	var aim_pt: Vector3 = _query_camera_aim(28.0)["point"] if (is_player and _camera != null) else (origin + (Basis(Vector3.UP, _aim_yaw) * Vector3.FORWARD) * 28.0)
	var dir: Vector3 = (aim_pt - origin).normalized()
	if _grav_held_body != null and is_instance_valid(_grav_held_body):
		var rb: RigidBody3D = _grav_held_body
		_grav_held_body = null
		var launch_vel: Vector3 = dir * 25.0 + Vector3.UP * 2.4
		if rb.has_method("launch_from_gravity_gun"):
			rb.launch_from_gravity_gun(launch_vel, self)
		else:
			rb.freeze = false
			rb.linear_velocity = launch_vel
			rb.angular_velocity = Vector3(randf_range(-5.0, 5.0), randf_range(-5.0, 5.0), randf_range(-5.0, 5.0))
		_spawn_stream_beam(origin, rb.global_position + dir * 2.8, Color(0.35, 0.95, 1.0), 0.085)
		return
	# Kinetic repulsion pulse when nothing is held: blast nearby furniture, rubble, and enemies!
	var pulse_end: Vector3 = origin + dir * 8.5
	_spawn_stream_beam(origin, pulse_end, Color(0.25, 0.88, 1.0), 0.095)
	var candidates: Array = []
	candidates.append_array(get_tree().get_nodes_in_group("furniture_props"))
	candidates.append_array(WorldSim.get_persistent_rubble())
	for raw_node in candidates:
		if not is_instance_valid(raw_node) or not (raw_node is RigidBody3D):
			continue
		var rb := raw_node as RigidBody3D
		var to_rb: Vector3 = rb.global_position - origin
		var d: float = to_rb.length()
		if d <= 9.0 and to_rb.normalized().dot(dir) > 0.55:
			var vel: Vector3 = dir * 20.0 + Vector3.UP * 3.5
			if rb.has_method("launch_from_gravity_gun"):
				rb.launch_from_gravity_gun(vel, self)
			else:
				rb.freeze = false
				rb.linear_velocity = vel
	for f in WorldSim.fighters:
		if f == self or not is_instance_valid(f) or f.is_ko or WorldSim.are_allies(self, f):
			continue
		var to_f: Vector3 = (f.global_position + Vector3(0.0, 1.0, 0.0)) - origin
		if to_f.length() <= 8.5 and to_f.normalized().dot(dir) > 0.65:
			var kb: Vector3 = dir * 12.0 + Vector3.UP * 4.0
			f.take_damage(10.0, self, kb, "Gravity Pulse", f.global_position + Vector3(0.0, 1.0, 0.0), kb * 9.0)
			hit_confirmed.emit(f.hp <= 0.0, false)

func _spawn_stream_beam(from_pos: Vector3, to_pos: Vector3, color: Color, radius: float) -> void:
	var root := get_tree().current_scene
	if root == null:
		return
	var diff := to_pos - from_pos
	var dist := diff.length()
	if dist < 0.2:
		return
	var beam := MeshInstance3D.new()
	var cm := CylinderMesh.new()
	cm.top_radius = radius
	cm.bottom_radius = radius * 0.55
	cm.height = dist
	beam.mesh = cm
	var mat := StandardMaterial3D.new()
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mat.albedo_color = Color(color.r, color.g, color.b, 0.78)
	beam.material_override = mat
	root.add_child(beam)
	beam.global_position = from_pos.lerp(to_pos, 0.5)
	beam.look_at(to_pos, Vector3.UP)
	beam.rotate_object_local(Vector3.RIGHT, PI * 0.5)
	get_tree().create_timer(0.075).timeout.connect(beam.queue_free)

func _spawn_tracer_and_muzzle(from_pos: Vector3, to_pos: Vector3) -> void:
	var root := get_tree().current_scene
	if root == null:
		return
	var fx := Node3D.new()
	root.add_child(fx)

	# Brief golden bullet tracer beam
	var diff := to_pos - from_pos
	var dist := diff.length()
	if dist > 0.2:
		var beam := MeshInstance3D.new()
		var cm := CylinderMesh.new()
		cm.top_radius = 0.014
		cm.bottom_radius = 0.014
		cm.height = dist
		beam.mesh = cm
		var mat := StandardMaterial3D.new()
		mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		mat.albedo_color = Color(1.0, 0.88, 0.42)
		beam.material_override = mat
		fx.add_child(beam)
		beam.global_position = from_pos.lerp(to_pos, 0.5)
		beam.look_at(to_pos, Vector3.UP)
		beam.rotate_object_local(Vector3.RIGHT, PI * 0.5)

	# Muzzle flash point light
	var flash := OmniLight3D.new()
	flash.light_color = Color(1.0, 0.72, 0.25)
	flash.light_energy = 3.2
	flash.omni_range = 4.5
	fx.add_child(flash)
	flash.global_position = from_pos

	get_tree().create_timer(0.055).timeout.connect(fx.queue_free)

func take_damage(amount: float, attacker: Node, knockback: Vector3 = Vector3.ZERO, weapon: String = "Fists", hit_pos: Vector3 = Vector3.INF, ragdoll_impulse: Vector3 = Vector3.ZERO) -> void:
	if is_ko or spawn_protection > 0.0 or not WorldSim.is_authority():
		return
	if is_player and WorldSim.is_sandbox():
		return
	if attacker != null and WorldSim.are_allies(attacker, self):
		return
	# Hunkering in cover reduces incoming bullet damage by 50%; mid-roll dodges graze 35%!
	var final_dmg := amount
	if is_in_cover and not is_peeking_cover and (weapon == "Assault Rifle" or weapon == "Sniper Rifle"):
		final_dmg *= 0.50
	elif roll_timer > 0.0 and (weapon == "Assault Rifle" or weapon == "Sniper Rifle"):
		final_dmg *= 0.65
	hp = maxf(0.0, hp - final_dmg)
	_time_since_damage = 0.0
	var is_dot := (weapon == "Bleed Out" or weapon == "Fire")
	if is_player and not is_dot:
		damage_taken.emit(amount)
		if attacker != null and is_instance_valid(attacker) and attacker is Node3D:
			var to_atk := (attacker as Node3D).global_position - global_position
			to_atk.y = 0.0
			if to_atk.length_squared() > 0.04:
				var fwd := -Basis(Vector3.UP, _aim_yaw).z
				var right := Basis(Vector3.UP, _aim_yaw).x
				var rel_ang := atan2(to_atk.normalized().dot(right), to_atk.normalized().dot(fwd))
				directional_hit.emit(rel_ang)
	if not is_dot:
		last_hit_weapon = weapon
		if attacker != null and is_instance_valid(attacker) and attacker is Node3D:
			last_attacker = attacker
			last_hit_from = (attacker as Node3D).global_position
	var impact_sound_pos := hit_pos if hit_pos.is_finite() else (global_position + Vector3(0.0, 1.25, 0.0))
	if weapon == "Assault Rifle" or weapon == "Sniper Rifle":
		var is_head := (impact_sound_pos.y - global_position.y) >= 1.42
		SoundFX.play_3d("headshot_hit" if is_head else "flesh_hit", impact_sound_pos, 1.5 if is_head else -0.5, 0.12, 40)
	velocity += knockback
	if not is_dot:
		hit_flash_timer = 0.14
		_update_hit_flash()

	# GTA VI Live Directional Bullet Hit-Flinch + Explosion Shockwave Stumble + AI Combat Roll Dodge!
	if hp > 0.0 and not is_crippled and amount >= 5.0 and weapon != "Fire" and weapon != "Bleed Out":
		_trigger_directional_flinch(hit_pos)
		if not is_player and not is_climbing_ladder and not _vault_active and roll_timer <= 0.0 and roll_cooldown <= 0.0 and is_on_floor() and (weapon == "Sniper Rifle" or (hp < max_hp * 0.65 and randf() < 0.25)):
			var dodge_side := (Basis(Vector3.UP, _aim_yaw).x) * (-1.0 if randf() < 0.5 else 1.0)
			_start_combat_roll(dodge_side)
		if weapon == "RPG" or weapon == "Grenade" or weapon == "LPG" or weapon == "C4" or weapon == "Explosion" or weapon == "Jeepney":
			if amount >= 28.0 and _ragdoll != null and _blast_ragdoll_timer <= 0.0 and driving_vehicle == null and not is_climbing_ladder:
				# Non-lethal Euphoria explosion ragdoll launch -> tumbles through the air then gets back up!
				exit_cover()
				_vault_active = false
				roll_timer = 0.0
				_set_anim_tree_active(false)
				if _anim_player != null:
					_anim_player.stop()
				if _body_collider != null:
					_body_collider.set_deferred("disabled", true)
				_blast_ragdoll_timer = 1.35
				var blast_imp := ragdoll_impulse if ragdoll_impulse.length_squared() > 0.1 else (knockback * 10.0 + Vector3.UP * 45.0)
				_ragdoll.activate(velocity, blast_imp, impact_sound_pos, true)
			else:
				_stumble_timer = 0.58
				_stumble_dir = -1.0 if randf() < 0.5 else 1.0

	# Permanent ground blood splatter decal on every bullet / melee / blast hit (persists until end of match!)
	if _gore != null and amount >= 6.0 and weapon != "Fire" and weapon != "Bleed Out":
		var shot_push := ragdoll_impulse if ragdoll_impulse.length_squared() > 0.1 else knockback
		_gore.spawn_hit_blood_splatter(global_position, shot_push, amount >= 30.0)

	# Gore & Dismemberment check on high-caliber Sniper Rifle & Explosive weapons!
	var can_dismember := (weapon == "Sniper Rifle" or weapon == "RPG" or weapon == "Grenade" or weapon == "LPG" or weapon == "C4" or weapon == "Meteor" or weapon == "Jeepney")
	if can_dismember and _gore != null and amount >= 18.0:
		var is_exp := weapon != "Sniper Rifle"
		var limb: String = _gore.detect_limb_from_hit(hit_pos, is_exp, hp <= 0.0)
		if limb != "":
			var imp_dir := ragdoll_impulse if ragdoll_impulse.length_squared() > 0.1 else (knockback if knockback.length_squared() > 0.1 else Vector3.UP)
			_gore.sever_limb(limb, imp_dir, global_position)
			if limb == "head":
				hp = 0.0
			elif limb == "arm_r" and _weapon_models != null:
				_weapon_models.set_weapon_slot(0)
			if hp > 0.0 and not is_crippled and (limb == "leg_l" or limb == "leg_r" or limb == "arm_l" or limb == "arm_r" or amount >= 45.0):
				_enter_crippled_state(attacker, weapon, limb)

	if hp <= 0.0:
		stop_ladder_climb()
		exit_cover()
		_vault_active = false
		_blast_ragdoll_timer = 0.0
		roll_timer = 0.0
		_restore_roll_collider()
		_set_anim_tree_active(false)
		var was_crippled := is_crippled
		is_crippled = false
		if was_crippled and _model_root != null:
			_model_root.position = Vector3.ZERO
			_model_root.rotation_degrees = Vector3.ZERO
		is_ko = true
		respawn_timer = 5.5
		_death_handoff_token += 1
		var my_token := _death_handoff_token
		var pre_vel := velocity
		velocity = Vector3.ZERO
		hit_flash_timer = 0.0
		_update_hit_flash()
		WorldSim.report_kill(attacker, self, weapon)
		var impact_pt := hit_pos if hit_pos.is_finite() else (global_position + Vector3(0.0, 1.25, 0.0))
		var imp := ragdoll_impulse if ragdoll_impulse.length_squared() > 0.1 else (pre_vel * 8.0 + Vector3.UP * 14.0)
		_spawn_death_impact_mist(impact_pt, imp.normalized() if imp.length_squared() > 0.01 else Vector3.UP)
		var is_explosive_kill := (weapon == "RPG" or weapon == "Grenade" or weapon == "LPG" or weapon == "C4" or weapon == "Grapple Throw" or weapon == "Building Collapse" or weapon == "Meteor" or weapon == "Jeepney" or imp.length() > 110.0)
		if _body_collider != null:
			_body_collider.set_deferred("disabled", true)
		if _contact_shadow != null:
			_contact_shadow.visible = false
		if _team_ring != null:
			_team_ring.visible = false
		if _ragdoll != null and (is_explosive_kill or was_crippled):
			if _anim_player != null:
				_anim_player.stop()
			_ragdoll.activate(pre_vel, imp, impact_pt, is_explosive_kill)
		elif _ragdoll != null:
			_start_staged_death_animation(attacker, weapon, impact_pt, pre_vel, imp, my_token)
		else:
			_play_anim("rifle_death_from_front_headshot", 0.10, false, 1.18)

func _start_staged_death_animation(attacker: Node, weapon: String, impact_pt: Vector3, pre_vel: Vector3, imp: Vector3, my_token: int) -> void:
	# 5 Distinct Cinematic Staged Death Animations -> Seamless Handoff to Zero-Stretch Active Euphoria Ragdoll!
	var is_head := (impact_pt.y - global_position.y) >= 1.42
	var hit_height := impact_pt.y - global_position.y
	var style: int = randi() % 5
	if is_head:
		style = 0 if randf() < 0.65 else 2
	elif weapon == "Sniper Rifle" and randf() < 0.55:
		style = 4
	elif hit_height < 1.05 and randf() < 0.6:
		style = 3

	var handoff_delay := 0.46
	var extra_imp := Vector3.ZERO
	match style:
		0:
			# 0: Headshot / High-Impact Backward Snap
			if attacker != null and is_instance_valid(attacker) and attacker is Node3D:
				var to_atk := (attacker as Node3D).global_position - global_position
				to_atk.y = 0.0
				if to_atk.length_squared() > 0.04:
					rotation.y = atan2(-to_atk.x, -to_atk.z)
			_play_anim("rifle_death_from_front_headshot", 0.06, false, 1.24)
			handoff_delay = 0.46
		1:
			# 1: Dramatic Knee-Drop & Chest-Clutch Collapse
			_play_anim("pistol_stand_to_kneel", 0.08, false, 1.45)
			handoff_delay = 0.56
			extra_imp = Vector3(0.0, -6.0, 0.0)
		2:
			# 2: Flank Spin-Out Stagger (spins violently away from bullet impact!)
			var spin_left := randf() < 0.5
			_play_anim("rifle_turn_90_left" if spin_left else "rifle_turn_90_right", 0.06, false, 1.65)
			var tw := create_tween()
			tw.tween_property(self, "rotation:y", rotation.y + (2.1 if spin_left else -2.1), 0.38).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_OUT)
			handoff_delay = 0.40
		3:
			# 3: Gut-Shot Forward Crumple & Double-Over Fold (rest-pose-relative so zero pretzel limbs!)
			if _anim_player != null:
				_anim_player.stop()
			_apply_rest_relative_poses({
				"Spine_9":   Vector3(0.45, 0.0, 0.06),
				"Chest_8":   Vector3(0.38, 0.0, -0.04),
				"Neck_7":    Vector3(0.28, 0.0, 0.0),
				"ArmL_2":    Vector3(0.55, 0.25, -0.35),
				"ForeL_1":   Vector3(0.75, 0.0, 0.0),
				"ArmR_5":    Vector3(0.55, -0.25, 0.35),
				"ForeR_4":   Vector3(0.75, 0.0, 0.0),
				"ThighL_12": Vector3(-0.32, 0.0, 0.0),
				"ShinL_11":  Vector3(0.62, 0.0, 0.0),
				"ThighR_15": Vector3(-0.28, 0.0, 0.0),
				"ShinR_14":  Vector3(0.55, 0.0, 0.0),
			})
			handoff_delay = 0.44
			extra_imp = (-global_transform.basis.z) * 14.0 + Vector3(0.0, -8.0, 0.0)
		_:
			# 4: Instant Violent Blowback (immediate active Euphoria Ragdoll kick!)
			if _anim_player != null:
				_anim_player.stop()
			_ragdoll.activate(pre_vel * 0.65, imp * 1.25 + Vector3.UP * 16.0, impact_pt, false)
			return

	get_tree().create_timer(handoff_delay).timeout.connect(func() -> void:
		if not is_instance_valid(self) or not is_ko or _death_handoff_token != my_token:
			return
		if _anim_player != null:
			_anim_player.stop()
		if _ragdoll != null:
			_ragdoll.activate(pre_vel * 0.45, imp * 0.85 + extra_imp, impact_pt, false)
	)

func _spawn_death_impact_mist(origin: Vector3, dir: Vector3) -> void:
	var root := get_tree().current_scene
	if root == null:
		return
	var mist := GPUParticles3D.new()
	mist.one_shot = true
	mist.explosiveness = 0.94
	mist.amount = 14
	mist.lifetime = 0.42
	var mp := ParticleProcessMaterial.new()
	mp.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_SPHERE
	mp.emission_sphere_radius = 0.12
	mp.direction = dir
	mp.spread = 48.0
	mp.gravity = Vector3(0.0, -7.5, 0.0)
	mp.initial_velocity_min = 1.6
	mp.initial_velocity_max = 4.2
	mp.scale_min = 0.18
	mp.scale_max = 0.42
	var mg := Gradient.new()
	mg.add_point(0.0, Color(0.55, 0.04, 0.04, 0.85))
	mg.add_point(0.65, Color(0.32, 0.02, 0.02, 0.45))
	mg.add_point(1.0, Color(0.18, 0.02, 0.02, 0.0))
	var mgt := GradientTexture1D.new()
	mgt.gradient = mg
	mp.color_ramp = mgt
	mist.process_material = mp
	var mq := QuadMesh.new()
	mq.size = Vector2(0.45, 0.45)
	var mmat := StandardMaterial3D.new()
	mmat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mmat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mmat.billboard_mode = BaseMaterial3D.BILLBOARD_PARTICLES
	mmat.vertex_color_use_as_albedo = true
	mmat.albedo_texture = WorldSim.get_soft_puff_texture()
	mq.material = mmat
	mist.draw_pass_1 = mq
	root.add_child(mist)
	mist.global_position = origin
	mist.emitting = true
	get_tree().create_timer(0.65).timeout.connect(mist.queue_free)

func try_enter_cover(preferred_dir: Vector3 = Vector3.ZERO) -> bool:
	if is_ko or is_crippled or is_climbing_ladder or driving_vehicle != null:
		return false
	var space := get_world_3d().direct_space_state
	var waist_origin := global_position + Vector3(0.0, 0.85, 0.0)
	var dirs: Array[Vector3] = []
	if preferred_dir.length_squared() > 0.04:
		var pd := Vector3(preferred_dir.x, 0.0, preferred_dir.z).normalized()
		dirs.append(pd)
	for i in range(8):
		var a := float(i) * (TAU / 8.0)
		dirs.append(Vector3(sin(a), 0.0, cos(a)))

	var best_hit: Dictionary = {}
	var best_dist := 1.25
	for d in dirs:
		var q := PhysicsRayQueryParameters3D.create(waist_origin, waist_origin + d * 1.22)
		q.collision_mask = 1
		q.exclude = [self]
		var hit := space.intersect_ray(q)
		if hit and absf(hit.normal.y) < 0.45:
			var dist := waist_origin.distance_to(hit.position)
			if dist < best_dist:
				best_dist = dist
				best_hit = hit
				if dirs.size() > 8 and d == dirs[0]:
					break
	if best_hit.is_empty():
		return false

	var c_norm := Vector3(best_hit.normal.x, 0.0, best_hit.normal.z).normalized()
	if c_norm.length_squared() < 0.1:
		return false
	# Check head height to distinguish "low" cover (crouch behind barrier/Jeepney) vs "high" wall/corner cover!
	var head_origin := global_position + Vector3(0.0, 1.68, 0.0)
	var q_head := PhysicsRayQueryParameters3D.create(head_origin, head_origin - c_norm * 1.35)
	q_head.collision_mask = 1
	q_head.exclude = [self]
	var head_hit := space.intersect_ray(q_head)
	cover_type = "high" if head_hit else "low"
	cover_normal = c_norm
	is_in_cover = true
	is_peeking_cover = false

	# For high walls, probe left/right to see which side has an open corner edge for peeking!
	var tangent := Vector3.UP.cross(cover_normal).normalized()
	_cover_peek_side = 1.0
	if cover_type == "high":
		var q_r := PhysicsRayQueryParameters3D.create(head_origin + tangent * 0.85, head_origin + tangent * 0.85 - cover_normal * 1.4)
		q_r.collision_mask = 1
		q_r.exclude = [self]
		var q_l := PhysicsRayQueryParameters3D.create(head_origin - tangent * 0.85, head_origin - tangent * 0.85 - cover_normal * 1.4)
		q_l.collision_mask = 1
		q_l.exclude = [self]
		if space.intersect_ray(q_r) and not space.intersect_ray(q_l):
			_cover_peek_side = -1.0
	return true

func exit_cover() -> void:
	is_in_cover = false
	is_peeking_cover = false
	cover_type = ""
	cover_normal = Vector3.ZERO

func _update_cover_state(cmd: InputCommand, delta: float) -> bool:
	# Break out of cover on jump or pulling back away from the wall
	if cmd.jump_pressed or (is_player and cmd.move_dir.y > 0.65):
		exit_cover()
		return false

	# Verify cover wall is still right next to us (handles destructible walls getting blown up!)
	var space := get_world_3d().direct_space_state
	var waist := global_position + Vector3(0.0, 0.85, 0.0)
	var q := PhysicsRayQueryParameters3D.create(waist, waist - cover_normal * 1.35)
	q.collision_mask = 1
	q.exclude = [self]
	var hit := space.intersect_ray(q)
	if not hit:
		exit_cover()
		return false
	cover_normal = Vector3(hit.normal.x, 0.0, hit.normal.z).normalized()
	var tangent := Vector3.UP.cross(cover_normal).normalized()

	# Slide smoothly along the cover wall with A / D
	var slide_input := cmd.move_dir.x
	var slide_vel := tangent * (slide_input * 2.3)
	# Keep gently pressed toward cover surface (~0.52m standoff)
	var dist_to_wall := waist.distance_to(hit.position)
	var hug_vel := -cover_normal * clampf((dist_to_wall - 0.52) * 6.0, -2.0, 2.5)
	velocity.x = lerpf(velocity.x, slide_vel.x + hug_vel.x, clampf(12.0 * delta, 0.0, 1.0))
	velocity.z = lerpf(velocity.z, slide_vel.z + hug_vel.z, clampf(12.0 * delta, 0.0, 1.0))
	if not is_on_floor():
		velocity.y -= GRAVITY * delta
	move_and_slide()

	# Peek & Return Fire when aiming (RMB) or shooting (LMB)!
	is_peeking_cover = cmd.secondary_held or cmd.primary_held or cmd.primary_pressed
	var target_lean := (tangent * (_cover_peek_side * 0.45)) if (is_peeking_cover and cover_type == "high") else Vector3.ZERO
	_cover_lean_offset = _cover_lean_offset.lerp(target_lean, clampf(delta * 12.0, 0.0, 1.0))

	if is_peeking_cover:
		_set_anim_tree_active(false)
		rotation.y = lerp_angle(rotation.y, _aim_yaw, clampf(16.0 * delta, 0.0, 1.0))
		if absf(slide_input) > 0.15:
			_play_anim("rifle_run_right" if slide_input > 0.0 else "rifle_run_left", 0.12, true, 0.58)
		else:
			_play_anim("rifle_idle_aiming", 0.12, true)
		var auto_weapon := (weapon_slot == WeaponSlot.RIFLE or weapon_slot == WeaponSlot.WATERGUN or weapon_slot == WeaponSlot.FLAMETHROWER)
		var fire_trigger := cmd.primary_held if auto_weapon else cmd.primary_pressed
		if fire_trigger and attack_cooldown <= 0.0:
			match weapon_slot:
				WeaponSlot.RIFLE: _perform_rifle_shot()
				WeaponSlot.SNIPER: _perform_sniper_shot()
				WeaponSlot.RPG: _fire_rpg_rocket()
				WeaponSlot.WATERGUN: _fire_watergun_stream()
				WeaponSlot.FLAMETHROWER: _fire_flamethrower_stream()
				WeaponSlot.GRAVITY_GUN: _fire_gravity_gun_launch()
	else:
		_set_anim_tree_active(false)
		# Hunkered safely behind cover — animate real sideways shimmy when moving along the wall!
		var wall_yaw := atan2(-cover_normal.x, -cover_normal.z)
		rotation.y = lerp_angle(rotation.y, wall_yaw, clampf(12.0 * delta, 0.0, 1.0))
		if absf(slide_input) > 0.15:
			_play_anim("rifle_run_right" if slide_input > 0.0 else "rifle_run_left", 0.12, true, 0.62)
		elif cover_type == "low":
			_play_anim("rifle_idle_crouching", 0.14, true)
		else:
			_play_anim("rifle_idle", 0.14, true)

	if cmd.weapon_slot >= 0 and not WorldSim.is_melee_only() and has_weapon(cmd.weapon_slot):
		weapon_slot = cmd.weapon_slot
	var active_vis := WeaponSlot.FISTS if WorldSim.is_melee_only() else weapon_slot
	if _weapon_models != null and active_vis != _last_visual_slot:
		_last_visual_slot = active_vis
		_weapon_models.set_weapon_slot(active_vis)
	return true

func start_ladder_climb(route: Dictionary) -> void:
	exit_cover()
	if is_ko or is_crippled or driving_vehicle != null or _ladder_cooldown > 0.0 or route.is_empty():
		return
	is_climbing_ladder = true
	_ladder_route = route
	_ladder_phase = 0.0
	_ladder_step_timer = 0.15
	velocity = Vector3.ZERO
	var lbot: Vector3 = route["ladder_bottom"]
	var ltop: Vector3 = route["ladder_top"]
	var start_y := clampf(global_position.y, lbot.y, ltop.y - 0.35)
	global_position = Vector3(lbot.x, start_y, lbot.z)
	rotation.y = float(route.get("face_yaw", rotation.y))
	_set_anim_tree_active(false)
	if _anim_player != null:
		_anim_player.stop()
	if _weapon_models != null:
		_weapon_models.set_weapon_slot(0)
	if _contact_shadow != null:
		_contact_shadow.visible = false

func stop_ladder_climb() -> void:
	if not is_climbing_ladder:
		return
	is_climbing_ladder = false
	_ladder_route = {}
	_ladder_cooldown = 1.2
	velocity = Vector3.ZERO
	if _skeleton != null:
		_skeleton.reset_bone_poses()
	if _contact_shadow != null and not is_ko:
		_contact_shadow.visible = true
	_last_visual_slot = -1
	if _weapon_models != null and not is_ko and not is_crippled:
		var active_vis := WeaponSlot.FISTS if WorldSim.is_melee_only() else weapon_slot
		_weapon_models.set_weapon_slot(active_vis)
		_last_visual_slot = active_vis
	if not is_ko and not is_crippled:
		_current_anim = ""
		_play_anim("rifle_idle", 0.10, true)

func _update_ladder_climb(cmd: InputCommand, delta: float) -> void:
	if _ladder_route.is_empty() or cmd.jump_pressed:
		stop_ladder_climb()
		return
	var lbot: Vector3 = _ladder_route["ladder_bottom"]
	var ltop: Vector3 = _ladder_route["ladder_top"]
	var deck: Vector3 = _ladder_route["deck"]
	var face_yaw: float = float(_ladder_route.get("face_yaw", rotation.y))
	rotation.y = face_yaw

	var climb_input := -cmd.move_dir.y # W (-1) -> +1 up, S (+1) -> -1 down
	var climb_speed := 3.1
	var next_y := global_position.y + climb_input * climb_speed * delta
	var frac := clampf((next_y - lbot.y) / maxf(0.1, ltop.y - lbot.y), 0.0, 1.0)
	var rail_xz := lbot.lerp(ltop, frac)
	global_position = Vector3(rail_xz.x, clampf(next_y, lbot.y, ltop.y), rail_xz.z)
	velocity = Vector3.ZERO

	# Drive alternating hand-over-hand & foot-over-foot rung climbing animation!
	if absf(climb_input) > 0.05:
		_ladder_phase += climb_input * delta * 8.2
		_ladder_step_timer -= delta
		if _ladder_step_timer <= 0.0:
			_ladder_step_timer = 0.28
			SoundFX.play_3d("footstep", global_position + Vector3(0.0, 0.4, 0.0), -6.5 if is_player else -14.0, 0.16, 150)

	if _skeleton != null:
		var ph := _ladder_phase
		var s := sin(ph)
		var climb_poses := {
			"Spine_9":   Vector3(0.06, s * 0.08, s * 0.05),
			"Chest_8":   Vector3(0.05, -s * 0.10, -s * 0.05),
			"Neck_7":    Vector3(-0.18, 0.0, 0.0),
			"Head_6":    Vector3(-0.14, 0.0, 0.0),
			# Alternating overhead reach & pull relative to each bone's true rest pose
			"ArmL_2":    Vector3(-1.05 + s * 0.42, 0.0, 0.18),
			"ForeL_1":   Vector3(0.55 - s * 0.28, 0.0, 0.0),
			"ArmR_5":    Vector3(-1.05 - s * 0.42, 0.0, -0.18),
			"ForeR_4":   Vector3(0.55 + s * 0.28, 0.0, 0.0),
			# Opposite leg knee-lift onto rungs (natural contralateral gait)
			"ThighL_12": Vector3(-0.35 - s * 0.30, 0.0, 0.0),
			"ShinL_11":  Vector3(0.55 + s * 0.35, 0.0, 0.0),
			"ThighR_15": Vector3(-0.35 + s * 0.30, 0.0, 0.0),
			"ShinR_14":  Vector3(0.55 - s * 0.35, 0.0, 0.0),
		}
		_apply_rest_relative_poses(climb_poses)

	# Reached top -> step cleanly forward all the way into the center of the sniper watchtower deck!
	if climb_input > 0.05 and global_position.y >= ltop.y - 0.14:
		var into_deck := Vector3(deck.x - ltop.x, 0.0, deck.z - ltop.z)
		var into_dir := into_deck.normalized() if into_deck.length_squared() > 0.01 else (-Basis(Vector3.UP, face_yaw).z)
		var target_center := Vector3(deck.x, deck.y + 0.14, deck.z) + into_dir * 0.55
		stop_ladder_climb()
		global_position = target_center
		velocity = into_dir * 3.6
	# Reached bottom while climbing down -> step off cleanly
	elif climb_input < -0.05 and global_position.y <= lbot.y + 0.08:
		stop_ladder_climb()
		global_position = lbot

const BONE_TO_MIXAMO := {
	"Hips_16":   "mixamorig_Hips",
	"Spine_9":   "mixamorig_Spine",
	"Chest_8":   "mixamorig_Spine2",
	"Neck_7":    "mixamorig_Neck",
	"Head_6":    "mixamorig_Head",
	"ArmL_2":    "mixamorig_LeftArm",
	"ForeL_1":   "mixamorig_LeftForeArm",
	"HandL_0":   "mixamorig_LeftHand",
	"ArmR_5":    "mixamorig_RightArm",
	"ForeR_4":   "mixamorig_RightForeArm",
	"HandR_3":   "mixamorig_RightHand",
	"ThighL_12": "mixamorig_LeftUpLeg",
	"ShinL_11":  "mixamorig_LeftLeg",
	"FootL_10":  "mixamorig_LeftFoot",
	"ThighR_15": "mixamorig_RightUpLeg",
	"ShinR_14":  "mixamorig_RightLeg",
	"FootR_13":  "mixamorig_RightFoot",
}

func _resolve_bone_idx(bname: String) -> int:
	if _skeleton == null:
		return -1
	if _is_mixamo_rig and BONE_TO_MIXAMO.has(bname):
		return _skeleton.find_bone(String(BONE_TO_MIXAMO[bname]))
	return _skeleton.find_bone(bname)

func _apply_rest_relative_poses(poses: Dictionary) -> void:
	# Applies anatomical delta Euler rotations ON TOP OF each bone's true rest pose (works on both Mixamo & soldier.glb!)
	if _skeleton == null:
		return
	for bname in poses.keys():
		var bidx := _resolve_bone_idx(String(bname))
		if bidx >= 0 and (_gore == null or not _gore.severed_bone_indices.has(bidx)):
			var rest_q := _skeleton.get_bone_rest(bidx).basis.get_rotation_quaternion()
			var delta_v: Vector3 = poses[bname]
			_skeleton.set_bone_pose_rotation(bidx, rest_q * Quaternion.from_euler(delta_v))

func _update_procedural_mixamo_pose(delta: float) -> void:
	# Clean natural GTA tactical ready stance & athletic walk/run/sprint gait for Mixamo Ch15
	# whenever no external Mixamo locomotion FBX clips have been dropped into assets/animations/ yet!
	if _skeleton == null:
		return
	if _anim_player != null and _anim_player.is_playing():
		_anim_player.stop()
	var h_spd := Vector2(velocity.x, velocity.z).length()
	var spd_norm := clampf(h_spd / maxf(1.0, sprint_speed), 0.0, 1.0)
	if h_spd > 0.35 and is_on_floor():
		_mixamo_gait_phase += delta * lerpf(5.8, 11.2, spd_norm)
	var s := sin(_mixamo_gait_phase) * spd_norm
	var c := cos(_mixamo_gait_phase) * spd_norm
	var crouching := (is_in_cover and cover_type == "low" and not is_peeking_cover) or (slide_timer > 0.0)
	var has_gun := (weapon_slot != WeaponSlot.FISTS and not WorldSim.is_melee_only())

	# Exact Mixamo Ch15 bone-axis math (+X drops both arms down; +Z swings LeftArm forward, -Z swings RightArm forward!):
	var poses := {
		"Spine_9":   Vector3(0.18 if crouching else 0.04, s * 0.08, 0.0),
		"Chest_8":   Vector3(0.14 if crouching else 0.03, -s * 0.12, 0.0),
		"Neck_7":    Vector3(-0.08 if crouching else 0.0, 0.0, 0.0),
		"Head_6":    Vector3(-0.06 if crouching else 0.0, 0.0, 0.0),
		"ArmL_2":    Vector3(0.85 if has_gun else 1.26, 0.0, (0.78 if has_gun else (0.12 - s * 0.45))),
		"ForeL_1":   Vector3(0.0, 0.0, (1.05 if has_gun else (0.28 + maxf(0.0, -s) * 0.40))),
		"ArmR_5":    Vector3(0.88 if has_gun else 1.26, 0.0, (-0.52 if has_gun else (-0.12 - s * 0.45))),
		"ForeR_4":   Vector3(0.0, 0.0, (-1.15 if has_gun else (-0.28 - maxf(0.0, s) * 0.40))),
		"ThighL_12": Vector3((-0.65 if crouching else 0.0) + s * 0.54, 0.0, 0.03),
		"ShinL_11":  Vector3((1.10 if crouching else 0.08) + maxf(0.0, -c) * 0.68, 0.0, 0.0),
		"ThighR_15": Vector3((-0.65 if crouching else 0.0) - s * 0.54, 0.0, -0.03),
		"ShinR_14":  Vector3((1.10 if crouching else 0.08) + maxf(0.0, c) * 0.68, 0.0, 0.0),
	}
	_apply_rest_relative_poses(poses)

func _enter_crippled_state(attacker: Node, weapon: String, limb: String = "leg_l") -> void:
	stop_ladder_climb()
	exit_cover()
	_set_anim_tree_active(false)
	is_crippled = true
	_cripple_time = 0.0
	_cripple_bleed_decal_timer = 0.8
	_crippled_limb = limb if limb != "" else "leg_l"
	_cripple_attacker = attacker
	_cripple_weapon = weapon
	if driving_vehicle != null:
		_exit_vehicle()
	if _anim_player != null:
		_anim_player.stop()
	if _skeleton != null:
		_skeleton.reset_bone_poses()
	if _weapon_models != null:
		_weapon_models.set_weapon_slot(0)
	if _body_collider != null:
		var cap := _body_collider.shape as CapsuleShape3D
		if cap != null:
			cap.height = 0.72
		_body_collider.position = Vector3(0.0, 0.36, 0.0)
	if _contact_shadow != null:
		_contact_shadow.visible = false
	if _model_root != null:
		_model_root.position = Vector3(0.0, 0.12, -0.55)
		_model_root.rotation_degrees = Vector3(86.0, 0.0, 0.0)

func _update_crippled_flailing(delta: float) -> void:
	_cripple_time += delta
	_cripple_bleed_decal_timer -= delta
	if _cripple_bleed_decal_timer <= 0.0 and _gore != null:
		_cripple_bleed_decal_timer = 1.25
		_gore.spawn_hit_blood_splatter(global_position, Vector3(randf_range(-1.0, 1.0), 0.0, randf_range(-1.0, 1.0)), false)

	velocity.x = lerpf(velocity.x, 0.0, clampf(8.0 * delta, 0.0, 1.0))
	velocity.z = lerpf(velocity.z, 0.0, clampf(8.0 * delta, 0.0, 1.0))
	if not is_on_floor():
		velocity.y -= GRAVITY * delta
	move_and_slide()

	# GTA VI-inspired wounded ground-agony motion (lying flat ON BACK, clutching wound stump, zero hovering!):
	var t := _cripple_time
	var tremor := sin(t * 14.0) * 0.05
	var heave := sin(t * 3.6)
	var side_bias := -16.0 if (_crippled_limb == "leg_l" or _crippled_limb == "arm_l") else 16.0
	if _model_root != null:
		var writhe_roll := side_bias + sin(t * 3.8) * 10.0 + sin(t * 8.0) * 2.5
		_model_root.position = Vector3(sin(t * 2.6) * 0.04, 0.12, -0.55 + cos(t * 2.2) * 0.04)
		_model_root.rotation_degrees = Vector3(86.0 + heave * 3.5, 0.0, writhe_roll)

	if _skeleton != null:
		var poses: Dictionary = {}
		poses["Spine_9"] = Vector3(0.22 + heave * 0.08, 0.0, -0.10 if side_bias < 0.0 else 0.10)
		poses["Chest_8"] = Vector3(0.24 + heave * 0.09, 0.12 if side_bias > 0.0 else -0.12, 0.0)
		poses["Neck_7"]  = Vector3(0.28 + sin(t * 3.0) * 0.08, -0.14 if side_bias < 0.0 else 0.14, 0.0)
		poses["Head_6"]  = Vector3(0.20 + sin(t * 4.5) * 0.08, sin(t * 5.5) * 0.18, sin(t * 3.5) * 0.08)

		match _crippled_limb:
			"leg_l":
				poses["ArmL_2"]    = Vector3(0.52 + tremor, 0.18, -0.25 + tremor)
				poses["ForeL_1"]   = Vector3(0.58 + tremor, 0.0, 0.0)
				poses["ArmR_5"]    = Vector3(0.58 + tremor, -0.38, 0.34 - tremor)
				poses["ForeR_4"]   = Vector3(0.65 + tremor, 0.0, 0.0)
				poses["ThighR_15"] = Vector3(-0.34 + sin(t * 5.5) * 0.20, 0.0, -0.08)
				poses["ShinR_14"]  = Vector3(0.52 + cos(t * 5.5) * 0.26, 0.0, 0.0)
			"leg_r":
				poses["ArmR_5"]    = Vector3(0.52 + tremor, -0.18, 0.25 - tremor)
				poses["ForeR_4"]   = Vector3(0.58 + tremor, 0.0, 0.0)
				poses["ArmL_2"]    = Vector3(0.58 + tremor, 0.38, -0.34 + tremor)
				poses["ForeL_1"]   = Vector3(0.65 + tremor, 0.0, 0.0)
				poses["ThighL_12"] = Vector3(-0.34 + sin(t * 5.5) * 0.20, 0.0, 0.08)
				poses["ShinL_11"]  = Vector3(0.52 + cos(t * 5.5) * 0.26, 0.0, 0.0)
			"arm_l":
				poses["ArmR_5"]    = Vector3(0.68 + tremor, -0.52, 0.44 + tremor)
				poses["ForeR_4"]   = Vector3(0.85 + tremor, 0.0, 0.0)
				poses["ThighL_12"] = Vector3(-0.42 + sin(t * 5.0) * 0.18, 0.0, 0.08)
				poses["ShinL_11"]  = Vector3(0.64 + cos(t * 5.2) * 0.22, 0.0, 0.0)
				poses["ThighR_15"] = Vector3(-0.36 + cos(t * 4.8) * 0.18, 0.0, -0.08)
				poses["ShinR_14"]  = Vector3(0.58 + sin(t * 5.0) * 0.22, 0.0, 0.0)
			"arm_r":
				poses["ArmL_2"]    = Vector3(0.68 + tremor, 0.52, -0.44 - tremor)
				poses["ForeL_1"]   = Vector3(0.85 + tremor, 0.0, 0.0)
				poses["ThighL_12"] = Vector3(-0.36 + cos(t * 4.8) * 0.18, 0.0, 0.08)
				poses["ShinL_11"]  = Vector3(0.58 + sin(t * 5.0) * 0.22, 0.0, 0.0)
				poses["ThighR_15"] = Vector3(-0.42 + sin(t * 5.0) * 0.18, 0.0, -0.08)
				poses["ShinR_14"]  = Vector3(0.64 + cos(t * 5.2) * 0.22, 0.0, 0.0)
			_:
				poses["ArmL_2"]    = Vector3(0.58 + tremor, 0.32, -0.32)
				poses["ForeL_1"]   = Vector3(0.74 + tremor, 0.0, 0.0)
				poses["ArmR_5"]    = Vector3(0.58 + tremor, -0.32, 0.32)
				poses["ForeR_4"]   = Vector3(0.74 + tremor, 0.0, 0.0)
				poses["ThighL_12"] = Vector3(-0.38 + sin(t * 5.0) * 0.18, 0.0, 0.08)
				poses["ShinL_11"]  = Vector3(0.60 + cos(t * 5.4) * 0.22, 0.0, 0.0)
				poses["ThighR_15"] = Vector3(-0.38 + cos(t * 4.8) * 0.18, 0.0, -0.08)
				poses["ShinR_14"]  = Vector3(0.60 + sin(t * 5.1) * 0.22, 0.0, 0.0)
		_apply_rest_relative_poses(poses)

	# Bleed out steadily unless finished off (uses "Bleed Out" tag so hit_flash never stays stuck red!)
	take_damage(6.0 * delta, _cripple_attacker, Vector3.ZERO, "Bleed Out")

func _respawn() -> void:
	stop_ladder_climb()
	exit_cover()
	_death_handoff_token += 1
	is_ko = false
	is_crippled = false
	_cripple_time = 0.0
	_cripple_attacker = null
	_cripple_weapon = ""
	_kill_streak = 0
	_multi_kill_count = 0
	_multi_kill_timer = 0.0
	hp = max_hp
	_time_since_damage = 10.0
	last_attacker = null
	last_hit_from = Vector3.INF
	last_hit_weapon = ""
	spawn_protection = SPAWN_PROTECTION_DURATION
	unlocked_weapons = { 0: true }
	carried_weapons.clear()
	weapon_slot = WeaponSlot.FISTS
	if WorldSim.is_tdm():
		_aim_yaw = -PI * 0.25 if team_id == 0 else PI * 0.75
		rotation.y = _aim_yaw
	if _model_root != null:
		_model_root.position = Vector3.ZERO
		_model_root.rotation_degrees = Vector3.ZERO
	if _gore != null:
		_gore.reset_all()
	if _ragdoll != null:
		_ragdoll.deactivate()
	if _skeleton != null:
		_skeleton.reset_bone_poses()
	if _body_collider != null:
		var cap := _body_collider.shape as CapsuleShape3D
		if cap != null:
			cap.height = 1.76
		_body_collider.position = Vector3(0.0, 0.88, 0.0)
		_body_collider.disabled = false
	if _contact_shadow != null:
		_contact_shadow.visible = true
	if _team_ring != null:
		_team_ring.visible = WorldSim.is_tdm() and not is_player
	global_position = WorldSim.pick_respawn_point(self)
	velocity = Vector3.ZERO
	_vault_active = false
	_blast_ragdoll_timer = 0.0
	roll_timer = 0.0
	roll_cooldown = 0.0
	_current_anim = ""
	_play_anim("rifle_idle", 0.15, true)

func _try_contextual_vault_or_mantle(wish_dir: Vector3) -> bool:
	var sp := get_world_3d().direct_space_state
	var fwd := wish_dir.normalized()
	var chest_from := global_position + Vector3(0.0, 0.55, 0.0)
	var hit_q := PhysicsRayQueryParameters3D.create(chest_from, chest_from + fwd * 1.35)
	hit_q.collision_mask = 1
	hit_q.exclude = [self]
	var hit := sp.intersect_ray(hit_q)
	if not hit:
		return false
	# Probe top surface height of the obstacle (fences, CHB walls, sandbags, Jeepney hoods/roofs!)
	var top_probe := Vector3(hit.position.x, global_position.y + 2.25, hit.position.z) + fwd * 0.45
	var down_q := PhysicsRayQueryParameters3D.create(top_probe, Vector3(top_probe.x, global_position.y + 0.30, top_probe.z))
	down_q.collision_mask = 1
	down_q.exclude = [self]
	var top_res := sp.intersect_ray(down_q)
	if not top_res:
		return false
	var step_h: float = top_res.position.y - global_position.y
	if step_h < 0.40 or step_h > 1.85:
		return false
	# Ensure headroom above the ledge so we never clip into ceilings
	var head_q := PhysicsRayQueryParameters3D.create(top_res.position + Vector3(0.0, 0.25, 0.0), top_res.position + Vector3(0.0, 1.65, 0.0))
	head_q.collision_mask = 1
	head_q.exclude = [self]
	if sp.intersect_ray(head_q):
		return false
	# Check far side: if it drops back down, perform a fast One-Hand Parkour Vault over it; otherwise Mantle onto it!
	var far_origin := Vector3(hit.position.x, top_res.position.y + 0.35, hit.position.z) + fwd * 1.18
	var far_q := PhysicsRayQueryParameters3D.create(far_origin, Vector3(far_origin.x, global_position.y - 1.5, far_origin.z))
	far_q.collision_mask = 1
	far_q.exclude = [self]
	var far_res := sp.intersect_ray(far_q)
	_vault_start = global_position
	_vault_peak = Vector3(top_res.position.x, top_res.position.y + 0.26, top_res.position.z)
	if far_res and far_res.position.y <= top_res.position.y - 0.32:
		_vault_is_mantle = false
		_vault_end = far_res.position + Vector3(0.0, 0.04, 0.0)
		_vault_duration = 0.36
	else:
		_vault_is_mantle = true
		_vault_end = top_res.position + fwd * 0.35 + Vector3(0.0, 0.04, 0.0)
		_vault_duration = 0.40
	_vault_t = 0.0
	_vault_active = true
	_vault_anim_timer = _vault_duration
	rotation.y = atan2(-fwd.x, -fwd.z)
	_spawn_boot_dust_scuff()
	SoundFX.play_3d("footstep", global_position + Vector3(0.0, 0.3, 0.0), -5.0 if is_player else -12.0, 0.12, 100)
	return true

func _start_combat_roll(world_dir: Vector3) -> void:
	var dir := Vector3(world_dir.x, 0.0, world_dir.z)
	if dir.length_squared() < 0.01:
		dir = -Basis(Vector3.UP, _aim_yaw).z
	dir = dir.normalized()
	_roll_dir = dir
	var local_d := global_transform.basis.inverse() * dir
	_roll_local_dir = Vector2(local_d.x, local_d.z).normalized()
	roll_timer = 0.48
	roll_cooldown = 1.05
	velocity.x = _roll_dir.x * 8.4
	velocity.z = _roll_dir.z * 8.4
	if _body_collider != null and _body_collider.shape is CapsuleShape3D:
		(_body_collider.shape as CapsuleShape3D).height = 1.05
		_body_collider.position = Vector3(0.0, 0.54, 0.0)
	_spawn_boot_dust_scuff()
	SoundFX.play_3d("footstep", global_position + Vector3(0.0, 0.15, 0.0), -4.5 if is_player else -12.0, 0.15, 100)

func _restore_roll_collider() -> void:
	if is_crippled or is_ko:
		return
	if _body_collider != null and _body_collider.shape is CapsuleShape3D:
		(_body_collider.shape as CapsuleShape3D).height = 1.76
		_body_collider.position = Vector3(0.0, 0.88, 0.0)
	if _model_root != null:
		_model_root.rotation_degrees = Vector3.ZERO
		_model_root.position.y = 0.0

func _trigger_directional_flinch(hit_pos: Vector3) -> void:
	_flinch_duration = 0.26
	_flinch_timer = _flinch_duration
	if hit_pos.is_finite():
		var rel := global_transform.basis.inverse() * (hit_pos - global_position)
		if rel.y >= 1.40:
			_flinch_bone = "Head_6"
			_flinch_rot = Vector3(-0.36, randf_range(-0.22, 0.22), 0.0)
		elif rel.x < -0.14:
			_flinch_bone = "Chest_8"
			_flinch_rot = Vector3(-0.18, -0.34, 0.16)
		elif rel.x > 0.14:
			_flinch_bone = "Chest_8"
			_flinch_rot = Vector3(-0.18, 0.34, -0.16)
		else:
			_flinch_bone = "Spine_9"
			_flinch_rot = Vector3(0.28, randf_range(-0.12, 0.12), 0.0)
	else:
		_flinch_bone = "Chest_8"
		_flinch_rot = Vector3(-0.22, randf_range(-0.22, 0.22), 0.0)

func _spawn_boot_dust_scuff() -> void:
	var root := get_tree().current_scene
	if root == null:
		return
	var dust := GPUParticles3D.new()
	dust.one_shot = true
	dust.explosiveness = 0.92
	dust.amount = 8
	dust.lifetime = 0.45
	var pm := ParticleProcessMaterial.new()
	pm.direction = Vector3(0.0, 0.5, 0.0)
	pm.spread = 65.0
	pm.gravity = Vector3(0.0, -2.5, 0.0)
	pm.initial_velocity_min = 0.6
	pm.initial_velocity_max = 1.8
	pm.scale_min = 0.18
	pm.scale_max = 0.42
	var mg := Gradient.new()
	mg.add_point(0.0, Color(0.62, 0.58, 0.50, 0.55))
	mg.add_point(1.0, Color(0.55, 0.52, 0.46, 0.0))
	var mgt := GradientTexture1D.new()
	mgt.gradient = mg
	pm.color_ramp = mgt
	dust.process_material = pm
	var qm := QuadMesh.new()
	qm.size = Vector2(0.38, 0.38)
	var mat := StandardMaterial3D.new()
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mat.billboard_mode = BaseMaterial3D.BILLBOARD_PARTICLES
	mat.vertex_color_use_as_albedo = true
	mat.albedo_texture = WorldSim.get_soft_puff_texture()
	qm.material = mat
	dust.draw_pass_1 = qm
	root.add_child(dust)
	dust.global_position = global_position + Vector3(0.0, 0.08, 0.0)
	dust.emitting = true
	get_tree().create_timer(0.65).timeout.connect(dust.queue_free)

func _apply_upper_body_aim_offset() -> void:
	# GTA VI Full Upper-Body Procedural Layering:
	# - Corner sprint-banking, hard-brake reverse lean & forward momentum lean
	# - Natural over-the-shoulder Head-Look tracking toward camera aim yaw
	# - Live directional bullet hit-flinch, weapon-specific stances, boxing punches & left-hand foregrip tracking
	# - Organic idle breathing, landing knee-absorb, cover corner lean & firing recoil kickback
	if _skeleton == null:
		return
	var h_spd := Vector2(velocity.x, velocity.z).length()
	var pitch_rad := clampf(_aim_pitch, -0.72, 0.62)
	var total_pitch := -pitch_rad - _upper_recoil + _gta_lean + _landing_absorb * 0.24
	var cover_roll := _gta_bank

	# Subtle GTA idle breathing & relaxed weight-shift when standing still
	if h_spd < 0.35 and not is_aiming_ads and not is_in_cover:
		total_pitch += sin(_gta_time * 2.1) * 0.028
		cover_roll += sin(_gta_time * 1.15) * 0.032

	# Natural GTA over-the-shoulder Head-Look toward camera direction!
	var head_look_yaw := clampf(wrapf(_aim_yaw - rotation.y, -PI, PI), -0.62, 0.62)
	if is_in_cover:
		if is_peeking_cover and cover_type == "high":
			cover_roll = -0.32 * _cover_peek_side
		elif not is_peeking_cover:
			total_pitch = 0.24
			cover_roll = 0.0

	var weights := [
		["Spine_9", 0.22, 0.45, 0.0],
		["Chest_8", 0.38, 0.55, 0.12],
		["Neck_7",  0.20, 0.0,  0.42],
		["Head_6",  0.20, 0.0,  0.46],
	]
	for w in weights:
		var bidx := _resolve_bone_idx(String(w[0]))
		if bidx >= 0 and (_gore == null or not _gore.severed_bone_indices.has(bidx)):
			var cur_q := _skeleton.get_bone_pose_rotation(bidx)
			var add_q := Quaternion.from_euler(Vector3(total_pitch * float(w[1]), head_look_yaw * float(w[3]), cover_roll * float(w[2])))
			_skeleton.set_bone_pose_rotation(bidx, cur_q * add_q)

	# 1. Weapon-Specific Stances + Boxing Punches + Two-Handed Foregrip Pitch Tracking!
	if not is_in_cover or is_peeking_cover:
		if weapon_slot == WeaponSlot.FISTS or WorldSim.is_melee_only():
			# Raised boxing guard + alternating left/right jab-cross punch swing!
			var p_env := sin(clampf(_punch_timer / 0.30, 0.0, 1.0) * PI) if _punch_timer > 0.0 else 0.0
			var l_swing := p_env if _punch_side < 0.0 else 0.0
			var r_swing := p_env if _punch_side > 0.0 else 0.0
			if not _is_mixamo_rig:
				_add_bone_delta("ArmL_2",  Vector3(-0.38 - l_swing * 0.65, 0.15, -0.20))
				_add_bone_delta("ForeL_1", Vector3(0.55 - l_swing * 0.48, 0.0, 0.0))
				_add_bone_delta("ArmR_5",  Vector3(-0.38 - r_swing * 0.65, -0.15, 0.20))
				_add_bone_delta("ForeR_4", Vector3(0.55 - r_swing * 0.48, 0.0, 0.0))
			elif p_env > 0.01:
				_add_bone_delta("ArmL_2", Vector3(-l_swing * 0.55, 0.0, -l_swing * 0.55))
				_add_bone_delta("ArmR_5", Vector3(-r_swing * 0.55, 0.0, r_swing * 0.55))
			if p_env > 0.01:
				_add_bone_delta("Chest_8", Vector3(0.0, -_punch_side * p_env * 0.38, 0.0))
		elif weapon_slot == WeaponSlot.RPG:
			# Over-the-shoulder rocket launcher brace
			_add_bone_delta("ArmR_5", Vector3(-0.42, -0.14, 0.16))
			_add_bone_delta("ArmL_2", Vector3(-0.24, 0.18, -0.12))
		elif weapon_slot == WeaponSlot.FLAMETHROWER or weapon_slot == WeaponSlot.WATERGUN:
			# Heavy hip-braced stance
			_add_bone_delta("ArmR_5", Vector3(0.24, 0.0, 0.08))
			_add_bone_delta("ArmL_2", Vector3(0.22, 0.12, -0.08))
		elif weapon_slot == WeaponSlot.RIFLE or weapon_slot == WeaponSlot.SNIPER:
			# Two-handed left-hand foregrip tracking when aiming up/down or ADS
			var grip_pull := 0.22 if is_aiming_ads else 0.10
			_add_bone_delta("ArmL_2",  Vector3(-pitch_rad * 0.30, grip_pull, -grip_pull * 0.65))
			_add_bone_delta("ForeL_1", Vector3(grip_pull * 0.55, 0.0, 0.0))

		# Live Two-Handed Left-Hand Foregrip Alignment IK (tracks active weapon's 3D foregrip!)
		if _weapon_models != null and weapon_slot != WeaponSlot.FISTS and not WorldSim.is_melee_only() and reload_timer <= 0.0 and _equip_anim_timer <= 0.0 and _grenade_anim_timer <= 0.0:
			var fg_world: Vector3 = _weapon_models.get_foregrip_world_pos(weapon_slot)
			var l_sh_idx := _resolve_bone_idx("ArmL_2")
			if fg_world.is_finite() and l_sh_idx >= 0:
				var l_sh_world: Vector3 = _skeleton.global_transform * _skeleton.get_bone_global_pose(l_sh_idx).origin
				var local_to_fg: Vector3 = global_transform.basis.inverse() * (fg_world - l_sh_world)
				var fg_dist: float = local_to_fg.length()
				if fg_dist > 0.12 and fg_dist < 0.85:
					var fg_dir: Vector3 = local_to_fg / fg_dist
					var ik_pitch := clampf(asin(clampf(fg_dir.y, -0.85, 0.85)) * 0.45, -0.38, 0.38)
					var ik_yaw := clampf(atan2(fg_dir.x, -fg_dir.z) * 0.42, -0.42, 0.48)
					var elbow_bend := clampf((0.62 - fg_dist) * 1.15, 0.0, 0.52)
					_add_bone_delta("ArmL_2", Vector3(-ik_pitch, ik_yaw, -0.10))
					_add_bone_delta("ForeL_1", Vector3(elbow_bend, 0.0, 0.0))

		# Smooth Equip / Draw from Sling Upper-Body Arm Reach!
		if _equip_anim_timer > 0.0:
			var eq_env := pow(clampf(_equip_anim_timer / 0.34, 0.0, 1.0), 1.6)
			_add_bone_delta("Chest_8", Vector3(0.08 * eq_env, -0.22 * eq_env, 0.0))
			_add_bone_delta("ArmR_5",  Vector3(0.72 * eq_env, -0.35 * eq_env, 0.28 * eq_env))
			_add_bone_delta("ForeR_4", Vector3(0.65 * eq_env, 0.0, 0.0))
			_add_bone_delta("ArmL_2",  Vector3(0.42 * eq_env, 0.20 * eq_env, -0.18 * eq_env))

		# Sniper Rifle Bolt-Action Cycling Right-Hand Pull!
		if _bolt_cycle_timer > 0.0 and weapon_slot == WeaponSlot.SNIPER and reload_timer <= 0.0:
			var bp := 1.0 - clampf(_bolt_cycle_timer / 0.72, 0.0, 1.0)
			var cycle_env := sin(clampf((bp - 0.12) / 0.68, 0.0, 1.0) * PI)
			var back_pull := sin(clampf((bp - 0.18) / 0.48, 0.0, 1.0) * PI)
			_add_bone_delta("ArmR_5",  Vector3(-0.34 * cycle_env + 0.22 * back_pull, -0.26 * cycle_env, 0.38 * cycle_env))
			_add_bone_delta("ForeR_4", Vector3(0.52 * cycle_env + 0.36 * back_pull, 0.0, 0.0))
			_add_bone_delta("Chest_8", Vector3(0.0, -0.10 * cycle_env, 0.06 * cycle_env))

	# 2. Live Directional Bullet Hit-Flinch layered cleanly over current pose!
	if _flinch_timer > 0.0:
		var f_env := sin(clampf(_flinch_timer / maxf(0.01, _flinch_duration), 0.0, 1.0) * PI)
		_add_bone_delta(_flinch_bone, _flinch_rot * f_env)

	# 3. Interactive World & Combat Action Animations (Grenade Wind-Up, Barrier Vault, Door-Push, Shockwave Stumble!)
	if _grenade_anim_timer > 0.0:
		var gp := 1.0 - clampf(_grenade_anim_timer / 0.44, 0.0, 1.0)
		if gp < 0.42:
			var w := sin((gp / 0.42) * PI * 0.5)
			_add_bone_delta("Chest_8", Vector3(-0.18 * w, -0.52 * w, 0.0))
			_add_bone_delta("ArmR_5",  Vector3(-1.35 * w, -0.35 * w, 0.35 * w))
			_add_bone_delta("ForeR_4", Vector3(0.85 * w, 0.0, 0.0))
		else:
			var f := sin(((gp - 0.42) / 0.58) * PI)
			_add_bone_delta("Chest_8", Vector3(0.24 * f, 0.58 * f, 0.0))
			_add_bone_delta("ArmR_5",  Vector3(0.55 * f, 0.35 * f, -0.25 * f))
	if _vault_anim_timer > 0.0:
		var vp := sin(clampf(_vault_anim_timer / 0.44, 0.0, 1.0) * PI)
		_add_bone_delta("Spine_9",   Vector3(0.32 * vp, 0.0, 0.0))
		_add_bone_delta("ArmL_2",    Vector3(-0.78 * vp, 0.20 * vp, -0.15 * vp))
		_add_bone_delta("ThighL_12", Vector3(-0.72 * vp, 0.0, 0.0))
		_add_bone_delta("ShinL_11",  Vector3(1.15 * vp, 0.0, 0.0))
		_add_bone_delta("ThighR_15", Vector3(-0.58 * vp, 0.0, 0.0))
		_add_bone_delta("ShinR_14",  Vector3(0.95 * vp, 0.0, 0.0))
	if _door_push_timer > 0.0:
		var dp := sin(clampf(_door_push_timer / 0.34, 0.0, 1.0) * PI)
		_add_bone_delta("Chest_8", Vector3(0.14 * dp, -0.24 * dp, 0.0))
		_add_bone_delta("ArmR_5",  Vector3(-0.88 * dp, 0.15 * dp, 0.0))
		_add_bone_delta("ForeR_4", Vector3(-0.35 * dp, 0.0, 0.0))
	if _stumble_timer > 0.0:
		var st := clampf(_stumble_timer / 0.58, 0.0, 1.0)
		var osc := sin((1.0 - st) * 14.0) * st
		_add_bone_delta("Spine_9", Vector3(-0.26 * st, osc * 0.25, _stumble_dir * 0.28 * st))
		_add_bone_delta("Chest_8", Vector3(-0.22 * st, -osc * 0.30, _stumble_dir * 0.22 * st))
		_add_bone_delta("ArmL_2",  Vector3(-0.65 * st + osc * 0.45, 0.0, -0.55 * st))
		_add_bone_delta("ArmR_5",  Vector3(-0.65 * st - osc * 0.45, 0.0, 0.55 * st))

	# 4. Per-Foot Ground IK knee flexion on curbs, stairs & rubble slabs!
	if _foot_l_lift > 0.02:
		_add_bone_delta("ThighL_12", Vector3(-_foot_l_lift * 1.45, 0.0, 0.0))
		_add_bone_delta("ShinL_11",  Vector3(_foot_l_lift * 2.35, 0.0, 0.0))
	if _foot_r_lift > 0.02:
		_add_bone_delta("ThighR_15", Vector3(-_foot_r_lift * 1.45, 0.0, 0.0))
		_add_bone_delta("ShinR_14",  Vector3(_foot_r_lift * 2.35, 0.0, 0.0))

	# 5. Wounded <30% HP Limp, Hunched Torso & Rib/Chest-Clutch!
	if hp > 0.0 and hp < max_hp * 0.30 and not is_in_cover:
		var wound_ratio := clampf(1.0 - (hp / (max_hp * 0.30)), 0.35, 1.0)
		var limp_bob := maxf(0.0, sin(_limp_phase)) if h_spd > 0.4 else 0.0
		var heave := sin(_gta_time * 4.8) * 0.045 * wound_ratio
		_add_bone_delta("Spine_9", Vector3(0.18 * wound_ratio + limp_bob * 0.12, 0.0, 0.14 * wound_ratio + limp_bob * 0.10))
		_add_bone_delta("Chest_8", Vector3(0.14 * wound_ratio + heave, -0.08 * wound_ratio, 0.10 * wound_ratio))
		# Clutch injured ribs/chest with left hand when unarmed or not actively ADS aiming!
		if (weapon_slot == WeaponSlot.FISTS or not is_aiming_ads) and reload_timer <= 0.0 and _equip_anim_timer <= 0.0 and _grenade_anim_timer <= 0.0:
			_add_bone_delta("ArmL_2",  Vector3(0.42 * wound_ratio, 0.55 * wound_ratio, -0.24 * wound_ratio))
			_add_bone_delta("ForeL_1", Vector3(0.85 * wound_ratio, 0.0, 0.0))
		if limp_bob > 0.05:
			_add_bone_delta("ThighR_15", Vector3(0.18 * limp_bob, 0.0, 0.0))
			_add_bone_delta("ShinR_14",  Vector3(0.28 * limp_bob, 0.0, 0.0))

func _update_per_foot_ground_ik(delta: float) -> void:
	# Independent dual-foot raycast Ground IK (run for player + nearby AI only to save physics raycasts!)
	var h_spd := Vector2(velocity.x, velocity.z).length()
	if not is_on_floor() or slide_timer > 0.0 or h_spd > 4.2 or _skeleton == null:
		_hip_ik_drop = lerpf(_hip_ik_drop, 0.0, clampf(delta * 10.0, 0.0, 1.0))
		_foot_l_lift = lerpf(_foot_l_lift, 0.0, clampf(delta * 12.0, 0.0, 1.0))
		_foot_r_lift = lerpf(_foot_r_lift, 0.0, clampf(delta * 12.0, 0.0, 1.0))
		return
	if not is_player:
		var cam := get_viewport().get_camera_3d()
		if cam == null or cam.global_position.distance_squared_to(global_position) > 900.0:
			return
	var l_idx := _resolve_bone_idx("FootL_10")
	var r_idx := _resolve_bone_idx("FootR_13")
	if l_idx < 0 or r_idx < 0:
		return
	var space := get_world_3d().direct_space_state
	var l_pos := _skeleton.global_transform * _skeleton.get_bone_global_pose(l_idx).origin
	var r_pos := _skeleton.global_transform * _skeleton.get_bone_global_pose(r_idx).origin
	var ql := PhysicsRayQueryParameters3D.create(Vector3(l_pos.x, global_position.y + 0.55, l_pos.z), Vector3(l_pos.x, global_position.y - 0.45, l_pos.z))
	ql.collision_mask = 1
	ql.exclude = [self]
	var qr := PhysicsRayQueryParameters3D.create(Vector3(r_pos.x, global_position.y + 0.55, r_pos.z), Vector3(r_pos.x, global_position.y - 0.45, r_pos.z))
	qr.collision_mask = 1
	qr.exclude = [self]
	var hl := space.intersect_ray(ql)
	var hr := space.intersect_ray(qr)
	var dl := clampf(float(hl.position.y) - global_position.y, -0.26, 0.34) if hl else 0.0
	var dr := clampf(float(hr.position.y) - global_position.y, -0.26, 0.34) if hr else 0.0
	var min_d := minf(dl, dr)
	var target_drop := clampf(min_d, -0.24, 0.0)
	var target_l := clampf(dl - target_drop, 0.0, 0.34)
	var target_r := clampf(dr - target_drop, 0.0, 0.34)
	_hip_ik_drop = lerpf(_hip_ik_drop, target_drop, clampf(delta * 12.0, 0.0, 1.0))
	_foot_l_lift = lerpf(_foot_l_lift, target_l, clampf(delta * 14.0, 0.0, 1.0))
	_foot_r_lift = lerpf(_foot_r_lift, target_r, clampf(delta * 14.0, 0.0, 1.0))

func _add_bone_delta(bname: String, delta_euler: Vector3) -> void:
	if _skeleton == null:
		return
	var bidx := _resolve_bone_idx(bname)
	if bidx >= 0 and (_gore == null or not _gore.severed_bone_indices.has(bidx)):
		var cur_q := _skeleton.get_bone_pose_rotation(bidx)
		_skeleton.set_bone_pose_rotation(bidx, cur_q * Quaternion.from_euler(delta_euler))

func _update_mocap_animation(cmd: InputCommand) -> void:
	if _anim_player == null:
		return
	if is_ko:
		return
	if _is_mixamo_rig and _mixamo_anim_cache.is_empty():
		return
	if not is_on_floor():
		_set_anim_tree_active(false)
		_play_anim("pistol_jump", 0.12, true)
		return

	var horiz := Vector3(velocity.x, 0.0, velocity.z)
	var spd := horiz.length()

	# Continuous 360-degree AnimationTree BlendSpace2D + Upper-Body Aim/Reload Mask + Crouch Blend!
	if _anim_tree != null:
		_set_anim_tree_active(true)
		var local_v := global_transform.basis.inverse() * horiz
		var norm_spd := clampf(spd / maxf(1.0, walk_speed), 0.0, 1.0)
		var target_vec := Vector2.ZERO
		if spd > 0.20:
			var dir2 := Vector2(local_v.x, -local_v.z).normalized()
			target_vec = dir2 * norm_spd
		_loco_blend_vec = _loco_blend_vec.lerp(target_vec, 0.22)
		_anim_tree.set("parameters/loco/blend_position", _loco_blend_vec)
		_anim_tree.set("parameters/loco_scale/scale", clampf(spd / 4.4, 0.72, 1.38) if spd > 0.35 else 1.0)
		var want_upper := 0.78 if (cmd.secondary_held or reload_timer > 0.0) else 0.0
		_upper_aim_blend = lerpf(_upper_aim_blend, want_upper, 0.20)
		_anim_tree.set("parameters/upper_blend/blend_amount", _upper_aim_blend)
		var want_crouch := 1.0 if (cmd.crouch or slide_timer > 0.0) else 0.0
		_crouch_blend = lerpf(_crouch_blend, want_crouch, 0.20)
		_anim_tree.set("parameters/crouch_blend/blend_amount", _crouch_blend)
		return
	if spd < 0.45:
		if reload_timer > 0.0:
			var reload_clip := _find_exact_anim("reload")
			if reload_clip != "":
				_play_anim(reload_clip, 0.12, false, 1.0)
			elif cmd.crouch:
				_play_anim("rifle_idle_crouching", 0.16, true)
			else:
				_play_anim("rifle_idle_aiming", 0.14, true)
		elif cmd.crouch:
			_play_anim("rifle_idle_crouching", 0.18, true)
		elif cmd.secondary_held:
			_play_anim("rifle_idle_aiming", 0.16, true)
		else:
			_play_anim("rifle_idle", 0.20, true)
		return

	# Convert world velocity to local character space for 8-way directional mocap clips
	var local_v := global_transform.basis.inverse() * horiz
	var fwd := -local_v.z
	var right := local_v.x
	var clip := "rifle_run_forward"
	if fwd >= 0.35:
		if right > 0.35:
			clip = "rifle_run_forward_right"
		elif right < -0.35:
			clip = "rifle_run_forward_left"
		else:
			clip = "rifle_run_forward"
	elif fwd <= -0.35:
		if right > 0.35:
			clip = "rifle_run_backward_right"
		elif right < -0.35:
			clip = "rifle_run_backward_left"
		else:
			clip = "rifle_run_backward"
	else:
		clip = "rifle_run_right" if right >= 0.0 else "rifle_run_left"

	_play_anim(clip, 0.24, true, clampf(spd / 4.6, 0.68, 1.38))

func _play_anim(clip_name: String, blend: float = 0.16, loop: bool = true, speed_scale: float = 1.0) -> void:
	if _anim_player == null:
		return
	var matched := _resolve_anim_name(clip_name)
	if matched == "":
		return
	var anim := _anim_player.get_animation(matched)
	if anim != null:
		anim.loop_mode = Animation.LOOP_LINEAR if loop else Animation.LOOP_NONE
	_anim_player.speed_scale = speed_scale
	if _current_anim != matched:
		_current_anim = matched
		_anim_player.play(matched, blend)

func _find_exact_anim(keyword: String) -> String:
	if _anim_player == null:
		return ""
	var lower := keyword.to_lower()
	for a in _anim_player.get_animation_list():
		if a.to_lower().contains(lower):
			return a
	return ""

func _resolve_anim_name(target: String) -> String:
	if _anim_player.has_animation(target):
		return target
	var lower := target.to_lower()
	for a in _anim_player.get_animation_list():
		if a.to_lower().contains(lower):
			return a
	var all_anims := _anim_player.get_animation_list()
	return all_anims[0] if all_anims.size() > 0 else ""

func _strip_horizontal_root_motion(ap: AnimationPlayer) -> void:
	if ap == null:
		return
	# Convert baked root-motion mocap clips (e.g. Hips_16 sliding 2.35m in Z) into clean in-place clips
	# by zeroing horizontal X/Z hip translation while preserving vertical Y stride bob.
	for lib_name in ap.get_animation_library_list():
		var lib := ap.get_animation_library(lib_name)
		if lib == null:
			continue
		var new_lib := AnimationLibrary.new()
		for anim_name in lib.get_animation_list():
			var src_anim := lib.get_animation(anim_name)
			if src_anim == null:
				continue
			var anim: Animation = src_anim.duplicate()
			# Preserve natural backward stagger root motion on death animations!
			if not anim_name.to_lower().contains("death"):
				for t in range(anim.get_track_count()):
					if anim.track_get_type(t) != Animation.TYPE_POSITION_3D:
						continue
					var path_str := String(anim.track_get_path(t))
					if path_str.to_lower().contains("hips"):
						var key_count := anim.track_get_key_count(t)
						for k in range(key_count):
							var pos: Vector3 = anim.track_get_key_value(t, k)
							anim.track_set_key_value(t, k, Vector3(0.0, pos.y, 0.0))
			new_lib.add_animation(anim_name, anim)
		ap.remove_animation_library(lib_name)
		ap.add_animation_library(lib_name, new_lib)

func _find_animation_player(node: Node) -> AnimationPlayer:
	if node is AnimationPlayer:
		return node
	for child in node.get_children():
		var found := _find_animation_player(child)
		if found != null:
			return found
	return null

func _find_skeleton(node: Node) -> Skeleton3D:
	if node is Skeleton3D:
		return node
	for child in node.get_children():
		var found := _find_skeleton(child)
		if found != null:
			return found
	return null

func _collect_meshes(node: Node) -> void:
	if node is MeshInstance3D:
		var mi := node as MeshInstance3D
		_meshes.append(mi)
		# Fix GLB KHR_materials_specular chrome look: clamp to realistic matte tactical fabric & skin
		if mi.mesh != null:
			for s in range(mi.mesh.get_surface_count()):
				var base_mat := mi.get_active_material(s)
				if base_mat is StandardMaterial3D:
					var m: StandardMaterial3D = base_mat.duplicate()
					m.metallic = minf(m.metallic, 0.12)
					m.roughness = maxf(m.roughness, 0.74)
					mi.set_surface_override_material(s, m)
					_surface_mats.append({ "mat": m, "base_col": m.albedo_color })
	for child in node.get_children():
		_collect_meshes(child)

func _setup_team_ring() -> void:
	_team_ring = MeshInstance3D.new()
	var tm := TorusMesh.new()
	tm.inner_radius = 0.42
	tm.outer_radius = 0.56
	tm.rings = 16
	tm.ring_segments = 8
	_team_ring.mesh = tm
	_team_ring.position = Vector3(0.0, 0.06, 0.0)
	_team_ring.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	var mat := StandardMaterial3D.new()
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mat.albedo_color = Color(0.95, 0.18, 0.16) if team_id == 1 else Color(0.16, 0.68, 1.0)
	_team_ring.material_override = mat
	_team_ring.visible = false
	add_child(_team_ring)

func _on_world_mode_changed(_new_mode: int) -> void:
	refresh_team_visuals()
	# When entering 5v5 TDM, deploy Blue Squad to West Base & Red Squad to East Base facing each other!
	if WorldSim.is_tdm() and not is_ko:
		var sp := WorldSim.pick_respawn_point(self)
		global_position = sp
		velocity = Vector3.ZERO
		spawn_protection = 3.0
		_aim_yaw = -PI * 0.25 if team_id == 0 else PI * 0.75
		rotation.y = _aim_yaw

func refresh_team_visuals() -> void:
	var in_tdm := WorldSim.is_tdm()
	if _team_ring != null:
		_team_ring.visible = in_tdm and not is_player and not is_ko
	for entry in _surface_mats:
		var m: StandardMaterial3D = entry["mat"]
		var base_c: Color = entry["base_col"]
		if not in_tdm or is_player:
			m.albedo_color = base_c
		elif team_id == 1:
			# Distinct crimson-red tactical enemy uniform in Team Deathmatch!
			m.albedo_color = Color(
				minf(1.0, base_c.r * 1.45 + 0.34),
				base_c.g * 0.30,
				base_c.b * 0.28,
				base_c.a
			)
		else:
			# Subtle cool blue-tinted ally uniform so teammates stand out clearly!
			m.albedo_color = Color(
				base_c.r * 0.55,
				base_c.g * 0.85,
				minf(1.0, base_c.b * 1.35 + 0.22),
				base_c.a
			)

func _update_hit_flash() -> void:
	var flash := hit_flash_timer > 0.0 and not is_ko
	for m in _meshes:
		if not is_instance_valid(m):
			continue
		m.material_overlay = _hit_flash_mat if flash else null
