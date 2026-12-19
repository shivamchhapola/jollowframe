import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { PSX } from 'three-psx';
import { createPSXGui } from 'three-psx/gui';

// The hero demo: a lone bus stop at night. Model authored in Blender with
// name-flagged materials (*_unlit, *_nofog) that applyToGLTF() picks up.

const psx = new PSX({
  width: 320,
  height: 240,
  bloom: 0.4,
  bloomThreshold: 0.5,
  contrast: 1.07,
  saturation: 1.18,
});
psx.setSize(window.innerWidth, window.innerHeight);
document.body.appendChild(psx.domElement);
psx.domElement.style.width = '100vw';
psx.domElement.style.height = '100vh';

psx.setFog(0x0c1424, 14, 85);
psx.setLight([-0.3, -0.8, -0.4], 0x2c3a5e, 0x1c2440);
psx.setPointLight([0, 2.15, -0.62], 0xffca80, 9.0); // the sodium tube

createPSXGui(psx);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0a1020);
const camera = new THREE.PerspectiveCamera(55, psx.viewAspect, 0.1, 600);
camera.position.set(6.5, 1.6, 6.2);

const controls = new OrbitControls(camera, psx.domElement);
controls.target.set(0, 1.15, -0.6);
controls.maxDistance = 30;
controls.maxPolarAngle = Math.PI / 2 - 0.01;

new GLTFLoader().load('/busstop/busstop.glb', (gltf) => {
  psx.applyToGLTF(gltf.scene);
  scene.add(gltf.scene);
});

const sky = new THREE.Mesh(
  new THREE.SphereGeometry(420, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2),
  psx.material({
    map: new THREE.TextureLoader().load('/busstop/sky_bluenight.png'),
    unlit: true,
    noFog: true,
    doubleSide: true,
  })
);
scene.add(sky);

// moths around the lamp
const LAMP = new THREE.Vector3(0, 2.18, -0.62);
const moths: THREE.Mesh[] = [];
const mothGeo = new THREE.PlaneGeometry(0.055, 0.045);
for (let i = 0; i < 6; i++) {
  const m = new THREE.Mesh(
    mothGeo,
    psx.material({ color: 0xffeccc, unlit: true, doubleSide: true, opacity: 0.95 })
  );
  m.userData = {
    speed: 1.6 + i * 0.37,
    phase: i * 2.1,
    rx: 0.25 + (i % 3) * 0.16,
    rz: 0.2 + ((i + 1) % 3) * 0.14,
    wob: 2.6 + (i % 4),
  };
  moths.push(m);
  scene.add(m);
}

window.addEventListener('resize', () => {
  psx.setSize(window.innerWidth, window.innerHeight);
});

const clock = new THREE.Clock();
const baseRange = psx.shared.pointRange.value;

function loop() {
  requestAnimationFrame(loop);
  const t = clock.getElapsedTime();
  controls.update();

  // fluorescent breathing
  psx.shared.pointRange.value = baseRange * (1 + 0.02 * Math.sin(t * 43) * Math.sin(t * 3.7));

  for (const m of moths) {
    const u = m.userData;
    const a = t * u.speed + u.phase;
    m.position.set(
      LAMP.x + u.rx * Math.sin(a * 1.7 + 0.8 * Math.sin(a * u.wob)),
      LAMP.y + 0.13 * Math.sin(a * 3.9) - 0.06,
      LAMP.z + u.rz * Math.cos(a * 1.3 + 0.6 * Math.sin(a * (u.wob + 1.3)))
    );
    m.rotation.set(0, a * 2, Math.sin(a * 9) * 0.6);
  }

  if (camera.aspect !== psx.viewAspect) {
    camera.aspect = psx.viewAspect;
    camera.updateProjectionMatrix();
  }
  psx.render(scene, camera, t);
}
loop();
