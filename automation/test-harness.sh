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
#   * collects reports from the runner's stdout pipes into a runner-only directory and
#     rejects any output that is not exactly one JSON report;
#   * runs the trusted default-branch suite to obtain the baseline test inventory, so
#     existing tests cannot silently disappear from the candidate run.
set -euo pipefail

TRUSTED=$(realpath "$1"); CANDIDATE=$(realpath "$2"); OUT=$3; SHA=$4; BASE=$5
[[ "$SHA" =~ ^[0-9a-f]{40}$ && "$BASE" =~ ^[0-9a-f]{40}$ ]] || { echo 'Exact 40-character head/base SHAs required.' >&2; exit 2; }
test "$(git -C "$CANDIDATE" rev-parse HEAD)" = "$SHA" || { echo 'Candidate checkout is not the reviewed head.' >&2; exit 2; }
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
for tree in candidate trusted; do (cd "$RUN/$tree" && as_root npm ci --ignore-scripts --no-audit --no-fund >&2); done

# Browsers and their OS packages come from the trusted Playwright as root.
BROWSERS=$RUN/browsers
(cd "$RUN/trusted" && as_root env "PLAYWRIGHT_BROWSERS_PATH=$BROWSERS" node node_modules/@playwright/test/cli.js install --with-deps chromium >&2)
version() { node -p 'JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).version' "$1/node_modules/@playwright/test/package.json"; }
if [ "$(version "$RUN/candidate")" != "$(version "$RUN/trusted")" ]; then
  # An owner-approved Playwright change: the candidate's own browser build lives in candidate-owned scratch.
  BROWSERS=$SCRATCH/browsers
fi

as_harness() {
  local root=$1; shift
  (cd "$root" && timeout 1200 sudo -u harness env -i "PATH=$PATH" "HOME=$SCRATCH" "TMPDIR=$SCRATCH/tmp" CI=true LANG=C.UTF-8 \
    "HARNESS_ROOT=$root" "HARNESS_CACHE=$SCRATCH/jest-cache-$(basename "$root")" "HARNESS_SCRATCH=$SCRATCH" \
    "PLAYWRIGHT_BROWSERS_PATH=$BROWSERS" TEST_BASE_PATH=/ai-agent-workflow "$@")
}
if [ "$BROWSERS" = "$SCRATCH/browsers" ]; then as_harness "$RUN/candidate" node node_modules/@playwright/test/cli.js install chromium >&2; fi

# A fresh Jest cache has no timing data, so with two workers the candidate test code runs only in
# worker processes, never in the parent process that writes the JSON report.
JEST=(node node_modules/jest/bin/jest.js --config "$RUN/config/jest.config.cjs" --json --ci --maxWorkers=2)
PW=(node node_modules/@playwright/test/cli.js test --config "$RUN/config/playwright.config.cjs")

run() { # name root command...
  local name=$1 root=$2; shift 2
  set +e
  as_harness "$root" "$@" > "$OUT/$name.json" 2> "$OUT/$name.log"
  local code=$?
  set -e
  sudo pkill -9 -u harness || true
  echo "$code"
}

BASE_UNIT=$(run baseline-unit "$RUN/trusted" "${JEST[@]}")
BASE_E2E=$(run baseline-e2e "$RUN/trusted" "${PW[@]}" --list)
UNIT=$(run unit "$RUN/candidate" "${JEST[@]}")
E2E=$(run e2e "$RUN/candidate" "${PW[@]}")
printf '{"baselineUnit":%d,"baselineE2e":%d,"unit":%d,"e2e":%d}\n' "$BASE_UNIT" "$BASE_E2E" "$UNIT" "$E2E" > "$OUT/exit-codes.json"
tail -n 30 "$OUT/unit.log" "$OUT/e2e.log" >&2 || true

SHA=$SHA BASE=$BASE CANDIDATE_ROOT=$RUN/candidate TRUSTED_ROOT=$RUN/trusted node "$TRUSTED/automation/harness-evidence.cjs" "$OUT"
