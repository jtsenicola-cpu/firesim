shader_type spatial;
render_mode blend_mix, depth_draw_opaque, cull_disabled, diffuse_burley, specular_schlick_ggx;

// Lightweight GPU-Instanced Tropical Grass Tuft Shader (single MultiMesh draw call!):
// Gentle tropical breeze vertex sway + grounded dark root -> sunlit warm green tips!

varying float v_tip;
varying vec3 v_inst_col;

void vertex() {
	v_tip = clamp(1.0 - UV.y, 0.0, 1.0);
	v_inst_col = COLOR.rgb;
	vec3 wpos = (MODEL_MATRIX * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
	float gust = sin(TIME * 2.1 + wpos.x * 0.42 + wpos.z * 0.36) * 0.12 + cos(TIME * 3.4 + wpos.x * 0.85) * 0.04;
	VERTEX.x += gust * v_tip * v_tip;
	VERTEX.z += gust * 0.6 * v_tip * v_tip;
	// Soft upward normal for natural backlit tropical grass shading
	NORMAL = normalize(mix(NORMAL, vec3(0.0, 1.0, 0.0), 0.72));
}

void fragment() {
	// Crisp tapered multi-blade silhouette (3 blades per crossed quad, zero texture fetch!)
	float x = UV.x * 3.0;
	float blade_x = abs(fract(x) - 0.5) * 2.0;
	float blade_id = floor(x);
	float blade_h = 0.72 + 0.28 * fract(sin(blade_id * 19.3) * 43758.5);
	float h_pos = 1.0 - UV.y;
	float width_lim = clamp((blade_h - h_pos) / max(0.01, blade_h), 0.0, 1.0);
	if (h_pos > blade_h || blade_x > width_lim * 0.88) {
		discard;
	}
	vec3 root_col = vec3(0.14, 0.24, 0.09);
	vec3 tip_col = vec3(0.36, 0.54, 0.21);
	vec3 base = mix(root_col, tip_col, v_tip);
	ALBEDO = base * mix(vec3(1.0), v_inst_col, 0.35);
	ROUGHNESS = 0.84;
	METALLIC = 0.0;
}
