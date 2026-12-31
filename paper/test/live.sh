#!/bin/bash
# Tries the plugin on a throwaway server only this computer can reach. Usage: live.sh <real server folder> <scratch folder>
# Copies the server's own software, never its world.
set -euo pipefail
SRV=$1; T=$2; HERE=$(cd "$(dirname "$0")/.." && pwd)
mkdir -p "$T/plugins"; [ -d "$T/libraries" ] || cp -R "$SRV/paper.jar" "$SRV/libraries" "$SRV/versions" "$SRV/cache" "$T/"
cp "$HERE/build/Sparky.jar" "$T/plugins/"; cp "$SRV/eula.txt" "$T/"
cat > "$T/server.properties" <<P
server-ip=127.0.0.1
server-port=25599
online-mode=false
level-seed=1234
view-distance=4
simulation-distance=4
max-tick-time=-1
pause-when-empty-seconds=-1
enable-rcon=false
allow-flight=true
P
cd "$T"; screen -dmS sparkytest nice -n 10 java -Xmx3G -jar paper.jar --nogui
