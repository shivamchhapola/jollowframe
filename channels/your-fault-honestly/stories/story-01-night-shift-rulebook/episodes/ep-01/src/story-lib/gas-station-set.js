/**
 * Reusable 3D Convenience Store Set for Story 01 ("The 3 AM Night-Shift Rulebook")
 * Returns named interactive handles so Ep 1, Ep 2, Ep 3+ all share the same PS1/PS2 location.
 */
export function buildGasStationSet(psx) {
  const { THREE, makePixelTex } = psx;
  const root = new THREE.Group();

  // --- Procedural Pixel-Art Textures ---
  const floorTex = makePixelTex(
    64,
    64,
    (ctx, w, h) => {
      ctx.fillStyle = '#2b3137';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#3b434b';
      ctx.fillRect(0, 0, 32, 32);
      ctx.fillRect(32, 32, 32, 32);
      // Grime speckles
      ctx.fillStyle = '#1b2024';
      ctx.fillRect(6, 12, 3, 2);
      ctx.fillRect(42, 20, 4, 3);
      ctx.fillRect(18, 48, 5, 2);
    },
    [6, 8]
  );

  const wallTex = makePixelTex(
    64,
    64,
    (ctx, w, h) => {
      ctx.fillStyle = '#475569';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 2;
      for (let y = 0; y <= h; y += 16) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
      ctx.fillStyle = '#64748b';
      ctx.fillRect(0, 0, w, 14);
    },
    [5, 3]
  );

  const counterTex = makePixelTex(64, 64, (ctx, w, h) => {
    ctx.fillStyle = '#6b4e38';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#856247';
    ctx.fillRect(0, 0, w, 10);
    ctx.fillStyle = '#4a3525';
    for (let x = 0; x < w; x += 16) ctx.fillRect(x, 10, 2, h);
  });

  // Sticky Note 1 & 2 texture (high readability for close-up!)
  const sticky1Tex = makePixelTex(128, 128, (ctx, w, h) => {
    ctx.fillStyle = '#fde047';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#eab308';
    ctx.fillRect(0, 0, w, 16);
    ctx.fillStyle = '#111827';
    ctx.font = 'bold 17px monospace';
    ctx.fillText('RULE 1:', 10, 38);
    ctx.font = 'bold 14px monospace';
    ctx.fillText('NEVER LOOK', 10, 60);
    ctx.fillText('DIRECTLY AT', 10, 79);
    ctx.fillText('ITS EYES', 10, 98);
    ctx.fillStyle = '#b91c1c';
    ctx.fillRect(10, 108, 108, 4);
  });

  const sticky2Tex = makePixelTex(128, 128, (ctx, w, h) => {
    ctx.fillStyle = '#fef08a';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(0, 0, w, 16);
    ctx.fillStyle = '#111827';
    ctx.font = 'bold 18px monospace';
    ctx.fillText('RULE 2:', 10, 42);
    ctx.font = 'bold 15px monospace';
    ctx.fillText('+$1.50 EXTRA', 10, 68);
    ctx.fillText('FOR CHEESE', 10, 90);
  });

  // POS Register green CRT screen (clearly shows TODAY: WED vs TUE 2x1 promo!)
  const posScreenTex = makePixelTex(128, 96, (ctx, w, h) => {
    ctx.fillStyle = '#051f10';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(0, 0, w, 19);
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 12px monospace';
    ctx.fillText('WED 03:14 AM', 18, 13);
    ctx.fillStyle = '#4ade80';
    ctx.font = 'bold 12px monospace';
    ctx.fillText('1x HOT DOG', 8, 36);
    ctx.fillText('TUE 2x1 PROMO', 8, 54);
    ctx.fillStyle = '#f87171';
    ctx.font = 'bold 13px monospace';
    ctx.fillText('NEED MGR CODE!', 8, 80);
  });

  // Keypad screen texture
  const keypadTex = makePixelTex(96, 128, (ctx, w, h) => {
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#0f3d2e';
    ctx.fillRect(8, 8, 80, 30);
    ctx.fillStyle = '#34d399';
    ctx.font = 'bold 11px monospace';
    ctx.fillText('REWARDS ID', 12, 27);
    ctx.fillStyle = '#94a3b8';
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 3; c++) {
        ctx.fillRect(14 + c * 24, 48 + r * 18, 18, 13);
      }
    }
  });

  // Back wall Manager Whiteboard (mounted high above the doorway; MGR OVER/CODE: peeks past shoulder while digits stay blocked!)
  const whiteboardTex = makePixelTex(256, 128, (ctx, w, h) => {
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, w - 6, h - 6);
    ctx.fillStyle = '#991b1b';
    ctx.font = 'bold 21px monospace';
    ctx.fillText('MGR OVERRIDE:', 14, 48);
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 24px monospace';
    ctx.fillText('CODE:', 14, 106);
    ctx.fillText('4829', 142, 106);
  });

  const openSignTex = makePixelTex(128, 64, (ctx, w, h) => {
    ctx.fillStyle = '#0a0a0c';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 4, w - 8, h - 8);
    ctx.fillStyle = '#ef4444';
    ctx.font = 'bold 32px monospace';
    ctx.fillText('OPEN', 24, 42);
  });

  const rainGlassTex = makePixelTex(64, 64, (ctx, w, h) => {
    ctx.fillStyle = '#0b1622';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#1e3a5f';
    for (let i = 0; i < 18; i++) {
      const rx = (i * 19) % w;
      const ry = (i * 27) % h;
      ctx.fillRect(rx, ry, 2, 10);
    }
  });

  // --- Materials ---
  const floorMat = psx.material({ map: floorTex, repeat: [6, 8] });
  const wallMat = psx.material({ map: wallTex, repeat: [5, 3] });
  const ceilMat = psx.material({ color: 0x24313b });
  const counterMat = psx.material({ map: counterTex });
  const metalMat = psx.material({ color: 0x64748b });
  const glassMat = psx.material({ map: rainGlassTex, opacity: 0.42, doubleSide: true });
  const plasticMat = psx.material({ color: 0xcbd5e1 });

  // --- Room Shell (x: -4.5..4.5, y: 0..3.4, z: -3.5..6.5) ---
  // Clerk stands behind counter at z = -1.35; Customer / Door is toward +Z (z = +5.2)
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(10, 11, 10, 11), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0, 1.5);
  root.add(floor);

  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(10, 11, 8, 8), ceilMat);
  ceil.rotation.x = Math.PI / 2;
  ceil.position.set(0, 3.35, 1.5);
  root.add(ceil);

  // Back wall behind clerk (z = -3.2) & side walls
  const backWall = new THREE.Mesh(new THREE.PlaneGeometry(10, 3.5, 8, 4), wallMat);
  backWall.position.set(0, 1.7, -3.2);
  root.add(backWall);

  const leftWall = new THREE.Mesh(new THREE.PlaneGeometry(11, 3.5, 8, 4), wallMat);
  leftWall.rotation.y = Math.PI / 2;
  leftWall.position.set(-4.5, 1.7, 1.5);
  root.add(leftWall);

  const rightWall = new THREE.Mesh(new THREE.PlaneGeometry(11, 3.5, 8, 4), wallMat);
  rightWall.rotation.y = -Math.PI / 2;
  rightWall.position.set(4.5, 1.7, 1.5);
  root.add(rightWall);

  // Front storefront glass wall (z = 5.4) with central doorway gap (-1.1..1.1)
  const frontWallL = new THREE.Mesh(new THREE.BoxGeometry(3.4, 3.4, 0.14), glassMat);
  frontWallL.position.set(-2.8, 1.7, 5.4);
  const frontWallR = new THREE.Mesh(new THREE.BoxGeometry(3.4, 3.4, 0.14), glassMat);
  frontWallR.position.set(2.8, 1.7, 5.4);
  const frontHeader = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.85, 0.18), wallMat);
  frontHeader.position.set(0, 2.95, 5.4);
  root.add(frontWallL, frontWallR, frontHeader);

  // Sliding Glass Doors with aluminum frames + eerie exterior mist glow backdrop
  const frameMat = psx.material({ color: 0x94a3b8 });
  function makeFramedDoor() {
    const g = new THREE.Group();
    const pane = new THREE.Mesh(new THREE.BoxGeometry(1.12, 2.52, 0.06), glassMat);
    const barL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.52, 0.09), frameMat);
    barL.position.x = -0.54;
    const barR = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.52, 0.09), frameMat);
    barR.position.x = 0.54;
    const barMid = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.08, 0.09), frameMat);
    barMid.position.y = -0.15;
    g.add(pane, barL, barR, barMid);
    return g;
  }
  const doorL = makeFramedDoor();
  doorL.position.set(-0.56, 1.26, 5.36);
  const doorR = makeFramedDoor();
  doorR.position.set(0.56, 1.26, 5.36);
  root.add(doorL, doorR);

  // Foggy exterior sodium streetlight backdrop outside the glass door (backlights Todd!)
  const streetBackdrop = new THREE.Mesh(
    new THREE.PlaneGeometry(9, 5.5),
    psx.material({ color: 0x3b4952, unlit: true })
  );
  streetBackdrop.position.set(0, 1.8, 9.0);
  streetBackdrop.rotation.y = Math.PI;
  root.add(streetBackdrop);

  // Subtle sodium streetlamp halo outside the glass doors
  const lampHalo = new THREE.Mesh(
    new THREE.PlaneGeometry(2.8, 2.8),
    psx.material({ color: 0xb08b55, unlit: true, opacity: 0.22 })
  );
  lampHalo.position.set(0, 2.2, 8.6);
  lampHalo.rotation.y = Math.PI;
  root.add(lampHalo);

  // Glowing Red OPEN Sign in Front Window
  const openSign = new THREE.Mesh(
    new THREE.PlaneGeometry(1.1, 0.55),
    psx.material({ map: openSignTex, unlit: true, noFog: true, doubleSide: true })
  );
  openSign.position.set(-2.1, 2.15, 5.25);
  openSign.rotation.y = Math.PI;
  root.add(openSign);

  // Overhead Fluorescent Lamp Fixtures
  const tubeMat = psx.material({ color: 0xeaffc2, unlit: true });
  const lamp1 = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.08, 0.24), tubeMat);
  lamp1.position.set(0, 3.28, 0.2);
  const lamp2 = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.08, 0.24), tubeMat);
  lamp2.position.set(0, 3.28, 3.4);
  root.add(lamp1, lamp2);

  // --- Checkout Counter (x: -1.9..1.9, z: -0.45, top y: 1.02) ---
  const counterGroup = new THREE.Group();
  const counterBase = new THREE.Mesh(new THREE.BoxGeometry(3.8, 1.02, 0.85), counterMat);
  counterBase.position.set(0, 0.51, -0.45);
  const counterTop = new THREE.Mesh(new THREE.BoxGeometry(3.9, 0.07, 0.94), plasticMat);
  counterTop.position.set(0, 1.04, -0.45);
  counterGroup.add(counterBase, counterTop);
  root.add(counterGroup);

  // --- Retro POS Register (on counter left-center, facing clerk at -Z) ---
  const posGroup = new THREE.Group();
  posGroup.position.set(-0.35, 1.08, -0.42);
  const posBase = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.14, 0.44), plasticMat);
  posBase.position.set(0, 0.07, 0);
  const posMonitor = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.42, 0.36), plasticMat);
  posMonitor.position.set(0, 0.36, 0.02);
  const posScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.40, 0.30),
    psx.material({ map: posScreenTex, unlit: true })
  );
  posScreen.position.set(0, 0.37, -0.165);
  posScreen.rotation.y = Math.PI;
  posGroup.add(posBase, posMonitor, posScreen);

  // Sticky Notes 1 & 2 placed cleanly on the RIGHT side of the register bezel (zero clipping!)
  const note1 = new THREE.Mesh(
    new THREE.PlaneGeometry(0.24, 0.24),
    psx.material({ map: sticky1Tex, unlit: true, doubleSide: true })
  );
  note1.position.set(-0.38, 0.48, -0.19);
  note1.rotation.set(0, Math.PI, 0.04);

  const note2 = new THREE.Mesh(
    new THREE.PlaneGeometry(0.24, 0.24),
    psx.material({ map: sticky2Tex, unlit: true, doubleSide: true })
  );
  note2.position.set(-0.38, 0.22, -0.195);
  note2.rotation.set(0, Math.PI, -0.03);

  // Subtle curled edge of hidden Rule 3 tucked under the POS monitor base (for Ep 2!)
  const hiddenNote3 = new THREE.Mesh(
    new THREE.PlaneGeometry(0.16, 0.05),
    psx.material({ color: 0xfef08a, doubleSide: true })
  );
  hiddenNote3.position.set(0.14, 0.145, -0.20);
  hiddenNote3.rotation.set(-0.2, Math.PI, 0.08);
  posGroup.add(note1, note2, hiddenNote3);
  root.add(posGroup);

  // --- Rewards Keypad on Counter (sits cleanly ON top of counter y=1.075, angled sideways for both Todd & Clerk!) ---
  const keypadGroup = new THREE.Group();
  keypadGroup.position.set(0.42, 1.23, -0.22);
  keypadGroup.rotation.set(-0.22, -2.35, 0.12);
  const kpBody = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.32, 0.06), metalMat);
  const kpFace = new THREE.Mesh(
    new THREE.PlaneGeometry(0.21, 0.28),
    psx.material({ map: keypadTex, unlit: true, doubleSide: true })
  );
  kpFace.position.z = 0.032;
  const kpLedMat = psx.material({ color: 0x22c55e, unlit: true });
  const kpLed = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.028, 0.018), kpLedMat);
  kpLed.position.set(0.06, 0.115, 0.036);
  keypadGroup.add(kpBody, kpFace, kpLed);
  root.add(keypadGroup);

  // --- Roller Grill with Spinning 2019 Hot Dogs (on counter right) ---
  const grillGroup = new THREE.Group();
  grillGroup.position.set(1.18, 1.08, -0.40);
  const grillTray = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.14, 0.56), metalMat);
  grillTray.position.y = 0.07;
  const sneezeRoof = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.05, 0.56), glassMat);
  sneezeRoof.position.y = 0.42;
  const grillLamp = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.04, 0.08), psx.material({ color: 0xffb74d, unlit: true }));
  grillLamp.position.y = 0.38;
  grillGroup.add(grillTray, sneezeRoof, grillLamp);

  const dogMat = psx.material({ color: 0x9c3224 });
  const hotdogs = [];
  for (let i = 0; i < 4; i++) {
    const dog = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.34, 6), dogMat);
    dog.rotation.z = Math.PI / 2;
    dog.position.set(0, 0.17, -0.14 + i * 0.09);
    grillGroup.add(dog);
    hotdogs.push(dog);
  }
  root.add(grillGroup);

  // Squeeze Cheese Bottle next to Roller Grill (visual gag for Rule 2: +$1.50 EXTRA!)
  const cheeseGroup = new THREE.Group();
  cheeseGroup.position.set(0.68, 1.08, -0.52);
  const cheeseBody = new THREE.Mesh(
    new THREE.CylinderGeometry(0.05, 0.055, 0.24, 6),
    psx.material({ color: 0xfacc15 })
  );
  cheeseBody.position.y = 0.12;
  const cheeseCap = new THREE.Mesh(
    new THREE.ConeGeometry(0.04, 0.08, 6),
    psx.material({ color: 0xea580c })
  );
  cheeseCap.position.y = 0.28;
  cheeseGroup.add(cheeseBody, cheeseCap);
  root.add(cheeseGroup);

  // --- Manager Override Whiteboard (mounted HIGH above the doorway, right behind/above Todd's head!) ---
  const whiteboard = new THREE.Mesh(
    new THREE.PlaneGeometry(1.42, 0.66),
    psx.material({ map: whiteboardTex, unlit: false, doubleSide: true })
  );
  whiteboard.position.set(0.30, 2.84, 4.95);
  whiteboard.rotation.y = Math.PI;
  root.add(whiteboard);

  // --- Background Store Shelves (Aisles on left & right) ---
  const shelfMat = psx.material({ color: 0x334155 });
  const snackColors = [0xef4444, 0x3b82f6, 0xfacc15, 0x22c55e];
  for (const sx of [-2.9, 2.9]) {
    const shelf = new THREE.Mesh(new THREE.BoxGeometry(0.85, 1.85, 3.2), shelfMat);
    shelf.position.set(sx, 0.92, 2.4);
    root.add(shelf);
    for (let k = 0; k < 6; k++) {
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(0.34, 0.32, 0.34),
        psx.material({ color: snackColors[k % snackColors.length] })
      );
      box.position.set(sx + (sx < 0 ? 0.35 : -0.35), 0.95 + (k % 2) * 0.48, 1.3 + k * 0.44);
      root.add(box);
    }
  }

  return {
    root,
    doors: {
      left: doorL,
      right: doorR,
      setOpen(amount) {
        const slide = Math.max(0, Math.min(1, amount)) * 1.02;
        doorL.position.x = -0.56 - slide;
        doorR.position.x = 0.56 + slide;
      }
    },
    lamp1,
    lamp2,
    tubeMat,
    hotdogs,
    keypadLed: kpLed,
    keypadLedMat: kpLedMat,
    setKeypadState(state) {
      if (state === 'error') kpLedMat.uniforms.uColor.value.set(0xef4444);
      else if (state === 'press') kpLedMat.uniforms.uColor.value.set(0xfacc15);
      else kpLedMat.uniforms.uColor.value.set(0x22c55e);
    },
    note1,
    note2,
    whiteboard,
    animateProps(t) {
      // Roller-grill hot dogs spin lazily
      for (const d of hotdogs) d.rotation.x = t * 1.4;
      // Rain streaks scroll steadily on glass storefront windows
      rainGlassTex.offset.y = (t * 0.45) % 1;
      // Stable fluorescent hum (no aggressive strobing!)
      const gentleHum = 1.0 + 0.01 * Math.sin(t * 4.5);
      psx.shared.pointRange.value = 12.0 * gentleHum;
    }
  };
}
