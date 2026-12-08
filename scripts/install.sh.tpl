#!/bin/sh
# __BRAND__ installer for macOS and Linux: the terminal agent (as `__CLI__`) and the wallet (one HTML file).
# Every download is checked against SHA256SUMS; nothing is installed if one doesn't match. No admin rights needed.
set -eu
BASE="__ORIGIN__/release"
BIN="$HOME/.local/bin"; WALLET_DIR="$HOME/__BRAND__"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
fetch() { curl -fsSL "$1" -o "$2"; }
sha() { if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi; }
check() { want="$(grep "  $1\$" "$TMP/SHA256SUMS" | cut -d' ' -f1)"; got="$(sha "$TMP/$1")"
  if [ -z "$want" ] || [ "$want" != "$got" ]; then echo "The download doesn't match its checksum. Nothing was installed."; exit 1; fi; }

OS="$(uname -s)"; ARCH="$(uname -m)"
case "$OS-$ARCH" in
  Linux-x86_64) AGENT="__CLI__-agent-linux-x64";; Linux-aarch64|Linux-arm64) AGENT="__CLI__-agent-linux-arm64";;
  Darwin-*) AGENT="";; *) echo "Unsupported system: $OS $ARCH"; exit 1;;
esac
fetch "$BASE/SHA256SUMS" "$TMP/SHA256SUMS"
case "$OS" in Darwin) PKG="__CLI__-macos.zip";; *) PKG="__CLI__-linux.tar.gz";; esac
fetch "$BASE/$PKG" "$TMP/$PKG"; check "$PKG"
mkdir -p "$WALLET_DIR" "$BIN"
if [ "$OS" = Darwin ]; then (cd "$TMP" && unzip -oq "$PKG"); else tar xzf "$TMP/$PKG" -C "$TMP"; fi
cp "$TMP/__BRAND__.html" "$WALLET_DIR/__BRAND__.html"

if [ -n "$AGENT" ]; then
  fetch "$BASE/$AGENT" "$TMP/$AGENT"; check "$AGENT"
  cp "$TMP/$AGENT" "$BIN/__CLI__"; chmod +x "$BIN/__CLI__"
else
  # macOS: the agent installs through npm (it needs Node 20 or newer).
  if ! command -v npm >/dev/null 2>&1; then echo "The wallet is installed at $WALLET_DIR/__BRAND__.html. For the agent on macOS, install Node 20+ (https://nodejs.org) and run this again."; exit 0; fi
  fetch "$BASE/__CLI__-agent.tgz" "$TMP/__CLI__-agent.tgz"; check "__CLI__-agent.tgz"
  npm install -g --prefix "$HOME/.local" "$TMP/__CLI__-agent.tgz" >/dev/null
fi
if [ "$OS" = Linux ] && [ -d "$HOME/.local/share/applications" ]; then
  printf '[Desktop Entry]\nType=Application\nName=__BRAND__\nExec=xdg-open %s\nTerminal=false\n' "$WALLET_DIR/__BRAND__.html" > "$HOME/.local/share/applications/__CLI__.desktop" || true
fi
case ":$PATH:" in *":$BIN:"*) ;; *)
  for rc in "$HOME/.zshrc" "$HOME/.bashrc" "$HOME/.profile"; do [ -f "$rc" ] && { grep -q '.local/bin' "$rc" || echo 'export PATH="$HOME/.local/bin:$PATH"' >> "$rc"; }; done
  echo "Added $BIN to your PATH. Open a new terminal.";;
esac
echo "Installed. Type __CLI__ in a project folder; __CLI__ wallet opens the wallet ($WALLET_DIR/__BRAND__.html)."
