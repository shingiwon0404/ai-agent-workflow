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
- 공식 CI의 최신 실행도 현재 HEAD에서 완료·성공해야 한다. 진행 중이면 Review gate는 pending, 실패면 failure이며 하니스·AI 리뷰를 시작하지 않는다. 판정 게시 직전에도 다시 확인한다. CI 완료(workflow_run)는 성공 여부와 무관하게 재평가를 일으키고, 이 확인이 결과를 반영한다. 다만 GitHub는 실행 주체가 `github-actions[bot]`인 CI(Issue agent가 `workflow_dispatch`로 시작한 CI)에는 `workflow_run`을 만들지 않는다(실행 기록: 소유자가 시작한 CI에만 review run이 이어짐). 그래서 Issue agent의 `wake_review`·`release_wake` 작업이 해당 브랜치·SHA의 dispatch CI가(CI를 dispatch한 시각 이후 생성된 것 전부) 끝나고 같은 완료 집합이 두 번 연속 확인될 때까지 기다린 뒤 main의 `pr-review.yml`을 `pull_number`/`expected_sha`로 dispatch한다(`automation/wake-review.cjs`, 기본 브랜치 코드·`actions: write`만 사용). 브랜치가 움직였거나 열린 같은 저장소 PR이 없거나 40분 안에 CI가 끝나지 않으면 아무것도 하지 않고 30분 주기 점검이 받는다. 리뷰 자체의 검증 경계는 그대로다. dispatch API는 run id를 돌려주지 않아 브랜치·SHA·생성 시각으로 대응시키므로, 극단적 경합에서 리뷰가 조금 일찍 dispatch될 수 있다(이때 Review gate는 CI 대기로 pending이고 30분 점검이 받는다). 병합 후 실제 봇 PR에서의 자동 깨우기 관찰은 아직 기록되지 않았다. 하니스 증거와 공식 CI는 서로를 대신하지 않는다.
- 캐시 판정은 상태의 run이 기본 브랜치 정의로 실행된 리뷰 워크플로(`pr-review.yml`, `issue-agent.yml`; push·dispatch는 main에서만, `pull_request` 이벤트 제외)일 때만 쓴다. 그 run의 판정 artifact와 함께 같은 run의 하니스 증거를 내려받아 현재 head/base로 다시 검증한다.
- PR CI의 `Review harness smoke` 잡은 하니스 자체 회귀 확인용이다.

## 병합

Unit tests, E2E tests, Issue linkage, Spec first, Review gate와 네이티브 CODEOWNERS 승인 1개가 필수다. main에는 별도의 업데이트 제한("Restrict updates")이 없다. 소유자가 2026-12-02에 해제했고, 2026-12-03 Settings에서 ruleset에 켜진 규칙이 없음을 확인했다. 승인 경계는 필수 검사 5개와 네이티브 CODEOWNERS 승인 1개이며, 병합은 소유자가 직접 한다. 공유 Actions 봇 상태만으로 소유자 승인을 대신할 수 없다. 병합 이력은 `Evidence report` 워크플로가 만드는 보고서(artifact)로 확인할 수 있다([최종 프로젝트](FINAL_PROJECT.md)).

수동 유지보수는 `agent:manual` 라벨 또는 `Agent: manual` 본문으로 코딩 에이전트 실행을 제외한다. 설계부터 커밋하고 Issue agent를 main에서 release_branch/expected_sha/issue_number로 실행하여 봇 PR을 만든다. PR을 직접 소유자 계정으로 작성하면 자기 승인을 할 수 없으므로 봇 작성 경로를 먼저 사용한다.

소유자 승인은 현재 SHA를 검토해야 한다. 소유자 권한의 로컬 에이전트 승인도 실제 독립 판정과 현재 메타데이터를 확인한 뒤 제출하고, 사람의 직접 리뷰로 표시하지 않는다. GitHub 메타데이터와 merge API는 원자적으로 묶이지 않으므로 병합 직전에 현재 이슈와 PR을 다시 확인한다.

## 실패·재시도와 증빙

실패는 상태 검사와 Actions 로그에 나타난다. CI가 끝나면 자동 재평가되며, 수동 Automatic PR review 실행은 main에서 PR 번호와 정확한 SHA를 입력한다. 변경 요청은 자동 리뷰로 덮어 통과시키지 않는다. JSON 보고서와 PR 리뷰 artifact는 14일 보존한다.

Pages는 보호된 main에서 기존 테스트를 다시 실행한 뒤 게시한다. 앱 기능 #16/PR #17은 사용자 요청에 따라 병합하지 않고 보류한다. 이 PR로 본문의 이슈 링크 제거 시 필수 검사가 실패하고 복구 시 같은 head에서 재통과하는 것을 확인했다([기록](HARDENING_RESULTS.md#23-실제-검증--2026-12-02)). 실제 발표 수행과 팀·발표자·날짜는 #21에서 별도 완료한다.
