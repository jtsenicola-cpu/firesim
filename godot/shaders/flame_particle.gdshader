shader_type spatial;
render_mode blend_add, depth_draw_never, cull_disabled, unshaded;

// Procedural AAA Licking-Flame Billboard Shader
// Replaces soft radial circles with upward-scrolling turbulent FBM fire tongues & blackbody color ramp!

varying float v_seed;

float hash21(vec2 p) {
	p = fract(p * vec2(123.34, 456.21));
	p += dot(p, p + 45.32);
	return fract(p.x * p.y);
}

float noise2d(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	float a = hash21(i);
	float b = hash21(i + vec2(1.0, 0.0));
	float c = hash21(i + vec2(0.0, 1.0));
	float d = hash21(i + vec2(1.0, 1.0));
	return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm2d(vec2 p) {
	float v = 0.0;
	float a = 0.5;
	for (int i = 0; i < 4; i++) {
		v += a * noise2d(p);
		p = p * 2.06 + vec2(1.7, 9.2);
		a *= 0.5;
	}
	return v;
}

void vertex() {
	v_seed = float(INSTANCE_ID % 64) * 3.71;
	// Camera-facing billboard preserving particle scale from MODEL_MATRIX
	float sx = length(MODEL_MATRIX[0].xyz);
	float sy = length(MODEL_MATRIX[1].xyz);
	mat4 bb = mat4(
		INV_VIEW_MATRIX[0] * sx,
		INV_VIEW_MATRIX[1] * sy,
		INV_VIEW_MATRIX[2],
		MODEL_MATRIX[3]
	);
	MODELVIEW_MATRIX = VIEW_MATRIX * bb;
}

void fragment() {
	// UV: y=0 at top, y=1 at bottom in QuadMesh; flip so h=0 at base, h=1 at flame tip
	float h = 1.0 - UV.y;
	float x = (UV.x - 0.5) * 2.0;

	// Upward-scrolling turbulent distortion for licking flame tongues
	vec2 n_uv = vec2(UV.x * 2.8 + v_seed, h * 2.6 - TIME * 4.2 + v_seed * 0.5);
	float n1 = fbm2d(n_uv);
	float n2 = fbm2d(n_uv * 2.1 - vec2(0.0, TIME * 2.4));
	float turb = (n1 * 0.65 + n2 * 0.35);

	// Tapered teardrop flame silhouette: wide hot base, flickering narrow tongues at top
	float width = mix(0.88, 0.14, pow(h, 0.85));
	float sway = (turb - 0.5) * mix(0.28, 0.85, h);
	float dx = abs(x + sway) / max(0.08, width);
	float base_fade = smoothstep(0.0, 0.18, h);
	float tip_fade = smoothstep(1.0, 0.22, h);
	float shape = (1.0 - dx * dx) * base_fade * tip_fade;

	// Erode silhouette edges with turbulent noise so tongues split & lick upward
	float flame = smoothstep(0.18, 0.78, shape + (turb - 0.44) * 0.72);
	if (flame <= 0.01) {
		discard;
	}

	// Physical blackbody heat ramp: white-yellow core -> rich orange -> deep crimson edge
	float heat = clamp(flame * (1.15 - h * 0.48) + n2 * 0.22, 0.0, 1.0);
	vec3 col_red = vec3(0.95, 0.16, 0.02);
	vec3 col_orange = vec3(1.0, 0.52, 0.06);
	vec3 col_core = vec3(1.0, 0.96, 0.76);
	vec3 fire_col = mix(col_red, col_orange, smoothstep(0.12, 0.58, heat));
	fire_col = mix(fire_col, col_core, smoothstep(0.62, 0.95, heat));

	ALBEDO = fire_col * COLOR.rgb * 1.45;
	ALPHA = flame * COLOR.a;
}
