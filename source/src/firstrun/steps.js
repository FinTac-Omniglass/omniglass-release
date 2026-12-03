// First-run guide: four short steps, the same as Help › Getting started on omniglass.org. Plain data and logic, no DOM.
export const KEY = 'og.firstrun.v1';
export const STEPS = [
  { title: 'Sign in on omniglass.org', text: 'On omniglass.org, click Sign in with Discord (top right). It only shares your Discord ID and display name.', action: 'site', actionLabel: 'Open omniglass.org' },
  { title: 'Link this app', text: 'Copy the pairing code from the connection menu (the status pill, top right). On omniglass.org, open Log & Bridge › Desktop Bridge and enter it while signed in. One code connects the website to this app and links this PC to your profile, so your events sync to every device. Everything is on by default; untick anything you do not want to share.', action: 'link', actionLabel: 'Show my code' },
  { title: 'Play', text: 'This app reads Star Citizen\'s Game.log only: never game memory, never input to the game. It finds the log by itself; if your game is not installed in the usual place, set the folder in the drawer on the right. Your older logs are read once the first time you link. Kills, deaths, ships lost, contracts and blueprints show up here and on OmniOps.', action: null },
  { title: 'Overlay keys', text: 'Play in Borderless (windowed) mode so the overlay can show over the game. F5 opens this window, F6 shows or hides the overlay, F7 moves and resizes its cards, F8 searches. They work everywhere while the app runs. The tray menu has the same actions.', action: null },
];

/** Whether to show the guide on this launch: never seen, or a newer guide than the one seen. */
export function shouldShow(stored, version = 1) {
  const n = Number(stored);
  return !(Number.isFinite(n) && n >= version);
}
/** Next or back, kept inside the steps. */
export const clampStep = (i) => Math.max(0, Math.min(STEPS.length - 1, Math.round(Number(i) || 0)));
