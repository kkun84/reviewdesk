#!/bin/sh
# nodeがあればreviewdesk.mjsを、無ければPython 3のreviewdesk.pyを動かす。
set -eu

scripts=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)

# reviewdesk.mjsが使う関数の無い古いnodeは使わない。
if [ -f "$scripts/reviewdesk.mjs" ] && node -e 'process.exit([].toSorted ? 0 : 1)' >/dev/null 2>&1; then
  exec node "$scripts/reviewdesk.mjs" "$@"
fi

for python in python3 python; do
  if "$python" -c 'import sys; sys.exit(sys.version_info < (3, 8))' >/dev/null 2>&1; then
    exec "$python" "$scripts/reviewdesk.py" "$@"
  fi
done

printf '{\n  "ok": false,\n  "error": "Node.js 20以降かPython 3.8以降が必要です"\n}\n'
exit 1
