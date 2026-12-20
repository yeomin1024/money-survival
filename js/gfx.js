// VERSION: v0.2.0 — 2026-12-20 — 건물 미션 메시(단말기/발판/레이저/버튼), 넓은 맵용 안개·카메라 far
// v0.1.0 — 최초 프로토타입: 렌더러, 메시 팩토리, 파티클, 떠오르는 글자, 효과음
(function (MR) {
  'use strict';
  const X = (MR.gfx = {});

  X.init = function (container) {
    const r = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.setSize(container.clientWidth, container.clientHeight);
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(r.domElement);
    X.renderer = r;
    X.camera = new THREE.PerspectiveCamera(50, container.clientWidth / container.clientHeight, 0.5, 1200);
    window.addEventListener('resize', () => {
      r.setSize(container.clientWidth, container.clientHeight);
      X.camera.aspect = container.clientWidth / container.clientHeight;
      X.camera.updateProjectionMatrix();
    });
  };

  X.newScene = function (night) {
    const s = new THREE.Scene();
    s.background = new THREE.Color(night ? 0x0b1026 : 0x8fc6ea);
    s.fog = new THREE.Fog(s.background, 140, 320);
    const hemi = new THREE.HemisphereLight(night ? 0x5a6aa0 : 0xdfefff, night ? 0x1a1a22 : 0x4a5a3a, night ? 0.45 : 1.0);
    s.add(hemi);
    const sun = new THREE.DirectionalLight(night ? 0x9fb3ff : 0xfff1d6, night ? 0.6 : 2.0);
    sun.position.set(40, 80, 30);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = -70; sc.right = 70; sc.top = 70; sc.bottom = -70; sc.near = 1; sc.far = 220;
    sun.shadow.bias = -0.0005;
    s.add(sun); s.add(sun.target);
    X.scene = s; X.sun = sun; X.hemi = hemi; X.night = night;
    X.baseLight = { hemi: hemi.intensity, sun: sun.intensity };
    X.initParticles();
    return s;
  };

  // ---------------------------------------------------------------- 공유 지오메트리/머티리얼
  const GEO = {}, MAT = {};
  function geo() {
    if (GEO.body) return;
    GEO.body = new THREE.CylinderGeometry(0.42, 0.5, 1.1, 10);
    GEO.head = new THREE.SphereGeometry(0.38, 14, 10);
    GEO.limb = new THREE.BoxGeometry(0.22, 0.75, 0.22);
    GEO.leg = new THREE.BoxGeometry(0.26, 0.7, 0.26);
    GEO.cap = new THREE.CylinderGeometry(0.42, 0.42, 0.18, 12);
    GEO.brim = new THREE.BoxGeometry(0.5, 0.05, 0.35);
    GEO.bag = new THREE.BoxGeometry(0.75, 0.5, 0.32);
    GEO.bagStrip = new THREE.BoxGeometry(0.77, 0.08, 0.34);
    GEO.bundle = new THREE.BoxGeometry(0.55, 0.18, 0.3);
    GEO.band = new THREE.BoxGeometry(0.12, 0.2, 0.32);
    GEO.safe = new THREE.BoxGeometry(1.3, 1.3, 1.3);
    GEO.dial = new THREE.CylinderGeometry(0.25, 0.25, 0.08, 12);
    GEO.itembox = new THREE.BoxGeometry(1.0, 1.0, 1.0);
    GEO.ring = new THREE.RingGeometry(0.9, 1.15, 32);
    GEO.pillar = new THREE.CylinderGeometry(1, 1, 120, 20, 1, true);
    GEO.cone = new THREE.ConeGeometry(0.5, 0.9, 4);
    GEO.wheel = new THREE.CylinderGeometry(0.45, 0.45, 0.35, 12);
    MAT.skin = new THREE.MeshStandardMaterial({ color: 0xf1c27d, roughness: 0.7 });
    MAT.dark = new THREE.MeshStandardMaterial({ color: 0x23262b, roughness: 0.8 });
    MAT.bag = new THREE.MeshStandardMaterial({ color: 0x3b2716, roughness: 0.6 });
    MAT.gold = new THREE.MeshStandardMaterial({ color: 0xf4c430, metalness: 0.8, roughness: 0.3, emissive: 0x5a4000 });
    MAT.cash = new THREE.MeshStandardMaterial({ color: 0x4caf50, roughness: 0.6, emissive: 0x0d3010 });
    MAT.band = new THREE.MeshStandardMaterial({ color: 0xf5f0e1 });
    MAT.safe = new THREE.MeshStandardMaterial({ color: 0x5d6770, metalness: 0.6, roughness: 0.35 });
    MAT.safeOpen = new THREE.MeshStandardMaterial({ color: 0x2b2f33, metalness: 0.3, roughness: 0.8 });
    MAT.wheel = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.9 });
    MAT.glass = new THREE.MeshStandardMaterial({ color: 0x1b2a3a, metalness: 0.4, roughness: 0.2 });
    MAT.white = new THREE.MeshStandardMaterial({ color: 0xf2f2f2 });
  }
  X.GEO = GEO; X.MAT = MAT;
  const matCache = {};
  X.mat = (c) => matCache[c] || (matCache[c] = new THREE.MeshStandardMaterial({ color: c, roughness: 0.7 }));

  // ---------------------------------------------------------------- 캐릭터
  // kind: agent | cop | hunter
  X.makeChar = function (color, kind) {
    geo();
    const g = new THREE.Group();
    const body = new THREE.Mesh(GEO.body, X.mat(color)); body.position.y = 1.15;
    const head = new THREE.Mesh(GEO.head, MAT.skin); head.position.y = 1.98;
    const mk = (geom, m, x, y) => {
      const piv = new THREE.Group(); piv.position.set(x, y, 0);
      const mesh = new THREE.Mesh(geom, m); mesh.position.y = -0.35; mesh.castShadow = true;
      piv.add(mesh); g.add(piv); return piv;
    };
    const armL = mk(GEO.limb, X.mat(color), -0.55, 1.6), armR = mk(GEO.limb, X.mat(color), 0.55, 1.6);
    const legMat = kind === 'cop' ? X.mat(0x1d2a4a) : kind === 'hunter' ? X.mat(0x2b2b2b) : MAT.dark;
    const legL = mk(GEO.leg, legMat, -0.2, 0.65), legR = mk(GEO.leg, legMat, 0.2, 0.65);
    body.castShadow = head.castShadow = true;
    g.add(body, head);
    // 모자
    if (kind === 'cop') {
      const cap = new THREE.Mesh(GEO.cap, X.mat(0x14213d)); cap.position.y = 2.32;
      const brim = new THREE.Mesh(GEO.brim, X.mat(0x14213d)); brim.position.set(0, 2.25, 0.3);
      const badge = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.15, 0.05), MAT.gold); badge.position.set(0.18, 1.4, 0.48);
      g.add(cap, brim, badge);
    } else if (kind === 'hunter') {
      const vest = new THREE.Mesh(new THREE.CylinderGeometry(0.47, 0.52, 0.7, 10), X.mat(0xff7a1a)); vest.position.y = 1.25;
      const mask = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.18, 0.1), MAT.dark); mask.position.set(0, 2.02, 0.33);
      g.add(vest, mask);
    } else {
      const mask = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.14, 0.12), MAT.dark); mask.position.set(0, 2.02, 0.32);
      g.add(mask);
    }
    const bagMount = new THREE.Group(); bagMount.position.set(0, 1.25, -0.55); g.add(bagMount);
    g.userData = { body, head, armL, armR, legL, legR, bagMount, phase: Math.random() * 6 };
    X.scene.add(g);
    return g;
  };

  X.makeBag = function () {
    geo();
    const g = new THREE.Group();
    const b = new THREE.Mesh(GEO.bag, MAT.bag); b.castShadow = true;
    const s = new THREE.Mesh(GEO.bagStrip, MAT.gold);
    const h = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.04, 6, 12, Math.PI), MAT.dark); h.position.y = 0.25;
    g.add(b, s, h);
    return g;
  };

  // 캐릭터 애니메이션 (이동 속도 기반)
  X.animChar = function (mesh, speed, dt, punchT, stunned) {
    const u = mesh.userData;
    u.phase += dt * (4 + speed * 1.2);
    const sw = Math.min(1, speed / 6) * 0.9;
    const s = Math.sin(u.phase) * sw;
    u.legL.rotation.x = s; u.legR.rotation.x = -s;
    u.armL.rotation.x = -s * 0.8;
    u.armR.rotation.x = punchT > 0 ? -1.6 : s * 0.8;
    u.armR.rotation.z = punchT > 0 ? 0 : 0;
    u.body.position.y = 1.15 + Math.abs(Math.sin(u.phase)) * 0.06 * Math.min(1, speed / 4);
    u.head.rotation.z = stunned ? Math.sin(performance.now() * 0.02) * 0.4 : 0;
  };

  // ---------------------------------------------------------------- 이름표
  X.makeTag = function (text, color) {
    const c = document.createElement('canvas'); c.width = 256; c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = 'rgba(0,0,0,0.55)';
    g.beginPath(); g.roundRect(8, 8, 240, 48, 20); g.fill();
    g.fillStyle = color; g.font = 'bold 30px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, 128, 34);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true }));
    sp.scale.set(3.2, 0.8, 1); sp.position.y = 3.0; sp.renderOrder = 10;
    return sp;
  };

  // ---------------------------------------------------------------- 탈것
  X.makeCar = function (color, police) {
    geo();
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.8, 4.2), X.mat(color)); body.position.y = 0.75; body.castShadow = true;
    const cab = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.7, 2.1), police ? MAT.white : MAT.glass); cab.position.set(0, 1.45, -0.2); cab.castShadow = true;
    g.add(body, cab);
    for (const [x, z] of [[-1, 1.3], [1, 1.3], [-1, -1.3], [1, -1.3]]) {
      const w = new THREE.Mesh(GEO.wheel, MAT.wheel); w.rotation.z = Math.PI / 2; w.position.set(x, 0.45, z); g.add(w);
    }
    const hl = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.2, 0.05), new THREE.MeshBasicMaterial({ color: 0xfff6c0 })); hl.position.set(0, 0.85, 2.11); g.add(hl);
    if (police) {
      const r = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.2, 0.4), new THREE.MeshBasicMaterial({ color: 0xff2030 })); r.position.set(-0.35, 1.9, -0.2);
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.2, 0.4), new THREE.MeshBasicMaterial({ color: 0x2050ff })); b.position.set(0.35, 1.9, -0.2);
      g.add(r, b); g.userData.siren = [r, b];
    }
    X.scene.add(g);
    return g;
  };
  X.makeVan = function () {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.2, 5), X.mat(0xe8eef5)); body.position.y = 1.4; body.castShadow = true;
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.45, 0.4, 5.02), X.mat(0x1e4fd8)); stripe.position.y = 1.3;
    const cab = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.8, 0.1), MAT.glass); cab.position.set(0, 2.0, 2.52);
    g.add(body, stripe, cab);
    for (const [x, z] of [[-1.1, 1.6], [1.1, 1.6], [-1.1, -1.6], [1.1, -1.6]]) {
      const w = new THREE.Mesh(GEO.wheel, MAT.wheel); w.rotation.z = Math.PI / 2; w.position.set(x, 0.45, z); g.add(w);
    }
    const r = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.2, 0.4), new THREE.MeshBasicMaterial({ color: 0xff2030 })); r.position.set(-0.4, 2.6, 1.5);
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.2, 0.4), new THREE.MeshBasicMaterial({ color: 0x2050ff })); b.position.set(0.4, 2.6, 1.5);
    g.add(r, b); g.userData.siren = [r, b];
    X.scene.add(g);
    return g;
  };
  X.makeHeli = function (color) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.SphereGeometry(1.5, 14, 10), X.mat(color)); body.scale.set(1, 0.9, 1.5); body.position.y = 1.6; body.castShadow = true;
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.35, 4), X.mat(color)); tail.position.set(0, 1.9, -3.2);
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.0, 0.6), X.mat(color)); fin.position.set(0, 2.3, -5.1);
    const glass = new THREE.Mesh(new THREE.SphereGeometry(1.0, 12, 8), MAT.glass); glass.position.set(0, 1.9, 1.2); glass.scale.set(1, 0.8, 0.9);
    const rotor = new THREE.Group(); rotor.position.y = 3.2;
    for (let k = 0; k < 2; k++) {
      const bl = new THREE.Mesh(new THREE.BoxGeometry(9, 0.06, 0.35), MAT.dark); bl.rotation.y = k * Math.PI / 2; rotor.add(bl);
    }
    const skid = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.1, 3), MAT.dark); skid.position.y = 0.1;
    g.add(body, tail, fin, glass, rotor, skid);
    g.userData.rotor = rotor;
    X.scene.add(g);
    return g;
  };

  // ---------------------------------------------------------------- 오브젝트
  X.makeSafe = function () {
    geo();
    const g = new THREE.Group();
    const b = new THREE.Mesh(GEO.safe, MAT.safe); b.position.y = 0.65; b.castShadow = true;
    const d = new THREE.Mesh(GEO.dial, MAT.gold); d.rotation.x = Math.PI / 2; d.position.set(0, 0.75, 0.68);
    g.add(b, d); g.userData.box = b;
    X.scene.add(g);
    return g;
  };
  // ---- v0.2.0 건물 미션 오브젝트
  X.makeTerminal = function () {
    const g = new THREE.Group();
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.1, 0.8), X.mat(0x3d4450)); base.position.y = 0.55; base.castShadow = true;
    const scr = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.75, 0.08), new THREE.MeshStandardMaterial({ color: 0x0b3d2e, emissive: 0x22d3ee, emissiveIntensity: 0.5 }));
    scr.position.set(0, 1.5, 0); scr.rotation.x = -0.3;
    g.add(base, scr); g.userData.screen = scr;
    X.scene.add(g);
    return g;
  };
  X.makePlate = function () {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.4, 0.16, 20), new THREE.MeshStandardMaterial({ color: 0xf4c430, emissive: 0x3a2a00, metalness: 0.4, roughness: 0.4 }));
    m.position.y = 0.08; m.receiveShadow = true;
    X.scene.add(m);
    return m;
  };
  X.makeLaser = function (len) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(len, 0.12, 0.12), new THREE.MeshBasicMaterial({ color: 0xff2244, transparent: true, opacity: 0.9 }));
    X.scene.add(m);
    return m;
  };
  X.makeButton = function () {
    const g = new THREE.Group();
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 0.12, 16), X.mat(0x2f3542)); post.position.y = 0.06;
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.2, 16), new THREE.MeshStandardMaterial({ color: 0xff4757, emissive: 0x550000 }));
    cap.position.y = 0.2;
    g.add(post, cap); g.userData.cap = cap;
    X.scene.add(g);
    return g;
  };
  X.makeItemBox = function (gold) {
    geo();
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g2 = c.getContext('2d');
    g2.fillStyle = gold ? '#f4c430' : '#ff3d7f'; g2.fillRect(0, 0, 64, 64);
    g2.fillStyle = '#fff'; g2.font = 'bold 48px sans-serif'; g2.textAlign = 'center'; g2.textBaseline = 'middle'; g2.fillText('?', 32, 36);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.Mesh(GEO.itembox, new THREE.MeshStandardMaterial({ map: t, emissive: gold ? 0x6a4b00 : 0x5a0a2a, transparent: true, opacity: 0.92 }));
    m.castShadow = true;
    if (gold) m.scale.setScalar(1.6);
    X.scene.add(m);
    return m;
  };
  X.makeBundle = function () {
    geo();
    const g = new THREE.Group();
    g.add(new THREE.Mesh(GEO.bundle, MAT.cash), new THREE.Mesh(GEO.band, MAT.band));
    X.scene.add(g);
    return g;
  };
  X.makePillar = function (color, radius, opacity) {
    geo();
    const m = new THREE.Mesh(GEO.pillar, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: opacity || 0.25, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    m.scale.set(radius, 1, radius); m.position.y = 60;
    X.scene.add(m);
    return m;
  };
  X.makeRing = function (color, r) {
    geo();
    const m = new THREE.Mesh(GEO.ring, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; m.position.y = 0.06; m.scale.setScalar(r);
    X.scene.add(m);
    return m;
  };
  X.makeCone = function (color) {
    geo();
    const m = new THREE.Mesh(GEO.cone, new THREE.MeshBasicMaterial({ color }));
    m.rotation.x = Math.PI;
    return m;
  };
  X.makeSmoke = function () {
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: 0xc9ccd1, transparent: true, opacity: 0.8, depthWrite: false, roughness: 1 });
    for (let k = 0; k < 9; k++) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(MR.lerp(1.8, 3.2, Math.random()), 10, 8), mat);
      s.position.set((Math.random() - 0.5) * 8, 1 + Math.random() * 2.5, (Math.random() - 0.5) * 8);
      g.add(s);
    }
    g.userData.mat = mat;
    X.scene.add(g);
    return g;
  };
  X.makeBanana = function () {
    const m = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.12, 6, 12, Math.PI * 1.2), X.mat(0xf4d03f));
    m.rotation.x = -Math.PI / 2; m.position.y = 0.12;
    X.scene.add(m);
    return m;
  };
  X.makeParachute = function () {
    const g = new THREE.Group();
    const canopy = new THREE.Mesh(new THREE.SphereGeometry(2.2, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xff3d3d, side: THREE.DoubleSide }));
    canopy.position.y = 3.6;
    const crate = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.2, 1.4), X.mat(0x8b5a2b)); crate.position.y = 0.6; crate.castShadow = true;
    g.add(canopy, crate);
    X.scene.add(g);
    return g;
  };
  X.makeBolt = function () {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.25, 8, 6), new THREE.MeshBasicMaterial({ color: 0x7fd4ff }));
    X.scene.add(m);
    return m;
  };
  X.remove = function (o) { if (o && o.parent) o.parent.remove(o); };

  // ---------------------------------------------------------------- 파티클 (InstancedMesh 풀)
  const PN = 900;
  X.initParticles = function () {
    const geo2 = new THREE.PlaneGeometry(0.42, 0.22);
    const m = new THREE.InstancedMesh(geo2, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false }), PN);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false;
    const col = new THREE.Color();
    for (let i = 0; i < PN; i++) m.setColorAt(i, col.set(0xffffff));
    X.scene.add(m);
    X.P = { mesh: m, n: 0, pos: new Float32Array(PN * 3), vel: new Float32Array(PN * 3), life: new Float32Array(PN), rot: new Float32Array(PN * 3), size: new Float32Array(PN), grav: new Float32Array(PN), head: 0 };
  };
  const tmpO = new THREE.Object3D(), tmpC = new THREE.Color();
  X.burst = function (x, y, z, n, colors, speed, opts) {
    const P = X.P; opts = opts || {};
    for (let k = 0; k < n; k++) {
      const i = P.head; P.head = (P.head + 1) % PN;
      const a = Math.random() * Math.PI * 2, up = opts.up != null ? opts.up : 0.6 + Math.random() * 0.8;
      const sp = speed * (0.4 + Math.random() * 0.8);
      P.pos[i * 3] = x; P.pos[i * 3 + 1] = y; P.pos[i * 3 + 2] = z;
      P.vel[i * 3] = Math.cos(a) * sp; P.vel[i * 3 + 1] = up * speed; P.vel[i * 3 + 2] = Math.sin(a) * sp;
      P.rot[i * 3] = Math.random() * 6; P.rot[i * 3 + 1] = Math.random() * 6; P.rot[i * 3 + 2] = Math.random() * 6;
      P.life[i] = opts.life || (1.2 + Math.random() * 0.8);
      P.size[i] = opts.size || 1;
      P.grav[i] = opts.grav != null ? opts.grav : 9;
      P.mesh.setColorAt(i, tmpC.set(colors[k % colors.length]));
    }
    P.mesh.instanceColor.needsUpdate = true;
  };
  X.updateParticles = function (dt) {
    const P = X.P;
    for (let i = 0; i < PN; i++) {
      if (P.life[i] <= 0) { tmpO.scale.setScalar(0); tmpO.updateMatrix(); P.mesh.setMatrixAt(i, tmpO.matrix); continue; }
      P.life[i] -= dt;
      P.vel[i * 3 + 1] -= P.grav[i] * dt;
      P.vel[i * 3] *= 0.985; P.vel[i * 3 + 2] *= 0.985;
      P.pos[i * 3] += P.vel[i * 3] * dt; P.pos[i * 3 + 1] += P.vel[i * 3 + 1] * dt; P.pos[i * 3 + 2] += P.vel[i * 3 + 2] * dt;
      if (P.pos[i * 3 + 1] < 0.05) { P.pos[i * 3 + 1] = 0.05; P.vel[i * 3 + 1] *= -0.3; P.vel[i * 3] *= 0.6; P.vel[i * 3 + 2] *= 0.6; }
      P.rot[i * 3] += dt * 5; P.rot[i * 3 + 2] += dt * 4;
      tmpO.position.set(P.pos[i * 3], P.pos[i * 3 + 1], P.pos[i * 3 + 2]);
      tmpO.rotation.set(P.rot[i * 3], P.rot[i * 3 + 1], P.rot[i * 3 + 2]);
      tmpO.scale.setScalar(P.size[i] * Math.min(1, P.life[i] * 2));
      tmpO.updateMatrix();
      P.mesh.setMatrixAt(i, tmpO.matrix);
    }
    P.mesh.instanceMatrix.needsUpdate = true;
  };

  // ---------------------------------------------------------------- 떠오르는 글자 (DOM)
  const floats = [];
  const v3 = new THREE.Vector3();
  X.float = function (text, pos, color, big) {
    const el = document.createElement('div');
    el.className = 'float' + (big ? ' big' : '');
    el.textContent = text;
    el.style.color = color || '#fff';
    document.getElementById('floats').appendChild(el);
    floats.push({ el, x: pos.x, y: (pos.y || 2) + 1, z: pos.z, life: big ? 1.8 : 1.2, max: big ? 1.8 : 1.2 });
    if (floats.length > 40) { const f = floats.shift(); f.el.remove(); }
  };
  X.updateFloats = function (dt) {
    const cam = X.camera, w = X.renderer.domElement.clientWidth, h = X.renderer.domElement.clientHeight;
    for (let i = floats.length - 1; i >= 0; i--) {
      const f = floats[i];
      f.life -= dt; f.y += dt * 1.5;
      if (f.life <= 0) { f.el.remove(); floats.splice(i, 1); continue; }
      v3.set(f.x, f.y, f.z).project(cam);
      f.el.style.transform = 'translate(-50%,-50%) translate(' + ((v3.x + 1) / 2 * w).toFixed(1) + 'px,' + ((1 - v3.y) / 2 * h).toFixed(1) + 'px)';
      f.el.style.opacity = Math.min(1, f.life / f.max * 2.5).toFixed(2);
    }
  };
  X.clearFloats = function () { while (floats.length) floats.pop().el.remove(); };
  X.toScreen = function (x, y, z) {
    const w = X.renderer.domElement.clientWidth, h = X.renderer.domElement.clientHeight;
    v3.set(x, y, z).project(X.camera);
    return { x: (v3.x + 1) / 2 * w, y: (1 - v3.y) / 2 * h, behind: v3.z > 1 };
  };

  // ---------------------------------------------------------------- 효과음 (WebAudio 신스)
  const S = (X.sfx = { ctx: null, on: true });
  S.init = function () {
    if (S.ctx) return;
    try { S.ctx = new (window.AudioContext || window.webkitAudioContext)(); }
    catch (e) { MR.log.warn('AUDIO', { msg: 'unavailable', err: e.message }); }
  };
  function tone(freq, dur, type, vol, slide, delay) {
    if (!S.ctx || !S.on) return;
    const c = S.ctx, t = c.currentTime + (delay || 0);
    const o = c.createOscillator(), g = c.createGain();
    o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t + dur);
    g.gain.setValueAtTime(vol || 0.15, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(c.destination); o.start(t); o.stop(t + dur + 0.02);
  }
  function noise(dur, vol) {
    if (!S.ctx || !S.on) return;
    const c = S.ctx, b = c.createBuffer(1, Math.floor(c.sampleRate * dur), c.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    const src = c.createBufferSource(), g = c.createGain(); g.gain.value = vol || 0.2;
    src.buffer = b; src.connect(g); g.connect(c.destination); src.start();
  }
  S.coin = () => { tone(988, 0.08, 'square', 0.06); tone(1319, 0.14, 'square', 0.06, null, 0.07); };
  S.hit = () => { noise(0.12, 0.25); tone(140, 0.12, 'sine', 0.25, 0.5); };
  S.whoosh = () => { tone(500, 0.18, 'sawtooth', 0.05, 0.3); };
  S.boom = () => { noise(0.6, 0.4); tone(80, 0.6, 'sine', 0.4, 0.4); };
  S.alarm = () => { for (let k = 0; k < 4; k++) tone(k % 2 ? 700 : 950, 0.18, 'square', 0.06, null, k * 0.2); };
  S.item = () => { for (let k = 0; k < 5; k++) tone(500 + k * 120, 0.06, 'triangle', 0.08, null, k * 0.05); };
  S.fanfare = () => { [523, 659, 784, 1047, 1319].forEach((f, k) => tone(f, 0.35, 'triangle', 0.12, null, k * 0.12)); };
  S.bad = () => { tone(300, 0.3, 'sawtooth', 0.08, 0.5); };
  S.perfect = () => { tone(1568, 0.25, 'sine', 0.1); tone(2093, 0.3, 'sine', 0.08, null, 0.08); };
})(window.MR = window.MR || {});
