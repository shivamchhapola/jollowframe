/**
 * Reusable Articulated Low-Poly PS1/PS2 Character Rigs for "Your Fault, Honestly"
 */
import * as THREE from '../three/three.module.js';
import { makePixelTex } from './psx-renderer.js';

/**
 * Towering shadowed regular ("Todd") in the classic structured slate-charcoal trench coat.
 * Long menacing silhouette; eyes stay completely hidden when showEyes=false.
 */
export function createEntityRig(psx) {
  const root = new THREE.Group();

  const coatTex = makePixelTex(32, 32, (ctx, w, h) => {
    ctx.fillStyle = '#333d47';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#475569';
    for (let y = 0; y < h; y += 4) ctx.fillRect(0, y, w, 1);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(14, 0, 4, h);
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(15, 6, 2, 2);
    ctx.fillRect(15, 14, 2, 2);
    ctx.fillRect(15, 22, 2, 2);
  });

  const skinTex = makePixelTex(32, 32, (ctx, w, h) => {
    ctx.fillStyle = '#0c0f14';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#1a2029';
    ctx.fillRect(4, 18, 24, 6);
  });

  const coatMat = psx.material({ map: coatTex, color: 0xdbeafe });
  const voidMat = psx.material({ map: skinTex, color: 0x64748b });
  const clawMat = psx.material({ color: 0x0f172a });
  const eyeMat = psx.material({ color: 0xf8fafc, unlit: true, noFog: true });

  // Pelvis / legs (0.0 -> 1.12m)
  const pelvis = new THREE.Group();
  pelvis.position.set(0, 1.12, 0);
  root.add(pelvis);

  const legGeo = new THREE.BoxGeometry(0.16, 1.12, 0.20);
  const legL = new THREE.Mesh(legGeo, coatMat);
  legL.position.set(-0.14, -0.56, 0);
  const legR = new THREE.Mesh(legGeo, coatMat);
  legR.position.set(0.14, -0.56, 0);
  pelvis.add(legL, legR);

  // Classic flared trench coat skirt
  const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.39, 0.90, 6), coatMat);
  skirt.position.set(0, -0.36, 0);
  pelvis.add(skirt);

  // Structured broad trench coat torso (1.12 -> 2.02m)
  const torso = new THREE.Group();
  torso.position.set(0, 0.05, 0);
  pelvis.add(torso);

  const chest = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.90, 0.32), coatMat);
  chest.position.set(0, 0.45, 0);
  torso.add(chest);

  // High upturned trench collar
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.30, 0.24, 6, 1, true), coatMat);
  collar.position.set(0, 0.90, -0.02);
  torso.add(collar);

  // Head (~2.07 -> 2.45m => towering ~8 ft frame, high above clerk POV!)
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.95, 0.03);
  torso.add(headPivot);

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.34, 0.28), voidMat);
  head.position.set(0, 0.17, 0);
  headPivot.add(head);

  const hood = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.22, 6), coatMat);
  hood.position.set(0, 0.40, -0.02);
  headPivot.add(hood);

  const eyeGeo = new THREE.BoxGeometry(0.048, 0.032, 0.025);
  const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
  eyeL.position.set(-0.068, 0.20, 0.148);
  const eyeR = new THREE.Mesh(eyeGeo, eyeMat);
  eyeR.position.set(0.068, 0.20, 0.148);
  headPivot.add(eyeL, eyeR);

  // Articulated arms in classic trench sleeves + long claws
  function makeArm(side) {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.37, 0.80, 0);
    const upper = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.56, 0.15), coatMat);
    upper.position.set(0, -0.27, 0);
    shoulder.add(upper);

    const elbow = new THREE.Group();
    elbow.position.set(0, -0.54, 0);
    shoulder.add(elbow);

    const fore = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.52, 0.13), voidMat);
    fore.position.set(0, -0.26, 0);
    elbow.add(fore);

    for (let c = -1; c <= 1; c++) {
      const claw = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.19, 4), clawMat);
      claw.rotation.x = Math.PI;
      claw.position.set(c * 0.036, -0.58, 0.02);
      elbow.add(claw);
    }

    torso.add(shoulder);
    return { shoulder, elbow };
  }

  const armL = makeArm(-1);
  const armR = makeArm(1);

  return {
    root,
    pelvis,
    torso,
    headPivot,
    eyeL,
    eyeR,
    eyeMat,
    legL,
    legR,
    armL,
    armR
  };
}

export function poseEntity(
  rig,
  {
    walkPhase = 0,
    stride = 0,
    hunch = 0.08,
    headTiltX = 0,
    headTiltY = 0,
    headTiltZ = 0,
    armRReach = 0,
    armRPointDown = 0,
    armLReach = 0,
    eyeGlow = 0.0,
    showEyes = false
  } = {}
) {
  rig.pelvis.position.y = 1.12 + Math.abs(Math.sin(walkPhase)) * 0.032 * stride;
  rig.legL.rotation.x = Math.sin(walkPhase) * 0.40 * stride;
  rig.legR.rotation.x = -Math.sin(walkPhase) * 0.40 * stride;

  rig.torso.rotation.x = hunch;
  rig.headPivot.rotation.set(headTiltX, headTiltY, headTiltZ);

  // Right arm: reach forward / poke keypad or tap counter
  rig.armR.shoulder.rotation.set(-armRReach * 1.15, 0, -0.08);
  rig.armR.elbow.rotation.set(-0.35 + armRPointDown * 0.45, 0, 0);

  // Left arm: eerie sway
  rig.armL.shoulder.rotation.set(-armLReach * 0.8 + Math.cos(walkPhase) * 0.15 * stride, 0, 0.08);
  rig.armL.elbow.rotation.set(-0.25, 0, 0);

  rig.eyeL.visible = Boolean(showEyes && eyeGlow > 0);
  rig.eyeR.visible = Boolean(showEyes && eyeGlow > 0);
  if (rig.eyeL.visible) rig.eyeMat.uniforms.uColor.value.setScalar(eyeGlow);
}

/**
 * Reusable low-poly clerk hand rig for POV interaction (e.g. holding mystery hot dog).
 */
export function createClerkHandRig(psx) {
  const handGroup = new THREE.Group();
  const sleeveMat = psx.material({ color: 0x264653 });
  const skinMat = psx.material({ color: 0xd9a88a });
  const bunMat = psx.material({ color: 0xd99b52 });
  const dogMat = psx.material({ color: 0x8f2d22 });

  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.10, 0.42), sleeveMat);
  arm.position.set(0, 0, 0.20);
  const hand = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.09, 0.14), skinMat);
  hand.position.set(0, 0.01, -0.06);

  // Optional 2019 mystery hot dog in hand
  const hotdog = new THREE.Group();
  hotdog.position.set(0, 0.07, -0.08);
  hotdog.rotation.y = 0.25;
  const bun = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 0.24), bunMat);
  const wiener = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.26, 6), dogMat);
  wiener.rotation.x = Math.PI / 2;
  wiener.position.y = 0.025;
  hotdog.add(bun, wiener);

  handGroup.add(arm, hand, hotdog);
  return { handGroup, hotdog };
}
