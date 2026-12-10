shader_type canvas_item;
// Apple-inspired Liquid Glass UI shader:
// - Real-time frosted backdrop blur (multi-tap + mipmap LOD)
// - Subtle curved-rim lens refraction & micro chromatic dispersion at glass edges
// - Luminous specular top sheen + crisp glass Fresnel border with anti-aliased rounded corners

uniform sampler2D SCREEN_TEXTURE : hint_screen_texture, filter_linear_mipmap;
uniform vec4 glass_tint : source_color = vec4(0.07, 0.11, 0.17, 0.42);
uniform vec4 rim_color : source_color = vec4(1.0, 1.0, 1.0, 0.42);
uniform float blur_lod : hint_range(0.0, 5.0) = 2.6;
uniform float blur_radius : hint_range(0.0, 12.0) = 4.0;
uniform float corner_radius : hint_range(0.0, 48.0) = 16.0;
uniform float refraction_strength : hint_range(0.0, 0.02) = 0.0055;
uniform vec2 panel_size = vec2(320.0, 96.0);

float sd_round_box(vec2 p, vec2 b, float r) {
	vec2 q = abs(p) - b + vec2(r);
	return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

void fragment() {
	vec2 px = UV * panel_size;
	vec2 half_sz = panel_size * 0.5;
	vec2 local = px - half_sz;
	float r = min(corner_radius, min(half_sz.x, half_sz.y));
	float dist = sd_round_box(local, half_sz - vec2(1.0), r);

	// Smooth anti-aliased rounded glass silhouette
	float mask = 1.0 - smoothstep(-1.0, 1.0, dist);
	if (mask <= 0.001) {
		discard;
	}

	// Curved-edge liquid refraction: strongest within ~18px of the border
	float edge_band = clamp(1.0 - (-dist / 18.0), 0.0, 1.0);
	edge_band = edge_band * edge_band;
	vec2 norm_dir = normalize(local + vec2(0.0001));
	vec2 refract_uv = SCREEN_UV - norm_dir * (refraction_strength * edge_band);

	// 9-tap frosted glass blur with subtle chromatic edge shift
	vec2 texel = SCREEN_PIXEL_SIZE * blur_radius;
	vec3 bg = textureLod(SCREEN_TEXTURE, refract_uv, blur_lod).rgb * 0.24;
	bg += textureLod(SCREEN_TEXTURE, refract_uv + vec2( texel.x,  0.0), blur_lod).rgb * 0.11;
	bg += textureLod(SCREEN_TEXTURE, refract_uv + vec2(-texel.x,  0.0), blur_lod).rgb * 0.11;
	bg += textureLod(SCREEN_TEXTURE, refract_uv + vec2( 0.0,  texel.y), blur_lod).rgb * 0.11;
	bg += textureLod(SCREEN_TEXTURE, refract_uv + vec2( 0.0, -texel.y), blur_lod).rgb * 0.11;
	bg += textureLod(SCREEN_TEXTURE, refract_uv + vec2( texel.x,  texel.y) * 0.72, blur_lod).rgb * 0.08;
	bg += textureLod(SCREEN_TEXTURE, refract_uv + vec2(-texel.x,  texel.y) * 0.72, blur_lod).rgb * 0.08;
	bg += textureLod(SCREEN_TEXTURE, refract_uv + vec2( texel.x, -texel.y) * 0.72, blur_lod).rgb * 0.08;
	bg += textureLod(SCREEN_TEXTURE, refract_uv + vec2(-texel.x, -texel.y) * 0.72, blur_lod).rgb * 0.08;

	// Subtle chromatic glass dispersion right along the curved rim
	if (edge_band > 0.05) {
		float ca = refraction_strength * 0.45 * edge_band;
		float r_ch = textureLod(SCREEN_TEXTURE, refract_uv + norm_dir * ca, blur_lod * 0.8).r;
		float b_ch = textureLod(SCREEN_TEXTURE, refract_uv - norm_dir * ca, blur_lod * 0.8).b;
		bg.r = mix(bg.r, r_ch, 0.35);
		bg.b = mix(bg.b, b_ch, 0.35);
	}

	// Slightly boost backdrop saturation/luminance for crisp glass clarity
	float luma = dot(bg, vec3(0.299, 0.587, 0.114));
	bg = mix(vec3(luma), bg, 1.18);

	// Blend with translucent frosted tint
	vec3 col = mix(bg, glass_tint.rgb, glass_tint.a);

	// Liquid specular highlight sheen across upper curve of the glass
	float top_sheen = pow(clamp(1.0 - UV.y * 1.45, 0.0, 1.0), 2.2) * 0.16;
	float diag_glint = pow(clamp(1.0 - abs((UV.x * 0.65 + UV.y) - 0.32) * 3.2, 0.0, 1.0), 3.0) * 0.08;
	col += vec3(0.88, 0.94, 1.0) * (top_sheen + diag_glint);

	// Crisp luminous Fresnel glass border (brighter on top/left, softer on bottom/right)
	float rim = smoothstep(-2.4, -0.4, dist) * (1.0 - smoothstep(-0.3, 0.8, dist));
	float dir_light = mix(0.45, 1.15, clamp(0.55 - UV.y * 0.7 + (0.5 - UV.x) * 0.35, 0.0, 1.0));
	col = mix(col, rim_color.rgb, clamp(rim * rim_color.a * dir_light, 0.0, 0.95));

	COLOR = vec4(col, mask);
}
