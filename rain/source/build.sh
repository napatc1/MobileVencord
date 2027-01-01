#!/bin/sh
# Rebuilds rain/rain.js: official Rain + the changes in this folder + the plugins in ../../plugins.
# Usage: git clone https://github.com/ra1ncord/rain && cd rain && bun install --frozen-lockfile --ignore-scripts && sh <this repo>/rain/source/build.sh
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
git checkout -q "$(cat "$HERE/patches/BASE_COMMIT")" -- src scripts/build.mjs
rm -rf src/plugins/_napatc1 src/plugins/_core/napatc1updater
git apply "$HERE/patches/rain.patch"
cp "$HERE/patches/paths.ts" src/metro/internals/paths.ts
cp "$HERE/patches/profile.ts" src/api/profile.ts
cp "$HERE/patches/realfile.ts" src/plugins/bypassuploadlimit/lib/realfile.ts
cp "$HERE/patches/gdrive.ts" src/plugins/bypassuploadlimit/api/gdrive.ts
cp -r "$HERE/plugins/." src/plugins/
python3 - "$HERE" <<'PY'
import json, sys
here = sys.argv[1]
base = here + "/plugins/_napatc1/"
for pid, folder in json.load(open(base + "kettu-plugins.json")).items():
    code = open(f"{here}/../../plugins/{folder}/index.js").read().strip()
    open(f"src/plugins/_napatc1/{pid}/plugin.js", "w").write("// @ts-nocheck\n// Kettu plugin source, unchanged\nexport default function (vendetta) {\n    return " + code + ";\n}\n")
PY
rm -f src/plugins/_napatc1/kettu-plugins.json
node scripts/build.mjs --release-branch main
BUILD=$(TZ=Asia/Bangkok date +%Y-%m-%d.%H%M)
sed -i "s/NAPATC1-BUILD-ID/$BUILD/" dist/rain.js
grep -q "$BUILD" dist/rain.js
cp dist/rain.js "$HERE/../rain.js"
echo "$BUILD" > "$HERE/../version.txt"
