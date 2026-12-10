shader_type spatial;
render_mode blend_mix, depth_draw_opaque, cull_back, diffuse_burley, specular_schlick_ggx;

// Procedural PBR Barangay Terrain Shader:
// Enhances TerrainDeformer's baked road/sidewalk/grass/crater vertex colors with:
// - Cracked weathered asphalt aggregate & subtle tire-wear tracks
// - Sidewalk concrete slab expansion joints & gritty stone micro-grain
// - Lush tropical grass blades, soil patches & crater rock exposure
// - Real screen-space bump normal perturbation (dFdx/dFdy) catching golden-hour sunlight!

varying vec3 v_world_pos;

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
	for (int i = 0; i < 3; i++) {
		v += a * noise2d(p);
		p = p * 2.05 + vec2(3.1, 5.7);
		a *= 0.5;
	}
	return v;
}

void vertex() {
	v_world_pos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

void fragment() {
	vec3 base_col = COLOR.rgb;
	vec2 wp = v_world_pos.xz;

	// Classify surface from baked vertex color (green = grass, dark gray = asphalt, light gray = sidewalk)
	float greenness = clamp((base_col.g - max(base_col.r, base_col.b)) * 7.5, 0.0, 1.0);
	float lum = dot(base_col, vec3(0.299, 0.587, 0.114));
	float is_asphalt = (1.0 - greenness) * (1.0 - smoothstep(0.24, 0.40, lum));
	float is_sidewalk = (1.0 - greenness) * smoothstep(0.36, 0.52, lum);
	float is_crater = smoothstep(-0.08, -0.55, v_world_pos.y);

	float fine = noise2d(wp * 14.0);
	float med = fbm2d(wp * 2.4);
	float macro = fbm2d(wp * 0.28);

	vec3 col = base_col;
	float h_bump = 0.0;
	float rough = 0.88;

	// 1. Lush Tropical Grass: blade noise + rich clover/soil patches
	if (greenness > 0.05) {
		float blades = noise2d(wp * 26.0) * 0.6 + fine * 0.4;
		vec3 soil = vec3(0.26, 0.21, 0.14);
		vec3 lush = base_col * mix(0.84, 1.22, blades);
		float patch_mix = smoothstep(0.58, 0.84, macro) * 0.35;
		vec3 grass_final = mix(lush, soil, patch_mix);
		col = mix(col, grass_final, greenness);
		h_bump += (blades * 0.32 + med * 0.18) * greenness;
		rough = mix(rough, 0.94, greenness);
	}

	// 2. Weathered Asphalt Road: crisp stone aggregate + subtle hairline tar cracks
	if (is_asphalt > 0.05) {
		float agg = noise2d(wp * 32.0) * 0.55 + fine * 0.45;
		float crack = smoothstep(0.76, 0.88, fbm2d(wp * 1.8));
		vec3 asph = base_col * mix(0.82, 1.18, agg) * mix(1.0, 0.72, crack * 0.6);
		col = mix(col, asph, is_asphalt);
		h_bump += (agg * 0.14 - crack * 0.28) * is_asphalt;
		rough = mix(rough, 0.82 - agg * 0.10, is_asphalt);
	}

	// 3. Concrete Sidewalks: expansion slab joints every 2.2m + gritty stone speckle
	if (is_sidewalk > 0.05) {
		vec2 grid = abs(fract(wp / 2.2) - 0.5);
		float joint = 1.0 - smoothstep(0.45, 0.495, max(grid.x, grid.y));
		vec3 sw = base_col * mix(0.90, 1.10, fine) * mix(0.68, 1.0, joint);
		col = mix(col, sw, is_sidewalk);
		h_bump += (fine * 0.12 - (1.0 - joint) * 0.25) * is_sidewalk;
		rough = mix(rough, 0.86, is_sidewalk);
	}

	// 4. Blast Craters: rocky exposed dark earth & scorched soot
	if (is_crater > 0.05) {
		vec3 crater_rock = vec3(0.18, 0.14, 0.11) * (0.72 + 0.55 * med);
		col = mix(col, crater_rock, is_crater * 0.82);
		h_bump += (med * 0.55) * is_crater;
		rough = mix(rough, 0.97, is_crater);
	}

	// Screen-space procedural micro-bump normal so ground catches golden-hour rim light!
	vec3 dpdx = dFdx(VERTEX);
	vec3 dpdy = dFdy(VERTEX);
	float dhdx = dFdx(h_bump);
	float dhdy = dFdy(h_bump);
	if (length(dpdx) > 0.0001 && length(dpdy) > 0.0001) {
		NORMAL = normalize(NORMAL - (dpdx * dhdx + dpdy * dhdy) * 1.4);
	}

	ALBEDO = col;
	ROUGHNESS = clamp(rough, 0.55, 0.98);
	METALLIC = 0.02;
}
