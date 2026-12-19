/**
 * GLSL for the PSX material and the post/blit pass.
 *
 * Faithful recreations of PlayStation-era artifacts:
 *  - vertex snapping (the GTE had no sub-pixel precision)
 *  - affine texture mapping (no perspective correction)
 *  - per-vertex (gouraud) lighting, incl. one point light
 *  - per-vertex fog
 *  - ordered dithering + 15-bit color quantization at the blit stage
 */

export const PSX_VERTEX = /* glsl */ `
  uniform vec2 uResolution;
  uniform float uJitter;       // 0 = off, 1 = full PS1 snap
  uniform vec3 uWobbleAmp;     // per-axis wobble amplitude (object space)
  uniform float uWobbleTime;   // time pre-quantized on the CPU (hold frames)
  uniform vec3 uAmbient;
  uniform vec3 uLightColor;
  uniform vec3 uLightDir;      // world-space, normalized
  uniform vec3 uPointPos;      // world-space point light (range 0 = off)
  uniform vec3 uPointColor;
  uniform float uPointRange;
  uniform float uFogNear;
  uniform float uFogFar;
  uniform bool uUnlit;
  uniform vec2 uScroll;        // UV scroll speed (units/sec)
  uniform vec2 uRepeat;        // texture.repeat (custom shaders ignore it otherwise)
  uniform float uTime;

  varying vec3 vAffineUv;      // xy = uv * w, z = w  (affine trick)
  varying vec3 vLight;
  varying float vFog;

  float hash(vec3 p) {
    return fract(sin(dot(p, vec3(12.9898, 78.233, 45.164))) * 43758.5453);
  }

  void main() {
    // --- vertex wobble (time-quantized jitter) ------------------------------
    vec3 pos = position;
    if (uWobbleAmp.x + uWobbleAmp.y + uWobbleAmp.z > 0.0) {
      vec3 seed = position * 37.0 + uWobbleTime;
      vec3 n = vec3(hash(seed.xyz), hash(seed.yzx), hash(seed.zxy)) - 0.5;
      pos += n * 2.0 * uWobbleAmp;
    }

    vec4 worldPos = modelMatrix * vec4(pos, 1.0);
    vec4 clip = projectionMatrix * viewMatrix * worldPos;

    // --- vertex snapping ----------------------------------------------------
    if (uJitter > 0.0) {
      vec2 grid = uResolution * 0.5;
      vec2 snapped = floor(clip.xy / clip.w * grid + 0.5) / grid * clip.w;
      clip.xy = mix(clip.xy, snapped, uJitter);
    }
    gl_Position = clip;

    // --- affine texture mapping ---------------------------------------------
    // Pre-multiply UV by w so the rasterizer's perspective-correct
    // interpolation cancels out, then divide by interpolated w in the
    // fragment shader. Result: classic affine warping.
    vAffineUv = vec3((uv * uRepeat + uScroll * uTime) * clip.w, clip.w);

    // --- gouraud lighting -----------------------------------------------------
    if (uUnlit) {
      vLight = vec3(1.0);
    } else {
      vec3 worldNormal = normalize(mat3(modelMatrix) * normal);
      float diff = max(dot(worldNormal, -uLightDir), 0.0);
      vLight = uAmbient + uLightColor * diff;

      // per-vertex point light, quadratic falloff (PS1 gouraud pools)
      if (uPointRange > 0.0) {
        vec3 toLight = uPointPos - worldPos.xyz;
        float dist = length(toLight);
        float att = clamp(1.0 - dist / uPointRange, 0.0, 1.0);
        att *= att;
        float pdiff = max(dot(worldNormal, toLight / max(dist, 0.001)), 0.0);
        // soften the normal term so upfacing surfaces still catch the glow
        vLight += uPointColor * att * mix(0.35, 1.0, pdiff);
      }
    }

    // --- per-vertex fog -------------------------------------------------------
    float depth = length((viewMatrix * worldPos).xyz);
    vFog = clamp((depth - uFogNear) / (uFogFar - uFogNear), 0.0, 1.0);
  }
`;

export const PSX_FRAGMENT = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec3 uColor;
  uniform vec3 uFogColor;
  uniform bool uUseMap;
  uniform float uOpacity;
  uniform bool uNoFog;

  varying vec3 vAffineUv;
  varying vec3 vLight;
  varying float vFog;

  void main() {
    vec2 uv = vAffineUv.xy / vAffineUv.z;
    vec4 tex = uUseMap ? texture2D(uMap, uv) : vec4(1.0);
    if (tex.a < 0.3) discard;

    vec3 color = tex.rgb * uColor * vLight;
    if (!uNoFog) color = mix(color, uFogColor, vFog);
    gl_FragColor = vec4(color, uOpacity * tex.a);
  }
`;

export const BLIT_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

export const BLIT_FRAGMENT = /* glsl */ `
  uniform sampler2D uScene;
  uniform vec2 uResolution;    // low-res target size
  uniform float uDither;       // 0..1 dither strength
  uniform float uDitherScale;  // pattern scale (1 = per low-res pixel)
  uniform int uDitherMode;
  uniform float uColorLevels;  // (2^bits) - 1 per channel
  uniform float uBloom;        // bloom strength (0 = off)
  uniform float uBloomThreshold;
  uniform float uContrast;     // 1 = neutral
  uniform float uSaturation;   // 1 = neutral

  varying vec2 vUv;

  // Recursive Bayer construction: bayer2 is the 2x2 base cell,
  // each level nests the previous at quarter amplitude.
  float bayer2(vec2 a) {
    a = floor(a);
    return fract(a.x / 2.0 + a.y * a.y * 0.75);
  }
  float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }
  float bayer8(vec2 a) { return bayer4(0.5 * a) * 0.25 + bayer2(a); }

  // Interleaved gradient noise — a real-time stand-in for error-diffusion
  // dithers like Floyd-Steinberg. Constants from Jorge Jimenez, "Next
  // Generation Post Processing in Call of Duty: Advanced Warfare",
  // SIGGRAPH 2014 Advances in Real-Time Rendering course.
  // https://advances.realtimerendering.com/s2014/
  float ign(vec2 p) {
    return fract(52.9829189 * fract(0.06711056 * p.x + 0.00583715 * p.y));
  }

  void main() {
    vec3 color = texture2D(uScene, vUv).rgb;

    // --- cheap single-pass bloom: threshold taps in a ring -------------------
    if (uBloom > 0.0) {
      vec2 px = 1.0 / uResolution;
      vec3 glow = vec3(0.0);
      const int N = 12;
      for (int i = 0; i < N; i++) {
        float a = 6.2832 * float(i) / float(N);
        float r = (mod(float(i), 2.0) == 0.0) ? 1.5 : 3.0;
        vec3 c = texture2D(uScene, vUv + vec2(cos(a), sin(a)) * r * px).rgb;
        float l = dot(c, vec3(0.299, 0.587, 0.114));
        glow += c * max(l - uBloomThreshold, 0.0) / max(1.0 - uBloomThreshold, 0.001);
      }
      color += glow / float(N) * uBloom * 2.0;
    }

    // --- grade: contrast + saturation ----------------------------------------
    color = (color - 0.5) * uContrast + 0.5;
    float luma = dot(color, vec3(0.299, 0.587, 0.114));
    color = mix(vec3(luma), color, uSaturation);
    color = clamp(color, 0.0, 1.0);

    // --- ordered dither + color-depth quantization ----------------------------
    vec2 pixel = floor(vUv * uResolution / max(uDitherScale, 1.0));
    float pattern = 0.5;
    if (uDitherMode == 1) pattern = bayer2(pixel);
    else if (uDitherMode == 2) pattern = bayer4(pixel);
    else if (uDitherMode == 3) pattern = bayer8(pixel);
    else if (uDitherMode == 4) pattern = ign(pixel);

    color += (pattern - 0.5) * (uDither / uColorLevels);
    color = floor(color * uColorLevels + 0.5) / uColorLevels;

    gl_FragColor = vec4(color, 1.0);
  }
`;
