<div align="center">

<img src="assets/banner.png" alt="OmniGlass OS™: one window for your Star Citizen life" width="100%">

<br>

[![Download](https://img.shields.io/badge/Download-Windows%20x64-E8B84A?style=for-the-badge&logo=windows&logoColor=white&labelColor=0B1220)](../../releases/latest)
[![Website](https://img.shields.io/badge/omniglass.org-Open%20site-5AA9FF?style=for-the-badge&logoColor=white&labelColor=0B1220)](https://omniglass.org)

![Latest release](https://img.shields.io/github/v/release/FinTac-Omniglass/omniglass-release?style=flat-square&color=E8B84A&labelColor=0B1220&label=latest)
![Installer downloads](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2FFinTac-Omniglass%2Fomniglass-release%2Fbadges%2Finstaller-downloads.json&style=flat-square&labelColor=0B1220)
![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11-8FA6C4?style=flat-square&labelColor=0B1220)
![Fan project](https://img.shields.io/badge/fan%20project-unofficial-8FA6C4?style=flat-square&labelColor=0B1220)

**A Star Citizen companion built by a player, for players.**
A passion project: made in spare time, shaped by how we actually play, and free to use.

</div>

<br>

<h2><img src="assets/h-why-it-exists.svg" alt="Why it exists" height="40"></h2>

I was tired of a browser full of tabs (UEX, Erkul, the Star Citizen wiki, VerseTime and more) sitting next to separate desktop apps like Smart Citizen and Star String. I wanted **one place** that brings together everything useful that Star Citizen and CIG's rules allow, with a **two-way sync** between the app and the website, plus the standout features that set it apart.

This repository holds the **Windows installers** and the **update manifest** (`latest.json`) for **OmniGlass OS™**, the desktop app. The companion website is [omniglass.org](https://omniglass.org).

<br>

<h2><img src="assets/h-what-sets-it-apart.svg" alt="What sets it apart" height="40"></h2>

<table>
  <tr>
    <td width="96" align="center"><img src="assets/icons/omniops.png" width="72" alt=""></td>
    <td>
      <h3>Two-way sync with omniglass.org</h3>
      Blueprints you own (they only ever get added), your reputation ranks (the newest choice wins) and your wishlist stay in step between the app and your profile on the site.
    </td>
  </tr>
  <tr>
    <td width="96" align="center"><img src="assets/icons/tacboard.png" width="72" alt=""></td>
    <td>
      <h3>Field Notes: the game's own screens, made smarter</h3>
      A text layer adds tags to contract titles (<code>[BP 2 new] [100 REP]</code>, counted from the blueprints you own), mission details such as rank, enemies, mission type, reputation, the cooldown before you can take a contract again and the chance of an ace pilot, the scanner reading on raw ores, class, size and grade on ship components, what a missile tracks, a mark on illegal goods, and weapon and component stats. Linked to your profile, it stays on and updates itself as your data changes; unlinked, it's yours to switch on, with a preview first. Either way it can be rolled back.
    </td>
  </tr>
  <tr>
    <td width="96" align="center"><img src="assets/icons/minerals.png" width="72" alt=""></td>
    <td>
      <h3>Data from the game itself</h3>
      Blueprint, faction, reputation and mineral data is read from your own <code>Data.p4k</code> for <b>LIVE</b> and <b>PTU</b>, so it follows the patch instead of waiting on a wiki.
    </td>
  </tr>
  <tr>
    <td width="96" align="center"><img src="assets/icons/reputation.png" width="72" alt=""></td>
    <td>
      <h3>Reputation by faction ladder</h3>
      Pick your rank per ladder and see what comes next, with a filter for the ranks that unlock blueprints.
    </td>
  </tr>
  <tr>
    <td width="96" align="center"><img src="assets/icons/hud-overlay.png" width="72" alt=""></td>
    <td>
      <h3>In-game HUD: an overlay that watches for you</h3>
      A transparent, always-on-top layer over Star Citizen that never takes a click or a key from the game. Turn it on from the top bar (<b>In-game HUD</b>) or with <b>F6</b>. It is made of cards you place yourself:
      <ul>
        <li><b>Event feed and alerts:</b> blueprints received, contracts, missions, kills, ship losses and flagged shards, as they happen.</li>
        <li><b>Watching:</b> blueprints and minerals you pin, with whether you can take the contract that rewards them.</li>
        <li><b>Session ledger:</b> what happened since the game started, with aUEC earned.</li>
        <li><b>Timers:</b> refinery jobs, Contested Zone keycards and vault doors, plus the ones you start on omniglass.org. A chirp sounds when one is almost done.</li>
        <li><b>Squad &amp; pins:</b> your wingmen, whether they are on your shard, and your saved location pins.</li>
        <li><b>Supply Run:</b> your shopping list, grouped by shop, with the aUEC still to spend.</li>
      </ul>
      <b>F7</b> moves and resizes the cards (one saved layout for flying, one for on foot). <b>F8</b> searches without leaving the game. <b>F5</b> brings the OmniGlass window up. Works with one monitor.
    </td>
  </tr>
  <tr>
    <td width="96" align="center"><img src="assets/icons/omniops.png" width="72" alt=""></td>
    <td>
      <h3>OmniOps web, built in</h3>
      Flip between three views in the same window: <b>In-game HUD</b>, <b>Local engine</b> (your events, blueprints, minerals and reputation) and <b>OmniOps web</b>, the whole of omniglass.org running inside the app. Loadouts, item finder, trade routes, hauling and the rest are there without opening a browser, and the app hands the page your local data, such as the shopping list for Supply Run.
    </td>
  </tr>
  <tr>
    <td width="96" align="center"><img src="assets/icons/hangar.png" width="72" alt=""></td>
    <td>
      <h3>Live sync with scmdb <sub>(optional)</sub></h3>
      Blueprints you mark there are added to your list automatically. Off by default.
    </td>
  </tr>
  <tr>
    <td width="96" align="center"><img src="assets/icons/log.png" width="72" alt=""></td>
    <td>
      <h3>A log you can read</h3>
      <code>Game.log</code> becomes a timeline: blueprints received, contracts accepted, missions ended and your own ship losses, with readable ship names.
    </td>
  </tr>
</table>

<br>

<h2><img src="assets/h-what-it-never-does.svg" alt="What it never does" height="40"></h2>

> [!IMPORTANT]
> OmniGlass is built to stay inside the rules of the game.

| | |
|---|---|
| 🚫 | Never reads game memory and never sends input to the game. |
| 📝 | The only game files it can change are the Field Notes text (`global.ini` and the language line in `user.cfg`), and only with the game closed. It refuses to write while Star Citizen is running, and it can be rolled back. |
| 🕶️ | Never sends other players' names anywhere. PvP opponents show as **Player**. |
| 🔐 | Your profile link and token are never included in settings backups. |

<br>

<!-- latest-release:start -->
## Latest release: 1.8.0 <sub>(2027-01-01)</sub>

Field Notes, the part that adds detail to the game's own text, does a lot more. Close the game, apply it, and start the game again to see it.

### Contract titles
- Titles now show blueprints as well as reputation: `[BP 2 new] [100 REP]`. The number counts the blueprints you don't own yet, and `[BP owned]` means you have them all.
- A star, `[BP 2 new]*`, means other contracts share that title and not all of them reward a blueprint.
- Contracts whose text Field Notes used to skip, such as many Adagio salvage contracts, now get their tags and details.

### Item names
- Ship components start with their class, size and grade: `[Mil S1 D] Tundra`. The classes are Mil, Civ, Ind, Stl (stealth) and Cmp (competition).
- Missiles start with what they track: `[EM]`, `[IR]` or `[CS]` (cross section).
- Goods that are illegal somewhere start with `[!]`, and their description says where.

### Weapon and component stats
- Weapon, shield, cooler, power plant and quantum drive stats now reach everyone. Before this version the app never downloaded them, so those two switches added nothing.
- Damage includes explosions, so distortion guns and grenade launchers show their real damage. Ship guns use the same rules as the Avionics Lab.

### Works better with game patches and other tools
- After a game patch, Field Notes rewrites its text for the new version by itself while the game is closed. Before, it could keep the older version's text.
- If your game text comes from another tool, such as StarStrings, OmniGlass says so and leaves it alone until you press **Apply to Star Citizen**. The game loads one text file, so applying replaces the other tool's. **Restore original** puts it back.

### Fixed
- Contract payouts are recognised again when the title carried a reputation tag such as `[100 REP]`. Rewards you set by hand are kept.
- Blueprints are counted correctly when their names carry a tag, including tags from other text packs.

Both new switches, **Blueprints on titles** and **Item names**, are in **Settings › In-game text**. Like the others, they stay on while this PC is linked. The tags and stats come from the 5.0.0 LIVE game files.

[All releases and downloads](../../releases)
<!-- latest-release:end -->

<br>

<h2><img src="assets/h-installing.svg" alt="Installing" height="40"></h2>

1. Open the [latest release](../../releases/latest) and download **`OmniGlass-OS-<version>-x64-setup.exe`**.
2. Compare its SHA-256 with the value in `SHA256SUMS.txt`.
3. Run the installer. The app updates itself from `latest.json` in each release.

> [!NOTE]
> From 1.7.2 the installer and the app are code-signed: right-click the installer, **Properties → Digital Signatures**, and the signature should show as OK. Windows SmartScreen may still warn for a while until the new signature builds a reputation. If it does and the signature or the checksum checks out, choose **More info → Run anyway**.

## Source code

The full source of OmniGlass OS is in the [`source/`](source) folder, updated automatically with every release (the version is in [`source/VERSION`](source/VERSION)).

It is licensed under the **GNU General Public License v3.0** ([`source/LICENSE`](source/LICENSE)): you can read it, build it, change it and share it, as long as anything you share stays open under the same licence. The OmniGlass names and icons, the OmniGlass Prism typeface and Star Citizen content are not covered; see the licence section of [`source/README.md`](source/README.md).

To build it yourself on Windows (needs Node.js and the Rust toolchain for Tauri), from the `source` folder:

```
npm install
npm test
npm run build -- --config "{\"bundle\":{\"createUpdaterArtifacts\":false}}"
```

Your build is not code-signed and won't auto-update; that's expected. Only the official releases here are code-signed and signed for updates.

<br>

<div align="center">

<sub>FinTac OmniGlass™, OmniGlass OS™ and OmniGlass Prism™ are trademarks of N & K Services DBA. All rights reserved. The ™ symbol marks unregistered trademarks claimed by N & K Services DBA.</sub>

<sub>Thanks to the Smart Citizen project by Osiris DevWorks, whose public feature list helped guide what a companion app can do. The mission-detail method in Field Notes is adapted from Smart Citizen 3.0.0 under the Apache License 2.0; its licence and notice are kept in <a href="source/third_party/smart-citizen">source/third_party/smart-citizen</a>.</sub>

<sub>Mission data and payout estimates on omniglass.org (TacBoard mission search, Contract rewards) come from <a href="https://sccraftlab.com/missions">SC Crafting Lab</a> by Percewall. Thank you. Trade prices and distances come from <a href="https://uexcorp.space">UEX</a>; ship, item and picture data from the <a href="https://starcitizen.tools">Star Citizen Wiki</a>.</sub>

<sub><a href="https://omniglass.org/privacy.html">Privacy policy</a> · <a href="https://omniglass.org/terms.html">Terms of use</a></sub>

<sub>OmniGlass is an unofficial Star Citizen fan project. It is not affiliated with, endorsed by or sponsored by Cloud Imperium Games or Roberts Space Industries. Star Citizen®, Roberts Space Industries® and Cloud Imperium® are registered trademarks of Cloud Imperium Rights LLC and Cloud Imperium Rights Ltd. All game content and materials are the property of their respective owners.</sub>

</div>
