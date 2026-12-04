# 최종 프로젝트: 한 걸음 (Small Steps)

최종 프로젝트는 **한 걸음** 서비스와 그 개발에 쓰인 이슈 기반 AI 에이전트 워크플로를 하나의 사례로 묶는다. 기록은 GitHub 저장소 [shingiwon0404/ai-agent-workflow](https://github.com/shingiwon0404/ai-agent-workflow)에서 확인할 수 있다. 팀명, 발표자, 발표일은 아직 정하지 않았고 [#21](https://github.com/shingiwon0404/ai-agent-workflow/issues/21)에서 확정한다.

## 범위

- 서비스: 계정 없이 할 일을 추가·완료 표시·삭제하고 같은 브라우저에 저장하는 앱. [GitHub Pages](https://shingiwon0404.github.io/ai-agent-workflow/)로 공개한다. 앱 기능은 이번 정리에서 바꾸지 않는다.
- 워크플로: 이슈의 Goal·Acceptance criteria → 설계 문서(spec) 선행 커밋 → 구현·테스트 → 봇이 작성한 PR → 독립 리뷰 → 소유자 승인·병합 → Pages 게시.
- 범위 밖: 완료한 할 일 일괄 삭제 기능(#16 / PR #17)은 사용자 요청으로 병합하지 않고 2026-12-04에 닫았으며, 실제 발표는 #21에서 별도로 수행한다.

## 이슈와 PR 대응

| 이슈 | PR | 내용 | 상태 |
| --- | --- | --- | --- |
| #1 | #4 | 앱과 이슈 워크플로 초기 구성 | 병합 |
| #3 | #5 | 할 일 완료 표시 (자동 구현, 사람 승인) | 병합 |
| #6, #7 | #9, #8 | 정보 부족·테스트 실패 진단 | 진단 후 닫음 |
| #10 | #11 | 설계 선행·취소·저장소 복구 보완 | 병합 |
| #13 | #14 | 설계·구현 Codex 단계 분리 | 병합 |
| #12 | #15 | 남은 할 일 개수 표시 (보완 워크플로 실제 실행) | 병합 |
| #19 | #24 | GitHub Pages 게시 | 병합 |
| #18 | #25 | 리뷰 게이트 설치(1단계, 비활성) | 소유자 예외 병합 |
| #26 | #27 | 자동 리뷰 활성화(2단계) | 병합 |
| #20 | 이 변경 | 최종 범위 문서와 증빙 보고서 | 진행 |
| #23 | 이 변경 | 릴리스·리뷰 게이트·Pages 증빙 기록 | 진행 (아래 "추가 검증" 참고) |
| #16 | #17 | 완료 항목 일괄 삭제 | 병합 없이 닫음 (새 워크플로 재실행·리뷰 승인 확인 후 2026-12-04 사용자 요청으로 PR·이슈 종료, `ai/issue-16` 브랜치 삭제) |
| #21 | — | 최종 발표 준비와 실제 수행 | 열림 |

#18의 1단계는 비활성 코드만 담았지만 필수 검사를 정상 경로로 통과할 수 없어 소유자의 일회성 예외로 병합했다. 보호 설정은 병합 직후 되돌렸고, 2단계(#26)부터는 모든 PR이 정상 검사를 거쳤다. #22는 같은 범위를 한 번에 담으려던 초안이었고, #18·#19·#26으로 나눠 반영한 뒤 병합 없이 닫았다.

## 운영 규칙

- main은 PR로만 바뀌고 Unit tests, E2E tests, Issue linkage, Spec first, Review gate와 네이티브 코드소유자 승인 1개가 필요하다. 관리자 우회는 허용하지 않는다. 별도의 main 업데이트 제한("Restrict updates")은 소유자가 2026-12-02에 해제했으며 2026-12-03 Settings에서 확인했다. 병합은 소유자가 직접 한다.
- PR 작성자가 봇이므로 소유자의 승인이 유효하다. 소유자는 PR 화면에서 직접 승인하고, 에이전트는 승인을 대신하지 않는다.
- 수동 유지보수 PR은 설계 문서를 먼저 커밋한 뒤 Issue agent를 main에서 실행해 봇 PR로 만든다.
- 자동 리뷰의 동작은 [자동 PR 리뷰 운영](AUTOMATIC_REVIEW.md), 설정과 실패 처리는 [운영 안내](OPERATIONS.md)를 따른다.

## 증빙 보고서

Actions의 `Evidence report` 워크플로를 main에서 수동 실행하면 병합된 PR마다 연결 이슈, spec 커밋이 첫 구현 커밋보다 앞서는지, 마지막 커밋의 Unit/E2E 결과, Issue linkage·Spec first·Review gate 상태, 승인자, 병합 시각, Pages 실행을 표로 만든다. `evidence-report-<run>-<attempt>` artifact에 JSON과 Markdown이 14일 동안 보관된다. GitHub에서 읽지 못한 값은 `unknown`으로 표시하며 추정하지 않는다. 오래된 PR은 공식 CI 결과가 만료되어 `unknown`일 수 있다.

## 추가 검증 (#23, 2026-12-02)

- **#16 재실행:** main `3bc0a5a`에서 Issue agent를 이슈 #16으로 실행했다([실행 46832871495](https://github.com/shingiwon0404/ai-agent-workflow/actions/runs/46832871495)). 설계·구현 단계와 하니스 테스트를 거쳐 PR #17이 head `7aeeef3`로 갱신됐고 CI가 통과했다. 독립 리뷰([실행 46835241849](https://github.com/shingiwon0404/ai-agent-workflow/actions/runs/46835241849))는 승인했으며 하니스 증거는 Unit 95·E2E 12였다. 이 PR은 병합하지 않았고 이후 닫았다.
- **메타데이터 제거·복구:** PR #17 본문에서 `Closes #16`을 지우자 필수 검사 Issue linkage·Review gate·Spec first가 실패해 병합이 막혔다. 본문을 복구하자 같은 head `7aeeef3`에서 세 검사가 다시 성공해 검사 11/11이 통과했고, 리뷰·하니스 잡은 기존 판정을 재사용해 건너뛰었다.
- **Pages:** 앱의 공개 HTTPS 추가·완료·새로고침·삭제 검증은 [이슈 #19](https://github.com/shingiwon0404/ai-agent-workflow/issues/19) / [PR #24](https://github.com/shingiwon0404/ai-agent-workflow/pull/24)에서 끝났다. 2026-12-02에 앱 주소가 HTTPS로 응답하는 것을 다시 확인했다. 발표 자료는 아직 만들지 않았으므로 Pages에는 발표 페이지가 없고(`presentation.html` 등은 404) 이 항목은 #21에서 발표 자료를 올린 뒤 확인한다.

## 아직 증명하지 못한 것

- 실제 발표(#21)와 팀·발표자·발표일.
- #16 기능의 병합과 운영 반영. 사용자 요청으로 병합하지 않고 PR #17과 이슈 #16을 닫았다.
