#!/bin/sh
# Stamps a new version on the CSS link and every JS module in index.html, so browsers
# load fresh files after an update instead of mixing cached old ones with new ones.
set -e
cd "$(dirname "$0")/.."
v=$(date +%Y%m%d%H%M)
sed -i.bak -E "s/\?v=[0-9]+/?v=$v/g" index.html && rm index.html.bak
echo "version $v"
