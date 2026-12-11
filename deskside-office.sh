#!/usr/bin/env bash
# Deskside Office launcher (bash): Git Bash on Windows, macOS, Linux.
# Starts the server and opens the office in its own Chrome app window.
#
#   ./deskside-office.sh              open the office
#   ./deskside-office.sh --mock       try it without Claude Code
#   ./deskside-office.sh --no-window  server only, print the URL
#   ./deskside-office.sh stop         stop a server left running
#
# Env: DESKSIDE_PORT (default 4173), CHROME_PATH (custom Chrome/Chromium/Edge path)

set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DATA="$ROOT/data"
mkdir -p "$DATA"
BASE_PORT="${DESKSIDE_PORT:-${AGENT_OFFICE_PORT:-4173}}"   # AGENT_OFFICE_PORT: the name before the rename
MOCK=""
WINDOW=1
CMD="open"
for a in "$@"; do
  case "$a" in
    --mock) MOCK="--mock" ;;
    --no-window) WINDOW=0 ;;
    stop) CMD="stop" ;;
    -h|--help) sed -n '2,11p' "$0"; exit 0 ;;
    *) echo "ไม่รู้จักตัวเลือก: $a (ดู --help)"; exit 1 ;;
  esac
done

case "$(uname -s)" in
  MINGW*|MSYS*|CYGWIN*) OS=windows ;;
  Darwin) OS=mac ;;
  *) OS=linux ;;
esac

say()  { printf '\033[1;33m▸\033[0m %s\n' "$*"; }
ok()   { printf '\033[1;32m✓\033[0m %s\n' "$*"; }
fail() { printf '\033[1;31m✗\033[0m %s\n' "$*" >&2; exit 1; }

ping_port() { curl -s -m 1 "http://127.0.0.1:$1/api/ping" 2>/dev/null | grep -qE '"(deskside|agent)-office"'; }
port_free() { node -e "require('net').createServer().once('error',()=>process.exit(1)).listen($1,'127.0.0.1',function(){this.close(()=>process.exit(0))})" 2>/dev/null; }
find_running() { for p in $(seq "$BASE_PORT" $((BASE_PORT + 10))); do ping_port "$p" && { echo "$p"; return 0; }; done; return 1; }

if [ "$CMD" = "stop" ]; then
  if p=$(find_running); then
    curl -s -m 3 -X POST "http://127.0.0.1:$p/api/shutdown" >/dev/null && ok "ปิด Deskside Office ที่พอร์ต $p แล้ว"
  else
    say "ไม่มี Deskside Office ทำงานอยู่"
  fi
  exit 0
fi

# --- requirements ---
command -v node >/dev/null 2>&1 || fail "ยังไม่ได้ติดตั้ง Node.js (ต้องเวอร์ชัน 22 ขึ้นไป) ดาวน์โหลดที่ https://nodejs.org"
NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]')
[ "$NODE_MAJOR" -ge 22 ] 2>/dev/null || fail "Node.js เวอร์ชัน $(node -v) เก่าไป ต้อง 22 ขึ้นไป ดาวน์โหลดที่ https://nodejs.org"
command -v curl >/dev/null 2>&1 || fail "ไม่พบคำสั่ง curl"

find_chrome() {
  if [ -n "${CHROME_PATH:-}" ] && [ -x "$CHROME_PATH" ]; then echo "$CHROME_PATH"; return 0; fi
  local c=()
  case "$OS" in
    windows)
      local pf pf86 lad
      pf=$(cygpath -u "${PROGRAMFILES:-C:\\Program Files}" 2>/dev/null)
      pf86=$(cygpath -u "$(printenv 'ProgramFiles(x86)' || echo 'C:\Program Files (x86)')" 2>/dev/null)
      lad=$(cygpath -u "${LOCALAPPDATA:-}" 2>/dev/null)
      c=("$pf/Google/Chrome/Application/chrome.exe" "$pf86/Google/Chrome/Application/chrome.exe" "$lad/Google/Chrome/Application/chrome.exe" \
         "$pf86/Microsoft/Edge/Application/msedge.exe" "$pf/Microsoft/Edge/Application/msedge.exe") ;;
    mac)
      c=("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" "$HOME/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
         "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge") ;;
    linux)
      for n in google-chrome google-chrome-stable chromium chromium-browser microsoft-edge; do command -v "$n" >/dev/null 2>&1 && c+=("$(command -v "$n")"); done ;;
  esac
  for p in "${c[@]}"; do [ -n "$p" ] && [ -x "$p" ] && { echo "$p"; return 0; }; done
  return 1
}

# --- server ---
SERVER_PID=""
if PORT=$(find_running); then
  ok "Deskside Office ทำงานอยู่แล้วที่พอร์ต $PORT"
else
  PORT=""
  for p in $(seq "$BASE_PORT" $((BASE_PORT + 10))); do port_free "$p" && { PORT=$p; break; }; done
  [ -n "$PORT" ] || fail "พอร์ต $BASE_PORT-$((BASE_PORT + 10)) ถูกใช้อยู่ทั้งหมด"
  if [ ! -d "$ROOT/node_modules/ws" ] || [ ! -d "$ROOT/node_modules/node-ical" ] || [ ! -d "$ROOT/node_modules/three" ] || [ ! -d "$ROOT/node_modules/monaco-editor" ] || [ ! -d "$ROOT/node_modules/@mediapipe/tasks-vision" ]; then
    say "ติดตั้งครั้งแรก รอสักครู่…"
    (cd "$ROOT" && npm install --no-audit --no-fund) || fail "npm install ไม่สำเร็จ"
  fi
  say "เปิดเซิร์ฟเวอร์ที่พอร์ต $PORT"
  (cd "$ROOT" && PORT="$PORT" HOST=127.0.0.1 exec node server.js $MOCK) >"$DATA/server.log" 2>"$DATA/server-error.log" &
  SERVER_PID=$!
  for _ in $(seq 1 150); do
    ping_port "$PORT" && break
    kill -0 "$SERVER_PID" 2>/dev/null || { cat "$DATA/server-error.log" >&2; fail "เซิร์ฟเวอร์ปิดตัวไปก่อนพร้อมใช้งาน (ดู data/server-error.log)"; }
    sleep 0.2
  done
  ping_port "$PORT" || fail "เซิร์ฟเวอร์ไม่ตอบใน 30 วินาที (ดู data/server-error.log)"
  ok "พร้อมแล้ว http://127.0.0.1:$PORT"
fi
URL="http://127.0.0.1:$PORT/"

stop_server() {
  curl -s -m 3 -X POST "http://127.0.0.1:$PORT/api/shutdown" >/dev/null 2>&1
  if [ -n "$SERVER_PID" ]; then
    for _ in $(seq 1 30); do kill -0 "$SERVER_PID" 2>/dev/null || break; sleep 0.2; done
    kill "$SERVER_PID" 2>/dev/null
  fi
  ok "ปิด Deskside Office แล้ว"
}
trap 'echo; stop_server; exit 0' INT TERM

if [ "$WINDOW" = 0 ]; then
  say "โหมดไม่เปิดหน้าต่าง: เปิด $URL ในเบราว์เซอร์ กด Ctrl+C เพื่อปิด"
  # the server restarts itself when its code changes (new pid), so keep going while the port answers
  wait "$SERVER_PID" 2>/dev/null; while ping_port "$PORT"; do sleep 2; done
  exit 0
fi

# --- app window ---
CHROME=$(find_chrome) || { say "ไม่พบ Chrome ตั้ง CHROME_PATH หรือเปิด $URL เองในเบราว์เซอร์ กด Ctrl+C เพื่อปิด"; wait; exit 0; }
PROFILE="$DATA/chrome"
[ "$OS" = windows ] && PROFILE=$(cygpath -w "$PROFILE")

open_window() {
  local t0=$SECONDS
  "$CHROME" --app="$URL" --user-data-dir="$PROFILE" --no-first-run --no-default-browser-check \
    --window-size=1440,900 --start-fullscreen --disable-features=Translate >/dev/null 2>&1
  # If Chrome handed the window to an already-open instance it returns at once; wait for that window instead.
  if [ $((SECONDS - t0)) -lt 4 ]; then
    while profile_in_use; do sleep 2; done
  fi
}
profile_in_use() {
  case "$OS" in
    windows)
      local n
      n=$(powershell.exe -NoProfile -Command "\$p='$PROFILE'; @(Get-CimInstance Win32_Process -Filter \"Name='chrome.exe' OR Name='msedge.exe'\" | Where-Object { \$_.CommandLine -and \$_.CommandLine.Contains(\$p) }).Count" 2>/dev/null | tr -dc '0-9')
      [ "${n:-0}" -gt 0 ] ;;
    *) pgrep -f -- "--user-data-dir=$PROFILE" >/dev/null 2>&1 ;;
  esac
}

ok "เปิดหน้าต่าง Deskside Office ด้วย $(basename "$CHROME")"
echo "   ปิดหน้าต่างเมื่อเลิกใช้ หรือกด Ctrl+C ที่นี่"
while true; do
  open_window
  BUSY=$(curl -s -m 3 "http://127.0.0.1:$PORT/api/busy" 2>/dev/null || echo '{}')
  if echo "$BUSY" | grep -q '"busy":true'; then
    WHO=$(echo "$BUSY" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const j=JSON.parse(s);console.log(j.working.length?j.working.join(", "):"มีงานรอคิวหรือมีประชุมอยู่")}catch{console.log("")}})')
    echo
    say "พนักงานยังทำงานอยู่: $WHO"
    echo "   [y] หยุดทุกงานแล้วปิด"
    echo "   [o] เปิดหน้าต่างอีกครั้ง"
    echo "   [Enter] ให้ทำงานต่อเบื้องหลัง (terminal นี้ต้องเปิดค้างไว้ กด Ctrl+C เมื่ออยากปิด)"
    read -r -p "   เลือก: " ans
    case "$ans" in
      y|Y) stop_server; exit 0 ;;
      o|O) continue ;;
      *) say "ทำงานต่อเบื้องหลังที่ $URL"
         read -r -p "   กด Enter เพื่อเปิดหน้าต่างอีกครั้ง หรือ Ctrl+C เพื่อปิด " _
         continue ;;
    esac
  fi
  stop_server
  exit 0
done
