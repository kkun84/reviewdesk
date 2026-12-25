#!/usr/bin/env bash
set -euo pipefail

commit="${1:-HEAD}"

if [ "$(git show --no-patch --format='%(trailers:key=Verified-tree,valueonly,separator=)' "$commit")" = "$(git rev-parse "$commit^{tree}")" ]; then
  exit 0
fi

echo "::error title=手元の検査の記録がありません::最新のmainを取り込み、nix develop .#e2e --command pnpm verify を動かしてから、pushしてください。検査の後に中身を変えた時も、もう一度要ります。手元で動かせない時は、gh workflow run ci.yml --ref <ブランチ> で全部の検査を動かし、通った後で、落ちたこのジョブを再実行してください。"
exit 1
