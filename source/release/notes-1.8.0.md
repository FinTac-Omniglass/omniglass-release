# OmniGlass OS 1.8.0

Field Notes, the part that adds detail to the game's own text, does a lot more. Close the game, apply it, and start the game again to see it.

## Contract titles
- Titles now show blueprints as well as reputation: `[BP 2 new] [100 REP]`. The number counts the blueprints you don't own yet, and `[BP owned]` means you have them all.
- A star, `[BP 2 new]*`, means other contracts share that title and not all of them reward a blueprint.
- Contracts whose text Field Notes used to skip, such as many Adagio salvage contracts, now get their tags and details.

## Item names
- Ship components start with their class, size and grade: `[Mil S1 D] Tundra`. The classes are Mil, Civ, Ind, Stl (stealth) and Cmp (competition).
- Missiles start with what they track: `[EM]`, `[IR]` or `[CS]` (cross section).
- Goods that are illegal somewhere start with `[!]`, and their description says where.

## Weapon and component stats
- Weapon, shield, cooler, power plant and quantum drive stats now reach everyone. Before this version the app never downloaded them, so those two switches added nothing.
- Damage includes explosions, so distortion guns and grenade launchers show their real damage. Ship guns use the same rules as the Avionics Lab.

## Works better with game patches and other tools
- After a game patch, Field Notes rewrites its text for the new version by itself while the game is closed. Before, it could keep the older version's text.
- If your game text comes from another tool, such as StarStrings, OmniGlass says so and leaves it alone until you press **Apply to Star Citizen**. The game loads one text file, so applying replaces the other tool's. **Restore original** puts it back.

## Fixed
- Contract payouts are recognised again when the title carried a reputation tag such as `[100 REP]`. Rewards you set by hand are kept.
- Blueprints are counted correctly when their names carry a tag, including tags from other text packs.

Both new switches, **Blueprints on titles** and **Item names**, are in **Settings › In-game text**. Like the others, they stay on while this PC is linked. The tags and stats come from the 5.0.0 LIVE game files.
