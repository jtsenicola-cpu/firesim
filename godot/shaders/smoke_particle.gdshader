shader_type spatial;
render_mode blend_mix, depth_draw_never, cull_disabled, unshaded;

// Procedural Wispy Billowing Smoke Billboard Shader
// Replaces plain round dots with turbulent alpha-eroded volumetric-looking smoke puffs!

varying float v_seed;

float hash21(vec2 p) {
	p = fract(p * vec2(127.1, 311.7));
	p += dot(p, p + 34.5);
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
		p = p * 2.03 + vec2(4.1, 2.7);
		a *= 0.5;
	}
	return v;
}

void vertex() {
	v_seed = float(INSTANCE_ID % 64) * 2.19;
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
	vec2 centered = (UV - 0.5) * 2.0;
	float dist = length(centered);
	if (dist >= 1.0) {
		discard;
	}
	vec2 n_uv = UV * 3.1 + vec2(v_seed, -TIME * 0.45 + v_seed * 0.7);
	float n = fbm2d(n_uv);
	float radial = 1.0 - smoothstep(0.18, 0.96, dist);
	float density = smoothstep(0.22, 0.76, radial * 0.85 + (n - 0.38) * 0.65);
	if (density <= 0.01) {
		discard;
	}
	// Fake top-down volumetric lighting so smoke puffs have depth & dark undersides!
	float top_lit = clamp((1.0 - UV.y) * 0.55 + n * 0.45, 0.0, 1.0);
	vec3 smoke_col = COLOR.rgb * mix(0.62, 1.18, top_lit);
	ALBEDO = smoke_col;
	ALPHA = density * COLOR.a;
}
