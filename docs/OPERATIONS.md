# GitHub 운영 안내

## 최초 설정

1. 이 프로젝트를 공개 저장소의 기본 브랜치 `main`에 올리고 Actions와 Issues를 활성화한다. 최초 구성은 자동화가 아직 없으므로 사람이 부트스트랩 이슈와 최초 커밋을 연결한다.
2. 저장소 Settings → Secrets and variables → Actions에 OpenAI 인증값을 `OPENAI_API_KEY`로 등록한다. 값은 파일, 이슈 또는 채팅에 기록하지 않는다. OpenAI API 사용은 비용이 발생할 수 있다. 별도의 GitHub App이나 개인 GitHub 토큰은 필요하지 않다.
3. Settings → Actions → General에서 Actions와 **Allow GitHub Actions to create and approve pull requests** 설정을 켠다. GitHub는 생성과 승인 허용을 하나의 설정으로 제공하지만 이 워크플로우는 PR을 승인하지 않는다. 기본 워크플로 권한은 읽기로 유지하고 필요한 잡에만 쓰기 권한을 부여한다.
4. GitHub Actions 봇이 브랜치와 PR을 만들고 `workflow_dispatch`로 별도 CI를 실행한다. 봇이 유발한 `pull_request` 검사에는 GitHub가 별도 실행 승인을 요구할 수 있으므로 PR의 검사 상태와 승인 안내를 확인한다.
5. main 보호에 PR, 최신 기준 브랜치, 관리자 보호, 대화 해결, 코드소유자 승인 1개와 다섯 검사를 요구한다: Unit tests, E2E tests, Issue linkage, Spec first, Review gate. CODEOWNERS는 소유자를 지정한다. 별도 업데이트 ruleset은 소유자 User 계정의 PR 병합만 허용한다.

독립 리뷰가 공유 봇 상태만으로는 승인 경계를 보장할 수 없음을 지적하여, 승인 수 0개를 코드소유자 승인 1개로 보강했다. 소유자의 사람 리뷰 또는 소유자 권한의 로컬 에이전트 승인이 필요하다. 로컬 에이전트는 실제 리뷰 실행과 immutable 입력/판정 artifact를 검증하고 병합 직전에 현재 이슈·설계·테스트·리뷰를 다시 확인한다. 자격 증명은 로컬 Git 로그인에 남고 Actions에 전달하지 않는다. 에이전트 승인을 사람의 직접 리뷰로 주장하지 않는다.

## 실행과 재시도

- 이슈 작성자와 실행을 유발한 사람이 모두 저장소의 write, maintain 또는 admin 권한을 가져야 한다. 공개 저장소의 외부 이슈는 Codex를 실행하지 않는다.
- feature 템플릿의 `Goal`에는 10자 이상의 구체적인 목표를, `Acceptance criteria`에는 10자 이상의 검증 가능한 Markdown 목록 항목을 적는다(공백 제외). 이 검사는 형식 검사이므로 요구사항의 완전성을 사람이 검토해야 한다.
- 열린 이슈의 생성·수정·재열기에서 현재 본문을 다시 읽는다. 이슈별 동시 실행을 직렬화한다. GitHub Actions는 대기 중인 중간 실행을 최신 실행으로 대체할 수 있으므로 최신 본문이 기준이다.
- Actions → Issue agent → Run workflow에서 이슈 번호를 지정해 재시도할 수 있다. 실패 후 기존 `ai/issue-N` 브랜치를 가져와 최신 기본 브랜치를 병합하고 기존 PR을 갱신한다. 이미 병합된 PR의 추가 작업은 새 이슈로 요청한다.
- 시연용 이슈 #3은 워크플로우가 main에 들어가기 전에 생성되었으므로 부트스트랩 PR 병합과 비밀값 설정 후 번호 `3`으로 수동 실행한다.
- 이슈 상태 댓글과 PR의 Actions 링크에서 실행 및 테스트 결과를 확인한다. 테스트 실패는 draft PR, 변경이 없는 경우 이슈 댓글로 보고한다. PR 생성 후 `CI` 검사까지 별도로 확인한다.
- 최초 설정, 토큰 권한, 정책, Actions 정의와 `automation/`은 사람의 별도 PR로 변경한다. 비밀값을 Codex 프롬프트 또는 실행 로그에 넣지 않는다.
- 자동 기능 PR 작성자는 `github-actions[bot]`이다. 독립 리뷰 에이전트는 GitHub 승인이나 병합을 직접 수행하지 않고, 별도 게시 잡이 현재 HEAD와 요구사항을 확인한 뒤 리뷰 의견과 Review gate 결과를 기록한다. 사람 승인도 인정한다. 병합은 모든 보호 조건 통과 후 수행한다.

## 설계 선행과 취소 처리

- Codex는 설계 전용과 구현 단계에서 각각 실행된다. 이로 인해 기존 단일 실행보다 모델 사용량과 시간이 증가할 수 있다.
- 두 단계는 별도 잡의 새 러너에서 실행한다. Codex Action의 drop-sudo는 같은 잡의 두 번째 호출을 막으므로 한 잡에 Codex를 여러 번 호출하지 않는다. 검증된 설계 bundle·구현 프롬프트는 실행별 artifact로 전달하고 설계 SHA를 검증한 뒤 구현한다.
- 설계 단계에는 `docs/specs/issue-N.md`와 관련 제품·기술 설계 파일만 변경한다. spec은 `Issue: #N`, `Requirements-SHA256: <title/body 해시>`, `Run: <run ID>-<attempt>`와 Goal/Acceptance criteria/Design/Test plan 섹션, Unit/E2E 계획을 포함한다.
- 호스트가 검증한 설계를 별도 커밋한 다음 구현을 시작한다. 구현 중 spec 변경, 에이전트 자체 커밋, 자동화 경로 변경을 거부한다. 검사 코드는 에이전트 실행 전에 러너 임시 경로에 복사한다.
- 브랜치 게시, PR 생성·갱신, CI 시작 전에 이슈 열린 상태와 요구사항을 다시 확인한다. 닫거나 본문·제목을 변경하면 이전 결과 게시를 중단한다. 이미 게시된 결과는 별도의 리뷰와 종료 조치가 필요할 수 있다.
- 사람이 닫은 PR은 자동으로 다시 열지 않는다. 계속 작업하려면 새 이슈를 사용한다.
- 설계와 구현의 Git 검사는 작성 순서와 형식 규약을 검증한다. 설계 내용이 실제 요구사항에 맞는지는 사람 리뷰가 확인한다.
- 수동 PR도 본문에 `Closes #N`, `Fixes #N` 또는 `Resolves #N`으로 열린 실제 작업 이슈를 연결한다. 주석이나 fenced code 예시는 이슈 링크로 인정하지 않는다. PR 생성·수정·새 커밋·연결 이슈 수정과 CI 완료 시 기본 브랜치 검사 코드가 현재 PR을 다시 읽는다. 사람 리뷰는 기본 브랜치의 5분 주기 검사 또는 수동 dispatch에서 반영한다(GitHub 스케줄 지연 가능). PR merge ref의 pull_request_review 워크플로에는 쓰기 권한이나 비밀값을 부여하지 않는다. dispatch는 PR 번호와 정확한 SHA를 전달한다.
- API 확인과 게시를 원자적으로 실행할 수 없으므로 마지막 확인 직후의 상태 변경 경쟁은 남는다. 사람 리뷰와 보호 브랜치를 유지한다.

## 보완 검증과 발표

`npm test`에는 임시 Git 저장소 설계/구현 검사와 실제 YAML 스크립트의 모의 GitHub 실행이 포함된다. `npm run test:e2e`에는 데이터 복구·백업 실패·저장 오류·모바일 시나리오가 포함된다. 별도 로컬 포트는 PowerShell에서 `$env:TEST_PORT='3108'`로 지정한다. 기존 서버를 재사용하지 않으므로 검사 대상 코드가 확실하다.

최종 프로젝트와 발표 구성은 [발표·증빙 체크리스트](PRESENTATION.md), 최신 보완 검증 결과는 [보완 결과](HARDENING_RESULTS.md)를 따른다.

## 병합 직전 검증

신뢰한 main 코드에서 `node automation/merge.cjs OWNER REPO PR SHA --approve --dry-run`으로 사전 검증한다. 실제 실행은 dry-run을 제외한다. 현재 열린 이슈, 선행 설계 내용, 공식 CI 정의·실행·잡, 리뷰 입력/판정 artifact와 변경 요청을 검사한다. 승인/병합 직전에 PR 본문과 요구사항을 다시 읽고 SHA를 지정한 병합 API를 사용한다. 일반 GitHub Actions 워크플로에는 main 업데이트 권한이 없다. GitHub의 메타데이터 확인과 API 사이에는 원자성이 없으므로 소유자의 직접 UI 병합도 현재 메타데이터를 확인해야 한다.

최초 설치 시 기본 브랜치에 CODEOWNERS가 없는 고정 PR #22만 부트스트랩 예외다. 독립 리뷰 에이전트가 현재 커밋을 실제 승인한 후 소유자가 검증된 PR을 병합한다. 설치 후 변수를 제거한다.

## 확인 시나리오

1. 빈 Goal 또는 Acceptance criteria로 이슈를 만들면 보완 댓글이 생기고 브랜치가 생기지 않는지 확인한다. 본문을 채워 수정한 다음 실행되는지 확인한다.
2. 완료 표시 기능을 요청한다. 설계 문서가 함께 바뀌고, 브랜치 하나와 PR 하나, 두 테스트 결과와 실행 링크가 있는지 확인한다.
3. 같은 이슈에 대해 Actions의 수동 실행을 두 번 요청하고 브랜치와 PR이 중복되지 않는지 확인한다.
4. 안전한 테스트용 변경으로 테스트 실패를 유도하여 PR이 draft가 되는지 확인한다. 변경을 수정해 재실행한 후 검사와 PR 상태를 다시 확인한다.
5. CI 실패나 Review gate 미완료에서 main 병합이 차단되는지 확인한다. 실제 리뷰와 모든 필수 검사 통과 후 병합한다. 테스트용 실패는 이슈 브랜치에서만 유도한다.

## 유지보수 및 초기 정책 반영

유지보수·배포·문서 이슈는 `Agent: manual` 본문 또는 `agent:manual` 라벨로 일반 코딩 에이전트 실행을 제외한다. 템플릿의 Scope/Done 형식도 일반 기능 입력 검사와 구분된다. 작업은 반드시 해당 spec을 별도 커밋하고 유지보수 PR로 제출한다.

최초 정책 추가처럼 기본 브랜치에 새 검사 파일이 없는 경우에만 관리자 설정 변수 `GOVERNANCE_BOOTSTRAP_SHA`로 정확한 초기 PR #22 커밋을 지정한다. 해당 유지보수 브랜치의 기존 Issue agent를 maintenance_pr/expected_sha로 dispatch한다. 후보 정책 평가는 읽기 전용 토큰으로 수행하며 상태 게시를 하지 않는다. 별도 읽기 전용 에이전트가 소스 전체를 리뷰한 뒤, 후보 코드를 체크아웃하거나 실행하지 않는 게시 잡이 정확한 설정 SHA와 현재 PR/이슈를 확인하고 결과를 기록한다. main 반영 후 이 변수는 제거한다.

정책 설치 후 유지보수 리뷰는 반드시 기본 브랜치에서 dispatch하며 정책 코드도 기본 브랜치의 고정 SHA를 사용한다. 이슈별 첫 설계 커밋의 실제 내용과 후속 설계 버전 모두 검증하므로 placeholder 선행 후 내용 교체로 통과할 수 없다. 합법적인 재시도는 별도 설계/구현 주기로 인정한다.

자동 리뷰의 테스트 전제는 GitHub Actions 앱 이름만 보지 않는다. 기본 브랜치 CI 정의와 후보 정의의 Git blob을 대조하고, 정식 CI 워크플로 ID·실행 SHA·성공한 실제 Unit/E2E 잡과 테스트 명령·check_run_url을 연결한다. CI 정의 자체를 바꾸는 후속 유지보수에는 현재 HEAD를 검토한 별도 사람 리뷰가 필요하다.

## GitHub Pages

Settings → Pages의 Source를 GitHub Actions로 설정한다. `Publish GitHub Pages`는 main push 또는 main 수동 실행에서 정확한 SHA를 체크아웃하고 Unit/E2E를 통과시킨 뒤 public 디렉터리를 게시한다. github-pages 환경에서 배포 URL을 확인한다. 개발 서버와 Pages의 localStorage는 다른 출처의 데이터다. 서버·계정·데이터베이스 없이 현재 브라우저에서 계속 사용할 수 있다.

`Project evidence`의 Actions Summary와 `project-evidence-RUN_ID` artifact에서 JSON/Markdown 실행 증빙을 다운로드한다. Unit/E2E 보고서는 각각 CI artifact에 14일 보존한다. 실제 발표 완료는 자동화로 주장하지 않으며 이슈 #21에 사람이 수행 결과를 남긴다.

## 신뢰 경계

쓰기 권한이 있는 이슈 작성자는 Codex가 코드와 테스트를 실행하게 할 수 있다. Codex는 읽기 권한의 잡에서 실행하고 브랜치 게시와 PR 생성은 필요한 권한만 가진 별도 잡에서 수행한다. 검증 잡은 비밀값 없이 별도 러너에서 실행한다. 이슈 텍스트는 요구사항 데이터로 취급하고 설정 파일 변경은 자동 PR에서 거부한다. 이 장치는 팀원의 코드 리뷰나 GitHub 조직 정책을 대체하지 않는다.
