#!/bin/sh
# Builds the program for this computer into bin/<platform>/, where
# plugin.toml expects it. For another computer, pass its Rust target, e.g.
#   ./build.sh x86_64-pc-windows-msvc
set -e
cd "$(dirname "$0")"
TARGET="${1:-$(rustc -vV | sed -n 's/^host: //p')}"
case "$TARGET" in
  x86_64-unknown-linux-gnu) OUT=bin/linux-x64/agent-mcp ;;
  aarch64-unknown-linux-gnu) OUT=bin/linux-arm64/agent-mcp ;;
  x86_64-pc-windows-msvc) OUT=bin/win-x64/agent-mcp.exe ;;
  aarch64-pc-windows-msvc) OUT=bin/win-arm64/agent-mcp.exe ;;
  x86_64-apple-darwin) OUT=bin/mac-x64/agent-mcp ;;
  aarch64-apple-darwin) OUT=bin/mac-arm64/agent-mcp ;;
  *) echo "no place for $TARGET in plugin.toml" >&2; exit 1 ;;
esac
TARGET_DIR="${CARGO_TARGET_DIR:-target}"
cargo build --release --target "$TARGET"
mkdir -p "$(dirname "$OUT")"
EXE=agent-mcp
case "$TARGET" in *windows*) EXE=agent-mcp.exe ;; esac
cp "$TARGET_DIR/$TARGET/release/$EXE" "$OUT"
ls -l "$OUT"
