#!/bin/sh
# Stamps a new version on index.html (CSS link, every JS module, the stale-page check) and
# version.txt, so browsers load fresh files after an update instead of mixing old and new.
set -e
cd "$(dirname "$0")/.."
v=$(date +%Y%m%d%H%M)
sed -i.bak -E "s/\?v=[0-9]+/?v=$v/g; s/const V = '[0-9]+'/const V = '$v'/" index.html && rm index.html.bak
echo "$v" > version.txt
echo "version $v"
