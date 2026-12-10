extends Control
## Crisp AAA tactical crosshair with:
## - Dynamic 4-tick reticle that turns red & tightens when hovering over an enemy or Red LPG Tank
## - Expanding gold 'X' hitmarker on hit, bold crimson 'X' on elimination

var hovering_enemy: bool = false
var is_aiming: bool = false
var _hit_timer: float = 0.0
var _hit_duration: float = 0.20
var _hit_was_kill: bool = false
var _damage_vignette: float = 0.0
var _spread: float = 10.0

func _ready() -> void:
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	set_anchors_preset(Control.PRESET_FULL_RECT)

func trigger_hitmarker(was_kill: bool) -> void:
	_hit_was_kill = was_kill
	_hit_duration = 0.30 if was_kill else 0.18
	_hit_timer = _hit_duration
	queue_redraw()

func trigger_damage_vignette(strength: float = 0.75) -> void:
	_damage_vignette = clampf(maxf(_damage_vignette, strength), 0.0, 1.0)
	queue_redraw()

func set_aim_state(enemy_under_reticle: bool, aiming_ads: bool) -> void:
	var changed := (enemy_under_reticle != hovering_enemy) or (aiming_ads != is_aiming)
	hovering_enemy = enemy_under_reticle
	is_aiming = aiming_ads
	if changed:
		queue_redraw()

func _process(delta: float) -> void:
	var target_spread := 6.0 if is_aiming else (8.0 if hovering_enemy else 12.0)
	if absf(_spread - target_spread) > 0.1:
		_spread = lerpf(_spread, target_spread, clampf(delta * 16.0, 0.0, 1.0))
		queue_redraw()
	if _hit_timer > 0.0:
		_hit_timer = maxf(0.0, _hit_timer - delta)
		queue_redraw()
	if _damage_vignette > 0.0:
		_damage_vignette = maxf(0.0, _damage_vignette - delta * 2.2)
		queue_redraw()

func _draw() -> void:
	var vp := get_viewport_rect().size
	var c := vp * 0.5
	# Translucent crimson edge damage flash vignette!
	if _damage_vignette > 0.01:
		var a := _damage_vignette * 0.42
		var edge := Color(0.88, 0.08, 0.08, a)
		var border := 44.0
		draw_rect(Rect2(0.0, 0.0, vp.x, border), edge, true)
		draw_rect(Rect2(0.0, vp.y - border, vp.x, border), edge, true)
		draw_rect(Rect2(0.0, border, border, vp.y - border * 2.0), edge, true)
		draw_rect(Rect2(vp.x - border, border, border, vp.y - border * 2.0), edge, true)
	var base_col := Color(1.0, 0.26, 0.22, 0.96) if hovering_enemy else Color(1.0, 1.0, 1.0, 0.90)
	var shadow_col := Color(0.0, 0.0, 0.0, 0.65)
	var gap := _spread
	var tick_len := 7.0 if is_aiming else 9.0

	# Center precision dot
	draw_circle(c, 2.4, shadow_col)
	draw_circle(c, 1.6, base_col)

	# 4-tick tactical crosshair with subtle dark outline for visibility against bright sky
	var dirs := [Vector2.UP, Vector2.DOWN, Vector2.LEFT, Vector2.RIGHT]
	for d in dirs:
		var p1: Vector2 = c + d * gap
		var p2: Vector2 = c + d * (gap + tick_len)
		draw_line(p1, p2, shadow_col, 3.6, true)
		draw_line(p1, p2, base_col, 1.8, true)

	# Crisp CoD-style diagonal 'X' hitmarker on hit / kill
	if _hit_timer > 0.0:
		var t := clampf(_hit_timer / _hit_duration, 0.0, 1.0)
		var hm_col := Color(1.0, 0.18, 0.16, t) if _hit_was_kill else Color(1.0, 0.88, 0.22, t)
		var inner := 6.0 + (1.0 - t) * 4.0
		var outer := (18.0 if _hit_was_kill else 14.0) + (1.0 - t) * 5.0
		var width := 3.2 if _hit_was_kill else 2.4
		for diag in [Vector2(1, 1), Vector2(-1, 1), Vector2(1, -1), Vector2(-1, -1)]:
			var dn: Vector2 = diag.normalized()
			draw_line(c + dn * inner, c + dn * outer, Color(0, 0, 0, t * 0.65), width + 1.8, true)
			draw_line(c + dn * inner, c + dn * outer, hm_col, width, true)
