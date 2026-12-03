// Settings › Report a problem: collects the facts in report/model.js and copies them. Text nodes only.
import { windowsName, reportText } from './model.js';
const $ = (id) => document.getElementById(id);

export function initReport({ appVersion, linked, bridgeOn, gameLabel, webError = () => '' }) {
  async function collect() {
    let pv = '', engine = '';
    try {
      const d = await navigator.userAgentData?.getHighEntropyValues?.(['platformVersion', 'fullVersionList']);
      pv = d?.platformVersion || '';
      const b = (d?.fullVersionList || []).find((x) => /Edge|Chrom/i.test(x.brand) && !/Not/i.test(x.brand));
      engine = b ? `${b.brand} ${b.version}` : '';
    } catch { /* not available */ }
    return reportText({
      app: `OmniGlass OS ${appVersion || ''}`.trim(), windows: windowsName(pv, navigator.userAgent), engine: engine || 'Edge WebView2',
      dpr: window.devicePixelRatio, screen: [screen.width, screen.height], win: [window.innerWidth, window.innerHeight],
      view: document.body.dataset.view || 'local', linked: linked(), bridge: bridgeOn(), overlayKeys: $('hkState')?.dataset.base || 'not known',
      game: gameLabel(), webError: webError(), when: new Date().toISOString(),
    });
  }
  $('rpGo').addEventListener('click', async () => {
    const t = await collect(); $('rpText').value = t; $('rpText').hidden = false;
    try { await navigator.clipboard.writeText(t); $('rpMsg').textContent = 'Copied. Paste it into your message to the developer and say what happened.'; }
    catch { $('rpMsg').textContent = 'Select the text below and copy it.'; }
  });
}
