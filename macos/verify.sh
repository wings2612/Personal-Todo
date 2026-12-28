#!/bin/bash
set -euo pipefail
out=$(mktemp)
err=$(mktemp)
trap 'rm -f "$out" "$err"' EXIT
open -n -W --stdout "$out" --stderr "$err" "dist/Ws To-Do.app" --args --ws-smoke-test || true
cat "$out"
if grep -q 'Sandboxed timeline and SQLite round trip passed' "$out"; then
  echo "::notice::Sandboxed timeline and SQLite round trip passed"
  exit 0
fi
tail -10 "$err" | cut -c1-400 | while read -r line; do echo "::warning::$line"; done
/usr/bin/log show --last 90s --style compact --predicate 'process == "WsTodo" OR process BEGINSWITH "com.apple.WebKit" OR eventMessage CONTAINS "WebContent"' |
  grep -Ei 'error|fail|deny|crash|terminated|sandbox|invalid|fault' | tail -20 | cut -c1-450 |
  while read -r line; do echo "::warning::$line"; done
exit 1
