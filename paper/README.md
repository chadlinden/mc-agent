# Sparky for Java servers

A plugin for Paper 1.21.10. Sparky is a small iron golem who follows you, fights monsters and builds. He needs no account. With Geyser on the same server, Bedrock players can talk to him too.

Say his name in chat, or use `/sparky`: "sparky what can you do", "sparky follow me", "sparky fortify this village", "sparky make a city like Venice", "sparky undo".

"sparky establish a mining town" (or "... at 100 -200") builds a walled town with a railway down to two levels of tunnels. A crew then digs those tunnels, and a cart takes the ore up to the storehouse. Ask "sparky how's the mine", "stop mining" or "start mining". `mine-ticks-per-block` in `plugins/Sparky/config.yml` sets the pace. The mine only runs while someone is on the server.

Only operators can ask him to build (`sparky.build`). He asks before building, saves the land first, and never puts a city where something has been built.

- `planner/` turns the plans in `../bedrock/src` into Java blocks. The server runs it with Node 24 or newer.
- `./build.sh <server folder>` makes `build/Sparky.jar`. Copy it into the server's `plugins` folder and restart.
- `node --test test/planner.test.ts` checks the plans. `test/live.sh` and `test/live.mjs` try the plugin on a throwaway server on this computer.
