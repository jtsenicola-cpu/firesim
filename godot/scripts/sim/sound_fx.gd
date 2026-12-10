extends Node
## Procedural 3D Spatial Sound Engine ("SoundFX" Autoload).
## Synthesizes crisp 16-bit mono 22050 Hz AudioStreamWAV buffers once at startup (zero external files!)
## and plays them through pooled AudioStreamPlayer3D / 2D UI players for visceral combat & destruction audio.

const SAMPLE_RATE: int = 22050
const POOL_3D_SIZE: int = 24

var _streams: Dictionary = {} ## name -> AudioStreamWAV
var _pool_3d: Array[AudioStreamPlayer3D] = []
var _pool_idx: int = 0
var _ui_player: AudioStreamPlayer = null
var _tinnitus_player: AudioStreamPlayer = null
var _ambient_player: AudioStreamPlayer = null
var _shell_lp_effect: AudioEffectLowPassFilter = null
var _shell_shock_timer: float = 0.0
var _shell_shock_duration: float = 2.4
var _cooldowns: Dictionary = {} ## sound_name -> last_play_msec

func _ready() -> void:
	_build_all_streams()
	_setup_master_acoustics()
	for i in range(POOL_3D_SIZE):
		var p := AudioStreamPlayer3D.new()
		p.max_distance = 165.0
		p.unit_size = 14.0
		p.attenuation_model = AudioStreamPlayer3D.ATTENUATION_INVERSE_DISTANCE
		add_child(p)
		_pool_3d.append(p)
	_ui_player = AudioStreamPlayer.new()
	add_child(_ui_player)
	_tinnitus_player = AudioStreamPlayer.new()
	add_child(_tinnitus_player)
	_ambient_player = AudioStreamPlayer.new()
	_ambient_player.stream = _streams["ambient_barangay"]
	_ambient_player.volume_db = -18.5
	add_child(_ambient_player)
	_ambient_player.play()

func _setup_master_acoustics() -> void:
	# Subtle open-valley outdoor reverb + dynamic shell-shock low-pass filter on Master bus!
	var rev := AudioEffectReverb.new()
	rev.room_size = 0.42
	rev.damping = 0.55
	rev.spread = 0.85
	rev.wet = 0.14
	rev.dry = 0.92
	AudioServer.add_bus_effect(0, rev)

	_shell_lp_effect = AudioEffectLowPassFilter.new()
	_shell_lp_effect.cutoff_hz = 20500.0
	_shell_lp_effect.resonance = 0.55
	AudioServer.add_bus_effect(0, _shell_lp_effect)

func trigger_shell_shock(intensity: float = 0.85) -> void:
	var str_val := clampf(intensity, 0.25, 1.0)
	_shell_shock_duration = lerpf(1.6, 2.8, str_val)
	_shell_shock_timer = maxf(_shell_shock_timer, _shell_shock_duration)
	if _shell_lp_effect != null:
		_shell_lp_effect.cutoff_hz = lerpf(1400.0, 520.0, str_val)
	if _tinnitus_player != null and _streams.has("tinnitus"):
		_tinnitus_player.stop()
		_tinnitus_player.stream = _streams["tinnitus"]
		_tinnitus_player.volume_db = lerpf(-16.0, -7.5, str_val)
		_tinnitus_player.play()

func _process(delta: float) -> void:
	if _shell_shock_timer > 0.0:
		_shell_shock_timer = maxf(0.0, _shell_shock_timer - delta)
		if _shell_lp_effect != null:
			var t := 1.0 - clampf(_shell_shock_timer / maxf(0.1, _shell_shock_duration), 0.0, 1.0)
			# Exponential recovery back to crystal-clear 20.5 kHz audio!
			_shell_lp_effect.cutoff_hz = lerpf(580.0, 20500.0, t * t)

func play_3d(sound_name: String, world_pos: Vector3, volume_db: float = 0.0, pitch_jitter: float = 0.08, min_interval_ms: int = 35) -> void:
	if not _streams.has(sound_name) or _pool_3d.is_empty():
		return
	var now := Time.get_ticks_msec()
	var last := int(_cooldowns.get(sound_name, 0))
	if now - last < min_interval_ms:
		return
	_cooldowns[sound_name] = now

	var p: AudioStreamPlayer3D = _pool_3d[_pool_idx]
	_pool_idx = (_pool_idx + 1) % _pool_3d.size()
	p.stop()
	p.stream = _streams[sound_name]
	p.global_position = world_pos
	p.volume_db = volume_db
	p.pitch_scale = randf_range(1.0 - pitch_jitter, 1.0 + pitch_jitter)
	p.play()

func play_ui(sound_name: String, volume_db: float = -4.0, pitch: float = 1.0) -> void:
	if not _streams.has(sound_name) or _ui_player == null:
		return
	_ui_player.stop()
	_ui_player.stream = _streams[sound_name]
	_ui_player.volume_db = volume_db
	_ui_player.pitch_scale = pitch
	_ui_player.play()

func _make_wav(samples: PackedFloat32Array) -> AudioStreamWAV:
	var wav := AudioStreamWAV.new()
	wav.format = AudioStreamWAV.FORMAT_16_BITS
	wav.mix_rate = SAMPLE_RATE
	wav.stereo = false
	var bytes := PackedByteArray()
	bytes.resize(samples.size() * 2)
	for i in range(samples.size()):
		var s := int(clampf(samples[i], -1.0, 1.0) * 32767.0)
		bytes[i * 2] = s & 0xFF
		bytes[i * 2 + 1] = (s >> 8) & 0xFF
	wav.data = bytes
	return wav

func _build_all_streams() -> void:
	_streams["rifle_shot"] = _synth_rifle()
	_streams["sniper_shot"] = _synth_sniper()
	_streams["rpg_launch"] = _synth_rpg()
	_streams["explosion"] = _synth_explosion()
	_streams["collapse"] = _synth_collapse()
	_streams["glass"] = _synth_glass()
	_streams["melee"] = _synth_melee()
	_streams["water"] = _synth_water()
	_streams["flame"] = _synth_flame()
	_streams["gravity"] = _synth_gravity()
	_streams["door"] = _synth_door()
	_streams["hitmarker"] = _synth_hitmarker(false)
	_streams["kill_chime"] = _synth_hitmarker(true)
	_streams["pickup"] = _synth_pickup()
	_streams["flesh_hit"] = _synth_flesh_hit(false)
	_streams["headshot_hit"] = _synth_flesh_hit(true)
	_streams["reload"] = _synth_reload()
	_streams["footstep"] = _synth_footstep()
	_streams["headshot_bell"] = _synth_headshot_bell()
	_streams["killstreak"] = _synth_killstreak()
	_streams["engine"] = _synth_engine()
	_streams["bullet_crack"] = _synth_bullet_crack()
	_streams["bullet_whiz"] = _synth_bullet_whiz()
	_streams["tinnitus"] = _synth_tinnitus()
	_streams["radio_chirp"] = _synth_radio_chirp()
	_streams["ambient_barangay"] = _synth_ambient_barangay()

func _synth_rifle() -> AudioStreamWAV:
	var n := int(SAMPLE_RATE * 0.16)
	var out := PackedFloat32Array()
	out.resize(n)
	var lp := 0.0
	for i in range(n):
		var t := float(i) / float(SAMPLE_RATE)
		var env := exp(-t * 36.0)
		var crack := randf_range(-1.0, 1.0) * exp(-t * 65.0) * 0.95
		var body := sin(TAU * (175.0 * exp(-t * 14.0)) * t) * exp(-t * 28.0) * 0.75
		var tail := randf_range(-1.0, 1.0) * env * 0.5
		lp = lerpf(lp, tail, 0.25)
		out[i] = clampf(crack + body + lp, -1.0, 1.0) * 0.85
	return _make_wav(out)

func _synth_sniper() -> AudioStreamWAV:
	var n := int(SAMPLE_RATE * 0.48)
	var out := PackedFloat32Array()
	out.resize(n)
	var lp := 0.0
	for i in range(n):
		var t := float(i) / float(SAMPLE_RATE)
		var crack := randf_range(-1.0, 1.0) * exp(-t * 48.0) * 1.1
		var boom := sin(TAU * (120.0 * exp(-t * 8.0) + 38.0) * t) * exp(-t * 10.5) * 0.95
		lp = lerpf(lp, randf_range(-1.0, 1.0), 0.14)
		var echo := lp * exp(-t * 5.2) * 0.65
		out[i] = clampf((crack + boom + echo) * 0.82, -1.0, 1.0)
	return _make_wav(out)

func _synth_rpg() -> AudioStreamWAV:
	var n := int(SAMPLE_RATE * 0.45)
	var out := PackedFloat32Array()
	out.resize(n)
	var lp := 0.0
	for i in range(n):
		var t := float(i) / float(SAMPLE_RATE)
		var thump := sin(TAU * (92.0 * exp(-t * 4.5) + 34.0) * t) * exp(-t * 9.0) * 0.95
		var whoosh_env := smoothstep(0.0, 0.06, t) * exp(-t * 4.8)
		lp = lerpf(lp, randf_range(-1.0, 1.0), 0.16)
		out[i] = clampf(thump + lp * whoosh_env * 0.9, -1.0, 1.0) * 0.9
	return _make_wav(out)

func _synth_explosion() -> AudioStreamWAV:
	var n := int(SAMPLE_RATE * 1.15)
	var out := PackedFloat32Array()
	out.resize(n)
	var lp1 := 0.0
	var lp2 := 0.0
	for i in range(n):
		var t := float(i) / float(SAMPLE_RATE)
		var sub := sin(TAU * (58.0 * exp(-t * 2.8) + 22.0) * t) * exp(-t * 3.2) * 1.0
		var raw := randf_range(-1.0, 1.0)
		lp1 = lerpf(lp1, raw, 0.07)
		lp2 = lerpf(lp2, raw, 0.28)
		var blast := lp2 * exp(-t * 12.0) * 0.85
		var rumble := lp1 * exp(-t * 2.4) * 1.15
		out[i] = clampf((sub + blast + rumble) * 0.72, -1.0, 1.0)
	return _make_wav(out)

func _synth_collapse() -> AudioStreamWAV:
	var n := int(SAMPLE_RATE * 1.35)
	var out := PackedFloat32Array()
	out.resize(n)
	var lp := 0.0
	for i in range(n):
		var t := float(i) / float(SAMPLE_RATE)
		var env := smoothstep(0.0, 0.12, t) * exp(-t * 1.65)
		var raw := randf_range(-1.0, 1.0)
		lp = lerpf(lp, raw, 0.09)
		var groan := sin(TAU * (48.0 + 14.0 * sin(t * 9.0)) * t) * env * 0.55
		var crash := (absf(sin(t * 19.0)) * 0.5 + 0.5) * lp * env * 1.35
		out[i] = clampf((groan + crash) * 0.78, -1.0, 1.0)
	return _make_wav(out)

func _synth_glass() -> AudioStreamWAV:
	var n := int(SAMPLE_RATE * 0.38)
	var out := PackedFloat32Array()
	out.resize(n)
	var freqs := [2450.0, 3180.0, 4120.0, 5260.0, 6190.0]
	for i in range(n):
		var t := float(i) / float(SAMPLE_RATE)
		var v := randf_range(-1.0, 1.0) * exp(-t * 32.0) * 0.35
		for fi in range(freqs.size()):
			var delay := float(fi) * 0.018
			if t >= delay:
				var dt := t - delay
				v += sin(TAU * float(freqs[fi]) * dt) * exp(-dt * 18.0) * 0.22
		out[i] = clampf(v, -1.0, 1.0) * 0.85
	return _make_wav(out)

func _synth_melee() -> AudioStreamWAV:
	var n := int(SAMPLE_RATE * 0.16)
	var out := PackedFloat32Array()
	out.resize(n)
	for i in range(n):
		var t := float(i) / float(SAMPLE_RATE)
		var thud := sin(TAU * (135.0 * exp(-t * 16.0) + 42.0) * t) * exp(-t * 24.0)
		var slap := randf_range(-1.0, 1.0) * exp(-t * 48.0) * 0.45
		out[i] = clampf(thud * 0.85 + slap, -1.0, 1.0)
	return _make_wav(out)

func _synth_water() -> AudioStreamWAV:
	var n := int(SAMPLE_RATE * 0.18)
	var out := PackedFloat32Array()
	out.resize(n)
	var lp := 0.0
	for i in range(n):
		var t := float(i) / float(SAMPLE_RATE)
		var env := sin(PI * clampf(t / 0.18, 0.0, 1.0))
		lp = lerpf(lp, randf_range(-1.0, 1.0), 0.35)
		out[i] = clampf(lp * env * 0.55, -1.0, 1.0)
	return _make_wav(out)

func _synth_flame() -> AudioStreamWAV:
	var n := int(SAMPLE_RATE * 0.22)
	var out := PackedFloat32Array()
	out.resize(n)
	var lp := 0.0
	for i in range(n):
		var t := float(i) / float(SAMPLE_RATE)
		var env := sin(PI * clampf(t / 0.22, 0.0, 1.0))
		lp = lerpf(lp, randf_range(-1.0, 1.0), 0.12)
		var roar := sin(TAU * 95.0 * t) * 0.25 + lp * 0.9
		out[i] = clampf(roar * env * 0.65, -1.0, 1.0)
	return _make_wav(out)

func _synth_gravity() -> AudioStreamWAV:
	var n := int(SAMPLE_RATE * 0.32)
	var out := PackedFloat32Array()
	out.resize(n)
	for i in range(n):
		var t := float(i) / float(SAMPLE_RATE)
		var freq := 210.0 + 340.0 * sin(PI * clampf(t / 0.32, 0.0, 1.0))
		var v := (sin(TAU * freq * t) * 0.65 + sin(TAU * freq * 1.5 * t) * 0.35) * exp(-t * 7.5)
		out[i] = clampf(v * 0.8, -1.0, 1.0)
	return _make_wav(out)

func _synth_door() -> AudioStreamWAV:
	var n := int(SAMPLE_RATE * 0.14)
	var out := PackedFloat32Array()
	out.resize(n)
	for i in range(n):
		var t := float(i) / float(SAMPLE_RATE)
		var click := sin(TAU * 320.0 * t) * exp(-t * 45.0) * 0.6
		var wood := sin(TAU * 115.0 * t) * exp(-t * 22.0) * 0.65
		out[i] = clampf(click + wood, -1.0, 1.0)
	return _make_wav(out)

func _synth_hitmarker(is_kill: bool) -> AudioStreamWAV:
	# Iconic Call of Duty percussive hitmarker:
	# - Hit: crisp 2.1kHz transient "thwip-tick" + tight 165Hz chest punch
	# - Kill: deep 88Hz bass-drop confirm thud + crunchy double-tick snap!
	var dur := 0.22 if is_kill else 0.065
	var n := int(SAMPLE_RATE * dur)
	var out := PackedFloat32Array()
	out.resize(n)
	for i in range(n):
		var t := float(i) / float(SAMPLE_RATE)
		var tick := (randf_range(-1.0, 1.0) * 0.55 + sin(TAU * 2250.0 * t) * 0.65) * exp(-t * 95.0)
		var punch := sin(TAU * (170.0 * exp(-t * 28.0) + 55.0) * t) * exp(-t * 48.0) * 0.68
		var v := tick * 0.85 + punch
		if is_kill:
			var bass := sin(TAU * (105.0 * exp(-t * 10.0) + 42.0) * t) * exp(-t * 14.0) * 0.92
			v += bass
			if t > 0.042:
				var dt := t - 0.042
				var tick2 := (randf_range(-1.0, 1.0) * 0.45 + sin(TAU * 3150.0 * dt) * 0.75) * exp(-dt * 68.0)
				v += tick2 * 0.85
		out[i] = clampf(v * 0.92, -1.0, 1.0)
	return _make_wav(out)

func _synth_pickup() -> AudioStreamWAV:
	var n := int(SAMPLE_RATE * 0.18)
	var out := PackedFloat32Array()
	out.resize(n)
	for i in range(n):
		var t := float(i) / float(SAMPLE_RATE)
		var v := sin(TAU * 680.0 * t) * exp(-t * 34.0) * 0.45
		if t > 0.055:
			var dt := t - 0.055
			v += sin(TAU * 1020.0 * dt) * exp(-dt * 28.0) * 0.55
		out[i] = clampf(v, -1.0, 1.0)
	return _make_wav(out)

func _synth_flesh_hit(is_headshot: bool) -> AudioStreamWAV:
	var dur := 0.14 if is_headshot else 0.11
	var n := int(SAMPLE_RATE * dur)
	var out := PackedFloat32Array()
	out.resize(n)
	var lp := 0.0
	for i in range(n):
		var t := float(i) / float(SAMPLE_RATE)
		var thud := sin(TAU * (175.0 * exp(-t * 22.0) + 52.0) * t) * exp(-t * 28.0) * 0.90
		var raw := randf_range(-1.0, 1.0)
		lp = lerpf(lp, raw, 0.32)
		var slap := lp * exp(-t * 55.0) * 0.85
		var crunch := 0.0
		if is_headshot:
			crunch = (sin(TAU * 1680.0 * t) * 0.45 + raw * 0.55) * exp(-t * 42.0) * 0.65
		out[i] = clampf((thud + slap + crunch) * 0.88, -1.0, 1.0)
	return _make_wav(out)

func _synth_reload() -> AudioStreamWAV:
	var n := int(SAMPLE_RATE * 0.34)
	var out := PackedFloat32Array()
	out.resize(n)
	for i in range(n):
		var t := float(i) / float(SAMPLE_RATE)
		var v := 0.0
		# Mag out click at 0.02s
		if t >= 0.02:
			var dt1 := t - 0.02
			v += (sin(TAU * 920.0 * dt1) * 0.5 + randf_range(-0.4, 0.4)) * exp(-dt1 * 65.0) * 0.55
		# Mag lock + bolt rack clack at 0.18s
		if t >= 0.18:
			var dt2 := t - 0.18
			v += (sin(TAU * 1380.0 * dt2) * 0.6 + sin(TAU * 420.0 * dt2) * 0.4) * exp(-dt2 * 48.0) * 0.72
		out[i] = clampf(v, -1.0, 1.0)
	return _make_wav(out)

func _synth_footstep() -> AudioStreamWAV:
	var n := int(SAMPLE_RATE * 0.075)
	var out := PackedFloat32Array()
	out.resize(n)
	var lp := 0.0
	for i in range(n):
		var t := float(i) / float(SAMPLE_RATE)
		lp = lerpf(lp, randf_range(-1.0, 1.0), 0.22)
		var thud := sin(TAU * 95.0 * t) * exp(-t * 48.0) * 0.45
		out[i] = clampf((thud + lp * exp(-t * 58.0) * 0.55) * 0.65, -1.0, 1.0)
	return _make_wav(out)

func _synth_headshot_bell() -> AudioStreamWAV:
	# Iconic CoD helmet-crack + crisp metallic "dink" headshot confirm!
	var n := int(SAMPLE_RATE * 0.24)
	var out := PackedFloat32Array()
	out.resize(n)
	for i in range(n):
		var t := float(i) / float(SAMPLE_RATE)
		var crunch := (randf_range(-1.0, 1.0) * 0.75 + sin(TAU * 1350.0 * t) * 0.45) * exp(-t * 72.0)
		var dink := (sin(TAU * 3180.0 * t) * 0.60 + sin(TAU * 4760.0 * t) * 0.35) * exp(-t * 20.0)
		var bass := sin(TAU * 115.0 * t) * exp(-t * 26.0) * 0.55
		out[i] = clampf((crunch + dink + bass) * 0.88, -1.0, 1.0)
	return _make_wav(out)

func _synth_killstreak() -> AudioStreamWAV:
	var n := int(SAMPLE_RATE * 0.55)
	var out := PackedFloat32Array()
	out.resize(n)
	for i in range(n):
		var t := float(i) / float(SAMPLE_RATE)
		var env := smoothstep(0.0, 0.04, t) * exp(-t * 4.2)
		var chord := sin(TAU * 330.0 * t) * 0.35 + sin(TAU * 440.0 * t) * 0.35 + sin(TAU * 660.0 * t) * 0.30
		out[i] = clampf(chord * env * 0.85, -1.0, 1.0)
	return _make_wav(out)

func _synth_engine() -> AudioStreamWAV:
	var n := int(SAMPLE_RATE * 0.24)
	var out := PackedFloat32Array()
	out.resize(n)
	for i in range(n):
		var t := float(i) / float(SAMPLE_RATE)
		var env := sin(PI * clampf(t / 0.24, 0.0, 1.0))
		var chug := sin(TAU * 68.0 * t) * 0.55 + sin(TAU * 136.0 * t) * 0.30 + randf_range(-0.15, 0.15)
		out[i] = clampf(chug * env * 0.55, -1.0, 1.0)
	return _make_wav(out)

func _synth_bullet_crack() -> AudioStreamWAV:
	# Sharp supersonic N-wave shock-crack + air rip when a round passes within 4.5m of your head!
	var n := int(SAMPLE_RATE * 0.15)
	var out := PackedFloat32Array()
	out.resize(n)
	for i in range(n):
		var t := float(i) / float(SAMPLE_RATE)
		var snap := randf_range(-1.0, 1.0) * exp(-t * 95.0) * 1.15
		var whip := sin(TAU * lerpf(2600.0, 480.0, clampf(t / 0.09, 0.0, 1.0)) * t) * exp(-t * 32.0) * 0.55
		var air := randf_range(-1.0, 1.0) * exp(-t * 22.0) * 0.28
		out[i] = clampf((snap + whip + air) * 0.90, -1.0, 1.0)
	return _make_wav(out)

func _synth_bullet_whiz() -> AudioStreamWAV:
	# Doppler-shifted air whistle for near-miss rounds passing 4.5m..9.5m away!
	var n := int(SAMPLE_RATE * 0.22)
	var out := PackedFloat32Array()
	out.resize(n)
	var lp := 0.0
	for i in range(n):
		var t := float(i) / float(SAMPLE_RATE)
		var env := sin(PI * clampf(t / 0.22, 0.0, 1.0))
		var freq := lerpf(1650.0, 520.0, clampf(t / 0.22, 0.0, 1.0))
		var tone := sin(TAU * freq * t) * 0.38
		lp = lerpf(lp, randf_range(-1.0, 1.0), 0.18)
		out[i] = clampf((tone + lp * 0.45) * env * 0.72, -1.0, 1.0)
	return _make_wav(out)

func _synth_tinnitus() -> AudioStreamWAV:
	# High-pitched 4.1 kHz concussion ear-ringing with smooth fade-out
	var n := int(SAMPLE_RATE * 2.5)
	var out := PackedFloat32Array()
	out.resize(n)
	for i in range(n):
		var t := float(i) / float(SAMPLE_RATE)
		var env := smoothstep(0.0, 0.06, t) * exp(-t * 1.15)
		var ring := sin(TAU * 4120.0 * t) * 0.65 + sin(TAU * 4135.0 * t) * 0.35
		out[i] = clampf(ring * env * 0.42, -1.0, 1.0)
	return _make_wav(out)

func _synth_radio_chirp() -> AudioStreamWAV:
	# Crisp military walkie-talkie squelch beep for squad kill/collapse updates
	var n := int(SAMPLE_RATE * 0.11)
	var out := PackedFloat32Array()
	out.resize(n)
	for i in range(n):
		var t := float(i) / float(SAMPLE_RATE)
		var env := smoothstep(0.0, 0.01, t) * (1.0 - smoothstep(0.075, 0.11, t))
		var beep := sin(TAU * (1980.0 if t < 0.055 else 2420.0) * t) * 0.55
		var static_n := randf_range(-1.0, 1.0) * 0.22
		out[i] = clampf((beep + static_n) * env * 0.50, -1.0, 1.0)
	return _make_wav(out)

func _synth_ambient_barangay() -> AudioStreamWAV:
	# Seamless 6.0s tropical Barangay breeze rustling palms + gentle distant tropical bird chirps!
	var dur := 6.0
	var n := int(SAMPLE_RATE * dur)
	var out := PackedFloat32Array()
	out.resize(n)
	var lp := 0.0
	var lp2 := 0.0
	for i in range(n):
		var t := float(i) / float(SAMPLE_RATE)
		var gust := 0.55 + 0.45 * sin(TAU * t / dur)
		lp = lerpf(lp, randf_range(-1.0, 1.0), 0.025)
		lp2 = lerpf(lp2, lp, 0.08)
		var breeze := lp2 * gust * 0.48
		# Two gentle distant tropical bird chirps per loop
		var bird := 0.0
		if t > 1.2 and t < 1.38:
			var bt := (t - 1.2) / 0.18
			bird += sin(TAU * lerpf(2400.0, 3250.0, bt) * t) * sin(PI * bt) * 0.12
		elif t > 4.1 and t < 4.26:
			var bt2 := (t - 4.1) / 0.16
			bird += sin(TAU * lerpf(3100.0, 2200.0, bt2) * t) * sin(PI * bt2) * 0.10
		# Crossfade loop boundaries cleanly
		var loop_env := smoothstep(0.0, 0.15, t) * smoothstep(dur, dur - 0.15, t)
		out[i] = clampf((breeze + bird) * (0.4 + 0.6 * loop_env), -1.0, 1.0)
	var wav := _make_wav(out)
	wav.loop_mode = AudioStreamWAV.LOOP_FORWARD
	wav.loop_begin = 0
	wav.loop_end = n
	return wav
