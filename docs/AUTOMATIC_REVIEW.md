# 자동 PR 리뷰 운영

같은 저장소의 열린 PR을 기본 브랜치 코드로 검사한다. PR 생성·수정·새 커밋·draft 변경, CI 완료와 연결 이슈 변경을 감지한다. 30분 간격의 기본 브랜치 점검과 수동 dispatch도 제공한다. 외부 fork는 자동 유료 리뷰 대상에 포함하지 않는다.

> **도입 이력:** 리뷰 코드·하니스·재사용 워크플로는 1단계(#18 / PR #25)에서 비활성 상태로 먼저 설치했고, 2단계(#26)가 트리거 워크플로(`pr-review.yml`)와 Issue agent의 `release_review` 교체로 활성화했다. 1단계 병합 경위는 `docs/TASKS.md`에 기록돼 있고, 이후 모든 PR은 아래 절차를 예외 없이 따른다.

## 검사와 권한

- 열린 작업 이슈, 현재 요구사항 해시, Goal/인수조건/설계/Unit·E2E 계획과 실제 선행 설계 커밋을 검증한다. 이전 설계 버전도 리뷰 데이터에 제공하며 업무 타당성은 독립 리뷰어와 소유자가 판단한다.
- 리뷰 판정의 테스트 증거는 PR CI artifact가 아니라 리뷰 실행 안의 격리된 신뢰 하니스(`automation/test-harness.sh`)에서 만든다. 하니스 스크립트·Jest/Playwright 설정·증거 판정 코드는 기본 브랜치에서 가져오고, 후보 의존성은 후보의 package 파일·`.npmrc`를 쓰므로 비특권 `harness` 사용자가 `--ignore-scripts`로 설치한 뒤 root 소유 읽기 전용으로 고정하고, 후보 코드는 환경변수를 비운 `harness` 사용자로만 실행한다. 이 잡은 읽기 토큰만 받고 secret과 캐시를 쓰지 않는다. 보고서는 후보 사용자가 쓸 수 없는 러너 디렉터리로 stdout을 받아 정확히 하나의 JSON일 때만 인정한다.
- 하니스는 현재 main tip을 포함한 정확한 HEAD 트리만 테스트하고 증거에 head/base SHA를 기록한다. main이 앞서 있으면 브랜치 업데이트 전까지 리뷰하지 않는다. main의 기존 테스트 목록을 기준선으로 실행해, 기존 Unit/E2E 케이스가 모두 실행·통과해야 한다. 기존 테스트 제거·이름 변경이나 package.json/package-lock.json 변경은 현재 HEAD를 검토한 소유자의 사람 승인이 필요하다. Jest Circus의 numPassingAsserts 값에는 의존하지 않으며 assertion 내용은 독립 리뷰가 검토한다.
- 쓰기 권한의 검사·게시 잡은 기본 브랜치만 체크아웃한다. 별도 Codex 잡은 하니스 테스트가 통과한 뒤 inert diff/spec 데이터와 읽기 권한만 받는다. 소유자 Git 인증은 Actions에 저장하지 않는다.
- review identity는 PR 번호·HEAD·현재 main tip·본문·요구사항 해시로 만든다. main에 push되면 모든 열린 PR을 다시 평가한다. 다른 identity로 기록된 성공 상태는 이후 검사 전에 먼저 pending으로 무효화하고, 검사·게시 중 오류가 나면 Review gate를 failure로 남긴다. 판정 게시 전에 PR 본문·SHA/base·열린 이슈·요구사항·하니스 증거와 변경 요청을 다시 확인한다.
- 변경 없는 상태 검사는 재기록하지 않는다. 승인·거부 캐시는 원본 입력/판정 artifact를 다운로드해 현재 identity와 검증하며, 없거나 14일 보존 기간이 지나 만료되면 하니스 테스트와 리뷰를 새로 실행한다. 거부 판정은 소유자 승인으로 덮지 않는다. 명시적 force 재시도는 유효한 동일 판정을 다시 검토할 때 사용한다.
- E2E 하니스에서 테스트를 수집하고 보고서를 쓰는 Playwright 프로세스는 러너 사용자로 실행하며 main의 설정·E2E 테스트·Playwright만 불러온다. 후보 앱은 별도 `harness` 사용자 서버 프로세스로 띄워 HTTP와 브라우저로만 검사하므로 보고 프로세스에 쓰거나 신호를 보낼 수 없다. 후보가 새로 추가한 E2E 케이스는 공식 CI와 독립 리뷰로 확인한다. Unit 테스트는 본질적으로 후보 모듈을 같은 프로세스에서 불러오므로, 결과를 스스로 위조하는 코드에 대한 방어는 고정 diff의 독립 리뷰가 맡는다.
- 공식 CI는 기본 브랜치 정의의 `ci.yml` 워크플로 중 현재 HEAD의 최신 실행이어야 하고, 같은 실행 안에서 `Unit tests`·`E2E tests` 잡이 모두 성공해야 한다. 그 실행의 보고서가 남아 있으면 내용까지 확인한다. `ci.yml` 변경은 현재 HEAD를 검토한 소유자 승인이 필요하다.
- 공식 CI의 최신 실행도 현재 HEAD에서 완료·성공해야 한다. 승인 대기(`action_required`)와 진행 중은 Review gate pending, 실제 실패·취소·시간 초과는 failure다. 하니스·AI 리뷰와 판정 게시 전에 동일한 공통 정책으로 재확인한다. GitHub 이벤트가 봇 실행의 후속 리뷰를 시작하지 않는 경우를 보완하기 위해 `wake_review`·`release_wake`가 기존 dispatch 대응을 유지하면서 최신 공식 PR/dispatch CI까지 기다린 후 main의 리뷰를 dispatch한다. ID·시도 번호·상태를 연속 확인하고 게시 직전에도 재검증한다. 40분 시간 제한 이후에는 30분 정기 점검이 복구한다. 자세한 승인·재실행 동작과 main 반영 후 관찰 범위는 아래 #41 절을 따른다.
- 캐시 판정은 상태의 run이 기본 브랜치 정의로 실행된 리뷰 워크플로(`pr-review.yml`, `issue-agent.yml`; push·dispatch는 main에서만, `pull_request` 이벤트 제외)일 때만 쓴다. 그 run의 판정 artifact와 함께 같은 run의 하니스 증거를 내려받아 현재 head/base로 다시 검증한다.
- PR CI의 `Review harness smoke` 잡은 하니스 자체 회귀 확인용이다.

## CI 실행 승인과 재실행 (#41)

`automation/ci-policy.cjs`의 공통 정책으로 리뷰 준비·판정 게시·자동 깨우기가 동일한 브랜치와 HEAD의 최신 공식 `ci.yml`을 확인한다. GitHub가 봇 PR의 CI를 `completed / action_required`로 표시하더라도 Review gate는 `pending`이며 `CI execution approval required. Approve the latest CI run.`으로 안내한다. 이때 하니스와 AI 리뷰는 시작하지 않는다. queued/in-progress도 pending이며, 실패·취소·시간 초과 등 성공하지 못한 최종 결과는 failure다.

승인이 필요하면 최신 CI 실행에서 GitHub가 제공하는 승인 안내를 따른다. 실행이 이미 종료되었다면 승인 후 재실행한다. 재실행은 같은 run ID에 `run_attempt`가 증가하므로 깨우기는 실행 ID뿐 아니라 시도 번호·상태·결론까지 두 번 연속 확인한다. 기존 봇 dispatch의 시간·브랜치·SHA 대응과 겹친 dispatch 대기를 유지하며, 더 최신 PR CI가 승인 대기라면 이전 dispatch 성공만으로 리뷰를 시작하지 않는다. 리뷰를 시작하기 직전에도 최신 CI를 다시 확인한다.

최신 CI가 끝나면 깨우기가 main의 리뷰를 자동 dispatch한다. 실제 실패도 리뷰를 깨워 failure를 기록한다. 40분 대기 한도를 넘으면 기존 CI 완료 이벤트와 30분 정기 점검이 현재 상태를 다시 평가하므로 장시간 승인 대기 후에도 복구할 수 있다. 판정 게시 중 새 CI가 승인 대기·진행 중으로 바뀌면 다른 검증이 통과한 경우 Gate를 pending으로 남기며 성공 판정을 게시하지 않는다. 하니스 실패·변경 요청·메타데이터 오류 등은 계속 failure다.

로컬 회귀 테스트는 승인 대기·같은 ID 재실행·최신 CI 선택·게시 직전 재확인을 검증한다. #41 변경을 main에 반영한 이후 실제 GitHub 승인·재실행의 자동 복구 관찰은 별도로 기록해야 한다.

독립 리뷰에서 지적한 게시 시점의 경쟁 조건도 보완했다. CI 보고서 다운로드·검증 후 최신 실행과 시도 번호·상태를 다시 읽으며, 검증 중 바뀌었으면 pending으로 새 증거 검증을 기다린다. 판정 게시는 다른 비동기 검증 조건을 확인한 뒤 마지막으로 이 공통 CI 검사를 수행한다. 깨우기도 최종 확인에서 겹친 dispatch 전체를 다시 조회하므로 최신 공식 CI가 같더라도 이전 dispatch의 재실행을 놓치지 않는다. 마지막 GitHub 조회와 상태 게시/dispatch는 원자적으로 묶을 수 없어 API 사이의 극히 짧은 경쟁 가능성은 남으며, 새 CI 이벤트·정기 점검과 게시 시점 검증이 상태를 다시 확인한다.

캐시된 승인도 예외로 두지 않는다. 원본 판정·하니스 artifact를 검증한 뒤 CI를 다시 확인하고 성공할 때만 캐시 판정을 복원한다. 새 리뷰도 tooling/cache/diff 조회가 끝난 뒤 CI를 재확인하고 하니스·AI 실행을 활성화한다. 이 경로에서 CI가 승인 대기나 재실행 중으로 바뀌면 Gate는 pending이다.

성공 Gate의 중복 상태 조회도 CI 확인 전에 수행한다. 이 마지막 상태 조회 중 CI가 바뀌었으면 최종 CI 검사 결과로 Gate를 pending/failure로 바꾸고, 새 승인 댓글을 게시하지 않는다.

## 병합

Unit tests, E2E tests, Issue linkage, Spec first, Review gate와 네이티브 CODEOWNERS 승인 1개가 필수다. main에는 별도의 업데이트 제한("Restrict updates")이 없다. 소유자가 2026-12-02에 해제했고, 2026-12-03 Settings에서 ruleset에 켜진 규칙이 없음을 확인했다. 승인 경계는 필수 검사 5개와 네이티브 CODEOWNERS 승인 1개이며, 병합은 소유자가 직접 한다. 공유 Actions 봇 상태만으로 소유자 승인을 대신할 수 없다. 병합 이력은 `Evidence report` 워크플로가 만드는 보고서(artifact)로 확인할 수 있다([최종 프로젝트](FINAL_PROJECT.md)).

수동 유지보수는 `agent:manual` 라벨 또는 `Agent: manual` 본문으로 코딩 에이전트 실행을 제외한다. 설계부터 커밋하고 Issue agent를 main에서 release_branch/expected_sha/issue_number로 실행하여 봇 PR을 만든다. PR을 직접 소유자 계정으로 작성하면 자기 승인을 할 수 없으므로 봇 작성 경로를 먼저 사용한다.

소유자 승인은 현재 SHA를 검토해야 한다. 소유자 권한의 로컬 에이전트 승인도 실제 독립 판정과 현재 메타데이터를 확인한 뒤 제출하고, 사람의 직접 리뷰로 표시하지 않는다. GitHub 메타데이터와 merge API는 원자적으로 묶이지 않으므로 병합 직전에 현재 이슈와 PR을 다시 확인한다.

## 실패·재시도와 증빙

실패는 상태 검사와 Actions 로그에 나타난다. CI가 끝나면 자동 재평가되며, 수동 Automatic PR review 실행은 main에서 PR 번호와 정확한 SHA를 입력한다. 변경 요청은 자동 리뷰로 덮어 통과시키지 않는다. JSON 보고서와 PR 리뷰 artifact는 14일 보존한다.

Pages는 보호된 main에서 기존 테스트를 다시 실행한 뒤 게시한다. 앱 기능 #16/PR #17은 사용자 요청에 따라 병합하지 않고 닫았다. 이 PR로 본문의 이슈 링크 제거 시 필수 검사가 실패하고 복구 시 같은 head에서 재통과하는 것을 확인했다([기록](HARDENING_RESULTS.md#23-실제-검증--2026-12-02)). 실제 발표 수행과 팀·발표자·날짜는 #21에서 별도 완료한다.
