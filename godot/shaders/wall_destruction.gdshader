shader_type spatial;
render_mode blend_mix, depth_draw_opaque, cull_back, diffuse_burley, specular_schlick_ggx;

// Ported from FireSim Three.js engine/shaders.js (applySurfacePhysicsShader):
// - World-space Voronoi hairline masonry cracks & concrete spalling halo
// - Painted stucco micro-grain, base-of-wall ground grime & vertical rain streaks
// - Multi-zone fire charring, rising soot & animated smoldering ember fissures

uniform vec4 albedo_tint : source_color = vec4(0.86, 0.80, 0.68, 1.0);
uniform float u_damage : hint_range(0.0, 1.0) = 0.0;
uniform float u_stress : hint_range(0.0, 1.0) = 0.0;
uniform float u_char : hint_range(0.0, 1.0) = 0.0;
uniform float u_heat : hint_range(0.0, 1.0) = 0.0;
uniform float u_is_concrete : hint_range(0.0, 1.0) = 0.0;
uniform float u_is_wood : hint_range(0.0, 1.0) = 0.0;
uniform float u_is_roof : hint_range(0.0, 1.0) = 0.0;

varying vec3 v_world_pos;
varying vec3 v_world_norm;

float hash31(vec3 p) {
	p = fract(p * 0.1031);
	p += dot(p, p.yzx + 33.33);
	return fract((p.x + p.y) * p.z);
}

vec3 hash33(vec3 p) {
	p = vec3(
		dot(p, vec3(127.1, 311.7, 74.7)),
		dot(p, vec3(269.5, 183.3, 246.1)),
		dot(p, vec3(113.5, 271.9, 124.6))
	);
	return fract(sin(p) * 43758.5453123);
}

float noise3d(vec3 x) {
	vec3 i = floor(x);
	vec3 f = fract(x);
	f = f * f * (3.0 - 2.0 * f);
	return mix(
		mix(mix(hash31(i + vec3(0,0,0)), hash31(i + vec3(1,0,0)), f.x),
			mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), f.x), f.y),
		mix(mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), f.x),
			mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), f.x), f.y),
		f.z
	);
}

float fbm3d(vec3 p) {
	float v = 0.0;
	float a = 0.5;
	for (int i = 0; i < 3; i++) {
		v += a * noise3d(p);
		p *= 2.04;
		a *= 0.5;
	}
	return v;
}

float fbm3d_fast(vec3 p) {
	return noise3d(p) * 0.65 + noise3d(p * 2.07 + vec3(3.1, 1.7, 4.3)) * 0.35;
}

// Sharp Voronoi edge distance for authentic hairline concrete/plaster fracture cracks
vec2 voronoi_edge(vec3 p) {
	vec3 n = floor(p);
	vec3 f = fract(p);
	float md1 = 8.0;
	float md2 = 8.0;
	for (int k = -1; k <= 1; k++) {
		for (int j = -1; j <= 1; j++) {
			for (int i = -1; i <= 1; i++) {
				vec3 g = vec3(float(i), float(j), float(k));
				vec3 o = hash33(n + g);
				vec3 r = g + o - f;
				float d = dot(r, r);
				if (d < md1) {
					md2 = md1;
					md1 = d;
				} else if (d < md2) {
					md2 = d;
				}
			}
		}
	}
	return vec2(sqrt(md2) - sqrt(md1), sqrt(md1));
}

void vertex() {
	v_world_pos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	v_world_norm = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
}

void fragment() {
	vec3 col = albedo_tint.rgb;
	float wall_vert = 1.0 - abs(v_world_norm.y);

	// 1. Tactile painted stucco / concrete micro-grain OR horizontal timber plank grain OR weathered galvanized-iron yero roof!
	float micro = noise3d(v_world_pos * 18.0) * 0.65 + noise3d(v_world_pos * 44.0) * 0.35;
	float base_grime = smoothstep(1.05, -0.05, v_world_pos.y) * wall_vert * (0.55 + 0.45 * micro);
	float plank_groove = 0.0;
	float roof_rib = 0.0;
	float rust_mask = 0.0;

	if (u_is_roof > 0.5) {
		// Realistic Sun-Faded Painted Galvanized-Iron Filipino "Yero" Roof:
		// - Top-surface only (fascia edges stay clean weathered trim)
		// - Distance-faded trapezoidal sheet-metal ribs (zero harsh moire aliasing!)
		// - Per-sheet panel tonal variation + lap seams + seam-bleeding multi-tone tropical rust
		float top_mask = smoothstep(0.55, 0.85, abs(v_world_norm.y));
		float cam_dist = length(VERTEX);
		float detail_fade = 1.0 - smoothstep(28.0, 88.0, cam_dist);

		// Desaturate bright roof paint into authentic sun-bleached chalky tropical patina
		float luma = dot(col, vec3(0.299, 0.587, 0.114));
		col = mix(col, vec3(luma * 1.06 + 0.05), 0.32);

		// Individual 1.35m x 2.75m metal sheet panels with subtle tone variation & lap seams
		vec2 sheet_id = floor(vec2(v_world_pos.x / 1.35, v_world_pos.z / 2.75));
		float sheet_var = 0.91 + 0.17 * hash31(vec3(sheet_id.x, sheet_id.y, 7.3));
		vec2 sheet_f = fract(vec2(v_world_pos.x / 1.35, v_world_pos.z / 2.75));
		float lap_z = 1.0 - smoothstep(0.0, 0.045, min(sheet_f.y, 1.0 - sheet_f.y));
		float lap_x = 1.0 - smoothstep(0.0, 0.032, min(sheet_f.x, 1.0 - sheet_f.x));
		float seam = max(lap_z, lap_x * 0.7) * top_mask;

		// Soft trapezoidal corrugated ribs (0.36m pitch) — distance-faded to prevent aliasing!
		float rib_phase = abs(fract(v_world_pos.x / 0.36) - 0.5) * 2.0;
		float trap_rib = smoothstep(0.22, 0.62, rib_phase);
		roof_rib = (trap_rib - 0.5) * top_mask * detail_fade;

		// Sun-chalking & rain-wash dirt streaks running along the roof channels
		float grime_streak = fbm3d_fast(vec3(v_world_pos.x * 1.4, 0.0, v_world_pos.z * 0.28));
		float dust = smoothstep(0.42, 0.82, fbm3d_fast(vec3(v_world_pos.x * 0.35, 0.0, v_world_pos.z * 0.35)));

		col *= mix(1.0, sheet_var, top_mask);
		col *= mix(1.0, mix(0.86, 1.08, trap_rib), top_mask * detail_fade * 0.85);
		col *= mix(1.0, 0.70, seam * 0.65);
		col = mix(col, col * vec3(0.76, 0.74, 0.70), grime_streak * 0.32 * top_mask);
		col = mix(col, vec3(0.56, 0.54, 0.50), dust * 0.20 * top_mask);

		// Organic multi-tone rust bleeding outward from panel lap seams & weather pockets
		float rust_n = fbm3d_fast(vec3(v_world_pos.x * 0.95, 0.0, v_world_pos.z * 0.55));
		float rust_field = rust_n + seam * 0.36 + (1.0 - trap_rib) * 0.08 * detail_fade;
		rust_mask = smoothstep(0.62, 0.88, rust_field) * top_mask;
		vec3 rust_dark = vec3(0.24, 0.11, 0.06);
		vec3 rust_warm = vec3(0.48, 0.22, 0.09);
		vec3 rust_col = mix(rust_warm, rust_dark, smoothstep(0.5, 0.92, rust_n)) * (0.82 + 0.32 * micro);
		col = mix(col, rust_col, rust_mask * 0.82);
	} else if (u_is_wood > 0.5) {
		// Authentic Filipino hardwood / timber plank siding (horizontal boards + wood grain + plank seams)
		float board_coord = (wall_vert > 0.5 ? v_world_pos.y : v_world_pos.z) * 4.2;
		float board_id = floor(board_coord);
		float board_frac = fract(board_coord);
		plank_groove = 1.0 - smoothstep(0.0, 0.065, min(board_frac, 1.0 - board_frac));
		float board_tone = 0.86 + 0.28 * hash31(vec3(board_id, board_id * 1.7, 3.1));
		vec3 grain_p = vec3(v_world_pos.x * 1.8, v_world_pos.y * 16.0, v_world_pos.z * 1.8) + vec3(board_id * 3.7, 0.0, board_id * 2.1);
		float grain = sin(grain_p.y * 1.4 + fbm3d_fast(grain_p * 0.65) * 6.5) * 0.5 + 0.5;
		col *= board_tone * mix(0.84, 1.12, grain);
		col *= mix(1.0, 0.42, plank_groove * 0.85);
		col = mix(col, col * vec3(0.55, 0.46, 0.36), base_grime * 0.42);
	} else {
		float weather = smoothstep(0.36, 0.80, fbm3d_fast(v_world_pos * 0.85));
		float rain = smoothstep(0.45, 0.84, fbm3d_fast(vec3(v_world_pos.x * 2.4, v_world_pos.y * 0.32, v_world_pos.z * 2.4)));
		col *= mix(1.0, 0.93 + micro * 0.13, 0.85);
		col *= mix(1.0, 0.86, weather * 0.45);
		col *= mix(1.0, 0.88, rain * wall_vert * 0.40);
		col = mix(col, col * vec3(0.44, 0.42, 0.37), base_grime * 0.58);
	}

	// 2. Organic jagged masonry fracture cracks, chipped concrete spalling & surface bump!
	float crack_drive = clamp(u_damage * 1.15 + u_stress * 0.65, 0.0, 1.0);
	float surf_crack = 0.0;
	float spall_mask = 0.0;
	if (crack_drive > 0.03) {
		vec3 warp = vec3(
			fbm3d(v_world_pos * 2.1 + vec3(2.1)),
			fbm3d(v_world_pos * 2.1 + vec3(7.4)),
			fbm3d(v_world_pos * 2.1 + vec3(13.2))
		) * 0.62;
		// Cluster cracks organically instead of uniform spiderwebbing across the entire wall
		float cluster = smoothstep(0.18, 0.72, fbm3d(v_world_pos * 0.95) + crack_drive * 0.42);
		vec2 vor = voronoi_edge(v_world_pos * 1.35 + warp);
		float crack_w = mix(0.012, 0.068, crack_drive);
		float primary = (1.0 - smoothstep(0.004, crack_w, vor.x)) * cluster;
		vec2 vor_fine = voronoi_edge(v_world_pos * 3.4 + warp * 1.45);
		float branch = (1.0 - smoothstep(0.003, crack_w * 0.48, vor_fine.x)) * smoothstep(0.30, 0.88, crack_drive) * cluster;
		surf_crack = clamp(max(primary, branch * 0.75), 0.0, 1.0) * smoothstep(0.03, 0.22, crack_drive);

		// Chipped plaster spalling halo (or raw splintered wood fiber for wood walls!)
		spall_mask = smoothstep(0.06, 0.48, surf_crack + (fbm3d(v_world_pos * 4.2) - 0.5) * 0.28 * crack_drive) * crack_drive;
		vec3 mortar_col = (u_is_wood > 0.5 ? vec3(0.56, 0.38, 0.20) : vec3(0.42, 0.41, 0.39)) * (0.76 + 0.38 * micro);
		col = mix(col, mortar_col, spall_mask * 0.78);

		// Deep dark fracture fissure
		float fissure = smoothstep(0.45, 0.92, surf_crack);
		col = mix(col, vec3(0.04, 0.035, 0.035), fissure * 0.90);
	}

	// 3. Multi-zone fire charring, rising soot & animated glowing smoldering embers
	float ember_mask = 0.0;
	if (u_char > 0.01) {
		float soot = smoothstep(0.05, 0.65, u_char) * (0.65 + 0.35 * fbm3d(v_world_pos * 2.2));
		col = mix(col, vec3(0.05, 0.048, 0.046), clamp(soot * 0.88, 0.0, 0.92));
		// Alligatoring charcoal cracks
		vec2 char_vor = voronoi_edge(v_world_pos * 6.5);
		float char_fissure = (1.0 - smoothstep(0.01, 0.09, char_vor.x)) * smoothstep(0.25, 0.85, u_char);
		col = mix(col, vec3(0.015, 0.014, 0.014), char_fissure * 0.85);
		if (u_heat > 0.02) {
			float flicker = 0.68 + 0.32 * sin(TIME * 7.5 + v_world_pos.x * 5.0 + v_world_pos.y * 3.0);
			ember_mask = clamp((char_fissure * 1.2 + surf_crack * 0.6) * u_heat * flicker, 0.0, 1.0);
		}
	}

	// 4. Procedural micro-bump & crack-recess normal perturbation so cracks, wood planks & metal roof ribs catch sun & firelight!
	float h_bump = micro * 0.14 + roof_rib * 0.24 - plank_groove * 0.38 - spall_mask * 0.35 - surf_crack * 0.95;
	vec3 dpdx = dFdx(VERTEX);
	vec3 dpdy = dFdy(VERTEX);
	float dhdx = dFdx(h_bump);
	float dhdy = dFdy(h_bump);
	vec3 surf_grad = normalize(cross(dpdx, dpdy));
	if (length(dpdx) > 0.0001 && length(dpdy) > 0.0001) {
		NORMAL = normalize(NORMAL - (dpdx * dhdx + dpdy * dhdy) * 1.6);
	}

	ALBEDO = col;
	float base_rough = u_is_roof > 0.5 ? mix(0.68, 0.94, rust_mask) : mix(0.86, 0.97, max(surf_crack, u_char));
	ROUGHNESS = clamp(base_rough + (micro - 0.5) * 0.12, 0.54, 0.98);
	METALLIC = u_is_roof > 0.5 ? mix(0.18, 0.04, rust_mask) : 0.02;

	// Subtle glowing orange-red embers inside charred fissures
	if (ember_mask > 0.01) {
		EMISSION = mix(vec3(0.95, 0.22, 0.02), vec3(1.0, 0.72, 0.18), ember_mask) * ember_mask * 2.8;
	}
}
