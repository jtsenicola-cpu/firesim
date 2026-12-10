shader_type spatial;
render_mode blend_mix, depth_draw_never, cull_disabled;

uniform float seed = 1.0;
uniform int decal_type = 0; // 0 = Bullet Hole Crater, 1 = Explosion Blast Scorch

float hash21(vec2 p) {
	p = fract(p * vec2(127.1, 311.7) + vec2(seed * 19.3, seed * 29.7));
	p += dot(p, p + 34.5);
	return fract(p.x * p.y);
}

float noise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	vec2 u = f * f * (3.0 - 2.0 * f);
	return mix(
		mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
		mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
		u.y
	);
}

float fbm(vec2 p) {
	float v = 0.0;
	float a = 0.5;
	for (int i = 0; i < 4; i++) {
		v += a * noise(p);
		p = p * 2.05 + vec2(4.1, 2.3);
		a *= 0.5;
	}
	return v;
}

void fragment() {
	vec2 p = (UV - vec2(0.5)) * 2.0;
	float r = length(p);
	float ang = atan(p.y, p.x);
	float n = fbm(p * 5.2 + vec2(seed * 2.3, seed * 3.1));

	if (decal_type == 0) {
		// Bullet Hole: deep dark impact crater + chipped light-gray concrete dust halo + radial hairline cracks
		float crater_r = 0.24 + (n - 0.5) * 0.14;
		float chip_r = 0.48 + (n - 0.5) * 0.22;
		float cracks = pow(abs(sin(ang * 5.0 + seed * 3.0 + n * 2.2)), 14.0) * smoothstep(0.88, 0.25, r);
		float crater = 1.0 - smoothstep(crater_r - 0.06, crater_r + 0.04, r);
		float chip = (1.0 - smoothstep(chip_r - 0.10, chip_r + 0.08, r)) * (1.0 - crater);

		float alpha = clamp(crater * 0.96 + chip * 0.72 + cracks * 0.65, 0.0, 1.0);
		alpha *= 1.0 - smoothstep(0.82, 0.98, r);
		if (alpha < 0.03) {
			discard;
		}

		vec3 hole_col = vec3(0.04, 0.038, 0.036);
		vec3 dust_col = vec3(0.54, 0.52, 0.48);
		vec3 crack_col = vec3(0.14, 0.13, 0.12);
		vec3 col = mix(dust_col, hole_col, crater);
		col = mix(col, crack_col, cracks * 0.75 * (1.0 - crater));
		ALBEDO = col;
		ROUGHNESS = 0.95;
		ALPHA = alpha;
	} else {
		// Explosion Blast Scorch: organic charred soot burst + ash ring
		float rays = sin(ang * 9.0 + seed * 4.0) * 0.5 + 0.5;
		float rad = 0.62 + (n - 0.45) * 0.42 + rays * 0.18;
		float mask = 1.0 - smoothstep(rad * 0.35, rad, r);
		mask *= 1.0 - smoothstep(0.84, 0.99, r);
		if (mask < 0.03) {
			discard;
		}
		float core = clamp(1.0 - r / max(0.01, rad * 0.65), 0.0, 1.0);
		ALBEDO = mix(vec3(0.14, 0.12, 0.11), vec3(0.025, 0.022, 0.020), core);
		ROUGHNESS = 0.96;
		ALPHA = mask * mix(0.62, 0.92, core);
	}
}
