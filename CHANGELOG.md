# CHANGELOG

## v0.1.0 — 2026-12-20 — 최초 프로토타입
**추가**
- `docs/GAME_DESIGN.md`: 컨셉 5종(A~E), "NPC에게 뺏기면?" 해법(압수→호송→재투하 / 의적 배달), 구현 규칙, 밸런싱 기록
- `index.html`: 로비(역할 선택, 조직 업그레이드, 아이템 확률표, 시드 입력), HUD, 결과 화면, 일시정지/도움말/디버그 로그(F3), 터치 조작
- `js/core.js`: 설정값(`MR.CFG`), 시드 RNG(mulberry32), 구조화 로그(`[STAGE] [t=..s] key=value`, 레벨 조절), 성장 데이터(localStorage)
- `js/world.js`: 시드 기반 도시 생성(은행·경찰서·헌터 은신처·헬기장·공원), 원-AABB 충돌, 2.5m 내비 그리드 + A* + 시야 스무딩
- `js/gfx.js`: 로우폴리 캐릭터/차량/헬기/호송차, InstancedMesh 파티클(돈다발·폭죽), 떠오르는 글자, WebAudio 효과음
- `js/game.js`: 3막 라운드 흐름, 진짜1+가짜3 가방, 돈 조각 드랍/콤보, KO, 퍼펙트 회피 슬로모, 경찰(체포·호송차·경찰차·출구 경비), 헌터(테이저·은신처), 공중 투하, 아이템 8종, 역할 능력 4종, 랜덤 이벤트 8종, 뮤테이터 7종, 봇 AI, `MR.sim()` 헤드리스 시뮬레이션
- `tests/smoke.js`: 여러 시드 전체 라운드 시뮬레이션 + 재현성 검사, `tests/screens.js`: 렌더 스크린샷

**밸런싱 (같은 버전 안에서 시뮬레이션 결과로 조정)**
- `game.js/openVault, reveal`: 출구 결정 시점을 금고 개방 → 정체 공개로 이동, 개방까지 10초(`CFG.EXIT_OPEN_DELAY`) — 공개 전 탈출 방지
- `game.js/updateEscape`: 탈출은 도보만 — 차로 출구 안에 주차해 2초 만에 끝나는 문제
- `game.js/reveal, updateCop`: 출구 경비 경찰 2명(경찰 파업 시 1명)
- `game.js/pathDir, botIntent`: 시야가 트이면 실시간 직선 추격 — 추격 봇이 4~6m 뒤에서 못 따라잡던 문제
- `game.js/hitEntity`: 경찰 펀치 기절 1.4→0.9초 + 1.5초 재기절 면역 — 출구 경비 무한 경직
- `core.js/CFG.BAG_WEIGHT_MIN` 0.80→0.76, `CFG.REVEAL_DELAY` 20→18, `CFG.SAFE_TIME` 3→5초 (속도/시간 파라미터 — 위험 관련 수치 변경으로 명시)
- 봇 성격값(반응·욕심·허세)을 `Math.random` → 시드 RNG로 변경 — 같은 시드면 같은 결과
