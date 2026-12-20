// VERSION: v0.2.0 — 2026-12-20 — 건물 미션 털이(방 6개: 레이저/발판/해킹), 진짜1+가짜3 가방(주운 본인만 진위 확인),
//   진짜 가방이 건물을 빠져나가는 순간 전원 경보, 가방 분할 낙하 전면 제거, 720m 맵 대응(스폰/카메라/AI)
// v0.1.0 — 최초 프로토타입: 라운드 흐름, 전투, 가방/돈 조각, 경찰·헌터·호송차, 탈것, 아이템, 이벤트, AI
(function (MR) {
  'use strict';
  const CFG = MR.CFG, W = MR.world, X = MR.gfx, log = MR.log;
  const G = (MR.G = { t: 0, phase: 'lobby' });
  let rng = MR.makeRng(1);
  const ROLE_IDS = Object.keys(MR.ROLES);
  const BOT_NAMES = ['번개발', '강철주먹', '키보드장인', '여우', '두더지', '왕눈이'];
  const AGENT_COLORS = ['#ff4757', '#2ed573', '#1e90ff', '#ffa502'];

  // ================================================================ 입력
  const keys = {}, pressed = {};
  MR.input = { keys, pressed };
  const isField = (e) => e.target && /INPUT|SELECT|TEXTAREA|BUTTON/.test(e.target.tagName);
  window.addEventListener('keydown', (e) => {
    if (isField(e) && e.code !== 'Escape') return;
    if (!keys[e.code]) pressed[e.code] = true;
    keys[e.code] = true;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab', 'F3'].includes(e.code)) e.preventDefault();
  });
  window.addEventListener('keyup', (e) => { keys[e.code] = false; });
  window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
  MR.bindMouse = function (el) {
    el.addEventListener('pointerdown', (e) => { if (e.button === 0) pressed.Mouse0 = true; });
  };
  // 모바일/버튼용 가상 입력
  MR.virtual = { mx: 0, mz: 0 };

  function humanIntent() {
    const k = keys;
    let mx = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0) + MR.virtual.mx;
    let mz = (k.KeyS || k.ArrowDown ? 1 : 0) - (k.KeyW || k.ArrowUp ? 1 : 0) + MR.virtual.mz;
    const l = Math.hypot(mx, mz);
    if (l > 1) { mx /= l; mz /= l; }
    return {
      mx, mz,
      punch: !!(pressed.KeyJ || pressed.Mouse0),
      dodge: !!(pressed.Space || pressed.ShiftLeft || pressed.ShiftRight || pressed.KeyK),
      interact: !!pressed.KeyE,
      ability: !!pressed.KeyF,
      use1: !!(pressed.Digit1 || pressed.KeyQ),
      use2: !!(pressed.Digit2 || pressed.KeyR),
      drop: !!pressed.KeyG,
      brake: !!k.Space,
    };
  }

  // ================================================================ 라운드 시작
  MR.startRound = function (opts) {
    opts = opts || {};
    const seed = opts.seed != null && opts.seed !== '' ? (Number(opts.seed) >>> 0) : (Math.random() * 1e9) >>> 0;
    const worldRng = MR.makeRng(seed);
    rng = MR.makeRng(seed ^ 0x9e3779b9);
    if (G.scene) disposeScene(G.scene);
    X.clearFloats();

    const mut = opts.mutator ? MR.MUTATORS.find(m => m.id === opts.mutator) : worldRng.pick(MR.MUTATORS);
    const night = mut.id === 'night';
    Object.assign(G, {
      t: 0, phase: 'intro', phaseT: 0, seed, mut, spectate: !!opts.spectate, attract: !!opts.attract, night,
      agents: [], cops: [], hunters: [], vans: [], cars: [], helis: [], boxes: [], bags: [], missions: [],
      bundles: [], traps: [], smokes: [], bolts: [], airdrops: [], pending: [], markers: [],
      roomsOpened: 0, allOpen: false, bagsT: 0, alertReason: null, missionHint: null,
      revealed: false, revealT: 0, real: null, exit: null, exitIdx: -1, beacon: null, lastKnown: null, fakeBeacon: null,
      heatBonus: 0, heat: 0, copSpawnT: 0, falseSuspect: null, alarm: null,
      nextEvent: 0, blackoutT: 0, slow: { t: 0, scale: 1 }, shake: 0, cine: null,
      ended: false, endT: 0, phaseTimes: {}, exitOpenT: 1e9, winner: null, result: null, policeStart: 0, hunterStart: 0,
      stats: { hits: 0, drops: 0, ko: 0, arrests: 0, vansBusted: 0, airdrops: 0, perfect: 0, events: [], escapes: 0, bagPickups: 0, zaps: 0, fakePicks: 0 },
      perf: { frames: 0, acc: 0, lastLog: 0 }, camX: undefined, camZ: undefined, camZoom: undefined,
    });
    faded.clear();
    G.scene = X.newScene(night);
    G.world = W.build(G.scene, worldRng);
    const world = G.world, H = world.heist;

    // ---- 플레이어 + 봇: 건물 로비(홀 중앙)에서 시작
    const humanRole = opts.role && MR.ROLES[opts.role] ? opts.role : 'hacker';
    const roles = [humanRole, ...worldRng.shuffle(ROLE_IDS.filter(r => r !== humanRole))];
    const names = worldRng.shuffle(BOT_NAMES.slice());
    for (let i = 0; i < 4; i++) {
      const isHuman = i === 0;
      const a = makeAgent(i, roles[i], isHuman, isHuman ? (G.spectate ? '나(AI)' : '나') : names[i], AGENT_COLORS[i]);
      a.pos.x = -6 + i * 4; a.pos.z = i % 2 ? 2 : -2;
      G.agents.push(a);
    }
    G.human = G.agents[0];
    G.focus = G.human;
    const up = (id) => (G.spectate ? 0 : MR.meta.lv(id));
    if (up('informant') >= 1) giveItem(G.human, rollItem(G.human));
    for (const a of G.agents) if (a.role === 'trickster') giveItem(a, 'decoy');

    // ---- 미션 + 방 내용물 (진짜 1 + 가짜 3 + 아이템 + 현금)
    for (const r of H.rooms) {
      const m = r.mission;
      m.coop = 0; m.zapT = 0; m.meshes = [];
      if (m.type === 'terminal') {
        const t = X.makeTerminal(); t.position.set(m.p.x, 0, m.p.z); t.rotation.y = r.side < 0 ? Math.PI : 0;
        m.mesh = t; m.meshes.push(t);
        m.ring = X.makeRing(0x22d3ee, 2.2); m.ring.position.set(m.p.x, 0.07, m.p.z); m.ring.material.opacity = 0.35; m.meshes.push(m.ring);
      } else if (m.type === 'plates') {
        m.plateA = X.makePlate(); m.plateA.position.set(m.pA.x, 0.08, m.pA.z);
        m.plateB = X.makePlate(); m.plateB.position.set(m.pB.x, 0.08, m.pB.z);
        m.meshes.push(m.plateA, m.plateB);
      } else {
        m.btnMesh = X.makeButton(); m.btnMesh.position.set(m.btn.x, 0, m.btn.z); m.meshes.push(m.btnMesh);
        for (const l of m.lasers) {
          l.mesh = X.makeLaser(l.x1 - l.x0);
          l.mesh.position.set((l.x0 + l.x1) / 2, 1.0, l.z);
          l.mesh2 = X.makeLaser(l.x1 - l.x0);
          l.mesh2.position.set((l.x0 + l.x1) / 2, 0.45, l.z);
          m.meshes.push(l.mesh, l.mesh2);
        }
      }
      G.missions.push(m);
      // 방 내용물: 방 안쪽(문 반대편)에 둔다
      const p = { x: r.cx + worldRng.range(-8, 8), z: r.cz + r.side * worldRng.range(2, 8) };
      if (r.content === 'real' || r.content === 'fake') {
        const b = spawnBag(r.content === 'real', p.x, p.z);
        b.room = r;
        if (b.real) G.real = b;
      } else if (r.content === 'item') G.boxes.push({ pos: p, mesh: X.makeItemBox(true), alive: true, respawn: 0, gold: true, once: true, room: r });
      else {
        // 현금 방: 바닥에 돈다발 14개 (사라지지 않음)
        for (let k = 0; k < 14; k++) {
          G.bundles.push({ pos: { x: r.cx + worldRng.range(-9, 9), z: r.cz + r.side * worldRng.range(0, 8) }, y: 0.15, vx: 0, vz: 0, vy: 0,
            value: Math.round(worldRng.range(1e7, 3e7) / 1e6) * 1e6, mesh: X.makeBundle(), t: 0, spin: worldRng.range(-3, 3), keep: true, room: r });
        }
      }
    }
    // 홀 안 아이템 상자 몇 개 (털이 중 손맛)
    for (const x of [-40, -20, 20, 40]) G.boxes.push({ pos: { x, z: 0 }, mesh: X.makeItemBox(false), alive: true, respawn: 0, gold: false });

    // ---- 아이템 상자 (도로)
    for (let k = 0; k < CFG.ITEM_BOXES; k++) {
      const p = W.randomRoadPoint(worldRng);
      G.boxes.push({ pos: p, mesh: X.makeItemBox(false), alive: true, respawn: 0, gold: false });
    }
    // ---- 차량: 도로 + 광장 주차장
    const rush = mut.id === 'rush' ? 2 : 1;
    const carColors = [0xe74c3c, 0xf1c40f, 0x3498db, 0x9b59b6, 0x1abc9c, 0xecf0f1, 0xe67e22];
    for (let k = 0; k < CFG.CARS * rush; k++) {
      let s;
      for (let tries = 0; tries < 20; tries++) {
        s = worldRng.pick(world.roadSpots);
        if (G.cars.every(c => MR.dist(c.pos, s) > 15)) break;
      }
      G.cars.push(makeCar(s.x, s.z, s.dir + (worldRng.chance(0.5) ? Math.PI : 0), worldRng.pick(carColors), false));
    }
    const spots = worldRng.shuffle(world.parking.slice()).slice(0, Math.min(world.parking.length, CFG.PARKED * rush));
    for (const s of spots) G.cars.push(makeCar(s.x, s.z, s.dir + (worldRng.chance(0.5) ? Math.PI : 0), worldRng.pick(carColors), false));
    // ---- 헬기: 헬리패드마다 1대
    for (const hp of world.helipads) {
      const mesh = X.makeHeli(0x2c3e50);
      const h = { kind: 'heli', pos: { x: hp.x, z: hp.z }, heading: 0, speed: 0, alt: 0, fuel: CFG.HELI_FUEL, driver: null, mesh, hp: 999, vel: { x: 0, z: 0 }, dead: false };
      G.cars.push(h); G.helis.push(h);
    }

    // ---- 출구 표시(후보는 흐리게)
    G.exitMeshes = world.exits.map(e => {
      const ring = X.makeRing(0x2ecc71, CFG.EXIT_RADIUS); ring.position.set(e.x, 0.07, e.z); ring.material.opacity = 0.15;
      const pillar = X.makePillar(0x2ecc71, CFG.EXIT_RADIUS * 0.6, 0.0); pillar.position.set(e.x, 60, e.z);
      return { ring, pillar };
    });
    G.beaconPillar = X.makePillar(0xff2244, 1.6, 0.0);
    G.beaconCone = X.makeCone(0xff2244); G.beaconCone.scale.setScalar(1.6); G.scene.add(G.beaconCone); G.beaconCone.visible = false;
    G.dropPillar = X.makePillar(0xffd23f, 1.2, 0.0);

    // 뮤테이터 적용
    G.policeStart = mut.id === 'strike' ? 40 : 0;
    G.hunterStart = mut.id === 'night' ? 0 : CFG.HUNTER_DELAY;

    G.cine = { x: 0, z: 0, t: 2.6, zoom: 2.2 };
    MR.ui.banner('오늘의 변수: ' + mut.name, mut.desc, '#ffd23f', 2.6);
    log.info('ROUND', {
      seed, mutator: mut.id, human_role: humanRole, roles: roles.join('/'), spectate: G.spectate,
      rooms: H.rooms.length, bags: G.bags.length, cars: G.cars.length, helis: G.helis.length, exits: world.exits.length,
      upgrades: G.spectate ? 'none' : JSON.stringify(MR.meta.data.up),
    });
    // 진짜 가방 방 번호는 DEBUG 로그에만 (플레이 중 화면엔 노출 안 됨)
    log.debug('ROUND', { room_contents: H.rooms.map(r => (r.idx + 1) + ':' + r.content + '/' + r.mission.type).join(' ') });
  };

  function disposeScene(scene) {
    scene.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        const ms = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of ms) { if (m.map) m.map.dispose(); if (m.emissiveMap) m.emissiveMap.dispose(); m.dispose(); }
      }
    });
  }

  // ================================================================ 엔티티 생성
  function makeAgent(i, role, isHuman, name, color) {
    const a = {
      kind: 'agent', id: i, name, role, color, isHuman, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, facing: Math.PI, r: 0.55,
      cash: 0, items: [null, null], bag: null, stun: 0, iframe: 0, dodgeT: 0, dodgeCd: 0, dodgeDir: { x: 0, z: 1 },
      punchCd: 0, punchWind: 0, punchAnim: 0, hits: [], abilityCd: 0, dashT: 0, chargeT: 0, chargeHit: false,
      disguiseT: 0, dodgeIF: 0, punchId: 0, boostT: 0, bribeT: 0, magnetT: 0, vehicle: null, escapeT: 0, arrest: 0, arrestTouch: false,
      combo: 0, comboT: 0, bagT: 0, warnedFake: false,
      stats: { hits: 0, perfect: 0, items: 0, carry: 0, picked: 0, ko: 0, taken: 0 },
      ai: {
        path: [], pathT: 0, goal: null, think: 0, target: null, suspect: null, suspectT: 0,
        skill: 0.25 + rng.next() * 0.3, greed: 0.3 + rng.next() * 0.5, bluff: rng.chance(0.5),
        trustDiscard: rng.chance(0.3), reckless: rng.chance(0.35), knowReal: null, stuck: 0, lastPos: { x: 0, z: 0 }, dodgeSeen: {},
        mission: null, intent: null, leaveT: 0, exitDoor: null, knowRoom: null, dropT: 0, knownFake: {},
      },
    };
    a.mesh = X.makeChar(new THREE.Color(color).getHex(), 'agent');
    a.tag = X.makeTag(name + ' · ' + MR.ROLES[role].name, isHuman ? '#ffffff' : color);
    a.mesh.add(a.tag);
    if (isHuman) {
      const ring = X.makeRing(0xffffff, 0.9); G.scene.remove(ring); ring.position.set(0, 0.06, 0); ring.rotation.x = -Math.PI / 2;
      a.mesh.add(ring);
    }
    return a;
  }
  function makeCar(x, z, heading, color, police) {
    const v = { kind: 'car', police, pos: { x, z }, heading, speed: 0, driver: null, hp: 100, mesh: X.makeCar(color, police), boostT: 0, dead: false, deadT: 0, revT: 0, stuck: 0, ai: { path: [], pathT: 0 } };
    return v;
  }
  // p 주변 minD~maxD 거리의 길 위 지점: 무작위 방향으로 찍고 가장 가까운 도로축에 스냅
  function roadNear(p, minD, maxD) {
    const R = CFG.ROADS, M = CFG.MAP - 8;
    for (let k = 0; k < 30; k++) {
      const ang = rng.range(0, Math.PI * 2), d = rng.range(minD, maxD);
      let x = MR.clamp(p.x + Math.cos(ang) * d, -M, M), z = MR.clamp(p.z + Math.sin(ang) * d, -M, M);
      let bx = R[0], bz = R[0];
      for (const v of R) { if (Math.abs(v - x) < Math.abs(bx - x)) bx = v; if (Math.abs(v - z) < Math.abs(bz - z)) bz = v; }
      if (Math.abs(bx - x) < Math.abs(bz - z)) x = bx; else z = bz;
      const q = { x, z };
      if (W.inBuilding(G.world, q) || W.blockedAt(G.world, x, z, 1.2)) continue;
      if (MR.dist(q, p) < minD * 0.6) continue;
      return q;
    }
    return W.roadPointBetween(rng, p, minD, maxD * 2);
  }
  // p 주변 스폰 지점 (출구가 정해졌으면 출구 쪽 후보 우선 → 탈출 경로를 막는 방향)
  function spawnRing(p, minD, maxD) {
    let best = null, bs = 1e9;
    for (let k = 0; k < 4; k++) {
      const q = roadNear(p, minD, maxD);
      const sc = G.exit ? MR.dist(q, G.exit) : k;
      if (sc < bs) { bs = sc; best = q; }
    }
    return best;
  }
  function makeCop(p) {
    const c = { kind: 'cop', pos: { x: p.x, z: p.z }, vel: { x: 0, z: 0 }, facing: 0, r: 0.5, stun: 0, mesh: X.makeChar(0x2f5bd3, 'cop'), path: [], pathT: 0, goal: null, wander: null };
    G.cops.push(c);
    return c;
  }
  function makeHunter(p) {
    const h = { kind: 'hunter', pos: { x: p.x, z: p.z }, vel: { x: 0, z: 0 }, facing: 0, r: 0.5, stun: 0, hp: CFG.HUNTER_HP, hpT: 0, bag: null, taserCd: 2, mesh: X.makeChar(0x333333, 'hunter'), path: [], pathT: 0, goal: null };
    const tag = X.makeTag('현상금 헌터', '#ff9a3c'); h.mesh.add(tag);
    G.hunters.push(h);
    return h;
  }

  // ================================================================ 아이템
  function rareBonus(a) {
    if (!a.isHuman || G.spectate) return 0;
    return Math.max(0, MR.meta.lv('informant') - 1) * 0.5 + MR.meta.lv('charm') * 0.25;
  }
  function rollItem(a) { return rng.weighted(MR.itemTable(rareBonus(a))).id; }
  function giveItem(a, id) {
    const slot = a.items[0] == null ? 0 : a.items[1] == null ? 1 : -1;
    if (slot < 0) return false;
    a.items[slot] = id;
    if (a === G.human && !G.spectate) MR.ui.itemRoulette(id, slot);
    log.info('ITEM', { msg: 'gain', who: a.name, item: id, slot });
    return true;
  }
  function useItem(a, slot) {
    const id = a.items[slot];
    if (!id) return;
    a.items[slot] = null;
    a.stats.items++;
    const fx = Math.sin(a.facing), fz = Math.cos(a.facing);
    log.info('ITEM', { msg: 'use', who: a.name, item: id, has_bag: a.bag ? (G.revealed ? (a.bag.real ? 'real' : 'fake') : 'yes') : 'none', in_vehicle: !!a.vehicle });
    switch (id) {
      case 'banana': {
        const p = { x: a.pos.x - fx * 2, z: a.pos.z - fz * 2 };
        const m = X.makeBanana(); m.position.set(p.x, 0.12, p.z);
        G.traps.push({ pos: p, mesh: m, owner: a, t: 0 });
        floatAt(a, '바나나 설치', '#f4d03f');
        break;
      }
      case 'booster':
        if (a.vehicle) a.vehicle.boostT = 4; else a.boostT = 4;
        floatAt(a, '부스터!', '#ff7a1a');
        X.burst(a.pos.x, 1, a.pos.z, 16, ['#ff7a1a', '#ffd23f'], 5, { grav: 2, life: 0.6 });
        break;
      case 'smoke': {
        const m = X.makeSmoke(); m.position.set(a.pos.x, 0, a.pos.z);
        G.smokes.push({ pos: { x: a.pos.x, z: a.pos.z }, t: 6, mesh: m });
        floatAt(a, '연막!', '#cfd6dd');
        break;
      }
      case 'taser': {
        let best = null, bd = 1e9;
        for (const e of [...G.agents, ...G.cops, ...G.hunters]) {
          if (e === a || e.vehicle) continue;
          const d = MR.dist(a.pos, e.pos);
          if (d > 18) continue;
          const dot = ((e.pos.x - a.pos.x) * fx + (e.pos.z - a.pos.z) * fz) / Math.max(d, 0.01);
          const score = d - dot * 6 - (e.bag && e.bag.real ? 8 : 0);
          if (dot > -0.2 && score < bd) { bd = score; best = e; }
        }
        const dir = best ? norm(best.pos.x - a.pos.x, best.pos.z - a.pos.z) : { x: fx, z: fz };
        fireBolt(a, dir);
        break;
      }
      case 'decoy': {
        if (a.bag && a.bag.real && G.revealed) {
          const b = spawnBag(false, a.pos.x - fx * 1.5, a.pos.z - fz * 1.5);
          b.isFakeBeacon = true;
          G.fakeBeacon = { x: b.pos.x, z: b.pos.z, t: 7, bag: b };
          MR.ui.feed(a.name + '의 가방 신호가 갑자기 멈췄다…?', '#ff8899');
          if (a === G.human) MR.ui.banner('미끼 투척!', '7초간 추적자들이 가짜 가방을 쫓는다', '#c084fc', 1.6);
        } else {
          const b = spawnBag(false, a.pos.x - fx * 1.8, a.pos.z - fz * 1.8);
          b.trap = true; b.owner = a;
          floatAt(a, '가짜 가방 함정 설치', '#c084fc');
        }
        break;
      }
      case 'magnet': a.magnetT = 6; floatAt(a, '자석 ON', '#e0115f'); break;
      case 'bribe': a.bribeT = 8; a.arrest = 0; floatAt(a, '뇌물 효과 8초', '#2ecc71'); break;
      case 'snitch': {
        if (a.bag && a.bag.real) {
          const others = G.agents.filter(o => o !== a);
          others.sort((p, q) => MR.dist(p.pos, a.pos) - MR.dist(q.pos, a.pos));
          G.falseSuspect = { agent: others[0], t: 6 };
          MR.ui.feed('익명 제보: "' + others[0].name + '(이)가 가방을 가졌어요!"', '#ff3355');
          log.info('NPC', { msg: 'false_report', by: a.name, target: others[0].name });
        } else if (!G.revealed) {
          // 털이 중 제보: 누가 진짜를 숨기고 있으면 즉시 경보, 아직 방에 있으면 사용자에게만 방 번호
          const rb = G.real;
          if (rb.state === 'held') reveal('익명 신고');
          else if (rb.room && rb.state === 'loose') {
            a.ai.knowRoom = rb.room;
            if (a === G.human && !G.spectate) MR.ui.banner('익명 제보', '진짜 가방은 방 ' + (rb.room.idx + 1) + ' 에 있다 (나만 안다)', '#ff3355', 2.4);
            log.debug('ITEM', { msg: 'snitch_tip', who: a.name, room: rb.room.idx + 1 });
          }
        } else if (G.phase === 'bags') {
          G.heatBonus++;
          const p = realBagPos();
          if (p) for (let k = 0; k < 2 && G.cops.length < CFG.COP_CAP; k++) makeCop(roadNear(p, 25, 45));
          MR.ui.feed('신고 접수: 경찰이 가방 쪽으로 출동!', '#ff3355');
        }
        break;
      }
    }
    if (a === G.human) X.sfx.item();
  }

  // ================================================================ 가방
  function spawnBag(real, x, z) {
    const b = {
      id: G.bags.length, real, value: real ? CFG.BAG_VALUE * (G.mut.id === 'gold' ? 2 : 1) : 0, init: 0,
      state: 'loose', holder: null, pos: { x, z }, y: 0.4, vx: 0, vy: 0, vz: 0, mesh: X.makeBag(), ring: X.makeRing(0xf4c430, 1),
      prevHolder: null, prevT: -99, discarded: false, trap: false, owner: null, exposed: false, isFakeBeacon: false, air: null,
    };
    b.init = b.value;
    b.mesh.scale.setScalar(1.3);
    G.scene.add(b.mesh);
    G.bags.push(b);
    return b;
  }
  function destroyBag(b) {
    b.state = 'gone';
    if (b.holder && b.holder.bag === b) b.holder.bag = null;
    b.holder = null;
    X.remove(b.mesh); X.remove(b.ring);
  }
  function pickupBag(a, b) {
    if (b.trap) {
      if (b.owner === a) return;
      X.burst(b.pos.x, 0.8, b.pos.z, 40, ['#111', '#3b2d6b', '#6b4fbf'], 6);
      X.sfx.boom();
      a.stun = 1.6; a.iframe = 0;
      floatAt(a, '함정이었다! 잉크 폭탄', '#c084fc', true);
      MR.ui.feed(a.name + ' → ' + b.owner.name + '의 가짜 가방 함정에 걸림', '#c084fc');
      log.info('BAG', { msg: 'trap_triggered', victim: a.name, owner: b.owner.name });
      destroyBag(b);
      return;
    }
    b.state = 'held'; b.holder = a; a.bag = b; a.bagT = G.t; a.warnedFake = false;
    a.stats.picked++; G.stats.bagPickups++;
    if (!b.real) { G.stats.fakePicks++; a.ai.knownFake[b.id] = true; } // 한 번 쥐어 본 가짜는 기억한다
    if (b.isFakeBeacon && G.fakeBeacon && G.fakeBeacon.bag === b) G.fakeBeacon.t = 0;
    if (b.real && !G.revealed) { a.ai.leaveT = G.t + rng.range(2, 10); a.ai.exitDoor = null; }
    // 진위는 주운 사람만 안다: 로그 msg 에도 남기되 피드(전원 공개)엔 안 띄움
    // 경보 전 진위는 DEBUG 레벨에만 (F3 기본 INFO 화면으로 엿보기 방지)
    log.info('BAG', { msg: 'pickup', who: a.name, real: G.revealed ? b.real : 'hidden', room: b.room ? b.room.idx + 1 : '-', revealed: G.revealed, discarded: b.discarded, inside: W.inBuilding(G.world, a.pos) });
    if (!G.revealed) log.debug('BAG', { msg: 'pickup_truth', who: a.name, real: b.real });
    if (a === G.human && !G.spectate) {
      if (b.real) {
        MR.ui.banner('진짜 가방!', G.revealed ? MR.won(b.value) + ' — 모두가 쫓아온다! 출구로!' : '아무도 모른다. 몰래 건물을 빠져나가라 (나가는 순간 전원에게 경보)', '#ffd23f', 2.8);
        X.sfx.fanfare();
      } else MR.ui.banner('가짜 가방…', '남들은 모른다. 들고 허세 부리거나 G로 버리기', '#c084fc', 2.2);
    }
    if (b.real && G.revealed) {
      MR.ui.feed(a.name + '(이)가 진짜 가방을 낚아챘다!', '#ff4757');
      if (a === G.human || MR.dist(a.pos, G.focus.pos) < 25) slowmo(0.5, 0.35);
    }
  }
  function dropBag(a, opts) {
    const b = a.bag;
    if (!b) return null;
    opts = opts || {};
    a.bag = null;
    b.state = 'loose'; b.holder = null;
    b.pos = { x: a.pos.x, z: a.pos.z }; b.y = 1.2;
    const ang = rng.range(0, Math.PI * 2), sp = opts.fling ? rng.range(4, 7) : 1.5;
    b.vx = Math.cos(ang) * sp; b.vz = Math.sin(ang) * sp; b.vy = opts.fling ? 6 : 2;
    b.prevHolder = a; b.prevT = G.t;
    if (opts.discard) b.discarded = true;
    a.stats.carry += G.t - a.bagT;
    log.info('BAG', { msg: 'drop', who: a.name, real: G.revealed ? b.real : 'hidden', reason: opts.reason || 'drop' });
    return b;
  }
  // KO: 가방을 통째로 떨군다 (v0.2.0: 돈 조각 분할 없음, 가방 가치 고정)
  function koDrop(a, by) {
    const b = a.bag;
    if (!b) return;
    dropBag(a, { fling: true, reason: 'ko' });
    a.stun = Math.max(a.stun, 1.0);
    G.stats.ko++;
    if (by && by.stats) by.stats.ko++;
    X.sfx.boom(); shakeNear(a.pos, 0.6);
    X.burst(a.pos.x, 1.2, a.pos.z, 30, ['#ffd23f', '#ffffff', '#ff4757'], 7);
    MR.ui.feed('KO! ' + a.name + '(이)가 가방을 놓쳤다' + (by ? ' (by ' + byName(by) + ')' : ''), '#ffd23f');
    if (a === G.human || (by && by === G.human)) slowmo(0.6, 0.3);
  }
  function exposeDecoy(b, holder) {
    const ep = holder ? holder.pos : b.pos;
    X.burst(ep.x, 1.4, ep.z, 40, ['#ff6bcb', '#7bed9f', '#70a1ff', '#eccc68'], 6);
    if (holder) floatAt(holder, '가짜 가방이었다!', '#ff6bcb', true);
    MR.ui.feed((holder ? holder.name + '의 ' : '') + '가방은 가짜!', '#ff6bcb');
    log.info('BAG', { msg: 'decoy_exposed', holder: holder ? holder.name : '-' });
    destroyBag(b);
    if (holder) holder.bag = null;
  }
  function realBagPos() {
    const b = G.real;
    if (!b) return null;
    switch (b.state) {
      case 'held': return b.holder.vehicle ? b.holder.vehicle.pos : b.holder.pos;
      case 'hunter': case 'van': return b.holder.pos;
      case 'air': return b.air.pos;
      case 'loose': return b.pos;
      default: return null;
    }
  }
  function airborne(a) { return a.vehicle && a.vehicle.kind === 'heli' && a.vehicle.alt > 2; }
  function inSmoke(p) { for (const s of G.smokes) if (MR.dist2(s.pos, p) < 49) return true; return false; }
  function bagHidden() {
    if (!G.revealed || !G.real) return true;
    if (G.blackoutT > 0) return true;
    const b = G.real;
    if (b.state === 'held') {
      const h = b.holder;
      if (h.vehicle && h.vehicle.kind === 'heli' && h.vehicle.alt > 3) return false;
      if (h.disguiseT > 0) return true;
      if (inSmoke(h.pos)) return true;
    }
    if (b.state === 'pending' || b.state === 'gone') return true;
    return false;
  }
  function updateBeacon() {
    const fb = G.fakeBeacon;
    if (fb && fb.t > 0 && G.revealed) {
      G.beacon = { x: fb.x, z: fb.z, live: true, fake: true, ent: null };
      G.lastKnown = { x: fb.x, z: fb.z, t: G.t };
    } else if (!bagHidden()) {
      const p = realBagPos();
      const b = G.real;
      const ent = b.state === 'held' || b.state === 'hunter' || b.state === 'van' ? b.holder : null;
      G.beacon = { x: p.x, z: p.z, live: true, fake: false, ent, state: b.state };
      G.lastKnown = { x: p.x, z: p.z, t: G.t };
    } else if (G.revealed && G.lastKnown && G.real.state !== 'pending') {
      G.beacon = { x: G.lastKnown.x, z: G.lastKnown.z, live: false, fake: false, ent: null };
    } else G.beacon = null;
  }
  // 경보: 진짜 가방이 건물 밖으로 나간 순간(또는 건물 안에서 HOLD_LIMIT 초 / 익명 신고) 전원에게 공개 → 추격 시작
  function reveal(reason) {
    if (G.revealed) return;
    G.revealed = true; G.revealT = G.t; G.alertReason = reason;
    const b = G.real;
    const holder = b.state === 'held' ? b.holder : null;
    const who = holder ? holder.name : b.state === 'loose' ? '(바닥에 떨어짐)' : b.state === 'van' ? '(호송차)' : '(헌터)';
    if (G.phase !== 'bags') { setPhase('bags'); G.bagsT = G.t; G.nextEvent = G.t + 14; }
    openAllDoors('경보');
    let fakes = 0;
    for (const fb of G.bags.slice()) if (!fb.real && !fb.trap && !fb.isFakeBeacon && (fb.state === 'held' || fb.state === 'loose')) { exposeDecoy(fb, fb.state === 'held' ? fb.holder : null); fakes++; }
    X.sfx.alarm();
    setExit(pickRevealExit());
    const nGuard = G.mut.id === 'strike' ? 1 : 2;
    for (let k = 0; k < nGuard; k++) {
      const c = makeCop({ x: G.exit.x + rng.range(-4, 4), z: G.exit.z + rng.range(-4, 4) });
      c.guard = true;
    }
    if (holder && holder === G.human && !G.spectate) MR.ui.banner('들켰다! 경보 발령', '전원이 쫓아온다 → 출구: ' + G.exit.name, '#ff4757', 2.8);
    else MR.ui.banner('경보! 진짜 가방이 빠져나갔다', '범인: ' + who + ' · ' + reason, '#ff4757', 2.8);
    MR.ui.feed('WANTED — 진짜 가방: ' + who + ' (' + reason + ')', '#ff4757');
    MR.ui.feed('출구 결정 → ' + G.exit.name + ' (경찰 ' + nGuard + '명 봉쇄)', '#2ecc71');
    const p = realBagPos();
    const held = holder ? G.t - holder.bagT : 0;
    log.info('BAG', { msg: 'alert', reason, holder: who, fakes_exposed: fakes, held_s: held.toFixed(1), x: p ? p.x.toFixed(0) : '-', z: p ? p.z.toFixed(0) : '-', exit: G.exit.name, exit_dist: p ? MR.dist(p, G.exit).toFixed(0) : '-' });
    // 연출: 범인에게 잠깐 카메라 컷 (내가 범인이면 슬로모만)
    if (holder && holder !== G.focus && p) G.cine = { x: p.x, z: p.z, t: 1.5, zoom: 1.4 };
    slowmo(0.8, 0.3);
  }
  function openAllDoors(why) {
    let n = 0;
    for (const m of G.missions) if (!m.done) { completeMission(m, null, true); n++; }
    G.allOpen = true;
    if (n) log.info('MISSION', { msg: 'all_doors_open', why, opened: n });
  }

  // ================================================================ 돈 조각
  function spawnBundles(x, z, total, n) {
    if (total < 1e5) return;
    n = Math.max(1, n | 0);
    const each = total / n;
    for (let k = 0; k < n; k++) {
      if (G.bundles.length > 240) { const old = G.bundles.shift(); X.remove(old.mesh); }
      const ang = rng.range(0, Math.PI * 2), sp = rng.range(3, 7);
      const m = X.makeBundle();
      G.bundles.push({ pos: { x, z }, y: 1.4, vx: Math.cos(ang) * sp, vz: Math.sin(ang) * sp, vy: rng.range(4, 8), value: each, mesh: m, t: 0, spin: rng.range(-6, 6) });
    }
    X.burst(x, 1.3, z, Math.min(30, n * 5), ['#2ecc71', '#a3f7bf', '#f4d03f'], 6);
    G.stats.drops++;
  }
  function rainBundles(x, z, n, lo, hi, radius) {
    for (let k = 0; k < n; k++) {
      const m = X.makeBundle();
      const px = x + rng.range(-radius, radius), pz = z + rng.range(-radius, radius);
      G.bundles.push({ pos: { x: px, z: pz }, y: rng.range(14, 26), vx: 0, vz: 0, vy: 0, value: rng.range(lo, hi), mesh: m, t: 0, spin: rng.range(-6, 6) });
    }
  }
  function collectBundle(a, bn) {
    a.combo = a.comboT > 0 ? a.combo + 1 : 1;
    a.comboT = 1.6;
    const bonus = 1 + 0.05 * Math.min(a.combo - 1, 10);
    const v = bn.value * bonus;
    a.cash += v;
    if (a === G.focus) {
      X.sfx.coin();
      X.float('+' + MR.won(v) + (a.combo > 1 ? '  x' + a.combo : ''), { x: a.pos.x, y: 2.4, z: a.pos.z }, a.combo > 4 ? '#ffd23f' : '#7bed9f', a.combo > 6);
    }
  }

  // ================================================================ 전투
  function byName(e) { return e.kind === 'agent' ? e.name : e.kind === 'cop' ? '경찰' : e.kind === 'hunter' ? '헌터' : e.police ? '경찰차' : '자동차'; }
  function floatAt(e, txt, color, big) { X.float(txt, { x: e.pos.x, y: 2.6, z: e.pos.z }, color, big); }
  function shakeNear(p, amt) { if (G.focus && MR.dist(p, G.focus.pos) < 30) G.shake = Math.max(G.shake, amt); }
  function slowmo(dur, scale) { if (G.sim) return; G.slow.t = Math.max(G.slow.t, dur); G.slow.scale = Math.min(G.slow.t > 0 ? G.slow.scale : 1, scale); }
  function norm(x, z) { const l = Math.hypot(x, z) || 1; return { x: x / l, z: z / l }; }

  function perfectDodge(e, attacker) {
    e.stats.perfect++; G.stats.perfect++;
    e.boostT = Math.max(e.boostT, 1.5);
    floatAt(e, 'PERFECT!', '#7fd4ff', true);
    log.info('COMBAT', { msg: 'perfect_dodge', who: e.name, vs: byName(attacker) });
    if (e === G.focus || attacker === G.focus) { slowmo(0.55, 0.25); X.sfx.perfect(); }
  }
  // power: 1 = 펀치, 2 = KO급(차/돌진/테이저)
  function hitEntity(att, e, power, dir) {
    if (e.kind === 'agent') {
      if (e.vehicle) return;
      if (e.iframe > 0) { if (e.dodgeIF > 0) perfectDodge(e, att); return; }
      e.iframe = 0.3;
      e.stun = Math.max(e.stun, power >= 2 ? 1.2 : 0.35);
      const d = dir || norm(e.pos.x - att.pos.x, e.pos.z - att.pos.z);
      e.vel.x = d.x * 7 * power; e.vel.z = d.z * 7 * power;
      e.punchWind = 0; e.escapeT = 0;
      if (att.stats) att.stats.hits++;
      G.stats.hits++;
      e.stats.taken++;
      if (e === G.focus || att === G.focus) { X.sfx.hit(); shakeNear(e.pos, 0.35 * power); }
      X.burst(e.pos.x, 1.4, e.pos.z, 8, ['#ffffff', '#ffd23f'], 4, { life: 0.4 });
      // 장갑 업그레이드: 내 펀치의 기절 시간 +15%/레벨 (v0.2.0: 돈 털기 배율 → 기절 시간)
      if (att === G.human && !G.spectate && power < 2) e.stun *= 1 + 0.15 * MR.meta.lv('gloves');
      if (e.bag) {
        // v0.2.0: 진짜/가짜 모두 같은 반응 → 때려 봐서 진위를 알 수 없음. 가방은 통째로만 떨어진다.
        if (power >= 2) { koDrop(e, att); return; }
        e.hits.push(G.t);
        e.hits = e.hits.filter(t => G.t - t < CFG.KO_WINDOW);
        const need = att.role === 'bruiser' ? 2 : CFG.KO_HITS;
        floatAt(e, '가방 흔들림 ' + e.hits.length + '/' + need, '#ff6b81');
        log.info('COMBAT', { msg: 'bag_hit', by: byName(att), victim: e.name, hits: e.hits.length, need });
        if (e.hits.length >= need) { e.hits = []; koDrop(e, att); }
      }
    } else if (e.kind === 'cop') {
      // 경찰은 기절에서 깨어난 직후 1.5초간 다시 기절하지 않음 (무한 경직 방지)
      if (e.stun > 0 || e.stunImmune > 0) { X.burst(e.pos.x, 1.6, e.pos.z, 4, ['#70a1ff'], 3, { life: 0.3 }); return; }
      e.stun = power >= 2 ? 2.2 : 0.9;
      e.stunImmune = e.stun + 1.5;
      const d = dir || norm(e.pos.x - att.pos.x, e.pos.z - att.pos.z);
      e.vel.x = d.x * 8; e.vel.z = d.z * 8;
      X.burst(e.pos.x, 1.4, e.pos.z, 6, ['#ffffff', '#70a1ff'], 4, { life: 0.4 });
      if (att === G.focus) X.sfx.hit();
    } else if (e.kind === 'hunter') {
      e.stun = power >= 2 ? 2.0 : 0.8;
      e.hp -= power; e.hpT = 6;
      const d = dir || norm(e.pos.x - att.pos.x, e.pos.z - att.pos.z);
      e.vel.x = d.x * 7; e.vel.z = d.z * 7;
      if (att === G.focus) X.sfx.hit();
      X.burst(e.pos.x, 1.4, e.pos.z, 6, ['#ffffff', '#ff9a3c'], 4, { life: 0.4 });
      if (e.hp <= 0) {
        e.hp = CFG.HUNTER_HP; e.stun = 2.2;
        if (e.bag) {
          const b = e.bag; e.bag = null;
          b.state = 'loose'; b.holder = null; b.pos = { x: e.pos.x, z: e.pos.z }; b.y = 1.2; b.vx = rng.range(-4, 4); b.vz = rng.range(-4, 4); b.vy = 6;
          b.prevHolder = null;
          MR.ui.feed(byName(att) + '(이)가 헌터를 쓰러뜨리고 가방을 털었다!', '#ff9a3c');
          log.info('NPC', { msg: 'hunter_robbed', by: byName(att), value: b.value });
          X.sfx.boom();
        }
      }
    }
  }
  function hitVan(att, v, power) {
    v.hp -= power; v.flash = 0.15;
    if (att === G.focus) { X.sfx.hit(); G.shake = Math.max(G.shake, 0.3); }
    floatAt(v, '호송차 ' + Math.max(0, v.hp) + '/' + CFG.VAN_HP, '#70a1ff');
    if (v.hp <= 0 && !v.dead) {
      v.dead = true;
      const b = v.bag;
      b.state = 'loose'; b.holder = null; b.pos = { x: v.pos.x, z: v.pos.z }; b.y = 2; b.vx = rng.range(-4, 4); b.vz = rng.range(-4, 4); b.vy = 7;
      b.prevHolder = null;
      X.burst(v.pos.x, 1.5, v.pos.z, 60, ['#ff4757', '#ffa502', '#2f3542', '#ffffff'], 9);
      X.sfx.boom(); shakeNear(v.pos, 0.8);
      G.stats.vansBusted++;
      MR.ui.feed(byName(att) + '(이)가 호송차를 털었다! 가방이 튀어나옴', '#70a1ff');
      log.info('NPC', { msg: 'van_busted', by: byName(att), value: b.value });
      X.remove(v.mesh);
    }
  }
  function resolvePunch(a) {
    const R = CFG.PUNCH_RANGE + (a.role === 'bruiser' ? 0.6 : 0);
    const fx = Math.sin(a.facing), fz = Math.cos(a.facing);
    let any = false;
    for (const e of [...G.agents, ...G.cops, ...G.hunters]) {
      if (e === a || e.vehicle) continue;
      const dx = e.pos.x - a.pos.x, dz = e.pos.z - a.pos.z, d = Math.hypot(dx, dz);
      if (d < R + e.r && (dx * fx + dz * fz) / Math.max(d, 0.01) > 0.3) { hitEntity(a, e, 1, { x: fx, z: fz }); any = true; }
    }
    for (const v of G.vans) if (!v.dead && MR.dist(v.pos, a.pos) < R + 2.4) { hitVan(a, v, 1); any = true; }
    if (!any && a === G.focus) X.sfx.whoosh();
  }
  function aimAssist(a) {
    let best = null, bd = 3.6;
    for (const e of [...G.agents, ...G.cops, ...G.hunters, ...G.vans]) {
      if (e === a || e.vehicle || e.dead) continue;
      const d = MR.dist(a.pos, e.pos) - (e.kind ? 0 : 2);
      if (d < bd) { bd = d; best = e; }
    }
    if (best) a.facing = MR.angleTo(a.pos, best.pos);
  }
  function fireBolt(owner, dir) {
    const m = X.makeBolt();
    const p = { x: owner.pos.x + dir.x * 1.2, z: owner.pos.z + dir.z * 1.2 };
    m.position.set(p.x, 1.3, p.z);
    G.bolts.push({ pos: p, vel: { x: dir.x * 30, z: dir.z * 30 }, owner, t: 0.8, mesh: m });
    if (owner === G.focus || MR.dist(owner.pos, G.focus.pos) < 25) X.sfx.whoosh();
  }

  // ================================================================ 탈것
  function enterVehicle(a, v) {
    v.driver = a; a.vehicle = v; a.mesh.visible = false; a.vel.x = a.vel.z = 0; a.escapeT = 0;
    if (v.kind === 'heli') v.fuel = Math.max(v.fuel, 1);
    log.info('VEHICLE', { msg: 'enter', who: a.name, kind: v.kind, has_bag: a.bag ? (G.revealed ? (a.bag.real ? 'real' : 'fake') : 'yes') : 'none' });
    if (a === G.human && v.kind === 'heli') MR.ui.banner('헬기 탑승!', '연료 ' + v.fuel.toFixed(1) + '초 · 비행 중엔 위치가 다 보인다', '#70a1ff', 1.8);
  }
  function exitVehicle(a) {
    const v = a.vehicle;
    if (!v) return;
    if (v.kind === 'heli' && v.alt > 1) { v.landing = true; return; } // 공중에서 E = 착륙
    v.driver = null; a.vehicle = null; a.mesh.visible = true;
    const side = { x: Math.cos(v.heading) * 2.6, z: -Math.sin(v.heading) * 2.6 };
    a.pos.x = v.pos.x + side.x; a.pos.z = v.pos.z + side.z;
    W.resolve(G.world, a.pos, a.r);
    log.info('VEHICLE', { msg: 'exit', who: a.name, kind: v.kind });
  }
  function carMax(v) {
    let m = CFG.CAR_MAX * (v.police ? 0.92 : 1) * (G.mut.id === 'rush' ? 1.2 : 1) * (v.boostT > 0 ? 1.4 : 1);
    if (v.driver === G.human && !G.spectate) m *= 1 + 0.06 * MR.meta.lv('garage');
    return m;
  }
  // inp: {mx,mz,brake} — 원하는 방향 (직관형 조작)
  function driveVehicle(v, inp, dt) {
    v.boostT = Math.max(0, v.boostT - dt);
    if (v.kind === 'heli') return flyHeli(v, inp, dt);
    const want = Math.hypot(inp.mx, inp.mz) > 0.1;
    if (v.revT > 0) {
      v.revT -= dt; v.speed = -6;
    } else if (want) {
      const th = Math.atan2(inp.mx, inp.mz), diff = MR.wrapAngle(th - v.heading);
      const rate = 2.8 * MR.clamp(Math.abs(v.speed) / 5, 0.3, 1);
      v.heading += MR.clamp(diff, -rate * dt, rate * dt);
      const thr = Math.abs(diff) < 1.2 ? 1 : 0.35;
      v.speed += 18 * thr * dt;
      if (Math.abs(v.speed) < 1.2) v.stuck += dt; else v.stuck = 0;
      if (v.stuck > 1.0 && (!v.driver || !v.driver.isHuman || G.spectate)) { v.revT = 0.7; v.stuck = 0; }
    } else v.speed *= 1 - Math.min(1, 1.6 * dt);
    if (inp.brake) v.speed *= 1 - Math.min(1, 4 * dt);
    v.speed = MR.clamp(v.speed, -8, carMax(v));
    v.pos.x += Math.sin(v.heading) * v.speed * dt;
    v.pos.z += Math.cos(v.heading) * v.speed * dt;
    if (W.resolve(G.world, v.pos, 1.7)) {
      if (Math.abs(v.speed) > 12) { damageCar(v, 6, null); shakeNear(v.pos, 0.3); }
      v.speed *= 0.35;
    }
  }
  function flyHeli(v, inp, dt) {
    const flying = v.driver && v.fuel > 0 && !v.landing;
    const targetAlt = flying ? 26 : 0;
    v.alt += MR.clamp(targetAlt - v.alt, -9 * dt, 10 * dt);
    if (v.alt > 1) v.fuel = Math.max(0, v.fuel - dt);
    else v.fuel = Math.min(CFG.HELI_FUEL, v.fuel + dt * 0.25);
    if (v.fuel <= 0) v.landing = true;
    if (v.alt < 0.3) v.landing = false;
    const sp = v.alt > 15 ? CFG.HELI_SPEED : v.alt > 2 ? 6 : 0;
    const tvx = inp.mx * sp, tvz = inp.mz * sp;
    const k = 1 - Math.exp(-3 * dt);
    v.vel.x += (tvx - v.vel.x) * k; v.vel.z += (tvz - v.vel.z) * k;
    v.pos.x += v.vel.x * dt; v.pos.z += v.vel.z * dt;
    if (Math.hypot(v.vel.x, v.vel.z) > 1) v.heading = Math.atan2(v.vel.x, v.vel.z);
    v.speed = Math.hypot(v.vel.x, v.vel.z);
    const M = CFG.MAP - 4; v.pos.x = MR.clamp(v.pos.x, -M, M); v.pos.z = MR.clamp(v.pos.z, -M, M);
    if (v.alt < 20) W.resolve(G.world, v.pos, 3.0);
  }
  function damageCar(v, dmg, by) {
    if (v.dead || v.kind === 'heli') return;
    v.hp -= dmg;
    if (v.hp > 0) return;
    v.dead = true; v.deadT = 4;
    X.burst(v.pos.x, 1.5, v.pos.z, 70, ['#ff4757', '#ffa502', '#2f3542', '#ffd23f'], 10);
    X.sfx.boom(); shakeNear(v.pos, 1.0);
    v.mesh.traverse(o => { if (o.material && o.material.color) { o.material = o.material.clone(); o.material.color.multiplyScalar(0.25); } });
    log.info('VEHICLE', { msg: 'destroyed', driver: v.driver ? v.driver.name : '-', by: by ? byName(by) : '-' });
    const d = v.driver;
    if (d) {
      exitVehicle(d);
      d.stun = 1.2;
      if (d.bag && d.bag.real) koDrop(d, by);
      MR.ui.feed('차량 폭발! ' + d.name + ' 튕겨나옴', '#ffa502');
    }
  }
  function vehicleCollisions() {
    const movers = G.cars.filter(v => !v.dead && v.kind === 'car' && Math.abs(v.speed) > 0.5);
    for (const v of movers) {
      const s = Math.abs(v.speed);
      for (const e of [...G.agents, ...G.cops, ...G.hunters]) {
        if (e.vehicle || e === v.driver) continue;
        const d = MR.dist(v.pos, e.pos);
        if (d > 1.9 + e.r) continue;
        const dir = norm(e.pos.x - v.pos.x, e.pos.z - v.pos.z);
        if (s > 7) {
          const att = v.driver || v;
          if (v.police && e.kind === 'agent') {
            if (e.dodgeIF > 0) perfectDodge(e, v);
            else if (e.iframe <= 0) { e.stun = Math.max(e.stun, 1.2); e.iframe = 0.4; e.vel.x = dir.x * 12; e.vel.z = dir.z * 12; floatAt(e, '경찰차에 치임', '#70a1ff'); }
          } else if (!(v.police && e.kind !== 'agent')) hitEntity(att, e, 2, dir);
          v.speed *= 0.6;
        }
        e.pos.x = v.pos.x + dir.x * (1.95 + e.r); e.pos.z = v.pos.z + dir.z * (1.95 + e.r);
      }
    }
    const cars = G.cars.filter(v => !v.dead && v.kind === 'car');
    for (let i = 0; i < cars.length; i++) for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i], b = cars[j], d = MR.dist(a.pos, b.pos);
      if (d > 3.4 || d < 0.01) continue;
      const n = norm(b.pos.x - a.pos.x, b.pos.z - a.pos.z), push = (3.4 - d) / 2;
      a.pos.x -= n.x * push; a.pos.z -= n.z * push; b.pos.x += n.x * push; b.pos.z += n.z * push;
      const rel = Math.abs(a.speed) + Math.abs(b.speed);
      if (rel > 10) {
        const carrierCar = (c) => c.driver && c.driver.bag && c.driver.bag.real;
        if (a.police && carrierCar(b)) damageCar(b, 20, a);
        else if (b.police && carrierCar(a)) damageCar(a, 20, b);
        else { damageCar(a, 8, b.driver); damageCar(b, 8, a.driver); }
        X.burst((a.pos.x + b.pos.x) / 2, 1, (a.pos.z + b.pos.z) / 2, 12, ['#ffd23f', '#ffffff'], 5, { life: 0.5 });
        shakeNear(a.pos, 0.4);
        a.speed *= 0.4; b.speed *= 0.4;
      }
    }
  }

  // ================================================================ 이동 공통
  function separate(list, minD) {
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j];
      if (a.vehicle || b.vehicle) continue;
      const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, d2 = dx * dx + dz * dz, m = minD || (a.r + b.r);
      if (d2 > m * m || d2 < 1e-6) continue;
      const d = Math.sqrt(d2), p = (m - d) / 2;
      a.pos.x -= dx / d * p; a.pos.z -= dz / d * p; b.pos.x += dx / d * p; b.pos.z += dz / d * p;
    }
  }
  // 경로 따라가기 → 원하는 방향 반환
  function pathDir(e, goal, refresh) {
    const ai = e.ai || e;
    const g = goal;
    const from = e.vehicle ? e.vehicle.pos : e.pos;
    const dg = MR.dist(from, g);
    if (dg < 22 && W.losClear(G.world, from, g)) { ai.path = []; ai.goal = null; return norm(g.x - from.x, g.z - from.z); }
    if (!ai.goal || MR.dist(ai.goal, g) > 4 || G.t > ai.pathT || !ai.path.length) {
      ai.path = W.findPath(G.world, from, g);
      ai.goal = { x: g.x, z: g.z };
      ai.pathT = G.t + (refresh || 0.8) + rng.next() * 0.4;
    }
    while (ai.path.length > 1 && MR.dist(from, ai.path[0]) < (e.vehicle ? 4 : 1.3)) ai.path.shift();
    const wp = ai.path[0] || g;
    return norm(wp.x - from.x, wp.z - from.z);
  }
  function moveNPC(e, dir, speed, dt) {
    if (e.stun > 0) {
      e.stun -= dt;
      const k = Math.exp(-5 * dt); e.vel.x *= k; e.vel.z *= k;
    } else {
      const k = 1 - Math.exp(-10 * dt);
      e.vel.x += (dir.x * speed - e.vel.x) * k; e.vel.z += (dir.z * speed - e.vel.z) * k;
    }
    e.pos.x += e.vel.x * dt; e.pos.z += e.vel.z * dt;
    W.resolve(G.world, e.pos, e.r);
    const sp = Math.hypot(e.vel.x, e.vel.z);
    if (sp > 0.5) e.facing = rotToward(e.facing, Math.atan2(e.vel.x, e.vel.z), 12 * dt);
  }
  function rotToward(a, b, max) { return a + MR.clamp(MR.wrapAngle(b - a), -max, max); }

  // ================================================================ 에이전트 업데이트
  function speedOf(a) {
    let s = CFG.SPEED * MR.ROLES[a.role].speed;
    if (a === G.human && !G.spectate) s *= 1 + 0.04 * MR.meta.lv('shoes');
    // 가방 무게: 진짜/가짜 동일 (속도로 진위가 드러나지 않게). 가치가 줄지 않으므로 끝까지 무겁다.
    if (a.bag) s *= CFG.BAG_WEIGHT - (G.mut.id === 'heavy' ? 0.1 : 0);
    if (a.boostT > 0) s *= 1.55;
    if (a.dashT > 0) s *= 1.8;
    return s;
  }
  function updateAgent(a, inp, dt) {
    for (const k of ['stun', 'iframe', 'dodgeIF', 'dodgeT', 'dodgeCd', 'punchCd', 'punchAnim', 'abilityCd', 'dashT', 'chargeT', 'disguiseT', 'boostT', 'bribeT', 'magnetT', 'comboT'])
      a[k] = Math.max(0, a[k] - dt);
    if (a.comboT <= 0) a.combo = 0;
    if (!a.arrestTouch) a.arrest = Math.max(0, a.arrest - dt * 0.6);
    a.arrestTouch = false;

    // 아이템/능력은 차 안에서도
    if (a.stun <= 0) {
      if (inp.use1) useItem(a, 0);
      if (inp.use2) useItem(a, 1);
      if (inp.ability && a.abilityCd <= 0 && !a.vehicle) useAbility(a);
      if (inp.drop && a.bag && !a.vehicle) { dropBag(a, { discard: true, reason: 'discard' }); if (a === G.human) floatAt(a, '가방 버림', '#c084fc'); }
    }
    if (a.vehicle) {
      const v = a.vehicle;
      if (inp.interact && a.stun <= 0) { exitVehicle(a); return; }
      driveVehicle(v, inp, dt);
      a.pos.x = v.pos.x; a.pos.z = v.pos.z;
      return;
    }
    if (inp.interact && a.stun <= 0) {
      let best = null, bd = 3.6;
      for (const v of G.cars) {
        if (v.dead || v.police || v.driver) continue;
        const d = MR.dist(v.pos, a.pos) - (v.kind === 'heli' ? 1.2 : 0);
        if (d < bd) { bd = d; best = v; }
      }
      if (best) { enterVehicle(a, best); return; }
    }

    if (a.stun > 0) {
      const k = Math.exp(-6 * dt); a.vel.x *= k; a.vel.z *= k;
      a.punchWind = 0;
    } else {
      if (inp.punch && a.punchCd <= 0 && a.punchWind <= 0) {
        a.punchWind = a.isHuman && !G.spectate ? 0.05 : 0.16;
        a.punchCd = CFG.PUNCH_CD;
        a.punchId++;
        aimAssist(a);
      }
      if (a.punchWind > 0) {
        a.punchWind -= dt;
        if (a.punchWind <= 0) { a.punchAnim = 0.18; resolvePunch(a); }
      }
      if (inp.dodge && a.dodgeCd <= 0) {
        const l = Math.hypot(inp.mx, inp.mz);
        a.dodgeDir = l > 0.1 ? { x: inp.mx / l, z: inp.mz / l } : { x: Math.sin(a.facing), z: Math.cos(a.facing) };
        a.dodgeT = 0.28; a.iframe = CFG.DODGE_T; a.dodgeIF = CFG.DODGE_T + 0.05;
        a.dodgeCd = a.role === 'runner' ? 1.5 : CFG.DODGE_CD;
        if (a === G.focus) X.sfx.whoosh();
      }
      if (a.dodgeT > 0) {
        a.vel.x = a.dodgeDir.x * 17; a.vel.z = a.dodgeDir.z * 17;
      } else if (a.chargeT > 0) {
        const fx = Math.sin(a.facing), fz = Math.cos(a.facing);
        a.vel.x = fx * 17; a.vel.z = fz * 17;
        if (!a.chargeHit) {
          for (const e of [...G.agents, ...G.cops, ...G.hunters]) {
            if (e === a || e.vehicle) continue;
            if (MR.dist(e.pos, a.pos) < 1.7) { hitEntity(a, e, 2, { x: fx, z: fz }); a.chargeHit = true; a.chargeT = Math.min(a.chargeT, 0.05); break; }
          }
          for (const v of G.vans) if (!v.dead && MR.dist(v.pos, a.pos) < 3) { hitVan(a, v, 2); a.chargeHit = true; break; }
        }
      } else {
        const s = speedOf(a);
        const k = 1 - Math.exp(-14 * dt);
        a.vel.x += (inp.mx * s - a.vel.x) * k; a.vel.z += (inp.mz * s - a.vel.z) * k;
      }
    }
    a.pos.x += a.vel.x * dt; a.pos.z += a.vel.z * dt;
    W.resolve(G.world, a.pos, a.r);
    const sp = Math.hypot(a.vel.x, a.vel.z);
    if (sp > 0.6 && a.punchWind <= 0 && a.punchAnim <= 0) a.facing = rotToward(a.facing, Math.atan2(a.vel.x, a.vel.z), 14 * dt);
  }
  function useAbility(a) {
    const role = MR.ROLES[a.role];
    a.abilityCd = role.cd;
    log.info('ABILITY', { who: a.name, role: a.role });
    switch (a.role) {
      case 'hacker': {
        // 32m 안의 가방(들고 있든 바닥이든) 진위 스캔 — 결과는 해커 본인만 본다
        let found = 0;
        for (const o of G.agents) if (o !== a && o.bag && MR.dist(o.pos, a.pos) < 32) {
          found++;
          if (o.bag.real) a.ai.knowReal = o;
          if (a === G.human && !G.spectate) floatAt(o, o.bag.real ? '진짜 가방!' : '가짜 가방', o.bag.real ? '#ff4757' : '#c084fc', true);
        }
        for (const b of G.bags) if (b.state === 'loose' && MR.dist(b.pos, a.pos) < 32) {
          b.scanned = true; found++;
          if (b.real && b.room) a.ai.knowRoom = b.room;
          if (a === G.human && !G.spectate) X.float(b.real ? '진짜!' : b.trap ? '함정!' : '가짜', { x: b.pos.x, y: 1.8, z: b.pos.z }, b.real ? '#ff4757' : '#c084fc', true);
        }
        X.burst(a.pos.x, 1, a.pos.z, 30, ['#22d3ee', '#ffffff'], 9, { grav: 0, up: 0, life: 0.8 });
        if (a === G.human && !G.spectate) MR.ui.feed('스캔 완료: 가방 ' + found + '개 확인 (나만 봄)', '#22d3ee');
        log.debug('ABILITY', { msg: 'scan', who: a.name, found, know_real: a.ai.knowReal ? a.ai.knowReal.name : '-', know_room: a.ai.knowRoom ? a.ai.knowRoom.idx + 1 : '-' });
        break;
      }
      case 'runner': a.dashT = 1.2; floatAt(a, '대시!', '#facc15'); break;
      case 'bruiser': a.chargeT = 0.45; a.chargeHit = false; floatAt(a, '돌진!', '#f87171'); break;
      case 'trickster':
        a.disguiseT = 5; floatAt(a, '변장!', '#c084fc');
        X.burst(a.pos.x, 1.2, a.pos.z, 25, ['#c084fc', '#ffffff'], 4);
        break;
    }
  }
  // ================================================================ AI (봇 + 관전 모드의 나)
  function nearest(list, p, filter) {
    let best = null, bd = 1e9;
    for (const e of list) { if (filter && !filter(e)) continue; const d = MR.dist2(e.pos, p); if (d < bd) { bd = d; best = e; } }
    return best ? { e: best, d: Math.sqrt(bd) } : null;
  }
  function botIntent(a, dt) {
    const ai = a.ai;
    const inp = { mx: 0, mz: 0, punch: false, dodge: false, interact: false, ability: false, use1: false, use2: false, drop: false, brake: false };
    // 위협 감지 → 회피 (예고 동작 보고 확률적으로)
    if (!a.vehicle && a.dodgeCd <= 0) {
      for (const o of G.agents) {
        if (o === a || o.punchWind <= 0 || MR.dist(o.pos, a.pos) > 3.2) continue;
        if (ai.dodgeSeen[o.id] !== o.punchId) { ai.dodgeSeen[o.id] = o.punchId; if (rng.chance(ai.skill * (a.bag ? 1.3 : 0.8))) inp.dodge = true; }
      }
      for (const bo of G.bolts) if (bo.owner !== a && MR.dist(bo.pos, a.pos) < 4 && rng.chance(ai.skill * 0.5)) inp.dodge = true;
    }
    ai.think -= dt;
    if (ai.think <= 0) { ai.think = 0.2 + rng.next() * 0.15; ai.intent = decide(a); }
    const it = ai.intent || { goal: null };
    if (it.chase && it.chase.pos) {
      const c = it.chase, v = c.vel || { x: 0, z: 0 }, cp = c.vehicle ? c.vehicle.pos : c.pos;
      const lead = Math.min(0.5, MR.dist(cp, a.pos) / 16);
      it.goal = { x: cp.x + v.x * lead, z: cp.z + v.z * lead };
    }
    if (it.goal) {
      const d = MR.dist(a.vehicle ? a.vehicle.pos : a.pos, it.goal);
      if (d > (it.stop || 0.8)) {
        const dir = pathDir(a, it.goal, a.vehicle ? 0.6 : 0.8);
        inp.mx = dir.x; inp.mz = dir.z;
        if (!a.vehicle && laserAhead(a, dir)) { inp.mx = 0; inp.mz = 0; }
      } else if (a.vehicle) inp.brake = true;
    }
    if (it.punchTarget && !a.vehicle) {
      const t = it.punchTarget, d = MR.dist(t.pos, a.pos);
      if (d < CFG.PUNCH_RANGE + 0.3 && a.punchCd <= 0 && rng.chance(0.5)) { inp.punch = true; a.facing = MR.angleTo(a.pos, t.pos); }
      if (a.role === 'bruiser' && a.abilityCd <= 0 && d > 2 && d < 6 && t.bag) { a.facing = MR.angleTo(a.pos, t.pos); inp.ability = true; }
      if (a.role === 'runner' && a.abilityCd <= 0 && d > 6 && d < 18) inp.ability = true;
    }
    if (it.interact) inp.interact = true;
    if (it.brake) inp.brake = true;
    if (it.drop) inp.drop = true;
    if (it.ability) inp.ability = true;
    if (it.use != null) { if (it.use === 0) inp.use1 = true; else inp.use2 = true; ai.intent.use = null; }
    if (it.interact) ai.intent.interact = false;
    if (it.drop) ai.intent.drop = false;
    if (it.ability) ai.intent.ability = false;
    // 제자리 걸림 감지 → 옆으로 비켜서 재계획
    const moved = MR.dist(ai.lastPos, a.pos);
    ai.lastPos = { x: a.pos.x, z: a.pos.z };
    if (it.goal && !a.vehicle && moved < 0.02 && Math.hypot(inp.mx, inp.mz) > 0.5 && a.stun <= 0) {
      ai.stuck += dt;
      if (ai.stuck > 0.6) { ai.pathT = 0; ai.stuck = 0; const t = inp.mx; inp.mx = -inp.mz; inp.mz = t; }
    } else ai.stuck = 0;
    return inp;
  }
  // 앞 1.6m 안에 켜져 있는(또는 곧 켜질) 레이저가 있으면 멈춰서 기다린다
  function laserAhead(a, dir) {
    if (G.phase !== 'heist') return false;
    for (const m of G.missions) {
      if (m.done || m.type !== 'laser') continue;
      for (const l of m.lasers) {
        if (a.pos.x < l.x0 - 1 || a.pos.x > l.x1 + 1) continue;
        const dz = l.z - a.pos.z;
        if (dz * dir.z > 0 && Math.abs(dz) < 1.6 && (laserOn(m, l, 0) || (!a.ai.reckless && laserOn(m, l, 0.3)))) return true;
      }
    }
    return false;
  }
  function itemSlot(a, id) { return a.items[0] === id ? 0 : a.items[1] === id ? 1 : null; }
  function decide(a) {
    const ai = a.ai;
    const out = { goal: null, stop: 0.8 };
    const ph = G.phase;
    if (ph === 'intro') return out;
    if (ph === 'heist') return heistPlan(a, out);
    if (ph !== 'bags') return out;

    const exit = G.exit;
    // ----- 진짜 가방 들고 있음: 탈출
    if (a.bag && a.bag.real) return carrierPlan(a, out, exit);
    // ----- 가짜 가방: 허세 또는 버리기
    if (a.bag && !a.bag.real) {
      if (ai.bluff && G.t - a.bagT < 22 && !G.revealed) {
        out.goal = sneakSpot(a); out.stop = 2;
        const thr = nearestThreat(a);
        if (thr && thr.d < 6 && rng.chance(0.3)) { const s = itemSlot(a, 'smoke') ?? itemSlot(a, 'banana'); if (s != null) out.use = s; }
        return out;
      }
      out.drop = true; return out;
    }
    // ----- 사냥
    // 바닥에 떨어진 가방
    const looseBags = G.bags.filter(b => b.state === 'loose' && !(b.prevHolder === a && G.t - b.prevT < CFG.PREV_HOLDER_CD));
    let lb = null, lbd = 1e9;
    for (const b of looseBags) {
      const known = b === G.real && G.revealed;
      if (!known) {
        if (G.revealed || ai.knownFake[b.id]) continue; // 정체 공개 후엔 진짜만 쫓음
        if (b.discarded && !ai.trustDiscard) continue;
        if (b.scanned && !b.real && a.role === 'hacker') continue;
      }
      const d = MR.dist(b.pos, a.pos) - (known ? 20 : 0);
      if (d < lbd) { lbd = d; lb = b; }
    }
    if (lb && lbd < 40) { out.goal = lb.pos; out.stop = 0.2; return maybeCar(a, out); }

    // 공중 투하
    const air = G.airdrops[0];
    if (air && MR.dist(air.pos, a.pos) < 70) { out.goal = air.pos; out.stop = 0.5; return maybeCar(a, out); }

    // 근처 돈다발 (욕심)
    const bn = nearest(G.bundles, a.pos, x => x.y < 1);
    if (bn && bn.d < 6 + ai.greed * 8 && (!G.beacon || MR.dist(G.beacon, a.pos) > 10)) { out.goal = bn.e.pos; out.stop = 0.2; return out; }

    const mg = itemSlot(a, 'magnet');
    if (mg != null && G.bundles.filter(x => MR.dist(x.pos, a.pos) < 10).length >= 3) out.use = mg;
    // 표적 결정
    let tgt = null, tpos = null;
    if (G.beacon && G.beacon.live) {
      tpos = G.beacon; tgt = G.beacon.ent;
    } else if (ai.knowReal && ai.knowReal.bag && ai.knowReal.bag.real) {
      tgt = ai.knowReal; tpos = tgt.pos;
    } else if (G.beacon && !G.beacon.live) {
      tpos = G.beacon;
    } else {
      if (!ai.suspect || !ai.suspect.bag || G.t > ai.suspectT) {
        const holders = G.agents.filter(o => o !== a && o.bag);
        ai.suspect = holders.length ? holders.sort((p, q) => MR.dist(p.pos, a.pos) - MR.dist(q.pos, a.pos))[rng.chance(0.7) ? 0 : holders.length - 1] : null;
        ai.suspectT = G.t + 7;
      }
      if (ai.suspect) { tgt = ai.suspect; tpos = tgt.pos; }
    }
    if (!tpos) {
      // 할 일 없으면 아이템 상자 / 출구 근처 매복
      const nb = nearest(G.boxes, a.pos, b => b.alive);
      if (nb && !a.items[1]) { out.goal = nb.e.pos; out.stop = 0.3; return out; }
      out.goal = exit || { x: 0, z: G.world.heist.bz + 8 }; out.stop = 6; return out;
    }
    out.goal = { x: tpos.x, z: tpos.z }; out.stop = tgt && tgt.kind === 'agent' ? 0.9 : 0.5;
    if (tgt && tgt.pos) out.chase = tgt;
    if (tgt && (tgt.kind === 'agent' || tgt.kind === 'hunter')) out.punchTarget = tgt;
    if (tgt && tgt.kind === 'van') { out.punchTarget = tgt; out.stop = 2.5; }
    // 아이템 사용
    const d = MR.dist(tpos, a.pos);
    if (tgt && tgt.kind === 'agent' && tgt.bag) {
      const ts = itemSlot(a, 'taser');
      if (ts != null && d < 13) { a.facing = MR.angleTo(a.pos, tgt.pos); out.use = ts; }
      const bs = itemSlot(a, 'booster');
      if (bs != null && d > 8 && d < 30) out.use = bs;
    }
    if (a.role === 'hacker' && a.abilityCd <= 0 && !G.revealed && G.agents.some(o => o !== a && o.bag && MR.dist(o.pos, a.pos) < 30)) out.ability = true;
    if (!a.items[1] && !G.revealed) {
      const nb = nearest(G.boxes, a.pos, b => b.alive);
      if (nb && nb.d < 8) { out.goal = nb.e.pos; out.stop = 0.3; out.punchTarget = null; }
    }
    // 차 안에서 표적에 가까우면 내림 (탈 것에서 펀치 못함)
    if (a.vehicle && tgt && tgt.kind !== 'agent' && d < 8 && a.vehicle.kind === 'car') out.interact = true;
    if (a.vehicle && tgt && tgt.kind === 'agent' && !tgt.vehicle && d < 5 && Math.abs(a.vehicle.speed) < 6) out.interact = true;
    return maybeCar(a, out);
  }
  // ---- 털이(건물) 단계 봇 판단
  function missionSpots(m) {
    if (m.type === 'terminal') return [m.p];
    if (m.type === 'plates') return [m.pA, m.pB];
    return [m.btn];
  }
  function heistPlan(a, out) {
    const ai = a.ai, H = G.world.heist;
    const inside = W.inBuilding(G.world, a.pos);
    // 진짜 가방 보유: 잠깐 태연한 척(협동 계속) → 남들과 먼 출입구로 몰래 빠져나감
    if (a.bag && a.bag.real) {
      if (G.t >= ai.leaveT || G.t - a.bagT > CFG.HOLD_LIMIT - 12) {
        if (!ai.exitDoor) {
          let best = null, bs = -1e9;
          for (const d of H.doors) {
            let near = 1e9;
            for (const o of G.agents) if (o !== a) near = Math.min(near, MR.dist(o.pos, d));
            const sc = Math.min(near, 40) - MR.dist(a.pos, d) * 0.5 + rng.range(0, 8);
            if (sc > bs) { bs = sc; best = d; }
          }
          ai.exitDoor = best;
          log.debug('AI', { msg: 'carrier_sneak', who: a.name, door: best.name });
        }
        out.goal = inside ? ai.exitDoor : sneakSpot(a); out.stop = 1.5;
        return out;
      }
    }
    // 가짜 가방: 허세형은 계속 들고 다니고, 아니면 1~3초 뒤 버림
    if (a.bag && !a.bag.real && !ai.bluff) {
      if (!ai.dropT) ai.dropT = G.t + rng.range(1, 3);
      if (G.t > ai.dropT) { out.drop = true; ai.dropT = 0; }
    }
    // 열린 방(또는 바닥)에 떨어진 가방 줍기 — 진위는 주워 봐야 안다
    if (!a.bag) {
      let lb = null, lbd = 1e9;
      for (const b of G.bags) {
        if (b.state !== 'loose' || b.y > 1.3) continue;
        if (b.room && !b.room.mission.done) continue;
        if (b.prevHolder === a && G.t - b.prevT < CFG.PREV_HOLDER_CD) continue;
        if (ai.knownFake[b.id] || (b.discarded && !ai.trustDiscard)) continue;
        if (b.scanned && !b.real && a.role === 'hacker') continue;
        const d = MR.dist(b.pos, a.pos) - (ai.knowRoom && b.room === ai.knowRoom ? 40 : 0);
        if (d < lbd) { lbd = d; lb = b; }
      }
      if (lb) { out.goal = lb.pos; out.stop = 0.2; return out; }
    }
    // 열린 방의 돈다발/아이템
    const bn = nearest(G.bundles, a.pos, x => x.keep && x.y < 1 && (!x.room || x.room.mission.done));
    if (bn && bn.d < 30) { out.goal = bn.e.pos; out.stop = 0.2; return out; }
    const gb = nearest(G.boxes, a.pos, b => b.alive && b.room && b.room.mission.done);
    if (gb && gb.d < 30) { out.goal = gb.e.pos; out.stop = 0.2; return out; }
    // 해커는 가방 든 사람 근처에서 스캔
    if (a.role === 'hacker' && a.abilityCd <= 0 && G.agents.some(o => o !== a && o.bag && MR.dist(o.pos, a.pos) < 30)) out.ability = true;
    // 진짜 보유자를 알면(스캔/제보) 경보 전에 덮친다
    if (ai.knowReal && ai.knowReal.bag && ai.knowReal.bag.real && ai.knowReal !== a) {
      out.goal = ai.knowReal.pos; out.chase = ai.knowReal; out.punchTarget = ai.knowReal; out.stop = 0.9;
      return out;
    }
    // 미션: 발판에 한 명 서 있으면 빈 발판 우선, 아니면 가까운 미완료 미션 (같은 미션에 몰리지 않게)
    const open = G.missions.filter(m => !m.done);
    if (open.length) {
      // 발판 한쪽에 누가(사람 포함) 서서 기다리면, 아무도 안 가고 있을 때 가장 먼저 판단한 봇이 지원하러 간다
      const onPlate = (o, m) => MR.dist(o.pos, m.pA) < 1.4 || MR.dist(o.pos, m.pB) < 1.4;
      const call = open.find(m => m.type === 'plates' && m.occA !== m.occB && !onPlate(a, m) && MR.dist(a.pos, m.pA) < 70 &&
        !G.agents.some(o => o !== a && !o.isHuman && o.ai.mission === m && !onPlate(o, m)));
      if (call && ai.mission !== call) { ai.mission = call; log.debug('AI', { msg: 'plate_help', who: a.name, room: call.room.idx + 1 }); }
      if (!ai.mission || ai.mission.done || rng.chance(0.02)) {
        let best = null, bs = 1e9;
        for (const m of open) {
          const others = G.agents.filter(o => o !== a && o.ai.mission === m).length;
          const spots = missionSpots(m);
          let d = Math.min(...spots.map(q => MR.dist(q, a.pos)));
          let sc = d + others * (m.type === 'plates' ? 5 : 28) + rng.range(0, 10);
          if (m.type === 'plates' && others === 1) sc -= 30;
          if (m.type === 'plates' && others >= 2) sc += 60;
          if (m.type === 'terminal' && a.role === 'hacker') sc -= 15;
          if (sc < bs) { bs = sc; best = m; }
        }
        ai.mission = best;
      }
      const m = ai.mission;
      if (m.type === 'plates') {
        // 비어 있는 발판으로 (사람이 서 있는 발판은 피함)
        const occA = G.agents.some(o => o !== a && MR.dist(o.pos, m.pA) < 1.4);
        const occB = G.agents.some(o => o !== a && MR.dist(o.pos, m.pB) < 1.4);
        const target = occA && !occB ? m.pB : occB && !occA ? m.pA : (MR.dist(a.pos, m.pA) <= MR.dist(a.pos, m.pB) ? m.pA : m.pB);
        out.goal = target; out.stop = 0.4;
      } else if (m.type === 'terminal') { out.goal = m.p; out.stop = 1.2; }
      else { out.goal = m.btn; out.stop = 0.4; }
      return out;
    }
    // 할 일 없음: 가방 든 사람 미행(욕심 많은 봇은 경보 전에도 친다) 또는 출입구 밖 매복
    if (!a.bag) {
      const holders = G.agents.filter(o => o !== a && o.bag);
      if (holders.length) {
        if (!ai.suspect || !ai.suspect.bag || G.t > ai.suspectT) {
          ai.suspect = holders.sort((p, q) => MR.dist(p.pos, a.pos) - MR.dist(q.pos, a.pos))[rng.chance(0.7) ? 0 : holders.length - 1];
          ai.suspectT = G.t + 8;
        }
        out.goal = ai.suspect.pos; out.chase = ai.suspect; out.stop = ai.greed > 0.55 ? 0.9 : 5;
        if (ai.greed > 0.55) out.punchTarget = ai.suspect;
        return out;
      }
    }
    const d = H.doors[a.id % H.doors.length];
    out.goal = { x: d.x * 1.12, z: d.z * 1.12 }; out.stop = 3;
    return out;
  }
  function nearestThreat(a) {
    let best = null, bd = 1e9;
    const consider = (e) => { const d = MR.dist(e.pos, a.pos); if (d < bd) { bd = d; best = e; } };
    for (const o of G.agents) if (o !== a && !o.vehicle) consider(o);
    for (const c of G.cops) if (c.stun <= 0) consider(c);
    for (const h of G.hunters) if (h.stun <= 0) consider(h);
    return best ? { e: best, d: bd } : null;
  }
  // 정체 공개 전: 다른 사람들에게서 멀고, 출구 후보들의 중심에 가까운 도로로 몰래 이동
  function sneakSpot(a) {
    const ai = a.ai;
    if (ai.hide && G.t < ai.hideT && MR.dist(ai.hide, a.pos) > 3) return ai.hide;
    let best = null, bs = -1e9;
    for (let k = 0; k < 10; k++) {
      const p = W.randomRoadPoint(rng);
      let near = 1e9;
      for (const o of G.agents) if (o !== a) near = Math.min(near, MR.dist(o.pos, p));
      for (const c of G.cops) near = Math.min(near, MR.dist(c.pos, p) * 1.5);
      const sc = Math.min(near, 45) - MR.dist(p, a.pos) * 0.35 - Math.hypot(p.x, p.z) * 0.15;
      if (sc > bs) { bs = sc; best = p; }
    }
    ai.hide = best; ai.hideT = G.t + 6;
    return best;
  }
  function carrierPlan(a, out, exit) {
    if (!exit) {
      out.goal = sneakSpot(a); out.stop = 2;
      const thr = nearestThreat(a);
      if (thr && thr.d < 4 && thr.e.kind === 'agent') { const bn = itemSlot(a, 'banana'); if (bn != null) out.use = bn; }
      if (a.role === 'trickster' && a.abilityCd <= 0 && thr && thr.d < 6) out.ability = true;
      return out;
    }
    out.goal = exit; out.stop = exitOpen() ? 1.0 : 22; // 아직 안 열렸으면 경비 밖에서 대기
    if (a.vehicle && MR.dist(a.vehicle.pos, exit) < CFG.EXIT_RADIUS + 5) { out.brake = true; if (Math.abs(a.vehicle.speed) < 4 || a.vehicle.kind === 'heli') out.interact = true; }
    const thr = nearestThreat(a);
    const exitD = MR.dist(a.pos, exit);
    if (thr) {
      if (thr.d < 9 && G.revealed) {
        const sm = itemSlot(a, 'smoke'); if (sm != null && rng.chance(0.5)) out.use = sm;
        const bo = itemSlot(a, 'booster'); if (out.use == null && bo != null) out.use = bo;
        if (out.use == null && thr.e.kind === 'cop') { const br = itemSlot(a, 'bribe'); if (br != null) out.use = br; }
        if (out.use == null && (thr.e.kind === 'hunter' || thr.e.kind === 'cop')) { const dc = itemSlot(a, 'decoy'); if (dc != null) out.use = dc; }
        if (out.use == null && thr.d < 5) { const bn = itemSlot(a, 'banana'); if (bn != null) out.use = bn; }
        if (out.use == null && thr.d < 4 && thr.e.kind === 'agent') { const tz = itemSlot(a, 'taser'); if (tz != null) { a.facing = MR.angleTo(a.pos, thr.e.pos); out.use = tz; } }
        if (a.role === 'trickster' && a.abilityCd <= 0) out.ability = true;
        if (a.role === 'runner' && a.abilityCd <= 0) out.ability = true;
        if (!a.vehicle && thr.d < 2.4 && (thr.e.kind === 'cop' || thr.e.kind === 'agent')) out.punchTarget = thr.e;
      }
      // 근처 추적자 반대 방향으로 살짝 우회
      if (thr.d < 4 && !a.vehicle && thr.e.kind !== 'agent') {
        const away = norm(a.pos.x - thr.e.pos.x, a.pos.z - thr.e.pos.z);
        out.goal = { x: a.pos.x + away.x * 6 + (exit.x - a.pos.x) * 0.1, z: a.pos.z + away.z * 6 + (exit.z - a.pos.z) * 0.1 };
      }
    }
    if (!G.revealed) { const sn = itemSlot(a, 'snitch'); if (sn != null && rng.chance(0.05)) out.use = sn; }
    if (!a.vehicle && exitD > 45) return maybeCar(a, out, exitD > 120 ? 45 : 30);
    if (a.vehicle && a.vehicle.kind === 'car' && a.vehicle.hp < 25 && thr && thr.d > 10) out.interact = true;
    return out;
  }
  function maybeCar(a, out, range) {
    if (a.vehicle || !out.goal) return out;
    const far = MR.dist(a.pos, out.goal);
    if (far < 50) return out;
    const nc = nearest(G.cars, a.pos, v => !v.dead && !v.driver && !v.police && v.kind === 'car');
    if (nc && nc.d < (range || 20)) {
      out.goal = nc.e.pos; out.stop = 0.5;
      if (nc.d < 3) out.interact = true;
    }
    return out;
  }

  // ================================================================ NPC: 경찰
  function copTarget(c) {
    if (G.falseSuspect && G.falseSuspect.t > 0) return { ent: G.falseSuspect.agent, pos: G.falseSuspect.agent.pos };
    if (!G.revealed) {
      if (G.alarm && G.alarm.t > 0) return { ent: G.alarm.agent, pos: G.alarm.agent.pos, alarm: true };
      return null;
    }
    const bc = G.beacon;
    if (!bc) return null;
    if (bc.live && bc.fake) return { ent: null, pos: bc, fake: true };
    if (bc.live && bc.ent) {
      if (bc.ent.kind === 'agent' && bc.ent.bribeT > 0) return null;
      if (bc.ent.kind === 'van' || bc.ent.kind === 'hunter') return { ent: null, pos: { x: bc.x + 4, z: bc.z + 4 } };
      return { ent: bc.ent, pos: bc };
    }
    if (bc.live) return { ent: null, pos: bc, loose: G.real.state === 'loose' };
    return { ent: null, pos: bc, search: true };
  }
  function updateCop(c, dt) {
    c.stunImmune = Math.max(0, (c.stunImmune || 0) - dt);
    let tg = copTarget(c);
    if (c.guard && G.exit) {
      // 출구 경비: 표적이 출구 근처(18m)에 올 때만 추격, 아니면 초소 복귀
      if (!tg || MR.dist(tg.pos, G.exit) > 18) {
        const post = G.exit;
        const d = MR.dist(c.pos, post);
        moveNPC(c, d > 3 ? pathDir(c, post, 1.0) : { x: 0, z: 0 }, CFG.COP_SPEED, dt);
        return;
      }
    }
    let dir = { x: 0, z: 0 };
    if (tg) {
      const d = MR.dist(c.pos, tg.pos);
      if (tg.search && d < 3) {
        if (!c.wander || MR.dist(c.pos, c.wander) < 2) c.wander = { x: tg.pos.x + rng.range(-15, 15), z: tg.pos.z + rng.range(-15, 15) };
        dir = pathDir(c, c.wander, 1.0);
      } else if (d > 0.9) dir = pathDir(c, tg.pos, d < 15 ? 0.3 : 0.8);
      // 가짜 비콘 도착
      if (tg.fake && d < 2.2 && G.fakeBeacon && G.fakeBeacon.t > 0) {
        G.fakeBeacon.t = 0;
        if (G.fakeBeacon.bag && G.fakeBeacon.bag.state === 'loose') exposeDecoy(G.fakeBeacon.bag, null);
        floatAt(c, '속았다!', '#70a1ff', true);
      }
      // 체포
      const e = tg.ent;
      if (e && e.kind === 'agent' && c.stun <= 0 && e.bribeT <= 0) {
        const vehOk = !e.vehicle || (e.vehicle.kind === 'car' && Math.abs(e.vehicle.speed) < 2) || (e.vehicle.kind === 'heli' && e.vehicle.alt < 0.5);
        if (vehOk && MR.dist(c.pos, e.pos) < (e.vehicle ? 3.0 : 1.4) && e.iframe <= 0) {
          e.arrest += dt; e.arrestTouch = true;
          const need = CFG.ARREST_TIME * (e === G.human && !G.spectate ? 1 + 0.25 * MR.meta.lv('lawyer') : 1);
          if (e.arrest >= need) arrest(e, tg.alarm);
        }
      }
      // 떨어진 진짜 가방 압수
      if (G.real && G.real.state === 'loose' && G.revealed && G.t > (G.real.npcSafeT || 0) && MR.dist(c.pos, G.real.pos) < 1.4 && G.real.y < 1) seize(G.real, G.real.pos, null);
    } else {
      if (!c.wander || MR.dist(c.pos, c.wander) < 2) c.wander = roadNear(c.pos, 20, 70);
      dir = pathDir(c, c.wander, 1.5);
    }
    moveNPC(c, dir, CFG.COP_SPEED, dt);
  }
  function arrest(e, alarm) {
    e.arrest = 0;
    G.stats.arrests++;
    if (alarm) {
      const fine = e.cash * 0.1;
      e.cash -= fine;
      e.stun = 1.0; G.alarm.t = 0;
      floatAt(e, '경보 벌금 -' + MR.won(fine), '#70a1ff');
      return;
    }
    if (G.falseSuspect && G.falseSuspect.agent === e && (!e.bag || !e.bag.real)) {
      G.falseSuspect.t = 0; e.stun = 0.8;
      floatAt(e, '무혐의 (거짓 신고였다)', '#70a1ff', true);
      if (e.bag && !e.bag.real) exposeDecoy(e.bag, e);
      return;
    }
    if (!e.bag) { e.stun = 0.6; return; }
    if (!e.bag.real) {
      exposeDecoy(e.bag, e); e.stun = 1.0;
      MR.ui.feed('경찰: "' + e.name + '의 가방은 가짜군"', '#70a1ff');
      return;
    }
    const b = e.bag;
    e.stats.carry += G.t - e.bagT;
    e.bag = null;
    if (e.vehicle) exitVehicle(e);
    e.stun = 1.6;
    seize(b, e.pos, e);
  }
  function seize(b, pos, from) {
    b.state = 'van';
    b.prevHolder = from; b.prevT = G.t;
    const v = { kind: 'van', pos: { x: pos.x, z: pos.z }, heading: 0, hp: CFG.VAN_HP, bag: b, mesh: X.makeVan(), path: [], pathT: 0, goal: null, dead: false, flash: 0, vel: { x: 0, z: 0 }, r: 1.6 };
    W.resolve(G.world, v.pos, 1.8);
    b.holder = v;
    G.vans.push(v);
    X.sfx.alarm();
    MR.ui.banner('체포! 가방 압수', '호송차가 경찰서로 간다 — 3대 때리면 털 수 있다', '#70a1ff', 2.4);
    MR.ui.feed((from ? from.name + ' 체포됨. ' : '') + '호송차 출발 → 경찰서', '#70a1ff');
    log.info('NPC', { msg: 'seized', from: from ? from.name : 'ground', value: b.value, station: G.world.specials.police.x + ',' + G.world.specials.police.z });
    if (!G.revealed) reveal('경찰 압수');
  }
  function updateVan(v, dt) {
    if (v.dead) return;
    v.flash = Math.max(0, v.flash - dt);
    const st = G.world.specials.police;
    const dir = pathDir(v, st, 1.5);
    v.vel.x = dir.x * CFG.VAN_SPEED; v.vel.z = dir.z * CFG.VAN_SPEED;
    v.pos.x += v.vel.x * dt; v.pos.z += v.vel.z * dt;
    W.resolve(G.world, v.pos, 1.6);
    v.heading = rotToward(v.heading, Math.atan2(dir.x, dir.z), 4 * dt);
    for (const e of [...G.agents, ...G.cops, ...G.hunters]) {
      if (e.vehicle) continue;
      const d = MR.dist(e.pos, v.pos);
      if (d < 2.2) { const n = norm(e.pos.x - v.pos.x, e.pos.z - v.pos.z); e.pos.x = v.pos.x + n.x * 2.2; e.pos.z = v.pos.z + n.z * 2.2; }
    }
    // 차로 들이받기
    for (const c of G.cars) {
      if (c.dead || c.kind !== 'car' || !c.driver || Math.abs(c.speed) < 9) continue;
      if (MR.dist(c.pos, v.pos) < 3.6) { hitVan(c.driver, v, 2); c.speed *= -0.3; if (v.dead) return; }
    }
    if (MR.dist(v.pos, st) < 3) {
      v.dead = true; X.remove(v.mesh);
      const b = v.bag;
      b.state = 'pending'; b.holder = null;
      G.pending.push({ t: G.t + 5, bag: b, mode: 'police' });
      MR.ui.feed('호송차 경찰서 도착… 5초 뒤 가방이 공수된다!', '#70a1ff');
      log.info('NPC', { msg: 'van_arrived', value: b.value, next: 'airdrop_5s' });
    }
  }

  // ================================================================ NPC: 헌터
  function updateHunter(h, dt) {
    h.taserCd = Math.max(0, h.taserCd - dt);
    h.hpT = Math.max(0, h.hpT - dt);
    if (h.hpT <= 0) h.hp = CFG.HUNTER_HP;
    let dir = { x: 0, z: 0 }, speed = CFG.HUNTER_SPEED;
    if (h.bag) {
      const ho = G.world.specials.hideout;
      dir = pathDir(h, ho, 1.0); speed = CFG.HUNTER_CARRY_SPEED;
      if (MR.dist(h.pos, ho) < 3) {
        const b = h.bag; h.bag = null;
        b.state = 'pending'; b.holder = null;
        G.pending.push({ t: G.t + 3, bag: b, mode: 'hunter' });
        MR.ui.feed('헌터가 은신처 도착… "의적 배달"이 시작된다', '#ff9a3c');
        log.info('NPC', { msg: 'hunter_home', value: b.value });
      }
    } else {
      const bc = G.beacon;
      if (bc) {
        const tpos = bc;
        const d = MR.dist(h.pos, tpos);
        if (d > 1) dir = pathDir(h, tpos, d < 15 ? 0.3 : 0.8);
        const e = bc.live ? bc.ent : null;
        if (e && e.kind === 'agent' && !e.vehicle && h.taserCd <= 0 && h.stun <= 0 && d < 16 && W.losClear(G.world, h.pos, e.pos)) {
          const lead = d / 30;
          const aim = norm(e.pos.x + e.vel.x * lead - h.pos.x, e.pos.z + e.vel.z * lead - h.pos.z);
          fireBolt(h, aim); h.taserCd = 4;
          h.facing = Math.atan2(aim.x, aim.z);
        }
        if (G.real.state === 'loose' && G.revealed && G.t > (G.real.npcSafeT || 0) && MR.dist(h.pos, G.real.pos) < 1.4 && G.real.y < 1 && h.stun <= 0) {
          const b = G.real;
          b.state = 'hunter'; b.holder = h; h.bag = b;
          MR.ui.feed('헌터가 가방을 가로챘다! 은신처로 도주 중 — 2대 때리면 떨군다', '#ff9a3c');
          log.info('NPC', { msg: 'hunter_grab', value: b.value });
        }
      } else {
        if (!h.wander || MR.dist(h.pos, h.wander) < 2) h.wander = roadNear(h.pos, 20, 70);
        dir = pathDir(h, h.wander, 1.5);
      }
    }
    moveNPC(h, dir, speed, dt);
  }
  function updateBolts(dt) {
    for (let i = G.bolts.length - 1; i >= 0; i--) {
      const b = G.bolts[i];
      b.t -= dt;
      b.pos.x += b.vel.x * dt; b.pos.z += b.vel.z * dt;
      b.mesh.position.set(b.pos.x, 1.3, b.pos.z);
      let done = b.t <= 0 || W.blockedAt(G.world, b.pos.x, b.pos.z, 0.1);
      if (!done) for (const e of [...G.agents, ...G.cops, ...G.hunters]) {
        if (e === b.owner || e.vehicle) continue;
        if (MR.dist(e.pos, b.pos) < 0.9) {
          done = true;
          if (e.kind === 'agent' && e.dodgeIF > 0) { perfectDodge(e, b.owner); break; }
          if (e.kind === 'agent' && e.iframe > 0) break;
          X.burst(e.pos.x, 1.3, e.pos.z, 16, ['#7fd4ff', '#ffffff'], 5, { life: 0.5 });
          if (e.kind === 'agent' && e.bag) koDrop(e, b.owner);
          else { e.stun = Math.max(e.stun || 0, 1.3); if (e.kind === 'hunter' && e.bag) hitEntity(b.owner, e, 2); }
          if (e === G.focus) X.sfx.hit();
          floatAt(e, '감전!', '#7fd4ff');
          break;
        }
      }
      if (done) { X.remove(b.mesh); G.bolts.splice(i, 1); }
    }
  }

  // ================================================================ 공중 투하
  function startAirdrop(b, mode) {
    let p;
    if (mode === 'hunter') {
      const poorest = G.agents.slice().sort((x, y) => x.cash - y.cash)[0];
      const ang = rng.range(0, 6.28);
      p = { x: poorest.pos.x + Math.cos(ang) * 10, z: poorest.pos.z + Math.sin(ang) * 10 };
      for (let k = 0; k < 10 && W.blockedAt(G.world, p.x, p.z, 1.5); k++) { p.x = (p.x + poorest.pos.x) / 2; p.z = (p.z + poorest.pos.z) / 2; }
      MR.ui.banner('의적 배달!', '돈이 가장 적은 ' + poorest.name + ' 근처로 가방이 떨어진다', '#ff9a3c', 2.4);
      log.info('BAG', { msg: 'airdrop', mode, near: poorest.name, value: b.value });
    } else {
      p = roadNear(G.world.specials.police, 50, 200);
      MR.ui.banner('가방 공수 투하!', '경찰서 근처 어딘가 · 노란 기둥으로 달려라', '#ffd23f', 2.4);
      log.info('BAG', { msg: 'airdrop', mode, x: p.x, z: p.z, value: b.value });
    }
    const m = X.makeParachute(); m.position.set(p.x, 26, p.z);
    const air = { pos: p, y: 26, bag: b, mesh: m };
    b.state = 'air'; b.air = air; b.mesh.visible = false;
    G.airdrops.push(air);
    G.stats.airdrops++;
  }
  function updateAirdrops(dt) {
    for (let i = G.airdrops.length - 1; i >= 0; i--) {
      const a = G.airdrops[i];
      a.y -= 5 * dt;
      a.mesh.position.y = Math.max(0, a.y);
      a.mesh.rotation.y += dt;
      if (a.y <= 0) {
        X.remove(a.mesh);
        const b = a.bag;
        b.state = 'loose'; b.pos = { x: a.pos.x, z: a.pos.z }; b.y = 0.5; b.vx = b.vz = b.vy = 0; b.mesh.visible = true; b.air = null;
        b.prevHolder = null; b.npcSafeT = G.t + CFG.AIRDROP_SAFE;
        X.burst(a.pos.x, 0.5, a.pos.z, 30, ['#ffd23f', '#ffffff'], 6);
        G.airdrops.splice(i, 1);
      }
    }
  }

  // ================================================================ 이벤트
  function scheduleEvent() {
    const base = G.mut.id === 'chaos' ? 12 : CFG.EVENT_INTERVAL;
    G.nextEvent = G.t + base + rng.range(-4, 4);
  }
  function fireEvent() {
    const luckBoost = G.spectate ? 0 : MR.meta.lv('charm') * 0.2;
    const table = MR.EVENTS.map(e => ({ ...e, w: e.w * (e.id === 'luck' || e.id === 'jackpot' ? 1 + luckBoost : 1) }));
    const ev = rng.weighted(table);
    G.stats.events.push(ev.id);
    log.info('EVENT', { id: ev.id, name: ev.name, heat: G.heat });
    if (G.sim) applyEvent(ev);
    else MR.ui.roulette(MR.EVENTS.map(e => e.name), ev.name, () => applyEvent(ev));
  }
  function applyEvent(ev) {
    if (G.phase !== 'bags') return;
    switch (ev.id) {
      case 'rain': {
        const p = roadNear(realBagPos() || { x: 0, z: 0 }, 30, 110);
        rainBundles(p.x, p.z, 18, 1e7, 3e7, 7);
        markDrop(p, 8);
        MR.ui.feed('돈비가 내린다! 노란 기둥', '#ffd23f');
        break;
      }
      case 'police': {
        G.heatBonus++;
        const p = realBagPos() || { x: 0, z: 0 };
        for (let k = 0; k < 3 && G.cops.length < CFG.COP_CAP; k++) makeCop(roadNear(p, 30, 60));
        MR.ui.feed('경찰 증원! 수배 레벨 +1', '#70a1ff');
        break;
      }
      case 'exit': {
        const cands = G.world.exits.map((e, i) => i).filter(i => i !== G.exitIdx);
        setExit(rng.pick(cands));
        MR.ui.feed('출구가 바뀌었다 → ' + G.exit.name + ' (경비도 이동 중)', '#2ecc71');
        break;
      }
      case 'black': G.blackoutT = 10; MR.ui.feed('정전! 10초간 추적 표시가 꺼진다', '#9aa4ae'); break;
      case 'truck': {
        const p = roadNear(realBagPos() || { x: 0, z: 0 }, 40, 130);
        spawnBundles(p.x, p.z, 4e8, 24);
        X.burst(p.x, 1, p.z, 60, ['#ff4757', '#2f3542', '#ffffff'], 9);
        markDrop(p, 8);
        MR.ui.feed('현금수송차 전복! 4억이 쏟아졌다', '#ffd23f');
        break;
      }
      case 'jackpot': {
        const p = roadNear(realBagPos() || { x: 0, z: 0 }, 40, 130);
        G.boxes.push({ pos: p, mesh: X.makeItemBox(true), alive: true, respawn: 0, gold: true, once: true });
        markDrop(p, 15);
        MR.ui.feed('황금 잭팟 상자 등장! (희귀 아이템 + 1억)', '#ffd23f');
        break;
      }
      case 'luck': {
        let lucky = G.agents.slice().sort((x, y) => x.cash - y.cash)[0];
        if (!G.spectate && lucky !== G.human && rng.chance(MR.meta.lv('charm') * 0.12)) lucky = G.human;
        lucky.items = ['booster', 'taser'];
        if (lucky === G.human && !G.spectate) MR.ui.itemRoulette('taser', 1);
        floatAt(lucky, '행운의 편지!', '#ffd23f', true);
        MR.ui.feed('행운의 편지 → ' + lucky.name + ' (부스터+테이저)', '#ffd23f');
        log.info('EVENT', { msg: 'luck_target', who: lucky.name, cash: Math.round(lucky.cash) });
        break;
      }
      case 'hunter': {
        const p = roadNear(realBagPos() || { x: 0, z: 0 }, 40, 80);
        makeHunter(p);
        MR.ui.feed('현상금 헌터 추가 출동!', '#ff9a3c');
        break;
      }
    }
  }
  function markDrop(p, t) { G.markers.push({ x: p.x, z: p.z, t }); }
  // 정체 공개 순간의 출구: 진짜 가방에서 너무 가깝지 않은 후보 중 랜덤 (즉시 탈출 방지)
  // 경보 순간의 출구: 진짜 가방에서 220~380m 후보 중 랜덤 (너무 가까우면 즉시 탈출, 너무 멀면 끝없는 추격)
  function pickRevealExit() {
    const p = realBagPos() || { x: 0, z: 0 };
    const ex = G.world.exits, idx = ex.map((e, i) => i);
    let cands = idx.filter(i => { const d = MR.dist(ex[i], p); return d >= 220 && d <= 380; });
    if (!cands.length) cands = idx.slice().sort((a, b) => MR.dist(ex[a], p) - MR.dist(ex[b], p)).slice(0, 3);
    return rng.pick(cands);
  }
  function exitOpen() { return G.exit && G.t >= G.exitOpenT; }
  function setExit(i) {
    G.exitOpenT = G.t + (G.exitIdx < 0 ? CFG.EXIT_OPEN_DELAY : CFG.EXIT_OPEN_DELAY * 0.6);
    if (G.exitIdx >= 0) { const m = G.exitMeshes[G.exitIdx]; m.ring.material.opacity = 0.15; m.pillar.material.opacity = 0; }
    G.exitIdx = i; G.exit = G.world.exits[i];
    const m = G.exitMeshes[i]; m.ring.material.opacity = 0.9; m.pillar.material.opacity = 0.22;
    log.info('ESCAPE', { msg: 'exit_set', name: G.exit.name, x: G.exit.x, z: G.exit.z });
  }

  // ================================================================ 페이즈
  function updatePhase(dt) {
    G.phaseT += dt;
    const center = { x: 0, z: 0 };
    if (G.phase === 'intro' && G.phaseT > 2.6) {
      setPhase('heist');
      MR.ui.banner('1막 · 협동 털이', '방 6개의 미션을 함께 풀어 문을 열어라 · 가방 4개 중 진짜는 1개, 주운 사람만 안다', '#ffffff', 3.2);
    }
    if (G.phase === 'heist') {
      const b = G.real;
      if (b.state === 'held') {
        const h = b.holder, hp = h.vehicle ? h.vehicle.pos : h.pos;
        if (!W.inBuilding(G.world, hp)) reveal('건물 탈출 감지');
        else if (G.t - h.bagT > CFG.HOLD_LIMIT) reveal('보안 센서 감지 (' + CFG.HOLD_LIMIT + '초 은닉 한계)');
      } else if (b.state === 'loose' && b.y <= 0.45 && !W.inBuilding(G.world, b.pos)) reveal('가방이 건물 밖으로 굴러나감');
      if (!G.allOpen && G.phaseT > CFG.HEIST_LIMIT) {
        openAllDoors('시간 초과');
        MR.ui.banner('경비 시스템 다운', '남은 방 문이 전부 열렸다!', '#ffd23f', 2.4);
      }
    }
    if (G.phase === 'bags') {
      const since = G.t - G.bagsT;
      // 수배 레벨
      G.heat = G.revealed ? Math.min(5, 1 + Math.floor((G.t - G.revealT) / 40) + (G.mut.id === 'gold' ? 1 : 0) + G.heatBonus) : 0;
      // 경찰 유지
      if (since > G.policeStart) {
        const strike = G.mut.id === 'strike' ? 0.5 : 1;
        const want = Math.round((G.revealed ? Math.min(10, 2 + G.heat * 2) : 2) * strike);
        if (G.cops.filter(c => !c.guard).length < want && G.t > G.copSpawnT) {
          const p = realBagPos() || center;
          const sp = spawnRing(p, 25, 45);
          makeCop(sp); G.copSpawnT = G.t + 0.8;
          log.debug('NPC', { msg: 'cop_spawn', n: G.cops.length, want, heat: G.heat });
        }
        const carrierDriving = G.real && G.real.state === 'held' && G.real.holder.vehicle;
        const wantCars = Math.max(carrierDriving ? 1 : 0, G.heat - 2);
        const pcs = G.cars.filter(v => v.police && !v.dead).length;
        if (G.revealed && pcs < wantCars && G.t > G.copSpawnT) {
          const p = realBagPos() || center;
          const sp = spawnRing(p, 35, 60);
          const pc = makeCar(sp.x, sp.z, 0, 0xffffff, true); pc.driverNPC = true;
          G.cars.push(pc); G.copSpawnT = G.t + 1.5;
          log.info('NPC', { msg: 'police_car', n: pcs + 1, heat: G.heat });
        }
      }
      // 헌터
      const wantH = since > G.hunterStart ? (G.mut.id === 'night' ? 3 : 2) + (G.heat >= 4 ? 1 : 0) : 0;
      if (G.hunters.length < wantH) {
        const p = realBagPos() || center;
        makeHunter(spawnRing(p, 30, 55));
        if (G.hunters.length === 1) MR.ui.feed('현상금 헌터 출동! 테이저로 가방을 노린다', '#ff9a3c');
        log.info('NPC', { msg: 'hunter_spawn', n: G.hunters.length });
      }
      if (G.t > G.nextEvent) { fireEvent(); scheduleEvent(); }
    }
    if (G.phase !== 'end' && G.phase !== 'intro' && G.t >= CFG.ROUND_TIME) endRound(null, 'time');
  }
  function setPhase(p) {
    log.info('PHASE', { from: G.phase, to: p, rooms_opened: G.roomsOpened, t_in_phase: +G.phaseT.toFixed(1), t: +G.t.toFixed(1) });
    G.phase = p; G.phaseT = 0;
    (G.phaseTimes = G.phaseTimes || {})[p] = +G.t.toFixed(1);
  }
  function endRound(winner, reason) {
    if (G.ended) return;
    G.ended = true; G.endT = G.t;
    setPhase('end');
    G.winner = winner;
    if (winner) {
      const b = winner.bag;
      winner.cash += b.value;
      winner.stats.carry += G.t - winner.bagT;
      G.stats.escapes++;
      slowmo(2.0, 0.3);
      G.cine = { x: winner.pos.x, z: winner.pos.z, t: 3, zoom: 0.6 };
      X.sfx.fanfare();
      for (let k = 0; k < 6; k++) X.burst(winner.pos.x + rng.range(-4, 4), 3 + k, winner.pos.z + rng.range(-4, 4), 50, ['#ff4757', '#ffd23f', '#2ecc71', '#1e90ff', '#ffffff'], 10);
      MR.ui.banner(winner.name + ' 탈출 성공!', MR.won(b.value) + ' 들고 ' + G.exit.name + ' 으로', '#2ecc71', 3.2);
      log.info('ESCAPE', { msg: 'escaped', who: winner.name, value: Math.round(b.value), exit: G.exit.name, t: G.t });
    } else {
      MR.ui.banner('시간 종료', '가방은 증발했다… 주운 돈만 챙긴다', '#9aa4ae', 3);
      log.info('ESCAPE', { msg: 'timeout', bag_state: G.real ? G.real.state : 'none' });
    }
    const ranking = G.agents.slice().sort((a, b) => b.cash - a.cash);
    const h = G.human;
    G.result = {
      reason, winner: winner ? winner.name : null, humanWon: winner === h, seed: G.seed, mut: G.mut.name,
      ranking: ranking.map(a => ({ name: a.name, role: MR.ROLES[a.role].name, cash: a.cash, color: a.color, isHuman: a === h, stats: a.stats })),
      earned: h.cash, stats: G.stats, time: G.t,
    };
    if (!G.spectate) {
      const m = MR.meta.data;
      m.bank += Math.max(0, h.cash); m.total += Math.max(0, h.cash); m.runs++;
      if (winner === h) m.escapes++;
      m.best = Math.max(m.best, h.cash);
      MR.meta.save();
    }
    log.info('ROUND', {
      msg: 'end', reason, winner: winner ? winner.name : '-', t: G.t, hits: G.stats.hits, ko: G.stats.ko, arrests: G.stats.arrests,
      vans_busted: G.stats.vansBusted, airdrops: G.stats.airdrops, perfect: G.stats.perfect, events: G.stats.events.join('/') || '-',
      ranking: ranking.map(a => a.name + ':' + Math.round(a.cash / 1e6) + 'M').join(' '),
    });
    if (!G.sim) setTimeout(() => MR.ui.showResults(G.result), 3200);
  }

  // ================================================================ 월드 오브젝트 업데이트
  function laserOn(m, l, ahead) {
    if (m.done) return false;
    return ((G.t + (ahead || 0) + l.phase) % CFG.LASER_PERIOD) < CFG.LASER_ON;
  }
  function inCorridor(m, p) {
    const r = m.room;
    return Math.abs(p.x - r.cx) < 7 && Math.abs(p.z - (r.doorZ - r.side * 7)) < 7.5;
  }
  function updateMissions(dt) {
    if (G.phase !== 'heist') { G.missionHint = null; return; }
    let hint = null;
    const f = G.focus;
    const near = (p, rad) => G.agents.filter(a => !a.vehicle && a.stun <= 0 && MR.dist(a.pos, p) < rad);
    const pct = (v) => Math.floor(v * 100) + '%';
    for (const m of G.missions) {
      if (m.done) continue;
      if (m.type === 'terminal') {
        const ns = near(m.p, 2.2);
        const hacker = ns.some(a => a.role === 'hacker');
        if (ns.length) m.progress += (1 / CFG.TERM_TIME) * (hacker ? 2 : 1) * (1 + 0.5 * (ns.length - 1)) * dt;
        else m.progress = Math.max(0, m.progress - dt * 0.03);
        m.coop = ns.length;
        if (ns.includes(f)) hint = { text: '해킹 중 ' + pct(m.progress) + (hacker ? ' · 해커 2배' : '') + (ns.length > 1 ? ' · 협동 +' + (ns.length - 1) * 50 + '%' : ''), p: m.progress };
        if (m.progress >= 1) completeMission(m, ns);
      } else if (m.type === 'plates') {
        const na = near(m.pA, 1.4), nb = near(m.pB, 1.4);
        const both = na.length > 0 && nb.length > 0;
        if (both) m.progress += dt / CFG.PLATE_TIME; else m.progress = Math.max(0, m.progress - dt * 0.5);
        m.occA = na.length > 0; m.occB = nb.length > 0;
        if (na.includes(f) || nb.includes(f)) hint = both ? { text: '발판 둘 다 눌림 · 버텨라 ' + pct(m.progress), p: m.progress } : { text: '발판 1/2 — 다른 발판에 동료가 서야 문이 열린다', p: m.progress };
        if (m.progress >= 1) completeMission(m, na.concat(nb));
      } else {
        for (const l of m.lasers) {
          l.on = laserOn(m, l, 0);
          if (!l.on) continue;
          for (const a of G.agents) {
            if (a.vehicle || a.iframe > 0) continue;
            if (a.pos.x < l.x0 - a.r || a.pos.x > l.x1 + a.r || Math.abs(a.pos.z - l.z) > 0.25 + a.r) continue;
            zap(a, m, l);
          }
        }
        const ns = near(m.btn, 1.3);
        if (ns.length) m.progress += dt / CFG.BUTTON_TIME; else m.progress = 0;
        if (inCorridor(m, f.pos)) hint = ns.includes(f) ? { text: '버튼 누르는 중 ' + pct(m.progress), p: m.progress } : { text: '레이저 깜빡임을 보고 통과 → 끝의 버튼 (구르기 중엔 무적)', p: 0 };
        if (m.progress >= 1) completeMission(m, ns);
      }
    }
    // 진짜 가방 보유 중(경보 전): 은닉 한계 카운트다운
    if (G.real && G.real.state === 'held' && G.real.holder === f && !hint) {
      const left = CFG.HOLD_LIMIT - (G.t - f.bagT);
      hint = { text: '진짜 가방 은닉 중 — 아무도 모른다 · 센서 감지까지 ' + Math.max(0, left).toFixed(0) + '초', p: Math.max(0, left / CFG.HOLD_LIMIT), warn: true };
    }
    G.missionHint = hint;
  }
  function zap(a, m, l) {
    a.stun = Math.max(a.stun, 1.0); a.iframe = 1.4;
    const dz = Math.sign(m.entry.z - l.z) || 1;
    a.vel.x = 0; a.vel.z = dz * 9;
    a.punchWind = 0;
    G.stats.zaps++;
    X.burst(a.pos.x, 1.0, a.pos.z, 24, ['#ff2244', '#ffffff', '#ff9aa8'], 6, { life: 0.5 });
    floatAt(a, '지지직! 레이저', '#ff4757', true);
    if (a === G.focus) { X.sfx.hit(); G.shake = Math.max(G.shake, 0.4); }
    let called = false;
    if (!G.alarm || G.alarm.t <= 0) {
      G.alarm = { agent: a, t: 12 };
      if (G.cops.filter(c => c.security).length < 4) {
        const H = G.world.heist;
        for (let k = 0; k < 2; k++) {
          const d = H.doors[k];
          const c = makeCop({ x: d.x + rng.range(-2, 2), z: d.z + rng.range(-2, 2) });
          c.security = true;
        }
        called = true;
      }
      MR.ui.feed('레이저 경보! ' + a.name + ' 에게 경비 출동' + (called ? ' (경찰 2명 진입)' : ''), '#ff4757');
    }
    log.info('MISSION', { msg: 'zap', who: a.name, room: m.room.idx + 1, cops_called: called, has_bag: a.bag ? 'yes' : 'no' });
  }
  // 미션 완료 → 방 문 열림 (silent: 경보/시간초과로 일괄 개방)
  function completeMission(m, who, silent) {
    m.done = true; m.progress = 1;
    const r = m.room;
    W.openDoor(G.world, r.doorBox);
    if (m.lasers) for (const l of m.lasers) { l.on = false; l.mesh.visible = false; l.mesh2.visible = false; }
    G.roomsOpened++;
    const names = who && who.length ? who.map(a => a.name).join('+') : '-';
    if (!silent) {
      MR.ui.feed('방 ' + (r.idx + 1) + ' 문 열림! (' + names + ')', '#ffd23f');
      X.burst(r.doorX, 2.5, r.doorZ, 50, ['#ffd23f', '#ffffff', '#2ecc71'], 8);
      X.float('문 열림!', { x: r.doorX, y: 4, z: r.doorZ }, '#ffd23f', true);
      if (who.includes(G.focus) || MR.dist(G.focus.pos, { x: r.doorX, z: r.doorZ }) < 25) { X.sfx.fanfare(); G.shake = Math.max(G.shake, 0.3); }
    }
    log.info('MISSION', { msg: 'done', room: r.idx + 1, type: m.type, by: names, coop: who ? who.length : 0, silent: !!silent, t: +G.t.toFixed(1), rooms_opened: G.roomsOpened });
  }
  function updateBoxes(dt) {
    for (let i = G.boxes.length - 1; i >= 0; i--) {
      const b = G.boxes[i];
      if (!b.alive) {
        b.respawn -= dt;
        if (b.respawn <= 0) { b.alive = true; b.mesh.visible = true; }
        continue;
      }
      b.mesh.position.set(b.pos.x, 1.1 + Math.sin(G.t * 3 + i) * 0.2, b.pos.z);
      b.mesh.rotation.y += dt * 1.6;
      for (const a of G.agents) {
        if ((a.items[0] && a.items[1] && !b.gold) || airborne(a)) continue;
        if (MR.dist(a.pos, b.pos) > (a.vehicle ? 2.4 : 1.4)) continue;
        if (b.gold) {
          const rare = rng.pick(['taser', 'bribe', 'snitch', 'magnet']);
          if (!giveItem(a, rare)) { a.items[1] = rare; if (a === G.human && !G.spectate) MR.ui.itemRoulette(rare, 1); }
          a.cash += 1e8;
          floatAt(a, '잭팟! +1억', '#ffd23f', true);
          MR.ui.feed(a.name + ' 잭팟 상자 획득!', '#ffd23f');
          X.burst(b.pos.x, 1.5, b.pos.z, 60, ['#ffd23f', '#ffffff'], 8);
          if (a === G.focus) X.sfx.fanfare();
        } else giveItem(a, rollItem(a));
        b.alive = false; b.mesh.visible = false; b.respawn = 15;
        if (b.once) { X.remove(b.mesh); G.boxes.splice(i, 1); }
        break;
      }
    }
  }
  function updateBags(dt) {
    for (const b of G.bags) {
      if (b.state === 'gone') continue;
      if (b.state === 'loose') {
        if (b.y > 0.4 || b.vy !== 0) {
          b.vy -= 20 * dt; b.y += b.vy * dt;
          b.pos.x += b.vx * dt; b.pos.z += b.vz * dt;
          if (b.y <= 0.4) { b.y = 0.4; b.vy = 0; b.vx = b.vz = 0; }
          W.resolve(G.world, b.pos, 0.5);
        }
        if (b.y < 1.3) {
          for (const a of G.agents) {
            if (a.bag || a.stun > 0 || airborne(a)) continue;
            if (b.prevHolder === a && G.t - b.prevT < CFG.PREV_HOLDER_CD) continue;
            if (a.ai.knownFake[b.id]) continue;
            if (MR.dist(a.pos, b.pos) < (a.vehicle ? 2.4 : CFG.PICKUP_R)) { pickupBag(a, b); break; }
          }
        }
      }
      // 메시 위치
      if (b.state === 'gone') continue;
      b.mesh.visible = b.state !== 'air' && b.state !== 'pending';
      if (b.state === 'held' || b.state === 'hunter') {
        const h = b.holder;
        if (h.vehicle) { b.mesh.position.set(h.vehicle.pos.x, h.vehicle.kind === 'heli' ? h.vehicle.alt + 1.5 : 2.2, h.vehicle.pos.z); b.mesh.rotation.y = h.vehicle.heading; b.mesh.scale.setScalar(1.3); }
        else {
          const fx = Math.sin(h.facing), fz = Math.cos(h.facing);
          b.mesh.position.set(h.pos.x - fx * 0.55, 1.3 + (h.mesh.userData.body.position.y - 1.15), h.pos.z - fz * 0.55);
          b.mesh.rotation.y = h.facing; b.mesh.scale.setScalar(1);
        }
        b.ring.visible = false;
      } else if (b.state === 'van') {
        b.mesh.visible = false; b.ring.visible = false;
      } else if (b.state === 'loose') {
        b.mesh.position.set(b.pos.x, b.y + Math.sin(G.t * 4 + b.id) * 0.1, b.pos.z);
        b.mesh.rotation.y += dt * 1.5; b.mesh.scale.setScalar(1.3);
        b.ring.visible = true; b.ring.position.set(b.pos.x, 0.07, b.pos.z);
        b.ring.scale.setScalar(1 + Math.sin(G.t * 5) * 0.15);
      } else b.ring.visible = false;
    }
  }
  function updateBundles(dt) {
    for (let i = G.bundles.length - 1; i >= 0; i--) {
      const bn = G.bundles[i];
      bn.t += dt;
      if (bn.y > 0.15 || bn.vy !== 0) {
        bn.vy -= 18 * dt; bn.y += bn.vy * dt;
        if (bn.vx || bn.vz) { bn.pos.x += bn.vx * dt; bn.pos.z += bn.vz * dt; W.resolve(G.world, bn.pos, 0.3); }
        if (bn.y <= 0.15) { bn.y = 0.15; bn.vy = 0; bn.vx *= 0.3; bn.vz *= 0.3; if (Math.abs(bn.vx) < 0.5) bn.vx = bn.vz = 0; }
      }
      let taken = false;
      if (bn.y < 1.5) {
        for (const a of G.agents) {
          if (a.stun > 0.5 || airborne(a)) continue;
          const d = MR.dist(a.pos, bn.pos);
          const pr = a.vehicle ? 2.3 : 1.2;
          if (a.magnetT > 0 && d < 10 && d > pr) {
            const n = norm(a.pos.x - bn.pos.x, a.pos.z - bn.pos.z);
            bn.pos.x += n.x * 14 * dt; bn.pos.z += n.z * 14 * dt;
          }
          if (d < pr) { collectBundle(a, bn); taken = true; break; }
        }
      }
      if (taken || (bn.t > 45 && !bn.keep)) { X.remove(bn.mesh); G.bundles.splice(i, 1); continue; }
      bn.mesh.position.set(bn.pos.x, bn.y + (bn.y <= 0.15 ? Math.sin(G.t * 5 + i) * 0.08 + 0.12 : 0), bn.pos.z);
      bn.mesh.rotation.y += bn.spin * dt;
      bn.mesh.visible = bn.keep || bn.t < 40 || Math.floor(bn.t * 8) % 2 === 0;
    }
  }
  function updateTraps(dt) {
    for (let i = G.traps.length - 1; i >= 0; i--) {
      const tr = G.traps[i];
      tr.t += dt;
      let hit = null;
      for (const e of [...G.agents, ...G.cops, ...G.hunters]) {
        if (e.vehicle || (e === tr.owner && tr.t < 1.5)) continue;
        if (MR.dist(e.pos, tr.pos) < 0.9) { hit = e; break; }
      }
      if (!hit) for (const v of G.cars) if (!v.dead && v.kind === 'car' && MR.dist(v.pos, tr.pos) < 1.8) { v.speed *= 0.2; v.heading += rng.range(-1.5, 1.5); hit = v; break; }
      if (hit || tr.t > 60) {
        if (hit && hit.kind !== 'car') {
          hit.stun = Math.max(hit.stun || 0, 1.2);
          floatAt(hit, '미끄덩!', '#f4d03f', true);
          if (hit.kind === 'hunter' && hit.bag) hitEntity(tr.owner, hit, 2);
          log.info('ITEM', { msg: 'banana_hit', victim: byName(hit), owner: tr.owner.name });
        }
        X.remove(tr.mesh); G.traps.splice(i, 1);
      }
    }
    for (let i = G.smokes.length - 1; i >= 0; i--) {
      const s = G.smokes[i];
      s.t -= dt;
      s.mesh.userData.mat.opacity = Math.min(0.8, s.t / 1.5);
      s.mesh.rotation.y += dt * 0.3;
      if (s.t <= 0) { X.remove(s.mesh); G.smokes.splice(i, 1); }
    }
  }
  function updatePoliceCars(dt) {
    for (const v of G.cars) {
      if (!v.police || v.dead) continue;
      const bc = G.beacon;
      let goal = bc && bc.live && !bc.fake ? bc : null;
      if (bc && bc.live && bc.ent && bc.ent.kind === 'agent' && bc.ent.bribeT > 0) goal = null;
      let inp = { mx: 0, mz: 0 };
      if (goal) { const d = pathDir({ ai: v.ai, pos: v.pos, vehicle: v }, goal, 0.6); inp = { mx: d.x, mz: d.z }; }
      else { if (!v.ai.wander || MR.dist(v.pos, v.ai.wander) < 6) v.ai.wander = roadNear(v.pos, 40, 120); const d = pathDir({ ai: v.ai, pos: v.pos, vehicle: v }, v.ai.wander, 1.5); inp = { mx: d.x * 0.5, mz: d.z * 0.5 }; }
      driveVehicle(v, inp, dt);
    }
  }

  // ================================================================ 탈출 체크
  function updateEscape(dt) {
    if (G.phase !== 'bags' || !G.exit) return;
    for (const a of G.agents) {
      const p = a.vehicle ? a.vehicle.pos : a.pos;
      const inZone = MR.dist(p, G.exit) < CFG.EXIT_RADIUS && !a.vehicle; // 탈출은 걸어서만 (차는 근처까지)
      if (a.vehicle && a === G.human && MR.dist(p, G.exit) < CFG.EXIT_RADIUS + 4 && a.bag && a.bag.real && !a.warnedCar) {
        a.warnedCar = true; floatAt(a, 'E로 내려서 걸어 들어가야 탈출!', '#2ecc71', true);
      }
      if (!a.bag || !inZone || a.stun > 0 || !exitOpen()) { a.escapeT = 0; continue; }
      if (!a.bag.real) {
        if (!a.warnedFake) { a.warnedFake = true; floatAt(a, '가짜 가방으론 못 나간다!', '#c084fc', true); }
        continue;
      }
      a.escapeT += dt;
      const need = CFG.ESCAPE_CHANNEL;
      if (a.escapeT >= need) { endRound(a, 'escape'); return; }
    }
  }

  // ================================================================ 메인 스텝
  function step(dt) {
    G.t += dt;
    G.blackoutT = Math.max(0, G.blackoutT - dt);
    if (G.alarm) G.alarm.t -= dt;
    if (G.falseSuspect) { G.falseSuspect.t -= dt; if (G.falseSuspect.t <= 0) G.falseSuspect = null; }
    if (G.fakeBeacon) { G.fakeBeacon.t -= dt; if (G.fakeBeacon.t <= 0) G.fakeBeacon = null; }
    for (let i = G.markers.length - 1; i >= 0; i--) { G.markers[i].t -= dt; if (G.markers[i].t <= 0) G.markers.splice(i, 1); }
    for (let i = G.pending.length - 1; i >= 0; i--) if (G.t >= G.pending[i].t) { const p = G.pending.splice(i, 1)[0]; startAirdrop(p.bag, p.mode); }

    updatePhase(dt);
    if (G.phase === 'end') {
      // 끝난 뒤에도 연출용으로 파티클만
      return;
    }
    updateBeacon();
    const controlHuman = G.phase !== 'intro' && !G.spectate;
    for (const a of G.agents) {
      const inp = a === G.human && controlHuman ? humanIntent() : (G.phase === 'intro' ? { mx: 0, mz: 0 } : botIntent(a, dt));
      updateAgent(a, inp, dt);
    }
    // 주인 없는 차량 관성
    for (const v of G.cars) {
      if (v.dead) { v.deadT -= dt; if (v.deadT <= 0 && v.mesh.parent) X.remove(v.mesh); continue; }
      if (!v.driver && !v.police) driveVehicle(v, { mx: 0, mz: 0 }, dt);
    }
    updatePoliceCars(dt);
    vehicleCollisions();
    for (const c of G.cops) updateCop(c, dt);
    for (const h of G.hunters) updateHunter(h, dt);
    for (const v of G.vans) updateVan(v, dt);
    G.vans = G.vans.filter(v => !v.dead);
    separate(G.agents.concat(G.cops, G.hunters));
    updateBolts(dt);
    updateAirdrops(dt);
    updateMissions(dt);
    updateBoxes(dt);
    updateBags(dt);
    updateBundles(dt);
    updateTraps(dt);
    updateEscape(dt);
    // 운반 시간 통계
    for (const a of G.agents) if (a.bag && a.bag.real && a === G.focus) a._carrying = true;
  }

  // ================================================================ 렌더 동기화
  const ray = new THREE.Raycaster(), faded = new Set();
  function syncMeshes(dt, rdt) {
    for (const a of G.agents) {
      a.mesh.position.set(a.pos.x, 0, a.pos.z);
      a.mesh.rotation.y = a.facing;
      const sp = Math.hypot(a.vel.x, a.vel.z);
      X.animChar(a.mesh, sp, dt, a.punchAnim + (a.punchWind > 0 ? 0.1 : 0), a.stun > 0);
      a.mesh.rotation.z = a.dodgeT > 0 ? Math.sin(a.dodgeT * 22) * 0.5 : 0;
      const ghost = a.disguiseT > 0;
      a.mesh.userData.body.material.opacity = ghost ? 0.4 : 1;
      a.mesh.userData.body.material.transparent = ghost;
    }
    for (const c of G.cops) { c.mesh.position.set(c.pos.x, 0, c.pos.z); c.mesh.rotation.y = c.facing; X.animChar(c.mesh, Math.hypot(c.vel.x, c.vel.z), dt, 0, c.stun > 0); }
    for (const h of G.hunters) {
      h.mesh.position.set(h.pos.x, 0, h.pos.z); h.mesh.rotation.y = h.facing; X.animChar(h.mesh, Math.hypot(h.vel.x, h.vel.z), dt, 0, h.stun > 0);
    }
    const siren = Math.floor(G.t * 6) % 2 === 0;
    for (const v of G.cars) {
      if (!v.mesh.parent) continue;
      v.mesh.position.set(v.pos.x, v.kind === 'heli' ? v.alt : 0, v.pos.z);
      v.mesh.rotation.y = v.heading;
      if (v.kind === 'heli') v.mesh.userData.rotor.rotation.y += rdt * (v.driver || v.alt > 0 ? 30 : 2);
      if (v.mesh.userData.siren) { v.mesh.userData.siren[0].visible = siren; v.mesh.userData.siren[1].visible = !siren; }
    }
    for (const v of G.vans) {
      v.mesh.position.set(v.pos.x, v.flash > 0 ? 0.3 : 0, v.pos.z); v.mesh.rotation.y = v.heading;
      v.mesh.userData.siren[0].visible = siren; v.mesh.userData.siren[1].visible = !siren;
    }
    // 미션 오브젝트
    for (const m of G.missions) {
      const dm = m.room.doorBox.mesh;
      if (m.done && dm.position.y > -3.5) dm.position.y -= rdt * 5; // 문이 바닥으로 내려감
      if (m.type === 'terminal') {
        const sc = m.mesh.userData.screen.material;
        sc.emissive.setHex(m.done ? 0x2ecc71 : 0x22d3ee);
        sc.emissiveIntensity = m.done ? 0.8 : 0.3 + (m.coop ? 0.4 + Math.sin(G.t * 20) * 0.3 : 0);
        m.ring.material.opacity = m.done ? 0 : 0.25 + m.progress * 0.6;
      } else if (m.type === 'plates') {
        m.plateA.material.emissive.setHex(m.done ? 0x1f6b3a : m.occA ? 0xffb000 : 0x3a2a00);
        m.plateB.material.emissive.setHex(m.done ? 0x1f6b3a : m.occB ? 0xffb000 : 0x3a2a00);
      } else {
        m.btnMesh.userData.cap.material.color.setHex(m.done ? 0x2ecc71 : 0xff4757);
        for (const l of m.lasers) {
          const warn = !m.done && !l.on && laserOn(m, l, 0.3); // 켜지기 직전 깜빡임
          const vis = !m.done && (l.on || (warn && Math.floor(G.t * 16) % 2 === 0));
          l.mesh.visible = vis; l.mesh2.visible = vis;
          l.mesh.material.opacity = l.on ? 0.95 : 0.35;
        }
      }
    }
    // 건물 안에 있으면 지붕 숨김
    const fp = G.focus.vehicle ? G.focus.vehicle.pos : G.focus.pos;
    const HB = G.world.heist;
    HB.roof.visible = !(Math.abs(fp.x) < HB.bx + 3 && Math.abs(fp.z) < HB.bz + 3);
    // 비콘
    const bc = G.beacon;
    const pil = G.beaconPillar;
    if (bc) {
      const y = bc.ent && bc.ent.vehicle && bc.ent.vehicle.kind === 'heli' ? bc.ent.vehicle.alt : 0;
      pil.position.set(bc.x, 60 + y, bc.z);
      pil.material.opacity = bc.live ? 0.18 + Math.sin(G.t * 8) * 0.06 : 0.06;
      G.beaconCone.visible = bc.live;
      G.beaconCone.position.set(bc.x, 4.2 + y + Math.sin(G.t * 6) * 0.3, bc.z);
      G.beaconCone.rotation.y += rdt * 3;
    } else { pil.material.opacity = 0; G.beaconCone.visible = false; }
    // 투하/이벤트 마커
    const mk = G.airdrops[0] || G.markers[0];
    if (mk) { G.dropPillar.position.set(mk.pos ? mk.pos.x : mk.x, 60, mk.pos ? mk.pos.z : mk.z); G.dropPillar.material.opacity = 0.2 + Math.sin(G.t * 6) * 0.08; }
    else G.dropPillar.material.opacity = 0;
    if (G.exitIdx >= 0) G.exitMeshes[G.exitIdx].ring.rotation.z += rdt;
    // 정전 / 야간 조명
    const dark = G.blackoutT > 0 ? 0.3 : 1;
    X.hemi.intensity = X.baseLight.hemi * dark; X.sun.intensity = X.baseLight.sun * dark;
    const glow = G.blackoutT > 0 || G.night ? 1.1 : 0;
    if (G.world._glow !== glow) { for (const m of G.world.winMats) m.emissiveIntensity = glow; G.world._glow = glow; }
  }

  function updateCamera(rdt) {
    const cam = X.camera;
    const f = G.focus;
    let tx = f.pos.x, tz = f.pos.z, zoom = 1;
    if (f.vehicle) zoom = f.vehicle.kind === 'heli' ? 1.8 : 1.45;
    if (G.cine && G.cine.t > 0) { G.cine.t -= rdt; tx = G.cine.x; tz = G.cine.z; zoom = G.cine.zoom; }
    G.camZoom = MR.lerp(G.camZoom || zoom, zoom, 1 - Math.exp(-3 * rdt));
    const k = 1 - Math.exp(-6 * rdt);
    G.camX = MR.lerp(G.camX ?? tx, tx, k); G.camZ = MR.lerp(G.camZ ?? tz, tz, k);
    const z = G.camZoom;
    let sx = 0, sy = 0;
    if (G.shake > 0) { G.shake = Math.max(0, G.shake - rdt * 2.5); sx = (Math.random() - 0.5) * G.shake * 1.2; sy = (Math.random() - 0.5) * G.shake * 1.2; }
    cam.position.set(G.camX + sx, 25 * z + sy, G.camZ + 13 * z);
    cam.lookAt(G.camX, 0, G.camZ - 1);
    X.sun.position.set(G.camX + 40, 80, G.camZ + 30);
    X.sun.target.position.set(G.camX, 0, G.camZ);
    // 카메라와 주인공 사이 건물 반투명
    const head = new THREE.Vector3(f.pos.x, f.vehicle && f.vehicle.kind === 'heli' ? f.vehicle.alt + 1 : 1.5, f.pos.z);
    const dir = head.clone().sub(cam.position);
    const len = dir.length();
    ray.set(cam.position, dir.normalize()); ray.far = len;
    const hits = new Set(ray.intersectObjects(G.world.buildingMeshes, false).map(h => h.object));
    for (const m of faded) if (!hits.has(m)) { for (const mt of m.userData.mats) { mt.opacity = 1; mt.transparent = false; mt.depthWrite = true; mt.needsUpdate = true; } faded.delete(m); }
    for (const m of hits) if (!faded.has(m)) { for (const mt of m.userData.mats) { mt.opacity = 0.25; mt.transparent = true; mt.depthWrite = false; mt.needsUpdate = true; } faded.add(m); }
  }

  // ================================================================ 루프
  let last = performance.now();
  MR.running = false;
  MR.paused = false;
  function frame(now) {
    requestAnimationFrame(frame);
    let rdt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!MR.running || !G.scene) { for (const k in pressed) delete pressed[k]; return; }
    try {
      if (pressed.F3) MR.ui.toggleDebug();
      if (pressed.Escape) MR.ui.togglePause();
      if (pressed.KeyH) MR.ui.toggleHelp();
      if (MR.paused) { for (const k in pressed) delete pressed[k]; X.renderer.render(G.scene, X.camera); return; }
      if (G.slow.t > 0) G.slow.t -= rdt; else G.slow.scale = 1;
      const dt = rdt * (G.slow.t > 0 ? G.slow.scale : 1);
      if (G.phase !== 'end') step(dt); else { G.t += dt; }
      syncMeshes(dt, rdt);
      updateCamera(rdt);
      X.updateParticles(dt);
      X.updateFloats(rdt);
      MR.ui.frame(rdt);
      X.renderer.render(G.scene, X.camera);
      // 성능 로그 (10초마다)
      const P = G.perf; P.frames++; P.acc += rdt;
      if (G.t - P.lastLog > 10) {
        log.info('PERF', { fps: (P.frames / P.acc).toFixed(1), agents: G.agents.length, cops: G.cops.length, hunters: G.hunters.length, bundles: G.bundles.length, astar_calls: W.stats.astar, avg_expanded: (W.stats.expanded / Math.max(1, W.stats.astar)).toFixed(0), draw_calls: X.renderer.info.render.calls });
        P.frames = 0; P.acc = 0; P.lastLog = G.t; W.stats.astar = 0; W.stats.expanded = 0;
      }
    } catch (err) {
      log.error('LOOP', { stage: 'frame', err: err.message, stack: (err.stack || '').split('\n')[1], next: 'F3 로그 확인 후 새 판 시작' });
      MR.running = false;
      MR.ui.fatal(err);
    }
    for (const k in pressed) delete pressed[k];
  }
  requestAnimationFrame(frame);

  // ================================================================ 테스트용: 렌더 없이 고정 dt로 시뮬레이션
  MR.sim = function (seconds, dt) {
    dt = dt || 1 / 30;
    G.sim = true;
    const n = Math.ceil(seconds / dt);
    for (let i = 0; i < n && G.phase !== 'end'; i++) { step(dt); if (G.cine) G.cine.t -= dt; }
    G.sim = false;
    return MR.summary();
  };
  MR.summary = function () {
    return {
      t: +G.t.toFixed(1), phase: G.phase, phaseTimes: G.phaseTimes, revealT: +G.revealT.toFixed(1), alertReason: G.alertReason, roomsOpened: G.roomsOpened, revealed: G.revealed, winner: G.winner ? G.winner.name : null,
      bag: G.real ? { state: G.real.state, value: Math.round(G.real.value) } : null,
      cops: G.cops.length, hunters: G.hunters.length, stats: G.stats,
      cash: G.agents.map(a => a.name + ':' + Math.round(a.cash / 1e6) + 'M'),
    };
  };
  MR._internal = { G, hitEntity, reveal, koDrop, arrest, spawnBundles, useItem, giveItem, setPhase, completeMission, openAllDoors, pickupBag, dropBag };
})(window.MR = window.MR || {});
