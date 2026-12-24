#!/usr/bin/env bash
# 同じ中身で前に通った検査を、CIでもう一度動かさないための判定。ci.ymlのcheck (Linux)が、最初に動かす。
#
# 検査ごとに、結果に届くファイルのハッシュから、印の名前(passed-<検査>-<ハッシュ>)を作る。
# ci.ymlは、検査が通ったら、この名前の成果物を残す。同じ名前の成果物があれば、同じ中身で前に通っている。
# キャッシュでなく成果物に残す。PRの実行が残したキャッシュは、mainと他のPRの実行からは読めない。
# フォークからのPRが残した印は、書き換えたワークフローでも作れるので、使わない。
#
# 検査ごとに、動かすか(<検査>=true|false)と、印の名前(<検査>_mark=...)を標準出力に書く。
# REUSE=falseの時と、印を調べられない時は、全部動かす。
set -euo pipefail

# どの検査の結果にも届かないか、Linuxのlintとテストだけで足りるファイル。
documents='^(docs|examples|\.github/settings)/|^(?!.*/).+\.md$|^\.github/(dependabot|workflows/(mutation|security))\.yml$'

# 検査の結果に届かないファイル。ここに無いファイルは届くとみなすので、新しい種類のファイルは動かす側になる。
unrelated() {
  case "$1" in
  linux) echo '^$' ;;
  windows) echo "$documents" ;;
  e2e) echo "$documents|^scripts/(lint|mutation-summary)/|^(src|scripts)/.*\.test\.ts$|^mutator\.[a-z]+\.json$" ;;
  runtimes_*) echo "$documents|^(e2e|l10n|skills|tools)/|^src/(layers/(vscode|web)|entrypoints/(extension|web))/|^src/.*\.test\.ts$|^scripts/(?!runtimes|skill-scripts)|^mutator\.[a-z]+\.json$" ;;
  nix) echo '^(?!flake\.(nix|lock)$)' ;;
  esac
}

# git ls-treeの1件は「種類とハッシュ、タブ、パス」のNUL区切りなので、パスの始まりを表す^をタブに読み替える。
# 日本語や引用符のあるパスは、-zが無いか、--formatを使うと、引用符で囲まれて一致しなくなる。
mark() {
  local pattern hash
  pattern="$(unrelated "$1")"
  hash="$(git ls-tree -r -z HEAD | grep -zvP "${pattern//^/\\t}" | sha256sum)"
  echo "passed-${1//_/-}-${hash:0:40}"
}

passed() {
  [ "${REUSE:-true}" = true ] || return 1
  gh api "repos/$GITHUB_REPOSITORY/actions/artifacts?name=$1&per_page=100" \
    --jq '.artifacts[] | select(.expired == false and .workflow_run.head_repository_id == .workflow_run.repository_id) | .name' |
    grep -qxF "$1"
}

for check in linux e2e nix runtimes_linux windows runtimes_windows; do
  name="$(mark "$check")"
  echo "${check}_mark=$name"
  if passed "$name"; then echo "$check=false"; else echo "$check=true"; fi
done
