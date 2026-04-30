#!/usr/bin/env bash
set -euo pipefail

INSTALL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PORT="${PORT:-8765}"
DB_PATH="${DB_PATH:-$HOME/.claude/command-centre.db}"
CC_DIR="${CC_DIR:-$HOME/.claude}"
SYSTEMD_DIR="$HOME/.config/systemd/user"
SERVICE_NAME="com.commandcentre.dashboard"

NO_SYSTEMD=0
NO_OTEL=0
WITH_TELEGRAM=0

for arg in "$@"; do
  case $arg in
    --no-launchd|--no-systemd) NO_SYSTEMD=1 ;;
    --no-otel) NO_OTEL=1 ;;
    --with-telegram) WITH_TELEGRAM=1 ;;
    --no-telegram) ;;
  esac
done

echo ""
echo "Claude Code Command Centre — installer"
echo "======================================="
echo "  Install dir : $INSTALL_DIR"
echo "  Port        : $PORT"
echo "  DB path     : $DB_PATH"
echo ""

# ── 1. Check Bun ──────────────────────────────────────────────────────────────
if ! command -v bun &>/dev/null; then
  echo "Error: bun not found. Install from https://bun.sh and re-run."
  exit 1
fi

BUN_VER=$(bun --version)
BUN_MAJOR=$(echo "$BUN_VER" | cut -d. -f1)
BUN_MINOR=$(echo "$BUN_VER" | cut -d. -f2)
if [[ "$BUN_MAJOR" -lt 1 ]] || [[ "$BUN_MAJOR" -eq 1 && "$BUN_MINOR" -lt 1 ]]; then
  echo "Error: Bun ≥1.1 required (found $BUN_VER)"
  exit 1
fi
echo "✓ Bun $BUN_VER"

BUN_BIN=$(command -v bun)

# ── 2. Install server deps ─────────────────────────────────────────────────────
echo "Installing server dependencies..."
(cd "$INSTALL_DIR" && bun install --silent)
echo "✓ Server deps"

# ── 3. Build UI ────────────────────────────────────────────────────────────────
echo "Installing UI dependencies and building..."
(cd "$INSTALL_DIR/ui" && bun install --silent && bun run build --silent)
echo "✓ UI built → ui/dist/"

# ── 4. Symlink cc shim ─────────────────────────────────────────────────────────
LOCAL_BIN="$HOME/.local/bin"
mkdir -p "$LOCAL_BIN"
ln -sf "$INSTALL_DIR/cc" "$LOCAL_BIN/cc"
echo "✓ Symlinked cc → $LOCAL_BIN/cc"

if [[ ":$PATH:" != *":$LOCAL_BIN:"* ]]; then
  echo "  Note: $LOCAL_BIN is not in PATH. Add to ~/.bashrc or ~/.zshrc:"
  echo "    export PATH=\"\$HOME/.local/bin:\$PATH\""
fi

# ── 5. Initial sync ────────────────────────────────────────────────────────────
echo "Running initial session sync..."
PORT="$PORT" DB_PATH="$DB_PATH" CC_DIR="$CC_DIR" \
  bun run "$INSTALL_DIR/src/lib/sync_sessions.ts" 2>/dev/null || true
echo "✓ Initial sync done"

# ── 6. systemd unit ────────────────────────────────────────────────────────────
if [[ "$NO_SYSTEMD" -eq 0 ]] && command -v systemctl &>/dev/null; then
  mkdir -p "$SYSTEMD_DIR"
  SERVICE_FILE="$SYSTEMD_DIR/${SERVICE_NAME}.service"

  sed \
    -e "s|{{INSTALL_DIR}}|$INSTALL_DIR|g" \
    -e "s|{{BUN_BIN}}|$BUN_BIN|g" \
    -e "s|{{PORT}}|$PORT|g" \
    -e "s|{{DB_PATH}}|$DB_PATH|g" \
    -e "s|{{CC_DIR}}|$CC_DIR|g" \
    "$INSTALL_DIR/templates/systemd/${SERVICE_NAME}.service.template" \
    > "$SERVICE_FILE"

  systemctl --user daemon-reload
  systemctl --user enable --now "${SERVICE_NAME}.service"
  echo "✓ systemd unit enabled: ${SERVICE_NAME}"
else
  echo "  Skipping systemd (run ./cc start to launch manually)"
fi

# ── 7. OTEL setup ──────────────────────────────────────────────────────────────
if [[ "$NO_OTEL" -eq 0 ]]; then
  read -r -p "Configure OTEL in ~/.claude/settings.json now? (Y/n): " ans
  if [[ "${ans:-y}" =~ ^[Yy] ]]; then
    bun run "$INSTALL_DIR/src/scripts/setup_otel.ts"
  fi
fi

# ── 8. Telegram setup ──────────────────────────────────────────────────────────
if [[ "$WITH_TELEGRAM" -eq 1 ]]; then
  bun run "$INSTALL_DIR/src/scripts/setup_telegram.ts"
elif [[ "$NO_SYSTEMD" -eq 0 ]]; then
  read -r -p "Set up Telegram bridge now? (y/N): " ans
  if [[ "${ans:-n}" =~ ^[Yy] ]]; then
    bun run "$INSTALL_DIR/src/scripts/setup_telegram.ts"
  fi
fi

echo ""
echo "Installation complete!"
echo ""
echo "  Dashboard : http://127.0.0.1:$PORT"
echo "  Doctor    : cc doctor"
echo "  Logs      : cc logs"
echo ""
