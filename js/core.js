// VERSION: v0.2.0 — 2026-12-20 — 넓은 맵/건물 미션 설정값, 가방 분할 관련 값 제거, 장갑 업그레이드 효과 변경
// v0.1.0 — 최초 프로토타입: 설정값, 시드 RNG, 구조화 로그, 성장(메타) 저장
// 머니 런: 연구/오락용 프로토타입입니다.
(function (MR) {
  'use strict';
  MR.VERSION = 'v0.2.0';

  // ---------------------------------------------------------------- 로그
  // 형식: [STAGE] [t=12.34s] key=value key=value
  const LV = { DEBUG: 10, INFO: 20, WARN: 30, ERROR: 40 };
  MR.log = {
    level: LV.INFO,
    buf: [],
    counts: {},
    setLevel(name) {
      if (!(name in LV)) return;
      this.level = LV[name];
      this.info('LOG', { level: name });
    },
    fmt(v) {
      if (typeof v === 'number' && !Number.isInteger(v)) return v.toFixed(2);
      return String(v);
    },
    emit(lv, stage, kv) {
      this.counts[stage] = (this.counts[stage] || 0) + 1;
      if (LV[lv] < this.level) return;
      const t = (MR.G && MR.G.t != null ? MR.G.t : 0).toFixed(2);
      const body = Object.entries(kv || {}).map(([k, v]) => k + '=' + this.fmt(v)).join(' ');
      const line = '[' + stage + '] [t=' + t + 's] ' + body;
      this.buf.push(line);
      if (this.buf.length > 300) this.buf.shift();
      const fn = lv === 'ERROR' ? console.error : lv === 'WARN' ? console.warn : console.log;
      fn(line);
    },
    debug(s, kv) { this.emit('DEBUG', s, kv); },
    info(s, kv) { this.emit('INFO', s, kv); },
    warn(s, kv) { this.emit('WARN', s, kv); },
    error(s, kv) { this.emit('ERROR', s, kv); },
  };

  // ---------------------------------------------------------------- 시드 RNG (mulberry32)
  // 맵 생성은 시드로 완전히 재현됨. 플레이 중 확률(AI 반응 등)은 프레임 타이밍에 따라 달라질 수 있음.
  MR.makeRng = function (seed) {
    let a = seed >>> 0;
    const r = {
      seed: seed >>> 0,
      next() {
        a |= 0; a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      },
      range(lo, hi) { return lo + (hi - lo) * r.next(); },
      int(lo, hi) { return Math.floor(r.range(lo, hi + 1)); },
      chance(p) { return r.next() < p; },
      pick(arr) { return arr[Math.floor(r.next() * arr.length)]; },
      shuffle(arr) {
        for (let i = arr.length - 1; i > 0; i--) {
          const j = Math.floor(r.next() * (i + 1));
          [arr[i], arr[j]] = [arr[j], arr[i]];
        }
        return arr;
      },
      // table: [{id, w}] → 선택된 항목
      weighted(table) {
        let sum = 0;
        for (const e of table) sum += e.w;
        let x = r.next() * sum;
        for (const e of table) { x -= e.w; if (x <= 0) return e; }
        return table[table.length - 1];
      },
    };
    return r;
  };

  // ---------------------------------------------------------------- 설정값 (모든 튜닝 수치)
  MR.CFG = {
    MAP: 360,                 // 맵 반경 (-360..360 = 720m). v0.1.0: 100
    ROAD_STEP: 60, ROAD_OFF: 30, ROAD_W: 10,
    PLAZA: 90,                // 중앙 광장 반경(도로 ±90 안쪽은 도로 없음, 미션 건물)
    ROUND_TIME: 420,          // 판 길이(초). v0.1.0: 300
    HEIST_LIMIT: 150,         // 이 시간까지 진짜 가방을 아무도 못 찾으면 모든 방 비상 개방
    HOLD_LIMIT: 45,           // 진짜 가방을 들고 건물 안에 이만큼 머물면 보안 시스템이 감지(알림)
    TERM_TIME: 8,             // 해킹 터미널 혼자 해제 시간(초). 해커 2배, 추가 인원당 +50%
    PLATE_TIME: 3,            // 발판 2개를 동시에 밟고 버틸 시간
    BUTTON_TIME: 1,           // 레이저 통로 끝 버튼 누르는 시간
    LASER_ON: 1.5, LASER_PERIOD: 2.6,
    ITEM_BOXES: 40,
    CARS: 26,                 // 도로 위 차량 (+ 광장 주차장 10대)
    PARKED: 10,
    EXIT_OPEN_DELAY: 10,      // 알림 후 출구가 실제로 열리기까지(초). 출구 변경 이벤트는 60%
    HUNTER_DELAY: 25,         // 알림 후 헌터 출동까지
    BAG_VALUE: 1e9,           // 10억 — 가방은 하나, 가치 고정(쪼개지지 않음)
    SPEED: 8.0,
    COP_SPEED: 6.4,               // v0.2.0: 7.4→6.4 (가방 무게가 고정이라 운반자 6.6m/s 보다 느려야 체포 무한루프가 안 생김)
    HUNTER_SPEED: 8.3,
    HUNTER_CARRY_SPEED: 7.0,
    VAN_SPEED: 8.0,
    CAR_MAX: 24,
    HELI_SPEED: 22,
    HELI_FUEL: 8,
    BAG_WEIGHT: 0.82,         // 가방 든 사람 속도 배수 (가치 고정이므로 무게도 고정). v0.2.0 튜닝 0.78→0.82: 운반자 6.6 > 경찰 6.4, < 추격자 8.0
    PUNCH_CD: 0.45,
    PUNCH_RANGE: 2.3,
    KO_HITS: 3,               // 이 횟수만큼 맞으면 가방이 통째로 떨어짐 (브루저는 2)
    KO_WINDOW: 3.5,
    DODGE_CD: 2.5,
    DODGE_T: 0.32,
    ARREST_TIME: 1.0,
    ESCAPE_CHANNEL: 2.0,
    EXIT_RADIUS: 7,
    PREV_HOLDER_CD: 3,
    VAN_HP: 3,
    HUNTER_HP: 2,
    EVENT_INTERVAL: 25,
    PICKUP_R: 1.7,
    COP_CAP: 16,          // v0.2.0: 이벤트/신고 포함 경찰 총원 상한 (720m 맵에서 경찰 눈덩이 방지)
    AIRDROP_SAFE: 5,      // v0.2.0: 공수 착지 후 경찰·헌터가 압수 못 하는 시간(초) — 플레이어에게 기회
  };
  {
    const r = [];
    for (let k = -6; k <= 5; k++) r.push(k * MR.CFG.ROAD_STEP + MR.CFG.ROAD_OFF); // -330..330
    MR.CFG.ROADS = r;
  }

  // 아이템 정의 (w = 기본 가중치 → 확률)
  MR.ITEMS = {
    banana:  { name: '바나나',   w: 22, rare: 0, color: '#f4d03f', glyph: 'B', desc: '밟으면 미끄러짐' },
    booster: { name: '부스터',   w: 20, rare: 0, color: '#ff7a1a', glyph: '>', desc: '4초 속도 1.55배' },
    smoke:   { name: '연막탄',   w: 16, rare: 0, color: '#9aa4ae', glyph: 'S', desc: '6초간 추적 차단' },
    taser:   { name: '테이저',   w: 14, rare: 1, color: '#3fa9ff', glyph: 'T', desc: '앞쪽 적 기절, 가방 떨굼' },
    decoy:   { name: '가짜 가방', w: 12, rare: 1, color: '#8e5a2b', glyph: '?', desc: '주인: 추적을 미끼로 / 아니면: 함정 설치 (방에서 주운 가짜 가방도 이것이 됨)' },
    magnet:  { name: '자석',     w: 8,  rare: 1, color: '#e0115f', glyph: 'M', desc: '6초간 돈 끌어당김' },
    bribe:   { name: '뇌물',     w: 5,  rare: 2, color: '#2ecc71', glyph: '$', desc: '8초간 경찰 무시' },
    snitch:  { name: '신고 전화', w: 3,  rare: 2, color: '#ff3355', glyph: '!', desc: '진짜 주인 위치 공개 / 주인이면 거짓 신고' },
  };

  MR.ROLES = {
    hacker:    { name: '해커',   color: '#22d3ee', desc: '금고 해제 2배 · F: 스캔(금고 내용물·가방 진위)', speed: 1.0, cd: 14 },
    runner:    { name: '러너',   color: '#facc15', desc: '속도 +12% · 구르기 쿨 1.5초 · F: 대시', speed: 1.12, cd: 10 },
    bruiser:   { name: '브루저', color: '#f87171', desc: '돈 떨구기 1.6배 · 2대면 KO · F: 어깨 돌진', speed: 0.96, cd: 12 },
    trickster: { name: '사기꾼', color: '#c084fc', desc: '가짜 가방 들고 시작 · F: 변장(추적 회피)', speed: 1.0, cd: 20 },
  };

  MR.MUTATORS = [
    { id: 'normal',  name: '평범한 하루', desc: '변화 없음. 실력으로 승부' },
    { id: 'gold',    name: '골드 러시',   desc: '가방 20억! 대신 경찰 수배 레벨 +1' },
    { id: 'rush',    name: '러시아워',    desc: '차량 2배, 차 속도 +20%' },
    { id: 'strike',  name: '경찰 파업',   desc: '경찰 절반, 40초 늦게 출동' },
    { id: 'night',   name: '헌터의 밤',   desc: '밤. 헌터 3명이 바로 출동' },
    { id: 'heavy',   name: '무거운 가방', desc: '가방 든 사람이 더 느리다 (속도 68%)' },
    { id: 'chaos',   name: '이벤트 폭주', desc: '랜덤 이벤트가 12초마다' },
  ];

  MR.EVENTS = [
    { id: 'rain',    name: '돈비',            w: 16 },
    { id: 'police',  name: '경찰 증원',       w: 14 },
    { id: 'exit',    name: '출구 변경',       w: 10 },
    { id: 'black',   name: '정전',            w: 10 },
    { id: 'truck',   name: '현금수송차 전복', w: 14 },
    { id: 'jackpot', name: '잭팟 상자',       w: 12 },
    { id: 'luck',    name: '행운의 편지',     w: 12 },
    { id: 'hunter',  name: '헌터 추가 출동',  w: 8 },
  ];

  // ---------------------------------------------------------------- 성장(조직 업그레이드) — localStorage
  MR.UPGRADES = {
    shoes:     { name: '운동화',     max: 5, base: 1.0e8, desc: '이동 속도 +4% / 레벨' },
    gloves:    { name: '강화 장갑',  max: 5, base: 1.2e8, desc: '펀치 기절 시간 +15% / 레벨' },
    informant: { name: '정보원',     max: 3, base: 2.0e8, desc: 'Lv1 시작 아이템, Lv2+ 희귀 아이템 확률 증가' },
    lawyer:    { name: '변호사',     max: 4, base: 1.5e8, desc: '체포까지 걸리는 시간 +25% / 레벨' },
    garage:    { name: '차고',       max: 4, base: 1.2e8, desc: '차 속도 +6% / 레벨' },
    charm:     { name: '행운 부적',  max: 4, base: 2.5e8, desc: '행운 이벤트·희귀 아이템 확률 증가' },
  };
  MR.upgradeCost = (id, lv) => Math.round(MR.UPGRADES[id].base * Math.pow(1.8, lv));

  const META_KEY = 'moneyrun.meta.v1';
  MR.meta = {
    data: { bank: 0, total: 0, runs: 0, escapes: 0, best: 0, up: {} },
    load() {
      try {
        const raw = localStorage.getItem(META_KEY);
        if (raw) Object.assign(this.data, JSON.parse(raw));
      } catch (e) {
        MR.log.warn('META', { msg: 'load_failed', err: e.message, next: '저장 없이 진행' });
      }
      for (const k in MR.UPGRADES) if (this.data.up[k] == null) this.data.up[k] = 0;
      MR.log.info('META', { bank: this.data.bank, runs: this.data.runs, up: JSON.stringify(this.data.up) });
    },
    save() {
      try { localStorage.setItem(META_KEY, JSON.stringify(this.data)); }
      catch (e) { MR.log.warn('META', { msg: 'save_failed', err: e.message }); }
    },
    lv(id) { return this.data.up[id] || 0; },
    buy(id) {
      const lv = this.lv(id);
      if (lv >= MR.UPGRADES[id].max) return false;
      const cost = MR.upgradeCost(id, lv);
      if (this.data.bank < cost) return false;
      this.data.bank -= cost;
      this.data.up[id] = lv + 1;
      this.save();
      MR.log.info('META', { msg: 'upgrade', id, from: lv, to: lv + 1, cost, bank: this.data.bank });
      return true;
    },
    title() {
      const t = this.data.total;
      if (t >= 3e10) return '전설의 도둑';
      if (t >= 1e10) return '금고털이 대부';
      if (t >= 3e9) return '금고털이';
      if (t >= 1e9) return '소매치기';
      return '좀도둑';
    },
  };

  // ---------------------------------------------------------------- 유틸
  MR.won = function (v) {
    v = Math.round(v);
    if (Math.abs(v) >= 1e8) {
      const eok = Math.floor(v / 1e8), man = Math.round((v % 1e8) / 1e4);
      return man ? eok + '억 ' + man.toLocaleString() + '만원' : eok + '억원';
    }
    if (Math.abs(v) >= 1e4) return Math.round(v / 1e4).toLocaleString() + '만원';
    return v.toLocaleString() + '원';
  };
  MR.clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
  MR.lerp = (a, b, t) => a + (b - a) * t;
  MR.dist2 = (a, b) => { const dx = a.x - b.x, dz = a.z - b.z; return dx * dx + dz * dz; };
  MR.dist = (a, b) => Math.sqrt(MR.dist2(a, b));
  MR.angleTo = (from, to) => Math.atan2(to.x - from.x, to.z - from.z);
  MR.wrapAngle = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };

  // 아이템 가중치 표 (희귀도 보너스 반영) — 로비 확률표와 실제 추첨이 같은 함수를 씀
  MR.itemTable = function (rareBonus) {
    return Object.entries(MR.ITEMS).map(([id, d]) => ({ id, w: d.w * (1 + rareBonus * d.rare) }));
  };
})(window.MR = window.MR || {});
