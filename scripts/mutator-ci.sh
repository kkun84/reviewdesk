#!/usr/bin/env bash
#
# CIのmizchi/mutatorのActionが、Nixの開発環境の中で呼ぶ。
# package.jsonで固定したmutatorを動かし、文字の要約を$RUNNER_TEMP/mutator.txtにも残す。
# 差分の対象の数、実際に動かした数、判定を使い回した数、時間の上限で始めなかった数は、
# JSONのレポートに無く、この要約にしか無い。ジョブの概要を書くステップが読む。
set -euo pipefail

node_modules/.bin/mutator "$@" | tee "$RUNNER_TEMP/mutator.txt"
