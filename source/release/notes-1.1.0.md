# OmniGlass OS 1.1.0

## New
- **Supply Run:** your omniglass.org shopping list, still to buy, grouped by shop. An open omniglass.org page with the Desktop Bridge connected hands it over straight away (no sign-in needed); signed in, it is also read from your profile, and the newer of the two is shown. Replaces the Shopping list box.
- **Supply Run overlay card:** each shop and what to buy there, with the aUEC still to spend. Opens with the drawer; move, resize or hide it like the other cards.

- **Contract payouts:** completed contracts in the event list, the overlay feed and the session ledger now show what they paid: your value from omniglass.org (Economy ledger › Contract rewards) first, else the game-data reward from the mission database (Star Citizen Wiki), marked ~ as an estimate. The session ledger adds an aUEC earned line (Awarded payments are exact). Needs this PC linked; read every 30 minutes and kept for offline.
- **Wallet:** type your mobiGlas balance in the app's Wallet box. It is saved to your omniglass.org profile (Economy ledger › Wallet check), which adds anything the ledger missed as untracked spending, and the app shows what you spent since your last check. Needs this PC linked.
- **Wallet screen reader:** with the Wallet box's option on (it starts on), each new screenshot you take with the game's screenshot key while the mobiGlas is open is read on this PC with Windows' built-in text recognition. Only the wallet strip is read, only the balance is kept (never your name), and it goes to your profile with the screenshot's time, so Spent updates without typing anything.
- **Report a problem:** Settings › Report a problem copies a short report (app and Windows version, display scaling, screen and window size, which view was open, whether linked) to paste into a message. Nothing personal is included.
- **First-run guide:** four short steps on first launch (sign in, link, play, overlay keys). Settings › Show the first-run guide opens it again.

## Fixed
- **Supply Run, newest copy:** the list's time is kept, so a newer list from your profile is no longer hidden by an older one the website handed over earlier.
- **Web companion inside the app:** on some PCs the page loaded and clicks worked, but search boxes took no typing and dropdowns did not open. The embedded page is now handed the keyboard when it is shown, whenever you come back to the app window, after the page reloads (for example back from Discord sign-in), and when the pointer moves onto it from the app's header.

## For the website
- The bridge accepts one more message from the page: `{"t":"supply","list":{...}}` (at most about 15 KB). Nothing else changed in what a page may do.
