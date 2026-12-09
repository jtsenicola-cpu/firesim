class_name InputCommand
extends RefCounted
## Plain data input packet shared by single-player, AI, and future multiplayer RPCs.
## In single-player this is passed directly to FighterController.apply_command().
## In multiplayer, clients serialize this dict over @rpc("any_peer") to the server.

var move_dir: Vector2 = Vector2.ZERO
var aim_yaw: float = 0.0
var aim_pitch: float = 0.0
var sprint: bool = false
var crouch: bool = false
var jump_pressed: bool = false
var primary_pressed: bool = false
var primary_held: bool = false
var secondary_held: bool = false
var interact_pressed: bool = false
var grenade_pressed: bool = false
var grapple_pressed: bool = false
var weapon_slot: int = -1 ## -1 = no change, 0 = Fists, 1 = Rifle, 2 = RPG, 3 = Water, 4 = Flamer, 5 = Gravity Gun

func to_dict() -> Dictionary:
	return {
		"mx": move_dir.x,
		"my": move_dir.y,
		"yaw": aim_yaw,
		"pitch": aim_pitch,
		"sprint": sprint,
		"crouch": crouch,
		"jump": jump_pressed,
		"fire": primary_pressed,
		"aim": secondary_held,
		"use": interact_pressed,
	}

static func from_dict(d: Dictionary) -> InputCommand:
	var cmd := InputCommand.new()
	cmd.move_dir = Vector2(float(d.get("mx", 0.0)), float(d.get("my", 0.0)))
	cmd.aim_yaw = float(d.get("yaw", 0.0))
	cmd.aim_pitch = float(d.get("pitch", 0.0))
	cmd.sprint = bool(d.get("sprint", false))
	cmd.crouch = bool(d.get("crouch", false))
	cmd.jump_pressed = bool(d.get("jump", false))
	cmd.primary_pressed = bool(d.get("fire", false))
	cmd.secondary_held = bool(d.get("aim", false))
	cmd.interact_pressed = bool(d.get("use", false))
	return cmd
