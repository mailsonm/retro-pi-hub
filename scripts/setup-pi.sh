#!/usr/bin/env bash
# ==============================================================================
# Retro-Pi Hub - Automated Turnkey Setup for Raspberry Pi 3B / RetroPie
# Author: Mailson Maia Alves
# ==============================================================================
set -e

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
USER_NAME="${SUDO_USER:-$USER}"

echo "=========================================================="
echo "🎮  RETRO-PI HUB - AUTOMATED RASPBERRY PI SETUP  🎮"
echo "=========================================================="
echo "Repository Path: $REPO_DIR"
echo "Target User:     $USER_NAME"
echo ""

# 1. Check or install Node.js 20+ LTS
NODE_VERSION="v20.18.0"
ARCH="$(uname -m)"
case "$ARCH" in
    armv7l)
        NODE_ARCH="armv7l"
        ;;
    aarch64|arm64)
        NODE_ARCH="arm64"
        ;;
    x86_64)
        NODE_ARCH="x64"
        ;;
    *)
        echo "Error: Unsupported CPU architecture '$ARCH' for Node.js binary installation." >&2
        exit 1
        ;;
esac

if ! command -v node >/dev/null 2>&1 || [ "$(node -v | cut -d'v' -f2 | cut -d'.' -f1)" -lt 20 ]; then
    echo "==> Node.js 20+ not detected. Installing Node.js ${NODE_VERSION} (${NODE_ARCH})..."
    curl -fsSL "https://nodejs.org/dist/${NODE_VERSION}/node-${NODE_VERSION}-linux-${NODE_ARCH}.tar.xz" | sudo tar -xJ --strip-components=1 -C /usr/local
else
    echo "==> Node.js detected: $(node -v) (npm $(npm -v))"
fi

# 2. Provision self-hosted EmulatorJS assets (offline/air-gapped runtime)
EMULATORJS_DIR="$REPO_DIR/public/emulatorjs"
EMULATORJS_VERSION="${EMULATORJS_VERSION:-4.2.2}"
EMULATORJS_URL="https://github.com/EmulatorJS/EmulatorJS/releases/download/v${EMULATORJS_VERSION}/${EMULATORJS_VERSION}.7z"

if [ -f "$EMULATORJS_DIR/loader.js" ]; then
    echo "==> Self-hosted EmulatorJS assets already present at $EMULATORJS_DIR"
else
    echo "==> Provisioning self-hosted EmulatorJS v${EMULATORJS_VERSION} into $EMULATORJS_DIR..."
    mkdir -p "$EMULATORJS_DIR"
    TMP_EJS_ARCHIVE="$(mktemp /tmp/emulatorjs-XXXXXX.7z)"

    if ! command -v 7z >/dev/null 2>&1 && command -v apt-get >/dev/null 2>&1; then
        echo "==> Installing p7zip-full to extract EmulatorJS release archive..."
        sudo apt-get update -qq && sudo apt-get install -y p7zip-full >/dev/null 2>&1 || true
    fi

    if command -v 7z >/dev/null 2>&1 && curl -fsSL --connect-timeout 10 "$EMULATORJS_URL" -o "$TMP_EJS_ARCHIVE"; then
        TMP_EJS_EXTRACT="$(mktemp -d /tmp/emulatorjs-extract-XXXXXX)"
        7z x -y "$TMP_EJS_ARCHIVE" -o"$TMP_EJS_EXTRACT" >/dev/null
        if [ -d "$TMP_EJS_EXTRACT/data" ]; then
            cp -a "$TMP_EJS_EXTRACT/data/." "$EMULATORJS_DIR/"
        else
            cp -a "$TMP_EJS_EXTRACT/." "$EMULATORJS_DIR/"
        fi
        rm -rf "$TMP_EJS_EXTRACT" "$TMP_EJS_ARCHIVE"
        echo "==> Self-hosted EmulatorJS assets installed at $EMULATORJS_DIR"
    else
        rm -f "$TMP_EJS_ARCHIVE"
        echo "WARNING: Could not download/extract EmulatorJS v${EMULATORJS_VERSION} (offline or '7z' missing)."
        echo "For 100% air-gapped operation, manually copy the EmulatorJS 'data/' contents"
        echo "(loader.js, emulator.min.js, cores/, localization/) into:"
        echo "  $EMULATORJS_DIR/"
        echo "Release archive URL (download on another machine):"
        echo "  $EMULATORJS_URL"
    fi
fi

# 3. Build monorepo packages
echo "==> Installing npm workspace dependencies..."
cd "$REPO_DIR"
npm install

echo "==> Building shared contracts, client UI, and server daemon..."
npm run build -w packages/shared
npm run build -w packages/client
npm run build -w packages/server

# 4. Install RetroPie runcommand hooks
echo "==> Installing RetroPie TV Session hooks..."
sudo bash "$REPO_DIR/scripts/install-retropie-hooks.sh"

# 5. Install systemd service
echo "==> Configuring systemd service..."
sudo cp "$REPO_DIR/scripts/retropi-hub.service" /etc/systemd/system/retropi-hub.service
# Adjust working directory and user if not default 'pi'
if [ "$USER_NAME" != "pi" ]; then
    sudo sed -i "s|User=pi|User=$USER_NAME|g" /etc/systemd/system/retropi-hub.service
    sudo sed -i "s|Group=pi|Group=$USER_NAME|g" /etc/systemd/system/retropi-hub.service
    sudo sed -i "s|/home/pi/retro-pi-hub|$REPO_DIR|g" /etc/systemd/system/retropi-hub.service
fi

sudo systemctl daemon-reload
sudo systemctl enable retropi-hub.service
sudo systemctl restart retropi-hub.service

echo ""
echo "=========================================================="
echo "🎉  SETUP COMPLETED SUCCESSFULLY!  🎉"
echo "=========================================================="
echo "The Retro-Pi Hub service is running in the background."
echo "Check status anytime with:"
echo "  sudo systemctl status retropi-hub.service"
echo ""
echo "Access from any smartphone, tablet or PC on your Wi-Fi:"
IP_ADDR=$(hostname -I | awk '{print $1}')
echo "👉 http://${IP_ADDR}:3000"
echo "=========================================================="
