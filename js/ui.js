// VERSION: v0.1.0 — 2026-12-20 — 최초 프로토타입: 로비(역할·조직 업그레이드·확률표), HUD, 미니맵, 배너/룰렛, 결과, 디버그 로그
(function (MR) {
  'use strict';
  const U = (MR.ui = {});
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let selRole = 'hacker';
  try { selRole = localStorage.getItem('moneyrun.role') || 'hacker'; } catch (e) { /* 저장 불가 */ }
  if (!MR.ROLES[selRole]) selRole = 'hacker';

  const quiet = () => !!(MR.G && MR.G.attract);

  // ---------------------------------------------------------------- 배너 / 피드 / 룰렛
  let bannerT = 0;
  U.banner = function (title, sub, color, dur) {
    if (quiet()) return;
    const b = $('banner');
    b.innerHTML = '<div class="bt"></div><div class="bs"></div>';
    b.firstChild.textContent = title; b.lastChild.textContent = sub || '';
    b.style.setProperty('--c', color || '#fff');
    b.classList.remove('show'); void b.offsetWidth; b.classList.add('show');
    bannerT = dur || 2;
  };
  U.feed = function (text, color) {
    if (quiet()) return;
    const f = $('feed');
    const d = document.createElement('div');
    d.textContent = text; d.style.borderColor = color || '#fff';
    f.prepend(d);
    while (f.children.length > 6) f.lastChild.remove();
    setTimeout(() => d.classList.add('old'), 6000);
  };
  U.countdown = function (n) {
    if (quiet()) return;
    const c = $('count');
    let k = n;
    const tick = () => {
      c.textContent = k > 0 ? k : '쾅!';
      c.classList.remove('pop'); void c.offsetWidth; c.classList.add('pop');
      if (k-- > 0) setTimeout(tick, 1000 * (MR.G.slow.t > 0 ? 1 / MR.G.slow.scale : 1));
      else setTimeout(() => { c.textContent = ''; }, 900);
    };
    tick();
  };
  U.roulette = function (names, final, cb) {
    const r = $('roulette');
    if (quiet()) { if (cb) cb(); return; }
    r.classList.add('show');
    let i = 0, delay = 50;
    const spin = () => {
      r.querySelector('.rv').textContent = names[i++ % names.length];
      delay *= 1.13;
      if (delay < 230) setTimeout(spin, delay);
      else {
        r.querySelector('.rv').textContent = final;
        r.classList.add('land');
        MR.gfx.sfx.item();
        setTimeout(() => { r.classList.remove('show', 'land'); if (cb) cb(); }, 900);
      }
    };
    r.querySelector('.rl').textContent = '랜덤 이벤트';
    spin();
  };
  U.itemRoulette = function (id, slot) {
    if (quiet()) return;
    const el = $('slot' + slot);
    if (!el) return;
    const ids = Object.keys(MR.ITEMS);
    let i = 0, delay = 40;
    el.classList.add('spin');
    const spin = () => {
      paintSlot(el, ids[i++ % ids.length], slot);
      delay *= 1.25;
      if (delay < 200) setTimeout(spin, delay);
      else { el.classList.remove('spin'); el.dataset.lock = ''; paintSlot(el, id, slot); el.classList.add('got'); setTimeout(() => el.classList.remove('got'), 500); }
    };
    el.dataset.lock = '1';
    spin();
  };
  function paintSlot(el, id, slot) {
    const key = slot === 0 ? '1' : '2';
    if (!id) { el.innerHTML = '<span class="k">' + key + '</span><span class="nm">빈칸</span>'; el.style.setProperty('--ic', '#3a4a44'); return; }
    const it = MR.ITEMS[id];
    el.innerHTML = '<span class="k">' + key + '</span><span class="gl">' + esc(it.glyph) + '</span><span class="nm">' + esc(it.name) + '</span>';
    el.style.setProperty('--ic', it.color);
    el.title = it.desc;
  }

  // ---------------------------------------------------------------- 로비
  U.showLobby = function () {
    $('lobby').classList.add('show');
    $('results').classList.remove('show');
    $('hud').classList.add('dim');
    renderLobby();
  };
  function renderLobby() {
    const m = MR.meta.data;
    $('bank').textContent = MR.won(m.bank);
    $('rank').textContent = MR.meta.title() + ' · ' + m.runs + '판 · 탈출 ' + m.escapes + '회';
    $('roles').innerHTML = Object.entries(MR.ROLES).map(([id, r]) =>
      '<button class="role' + (id === selRole ? ' on' : '') + '" data-role="' + id + '" style="--rc:' + r.color + '">' +
      '<b>' + esc(r.name) + '</b><span>' + esc(r.desc) + '</span></button>').join('');
    $('ups').innerHTML = Object.entries(MR.UPGRADES).map(([id, u]) => {
      const lv = MR.meta.lv(id), max = lv >= u.max, cost = max ? 0 : MR.upgradeCost(id, lv);
      const can = !max && m.bank >= cost;
      return '<div class="up"><div class="uh"><b>' + esc(u.name) + '</b><span class="pips">' +
        Array.from({ length: u.max }, (_, k) => '<i class="' + (k < lv ? 'on' : '') + '"></i>').join('') + '</span></div>' +
        '<small>' + esc(u.desc) + '</small>' +
        '<button data-up="' + id + '"' + (can ? '' : ' disabled') + '>' + (max ? '최대' : MR.won(cost)) + '</button></div>';
    }).join('');
    const tbl = MR.itemTable(0), sum = tbl.reduce((s, e) => s + e.w, 0);
    $('odds').innerHTML = tbl.map(e => {
      const it = MR.ITEMS[e.id], p = e.w / sum * 100;
      return '<div class="odd"><span class="on" style="--ic:' + it.color + '">' + esc(it.name) + '</span><span class="bar"><i style="width:' + (p * 3).toFixed(1) + '%;background:' + it.color + '"></i></span><span class="pc">' + p.toFixed(0) + '%</span></div>';
    }).join('');
  }
  document.addEventListener('click', (e) => {
    const r = e.target.closest('[data-role]');
    if (r) { selRole = r.dataset.role; try { localStorage.setItem('moneyrun.role', selRole); } catch (er) { /* */ } renderLobby(); return; }
    const u = e.target.closest('[data-up]');
    if (u && !u.disabled) {
      if (MR.meta.buy(u.dataset.up)) { MR.gfx.sfx.init(); MR.gfx.sfx.item(); }
      renderLobby();
    }
  });
  U.start = function (spectate) {
    MR.gfx.sfx.init();
    $('lobby').classList.remove('show');
    $('results').classList.remove('show');
    $('hud').classList.remove('dim');
    $('feed').innerHTML = '';
    const seed = $('seed').value.trim();
    MR.startRound({ role: selRole, seed: seed === '' ? null : seed, spectate, attract: false });
    bannerT = 0; $('banner').classList.remove('show');
    MR.running = true; MR.paused = false;
    $('pause').classList.remove('show');
  };
  U.attract = function () {
    MR.startRound({ role: 'runner', spectate: true, attract: true });
    MR.running = true;
  };

  // ---------------------------------------------------------------- 결과
  U.showResults = function (r) {
    if (MR.G.attract) { U.attract(); return; }
    const el = $('results');
    const max = Math.max(1, ...r.ranking.map(x => x.cash));
    $('rtitle').textContent = r.humanWon ? '탈출 성공!' : r.winner ? r.winner + ' 탈출' : '시간 종료';
    $('rsub').textContent = '시드 ' + r.seed + ' · ' + r.mut + ' · ' + Math.round(r.time) + '초';
    $('rrank').innerHTML = r.ranking.map((x, i) =>
      '<div class="rr' + (x.isHuman ? ' me' : '') + '"><span class="rn">' + (i + 1) + '. ' + esc(x.name) + ' <small>' + esc(x.role) + '</small></span>' +
      '<span class="rb"><i style="width:' + (x.cash / max * 100).toFixed(1) + '%;background:' + x.color + '"></i></span>' +
      '<span class="rv">' + MR.won(x.cash) + '</span></div>').join('');
    const s = r.stats, me = r.ranking.find(x => x.isHuman);
    const hl = [
      ['내 수입', MR.won(r.earned)], ['퍼펙트 회피', me.stats.perfect], ['내가 때린 횟수', me.stats.hits], ['KO', s.ko],
      ['체포', s.arrests], ['호송차 털기', s.vansBusted], ['공중 투하', s.airdrops], ['이벤트', s.events.length],
    ];
    $('rstats').innerHTML = hl.map(([k, v]) => '<div><small>' + esc(k) + '</small><b>' + esc(v) + '</b></div>').join('');
    $('rbank').textContent = MR.G.spectate ? '관전 모드 — 조직 자금에 반영되지 않음' : '조직 자금 +' + MR.won(Math.max(0, r.earned)) + ' → ' + MR.won(MR.meta.data.bank);
    el.classList.add('show');
    $('hud').classList.add('dim');
  };

  // ---------------------------------------------------------------- 일시정지 / 도움말 / 디버그
  U.togglePause = function () {
    if (MR.G.attract || MR.G.phase === 'end') return;
    MR.paused = !MR.paused;
    $('pause').classList.toggle('show', MR.paused);
  };
  U.toggleHelp = function () { $('help').classList.toggle('show'); };
  U.toggleDebug = function () { $('debug').classList.toggle('show'); };
  U.fatal = function (err) {
    $('pause').classList.add('show');
    $('pause').querySelector('h2').textContent = '오류로 멈춤';
    $('pause').querySelector('p').textContent = err.message + ' — F3 로그를 확인하고 로비로 돌아가세요.';
  };

  // ---------------------------------------------------------------- 매 프레임 HUD
  let slow = 0;
  const mm = { ctx: null, bg: null };
  U.frame = function (dt) {
    const G = MR.G;
    if (bannerT > 0) { bannerT -= dt; if (bannerT <= 0) $('banner').classList.remove('show'); }
    slow -= dt;
    const h = G.human;
    // 타이머 / 상태
    const left = Math.max(0, MR.CFG.ROUND_TIME - G.t);
    $('timer').textContent = Math.floor(left / 60) + ':' + String(Math.floor(left % 60)).padStart(2, '0');
    $('timer').classList.toggle('low', left < 30);
    $('hint').classList.toggle('gone', G.t > 25);
    if (slow <= 0) {
      slow = 0.1;
      renderTop(G); renderScores(G); renderSlots(h); renderPrompt(G, h);
      if ($('debug').classList.contains('show')) $('dlog').textContent = MR.log.buf.slice(-45).join('\n');
    }
    renderMinimap(G);
    renderIndicators(G);
    // 효과
    const chased = h.bag && h.bag.real && G.revealed;
    $('vig').style.opacity = chased ? (0.35 + Math.sin(G.t * 6) * 0.15).toFixed(2) : (G.blackoutT > 0 ? 0.6 : 0);
    $('vig').classList.toggle('black', G.blackoutT > 0);
    const ar = $('arrest');
    const need = MR.CFG.ARREST_TIME * (1 + 0.25 * (G.spectate ? 0 : MR.meta.lv('lawyer')));
    ar.style.opacity = h.arrest > 0.02 ? 1 : 0;
    ar.firstChild.style.width = (Math.min(1, h.arrest / need) * 100).toFixed(0) + '%';
    const ch = $('channel');
    const chNeed = MR.CFG.ESCAPE_CHANNEL;
    ch.style.opacity = h.escapeT > 0 ? 1 : 0;
    ch.style.setProperty('--p', (h.escapeT / chNeed * 100).toFixed(0));
  };
  function renderTop(G) {
    let phase = '', sub = '';
    if (G.phase === 'intro') phase = '준비';
    else if (G.phase === 'search') {
      phase = G.vaultReady ? '금고로!' : '1막 · 협동 수색';
      sub = '키카드 ' + '<b class="kc">' + '■'.repeat(G.keycards) + '<i>' + '■'.repeat(Math.max(0, MR.CFG.KEYCARDS - G.keycards)) + '</i></b>';
    } else if (G.phase === 'bags') {
      phase = G.revealed ? '3막 · 추격' : '2막 · 눈치 게임 ' + Math.max(0, Math.ceil(MR.CFG.REVEAL_DELAY - (G.t - G.bagsT))) + '초';
      sub = (G.revealed ? '<span class="stars">' + '★'.repeat(G.heat) + '<i>' + '★'.repeat(5 - G.heat) + '</i></span> ' : '') +
        (G.real ? '가방 ' + MR.won(G.real.value) : '') + (G.exit ? ' · 출구 ' + esc(G.exit.name) + (G.t < G.exitOpenT ? ' <b class="kc">개방까지 ' + Math.ceil(G.exitOpenT - G.t) + '초</b>' : '') : ' · 출구: 정체 공개 때 결정');
    } else phase = '종료';
    $('phase').innerHTML = esc(phase);
    $('phasesub').innerHTML = sub;
    $('chips').innerHTML = '<span>' + esc(G.mut.name) + '</span><span>시드 ' + G.seed + '</span>' + (G.spectate ? '<span class="sp">관전</span>' : '');
  }
  function renderScores(G) {
    const bc = G.beacon;
    $('scores').innerHTML = G.agents.slice().sort((a, b) => b.cash - a.cash).map(a => {
      let tag = '';
      if (a.bag) {
        const known = a === G.human ? (a.bag.real ? '진짜' : '가짜') : (bc && bc.live && bc.ent === a ? 'WANTED' : '가방?');
        tag = '<em class="' + (known === 'WANTED' || known === '진짜' ? 'w' : '') + '">' + known + '</em>';
      }
      if (a.vehicle) tag += '<em class="v">' + (a.vehicle.kind === 'heli' ? '헬기' : '차') + '</em>';
      return '<div class="sc' + (a === G.human ? ' me' : '') + '"><i style="background:' + a.color + '"></i><span class="n">' + esc(a.name) +
        '</span>' + tag + '<span class="c">' + MR.won(a.cash) + '</span></div>';
    }).join('');
  }
  function renderSlots(h) {
    for (let s = 0; s < 2; s++) { const el = $('slot' + s); if (!el.dataset.lock) paintSlot(el, h.items[s], s); }
    const cd = (el, t, max, label) => {
      el.style.setProperty('--p', max ? ((1 - t / max) * 100).toFixed(0) : 100);
      el.classList.toggle('ready', t <= 0);
      el.querySelector('.nm').textContent = label;
    };
    const role = MR.ROLES[h.role];
    const ab = { hacker: '스캔', runner: '대시', bruiser: '돌진', trickster: '변장' }[h.role];
    cd($('abil'), h.abilityCd, role.cd, ab);
    cd($('dodge'), h.dodgeCd, h.role === 'runner' ? 1.5 : MR.CFG.DODGE_CD, h.vehicle ? '브레이크' : '구르기');
    $('abil').style.setProperty('--ic', role.color);
  }
  function renderPrompt(G, h) {
    let t = '';
    if (h.stun > 0) t = '기절!';
    else if (h.vehicle) t = h.vehicle.kind === 'heli' ? (h.vehicle.alt > 1 ? '헬기 연료 ' + h.vehicle.fuel.toFixed(1) + '초 · E 착륙' : 'E 내리기 · 이륙 중') : 'E 내리기 · 차 내구도 ' + Math.max(0, Math.round(h.vehicle.hp));
    else {
      const v = G.cars.find(c => !c.dead && !c.police && !c.driver && MR.dist(c.pos, h.pos) < 3.6);
      if (v) t = 'E ' + (v.kind === 'heli' ? '헬기' : '차') + ' 탑승';
      const s = G.phase === 'search' && G.safes.find(x => !x.opened && MR.dist(x.pos, h.pos) < 1.9);
      if (s) t = '금고 해제 중 ' + Math.floor(s.progress * 100) + '%' + (s.coop ? ' (협동 x2)' : '');
      if (h.bag && !h.bag.real && G.phase === 'bags') t = (t ? t + ' · ' : '') + 'G 가짜 가방 버리기';
      if (h.bag && h.bag.real && G.exit && MR.dist(h.pos, G.exit) < MR.CFG.EXIT_RADIUS) t = '탈출 중… 맞거나 기절하면 처음부터';
    }
    if (G.spectate) t = 'AI가 "나"를 조종하는 관전 모드';
    $('prompt').textContent = t;
    $('prompt').style.opacity = t ? 1 : 0;
  }

  // ---------------------------------------------------------------- 미니맵
  function renderMinimap(G) {
    const cv = $('mini');
    if (!mm.ctx || mm.world !== G.world) {
      mm.ctx = cv.getContext('2d'); mm.world = G.world;
      const bg = document.createElement('canvas'); bg.width = bg.height = 200;
      const g = bg.getContext('2d');
      g.drawImage(G.world.groundCanvas, 0, 0, 200, 200);
      g.fillStyle = 'rgba(30,34,40,0.9)';
      const s = 200 / (2 * MR.CFG.MAP);
      for (const b of G.world.boxes) if (!b.tree) g.fillRect((b.x0 + MR.CFG.MAP) * s, (b.z0 + MR.CFG.MAP) * s, (b.x1 - b.x0) * s, (b.z1 - b.z0) * s);
      const sp = G.world.specials;
      const label = (p, txt, col) => { g.fillStyle = col; g.font = 'bold 10px sans-serif'; g.textAlign = 'center'; g.fillText(txt, (p.x + MR.CFG.MAP) * s, (p.z + MR.CFG.MAP) * s); };
      label(sp.bank, '은행', '#ffd23f'); label(sp.police, '경찰서', '#7fb2ff'); label(sp.hideout, '은신처', '#ff9a3c');
      if (sp.helipad) label(sp.helipad, 'H', '#ffffff');
      mm.bg = bg;
    }
    const g = mm.ctx, s = 200 / (2 * MR.CFG.MAP), P = (p) => [(p.x + MR.CFG.MAP) * s, (p.z + MR.CFG.MAP) * s];
    g.drawImage(mm.bg, 0, 0);
    const dot = (p, r, col, ring) => { const [x, y] = P(p); g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = col; g.fill(); if (ring) { g.lineWidth = 2; g.strokeStyle = ring; g.stroke(); } };
    if (G.phase === 'search') for (const sf of G.safes) if (!sf.opened) dot(sf.pos, 3, sf.scanned && sf.content.type === 'keycard' ? '#ffd23f' : '#c0c6cc');
    for (const b of G.boxes) if (b.alive) dot(b.pos, b.gold ? 4 : 2, b.gold ? '#ffd23f' : '#ff3d7f');
    if (G.exit) { dot(G.exit, 6 + Math.sin(G.t * 5), 'rgba(46,204,113,0.5)', '#2ecc71'); }
    for (const v of G.cars) if (!v.dead) dot(v.pos, 2.5, v.police ? '#4f7bff' : v.kind === 'heli' ? '#9fd' : '#ddd');
    for (const c of G.cops) dot(c.pos, 2.2, '#4f7bff');
    for (const hn of G.hunters) dot(hn.pos, 2.6, '#ff9a3c');
    for (const v of G.vans) dot(v.pos, 4, '#ffffff', '#4f7bff');
    for (const a of G.airdrops) dot(a.pos, 5, '#ffd23f', '#fff');
    for (const m of G.markers) dot(m, 4, 'rgba(255,210,63,0.6)');
    for (const b of G.bags) if (b.state === 'loose' && !(G.revealed && b === G.real)) dot(b.pos, 3, '#8e5a2b', '#ffd23f');
    for (const a of G.agents) dot(a.vehicle ? a.vehicle.pos : a.pos, a === G.human ? 4.5 : 3.5, a.color, a === G.human ? '#fff' : null);
    if (G.beacon) dot(G.beacon, 5 + Math.sin(G.t * 8) * 1.5, G.beacon.live ? 'rgba(255,34,68,0.8)' : 'rgba(255,34,68,0.3)', '#fff');
  }

  // ---------------------------------------------------------------- 화면 밖 표시
  const ind = {};
  function indicator(key, p, color, label, show) {
    let el = ind[key];
    if (!el) { el = ind[key] = document.createElement('div'); el.className = 'ind'; $('inds').appendChild(el); }
    if (!show) { el.style.display = 'none'; return; }
    const w = innerWidth, h = innerHeight, sp = MR.gfx.toScreen(p.x, 1, p.z);
    const m = 46;
    const on = !sp.behind && sp.x > m && sp.x < w - m && sp.y > m && sp.y < h - m;
    if (on) { el.style.display = 'none'; return; }
    let dx = sp.x - w / 2, dy = sp.y - h / 2;
    if (sp.behind) { dx = -dx; dy = -dy; }
    const k = Math.min((w / 2 - m) / Math.abs(dx || 1e-3), (h / 2 - m) / Math.abs(dy || 1e-3));
    const x = w / 2 + dx * k, y = h / 2 + dy * k, ang = Math.atan2(dy, dx);
    el.style.display = 'block';
    el.style.transform = 'translate(' + (x - 22).toFixed(0) + 'px,' + (y - 22).toFixed(0) + 'px)';
    el.style.setProperty('--c', color);
    el.innerHTML = '<i style="transform:rotate(' + ang.toFixed(2) + 'rad)"></i><span>' + esc(label) + ' ' + Math.round(MR.dist(p, MR.G.focus.pos)) + 'm</span>';
  }
  function renderIndicators(G) {
    indicator('exit', G.exit || { x: 0, z: 0 }, '#2ecc71', '출구', !!G.exit && G.phase === 'bags');
    indicator('bag', G.beacon || { x: 0, z: 0 }, '#ff2244', G.beacon && G.beacon.live ? '가방' : '마지막 위치', !!G.beacon && !(G.human.bag && G.human.bag.real));
    const mk = G.airdrops[0] ? G.airdrops[0].pos : G.markers[0];
    indicator('drop', mk || { x: 0, z: 0 }, '#ffd23f', G.airdrops[0] ? '공수' : '이벤트', !!mk);
    indicator('vault', MR.G.world.specials.bank, '#ffd23f', '금고', G.phase === 'search' && G.vaultReady);
  }

  // ---------------------------------------------------------------- 터치 조작
  U.initTouch = function () {
    const coarse = matchMedia('(pointer: coarse)').matches;
    $('touch').classList.toggle('show', coarse);
    const stick = $('stick'), knob = stick.querySelector('i');
    let id = null, cx = 0, cy = 0;
    stick.addEventListener('pointerdown', (e) => { id = e.pointerId; const r = stick.getBoundingClientRect(); cx = r.left + r.width / 2; cy = r.top + r.height / 2; stick.setPointerCapture(id); move(e); });
    const move = (e) => {
      if (e.pointerId !== id) return;
      let dx = (e.clientX - cx) / 50, dy = (e.clientY - cy) / 50;
      const l = Math.hypot(dx, dy); if (l > 1) { dx /= l; dy /= l; }
      MR.virtual.mx = dx; MR.virtual.mz = dy;
      knob.style.transform = 'translate(' + (dx * 40) + 'px,' + (dy * 40) + 'px)';
    };
    stick.addEventListener('pointermove', move);
    const end = (e) => { if (e.pointerId !== id) return; id = null; MR.virtual.mx = MR.virtual.mz = 0; knob.style.transform = ''; };
    stick.addEventListener('pointerup', end); stick.addEventListener('pointercancel', end);
    for (const b of document.querySelectorAll('[data-key]')) {
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); MR.input.pressed[b.dataset.key] = true; MR.input.keys[b.dataset.key] = true; });
      b.addEventListener('pointerup', () => { MR.input.keys[b.dataset.key] = false; });
    }
  };
})(window.MR = window.MR || {});
