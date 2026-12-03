// First-run guide dialog: shown once on first launch, and again from Settings › Show the first-run guide. Text nodes only.
import { KEY, STEPS, shouldShow, clampStep } from './steps.js';

const $ = (id) => document.getElementById(id);

export function initFirstRun({ openSite, showLink }) {
  const dlg = $('frDialog'); if (!dlg) return { open() {} };
  let i = 0;
  function paint() {
    const s = STEPS[i];
    $('frCount').textContent = `Step ${i + 1} of ${STEPS.length}`;
    $('frTitle').textContent = s.title;
    $('frText').textContent = s.text;
    const act = $('frAction'); act.hidden = !s.action; act.textContent = s.actionLabel || '';
    $('frBack').disabled = i === 0;
    $('frNext').textContent = i === STEPS.length - 1 ? 'Done' : 'Next';
    const dots = $('frDots'); dots.textContent = '';
    STEPS.forEach((_, j) => { const d = document.createElement('span'); d.className = 'frDot' + (j === i ? ' on' : ''); dots.appendChild(d); });
  }
  function done() { try { localStorage.setItem(KEY, '1'); } catch { /* storage blocked: shows again next launch */ } dlg.close(); }
  function open() { i = 0; paint(); if (!dlg.open) dlg.showModal(); }
  $('frNext').addEventListener('click', () => { if (i === STEPS.length - 1) done(); else { i = clampStep(i + 1); paint(); } });
  $('frBack').addEventListener('click', () => { i = clampStep(i - 1); paint(); });
  $('frSkip').addEventListener('click', done);
  dlg.addEventListener('cancel', () => { try { localStorage.setItem(KEY, '1'); } catch { /* storage blocked */ } });
  $('frAction').addEventListener('click', () => { const a = STEPS[i].action; if (a === 'site') openSite(); else if (a === 'link') { done(); showLink(); } });
  $('frReopen')?.addEventListener('click', open);
  let seen = null; try { seen = localStorage.getItem(KEY); } catch { seen = null; }
  if (shouldShow(seen)) open();
  return { open };
}
