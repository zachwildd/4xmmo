#!/bin/bash
# Search Wikimedia Commons for pictures, or fetch one, with its licence.
#   commons.sh search "galleass"
#   commons.sh fetch "File:Some picture.jpg" out.jpg     (at most 1920 pixels wide)
# Commons often answers "search is too busy" with an ordinary 200, which looks like no results, so that is tried again.
api=https://commons.wikimedia.org/w/api.php
ask() { curl -sG -m 20 -A 'reference-image-fetch/1.0' "$api" --data-urlencode action=query --data-urlencode format=json --data-urlencode prop=imageinfo "$@"; }
case "$1" in
  search)
    for try in 1 2 3 4 5; do
      out=$(ask --data-urlencode 'iiprop=size|extmetadata' --data-urlencode generator=search --data-urlencode gsrnamespace=6 --data-urlencode gsrlimit=25 --data-urlencode "gsrsearch=$2 filetype:bitmap")
      case "$out" in '' | *too-busy*) out=; sleep 4 ;; *) break ;; esac
    done
    [ -n "$out" ] || { echo 'Commons stayed too busy; try again later. This is not "no results".' >&2; exit 1; }
    printf '%s' "$out" | python3 -I -c '
import sys, json, re
for p in json.load(sys.stdin).get("query", {}).get("pages", {}).values():
    i = p["imageinfo"][0]; m = i.get("extmetadata", {})
    f = lambda k: re.sub(r"<[^>]+>|\s+", " ", m.get(k, {}).get("value", "")).strip()[:70]
    print(p["title"], "%dx%d" % (i["width"], i["height"]), f("LicenseShortName"), f("Artist"), f("DateTimeOriginal"), sep=" | ")' ;;
  fetch)
    [ -e "$3" ] && { echo "$3 is already there" >&2; exit 1; }
    url=$(ask --data-urlencode 'iiprop=url|extmetadata' --data-urlencode iiurlwidth=1920 --data-urlencode "titles=$2" | python3 -I -c '
import sys, json
i = list(json.load(sys.stdin)["query"]["pages"].values())[0]["imageinfo"][0]
print(i.get("thumburl") or i["url"])
print("page:", i["descriptionurl"], "\nlicence:", i["extmetadata"].get("LicenseShortName", {}).get("value", "not given"), file=sys.stderr)') || exit 1
    curl -sfL -m 60 -A 'reference-image-fetch/1.0' -o "$3" "$url" && file "$3" ;;
  *) sed -n '2,5p' "$0"; exit 1 ;;
esac
