# OmniGlass OS 1.0.0

## New look (v1.0 desktop design)
- **44px top bar** with the view switch (In-game HUD · Local engine · OmniOps web), a cockpit theme picker (Bureau amber, Crusader ice, Drake phosphor, Night-ops red), your current shard, and a sync pill ("SYNCED · LIVE 4.10.3 · 0 WAITING"). Click the pill to open the connection drawer: Game.log, game data, web companion and the Link box. The drawer opens by itself on first run, while this PC is not linked, or on an error, and stays out of the way once synced.
- **64px left rail**: Events, Blueprints, Minerals, Reputation, Settings and Web.
- **Events**: a seven-cell TODAY ribbon (Blueprints, Contracts, Missions, PvP kills, PvE kills, Ships lost, Deaths), a stream with tags such as [HOSTILE DOWN], [PVP KILL], [SHIP LOST], [DIED], [BLUEPRINT], [LOCATION CHANGE], and a session sidebar with the kill/death ticker, running timers and your watchlist.
- **Timer presets** for refinery jobs and Contested Zone keycards and vaults (type the time the game shows).
- **Cockpit chirps**: a short tone when a timer is under 2 minutes or done, a watched blueprint arrives, or you join a flagged shard. Switch off in Settings › HUD, vault & upkeep.
- **Opens with its window** on launch; the tray icon is extra. Start it with `--hidden` to go straight to the tray.

## Sync
- **History**: Settings › Sync, logs & backup › "Read my history and sync" reads every archived log and sends what they hold to your profile (blueprints, contracts, missions, awarded aUEC, kills, losses, deaths, shards). It runs by itself the first time this PC is linked. Nothing is sent twice.
- **One link.** One pairing code (in the Link box) links the website and your profile in one step. Everything is on by default; untick what you do not want.
- **Deaths counted correctly**, including dying with your ship (collision, self-destruct, shot down). A death logged twice counts once.
- **Awarded aUEC** from the game log is read and sent (amount only).

## Changed
- Squad & pins: join or make a squad code in the app; it updates your squad every minute on its own (shard, the place the game last announced, armistice, session K/D) and shows your wingmen, with "same shard" marked. Location pins sync with omniglass.org and show distance from where you are. Both also appear in a new overlay card, Squad & pins (movable like the others).
- Shopping list: the box now shows single items you add with + List on omniglass.org's Item Finder alongside ship builds.
- Live session data (where you are, armistice, session kills/deaths/missions) for OmniOps' Live session, squad transponder and location pins on the website.
- Reputation no longer lists Affinity ladders (no blueprint contract uses them).

## Not in the game log
- On-foot kills, weapon used and damage type; contract payouts (set them on omniglass.org, Log & Bridge › Economy Ledger › Contract rewards, which starts from SC Crafting Lab estimates).
