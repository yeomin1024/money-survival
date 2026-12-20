// VERSION: v0.2.0 — 2026-12-20 — 넓은 맵(720m×720m, 도심/외곽/들판), 중앙 미션 건물(잠긴 방 6개 + 미션 + 창문 탈출구), 동적 문 충돌, 2m 내비 그리드 + 타입드 배열 A*
// v0.1.0 — 200m 맵, 6×6 블록, 2.5m 그리드
(function (MR) {
  'use strict';
  const CFG = MR.CFG;
  const W = (MR.world = {});

  // 도로 사이 블록 구간
  function intervals() {
    const r = CFG.ROADS, h = CFG.ROAD_W / 2, M = CFG.MAP;
    const out = [[-M, r[0] - h]];
    for (let i = 0; i < r.length - 1; i++) out.push([r[i] + h, r[i + 1] - h]);
    out.push([r[r.length - 1] + h, M]);
    return out;
  }
  const PL = () => CFG.PLAZA - CFG.ROAD_W / 2; // 광장 안쪽 반경(85)
  W.inPlaza = (x, z) => Math.abs(x) < PL() && Math.abs(z) < PL();
  W.inBuilding = (world, p) => { const H = world.heist; return Math.abs(p.x) < H.bx && Math.abs(p.z) < H.bz; };

  const PALETTE = [0xd9c7a6, 0xb7c4cf, 0xc98b6b, 0x9fb59a, 0xe2d6c2, 0x8fa3b8, 0xd4a373, 0xa7a29a, 0xc6b9d6, 0xe8c87a];
  const HOUSE = [0xe8d5b5, 0xf0e6d2, 0xc9a27e, 0xb5c7a8, 0xd8b4a0];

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

  // ================================================================ 생성
  W.build = function (scene, rng) {
    const t0 = performance.now();
    const M = CFG.MAP, R = CFG.ROADS, H = CFG.ROAD_W / 2, P = PL();
    const iv = intervals();
    const world = { boxes: [], blocks: [], roadSpots: [], parking: [], meshes: [], buildingMeshes: [], specials: {}, exits: [], helipads: [], grid: null };

    // ---- 블록 (광장 안은 제외)
    for (let i = 0; i < iv.length; i++) for (let j = 0; j < iv.length; j++) {
      const b = { i, j, x0: iv[i][0], x1: iv[i][1], z0: iv[j][0], z1: iv[j][1] };
      b.cx = (b.x0 + b.x1) / 2; b.cz = (b.z0 + b.z1) / 2;
      if (W.inPlaza(b.cx, b.cz)) continue;
      b.ring = Math.max(Math.abs(b.cx), Math.abs(b.cz));
      b.zone = b.ring < 180 ? 'down' : b.ring < 270 ? 'mid' : 'out';
      const r = rng.next();
      b.type = b.zone === 'down' ? (r < 0.1 ? 'park' : 'build') : b.zone === 'mid' ? (r < 0.2 ? 'park' : 'build') : (r < 0.35 ? 'field' : r < 0.55 ? 'park' : 'house');
      world.blocks.push(b);
    }
    const pickBlock = (f) => { const c = rng.shuffle(world.blocks.filter(f)); return c[0]; };
    const pol = pickBlock(b => b.ring > 120 && b.ring < 220); pol.type = 'police';
    const hid = pickBlock(b => b.zone === 'out' && b.type !== 'police'); hid.type = 'hideout';
    const hp1 = pickBlock(b => b.zone === 'mid' && b.type === 'build'); hp1.type = 'helipad';
    const hp2 = pickBlock(b => b.zone === 'out' && b.type !== 'hideout' && MR.dist({ x: b.cx, z: b.cz }, { x: hp1.cx, z: hp1.cz }) > 250); if (hp2) hp2.type = 'helipad';

    // ---- 바닥 캔버스 (미니맵에도 재사용)
    const SZ = 2048, px = SZ / (2 * M);
    const gc = document.createElement('canvas');
    gc.width = gc.height = SZ;
    const g = gc.getContext('2d');
    const toPx = (v) => (v + M) * px;
    g.fillStyle = '#4a7a3c'; g.fillRect(0, 0, SZ, SZ);
    // 도로 (광장 관통 구간 제외)
    const roadSegs = [];
    for (const r of R) {
      const segs = Math.abs(r) < CFG.PLAZA ? [[-M, -P], [P, M]] : [[-M, M]];
      for (const [a, b] of segs) { roadSegs.push({ vert: true, r, a, b }, { vert: false, r, a, b }); }
    }
    world.roadSegs = roadSegs;
    g.fillStyle = '#3a3f46';
    for (const s of roadSegs) {
      if (s.vert) g.fillRect(toPx(s.r - H), toPx(s.a), CFG.ROAD_W * px, (s.b - s.a) * px);
      else g.fillRect(toPx(s.a), toPx(s.r - H), (s.b - s.a) * px, CFG.ROAD_W * px);
    }
    g.strokeStyle = '#e9d36a'; g.lineWidth = 1.5; g.setLineDash([8, 8]);
    for (const s of roadSegs) {
      g.beginPath();
      if (s.vert) { g.moveTo(toPx(s.r), toPx(s.a)); g.lineTo(toPx(s.r), toPx(s.b)); }
      else { g.moveTo(toPx(s.a), toPx(s.r)); g.lineTo(toPx(s.b), toPx(s.r)); }
      g.stroke();
    }
    g.setLineDash([]);
    // 광장
    g.fillStyle = '#b9b1a1'; g.fillRect(toPx(-P), toPx(-P), 2 * P * px, 2 * P * px);
    g.strokeStyle = '#ffffff'; g.lineWidth = 1;
    for (let x = -80; x <= 80; x += 6) { g.beginPath(); g.moveTo(toPx(x), toPx(-80)); g.lineTo(toPx(x), toPx(-68)); g.stroke(); g.beginPath(); g.moveTo(toPx(x), toPx(68)); g.lineTo(toPx(x), toPx(80)); g.stroke(); }
    const blockColor = { build: '#b9b3a8', police: '#aab6c8', hideout: '#6d655c', helipad: '#9aa0a6', park: '#5f9a4e', field: '#7fa857', house: '#a9b88f' };
    for (const b of world.blocks) {
      g.fillStyle = blockColor[b.type];
      g.fillRect(toPx(b.x0), toPx(b.z0), (b.x1 - b.x0) * px, (b.z1 - b.z0) * px);
      if (b.type === 'park') {
        g.fillStyle = '#c9b98f';
        g.fillRect(toPx(b.cx - 1), toPx(b.z0), 2 * px, (b.z1 - b.z0) * px);
        g.fillRect(toPx(b.x0), toPx(b.cz - 1), (b.x1 - b.x0) * px, 2 * px);
      }
      if (b.type === 'field') {
        g.strokeStyle = 'rgba(90,120,50,0.6)'; g.lineWidth = 1;
        for (let x = b.x0 + 3; x < b.x1; x += 4) { g.beginPath(); g.moveTo(toPx(x), toPx(b.z0 + 2)); g.lineTo(toPx(x), toPx(b.z1 - 2)); g.stroke(); }
      }
      if (b.type === 'helipad') {
        const cx = toPx(b.cx), cz = toPx(b.cz);
        g.fillStyle = '#2f3338'; g.beginPath(); g.arc(cx, cz, 9 * px, 0, 7); g.fill();
        g.strokeStyle = '#f4d03f'; g.lineWidth = 3; g.beginPath(); g.arc(cx, cz, 8 * px, 0, 7); g.stroke();
        g.fillStyle = '#fff'; g.font = 'bold ' + Math.round(10 * px) + 'px sans-serif';
        g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('H', cx, cz);
      }
    }
    const gtex = new THREE.CanvasTexture(gc);
    gtex.colorSpace = THREE.SRGBColorSpace; gtex.anisotropy = 8;
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(2 * M, 2 * M), new THREE.MeshStandardMaterial({ map: gtex, roughness: 0.95 }));
    ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
    scene.add(ground); world.meshes.push(ground);
    const outer = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000), new THREE.MeshStandardMaterial({ color: 0x2a3b2a, roughness: 1 }));
    outer.rotation.x = -Math.PI / 2; outer.position.y = -0.05;
    scene.add(outer); world.meshes.push(outer);

    // ---- 건물 박스
    const winTex = windowTexture(false), litTex = windowTexture(true);
    world.winMats = [];
    const addBox = (x0, x1, z0, z1, h, color, opts) => {
      opts = opts || {};
      const w = x1 - x0, d = z1 - z0;
      const geo = new THREE.BoxGeometry(w, h, d);
      if (!opts.plain) {
        const uv = geo.attributes.uv;
        for (let f = 0; f < 6; f++) {
          if (f === 2 || f === 3) continue;
          const su = (f < 2 ? d : w) / 4, sv = h / 4;
          for (let k = 0; k < 4; k++) { const idx = f * 4 + k; uv.setXY(idx, uv.getX(idx) * su, uv.getY(idx) * sv); }
        }
      }
      const side = new THREE.MeshStandardMaterial({ color, map: opts.plain ? null : winTex, roughness: 0.85, emissive: 0xffd27a, emissiveMap: opts.plain ? null : litTex, emissiveIntensity: 0 });
      const roof = new THREE.MeshStandardMaterial({ color: new THREE.Color(color).multiplyScalar(0.7), roughness: 0.9 });
      const m = new THREE.Mesh(geo, [side, side, roof, roof, side, side]);
      m.position.set((x0 + x1) / 2, (opts.y || 0) + h / 2, (z0 + z1) / 2);
      m.castShadow = !opts.noShadow; m.receiveShadow = true;
      m.userData.mats = [side, roof];
      scene.add(m); world.meshes.push(m);
      if (!opts.noFade) world.buildingMeshes.push(m);
      if (!opts.plain) world.winMats.push(side);
      let box = null;
      if (!opts.noCollide) { box = { x0, x1, z0, z1, h, mesh: m, door: !!opts.door, open: false }; world.boxes.push(box); }
      return opts.door ? box : m;
    };
    world.addBox = addBox;

    const treeGeoT = new THREE.CylinderGeometry(0.25, 0.35, 2.2, 6);
    const treeGeoC = new THREE.IcosahedronGeometry(1.6, 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4a2b });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x3f8f3a, flatShading: true });
    const tree = (tx, tz) => {
      const tr = new THREE.Mesh(treeGeoT, trunkMat); tr.position.set(tx, 1.1, tz); tr.castShadow = true;
      const cr = new THREE.Mesh(treeGeoC, leafMat); cr.position.set(tx, 3.1, tz); cr.castShadow = true;
      scene.add(tr, cr); world.meshes.push(tr, cr);
      world.boxes.push({ x0: tx - 0.4, x1: tx + 0.4, z0: tz - 0.4, z1: tz + 0.4, h: 4, tree: true });
    };

    for (const b of world.blocks) {
      const x0 = b.x0 + 2, x1 = b.x1 - 2, z0 = b.z0 + 2, z1 = b.z1 - 2;
      const { cx, cz } = b;
      if (b.type === 'build') {
        const lots = [[x0, x1, z0, z1]];
        const splits = rng.int(0, 2);
        for (let s = 0; s < splits; s++) {
          lots.sort((p, q) => ((q[1] - q[0]) * (q[3] - q[2])) - ((p[1] - p[0]) * (p[3] - p[2])));
          const L = lots.shift();
          const w = L[1] - L[0], d = L[3] - L[2];
          if (w >= d && w > 14) { const m = rng.range(L[0] + 6, L[1] - 6); lots.push([L[0], m - 2, L[2], L[3]], [m + 2, L[1], L[2], L[3]]); }
          else if (d > 14) { const m = rng.range(L[2] + 6, L[3] - 6); lots.push([L[0], L[1], L[2], m - 2], [L[0], L[1], m + 2, L[3]]); }
          else lots.push(L);
        }
        for (const L of lots) {
          const h = b.zone === 'down' ? rng.range(10, 34) : rng.range(6, 16);
          addBox(L[0], L[1], L[2], L[3], h, rng.pick(PALETTE));
        }
      } else if (b.type === 'house') {
        // 띄엄띄엄 낮은 집
        for (let hx = x0 + 2; hx < x1 - 8; hx += 14) for (let hz = z0 + 2; hz < z1 - 8; hz += 14) {
          if (rng.chance(0.35)) { if (rng.chance(0.4)) tree(hx + 4, hz + 4); continue; }
          addBox(hx, hx + rng.range(6, 9), hz, hz + rng.range(6, 9), rng.range(3, 6), rng.pick(HOUSE));
        }
      } else if (b.type === 'park' || b.type === 'field') {
        const n = b.type === 'park' ? rng.int(6, 12) : rng.int(0, 4);
        for (let k = 0; k < n; k++) {
          const tx = rng.range(x0 + 1, x1 - 1), tz = rng.range(z0 + 1, z1 - 1);
          if (b.type === 'park' && (Math.abs(tx - cx) < 2.5 || Math.abs(tz - cz) < 2.5)) continue;
          tree(tx, tz);
        }
      } else if (b.type === 'police') {
        addBox(cx - 12, cx + 12, cz - 12, cz + 2, 10, 0x8fa8c8, { plain: true });
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(24.2, 1.2, 14.2), new THREE.MeshStandardMaterial({ color: 0x1e4fd8 }));
        stripe.position.set(cx, 7, cz - 5); scene.add(stripe); world.meshes.push(stripe);
        const sign = makeSign('POLICE  경찰서', '#1e4fd8', '#ffffff'); sign.position.set(cx, 9, cz + 2.05);
        scene.add(sign); world.meshes.push(sign);
        world.specials.police = { x: cx, z: cz + 7, block: b };
      } else if (b.type === 'hideout') {
        addBox(cx - 9, cx + 9, cz - 10, cz, 6, 0x4b4037, { plain: true });
        const sign = makeSign('HUNTERS  은신처', '#ff7a1a', '#111111'); sign.position.set(cx, 5, cz + 0.05);
        scene.add(sign); world.meshes.push(sign);
        world.specials.hideout = { x: cx, z: cz + 6, block: b };
      } else if (b.type === 'helipad') {
        world.helipads.push({ x: cx, z: cz });
      }
    }

    // ---- 맵 경계 벽
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x55606b });
    for (const s of [-1, 1]) {
      const a = new THREE.Mesh(new THREE.BoxGeometry(2 * M + 2, 2, 1), wallMat); a.position.set(0, 1, s * (M + 0.5));
      const c = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 2 * M + 2), wallMat); c.position.set(s * (M + 0.5), 1, 0);
      scene.add(a, c); world.meshes.push(a, c);
    }

    // ---- 미션 건물
    buildHeist(world, scene, rng);
    world.specials.bank = { x: 0, z: world.heist.bz + 8 }; // 예전 코드 호환: 건물 남쪽 앞

    // ---- 공간 해시
    world.hash = new Map(); world.HC = 10;
    world.boxes.forEach((bx, idx) => {
      for (let i = Math.floor(bx.x0 / 10); i <= Math.floor(bx.x1 / 10); i++)
        for (let j = Math.floor(bx.z0 / 10); j <= Math.floor(bx.z1 / 10); j++) {
          const k = i + ',' + j;
          if (!world.hash.has(k)) world.hash.set(k, []);
          world.hash.get(k).push(idx);
        }
    });
    buildGrid(world);

    // ---- 차량 자리: 도로 + 광장 주차장
    for (let k = 0; k < 1200; k++) {
      const s = rng.pick(roadSegs), along = rng.range(s.a + 6, s.b - 6), lane = rng.pick([-2.5, 2.5]);
      if (s.vert) world.roadSpots.push({ x: s.r + lane, z: along, dir: 0 });
      else world.roadSpots.push({ x: along, z: s.r + lane, dir: Math.PI / 2 });
    }
    for (let z = -60; z <= 60; z += 12) for (const x of [-70, 70]) world.parking.push({ x, z, dir: 0 });
    for (let x = -48; x <= 48; x += 16) for (const z of [-58, 58]) world.parking.push({ x, z, dir: Math.PI / 2 });

    // ---- 탈출구 후보 (맵 가장자리 도로 끝)
    const ends = [];
    for (const r of R) {
      if (Math.abs(r) < CFG.PLAZA) continue;
      ends.push({ x: r, z: -M + 6, side: '북' }, { x: r, z: M - 6, side: '남' }, { x: -M + 6, z: r, side: '서' }, { x: M - 6, z: r, side: '동' });
    }
    rng.shuffle(ends);
    const names = ['항구 부두', '고속도로 터널', '비밀 활주로', '하수구 출구', '국경 검문소', '폐공장 뒷문', '강변 선착장', '산길 터널'];
    const pickEnds = [];
    for (const e of ends) { if (pickEnds.every(p => MR.dist(p, e) > 150)) pickEnds.push(e); if (pickEnds.length === names.length) break; }
    pickEnds.forEach((e, i) => world.exits.push({ x: e.x, z: e.z, name: names[i] + ' (' + e.side + ')' }));

    world.groundCanvas = gc;
    MR.log.info('WORLD', {
      seed: rng.seed, size: (2 * M) + 'm', blocks: world.blocks.length, colliders: world.boxes.length, buildings: world.buildingMeshes.length,
      exits: world.exits.length, helipads: world.helipads.length, rooms: world.heist.rooms.length,
      room_missions: world.heist.rooms.map(r => r.mission.type).join('/'), windows: world.heist.rooms.filter(r => r.window).length,
      police: pol.cx.toFixed(0) + ',' + pol.cz.toFixed(0), ms: Math.round(performance.now() - t0),
    });
    return world;
  };

  // ================================================================ 미션 건물
  // 110m×80m. 가운데 홀(z -18..18) + 북쪽 방 3개 + 남쪽 방 3개. 방 문은 홀 쪽, 미션은 문 앞 홀에 있음.
  function buildHeist(world, scene, rng) {
    const BX = 55, BZ = 40, HALL = 18, WH = 6, DOOR = 5, RW = (2 * BX) / 3;
    const H = (world.heist = { bx: BX, bz: BZ, hall: HALL, rooms: [], doors: [] });
    const wallColor = 0xe9e2d0;
    const wall = (x0, x1, z0, z1, opts) => world.addBox(x0, x1, z0, z1, WH, (opts && opts.color) || wallColor, Object.assign({ plain: true, noShadow: true }, opts || {}));
    // 축을 따라 구간을 나눠 틈(gap)을 남기는 벽
    const wallGaps = (horiz, fixed, from, to, gaps) => {
      let cur = from;
      for (const [a, b] of gaps.slice().sort((p, q) => p[0] - q[0])) {
        if (a > cur) horiz ? wall(cur, a, fixed - 0.5, fixed + 0.5) : wall(fixed - 0.5, fixed + 0.5, cur, a);
        cur = b;
      }
      if (to > cur) horiz ? wall(cur, to, fixed - 0.5, fixed + 0.5) : wall(fixed - 0.5, fixed + 0.5, cur, to);
    };
    // 방 정의
    const types = rng.shuffle(['laser', 'laser', 'plates', 'plates', 'terminal', 'terminal']);
    const contents = rng.shuffle(['real', 'fake', 'fake', 'fake', 'item', 'cash']);
    const windowRooms = new Set(rng.shuffle([0, 1, 2, 3, 4, 5]).slice(0, 2));
    for (let k = 0; k < 6; k++) {
      const s = k < 3 ? -1 : 1, i = k % 3;
      const x0 = -BX + i * RW, x1 = x0 + RW, cx = (x0 + x1) / 2;
      const z0 = s < 0 ? -BZ : HALL, z1 = s < 0 ? -HALL : BZ;
      H.rooms.push({ idx: k, side: s, x0, x1, z0, z1, cx, cz: (z0 + z1) / 2, doorX: cx, doorZ: s * HALL, content: contents[k], window: windowRooms.has(k), type: types[k] });
    }
    // 외벽 (서/동 정문 + 창문 탈출구)
    for (const s of [-1, 1]) {
      const gaps = H.rooms.filter(r => r.side === s && r.window).map(r => [r.cx - DOOR / 2, r.cx + DOOR / 2]);
      wallGaps(true, s * BZ, -BX - 0.5, BX + 0.5, gaps);
      wallGaps(false, s * BX, -BZ, BZ, [[-3, 3]]);
      wallGaps(true, s * HALL, -BX, BX, H.rooms.filter(r => r.side === s).map(r => [r.cx - DOOR / 2, r.cx + DOOR / 2]));
      for (const d of [-BX + RW, -BX + 2 * RW]) wallGaps(false, d, s < 0 ? -BZ : HALL, s < 0 ? -HALL : BZ, []);
    }
    H.doors.push({ x: -BX - 4, z: 0, name: '서쪽 정문' }, { x: BX + 4, z: 0, name: '동쪽 정문' });
    for (const r of H.rooms) if (r.window) H.doors.push({ x: r.cx, z: r.side * (BZ + 4), name: '방' + (r.idx + 1) + ' 창문', room: r });
    // 방 문 (미션 완료 시 열림)
    for (const r of H.rooms) {
      r.doorBox = world.addBox(r.cx - DOOR / 2, r.cx + DOOR / 2, r.doorZ - 0.45, r.doorZ + 0.45, WH - 0.4, 0x8a8f96, { plain: true, door: true, noFade: true, noShadow: true });
    }
    // 미션 배치: 문에서 홀 쪽으로 d만큼 들어간 지점
    for (const r of H.rooms) {
      const at = (dx, d) => ({ x: r.cx + dx, z: r.doorZ - r.side * d });
      const m = { type: r.type, room: r, progress: 0, done: false };
      if (r.type === 'terminal') m.p = at(7, 5);
      else if (r.type === 'plates') { m.pA = at(-10, 9); m.pB = at(10, 9); }
      else {
        // 레이저 통로: 양 옆 벽 + 레이저 3줄 + 문 앞 버튼
        for (const dx of [-7, 7]) { const a = at(dx, 0), b = at(dx, 13); wall(a.x - 0.5, a.x + 0.5, Math.min(a.z, b.z), Math.max(a.z, b.z), { color: 0x6c7480 }); }
        m.btn = at(0, 1.8);
        m.lasers = [4.5, 7.5, 10.5].map((d, n) => ({ z: at(0, d).z, x0: r.cx - 6.5, x1: r.cx + 6.5, phase: n * 0.55 }));
        m.entry = at(0, 14);
      }
      r.mission = m;
    }
    // 바닥 + 지붕
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(2 * BX, 2 * BZ), new THREE.MeshStandardMaterial({ color: 0xd8d2c4, roughness: 0.5 }));
    floor.rotation.x = -Math.PI / 2; floor.position.y = 0.03; floor.receiveShadow = true;
    scene.add(floor); world.meshes.push(floor);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(2 * BX + 2, 0.6, 2 * BZ + 2), new THREE.MeshStandardMaterial({ color: 0x5b5f66, roughness: 0.8 }));
    roof.position.y = WH + 0.3; roof.castShadow = true;
    scene.add(roof); world.meshes.push(roof);
    H.roof = roof;
    const sign = makeSign('GRAND BANK  그랜드 은행', '#1d2b53', '#f4d03f'); sign.scale.setScalar(2.2);
    sign.position.set(0, WH + 2.8, BZ + 1.2); scene.add(sign); world.meshes.push(sign);
    H.sign = sign;
  }

  function makeSign(text, bg, fg) {
    const c = document.createElement('canvas'); c.width = 512; c.height = 96;
    const g = c.getContext('2d');
    g.fillStyle = bg; g.fillRect(0, 0, 512, 96);
    g.fillStyle = fg; g.font = 'bold 50px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, 256, 50);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    return new THREE.Mesh(new THREE.PlaneGeometry(10, 1.9), new THREE.MeshBasicMaterial({ map: t }));
  }
  W.makeSign = makeSign;

  // ================================================================ 충돌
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
      if (b.open) continue;
      if (x > b.x0 - r && x < b.x1 + r && z > b.z0 - r && z < b.z1 + r) return true;
    }
    return false;
  };
  W.resolve = function (world, p, r) {
    let hit = false;
    const M = CFG.MAP - 0.5;
    for (const id of W.nearBoxes(world, p.x, p.z, r + 1)) {
      const b = world.boxes[id];
      if (b.open) continue;
      const cx = MR.clamp(p.x, b.x0, b.x1), cz = MR.clamp(p.z, b.z0, b.z1);
      const dx = p.x - cx, dz = p.z - cz, d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue;
      hit = true;
      if (d2 > 1e-6) { const d = Math.sqrt(d2), push = r - d; p.x += (dx / d) * push; p.z += (dz / d) * push; }
      else {
        const l = p.x - b.x0, rr = b.x1 - p.x, t = p.z - b.z0, bb = b.z1 - p.z, m = Math.min(l, rr, t, bb);
        if (m === l) p.x = b.x0 - r; else if (m === rr) p.x = b.x1 + r; else if (m === t) p.z = b.z0 - r; else p.z = b.z1 + r;
      }
    }
    if (p.x < -M + r) { p.x = -M + r; hit = true; }
    if (p.x > M - r) { p.x = M - r; hit = true; }
    if (p.z < -M + r) { p.z = -M + r; hit = true; }
    if (p.z > M - r) { p.z = M - r; hit = true; }
    return hit;
  };
  // 문 열기: 충돌 해제 + 주변 내비 셀 재계산
  W.openDoor = function (world, box) {
    box.open = true;
    const grid = world.grid, M = CFG.MAP, C = grid.CELL, N = grid.N;
    for (let j = Math.floor((box.z0 - 2 + M) / C); j <= Math.floor((box.z1 + 2 + M) / C); j++)
      for (let i = Math.floor((box.x0 - 2 + M) / C); i <= Math.floor((box.x1 + 2 + M) / C); i++) {
        if (i < 0 || j < 0 || i >= N || j >= N) continue;
        grid.blocked[j * N + i] = W.blockedAt(world, -M + (i + 0.5) * C, -M + (j + 0.5) * C, 0.9) ? 1 : 0;
      }
  };

  // ================================================================ 내비 그리드 + A*
  function buildGrid(world) {
    const t0 = performance.now();
    const M = CFG.MAP, CELL = 2, N = Math.round((2 * M) / CELL);
    const blocked = new Uint8Array(N * N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = -M + (i + 0.5) * CELL, z = -M + (j + 0.5) * CELL;
      if (Math.abs(x) > M - 1.5 || Math.abs(z) > M - 1.5 || W.blockedAt(world, x, z, 0.9)) blocked[j * N + i] = 1;
    }
    world.grid = {
      N, CELL, blocked, g: new Float32Array(N * N), came: new Int32Array(N * N), stamp: new Uint32Array(N * N), closed: new Uint32Array(N * N), run: 1,
      heapN: new Int32Array(N * N * 2), heapF: new Float32Array(N * N * 2),
    };
    let nb = 0; for (let k = 0; k < blocked.length; k++) nb += blocked[k];
    MR.log.info('WORLD', { msg: 'navgrid', cells: N * N, blocked: nb, cell: CELL, ms: Math.round(performance.now() - t0) });
  }
  function cellOf(grid, x, z) {
    const M = CFG.MAP;
    return [MR.clamp(Math.floor((x + M) / grid.CELL), 0, grid.N - 1), MR.clamp(Math.floor((z + M) / grid.CELL), 0, grid.N - 1)];
  }
  function nearestFree(grid, i, j) {
    const N = grid.N;
    if (!grid.blocked[j * N + i]) return [i, j];
    for (let r = 1; r < 10; r++)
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
  W.stats = { astar: 0, expanded: 0, fail: 0 };
  const DIRS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]];
  // 결과: [{x,z}, ...] (시작점 제외, 목표 포함). 실패 시 [목표]. 휴리스틱 가중치 1.3 (넓은 맵에서 탐색량 절감, 경로는 약간 덜 최적)
  W.findPath = function (world, from, to) {
    const grid = world.grid, N = grid.N, M = CFG.MAP, C = grid.CELL;
    W.stats.astar++;
    if (W.losClear(world, from, to)) return [{ x: to.x, z: to.z }];
    const [si, sj] = nearestFree(grid, ...cellOf(grid, from.x, from.z));
    const [ti, tj] = nearestFree(grid, ...cellOf(grid, to.x, to.z));
    const run = ++grid.run, start = sj * N + si, goal = tj * N + ti;
    const HN = grid.heapN, HF = grid.heapF;
    let hl = 0;
    const push = (f, n) => {
      let i = hl++;
      while (i > 0) { const p = (i - 1) >> 1; if (HF[p] <= f) break; HF[i] = HF[p]; HN[i] = HN[p]; i = p; }
      HF[i] = f; HN[i] = n;
    };
    const pop = () => {
      const top = HN[0], lf = HF[--hl], ln = HN[hl];
      let i = 0;
      for (;;) {
        const l = 2 * i + 1; if (l >= hl) break;
        const r = l + 1, m = r < hl && HF[r] < HF[l] ? r : l;
        if (HF[m] >= lf) break;
        HF[i] = HF[m]; HN[i] = HN[m]; i = m;
      }
      HF[i] = lf; HN[i] = ln;
      return top;
    };
    const h = (n) => { const dx = Math.abs((n % N) - ti), dz = Math.abs(((n / N) | 0) - tj); return 1.3 * (Math.max(dx, dz) + 0.414 * Math.min(dx, dz)); };
    grid.stamp[start] = run; grid.g[start] = 0; grid.came[start] = -1;
    push(h(start), start);
    let found = false, exp = 0;
    while (hl > 0 && exp < 60000 && hl < HN.length - 8) {
      const n = pop();
      if (grid.closed[n] === run) continue;
      grid.closed[n] = run; exp++;
      if (n === goal) { found = true; break; }
      const ci = n % N, cj = (n / N) | 0;
      for (let k = 0; k < 8; k++) {
        const di = DIRS[k][0], dj = DIRS[k][1];
        const a = ci + di, b = cj + dj;
        if (a < 0 || b < 0 || a >= N || b >= N) continue;
        const m = b * N + a;
        if (grid.blocked[m] || grid.closed[m] === run) continue;
        if (di && dj && (grid.blocked[cj * N + a] || grid.blocked[b * N + ci])) continue;
        const ng = grid.g[n] + DIRS[k][2];
        if (grid.stamp[m] !== run || ng < grid.g[m]) { grid.stamp[m] = run; grid.g[m] = ng; grid.came[m] = n; push(ng + h(m), m); }
      }
    }
    W.stats.expanded += exp;
    if (!found) { W.stats.fail++; return [{ x: to.x, z: to.z }]; }
    const cells = [];
    for (let n = goal; n !== -1 && n !== start; n = grid.came[n]) cells.push(n);
    cells.reverse();
    const pts = cells.map(n => ({ x: -M + ((n % N) + 0.5) * C, z: -M + (((n / N) | 0) + 0.5) * C }));
    pts.push({ x: to.x, z: to.z });
    // LOS 스무딩 (긴 경로는 앞쪽 40개 지점까지만 검사해 비용 제한)
    const out = [];
    let cur = from, k = 0;
    while (k < pts.length) {
      let far = k;
      for (let m = Math.min(pts.length - 1, k + 40); m > k; m--) if (W.losClear(world, cur, pts[m])) { far = m; break; }
      out.push(pts[far]); cur = pts[far]; k = far + 1;
    }
    return out;
  };
  W.randomRoadPoint = function (rng, far, minD) {
    const segs = MR.G && MR.G.world ? MR.G.world.roadSegs : null;
    for (let k = 0; k < 60; k++) {
      let p;
      if (segs) { const s = rng.pick(segs), a = rng.range(s.a + 4, s.b - 4); p = s.vert ? { x: s.r, z: a } : { x: a, z: s.r }; }
      else { const r = rng.pick(CFG.ROADS), a = rng.range(-CFG.MAP + 8, CFG.MAP - 8); p = rng.chance(0.5) ? { x: r, z: a } : { x: a, z: r }; }
      if (!far || MR.dist(p, far) >= minD) return p;
    }
    return { x: CFG.ROADS[0], z: 0 };
  };
  // far 기준 minD~maxD 사이 도로 지점
  W.roadPointBetween = function (rng, far, minD, maxD) {
    for (let k = 0; k < 80; k++) {
      const p = W.randomRoadPoint(rng);
      const d = MR.dist(p, far);
      if (d >= minD && d <= maxD) return p;
    }
    return W.randomRoadPoint(rng, far, minD);
  };
})(window.MR = window.MR || {});
