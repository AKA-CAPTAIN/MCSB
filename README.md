# mcsb

a survival bot for minecraft 1.21.11. it plays alone: gathers, crafts, eats, fights, and maps the world around it.

## run (this)

```bash
npm install
npm run tui
```

the first line installs the dependencies. the second opens a small terminal panel where you pick a server, an account, and start the bot.
if you do not want the panel, run it directly:

```bash
npm start -- --offline --host 127.0.0.1 --port 25565
```

you need node 20 or newer and a minecraft server that you own (or that allows bots).
`--microsoft` logs in with your real account, `--version auto` detects the server version, and `--profile light` saves cpu on weak machines.

## what it does

- chops wood, crafts and upgrades tools, mines nearby ores, hunts food
- eats, shelters at night, and fights back with normal reach
- saves terrain, ores and base-like places in `data/state.json`
- takes owner commands through /msg or the terminal panel
- has an optional goal mode that tries to finish the game (portal, fortress, stronghold, end)

## license

mit, copyright (c) 2026 aka-captain
