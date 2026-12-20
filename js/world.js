// VERSION: v0.1.0 — 2026-12-20 — 최초 프로토타입: 시드 기반 도시 생성, 충돌, 내비 그리드(A*)
(function (MR) {
  'use strict';
  const CFG = MR.CFG;
  const W = (MR.world = {});

  // 도로 사이 블록 구간 (도로 중심 ±5 제외)
  function intervals() {
    const r = CFG.ROADS, h = CFG.ROAD_W / 2, M = CFG.MAP;
    const out = [[-M, r[0] - h]];
    for (let i = 0; i < r.length - 1; i++) out.push([r[i] + h, r[i + 1] - h]);
    out.push([r[r.length - 1] + h, M]);
    return out;
  }

  const PALETTE = [0xd9c7a6, 0xb7c4cf, 0xc98b6b, 0x9fb59a, 0xe2d6c2, 0x8fa3b8, 0xd4a373, 0xa7a29a, 0xc6b9d6, 0xe8c87a];

  // ---------------------------------------------------------------- 텍스처
  // 4m×4m 타일 하나에 창문 2×2. lit=true 는 야간/정전용 발광 맵 (일부 창만 켜짐)
  function windowTexture(lit) {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = lit ? '#000' : '#fff';
    g.fillRect(0, 0, 128, 128);
    const on = [1, 0, 0, 1];
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
      const x = 14 + i * 64, y = 12 + j * 64;
      if (lit) { if (!on[i * 2 + j]) continue; g.fillStyle = '#ffcf7a'; }
      else g.fillStyle = '#5b6b7c';
      g.fillRect(x, y, 36, 40);
      if (!lit) { g.fillStyle = '#9fb3c8'; g.fillRect(x + 4, y + 4, 10, 32); }
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  // ---------------------------------------------------------------- 생성
  W.build = function (scene, rng, mut) {
    const t0 = performance.now();
    const M = CFG.MAP, R = CFG.ROADS, H = CFG.ROAD_W / 2;
    const iv = intervals();
    const world = {
      boxes: [], blocks: [], safeSpots: [], roadSpots: [], meshes: [],
      buildingMeshes: [], specials: {}, exits: [], grid: null,
    };

    // 블록 목록
    for (let i = 0; i < iv.length; i++) for (let j = 0; j < iv.length; j++) {
      const inner = i > 0 && i < iv.length - 1 && j > 0 && j < iv.length - 1;
      world.blocks.push({ i, j, x0: iv[i][0], x1: iv[i][1], z0: iv[j][0], z1: iv[j][1], inner, type: 'build' });
    }
    // 특수 블록 배치 (안쪽 16개 중)
    const inners = rng.shuffle(world.blocks.filter(b => b.inner));
    const central = inners.filter(b => (b.i === 2 || b.i === 3) && (b.j === 2 || b.j === 3));
    const bank = central[0];
    bank.type = 'bank';
    const rest = inners.filter(b => b !== bank);
    // 경찰서/은신처/헬기장은 은행과 멀리
    rest.sort((a, b) => (Math.abs(b.i - bank.i) + Math.abs(b.j - bank.j)) - (Math.abs(a.i - bank.i) + Math.abs(a.j - bank.j)));
    rest[0].type = 'police';
    rest[1].type = 'hideout';
    rest[rng.int(2, 5)].type = 'helipad';
    let parks = 0;
    for (const b of rng.shuffle(world.blocks.slice())) {
      if (b.type !== 'build') continue;
      if (parks < 5 && rng.chance(0.3)) { b.type = 'park'; parks++; }
    }

    // ---- 바닥 캔버스 (도로/인도/잔디) — 미니맵에도 재사용
    const SZ = 1024, px = SZ / (2 * M);
    const gc = document.createElement('canvas');
    gc.width = gc.height = SZ;
    const g = gc.getContext('2d');
    const toPx = (v) => (v + M) * px;
    g.fillStyle = '#3a3f46';
    g.fillRect(0, 0, SZ, SZ);
    // 차선
    g.strokeStyle = '#e9d36a'; g.lineWidth = 1.5; g.setLineDash([10, 10]);
    for (const r of R) {
      g.beginPath(); g.moveTo(toPx(r), 0); g.lineTo(toPx(r), SZ); g.stroke();
      g.beginPath(); g.moveTo(0, toPx(r)); g.lineTo(SZ, toPx(r)); g.stroke();
    }
    g.setLineDash([]);
    // 횡단보도
    g.fillStyle = '#d8d8d8';
    for (const rx of R) for (const rz of R) {
      for (let k = -4; k <= 4; k += 2) {
        g.fillRect(toPx(rx + k - 0.4), toPx(rz - H - 2.2), 0.8 * px, 1.8 * px);
        g.fillRect(toPx(rx + k - 0.4), toPx(rz + H + 0.4), 0.8 * px, 1.8 * px);
        g.fillRect(toPx(rx - H - 2.2), toPx(rz + k - 0.4), 1.8 * px, 0.8 * px);
        g.fillRect(toPx(rx + H + 0.4), toPx(rz + k - 0.4), 1.8 * px, 0.8 * px);
      }
    }
    const blockColor = { build: '#b9b3a8', bank: '#d9cfae', police: '#aab6c8', hideout: '#6d655c', helipad: '#9aa0a6', park: '#5f9a4e' };
    for (const b of world.blocks) {
      g.fillStyle = blockColor[b.type];
      g.fillRect(toPx(b.x0), toPx(b.z0), (b.x1 - b.x0) * px, (b.z1 - b.z0) * px);
      if (b.type === 'park') {
        g.fillStyle = '#c9b98f';
        const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
        g.fillRect(toPx(cx - 1), toPx(b.z0), 2 * px, (b.z1 - b.z0) * px);
        g.fillRect(toPx(b.x0), toPx(cz - 1), (b.x1 - b.x0) * px, 2 * px);
      }
      if (b.type === 'helipad') {
        const cx = toPx((b.x0 + b.x1) / 2), cz = toPx((b.z0 + b.z1) / 2);
        g.fillStyle = '#2f3338'; g.beginPath(); g.arc(cx, cz, 9 * px, 0, 7); g.fill();
        g.strokeStyle = '#f4d03f'; g.lineWidth = 3; g.beginPath(); g.arc(cx, cz, 8 * px, 0, 7); g.stroke();
        g.fillStyle = '#fff'; g.font = 'bold ' + Math.round(10 * px) + 'px sans-serif';
        g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('H', cx, cz);
      }
    }
    const gtex = new THREE.CanvasTexture(gc);
    gtex.colorSpace = THREE.SRGBColorSpace;
    gtex.anisotropy = 4;
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(2 * M, 2 * M), new THREE.MeshStandardMaterial({ map: gtex, roughness: 0.95 }));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);
    world.meshes.push(ground);
    // 맵 밖 바닥
    const outer = new THREE.Mesh(new THREE.PlaneGeometry(1200, 1200), new THREE.MeshStandardMaterial({ color: 0x2a3b2a, roughness: 1 }));
    outer.rotation.x = -Math.PI / 2; outer.position.y = -0.05;
    scene.add(outer); world.meshes.push(outer);

    // ---- 건물
    const winTex = windowTexture(false), litTex = windowTexture(true);
    world.winMats = [];
    const addBox = (x0, x1, z0, z1, h, color, opts) => {
      opts = opts || {};
      const w = x1 - x0, d = z1 - z0;
      const geo = new THREE.BoxGeometry(w, h, d);
      if (!opts.plain) {
        // 창문 텍스처가 4m 간격으로 반복되도록 UV 스케일 (px,nx: 깊이×높이 / pz,nz: 너비×높이)
        const uv = geo.attributes.uv;
        for (let f = 0; f < 6; f++) {
          if (f === 2 || f === 3) continue;
          const su = (f < 2 ? d : w) / 4, sv = h / 4;
          for (let k = 0; k < 4; k++) {
            const idx = f * 4 + k;
            uv.setXY(idx, uv.getX(idx) * su, uv.getY(idx) * sv);
          }
        }
      }
      const side = new THREE.MeshStandardMaterial({
        color, map: opts.plain ? null : winTex, roughness: 0.85,
        emissive: 0xffd27a, emissiveMap: opts.plain ? null : litTex, emissiveIntensity: 0,
      });
      const roof = new THREE.MeshStandardMaterial({ color: new THREE.Color(color).multiplyScalar(0.7), roughness: 0.9 });
      const mats = [side, side, roof, roof, side, side];
      const m = new THREE.Mesh(geo, mats);
      m.position.set((x0 + x1) / 2, h / 2, (z0 + z1) / 2);
      m.castShadow = true; m.receiveShadow = true;
      m.userData.mats = [side, roof];
      scene.add(m);
      world.meshes.push(m);
      if (!opts.noFade) world.buildingMeshes.push(m);
      if (!opts.plain) world.winMats.push(side);
      if (!opts.noCollide) world.boxes.push({ x0, x1, z0, z1, h, mesh: m });
      return m;
    };
    world.addBox = addBox;

    const treeGeoT = new THREE.CylinderGeometry(0.25, 0.35, 2.2, 6);
    const treeGeoC = new THREE.IcosahedronGeometry(1.6, 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4a2b });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x3f8f3a, flatShading: true });

    for (const b of world.blocks) {
      const x0 = b.x0 + 2, x1 = b.x1 - 2, z0 = b.z0 + 2, z1 = b.z1 - 2;
      const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
      if (b.type === 'build') {
        // 1~4개 필지로 분할
        const lots = [[x0, x1, z0, z1]];
        const splits = rng.int(0, 2);
        for (let s = 0; s < splits; s++) {
          lots.sort((p, q) => ((q[1] - q[0]) * (q[3] - q[2])) - ((p[1] - p[0]) * (p[3] - p[2])));
          const L = lots.shift();
          const w = L[1] - L[0], d = L[3] - L[2];
          if (w >= d && w > 12) {
            const m = rng.range(L[0] + 5, L[1] - 5);
            lots.push([L[0], m - 2, L[2], L[3]], [m + 2, L[1], L[2], L[3]]);
          } else if (d > 12) {
            const m = rng.range(L[2] + 5, L[3] - 5);
            lots.push([L[0], L[1], L[2], m - 2], [L[0], L[1], m + 2, L[3]]);
          } else lots.push(L);
        }
        for (const L of lots) {
          const hmax = b.inner ? 20 : 12;
          addBox(L[0], L[1], L[2], L[3], rng.range(5, hmax), rng.pick(PALETTE));
        }
      } else if (b.type === 'park') {
        const n = rng.int(5, 9);
        for (let k = 0; k < n; k++) {
          const tx = rng.range(x0 + 1, x1 - 1), tz = rng.range(z0 + 1, z1 - 1);
          if (Math.abs(tx - cx) < 2.5 || Math.abs(tz - cz) < 2.5) continue; // 산책로 비움
          const tr = new THREE.Mesh(treeGeoT, trunkMat); tr.position.set(tx, 1.1, tz); tr.castShadow = true;
          const cr = new THREE.Mesh(treeGeoC, leafMat); cr.position.set(tx, 3.1, tz); cr.castShadow = true;
          scene.add(tr, cr); world.meshes.push(tr, cr);
          world.boxes.push({ x0: tx - 0.4, x1: tx + 0.4, z0: tz - 0.4, z1: tz + 0.4, h: 4, tree: true });
        }
      } else if (b.type === 'bank') {
        // 은행: 뒤쪽 건물 + 앞마당에 금고 문
        const bx0 = cx - 8, bx1 = cx + 8, bz0 = cz - 9, bz1 = cz + 1;
        const m = addBox(bx0, bx1, bz0, bz1, 11, 0xe8dcb5, { plain: true });
        // 기둥
        const colGeo = new THREE.CylinderGeometry(0.5, 0.5, 9, 10);
        const colMat = new THREE.MeshStandardMaterial({ color: 0xf5efe0 });
        for (let k = -3; k <= 3; k += 2) {
          const c = new THREE.Mesh(colGeo, colMat); c.position.set(cx + k * 2, 4.5, bz1 + 1); c.castShadow = true;
          scene.add(c); world.meshes.push(c);
        }
        const sign = makeSign('BANK  금고', '#1d2b53', '#f4d03f');
        sign.position.set(cx, 10, bz1 + 0.05); scene.add(sign); world.meshes.push(sign);
        world.specials.bank = { x: cx, z: bz1 + 5, block: b, door: { x: cx, z: bz1 + 0.6 } };
        void m;
      } else if (b.type === 'police') {
        addBox(cx - 9, cx + 9, cz - 9, cz + 1, 9, 0x8fa8c8, { plain: true });
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(18.2, 1, 10.2), new THREE.MeshStandardMaterial({ color: 0x1e4fd8 }));
        stripe.position.set(cx, 6, cz - 4); scene.add(stripe); world.meshes.push(stripe);
        const sign = makeSign('POLICE  경찰서', '#1e4fd8', '#ffffff');
        sign.position.set(cx, 8, cz + 1.05); scene.add(sign); world.meshes.push(sign);
        world.specials.police = { x: cx, z: cz + 5, block: b };
      } else if (b.type === 'hideout') {
        addBox(cx - 8, cx + 8, cz - 8, cz + 0, 6, 0x4b4037, { plain: true });
        const sign = makeSign('HUNTERS  은신처', '#ff7a1a', '#111111');
        sign.position.set(cx, 5, cz + 0.05); scene.add(sign); world.meshes.push(sign);
        world.specials.hideout = { x: cx, z: cz + 5, block: b };
      } else if (b.type === 'helipad') {
        world.specials.helipad = { x: cx, z: cz, block: b };
      }
    }

    // ---- 맵 경계 벽 (시각)
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x55606b });
    for (const s of [-1, 1]) {
      const a = new THREE.Mesh(new THREE.BoxGeometry(2 * M + 2, 2, 1), wallMat); a.position.set(0, 1, s * (M + 0.5));
      const c = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 2 * M + 2), wallMat); c.position.set(s * (M + 0.5), 1, 0);
      scene.add(a, c); world.meshes.push(a, c);
    }

    // ---- 공간 해시
    world.hash = new Map();
    const HC = 10;
    world.boxes.forEach((bx, idx) => {
      for (let i = Math.floor(bx.x0 / HC); i <= Math.floor(bx.x1 / HC); i++)
        for (let j = Math.floor(bx.z0 / HC); j <= Math.floor(bx.z1 / HC); j++) {
          const k = i + ',' + j;
          if (!world.hash.has(k)) world.hash.set(k, []);
          world.hash.get(k).push(idx);
        }
    });
    world.HC = HC;

    // ---- 내비 그리드
    buildGrid(world);

    // ---- 금고/아이템/차량 후보 위치
    for (const b of world.blocks) {
      if (b.type === 'bank') continue;
      for (let k = 0; k < 6; k++) {
        // 블록 가장자리 인도 (가장자리에서 1m)
        const side = rng.int(0, 3);
        const x = side < 2 ? rng.range(b.x0 + 2, b.x1 - 2) : (side === 2 ? b.x0 + 1 : b.x1 - 1);
        const z = side >= 2 ? rng.range(b.z0 + 2, b.z1 - 2) : (side === 0 ? b.z0 + 1 : b.z1 - 1);
        if (Math.abs(x) > M - 3 || Math.abs(z) > M - 3) continue;
        if (!W.blockedAt(world, x, z, 1.2)) world.safeSpots.push({ x, z, block: b });
      }
      if (b.type === 'park' || b.type === 'helipad') {
        for (let k = 0; k < 3; k++) {
          const x = rng.range(b.x0 + 3, b.x1 - 3), z = rng.range(b.z0 + 3, b.z1 - 3);
          if (!W.blockedAt(world, x, z, 1.5)) world.safeSpots.push({ x, z, block: b });
        }
      }
    }
    for (let k = 0; k < 400; k++) {
      const r = rng.pick(R), along = rng.range(-M + 6, M - 6), lane = rng.pick([-2.5, 2.5]);
      if (rng.chance(0.5)) world.roadSpots.push({ x: r + lane, z: along, dir: 0 });
      else world.roadSpots.push({ x: along, z: r + lane, dir: Math.PI / 2 });
    }

    // ---- 출구 후보 (도로 끝)
    const ends = [];
    for (const r of R.slice(1, 4)) {
      ends.push({ x: r, z: -M + 6, side: '북' }, { x: r, z: M - 6, side: '남' });
      ends.push({ x: -M + 6, z: r, side: '서' }, { x: M - 6, z: r, side: '동' });
    }
    const names = ['항구 부두', '고속도로 터널', '비밀 활주로', '하수구 출구'];
    rng.shuffle(ends);
    const bk = world.specials.bank;
    ends.sort((a, b) => MR.dist2(b, bk) - MR.dist2(a, bk)); // 은행에서 먼 곳 우선
    const pickEnds = [];
    for (const e of ends) {
      if (pickEnds.every(p => MR.dist(p, e) > 70)) pickEnds.push(e);
      if (pickEnds.length === 4) break;
    }
    pickEnds.forEach((e, i) => world.exits.push({ x: e.x, z: e.z, name: names[i] + ' (' + e.side + ')' }));

    world.groundCanvas = gc;
    MR.log.info('WORLD', {
      seed: rng.seed, blocks: world.blocks.length, colliders: world.boxes.length, buildings: world.buildingMeshes.length,
      safeSpots: world.safeSpots.length, exits: world.exits.length, parks,
      bank: bk.x.toFixed(0) + ',' + bk.z.toFixed(0), ms: Math.round(performance.now() - t0),
    });
    return world;
  };

  function makeSign(text, bg, fg) {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 96;
    const g = c.getContext('2d');
    g.fillStyle = bg; g.fillRect(0, 0, 512, 96);
    g.fillStyle = fg; g.font = 'bold 54px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, 256, 50);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(10, 1.9), new THREE.MeshBasicMaterial({ map: t }));
    return m;
  }
  W.makeSign = makeSign;

  // ---------------------------------------------------------------- 충돌
  W.nearBoxes = function (world, x, z, r) {
    const HC = world.HC, out = new Set();
    for (let i = Math.floor((x - r) / HC); i <= Math.floor((x + r) / HC); i++)
      for (let j = Math.floor((z - r) / HC); j <= Math.floor((z + r) / HC); j++) {
        const l = world.hash.get(i + ',' + j);
        if (l) for (const id of l) out.add(id);
      }
    return out;
  };
  W.blockedAt = function (world, x, z, r) {
    for (const id of W.nearBoxes(world, x, z, r)) {
      const b = world.boxes[id];
      if (x > b.x0 - r && x < b.x1 + r && z > b.z0 - r && z < b.z1 + r) return true;
    }
    return false;
  };
  // 원(위치 p, 반경 r)을 건물 밖으로 밀어냄. 충돌했으면 true
  W.resolve = function (world, p, r) {
    let hit = false;
    const M = CFG.MAP - 0.5;
    for (const id of W.nearBoxes(world, p.x, p.z, r + 1)) {
      const b = world.boxes[id];
      const cx = MR.clamp(p.x, b.x0, b.x1), cz = MR.clamp(p.z, b.z0, b.z1);
      const dx = p.x - cx, dz = p.z - cz, d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue;
      hit = true;
      if (d2 > 1e-6) {
        const d = Math.sqrt(d2), push = r - d;
        p.x += (dx / d) * push; p.z += (dz / d) * push;
      } else {
        // 중심이 상자 안: 가장 얕은 축으로 밀기
        const l = p.x - b.x0, rr = b.x1 - p.x, t = p.z - b.z0, bb = b.z1 - p.z;
        const m = Math.min(l, rr, t, bb);
        if (m === l) p.x = b.x0 - r; else if (m === rr) p.x = b.x1 + r; else if (m === t) p.z = b.z0 - r; else p.z = b.z1 + r;
      }
    }
    if (p.x < -M + r) { p.x = -M + r; hit = true; }
    if (p.x > M - r) { p.x = M - r; hit = true; }
    if (p.z < -M + r) { p.z = -M + r; hit = true; }
    if (p.z > M - r) { p.z = M - r; hit = true; }
    return hit;
  };

  // ---------------------------------------------------------------- 내비 그리드 + A*
  const CELL = 2.5;
  function buildGrid(world) {
    const M = CFG.MAP, N = Math.round((2 * M) / CELL);
    const blocked = new Uint8Array(N * N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = -M + (i + 0.5) * CELL, z = -M + (j + 0.5) * CELL;
      if (W.blockedAt(world, x, z, 0.9) || Math.abs(x) > M - 1.5 || Math.abs(z) > M - 1.5) blocked[j * N + i] = 1;
    }
    world.grid = { N, CELL, blocked, g: new Float32Array(N * N), came: new Int32Array(N * N), stamp: new Uint32Array(N * N), closed: new Uint32Array(N * N), run: 1 };
    let nb = 0; for (let k = 0; k < blocked.length; k++) nb += blocked[k];
    MR.log.info('WORLD', { msg: 'navgrid', cells: N * N, blocked: nb, cell: CELL });
  }
  function cellOf(grid, x, z) {
    const M = CFG.MAP;
    return [MR.clamp(Math.floor((x + M) / grid.CELL), 0, grid.N - 1), MR.clamp(Math.floor((z + M) / grid.CELL), 0, grid.N - 1)];
  }
  function nearestFree(grid, i, j) {
    const N = grid.N;
    if (!grid.blocked[j * N + i]) return [i, j];
    for (let r = 1; r < 8; r++)
      for (let di = -r; di <= r; di++) for (let dj = -r; dj <= r; dj++) {
        const a = i + di, b = j + dj;
        if (a >= 0 && b >= 0 && a < N && b < N && !grid.blocked[b * N + a]) return [a, b];
      }
    return [i, j];
  }
  W.losClear = function (world, a, b) {
    const grid = world.grid, d = MR.dist(a, b), steps = Math.ceil(d / 1.0);
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      const [i, j] = cellOf(grid, a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t);
      if (grid.blocked[j * grid.N + i]) return false;
    }
    return true;
  };
  W.stats = { astar: 0, expanded: 0 };
  // 결과: [{x,z}, ...] (시작점 제외, 목표 포함). 실패 시 [목표]
  W.findPath = function (world, from, to) {
    const grid = world.grid, N = grid.N, M = CFG.MAP, C = grid.CELL;
    W.stats.astar++;
    if (W.losClear(world, from, to)) return [{ x: to.x, z: to.z }];
    let [si, sj] = nearestFree(grid, ...cellOf(grid, from.x, from.z));
    let [ti, tj] = nearestFree(grid, ...cellOf(grid, to.x, to.z));
    const run = ++grid.run, start = sj * N + si, goal = tj * N + ti;
    const heap = [], hpush = (f, n) => {
      heap.push([f, n]); let i = heap.length - 1;
      while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; }
    }, hpop = () => {
      const top = heap[0], last = heap.pop();
      if (heap.length) {
        heap[0] = last; let i = 0;
        for (;;) {
          const l = 2 * i + 1, r = l + 1; let m = i;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
          if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m;
        }
      }
      return top;
    };
    const h = (n) => { const dx = Math.abs((n % N) - ti), dz = Math.abs(((n / N) | 0) - tj); return Math.max(dx, dz) + 0.414 * Math.min(dx, dz); };
    grid.stamp[start] = run; grid.g[start] = 0; grid.came[start] = -1;
    hpush(h(start), start);
    let found = false, exp = 0;
    const DIRS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]];
    while (heap.length && exp < 7000) {
      const [, n] = hpop();
      if (grid.closed[n] === run) continue;
      grid.closed[n] = run; exp++;
      if (n === goal) { found = true; break; }
      const ci = n % N, cj = (n / N) | 0;
      for (const [di, dj, cost] of DIRS) {
        const a = ci + di, b = cj + dj;
        if (a < 0 || b < 0 || a >= N || b >= N) continue;
        const m = b * N + a;
        if (grid.blocked[m]) continue;
        if (di && dj && (grid.blocked[cj * N + a] || grid.blocked[b * N + ci])) continue; // 모서리 끼임 방지
        const ng = grid.g[n] + cost;
        if (grid.stamp[m] !== run || ng < grid.g[m]) {
          grid.stamp[m] = run; grid.g[m] = ng; grid.came[m] = n;
          hpush(ng + h(m), m);
        }
      }
    }
    W.stats.expanded += exp;
    if (!found) return [{ x: to.x, z: to.z }];
    const cells = [];
    for (let n = goal; n !== -1 && n !== start; n = grid.came[n]) cells.push(n);
    cells.reverse();
    const pts = cells.map(n => ({ x: -M + ((n % N) + 0.5) * C, z: -M + (((n / N) | 0) + 0.5) * C }));
    pts.push({ x: to.x, z: to.z });
    // LOS 스무딩
    const out = [];
    let cur = from, k = 0;
    while (k < pts.length) {
      let far = k;
      for (let m = pts.length - 1; m > k; m--) if (W.losClear(world, cur, pts[m])) { far = m; break; }
      out.push(pts[far]); cur = pts[far]; k = far + 1;
    }
    return out;
  };
  W.randomRoadPoint = function (rng, far, minD) {
    for (let k = 0; k < 40; k++) {
      const r = rng.pick(CFG.ROADS), a = rng.range(-CFG.MAP + 8, CFG.MAP - 8);
      const p = rng.chance(0.5) ? { x: r, z: a } : { x: a, z: r };
      if (!far || MR.dist(p, far) >= minD) return p;
    }
    return { x: 0, z: 0 };
  };
})(window.MR = window.MR || {});
