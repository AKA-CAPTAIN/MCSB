# MCSB

A survival bot for Minecraft 1.21.11 built on [mineflayer](https://github.com/PrismarineJS/mineflayer).

It plays on its own: chops wood, crafts and upgrades tools, eats when hungry, digs in at night, fights back when attacked, and keeps a map of what it has seen (terrain, ores, villages, and clusters of blocks that look like player bases). Everything is stored in `data/state.json`, so a restart doesn't lose the world model.

It also listens. You can command it with `/msg` using short aliases, type into its terminal while it runs, or open the terminal panel (`npm run tui`) to manage servers, find LAN worlds and switch accounts.

Things I especially care about:

- the terrain scanner adapts its radius when the machine is busy, so it does not fight your other apps for CPU
- combat is deliberately limited: one target at a time, normal reach, run away when low on health
- an optional goal mode that tries to actually finish the game: nether portal, fortress, blaze rods, pearls, stronghold, End

You need Node 20+ and a Minecraft server you own (or are allowed to automate on).

## Run

```bash
npm install
npm run tui
```

Headless instead:

```bash
npm start -- --offline --host 127.0.0.1 --port 25565
npm start -- --microsoft --host play.example.net
```

Flags: `--host`, `--port`, `--username`, `--version auto`, `--offline`, `--microsoft`, `--server <profile>`, `--profile light|balanced|aggressive`.

## License

MIT, copyright (c) 2026 AKA-CAPTAIN.
