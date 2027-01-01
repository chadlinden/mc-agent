#!/bin/bash
# Builds build/Sparky.jar. Give it the server folder, whose own libraries it compiles against.
set -euo pipefail
cd "$(dirname "$0")"; SERVER=${1:?usage: build.sh <server folder>}
rm -rf build && mkdir -p build/classes
for f in main:planner invent:invent photo:photo city:city route:route; do npx --yes esbuild@0.28.2 planner/${f%:*}.ts --bundle --platform=node --format=esm --outfile=build/classes/${f#*:}.mjs --log-level=warning; done
cp planner/sandbox.mjs build/classes/
cp src/main/resources/plugin.yml build/classes/
CP=$(find "$SERVER/libraries" "$SERVER/versions" -name '*.jar' | tr '\n' ':') # the game itself is in versions: the redstone lab talks to it
javac --release 21 -nowarn -cp "$CP" -d build/classes src/main/java/sparky/*.java
printf 'paperweight-mappings-namespace: mojang\n' > build/manifest; jar cfm build/Sparky.jar build/manifest -C build/classes .
echo "built build/Sparky.jar"
