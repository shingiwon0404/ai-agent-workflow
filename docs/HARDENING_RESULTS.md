# 이슈 #10 보완 결과

작업: [GitHub 이슈 #10](https://github.com/shingiwon0404/ai-agent-workflow/issues/10)

브랜치: `maintenance/issue-10-hardening`

## 구현

| 검토에서 발견한 사항 | 보완 |
| --- | --- |
| docs/DEMO만 바꿔도 설계 검사 통과 | 설계 전용 Codex와 구현 Codex 분리, 실행별 spec·요구사항 해시·실행 ID 검사, 호스트의 별도 설계 커밋과 구현 중 spec 고정 |
| 실행 중 이슈 취소/변경, 닫힌 PR 재개 | 브랜치 게시·PR 게시·CI 시작 전 상태와 요구사항 재확인, 닫힌/병합된 PR 중단 |
| 손상 데이터의 경고 없는 복구·덮어쓰기 | 복구 상태 전달, 유효 항목 보존, 원본 백업 성공 후 저장, 백업 실패·읽기 차단 시 원본 유지 |
| 예외 경로 테스트 부족 | 실제 YAML 스크립트 모의 실행, 임시 Git 설계/구현·재시도·충돌·bundle 검증, 저장 오류·복구·모바일 E2E |
| 수동 PR의 이슈 누락 가능 | pull_request 이벤트의 Unit 잡에서 등록 이슈 연결 검사 |
| 문서의 미완료 표시 | PR #5 사람 승인·병합과 main CI 완료 상태 갱신, 최종 프로젝트/발표 증빙 체크리스트 준비 |

설계는 구현에 앞서 `6dfc11d` 커밋으로 기록했다. `docs/specs/issue-10.md`가 보완 작업의 기준이다. `.github/` 및 `automation/` 변경을 포함하므로 일반 기능 자동 에이전트가 아닌 유지보수 PR로 제출한다.

## 로컬 검증 — 2026-11-30

환경: Windows PowerShell, Node.js 26.13.1, Jest 29.7.0, Playwright 1.65.1, js-yaml 4.3.2.

- `npm ci`: package-lock으로 새 설치 성공, 의존성 감사 취약점 0건.
- `npm test -- --coverage`: 7 suites, **46 tests 통과**.
- `TEST_PORT=3108`에서 `npm run test:e2e`: Chromium **10 tests 통과**.
- YAML 구문 파싱 및 모든 inline GitHub 스크립트 컴파일 성공.
- `git diff --check`: 공백 오류 없음.

수집된 Unit 커버리지는 statements 92.41%, branches 86.27%, functions 100%, lines 94.59%다. DOM은 E2E로 검증하며 이 수치는 전체 앱/워크플로 커버리지와 동일하지 않다. 별도 프로세스로 검증한 검사 CLI 경로도 부모 Jest 커버리지에 합산되지 않는다.

## 원격 검증과 후속 작업

검토용 PR의 원격 CI는 GitHub에서 확인한다. 새 설계/구현 두 단계 Codex 전체 실행은 main 반영 이후 새 기능 이슈로 확인해야 한다. 이번 테스트는 유료 Codex 호출을 추가하지 않았다.

사람 리뷰와 main 병합은 남아 있다. 실제 팀 최종 프로젝트 적용 대상, 발표 자료·영상·발표일은 [발표 체크리스트](PRESENTATION.md)에 따라 확정한다. 실제 수행 전에는 완료로 표시하지 않는다.

설계 검사로 작성 순서·실행 식별·고정 spec은 검증하지만 내용의 업무 타당성은 사람 리뷰가 판단한다. GitHub API 확인과 게시 사이 상태 변경은 원자적 차단이 불가능하므로 마지막 확인 직후의 경쟁 가능성이 남는다.

## #23 실제 검증 — 2026-12-02

대상은 앱 기능을 병합하지 않은 PR #17(이슈 #16)이다. 이 PR은 검증 뒤 2026-12-04에 닫혔다. 아래는 관찰한 결과만 적는다.

| 항목 | 결과 |
| --- | --- |
| #16 재실행 | main `3bc0a5a`에서 Issue agent 실행 [46832871495](https://github.com/shingiwon0404/ai-agent-workflow/actions/runs/46832871495): 설계 → 구현 → 하니스 테스트 → PR #17 갱신(head `7aeeef3`, 커밋 5개) |
| CI | PR 이벤트 CI와 봇이 시작한 CI 모두 성공(PR 이벤트 CI는 소유자의 실행 승인 후) |
| 독립 리뷰 | [실행 46835241849](https://github.com/shingiwon0404/ai-agent-workflow/actions/runs/46835241849): 승인, 낮은 심각도 지적 1건(최종 spec의 "기존" 표현), 하니스 Unit 95·E2E 12 |
| 메타데이터 제거 | [PR #17](https://github.com/shingiwon0404/ai-agent-workflow/pull/17) 본문에서 `Closes #16` 삭제 → Issue linkage·Review gate·Spec first(필수 3개)가 "Link 1–10 registered issues..."로 실패, 병합 차단. 실패한 자동 리뷰 [실행 46835798936](https://github.com/shingiwon0404/ai-agent-workflow/actions/runs/46835798936)(PR #17 edited) |
| 메타데이터 복구 | 본문 복구 → 같은 head `7aeeef3`에서 세 검사 재성공, 검사 11/11 통과, 리뷰·하니스 잡은 기존 판정 재사용으로 건너뜀. 성공한 자동 리뷰 [실행 46835947336](https://github.com/shingiwon0404/ai-agent-workflow/actions/runs/46835947336)(PR #17 edited) |

PR #17은 검증 당시 열려 있었고 병합하지 않았다. 소유자 승인도 요청하지 않았다. 이후 2026-12-04에 병합 없이 닫았고 `ai/issue-16` 브랜치는 삭제했다. 병합 제한 ruleset과 자동 리뷰 문구의 정합화(#33에서 처리), 봇이 시작한 CI 완료 후 자동 리뷰가 깨어나지 않는 문제는 별도 작업으로 남아 있다.
