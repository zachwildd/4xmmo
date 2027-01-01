#!/bin/bash
# Take pictures of a 3D demo page, two at a time, with a dev server started for it and stopped after.
#   shot3d.sh galleass OUTDIR name '?look=realistic&turn=-2.3&tilt=0.3&zoom=16' [name query ...]
# An empty query '' is the page as it opens. Prints each different error once. A shader that fails draws nothing
# and typecheck does not see it, so read what this prints as well as the pictures. About 6 seconds a pair.
chrome='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
page=$1; mkdir -p "$2"; out=$(cd "$2" && pwd); shift 2
cd "$(git rev-parse --show-toplevel)" || exit 1
[ -e "demo/$page.html" ] || { echo "there is no demo/$page.html" >&2; exit 1; }
work=$(mktemp -d); port=5199
node_modules/.bin/vite --port $port --strictPort > "$work/vite.log" 2>&1 & server=$!
trap 'kill $server 2>/dev/null; wait $server 2>/dev/null; rm -rf "$work"' EXIT
for _ in $(seq 60); do curl -s -o /dev/null "localhost:$port/demo/$page.html" && break; sleep 0.25; done
kill -0 $server 2>/dev/null || { cat "$work/vite.log" >&2; exit 1; }
snap() {
  perl -e 'alarm 55; exec @ARGV' "$chrome" --headless --hide-scrollbars --enable-logging=stderr --use-angle=swiftshader --enable-unsafe-swiftshader \
    --user-data-dir="$work/$1" --window-size=1200,700 --virtual-time-budget=600 --screenshot="$out/$1.png" "http://localhost:$port/demo/$page.html$2" > "$work/$1.log" 2>&1
  grep -E 'CONSOLE.*(rror|not )|^ERROR:' "$work/$1.log" | sed -E 's/^\[[^]]*\] ?//' | cut -c1-220 | sort -u | head -6
  [ -s "$out/$1.png" ] && echo "wrote $out/$1.png"
}
# Wait for the pictures by name: a bare `wait` would wait for the server too, for ever.
while [ $# -gt 0 ]; do
  snap "$1" "$2" & a=$!
  if [ $# -gt 2 ]; then snap "$3" "$4" & wait $a $!; shift 4; else wait $a; shift $#; fi
done
