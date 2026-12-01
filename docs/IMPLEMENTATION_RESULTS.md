# 이슈 #18~#21 구현 결과

설계 선행 커밋: c0d49b2. 작업 브랜치: maintenance/issue-18-governance-pages.

## 구현

- 이슈 연결·spec 선행·리뷰를 독립된 필수 상태로 검증한다. 현재 메타데이터, head SHA와 요구사항 해시를 확인한다.
- 사람 승인 또는 별도 읽기 전용 Codex 리뷰를 인정하며 사람 변경 요청은 자동 통과하지 않는다. 검토 잡과 결과 게시 잡의 권한을 분리했다.
- 유지보수·문서 이슈의 코딩 에이전트 실행을 제외한다. 자동 기능 PR의 spec 링크를 테스트 SHA에 고정하고 dispatch에 PR 번호/SHA를 전달한다.
- 독립 리뷰에서 지적한 테스트 출처·초기 설계 실제 내용·초기 정책의 권한 경계를 보완했다. 최초 설치는 명시적 SHA에 한정한 읽기 전용 평가와 별도 인라인 결과 게시로 처리하며 설치 후 후보 브랜치 정책 실행을 거부한다.
- 네이티브 코드소유자 승인 1개와 소유자 User 계정만 PR로 main을 갱신하는 ruleset을 적용한다. 로컬 병합 컨트롤러가 실제 리뷰 artifact와 현재 메타데이터를 검증한다. 소유자 인증은 Actions에 저장하지 않는다.
- 상대 경로, Pages 하위 경로 E2E, main 검사 후 public 배포를 추가했다.
- JSON/Markdown 자동 증빙과 Unit/E2E 보고서를 보존한다. HTML 발표 자료와 최종 범위를 준비했다.

## 검증과 배포

로컬 환경: Node.js 24.23.0, Jest, Playwright Chromium.

- `npm ci`: 성공, 취약점 0건.
- `npm test -- --coverage --json --outputFile=unit-results.json`: 10 suites, 68 tests 통과(독립 리뷰와 병합 검증의 회귀 검사 포함).
- `TEST_PORT=3108 TEST_BASE_PATH=/ai-agent-workflow npm run test:e2e`: 14 tests 통과. 서비스·복구·저장·키보드·모바일·Pages 경로 경계 및 발표 슬라이드 이동을 포함한다.

원격 CI·독립 리뷰·실제 Pages 배포 결과는 완료 후 이 문서와 이슈에 기록한다. 이전 검토의 성공 결과로 이번 코드의 검증을 대신하지 않는다.

## 남은 사람의 작업

팀명·발표자·발표일은 미정이다. 실제 발표 수행 기록은 이슈 #21에서 완료해야 한다. 발표 자료 준비와 실제 발표 완료는 서로 다른 상태다.
