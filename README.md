# 한 걸음 · AI issue workflow

[한 걸음 서비스](https://shingiwon0404.github.io/ai-agent-workflow/)에서 로컬 서버 없이 사용할 수 있다. [프로젝트 발표 자료](https://shingiwon0404.github.io/ai-agent-workflow/presentation.html)도 같은 사이트에서 제공한다. 데이터는 해당 사이트의 현재 브라우저에 저장되며 로컬 서버에서 저장한 데이터와는 별개다.

작은 할 일 앱과 GitHub 이슈에서 설계·구현·테스트·PR까지 이어지는 Codex 자동화 예제다. 계정 없이 할 일을 추가·완료 표시·삭제할 수 있으며 목록은 같은 브라우저에 저장된다. 저장 데이터가 손상되면 복구 안내를 표시하고 원본 백업 후 저장한다.

## 실행

Node.js 24가 필요하다.

```sh
npm ci
npm start
```

브라우저에서 http://127.0.0.1:3000 을 연다. 테스트는 다음과 같다.

```sh
npm test
npx playwright install chromium
npm run test:e2e
```

## 자동화 사용

OpenAI 인증과 GitHub Actions의 PR 생성 권한, 브랜치 보호를 [운영 안내](docs/OPERATIONS.md)에 따라 먼저 설정한다. 쓰기 권한이 있는 팀원이 feature 이슈에 **Goal**과 **Acceptance criteria**를 작성하면 자동화가 시작된다. 정보가 부족하면 이슈에 보완할 내용을 남긴다. 본문을 수정하면 최신 내용으로 다시 실행된다.

Codex는 `ai/issue-N` 브랜치에서 설계 전용 단계로 현재 실행의 `docs/specs/issue-N.md`를 작성한다. 호스트가 검증·커밋한 뒤 별도 구현 단계에서 코드와 테스트를 변경한다. GitHub Actions 봇이 PR을 생성하고 별도 잡의 테스트 결과를 기록하며 실패하면 draft로 남긴다. 게시 전 취소·요구사항 변경을 다시 확인한다. 재실행은 열린 기존 PR을 사용하며 닫힌 PR은 다시 열지 않는다. `.github/`와 `automation/`의 수정은 사람이 별도 PR로 처리한다. PR 생성 후 별도 CI가 실행되며, 두 검사와 사람 리뷰를 거친 후 병합한다.

제품·기술 문서는 [docs](docs/)에 있으며, 실제 기록은 [시연 기록](docs/DEMO.md), 보완 검증은 [보완 결과](docs/HARDENING_RESULTS.md), 최종 프로젝트와 발표 준비는 [증빙 체크리스트](docs/PRESENTATION.md)에 남긴다.

## PR 정책과 배포

필수 검사는 `Unit tests`, `E2E tests`, `Issue linkage`, `Spec first`, `Review gate`다. 모든 기능·버그·유지보수·문서 PR은 등록 이슈를 연결하고 `docs/specs/issue-N.md`를 코드보다 먼저 별도 커밋한다. 문서만 바꾸는 PR도 spec을 포함한다. 사람의 현재 HEAD 승인 또는 별도 읽기 전용 Codex 리뷰가 Review gate를 통과시킨다. 변경 요청 리뷰가 있으면 자동 리뷰가 대신 통과시키지 않는다.

GitHub Pages는 보호된 main의 정확한 커밋을 Unit/E2E로 검사한 뒤 `public/`만 게시한다. 상대 경로와 `/ai-agent-workflow/` E2E로 저장소 하위 URL을 지원한다. `Project evidence`는 매일 09:00 KST, Pages 실행 후 또는 수동 실행 시 JSON/Markdown 증빙을 Actions artifact로 남긴다. [최종 프로젝트 범위](docs/FINAL_PROJECT.md)와 [이번 구현 결과](docs/IMPLEMENTATION_RESULTS.md)를 참고한다.
