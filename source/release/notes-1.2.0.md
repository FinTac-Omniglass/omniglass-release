# OmniGlass OS 1.2.0

## New
- **Screenshot reader: contracts.** With the Wallet box's screenshot option on, a screenshot of mobiGlas › Contracts with a contract open is read on this PC: title, reward, contractor, whether it is an offer, and its cargo (SCU, commodity, pickup and drop-off). It shows in the event list as SCREENSHOT and, when linked, goes to your omniglass.org profile. On omniglass.org, OmniOps › TacBoard › **From your screenshots** puts it on the board in one click with the route and SCU filled in (a reward over several cargo legs is split by SCU and marked as an estimate).
- **Screenshot reader: reputation.** A screenshot of mobiGlas › Rep › Career sets your rank on that ladder in the Reputation tab (the last rank with a full green bar) and your standing with the faction (the word under its name). Only rank names that exist on that ladder in the game data are used. It syncs to omniglass.org like a rank you pick by hand; whichever was set last wins.
- The wallet reading works as before, and contracts and ranks are now read even when this PC is not linked (they stay in the app until it is).

## Privacy
- Only the right-hand mobiGlas panel is read for contracts and ranks; it stops above the bottom bar, so your player name is never read. Nothing but the fields above is kept, and screenshots are never uploaded.

## For the website
- New event kind `contract_seen` (title, reward, contractor, offer/accepted, up to 6 cargo legs), accepted by omniglass.org.
