// VERSION: v0.2.0 — 건물 털이 / 경보 / 추격 / 넓은 맵 전경 시점으로 교체
// 렌더 확인용 스크린샷: 로비 → 관전 모드 게임 진행 중 여러 시점
// 실행: node tests/screens.js [출력폴더]
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const out = process.argv[2] || path.resolve(__dirname, 'shots');
  require('fs').mkdirSync(out, { recursive: true });
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 1280, height: 760 }, deviceScaleFactor: 1 });
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto('file://' + path.resolve(__dirname, '../index.html'));
  await p.waitForTimeout(2500);
  await p.screenshot({ path: out + '/1_lobby.png' });
  await p.evaluate(() => { document.getElementById('seed').value = '1308'; MR.ui.start(true); });
  await p.waitForTimeout(5000);
  await p.screenshot({ path: out + '/2_heist.png' });
  // 털이 중반: 레이저 미션 쪽에 있는 사람을 비춤
  await p.evaluate(() => {
    MR.running = false; MR.G.attract = true; MR.sim(10, 1 / 30); MR.G.attract = false; MR.running = true;
    const G = MR.G, lz = G.missions.find(m => m.type === 'laser' && !m.done);
    if (lz) { G.cine = { x: lz.room.doorX, z: lz.room.doorZ - lz.room.side * 7, t: 3, zoom: 0.8 }; }
  });
  await p.waitForTimeout(1500);
  await p.screenshot({ path: out + '/3_laser.png' });
  // 경보 순간까지 진행
  await p.evaluate(() => {
    MR.running = false; MR.G.attract = true;
    for (let k = 0; k < 400 && !MR.G.revealed; k++) MR.sim(0.25, 1 / 30);
    MR.G.attract = false; MR.running = true;
    const h = MR.G.real.holder; if (h && h.kind === 'agent') MR.G.focus = h;
  });
  await p.waitForTimeout(1200);
  await p.screenshot({ path: out + '/4_alert.png' });
  await p.waitForTimeout(7000);
  await p.screenshot({ path: out + '/5_chase.png' });
  // 맵 전경 (높이 줌)
  await p.evaluate(() => { MR.G.scene.fog = null; MR.G.cine = { x: 0, z: 0, t: 30, zoom: 11 }; }); // 전경 확인용: 안개 끔
  await p.waitForTimeout(3000);
  await p.screenshot({ path: out + '/6_wide.png' });
  const fps = await p.evaluate(() => MR.log.buf.filter(l => l.startsWith('[PERF]')).slice(-2));
  console.log('PERF', fps.join(' | '));
  console.log('errors', errs.length, errs.slice(0, 5));
  await b.close();
})();
