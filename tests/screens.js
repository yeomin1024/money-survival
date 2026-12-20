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
  await p.waitForTimeout(4000);
  await p.screenshot({ path: out + '/2_search.png' });
  // 금고 개방 직전까지 빠르게 진행
  await p.evaluate(() => { MR.running = false; MR.G.attract = true; MR.sim(56, 1 / 30); MR.G.attract = false; MR.running = true; });
  await p.waitForTimeout(2500);
  await p.screenshot({ path: out + '/3_vault.png' });
  await p.evaluate(() => { MR.running = false; MR.G.attract = true; MR.sim(22, 1 / 30); MR.G.attract = false; MR.running = true; MR.G.focus = MR.G.real.holder && MR.G.real.holder.kind === 'agent' ? MR.G.real.holder : MR.G.focus; });
  await p.waitForTimeout(2000);
  await p.screenshot({ path: out + '/4_chase.png' });
  await p.waitForTimeout(6000);
  await p.screenshot({ path: out + '/5_chase2.png' });
  const fps = await p.evaluate(() => MR.log.buf.filter(l => l.startsWith('[PERF]')).slice(-2));
  console.log('PERF', fps.join(' | '));
  console.log('errors', errs.length, errs.slice(0, 5));
  await b.close();
})();
