# 머니 런 (Money Run)

돈가방 추격 + 배신 파티 게임의 3D 프로토타입 (v0.2.0). 은행 건물 안에서 미션을 함께 풀어 방을 열고, 진짜 하나·가짜 셋인 가방 중 진짜를 몰래 들고 720m 도시의 출구로 탈출합니다. 빌드 없이 `index.html`을 브라우저로 열면 바로 실행됩니다 (Three.js는 `vendor/`에 포함).

- 기획서: [`docs/GAME_DESIGN.md`](docs/GAME_DESIGN.md) — 컨셉 5종, NPC에게 뺏겼을 때 재분배 규칙, 구현 규칙, 밸런싱 기록
- 변경 이력: [`CHANGELOG.md`](CHANGELOG.md)

## 실행
```bash
python3 -m http.server 8000   # 또는 index.html 직접 열기
```

## 조작
WASD 이동 · J/클릭 펀치 · Space 구르기(무적, 타이밍 맞추면 퍼펙트) · E 차/헬기 · F 역할 능력 · 1/2 아이템 · G 가방 버리기 · H 도움말 · Esc 일시정지 · F3 로그

## 테스트
```bash
node tests/smoke.js 8      # 8개 시드 전체 라운드 헤드리스 시뮬레이션 + 재현성 검사
node tests/screens.js out  # 로비/털이/레이저/경보/추격/전경 스크린샷
```

## 로그
모든 단계가 `[STAGE] [t=12.34s] key=value` 형식으로 콘솔과 F3 패널에 남습니다.
`WORLD`(맵 생성) · `ROUND`/`PHASE`(흐름) · `MISSION`(방 미션 완료·레이저 감전·문 개방) · `ITEM`/`ABILITY` · `BAG`(줍기·KO·경보; 경보 전 진위는 DEBUG에만) · `COMBAT`(타격·KO 누적) · `NPC`(체포·호송차·헌터) · `EVENT` · `ESCAPE` · `PERF`(10초마다 fps, A* 호출 수).
레벨은 F3 패널에서 DEBUG/INFO/WARN 전환.

연구/오락용 프로토타입입니다.
