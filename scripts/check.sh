#!/usr/bin/env bash
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

if [[ $# == 0 ]]; then
  npm test
  npm run build
  exit
fi
if [[ $# != 1 || $1 != --mac || $(uname -s) != Darwin ]]; then
  echo "Use bash scripts/check.sh for web, or add --mac on macOS for native recovery." >&2
  exit 2
fi

# Build both sides from committed source. Preserve the caller's app, build
# products and work/upgrade-native directory even when a check is interrupted.
export LUMEN_OLD_REV=d789c1630f0f49b628f1844cb9712ad16eede7f5
git cat-file -e "$LUMEN_OLD_REV^{commit}"
candidate=$(git rev-parse HEAD)
mkdir -p .local/tmp
run=$(mktemp -d "$PWD/.local/tmp/mac-study.XXXXXXXX")
export CARGO_TARGET_DIR="$run/target"
export LUMEN_OLD_APP="$run/previous/lumen-desktop"
export LUMEN_NEW_APP="$run/current/lumen-desktop"
echo "Checking $LUMEN_OLD_REV -> $candidate in $run"
mkdir "$run/previous"
git archive "$LUMEN_OLD_REV" | tar -xf - -C "$run/previous"

build_proof() (
  cd "$1"
  npm ci --ignore-scripts --no-audit --no-fund
  npm run build
  npm run tauri -- build --no-bundle --features proof --config src-tauri/tauri.proof.conf.json -- --locked
  cp "$CARGO_TARGET_DIR/release/lumen-desktop" ./lumen-desktop
)
build_proof "$run/previous"
git clone --quiet --shared --no-checkout . "$run/current"
git -C "$run/current" checkout --quiet --detach "$candidate"
build_proof "$run/current"

cd "$run/current"
if cmp -s "$LUMEN_OLD_APP" "$LUMEN_NEW_APP"; then
  echo "Both binaries are identical. Check the two build inputs." >&2
  exit 1
fi
# Still exercise recovery if an unrelated file-study assertion fails.
status=0
node scripts/verify/tauri-file-study-proof.mjs "$LUMEN_NEW_APP" || status=1
node scripts/verify/tauri-upgrade-proof.mjs || status=1
exit "$status"
