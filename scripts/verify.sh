#!/usr/bin/env bash
set -euo pipefail

export CI=true

if [ -z "${VSCODE_EXECUTABLE:-}" ]; then
  echo "E2Eの環境ではありません。nix develop .#e2e --command pnpm verify で動かしてください。" >&2
  exit 1
fi

if [ -n "$(git status --porcelain)" ]; then
  echo "コミットしていない変更があります。コミットしてから、もう一度動かしてください。" >&2
  exit 1
fi

git fetch --quiet origin main
if ! git merge-base --is-ancestor FETCH_HEAD HEAD; then
  echo "最新のmainが入っていません。mainを取り込んでから、もう一度動かしてください。" >&2
  exit 1
fi

tree="$(git rev-parse 'HEAD^{tree}')"

pnpm install --frozen-lockfile
pnpm check
actionlint
shellcheck scripts/*.sh scripts/runtimes/*.sh
xvfb-run -a pnpm test:e2e

if [ -n "$(git status --porcelain)" ] || [ "$(git rev-parse 'HEAD^{tree}')" != "$tree" ]; then
  echo "検査の間にファイルが変わりました。もう一度動かしてください。" >&2
  exit 1
fi

git commit --quiet --no-verify --allow-empty --message "手元の検査を全部通した" --trailer "Verified-tree: $tree"
echo "検査を全部通し、記録のコミットを足しました。pushしてください。"
