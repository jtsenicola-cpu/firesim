extends Control
## Crisp AAA tactical crosshair with:
## - Dynamic 4-tick reticle that turns red & tightens when hovering over an enemy or Red LPG Tank
## - Expanding gold 'X' hitmarker on hit, bold crimson 'X' on elimination

var hovering_enemy: bool = false
var is_aiming: bool = false
var is_sniper_scope: bool = false
var _hit_timer: float = 0.0
var _hit_duration: float = 0.20
var _hit_was_kill: bool = false
var _hit_was_headshot: bool = false
var _score_pops: Array[Dictionary] = []
var _damage_vignette: float = 0.0
var _concussion_flash: float = 0.0
var _dir_angle: float = 0.0
var _dir_timer: float = 0.0
var _callout_text: String = ""
var _callout_color: Color = Color(1.0, 0.86, 0.22)
var _callout_timer: float = 0.0
var _callout_duration: float = 1.65
var _spread: float = 10.0

func _ready() -> void:
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	set_anchors_preset(Control.PRESET_FULL_RECT)

func trigger_hitmarker(was_kill: bool, is_headshot: bool = false) -> void:
	_hit_was_kill = was_kill
	_hit_was_headshot = is_headshot
	_hit_duration = 0.32 if was_kill else (0.22 if is_headshot else 0.16)
	_hit_timer = _hit_duration
	if was_kill:
		# Stack existing popups slightly upward so multi-kills remain crisp & readable
		for p in _score_pops:
			p["y_off"] = float(p["y_off"]) + 20.0
		var label_txt: String = "+150  HEADSHOT" if is_headshot else "+100  ELIMINATION"
		var label_col: Color = Color(1.0, 0.84, 0.20) if is_headshot else Color(1.0, 0.95, 0.72)
		_score_pops.append({
			"text": label_txt,
			"col": label_col,
			"timer": 1.15,
			"duration": 1.15,
			"y_off": 0.0
		})
		while _score_pops.size() > 4:
			_score_pops.pop_front()
	queue_redraw()

func trigger_damage_vignette(strength: float = 0.75) -> void:
	_damage_vignette = clampf(maxf(_damage_vignette, strength), 0.0, 1.0)
	queue_redraw()

func trigger_shell_shock_flash(strength: float = 0.75) -> void:
	_concussion_flash = clampf(maxf(_concussion_flash, strength), 0.0, 1.0)
	queue_redraw()

func trigger_directional_damage(rel_angle_rad: float) -> void:
	_dir_angle = rel_angle_rad
	_dir_timer = 0.95
	queue_redraw()

func trigger_callout(text: String, col: Color = Color(1.0, 0.86, 0.22)) -> void:
	_callout_text = text
	_callout_color = col
	_callout_duration = 1.65
	_callout_timer = _callout_duration
	queue_redraw()

func set_aim_state(enemy_under_reticle: bool, aiming_ads: bool, sniper_scope: bool = false) -> void:
	var changed := (enemy_under_reticle != hovering_enemy) or (aiming_ads != is_aiming) or (sniper_scope != is_sniper_scope)
	hovering_enemy = enemy_under_reticle
	is_aiming = aiming_ads
	is_sniper_scope = sniper_scope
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
	if _concussion_flash > 0.0:
		_concussion_flash = maxf(0.0, _concussion_flash - delta * 0.85)
		queue_redraw()
	if _dir_timer > 0.0:
		_dir_timer = maxf(0.0, _dir_timer - delta)
		queue_redraw()
	if _callout_timer > 0.0:
		_callout_timer = maxf(0.0, _callout_timer - delta)
		queue_redraw()
	if not _score_pops.is_empty():
		for i in range(_score_pops.size() - 1, -1, -1):
			_score_pops[i]["timer"] = float(_score_pops[i]["timer"]) - delta
			if float(_score_pops[i]["timer"]) <= 0.0:
				_score_pops.remove_at(i)
		queue_redraw()

func _draw() -> void:
	var vp := get_viewport_rect().size
	var c := vp * 0.5
	# Translucent warm-white concussion flash during nearby explosion shell-shock!
	if _concussion_flash > 0.01:
		draw_rect(Rect2(Vector2.ZERO, vp), Color(1.0, 0.96, 0.88, _concussion_flash * 0.34), true)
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

	# Full-screen Black-Masked Optical Sniper Scope Overlay when aiming [7] Sniper Rifle!
	if is_sniper_scope and is_aiming:
		var r := minf(vp.x, vp.y) * 0.42
		var mask_col := Color(0.02, 0.02, 0.03, 0.94)
		# Dark outer mask rectangles framing the circular scope aperture
		draw_rect(Rect2(0.0, 0.0, c.x - r, vp.y), mask_col, true)
		draw_rect(Rect2(c.x + r, 0.0, vp.x - (c.x + r), vp.y), mask_col, true)
		draw_rect(Rect2(c.x - r, 0.0, r * 2.0, c.y - r), mask_col, true)
		draw_rect(Rect2(c.x - r, c.y + r, r * 2.0, vp.y - (c.y + r)), mask_col, true)
		# Thick outer circular lens bevel
		draw_arc(c, r + 48.0, 0.0, TAU, 64, mask_col, 98.0, true)
		draw_arc(c, r, 0.0, TAU, 64, Color(0.06, 0.08, 0.10, 0.98), 5.0, true)
		# Fine mil-dot optical crosshairs + rangefinder stadia ticks
		var line_col := Color(0.05, 0.06, 0.07, 0.88)
		draw_line(Vector2(c.x - r, c.y), Vector2(c.x + r, c.y), line_col, 1.5, true)
		draw_line(Vector2(c.x, c.y - r), Vector2(c.x, c.y + r), line_col, 1.5, true)
		for ti in range(-4, 5):
			if ti == 0:
				continue
			var off := float(ti) * (r * 0.16)
			draw_line(Vector2(c.x + off, c.y - 5.0), Vector2(c.x + off, c.y + 5.0), line_col, 1.4, true)
			draw_line(Vector2(c.x - 5.0, c.y + off), Vector2(c.x + 5.0, c.y + off), line_col, 1.4, true)
		draw_circle(c, 2.6, Color(1.0, 0.22, 0.18, 0.95) if hovering_enemy else Color(0.15, 0.95, 0.45, 0.95))
	else:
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

	# Crisp CoD-style animated 'X' hitmarker (white body, double-line gold headshot, bold crimson kill)
	if _hit_timer > 0.0:
		var t := clampf(_hit_timer / _hit_duration, 0.0, 1.0)
		var prog := 1.0 - t
		var punch := sin(minf(prog * 4.5, 1.0) * PI * 0.5)
		var hm_col: Color
		if _hit_was_kill:
			hm_col = Color(1.0, 0.16, 0.14, t)
		elif _hit_was_headshot:
			hm_col = Color(1.0, 0.84, 0.16, t)
		else:
			hm_col = Color(1.0, 0.98, 0.92, t)
		var inner := (6.5 if _hit_was_kill else 5.5) + punch * 3.5
		var outer := (21.0 if _hit_was_kill else (16.5 if _hit_was_headshot else 14.0)) + punch * 5.0
		var width := 3.4 if _hit_was_kill else (2.7 if _hit_was_headshot else 2.2)
		for diag in [Vector2(1, 1), Vector2(-1, 1), Vector2(1, -1), Vector2(-1, -1)]:
			var dn: Vector2 = diag.normalized()
			draw_line(c + dn * inner, c + dn * outer, Color(0, 0, 0, t * 0.72), width + 2.0, true)
			draw_line(c + dn * inner, c + dn * outer, hm_col, width, true)
			# Signature CoD double-line outer chevron on Headshot (and Headshot Kill)!
			if _hit_was_headshot:
				var hs_in := outer + 3.2
				var hs_out := outer + 8.5
				var hs_col := Color(1.0, 0.86, 0.22, t)
				draw_line(c + dn * hs_in, c + dn * hs_out, Color(0, 0, 0, t * 0.72), width + 1.6, true)
				draw_line(c + dn * hs_in, c + dn * hs_out, hs_col, width * 0.88, true)

	# CoD floating "+100 ELIMINATION" / "+150 HEADSHOT" score popups beside crosshair
	if not _score_pops.is_empty():
		var font := ThemeDB.fallback_font
		for p in _score_pops:
			var pt: float = float(p["timer"])
			var pd: float = float(p["duration"])
			var alpha: float = clampf(pt / 0.35, 0.0, 1.0)
			var rise: float = (1.0 - clampf(pt / pd, 0.0, 1.0)) * 22.0 + float(p["y_off"])
			var txt: String = str(p["text"])
			var col: Color = p["col"] as Color
			var pos := Vector2(c.x + 36.0, c.y - 4.0 - rise)
			draw_string(font, pos + Vector2(1.5, 1.5), txt, HORIZONTAL_ALIGNMENT_LEFT, -1, 15, Color(0.0, 0.0, 0.0, alpha * 0.85))
			draw_string(font, pos, txt, HORIZONTAL_ALIGNMENT_LEFT, -1, 15, Color(col.r, col.g, col.b, alpha))

	# Directional incoming-fire crimson arc indicator (points toward attacker)
	if _dir_timer > 0.0:
		var da := clampf(_dir_timer / 0.95, 0.0, 1.0)
		var arc_center := -PI * 0.5 + _dir_angle
		var half_span := 0.36
		draw_arc(c, 64.0, arc_center - half_span, arc_center + half_span, 18, Color(0.0, 0.0, 0.0, da * 0.55), 8.0, true)
		draw_arc(c, 64.0, arc_center - half_span, arc_center + half_span, 18, Color(1.0, 0.16, 0.14, da * 0.92), 4.5, true)
		var tip := c + Vector2(cos(arc_center), sin(arc_center)) * 74.0
		var left_pt := c + Vector2(cos(arc_center - 0.11), sin(arc_center - 0.11)) * 64.0
		var right_pt := c + Vector2(cos(arc_center + 0.11), sin(arc_center + 0.11)) * 64.0
		draw_colored_polygon(PackedVector2Array([tip, left_pt, right_pt]), Color(1.0, 0.22, 0.18, da * 0.95))

	# Center-screen AAA Killstreak / Headshot callout banner
	if _callout_timer > 0.0 and not _callout_text.is_empty():
		var ca := clampf(_callout_timer / 0.45, 0.0, 1.0)
		var rise := (1.0 - clampf(_callout_timer / _callout_duration, 0.0, 1.0)) * 16.0
		var font := ThemeDB.fallback_font
		var font_size := 24
		var sz := font.get_string_size(_callout_text, HORIZONTAL_ALIGNMENT_CENTER, -1, font_size)
		var pos := Vector2(c.x - sz.x * 0.5, c.y - 76.0 - rise)
		draw_string(font, pos + Vector2(2.0, 2.0), _callout_text, HORIZONTAL_ALIGNMENT_LEFT, -1, font_size, Color(0.0, 0.0, 0.0, ca * 0.85))
		draw_string(font, pos, _callout_text, HORIZONTAL_ALIGNMENT_LEFT, -1, font_size, Color(_callout_color.r, _callout_color.g, _callout_color.b, ca))
