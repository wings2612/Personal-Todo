#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"

# 若传入 --app，则启动后端并尝试以无地址栏的独立桌面窗口打开（支持 Chrome / Edge）
if [ "${1:-}" = "--app" ]; then
  python3 backend/app.py &
  SERVER_PID=$!
  trap "kill $SERVER_PID 2>/dev/null || true" EXIT
  sleep 1
  if [ -d "/Applications/Google Chrome.app" ]; then
    open -na "Google Chrome" --args --app=http://127.0.0.1:8765
  elif [ -d "/Applications/Microsoft Edge.app" ]; then
    open -na "Microsoft Edge" --args --app=http://127.0.0.1:8765
  else
    open http://127.0.0.1:8765
  fi
  wait $SERVER_PID
else
  python3 backend/app.py
fi
