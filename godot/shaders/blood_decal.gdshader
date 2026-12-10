shader_type spatial;
render_mode blend_mix, depth_draw_never, cull_disabled;

uniform float seed = 1.7;
uniform float is_pool = 0.0; // 0.0 = directional hit splatter, 1.0 = thick expanding pool

float hash21(vec2 p) {
	p = fract(p * vec2(123.34, 456.21) + vec2(seed * 17.3, seed * 31.7));
	p += dot(p, p + 45.32);
	return fract(p.x * p.y);
}

float noise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	vec2 u = f * f * (3.0 - 2.0 * f);
	float a = hash21(i);
	float b = hash21(i + vec2(1.0, 0.0));
	float c = hash21(i + vec2(0.0, 1.0));
	float d = hash21(i + vec2(1.0, 1.0));
	return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
	float v = 0.0;
	float amp = 0.5;
	for (int i = 0; i < 4; i++) {
		v += amp * noise(p);
		p = p * 2.05 + vec2(3.7, 1.9);
		amp *= 0.5;
	}
	return v;
}

void fragment() {
	vec2 p = (UV - vec2(0.5)) * 2.0;
	// Slight directional stretch for bullet impact splatters
	vec2 q = mix(vec2(p.x * 0.85, p.y * 1.15), p, is_pool);
	float r = length(q);
	float ang = atan(q.y, q.x);

	// Polar splash tendrils + multi-octave organic FBM distortion
	float n_main = fbm(q * 3.4 + vec2(seed * 2.1, seed * 1.3));
	float n_fine = fbm(q * 8.5 + vec2(seed * 5.3, seed * 4.7));
	float tendrils = sin(ang * 7.0 + seed * 4.0) * 0.5 + 0.5;
	tendrils *= sin(ang * 13.0 - seed * 2.5) * 0.5 + 0.5;

	float base_rad = mix(0.46, 0.64, is_pool);
	float edge_val = base_rad + (n_main - 0.45) * 0.42 + (n_fine - 0.5) * 0.14 + tendrils * mix(0.24, 0.10, is_pool);
	float main_mask = 1.0 - smoothstep(edge_val - 0.045, edge_val + 0.015, r);

	// Fine satellite arterial micro-droplets scattered around the splatter
	float drop_noise = noise(p * 11.5 + vec2(seed * 9.1, seed * 3.7));
	float drop_ring = smoothstep(0.96, 0.42, r) * smoothstep(0.22, 0.42, r);
	float droplets = smoothstep(0.76, 0.84, drop_noise * (0.85 + 0.35 * tendrils)) * drop_ring;

	float mask = clamp(max(main_mask, droplets * 0.95), 0.0, 1.0);
	// Fade out cleanly before quad edges so zero box seams ever appear
	mask *= 1.0 - smoothstep(0.86, 0.99, length(p));
	if (mask < 0.03) {
		discard;
	}

	// Rich wet blood color depth: thick dark venous core -> bright crimson translucent rim
	float thickness = clamp((edge_val - r) * 2.6 + n_fine * 0.25, 0.0, 1.0);
	vec3 dark_core = vec3(0.11, 0.004, 0.005);
	vec3 bright_edge = vec3(0.44, 0.014, 0.010);
	ALBEDO = mix(bright_edge, dark_core, thickness);

	// Glossy wet liquid specular & clearcoat sheen catching the sun
	ROUGHNESS = mix(0.14, 0.05, thickness);
	SPECULAR = 0.88;
	CLEARCOAT = 0.85;
	CLEARCOAT_ROUGHNESS = 0.06;
	ALPHA = mask * mix(0.88, 0.97, thickness);
}
