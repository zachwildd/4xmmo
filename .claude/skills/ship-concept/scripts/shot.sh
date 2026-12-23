#!/bin/bash
# Take a picture of a page, or of one band of it, 1500 pixels wide. Prints any error the page logged.
#   shot.sh page.html out.png HEIGHT          the first HEIGHT pixels
#   shot.sh page.html out.png HEIGHT TOP      HEIGHT pixels starting TOP pixels down
# PAGE_QUERY='?nautilus' adds a query to the page's address.
chrome='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
page=$(cd "$(dirname "$1")" && pwd)/$(basename "$1"); out=$(cd "$(dirname "$2")" && pwd)/$(basename "$2"); high=$3; top=${4:-0}
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
snap() { "$chrome" --headless --disable-gpu --hide-scrollbars --enable-logging=stderr --user-data-dir="$work/profile" --window-size=1500,"$3" --screenshot="$2" "$1" 2>&1 | grep CONSOLE; }
snap "file://$page$PAGE_QUERY" "$work/whole.png" $((top + high))
echo "<body style='margin:0;background:url(whole.png) 0 -${top}px no-repeat'>" > "$work/band.html"
snap "file://$work/band.html" "$out" "$high"
[ -s "$out" ] && echo "wrote $out"
