/**
 * PS1 look for three.js materials: vertices snapped to a coarse screen grid (the wobbly "jitter")
 * and a 4×4 Bayer dither into a reduced palette. Make one kit per scene and size its snap uniform
 * to that scene's render buffer. See README.md. MIT, Artem Kireev (https://kireev.us).
 */
import { Vector2, type Material } from 'three';

export function ps1Kit(levels = 20) {
  const snap = { value: new Vector2(160, 120) };
  const ps1 = <T extends Material>(m: T): T => {
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uSnap = snap;
      sh.vertexShader = 'uniform vec2 uSnap;\n' + sh.vertexShader.replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        { vec4 p = gl_Position; p.xyz /= p.w; p.xy = floor(p.xy * uSnap + 0.5) / uSnap; p.xyz *= p.w; gl_Position = p; }`,
      );
      sh.fragmentShader = sh.fragmentShader.replace(
        '#include <dithering_fragment>',
        `#include <dithering_fragment>
        { ivec2 q = ivec2(mod(gl_FragCoord.xy, 4.0)); int i = q.x + q.y * 4;
          float b[16] = float[16](0.,8.,2.,10.,12.,4.,14.,6.,3.,11.,1.,9.,15.,7.,13.,5.);
          float d = (b[i] / 16.0 - 0.5) / ${levels.toFixed(1)};
          gl_FragColor.rgb = floor((gl_FragColor.rgb + d) * ${levels.toFixed(1)} + 0.5) / ${levels.toFixed(1)}; }`,
      );
    };
    return m;
  };
  return { snap, ps1 };
}
