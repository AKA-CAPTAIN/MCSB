# MCSB

Minecraft Survival Bot for 1.21.11, built on [mineflayer](https://github.com/PrismarineJS/mineflayer).

The bot plays survival on its own: it gathers resources, crafts and upgrades tools, eats, shelters at night, fights back when attacked, and maps the world around it. Anything it finds (landmarks, base-like sites, ores) is stored locally in `data/state.json`.

## Features

- Survival loop: food, tools, wood, ores, animal hunting
- Terrain mapping: surface height, ores, water and lava per chunk
- Landmark and player-base detection from man-made block signatures
- Defensive combat with normal reach, one locked target, fleeing at low health
- Automation: smelting, chest storage, torches, wheat farming, fishing, sleeping, armor/totem upkeep
- Owner commands through `/msg` (or chat), with short aliases
- Terminal input: talk through the bot's account while it runs
- Terminal control panel (`npm run tui`): server list, LAN discovery, accounts
- Activity log: every console line plus movement traces in `data/activity.log`
- Optional "goal" mode that tries to progress: nether portal, fortress, blaze rods, pearls, stronghold, End
- Performance profiles (`light` / `balanced` / `aggressive`) and adaptive scan throttling

## Requirements

- Node.js 20+
- A Minecraft server you own or are allowed to automate on (1.21.11)

## Install

```bash
npm install
```

## Run

```bash
npm run tui
```

Or headless:

```bash
npm start -- --offline --host 127.0.0.1 --port 25565
npm start -- --microsoft --host play.example.net
```

Useful flags: `--host`, `--port`, `--username`, `--version auto`, `--offline`, `--microsoft`, `--server <profile>`, `--profile light|balanced|aggressive`.

## Commands

Send a private message to the bot (prefix optional). The owner is set by `owner.master`.

```text
status(s) task(t) mode(m) start stop pause resume
stay(st) guard(g) auto(a) home come(c) follow(f) goto
mine find where(w) scan bases map inv(i) players(p)
time health(hp) dim coords(xy) note say tell
eat drop sleep fish torch connect
goal [status|off|reset] speed
```

Examples:

```text
/msg SurvivalBot goal
/msg SurvivalBot guard
/msg SurvivalBot bases
```

## Configuration

Everything lives in `config/default.json`: server, owner, humanizer, survival, threat, emergency, automation, commands, performance, scan, explore and progression settings.

## Data

- `data/state.json` - chunk map, bases, waypoints, stats
- `data/chat.log` - chat and whispers
- `data/activity.log` - full activity log (rotates at 5MB)

## Tests

```bash
npm test
npm run lint
```

## Notes

- Use it only where bots are allowed. Many public servers ban automation.
- Base detection is heuristic and stores its evidence and confidence.
- Connecting works with offline and Microsoft auth; worlds that require client-side mods cannot be joined by a protocol bot.

## License

MIT - Copyright (c) 2026 [AKA-CAPTAIN](https://github.com/AKA-CAPTAIN). See [LICENSE](LICENSE).
