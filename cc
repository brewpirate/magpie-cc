#!/usr/bin/env bash
# Claude Code Command Centre launcher
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PID_FILE="$SCRIPT_DIR/.tmp/cc.pid"
LOG_FILE="$SCRIPT_DIR/.tmp/cc.log"
mkdir -p "$SCRIPT_DIR/.tmp"

cmd="${1:-help}"

_is_running() {
  [[ -f "$PID_FILE" ]] && kill -0 "$(cat "$PID_FILE")" 2>/dev/null
}

case "$cmd" in
  start)
    if _is_running; then
      echo "Command Centre already running (PID $(cat "$PID_FILE"))"
      exit 0
    fi
    nohup bun run "$SCRIPT_DIR/src/index.ts" >> "$LOG_FILE" 2>&1 &
    echo $! > "$PID_FILE"
    sleep 1
    if _is_running; then
      echo "Started (PID $(cat "$PID_FILE")) → http://127.0.0.1:${PORT:-8765}"
    else
      echo "Failed to start — check $LOG_FILE"
      exit 1
    fi
    ;;

  stop)
    if _is_running; then
      kill "$(cat "$PID_FILE")" && rm -f "$PID_FILE"
      echo "Stopped"
    else
      echo "Not running"
    fi
    ;;

  restart)
    "$0" stop || true
    sleep 1
    "$0" start
    ;;

  status)
    if _is_running; then
      echo "Running (PID $(cat "$PID_FILE"))"
    else
      echo "Not running"
    fi
    ;;

  logs)
    tail -f "$LOG_FILE"
    ;;

  sync)
    curl -s -X POST "http://127.0.0.1:${PORT:-8765}/api/sync" | jq .
    ;;

  doctor)
    bun run "$SCRIPT_DIR/src/scripts/doctor.ts"
    ;;

  setup-otel)
    bun run "$SCRIPT_DIR/src/scripts/setup_otel.ts"
    ;;

  setup-telegram)
    bun run "$SCRIPT_DIR/src/scripts/setup_telegram.ts"
    ;;

  build)
    (cd "$SCRIPT_DIR/ui" && bun run build)
    echo "UI built → ui/dist/"
    ;;

  help|--help|-h)
    cat <<'EOF'
Claude Code Command Centre

Usage: cc <command>

Commands:
  start       Start the dashboard server in the background
  stop        Stop the server
  restart     Restart the server
  status      Show server status
  logs        Tail the server log
  sync        Trigger a manual session sync
  doctor      Run health checks
  setup-otel      Interactive OTEL configuration wizard
  setup-telegram  Interactive Telegram bot configuration wizard
  build       Rebuild the UI (ui/dist/)
  help        Show this help

Environment:
  PORT        Server port (default: 8765)
  DB_PATH     SQLite database path (default: ~/.claude/command-centre.db)
  CC_DIR      Claude config directory (default: ~/.claude)
EOF
    ;;

  *)
    echo "Unknown command: $cmd"
    "$0" help
    exit 1
    ;;
esac
