// Settings sub-tabs. Each settings card says which tab it belongs to (data-grp); the page only hides and shows them.
export const TABS = [['sync', 'Profile & sync'], ['files', 'Game files & vaults'], ['fn', 'In-game text'], ['hud', 'HUD overlay'], ['about', 'About']];
export const validTab = (t) => (TABS.some(([id]) => id === t) ? t : TABS[0][0]);
/** The tab a card goes under: its own data-grp when that is a tab, else the first tab so it is never lost. */
export const groupOf = (grp) => validTab(String(grp ?? '').trim());

export function initSettingsTabs(pane, store = { get: () => null, set: () => {} }) {
  const head = pane.querySelector('.setH');
  const cards = [...pane.querySelectorAll('[data-grp]')];
  if (!head || !cards.length) return null;
  for (const c of cards) c.dataset.grp = groupOf(c.dataset.grp);
  const bar = document.createElement('div'); bar.className = 'setTabs'; bar.setAttribute('role', 'tablist'); bar.setAttribute('aria-label', 'Settings sections');
  const btns = new Map();
  const show = (id) => {
    id = validTab(id);
    for (const [k, b] of btns) b.setAttribute('aria-selected', String(k === id));
    for (const c of cards) c.classList.toggle('grpOff', c.dataset.grp !== id);
    pane.dataset.tab = id;
    store.set(id);
  };
  for (const [id, label] of TABS) {
    const b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', 'tab'); b.textContent = label;
    b.addEventListener('click', () => show(id));
    btns.set(id, b); bar.append(b);
  }
  head.after(bar);
  show(store.get());
  return { show };
}
