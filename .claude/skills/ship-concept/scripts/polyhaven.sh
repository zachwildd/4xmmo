#!/bin/bash
# Find photographed textures on Poly Haven, all CC0, and fetch them.
#   polyhaven.sh search 'plank|deck'                 names and tags that match
#   polyhaven.sh sheet OUTDIR name name ...          small colour pictures and one page, sheet.html, to look at them together
#   polyhaven.sh fetch OUTDIR name name ...          1K colour, bump, roughness and, where there is one, metal maps
get() { curl -sf -m 60 -A 'reference-image-fetch/1.0' "$@"; }
export -f get
map() { get -o "$1/$2_$3.jpg" "https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/$2/$2_$3_1k.jpg" || echo "no $3 map: $2"; }
export -f map
case "$1" in
  search)
    get 'https://api.polyhaven.com/assets?t=textures' | python3 -I -c '
import sys, json, re
for name, a in sorted(json.load(sys.stdin).items()):
    if re.search(sys.argv[1], " ".join([name] + a.get("tags", []) + a.get("categories", []))): print(name, "|", ", ".join(a.get("tags", []))[:90])' "$2" ;;
  sheet)
    d=$2; shift 2; mkdir -p "$d"
    for n in "$@"; do echo "$d $n diff"; done | xargs -P 6 -L 1 bash -c 'map "$0" "$1" "$2"'
    { echo '<body style="margin:0;font:13px sans-serif;display:grid;grid-template-columns:repeat(5,1fr)">'; for n in "$@"; do echo "<div><img src=${n}_diff.jpg style='width:98%;height:200px;object-fit:cover'><br>$n</div>"; done; } > "$d/sheet.html"
    echo "wrote $d/sheet.html; picture it with shot.sh" ;;
  fetch)
    d=$2; shift 2; mkdir -p "$d"
    for n in "$@"; do for m in diff nor_gl rough metal; do echo "$d $n $m"; done; done | xargs -P 6 -L 1 bash -c 'map "$0" "$1" "$2"'
    du -sh "$d" ;;
  *) sed -n '2,5p' "$0"; exit 1 ;;
esac
