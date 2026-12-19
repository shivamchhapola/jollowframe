/**
 * Reusable PS1 / PS2 Three.js Retro Renderer for "Your Fault, Honestly"
 * Adapted from codedgar/three-psx & picpakcode/ps1-three (MIT) for seekable givemotion rendering.
 */
import * as THREE from '../three/three.module.js';

export const PSX_VERTEX = /* glsl */ `
  uniform vec2 uResolution;
  uniform float uJitter;
  uniform vec3 uWobbleAmp;
  uniform float uWobbleTime;
  uniform vec3 uAmbient;
  uniform vec3 uLightColor;
  uniform vec3 uLightDir;
  uniform vec3 uPointPos;
  uniform vec3 uPointColor;
  uniform float uPointRange;
  uniform vec3 uPoint2Pos;
  uniform vec3 uPoint2Color;
  uniform float uPoint2Range;
  uniform float uFogNear;
  uniform float uFogFar;
  uniform bool uUnlit;
  uniform vec2 uRepeat;

  varying vec3 vAffineUv;
  varying vec3 vLight;
  varying float vFog;

  float hash(vec3 p) {
    return fract(sin(dot(p, vec3(12.9898, 78.233, 45.164))) * 43758.5453);
  }

  void main() {
    vec3 pos = position;
    if (uWobbleAmp.x + uWobbleAmp.y + uWobbleAmp.z > 0.0) {
      vec3 seed = position * 37.0 + uWobbleTime;
      vec3 n = vec3(hash(seed.xyz), hash(seed.yzx), hash(seed.zxy)) - 0.5;
      pos += n * 2.0 * uWobbleAmp;
    }

    vec4 worldPos = modelMatrix * vec4(pos, 1.0);
    vec4 clip = projectionMatrix * viewMatrix * worldPos;

    if (uJitter > 0.0) {
      vec2 grid = uResolution * 0.5;
      vec2 snapped = floor(clip.xy / clip.w * grid + 0.5) / grid * clip.w;
      clip.xy = mix(clip.xy, snapped, uJitter);
    }
    gl_Position = clip;

    vAffineUv = vec3((uv * uRepeat) * clip.w, clip.w);

    if (uUnlit) {
      vLight = vec3(1.0);
    } else {
      vec3 worldNormal = normalize(mat3(modelMatrix) * normal);
      float diff = max(dot(worldNormal, -uLightDir), 0.0);
      vLight = uAmbient + uLightColor * diff;

      if (uPointRange > 0.0) {
        vec3 toLight = uPointPos - worldPos.xyz;
        float dist = length(toLight);
        float att = clamp(1.0 - dist / uPointRange, 0.0, 1.0);
        att *= att;
        float pdiff = max(dot(worldNormal, toLight / max(dist, 0.001)), 0.0);
        vLight += uPointColor * att * mix(0.42, 1.0, pdiff);
      }

      if (uPoint2Range > 0.0) {
        vec3 toLight2 = uPoint2Pos - worldPos.xyz;
        float dist2 = length(toLight2);
        float att2 = clamp(1.0 - dist2 / uPoint2Range, 0.0, 1.0);
        att2 *= att2;
        float pdiff2 = max(dot(worldNormal, toLight2 / max(dist2, 0.001)), 0.0);
        vLight += uPoint2Color * att2 * mix(0.42, 1.0, pdiff2);
      }
    }

    float depth = length((viewMatrix * worldPos).xyz);
    vFog = clamp((depth - uFogNear) / max(0.001, (uFogFar - uFogNear)), 0.0, 1.0);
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
    vec2 uv = vAffineUv.xy / max(vAffineUv.z, 0.0001);
    vec4 tex = uUseMap ? texture2D(uMap, uv) : vec4(1.0);
    if (tex.a < 0.25) discard;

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
  uniform vec2 uResolution;
  uniform float uDither;
  uniform float uColorLevels;
  uniform float uBloom;
  uniform float uBloomThreshold;
  uniform float uContrast;
  uniform float uSaturation;
  uniform float uVignette;

  varying vec2 vUv;

  float bayer2(vec2 a) {
    a = floor(a);
    return fract(a.x / 2.0 + a.y * a.y * 0.75);
  }
  float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }

  void main() {
    vec3 color = texture2D(uScene, vUv).rgb;

    if (uBloom > 0.0) {
      vec2 px = 1.0 / uResolution;
      vec3 glow = vec3(0.0);
      for (int i = 0; i < 12; i++) {
        float a = 6.2832 * float(i) / 12.0;
        float r = (mod(float(i), 2.0) == 0.0) ? 1.5 : 3.0;
        vec3 c = texture2D(uScene, vUv + vec2(cos(a), sin(a)) * r * px).rgb;
        float l = dot(c, vec3(0.299, 0.587, 0.114));
        glow += c * max(l - uBloomThreshold, 0.0) / max(1.0 - uBloomThreshold, 0.001);
      }
      color += glow / 12.0 * uBloom * 2.0;
    }

    color = (color - 0.5) * uContrast + 0.5;
    float luma = dot(color, vec3(0.299, 0.587, 0.114));
    color = mix(vec3(luma), color, uSaturation);
    color = clamp(color, 0.0, 1.0);

    if (uVignette > 0.0) {
      float d = distance(vUv, vec2(0.5));
      color *= 1.0 - smoothstep(0.35, 0.85, d) * uVignette;
    }

    vec2 pixel = floor(vUv * uResolution);
    float pattern = bayer4(pixel);
    color += (pattern - 0.5) * (uDither / uColorLevels);
    color = floor(color * uColorLevels + 0.5) / uColorLevels;

    gl_FragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
  }
`;

export function makePixelTex(width, height, drawFn, repeat = [1, 1]) {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  drawFn(ctx, width, height);
  const tex = new THREE.CanvasTexture(c);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat[0], repeat[1]);
  tex.needsUpdate = true;
  return tex;
}

export function createPSXContext({
  canvas,
  width = 270,
  height = 480,
  jitter = 0.72,
  dither = 0.85,
  colorBits = 5,
  bloom = 0.38,
  bloomThreshold = 0.55,
  contrast = 1.12,
  saturation = 1.04,
  vignette = 0.42
} = {}) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    preserveDrawingBuffer: true,
    antialias: false,
    powerPreference: 'high-performance'
  });
  renderer.setPixelRatio(1);
  renderer.setSize(canvas.width || 1080, canvas.height || 1920, false);

  const target = new THREE.WebGLRenderTarget(width, height, {
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    depthBuffer: true
  });

  const shared = {
    resolution: { value: new THREE.Vector2(width, height) },
    wobbleTime: { value: 0 },
    wobbleAmp: { value: new THREE.Vector3(0.0, 0.0, 0.0) },
    jitter: { value: jitter },
    ambient: { value: new THREE.Color(0x3a4854) },
    lightColor: { value: new THREE.Color(0x738899) },
    lightDir: { value: new THREE.Vector3(-0.3, -0.9, -0.2).normalize() },
    pointPos: { value: new THREE.Vector3(0, 2.9, 1.2) },
    pointColor: { value: new THREE.Color(0xe6f7b0) },
    pointRange: { value: 12.0 },
    point2Pos: { value: new THREE.Vector3(1.15, 1.55, -0.35) },
    point2Color: { value: new THREE.Color(0xff9b3d) },
    point2Range: { value: 5.5 },
    fogColor: { value: new THREE.Color(0x111c24) },
    fogNear: { value: 5.5 },
    fogFar: { value: 20.0 }
  };

  const blitMat = new THREE.ShaderMaterial({
    vertexShader: BLIT_VERTEX,
    fragmentShader: BLIT_FRAGMENT,
    uniforms: {
      uScene: { value: target.texture },
      uResolution: { value: new THREE.Vector2(width, height) },
      uDither: { value: dither },
      uColorLevels: { value: Math.pow(2, colorBits) - 1 },
      uBloom: { value: bloom },
      uBloomThreshold: { value: bloomThreshold },
      uContrast: { value: contrast },
      uSaturation: { value: saturation },
      uVignette: { value: vignette }
    },
    depthTest: false,
    depthWrite: false
  });

  const blitScene = new THREE.Scene();
  const blitCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  blitScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), blitMat));

  function material({
    map = null,
    color = 0xffffff,
    unlit = false,
    noFog = false,
    opacity = 1.0,
    repeat = [1, 1],
    doubleSide = false
  } = {}) {
    if (map) {
      map.magFilter = THREE.NearestFilter;
      map.minFilter = THREE.NearestFilter;
      map.generateMipmaps = false;
    }
    return new THREE.ShaderMaterial({
      vertexShader: PSX_VERTEX,
      fragmentShader: PSX_FRAGMENT,
      uniforms: {
        uResolution: shared.resolution,
        uJitter: shared.jitter,
        uWobbleAmp: shared.wobbleAmp,
        uWobbleTime: shared.wobbleTime,
        uAmbient: shared.ambient,
        uLightColor: shared.lightColor,
        uLightDir: shared.lightDir,
        uPointPos: shared.pointPos,
        uPointColor: shared.pointColor,
        uPointRange: shared.pointRange,
        uPoint2Pos: shared.point2Pos,
        uPoint2Color: shared.point2Color,
        uPoint2Range: shared.point2Range,
        uFogNear: shared.fogNear,
        uFogFar: shared.fogFar,
        uFogColor: shared.fogColor,
        uUnlit: { value: unlit },
        uNoFog: { value: noFog },
        uUseMap: { value: Boolean(map) },
        uMap: { value: map },
        uColor: { value: new THREE.Color(color) },
        uOpacity: { value: opacity },
        uRepeat: { value: new THREE.Vector2(repeat[0], repeat[1]) }
      },
      transparent: opacity < 1.0,
      side: doubleSide ? THREE.DoubleSide : THREE.FrontSide
    });
  }

  function render(scene, camera, timeSec = 0) {
    // 15fps quantized wobble for authentic retro PS1 hold-frame feel
    shared.wobbleTime.value = Math.floor(timeSec * 15) / 15;
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.render(blitScene, blitCam);
  }

  return {
    THREE,
    makePixelTex,
    renderer,
    target,
    shared,
    viewAspect: width / height,
    material,
    render,
    setFog(hex, near, far) {
      shared.fogColor.value.set(hex);
      shared.fogNear.value = near;
      shared.fogFar.value = far;
    },
    setPointLight(pos, hex, range) {
      shared.pointPos.value.set(pos[0], pos[1], pos[2]);
      shared.pointColor.value.set(hex);
      shared.pointRange.value = range;
    },
    setPointLight2(pos, hex, range) {
      shared.point2Pos.value.set(pos[0], pos[1], pos[2]);
      shared.point2Color.value.set(hex);
      shared.point2Range.value = range;
    }
  };
}
