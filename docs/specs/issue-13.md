# 設計・구현 잡 분리 설계

Issue: #13

작업: https://github.com/shingiwon0404/ai-agent-workflow/issues/13

## Goal

실제 이슈 #12의 실행에서 설계는 성공했지만 구현 시작이 실패했다. Codex Action의 drop-sudo 제한은 첫 호출에서 러너 권한을 영구 제한하므로 두 번째 호출은 별도 잡의 새 러너에서 수행한다.

## Acceptance criteria

- 설계 잡과 구현 잡에서 Codex를 각각 한 번만 호출한다. 기존 permission-profile 및 안전 전략을 유지한다.
- 설계 잡은 검증한 spec을 커밋하고 브랜치 Git bundle과 구현 프롬프트를 실행별 artifact로 전달한다.
- 구현 잡은 main의 신뢰할 검사 코드를 먼저 준비하고, 전달받은 bundle과 설계 SHA를 검증한 뒤 구현한다.
- 구현 전에 이슈 열린 상태와 원래 요구사항 해시를 다시 확인한다. 취소·변경됐으면 이후 구현·게시 잡을 건너뛴다.
- 기존 구현 SHA 테스트, 봇 PR 작성, 독립 CI, 취소 처리와 금지 경로 검사를 유지한다.
- 각 잡의 Codex 호출이 최대 한 번인지 자동 테스트로 확인한다.

## Design

`design` 잡에서 prepare → 브랜치 복원 → 설계 Codex → 설계 검증·커밋 → bundle/prompt 업로드를 수행한다. outputs는 이슈, 브랜치, 해시, 설계 SHA, artifact 준비 상태다.

`implement` 잡은 design에 의존한다. 새 러너에서 기본 브랜치를 체크아웃한 뒤 이슈 상태를 재확인하고, 고정 검사 스크립트를 준비한다. bundle을 검증하고 설계 브랜치를 복원하며 실제 HEAD가 design 출력 SHA와 일치하는지 검사한다. artifact의 고정 구현 프롬프트로 Codex를 실행한 다음 기존 검증·커밋·게시용 bundle 절차를 수행한다.

설계와 구현 잡은 각각 실패 댓글을 남긴다. 모델 호출이 성공했더라도 전체 워크플로 성공 여부는 Unit/E2E와 PR 게시·독립 CI까지 확인해 판단한다.

## Test plan

- Unit: 워크플로 구문·스크립트 컴파일과 잡당 Codex 단일 호출, design→implement 의존·artifact·SHA 연결 검사.
- 기존 Unit/E2E 전체 통과 확인.
- 실제 이슈 #12에서 새 이벤트를 발생시키고 두 잡 모두 성공, 별도 설계/구현 커밋, 테스트, 봇 PR과 독립 CI를 확인한다.

## 실패 증거

https://github.com/shingiwon0404/ai-agent-workflow/actions/runs/46536860009

`Linux drop-sudo requires passwordless sudo before Codex starts. It cannot run again after sudo has been removed; use a separate job.`
