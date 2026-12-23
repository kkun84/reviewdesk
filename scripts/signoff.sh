#!/usr/bin/env bash
#
# マージの前の検査を全部手元で動かし、通ったら今のコミットにマージの条件のsignoffを付ける。
# プルリクエストのCIの代わりなので、CIと同じ検査を動かす。Windowsだけは手元で確かめられない。
# Nixのe2eシェルの中で、pushした後に動かす。ghでのログインが必要。
set -euo pipefail

cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."

commit="$(git rev-parse HEAD)"

# 検査の間に作業ツリーが変わると、検査した中身とコミットの中身が食い違うので、前と後の両方で確かめる。
require_clean_commit() {
  if [ -n "$(git status --porcelain)" ] || [ "$(git rev-parse HEAD)" != "${commit}" ]; then
    echo "error: 作業ツリーが${commit}と一致しません。コミットしてpushしてから、やり直してください" >&2
    exit 1
  fi
}

require_clean_commit

if ! gh api "repos/{owner}/{repo}/commits/${commit}" --silent; then
  echo "error: ${commit}がGitHubにありません。pushしてから、やり直してください" >&2
  exit 1
fi

# ブランチだけで検査が通っても、先にマージされた変更と合わせると落ちることがある。
git fetch --quiet origin main
if ! git merge-base --is-ancestor FETCH_HEAD "${commit}"; then
  echo "error: 今のmainを取り込んでいません。git merge origin/mainで取り込み、pushしてから、やり直してください" >&2
  exit 1
fi

pnpm install --frozen-lockfile
pnpm check-env
pnpm check
shellcheck scripts/*.sh
actionlint
xvfb-run -a pnpm test:e2e

require_clean_commit

gh api "repos/{owner}/{repo}/statuses/${commit}" --silent \
  -f state=success -f context=signoff -f description="手元でpnpm checkとE2Eが成功"
echo "${commit}にsignoffを付けました"
