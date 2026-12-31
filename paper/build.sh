#!/bin/bash
# Builds build/Sparky.jar. Give it the server folder, whose own libraries it compiles against.
set -euo pipefail
cd "$(dirname "$0")"; SERVER=${1:?usage: build.sh <server folder>}
rm -rf build && mkdir -p build/classes
for f in main:planner invent:invent photo:photo city:city route:route; do npx --yes esbuild@0.28.2 planner/${f%:*}.ts --bundle --platform=node --format=esm --outfile=build/classes/${f#*:}.mjs --log-level=warning; done
cp planner/sandbox.mjs build/classes/
cp src/main/resources/plugin.yml build/classes/
CP=$(find "$SERVER/libraries" -name '*.jar' | tr '\n' ':')
javac --release 21 -nowarn -cp "$CP" -d build/classes src/main/java/sparky/*.java
jar cf build/Sparky.jar -C build/classes .
echo "built build/Sparky.jar"
