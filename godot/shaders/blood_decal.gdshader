shader_type spatial;
render_mode blend_mix, depth_draw_never, cull_disabled;

uniform float seed = 1.7;
uniform int pattern_type = 0;
// 0 = Directional Arterial Splash
// 1 = Thick Coagulated Pool
// 2 = High-Velocity Fine Speckle & Mist Spray
// 3 = Smeared Drag / Skid Trail
// 4 = Starburst Heavy Blast Splatter
// 5 = Asymmetric Twin-Lobe Dripping Puddle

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
	float n_main = fbm(p * 3.4 + vec2(seed * 2.1, seed * 1.3));
	float n_fine = fbm(p * 8.8 + vec2(seed * 5.3, seed * 4.7));
	float mask = 0.0;
	float thickness = 0.5;

	if (pattern_type == 0) {
		// 0: Directional Arterial Splash (elongated velocity impact + trailing droplets)
		vec2 q = vec2(p.x * 1.18, (p.y + 0.14) * 0.78);
		float r = length(q);
		float ang = atan(q.y, q.x);
		float tendrils = pow(sin(ang * 6.0 + seed * 3.0) * 0.5 + 0.5, 1.8) * (sin(ang * 11.0 - seed) * 0.5 + 0.5);
		float edge_val = 0.42 + (n_main - 0.46) * 0.44 + (n_fine - 0.5) * 0.15 + tendrils * 0.28;
		float core = 1.0 - smoothstep(edge_val - 0.04, edge_val + 0.015, r);
		float drops = smoothstep(0.75, 0.83, noise(p * 12.0 + vec2(seed * 7.1, 2.3))) * smoothstep(0.95, 0.35, r);
		mask = max(core, drops * 0.92);
		thickness = clamp((edge_val - r) * 2.8 + n_fine * 0.22, 0.0, 1.0);
	} else if (pattern_type == 1) {
		// 1: Thick Coagulated Pool (wavy viscous pool with rich raised meniscus)
		float r = length(p);
		float edge_val = 0.62 + (n_main - 0.48) * 0.38 + (n_fine - 0.5) * 0.10;
		float core = 1.0 - smoothstep(edge_val - 0.035, edge_val + 0.012, r);
		float sat = smoothstep(0.79, 0.86, noise(p * 9.5 + vec2(seed * 4.2, 6.1))) * smoothstep(0.96, 0.55, r);
		mask = max(core, sat * 0.9);
		thickness = clamp((edge_val - r) * 3.2 + 0.20, 0.0, 1.0);
	} else if (pattern_type == 2) {
		// 2: High-Velocity Fine Speckle & Mist Spray (scattered pinpoint droplets)
		float r = length(vec2(p.x * 0.95, p.y * 0.72));
		float d1 = smoothstep(0.68, 0.78, noise(p * 14.5 + vec2(seed * 3.3, seed * 8.1)));
		float d2 = smoothstep(0.74, 0.83, noise(p * 24.0 + vec2(seed * 9.7, 1.4)));
		float center_blob = 1.0 - smoothstep(0.18, 0.32, r - (n_main - 0.5) * 0.25);
		float env = smoothstep(0.94, 0.25, r);
		mask = clamp(max(center_blob * 0.95, max(d1, d2) * env), 0.0, 1.0);
		thickness = clamp(center_blob * 0.7 + n_fine * 0.3, 0.0, 1.0);
	} else if (pattern_type == 3) {
		// 3: Smeared Drag / Skid Trail (stretched streaked blood smear)
		vec2 q = vec2(p.x * 1.95, p.y * 0.56);
		float streak = fbm(vec2(p.x * 14.0 + seed * 3.1, p.y * 2.2));
		float r = length(q);
		float edge_val = 0.58 + (n_main - 0.5) * 0.32 + (streak - 0.5) * 0.26;
		mask = (1.0 - smoothstep(edge_val - 0.05, edge_val + 0.02, r)) * smoothstep(0.28, 0.62, streak);
		thickness = clamp(streak * 0.85, 0.0, 1.0);
	} else if (pattern_type == 4) {
		// 4: Starburst Heavy Blast Splatter (multi-ray Sniper/RPG splash fingers)
		float r = length(p);
		float ang = atan(p.y, p.x);
		float rays = pow(abs(sin(ang * 5.0 + seed * 2.0)), 3.0) * 0.34 + pow(abs(cos(ang * 9.0 - seed * 3.5)), 4.0) * 0.24;
		float edge_val = 0.36 + rays + (n_main - 0.45) * 0.34 + (n_fine - 0.5) * 0.14;
		float core = 1.0 - smoothstep(edge_val - 0.035, edge_val + 0.015, r);
		float drops = smoothstep(0.73, 0.82, noise(p * 13.0 + vec2(seed * 6.5, 4.9))) * smoothstep(0.98, 0.32, r);
		mask = max(core, drops * 0.94);
		thickness = clamp((edge_val - r) * 2.6 + n_fine * 0.25, 0.0, 1.0);
	} else {
		// 5: Asymmetric Twin-Lobe Dripping Puddle
		float r1 = length(p - vec2(-0.22, -0.10));
		float r2 = length(p - vec2(0.28, 0.18));
		float r_min = min(r1, r2 * 1.15);
		float edge_val = 0.42 + (n_main - 0.45) * 0.36 + (n_fine - 0.5) * 0.12;
		float core = 1.0 - smoothstep(edge_val - 0.04, edge_val + 0.015, r_min);
		float drips = smoothstep(0.77, 0.85, noise(p * 11.0 + vec2(seed * 5.2, 8.8))) * smoothstep(0.95, 0.40, length(p));
		mask = max(core, drips * 0.9);
		thickness = clamp((edge_val - r_min) * 3.0 + 0.15, 0.0, 1.0);
	}

	// Fade out cleanly before quad border so zero box edges ever appear
	mask *= 1.0 - smoothstep(0.84, 0.99, length(p));
	if (mask < 0.03) {
		discard;
	}

	vec3 dark_core = vec3(0.10, 0.003, 0.004);
	vec3 bright_edge = vec3(0.45, 0.014, 0.010);
	ALBEDO = mix(bright_edge, dark_core, thickness);

	ROUGHNESS = mix(0.14, 0.045, thickness);
	SPECULAR = 0.90;
	CLEARCOAT = 0.88;
	CLEARCOAT_ROUGHNESS = 0.05;
	ALPHA = mask * mix(0.86, 0.97, thickness);
}
