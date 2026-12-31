# Bedrock sidekick

Joins a friend's Minecraft **Bedrock** world (or a Realm, or a server) as its own player. It follows you, fights monsters, backs away from creepers and chats. The Java bot in the rest of this repo is separate and unchanged.

## Set up

1. The bot needs **its own** Microsoft account, with a gamertag. It can't share yours while you're playing.
2. The world's host adds that gamertag as a friend, and the bot's account adds them back.
3. Needs Node 24 or newer. In this folder: `npm install`, then `cp .env.example .env` and set `WORLD_HOST` to the host's gamertag.
   For a world open on your home network, set `LAN` instead (`255.255.255.255` searches for it); then step 2 isn't needed.
4. `npm start`. The first time, it prints a link and a code: sign in there as the bot. It then waits for the host to be playing and joins.

Set `FRIENDS` so only your family can give it orders. `ANTHROPIC_API_KEY` is optional: with it, the bot holds real conversations, and what players say to it is sent to the Claude API.

## Say in chat

`follow me`, `come here`, `stay`, `stop`, `fight`, `don't fight`, or anything with its name in it.

Ordinary chat may not reach a new account. Whispers do: `/tell <its gamertag> follow me`.

## Forts

With cheats on and the bot an operator, stand in a village and send `fortify`. It surveys the village, saves the land, then builds a wall that steps with the terrain, with a walkway, corner towers, four gates, lights and golems. `unfortify` nearby puts the land back, and `resume` picks up a build after a restart.

Send `build venice` for a city: it scouts for flat land or shallow water nearby, saves it, and builds canals, bridges, about 130 houses and St Mark's (`src/venice.ts`, `src/site.ts`). `build venice here` skips the scouting. `unfortify` undoes it too.

`src/village.ts` finds the village, `src/fort.ts` plans, `src/builder.ts` builds, `src/inspect.ts` checks the result. Orders can also be written to `bedrock/.orders`, one per line. Every fort's undo note is a `.fort-*.json` file here; don't delete it if you may want the land back.

## How it moves

It asks the host for the blocks around it (`src/blocks.ts`), plans a route over them (`src/pathfinder.ts`) and walks it with the game's own collision shapes (`src/navigator.ts`, `src/body.ts`). It handles steps, jumps, slabs, stairs, safe drops, water and open doors, and keeps away from lava, fire and cactus. If you fly, it follows on the ground below you.

If it is boxed in or loses you, it teleports to you, like a tame wolf. That needs cheats on and `/op <its gamertag>`. Without that it walks to where it last saw you.

It can't open doors, climb ladders, dig, build, eat or wear armour yet. If cheats are on, `/give` it a sword: it uses the best weapon in its hotbar.

Set `FOLLOW` to a gamertag to have it follow that player from the start. `DEBUG=1 npm start` logs what it sees and does every five seconds.

## Tests

`npm test` runs it against a simulated server (`test/fake-server.ts`) over the real protocol. That simulator is ours, not Mojang's, so real worlds may still show differences.

If it says `failed_client`, Minecraft has updated: `npm install bedrock-protocol@latest`.
