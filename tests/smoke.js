// VERSION: v0.2.0 — 털이 단계 지표(열린 방, 경보 사유, 레이저 감전, 가짜 줍기) 출력
// 헤드리스 스모크 테스트: 페이지 로드 → 여러 시드로 전체 라운드를 고정 dt 시뮬레이션 → 오류/결과 보고
// 실행: node tests/smoke.js [라운드수]
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const rounds = Number(process.argv[2] || 4);
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 760 } });
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto('file://' + path.resolve(__dirname, '../index.html'));
  await page.waitForTimeout(800);
  const results = [];
  for (let i = 0; i < rounds; i++) {
    const seed = 1000 + i * 77;
    const t0 = Date.now();
    const r = await page.evaluate((seed) => {
      MR.running = false;               // 렌더 루프 정지, 로직만
      MR.log.setLevel('WARN');
      MR.startRound({ seed, spectate: true, role: ['hacker', 'runner', 'bruiser', 'trickster'][seed % 4] });
      MR.G.attract = true;              // UI 배너 억제
      return MR.sim(MR.CFG.ROUND_TIME + 5, 1 / 30);
    }, seed);
    r.ms = Date.now() - t0;
    r.seed = seed;
    results.push(r);
    console.log(JSON.stringify({ seed, t: r.t, phases: r.phaseTimes, reveal: r.revealT, phase: r.phase, winner: r.winner, rooms: r.roomsOpened, alert: r.alertReason, bag: r.bag, cops: r.cops, hunters: r.hunters,
      hits: r.stats.hits, ko: r.stats.ko, arrests: r.stats.arrests, vans: r.stats.vansBusted, airdrops: r.stats.airdrops, perfect: r.stats.perfect, zaps: r.stats.zaps, fakePicks: r.stats.fakePicks, pickups: r.stats.bagPickups,
      events: r.stats.events.join('/'), cash: r.cash.join(' '), sim_ms: r.ms }));
  }
  // 재현성: 같은 시드를 다시 돌려 결과가 같은지 확인
  const again = await page.evaluate((seed) => {
    MR.startRound({ seed, spectate: true, role: ['hacker', 'runner', 'bruiser', 'trickster'][seed % 4] });
    MR.G.attract = true;
    return MR.sim(MR.CFG.ROUND_TIME + 5, 1 / 30);
  }, results[0].seed);
  const same = again.t === results[0].t && again.winner === results[0].winner && again.stats.hits === results[0].stats.hits;
  console.log(`DETERMINISM seed=${results[0].seed} first=(${results[0].t}s,${results[0].winner},hits=${results[0].stats.hits}) again=(${again.t}s,${again.winner},hits=${again.stats.hits}) same=${same}`);
  if (!same) errors.push('determinism mismatch');
  const counts = await page.evaluate(() => MR.log.counts);
  console.log('LOG_COUNTS', JSON.stringify(counts));
  const ended = results.filter(r => r.phase === 'end').length;
  const escapes = results.filter(r => r.winner).length;
  console.log(`SUMMARY rounds=${rounds} ended=${ended} escapes=${escapes} errors=${errors.length}`);
  errors.slice(0, 10).forEach(e => console.log('ERR', e));
  await browser.close();
  process.exit(errors.length || ended !== rounds ? 1 : 0);
})().catch(e => { console.error('[TEST] fatal', e); process.exit(2); });
