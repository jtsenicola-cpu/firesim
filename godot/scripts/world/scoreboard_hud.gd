extends Control
## Hold-[TAB] 5v5 Tactical Scoreboard & First-to-30 Victory / Defeat Screen.

var _panel: PanelContainer = null
var _title_lbl: Label = null
var _blue_lbl: Label = null
var _red_lbl: Label = null
var _footer_lbl: Label = null
var _accum: float = 0.0

func _ready() -> void:
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	set_anchors_preset(Control.PRESET_FULL_RECT)

	_panel = PanelContainer.new()
	_panel.set_anchors_preset(Control.PRESET_CENTER)
	_panel.offset_left = -380.0
	_panel.offset_right = 380.0
	_panel.offset_top = -185.0
	_panel.offset_bottom = 185.0
	var sb := StyleBoxFlat.new()
	sb.bg_color = Color(0.05, 0.08, 0.12, 0.88)
	sb.border_color = Color(0.32, 0.46, 0.62, 0.85)
	sb.set_border_width_all(2)
	sb.set_corner_radius_all(12)
	sb.content_margin_left = 22.0
	sb.content_margin_right = 22.0
	sb.content_margin_top = 18.0
	sb.content_margin_bottom = 18.0
	_panel.add_theme_stylebox_override("panel", sb)
	add_child(_panel)

	var vbox := VBoxContainer.new()
	vbox.add_theme_constant_override("separation", 12)
	_panel.add_child(vbox)

	_title_lbl = Label.new()
	_title_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_title_lbl.add_theme_font_size_override("font_size", 24)
	vbox.add_child(_title_lbl)

	var hbox := HBoxContainer.new()
	hbox.add_theme_constant_override("separation", 28)
	vbox.add_child(hbox)

	_blue_lbl = Label.new()
	_blue_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_blue_lbl.add_theme_font_size_override("font_size", 15)
	_blue_lbl.add_theme_color_override("font_color", Color(0.55, 0.84, 1.0))
	hbox.add_child(_blue_lbl)

	_red_lbl = Label.new()
	_red_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_red_lbl.add_theme_font_size_override("font_size", 15)
	_red_lbl.add_theme_color_override("font_color", Color(1.0, 0.56, 0.54))
	hbox.add_child(_red_lbl)

	_footer_lbl = Label.new()
	_footer_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_footer_lbl.add_theme_font_size_override("font_size", 14)
	_footer_lbl.add_theme_color_override("font_color", Color(0.95, 0.82, 0.34))
	vbox.add_child(_footer_lbl)

	_panel.visible = false

func _process(delta: float) -> void:
	var show_board := WorldSim.match_over or Input.is_key_pressed(KEY_TAB)
	_panel.visible = show_board
	if not show_board:
		return
	_accum += delta
	if _accum < 0.15 and not WorldSim.match_over:
		return
	_accum = 0.0
	_refresh_text()

func _refresh_text() -> void:
	var b_score: int = int(WorldSim.team_scores.get(0, 0))
	var r_score: int = int(WorldSim.team_scores.get(1, 0))
	if WorldSim.match_over:
		if WorldSim.winner_team == 0:
			_title_lbl.text = "BLUE SQUAD VICTORY!  (%d - %d)" % [b_score, r_score]
			_title_lbl.add_theme_color_override("font_color", Color(0.32, 0.78, 1.0))
		else:
			_title_lbl.text = "RED SQUAD VICTORY!  (%d - %d)" % [r_score, b_score]
			_title_lbl.add_theme_color_override("font_color", Color(1.0, 0.34, 0.30))
		_footer_lbl.text = "Press [R] to start a fresh 5v5 Round!"
	else:
		_title_lbl.text = "%s   |   BLUE %d  -  %d RED   (First to %d)" % [WorldSim.get_mode_label(), b_score, r_score, WorldSim.tdm_kill_limit]
		_title_lbl.add_theme_color_override("font_color", Color(0.96, 0.96, 0.98))
		_footer_lbl.text = "Hold [TAB] Scoreboard  |  [R] Reload Weapon  |  [M] Switch Mode"

	var blue_lines: Array[String] = ["BLUE SQUAD   (K / D)", "──────────────────────────"]
	var red_lines: Array[String] = ["RED SQUAD    (K / D)", "──────────────────────────"]
	for f in WorldSim.fighters:
		if not is_instance_valid(f):
			continue
		var fname: String = String(f.fighter_name)
		var role: String = String(f.ai_role).to_upper()
		var k: int = int(WorldSim.scores.get(fname, 0))
		var d: int = int(WorldSim.deaths.get(fname, 0))
		var row := "%-15s [%-11s]  %2d / %2d" % [fname.substr(0, 15), role.substr(0, 11), k, d]
		if int(f.team_id) == 0:
			blue_lines.append(row)
		else:
			red_lines.append(row)
	_blue_lbl.text = "\n".join(blue_lines)
	_red_lbl.text = "\n".join(red_lines)
