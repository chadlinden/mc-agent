#!/bin/bash
# Builds build/Sparky.jar. Give it the server folder, whose own libraries it compiles against.
set -euo pipefail
cd "$(dirname "$0")"; SERVER=${1:?usage: build.sh <server folder>}
rm -rf build && mkdir -p build/classes
npx --yes esbuild@0.28.2 planner/main.ts --bundle --platform=node --format=esm --outfile=build/classes/planner.mjs --log-level=warning
cp src/main/resources/plugin.yml build/classes/
CP=$(find "$SERVER/libraries" -name '*.jar' | tr '\n' ':')
javac --release 21 -nowarn -cp "$CP" -d build/classes src/main/java/sparky/*.java
jar cf build/Sparky.jar -C build/classes .
echo "built build/Sparky.jar"
