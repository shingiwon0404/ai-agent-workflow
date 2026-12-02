#!/usr/bin/env bash
# Isolated trusted test harness for automatic PR review.
#
# Usage: test-harness.sh TRUSTED_CHECKOUT CANDIDATE_CHECKOUT OUTPUT_DIR HEAD_SHA BASE_SHA
#
# This script always comes from the trusted default branch. It:
#   * tests the exact candidate HEAD tree, and only when that HEAD already contains BASE_SHA
#     (the current default-branch tip), so evidence is bound to head and base;
#   * installs dependencies without lifecycle scripts as root, so candidate code cannot
#     modify the installed test runners;
#   * forces trusted Jest/Playwright configuration from the default branch;
#   * runs all candidate-controlled code as an unprivileged `harness` user with a cleared
#     environment (no GitHub token, no secrets) and kills that user's processes afterwards;
#   * E2E: the Playwright process that collects tests and writes the report runs as the runner
#     user and loads only trusted code (default-branch config, E2E tests and Playwright). The
#     candidate application is a separate `harness` server process reached over HTTP, so it
#     cannot write into or signal the reporting process;
#   * Unit: candidate tests necessarily import candidate modules in-process (Jest workers run as
#     `harness`); integrity against deliberately self-forging unit code rests on the independent
#     review of the immutable diff, while the default-branch test inventory must still pass;
#   * collects reports from stdout pipes into a runner-only directory and rejects any output
#     that is not exactly one JSON report.
set -euo pipefail

TRUSTED=$(realpath "$1"); CANDIDATE=$(realpath "$2"); OUT=$3; SHA=$4; BASE=$5
[[ "$SHA" =~ ^[0-9a-f]{40}$ && "$BASE" =~ ^[0-9a-f]{40}$ ]] || { echo 'Exact 40-character head/base SHAs required.' >&2; exit 2; }
test "$(git -C "$CANDIDATE" rev-parse HEAD)" = "$SHA" || { echo 'Candidate checkout is not the reviewed head.' >&2; exit 2; }
test "$(git -C "$TRUSTED" rev-parse HEAD)" = "$BASE" || { echo 'Trusted checkout is not the prepared base.' >&2; exit 2; }
git -C "$CANDIDATE" merge-base --is-ancestor "$BASE" "$SHA" || { echo 'Candidate head does not contain the current base; update the branch.' >&2; exit 3; }

RUN=/opt/review-harness
SCRATCH=$RUN/scratch
mkdir -p "$OUT"; chmod 700 "$OUT"
id harness >/dev/null 2>&1 || sudo useradd --system --create-home --shell /usr/sbin/nologin harness
sudo pkill -9 -u harness || true
sudo rm -rf "$RUN"
sudo mkdir -p "$RUN/candidate" "$RUN/trusted" "$RUN/config" "$SCRATCH/tmp"
git -C "$CANDIDATE" archive "$SHA" | sudo tar -x -C "$RUN/candidate"
git -C "$TRUSTED" archive HEAD | sudo tar -x -C "$RUN/trusted"
sudo cp "$TRUSTED/automation/harness/jest.config.cjs" "$TRUSTED/automation/harness/playwright.config.cjs" "$RUN/config/"
sudo chown -R harness:harness "$SCRATCH"

as_root() { sudo env "PATH=$PATH" "$@"; }
# Trusted dependencies are installed as root. Candidate dependencies (candidate package files and
# .npmrc) are installed inside the isolation boundary as the harness user, then frozen as root-owned.
(cd "$RUN/trusted" && as_root npm ci --ignore-scripts --no-audit --no-fund >&2)
sudo chown -R harness:harness "$RUN/candidate"
(cd "$RUN/candidate" && timeout 900 sudo -u harness env -i "PATH=$PATH" "HOME=$SCRATCH" "TMPDIR=$SCRATCH/tmp" npm ci --ignore-scripts --no-audit --no-fund >&2)
sudo pkill -9 -u harness || true
sudo chown -R root:root "$RUN/candidate"

# Browsers and their OS packages come from the trusted Playwright as root.
BROWSERS=$RUN/browsers
(cd "$RUN/trusted" && as_root env "PLAYWRIGHT_BROWSERS_PATH=$BROWSERS" node node_modules/@playwright/test/cli.js install --with-deps chromium >&2)
TRUSTED_SCRATCH=$(mktemp -d)

as_harness() { # candidate-controlled code: unprivileged user, cleared environment
  local root=$1; shift
  (cd "$root" && timeout 1200 sudo -u harness env -i "PATH=$PATH" "HOME=$SCRATCH" "TMPDIR=$SCRATCH/tmp" CI=true LANG=C.UTF-8 \
    "HARNESS_ROOT=$root" "HARNESS_CACHE=$SCRATCH/jest-cache-$(basename "$root")" "$@")
}
as_trusted() { # trusted code only: runner user, cleared environment
  (cd "$RUN/trusted" && timeout 1200 env -i "PATH=$PATH" "HOME=$TRUSTED_SCRATCH" "TMPDIR=$TRUSTED_SCRATCH" CI=true LANG=C.UTF-8 \
    "HARNESS_ROOT=$RUN/trusted" "HARNESS_CACHE=$TRUSTED_SCRATCH/jest-cache" "HARNESS_SCRATCH=$TRUSTED_SCRATCH" \
    "PLAYWRIGHT_BROWSERS_PATH=$BROWSERS" TEST_BASE_PATH=/ai-agent-workflow "$@")
}

# A fresh Jest cache has no timing data, so with two workers the candidate test code runs in
# worker processes rather than in the parent process that writes the JSON report.
JEST=(node node_modules/jest/bin/jest.js --config "$RUN/config/jest.config.cjs" --json --ci --maxWorkers=2)
PW=(node node_modules/@playwright/test/cli.js test --config "$RUN/config/playwright.config.cjs")

run() { # name runner command...
  local name=$1; shift
  set +e
  "$@" > "$OUT/$name.json" 2> "$OUT/$name.log"
  local code=$?
  set -e
  sudo pkill -9 -u harness || true
  echo "$code"
}

BASE_UNIT=$(run baseline-unit as_trusted "${JEST[@]}")
BASE_E2E=$(run baseline-e2e as_trusted "${PW[@]}" --list)
UNIT=$(run unit as_harness "$RUN/candidate" "${JEST[@]}")
# The candidate server runs as the unprivileged user, started and stopped here: Playwright could not
# signal another user's process and would wait for it forever.
PORT=3000 BASE_PATH=/ai-agent-workflow
(cd "$RUN/candidate" && sudo -u harness env -i "PATH=$PATH" "HOME=$SCRATCH" "PORT=$PORT" "BASE_PATH=$BASE_PATH" node server.cjs > "$OUT/server.log" 2>&1 < /dev/null &)
for _ in $(seq 1 60); do curl -fsS -o /dev/null "http://127.0.0.1:$PORT$BASE_PATH/" && break; sleep 0.5; done
E2E=$(run e2e as_trusted env "HARNESS_APP=$RUN/candidate" HARNESS_EXTERNAL_SERVER=1 "TEST_PORT=$PORT" "${PW[@]}")
printf '{"baselineUnit":%d,"baselineE2e":%d,"unit":%d,"e2e":%d}\n' "$BASE_UNIT" "$BASE_E2E" "$UNIT" "$E2E" > "$OUT/exit-codes.json"
tail -n 30 "$OUT/unit.log" "$OUT/e2e.log" >&2 || true

SHA=$SHA BASE=$BASE CANDIDATE_ROOT=$RUN/candidate TRUSTED_ROOT=$RUN/trusted node "$TRUSTED/automation/harness-evidence.cjs" "$OUT"
