import * as THREE from 'three';
import { BLIT_FRAGMENT, BLIT_VERTEX, PSX_FRAGMENT, PSX_VERTEX } from './shaders.js';
import { DITHER_MODES, type DitherMode, type ScaleMode } from './presets.js';

/** Per-instance uniforms shared by every material created from one PSX context. */
export interface PSXSharedUniforms {
  resolution: { value: THREE.Vector2 };
  time: { value: number };
  wobbleTime: { value: number };
  wobbleAmp: { value: THREE.Vector3 };
  jitter: { value: number };
  ambient: { value: THREE.Color };
  lightColor: { value: THREE.Color };
  lightDir: { value: THREE.Vector3 };
  pointPos: { value: THREE.Vector3 };
  pointColor: { value: THREE.Color };
  pointRange: { value: number };
  fogColor: { value: THREE.Color };
  fogNear: { value: number };
  fogFar: { value: number };
}

export interface PSXMaterialOptions {
  /** Texture; forced to nearest filtering, repeat wrap, no color-space decode. */
  map?: THREE.Texture | null;
  color?: THREE.ColorRepresentation;
  /** Skip gouraud lighting (signs, sky, baked-bright surfaces). */
  unlit?: boolean;
  /** Skip fog (sky domes, painted backdrops). */
  noFog?: boolean;
  /** < 1 enables transparency. */
  opacity?: number;
  /** UV scroll speed [u, v] per second (water, rain). */
  scroll?: [number, number];
  /** Render both faces (cutout foliage, flags). */
  doubleSide?: boolean;
}

export interface PSXOptions {
  /** Bring your own renderer (e.g. from React Three Fiber). */
  renderer?: THREE.WebGLRenderer;
  /** Or a canvas to create one on. If neither is given, a canvas is created (not appended). */
  canvas?: HTMLCanvasElement;
  /** Internal render width (default 320). */
  width?: number;
  /** Internal render height (default 240). */
  height?: number;
  dither?: number;
  ditherMode?: DitherMode;
  colorBits?: number;
  scaleMode?: ScaleMode;
  /** Vertex-wobble update rate ("hold frames"), default 15. */
  wobbleHoldFps?: number;
  bloom?: number;
  bloomThreshold?: number;
  contrast?: number;
  saturation?: number;
}

/**
 * A PSX rendering context: owns the low-res pipeline, the post pass, and the
 * shared lighting/fog state that every material created via `.material()`
 * responds to. Create one per canvas/scene setup.
 */
export class PSX {
  readonly renderer: THREE.WebGLRenderer;
  /** True if this instance created (and should dispose) the renderer. */
  readonly ownsRenderer: boolean;
  readonly shared: PSXSharedUniforms;
  readonly target: THREE.WebGLRenderTarget;
  readonly blitMaterial: THREE.ShaderMaterial;

  scaleMode: ScaleMode;
  wobbleHoldFps: number;

  private blitScene = new THREE.Scene();
  private blitCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private outputWidth = 0;
  private outputHeight = 0;

  constructor({
    renderer,
    canvas,
    width = 320,
    height = 240,
    dither = 1.0,
    ditherMode = DITHER_MODES['Bayer 4x4'],
    colorBits = 5,
    scaleMode = 'fit',
    wobbleHoldFps = 15,
    bloom = 0,
    bloomThreshold = 0.6,
    contrast = 1.0,
    saturation = 1.0,
  }: PSXOptions = {}) {
    this.scaleMode = scaleMode;
    this.wobbleHoldFps = wobbleHoldFps;

    if (renderer) {
      this.renderer = renderer;
      this.ownsRenderer = false;
      const size = renderer.getSize(new THREE.Vector2());
      this.outputWidth = size.x;
      this.outputHeight = size.y;
    } else {
      this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
      this.renderer.setPixelRatio(1);
      this.ownsRenderer = true;
      this.outputWidth = this.renderer.domElement.width;
      this.outputHeight = this.renderer.domElement.height;
    }

    this.shared = {
      resolution: { value: new THREE.Vector2(width, height) },
      time: { value: 0 },
      wobbleTime: { value: 0 },
      wobbleAmp: { value: new THREE.Vector3(0, 0, 0) },
      jitter: { value: 1.0 },
      ambient: { value: new THREE.Color(0x404050) },
      lightColor: { value: new THREE.Color(0xffffff) },
      lightDir: { value: new THREE.Vector3(-0.5, -1, -0.3).normalize() },
      pointPos: { value: new THREE.Vector3() },
      pointColor: { value: new THREE.Color(0xffc36a) },
      pointRange: { value: 0 },
      fogColor: { value: new THREE.Color(0x000000) },
      fogNear: { value: 4 },
      fogFar: { value: 24 },
    };

    this.target = new THREE.WebGLRenderTarget(width, height, {
      magFilter: THREE.NearestFilter,
      minFilter: THREE.NearestFilter,
      depthBuffer: true,
    });

    this.blitMaterial = new THREE.ShaderMaterial({
      vertexShader: BLIT_VERTEX,
      fragmentShader: BLIT_FRAGMENT,
      uniforms: {
        uScene: { value: this.target.texture },
        uResolution: this.shared.resolution,
        uDither: { value: dither },
        uDitherScale: { value: 1.0 },
        uDitherMode: { value: ditherMode },
        uColorLevels: { value: Math.pow(2, colorBits) - 1 },
        uBloom: { value: bloom },
        uBloomThreshold: { value: bloomThreshold },
        uContrast: { value: contrast },
        uSaturation: { value: saturation },
      },
      depthTest: false,
      depthWrite: false,
    });
    this.blitScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.blitMaterial));
  }

  /** Canvas element (append it yourself when PSX created the renderer). */
  get domElement(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  get resolution(): THREE.Vector2 {
    return this.shared.resolution.value;
  }

  /** Set the OUTPUT size in pixels (canvas size, not internal resolution). */
  setSize(width: number, height: number): this {
    this.outputWidth = width;
    this.outputHeight = height;
    if (this.ownsRenderer) this.renderer.setSize(width, height);
    return this;
  }

  /** Set the INTERNAL render resolution (e.g. 320x240). */
  setResolution(width: number, height: number): this {
    this.target.setSize(width, height);
    this.shared.resolution.value.set(width, height);
    return this;
  }

  setColorBits(bits: number): this {
    this.blitMaterial.uniforms.uColorLevels.value = Math.pow(2, bits) - 1;
    return this;
  }

  setFog(color: THREE.ColorRepresentation, near: number, far: number): this {
    this.shared.fogColor.value.set(color);
    this.shared.fogNear.value = near;
    this.shared.fogFar.value = far;
    return this;
  }

  setLight(
    dir: THREE.Vector3 | [number, number, number],
    color: THREE.ColorRepresentation,
    ambient: THREE.ColorRepresentation
  ): this {
    const d = Array.isArray(dir) ? new THREE.Vector3(...dir) : dir;
    this.shared.lightDir.value.copy(d).normalize();
    this.shared.lightColor.value.set(color);
    this.shared.ambient.value.set(ambient);
    return this;
  }

  setPointLight(
    pos: THREE.Vector3 | [number, number, number],
    color: THREE.ColorRepresentation,
    range: number
  ): this {
    const p = Array.isArray(pos) ? new THREE.Vector3(...pos) : pos;
    this.shared.pointPos.value.copy(p);
    this.shared.pointColor.value.set(color);
    this.shared.pointRange.value = range;
    return this;
  }

  /** Aspect ratio the scene camera should use for the current scale mode. */
  get viewAspect(): number {
    const res = this.resolution;
    if (this.scaleMode === 'stretch') return this.outputWidth / Math.max(1, this.outputHeight);
    if (this.scaleMode === 'integer') return res.x / res.y;
    return 4 / 3; // 'fit': every PS1 video mode displayed at 4:3
  }

  /** Create a PSX material bound to this context. */
  material({
    map = null,
    color = 0xffffff,
    unlit = false,
    noFog = false,
    opacity = 1.0,
    scroll = [0, 0],
    doubleSide = false,
  }: PSXMaterialOptions = {}): THREE.ShaderMaterial {
    if (map) {
      map.magFilter = THREE.NearestFilter;
      map.minFilter = THREE.NearestFilter;
      map.generateMipmaps = false;
      map.wrapS = THREE.RepeatWrapping;
      map.wrapT = THREE.RepeatWrapping;
      // No sRGB decode: the PS1 lit in gamma space, and the blit pass does no
      // re-encode — decoding here would render everything a gamma curve darker.
      map.colorSpace = THREE.NoColorSpace;
      map.needsUpdate = true;
    }

    return new THREE.ShaderMaterial({
      vertexShader: PSX_VERTEX,
      fragmentShader: PSX_FRAGMENT,
      transparent: opacity < 1,
      side: doubleSide ? THREE.DoubleSide : THREE.FrontSide,
      uniforms: {
        uMap: { value: map },
        uUseMap: { value: !!map },
        uColor: { value: new THREE.Color(color) },
        uUnlit: { value: unlit },
        uNoFog: { value: noFog },
        uOpacity: { value: opacity },
        uScroll: { value: new THREE.Vector2(...scroll) },
        uRepeat: { value: map ? map.repeat.clone() : new THREE.Vector2(1, 1) },
        // shared by reference — context updates propagate to every material
        uTime: this.shared.time,
        uResolution: this.shared.resolution,
        uJitter: this.shared.jitter,
        uWobbleAmp: this.shared.wobbleAmp,
        uWobbleTime: this.shared.wobbleTime,
        uAmbient: this.shared.ambient,
        uLightColor: this.shared.lightColor,
        uLightDir: this.shared.lightDir,
        uPointPos: this.shared.pointPos,
        uPointColor: this.shared.pointColor,
        uPointRange: this.shared.pointRange,
        uFogColor: this.shared.fogColor,
        uFogNear: this.shared.fogNear,
        uFogFar: this.shared.fogFar,
      },
    });
  }

  /**
   * Replace every mesh material under `root` with a PSX material, honoring
   * name flags authored in the DCC tool (e.g. Blender material names):
   *   *_unlit, *_nofog, *_cutout (double-sided alpha cutout)
   */
  applyToGLTF(root: THREE.Object3D): this {
    root.traverse((child) => {
      if (!(child as THREE.Mesh).isMesh) return;
      const mesh = child as THREE.Mesh;
      const src = mesh.material as THREE.MeshStandardMaterial | undefined;
      const name = src?.name ?? '';
      mesh.material = this.material({
        map: src?.map ?? null,
        color: src?.map ? 0xffffff : src?.color ?? 0xffffff,
        doubleSide: name.includes('cutout'),
        unlit: name.includes('unlit'),
        noFog: name.includes('nofog'),
      });
    });
    return this;
  }

  private viewport(): [number, number, number, number] {
    const cw = this.outputWidth;
    const ch = this.outputHeight;
    const res = this.resolution;

    if (this.scaleMode === 'integer') {
      const k = Math.max(1, Math.floor(Math.min(cw / res.x, ch / res.y)));
      const w = res.x * k;
      const h = res.y * k;
      return [(cw - w) / 2, (ch - h) / 2, w, h];
    }
    if (this.scaleMode === 'fit') {
      const aspect = 4 / 3;
      let w = cw;
      let h = w / aspect;
      if (h > ch) {
        h = ch;
        w = h * aspect;
      }
      return [(cw - w) / 2, (ch - h) / 2, w, h];
    }
    return [0, 0, cw, ch];
  }

  /** Render one frame. `time` (seconds) drives scroll/wobble animation. */
  render(scene: THREE.Scene, camera: THREE.Camera, time = 0): this {
    this.shared.time.value = time;
    this.shared.wobbleTime.value =
      Math.floor(time * this.wobbleHoldFps) / this.wobbleHoldFps;

    const r = this.renderer;
    // No setViewport here: setRenderTarget already applies the target's own
    // viewport in raw texels, whereas setViewport takes CSS pixels and scales
    // by the renderer's pixelRatio. Under a borrowed renderer with dpr > 1
    // (R3F sets it from devicePixelRatio) that would blow the viewport up past
    // the target and capture only its lower-left corner.
    r.setRenderTarget(this.target);
    r.render(scene, camera);

    r.setRenderTarget(null);
    r.setViewport(0, 0, this.outputWidth, this.outputHeight);
    r.clear();
    r.setViewport(...this.viewport());
    r.render(this.blitScene, this.blitCamera);
    return this;
  }

  dispose(): void {
    this.target.dispose();
    this.blitMaterial.dispose();
    if (this.ownsRenderer) this.renderer.dispose();
  }
}
