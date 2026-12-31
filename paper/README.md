# Sparky for Java servers

A plugin for Paper 1.21.10. Sparky is a small iron golem who follows you, fights monsters and builds. He needs no account. With Geyser on the same server, Bedrock players can talk to him too.

Say his name in chat, or use `/sparky`: "sparky what can you do", "sparky follow me", "sparky fortify this village", "sparky make a city like Venice", "sparky undo".

"sparky establish a mining town" (or "... at 100 -200") builds a walled town with a railway down to two levels of tunnels. A crew then digs those tunnels, and a cart takes the ore up to the storehouse. Ask "sparky how's the mine", "stop mining" or "start mining". `mine-ticks-per-block` in `plugins/Sparky/config.yml` sets the pace. The mine only runs while someone is on the server.

"sparky make a zen garden", then "now add an azumaya", or "give me an office building". Any land will do: he cuts into hills, fills hollows and shallow water, and slopes the edges to meet the land around. He never flattens anything that was built. Add "at 100 -200" to choose a place.

"Sparky build a bridge" spans the water or gap you're looking across, from the bank you stand on. "A railroad bridge" gives a timber trestle with a working track. For any other style ("a stone arch bridge") he designs one that fits crossings of any length.

After every build he saves a picture to `Pictures/Sparky`. "Take a picture" takes one of what you're looking at, and "take a picture of the garden" one of that build. `planner/photo.ts` draws them from the world's blocks, with the textures in the copy of Minecraft Java on this computer. `pictures` and `game-jar` in `config.yml` change the folder and the game file.

Ask for anything else ("build me a water tower") and he works out a new design. `planner/invent.ts` asks Claude Code (`claude -p`, signed in on this computer, no tools) to write a short drawing program. The program runs in `planner/sandbox.mjs` with no files, network or other programs, is checked, and is kept in `plugins/Sparky/designs`, so next time it's instant. "A different water tower" makes a new one. `design-model` and `claude` in `config.yml` set the model and the program.

Only operators can ask him to build (`sparky.build`). He asks before building, saves the land first, and never puts a city where something has been built.

- `planner/` turns the plans in `../bedrock/src` into Java blocks. The server runs it with Node 24 or newer.
- `./build.sh <server folder>` makes `build/Sparky.jar`. Copy it into the server's `plugins` folder and restart.
- `node --test test/planner.test.ts` checks the plans. `test/live.sh` and `test/live.mjs` try the plugin on a throwaway server on this computer.
