import { liquidMetalFragmentShader } from "@paper-design/shaders";

// Reuse Paper's liquid-metal calculation inside the mesh shader. The height field
// stays anchored to the bowl; only the procedural reflection coordinates move.
// This avoids translating the cropped outline of a pre-rendered logo image.
export const trophySurfaceShader = liquidMetalFragmentShader
  .replace(/^#version[^\n]*\n/m, "")
  .replace(/^precision[^\n]*\n/gm, "")
  .replace(/^in vec2[^\n]*\n/gm, "")
  .replace("out vec4 fragColor;", "uniform vec2 trophySurfaceOffset;")
  .replace(/^#define PI [^\n]*\n/m, "")
  .replace("void main() {", `vec3 trophyMetal(vec2 v_imageUV) {
    vec2 v_objectUV = v_imageUV - .5;
    vec2 v_responsiveUV = v_objectUV;
    vec2 v_responsiveBoxGivenSize = vec2(512.);
  `)
  .replace("vec2 rotatedUV = uv - vec2(.5);", "uv += trophySurfaceOffset;\n  vec2 rotatedUV = uv - vec2(.5);")
  .replace("blurEdge3x3(u_image, uv,", "blurEdge3x3(u_image, v_imageUV,")
  .replace(/  float opacity = 0\.;[\s\S]*?(?=  float diagBLtoTR)/, "  float opacity = 1.;\n")
  .replace("fragColor = vec4(color, opacity);", "return color;");

export const trophyBaseShader = `
  vec3 trophyGoldBase(vec2 position) {
    vec2 point = vec2(position.x + 40.5, 34. - position.y);
    float t = clamp(dot(point, vec2(81., 65.)) / 10786., 0., 1.);
    vec3 color = mix(vec3(.608, .4, .118), vec3(.953, .816, .475), clamp(t * 4., 0., 1.));
    color = mix(color, vec3(.843, .631, .231), clamp((t - .25) * 4., 0., 1.));
    color = mix(color, vec3(1., .89, .58), clamp((t - .5) * 4., 0., 1.));
    return mix(color, vec3(.722, .482, .125), clamp((t - .75) * 4., 0., 1.));
  }
`;
