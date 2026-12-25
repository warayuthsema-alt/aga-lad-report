/* ตัวนับถอยหลังสำหรับฝังในระบบถาม-ตอบ (conference-qa) อ่านอย่างเดียว คุมเวลาจาก conference-timer
   AGATimer({hall, el, alert}) : el = ป้ายเวลา, alert = ขึ้นเตือนเต็มจอเมื่อถึงจุดเตือน
   สีและจุดเตือนต้องตรงกับ conference-timer/index.html */
window.AGATimer = function (o) {
  'use strict';
  const MARKS = [60, 45, 30, 15, 5, 2];
  const COL = { 60: ['#fff6c4', '#111015'], 45: ['#ffeb8a', '#111015'], 30: ['#ffd633', '#111015'], 15: ['#ffab1a', '#111015'], 5: ['#ff6a13', '#111015'], 2: ['#c4161c', '#fff'] };
  const css = document.createElement('style');
  css.textContent = '.agat{display:inline-flex;align-items:center;gap:.5em;padding:.25em .8em;border-radius:999px;background:var(--tb,#07524d);color:var(--tf,#fff);font-family:Archivo,Prompt,sans-serif;font-weight:700;font-variant-numeric:tabular-nums;white-space:nowrap;box-shadow:0 0 0 2px #1110151a}' +
    '.agat small{font:500 .6em Prompt,sans-serif}.agat.hit{animation:agat 1s ease-in-out 8 alternate}@keyframes agat{to{transform:scale(1.12)}}' +
    '.agat-full{position:fixed;inset:0;z-index:50;background:var(--tb);color:var(--tf);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1vh;text-align:center;font-family:Prompt,sans-serif;animation:agatf 1s ease-in-out 8 alternate}' +
    '.agat-full p{margin:0;font-size:min(7vw,12vh);font-weight:600;line-height:1.3}.agat-full strong{font-family:Archivo,sans-serif;font-size:min(34vw,54vh);line-height:.95}' +
    '@keyframes agatf{from{background:var(--tb)}to{background:color-mix(in srgb,var(--tb) 70%,var(--tm,#fff))}}';
  document.head.appendChild(css);
  const cfg = window.QA_CFG, el = o.el;
  el.classList.add('agat'); el.hidden = true;
  let st = null, off = 0, best = 1e9, bestAt = 0, prev = null, full = null, until = 0;
  const poll = async () => {
    const a = performance.now(), ac = new AbortController(), t = setTimeout(() => ac.abort(), 6000);
    try {
      const r = await fetch(cfg.url + '/rest/v1/rpc/timer_get', { method: 'POST', signal: ac.signal, headers: { apikey: cfg.key, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_hall: o.hall }) });
      const d = r.ok ? await r.json() : null, b = performance.now();
      if (d && !d.error) { if (b - a <= best || b - bestAt > 60000) { best = b - a; bestAt = b; off = d.now_ms - (a + b) / 2; } st = d; }
    } catch (e) {}
    clearTimeout(t); setTimeout(poll, 2000);
  };
  const paint = (n, m) => { n.style.setProperty('--tb', m ? COL[m][0] : '#07524d'); n.style.setProperty('--tf', m ? COL[m][1] : '#fff'); n.style.setProperty('--tm', m === 2 ? '#1a0002' : '#fff'); };
  const close = () => { if (full) { full.remove(); full = null; } };
  setInterval(() => {
    if (!st) return;
    el.hidden = st.status === 'idle';
    if (el.hidden) { prev = null; close(); return; }
    const run = st.status === 'run', ms = run ? st.ends_ms - performance.now() - off : st.remain_ms;
    const s = ms >= 0 ? Math.ceil(ms / 1000) : Math.floor(-ms / 1000);
    const txt = (ms < 0 ? '+' : '') + String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
    const lab = ms <= 0 ? 'หมดเวลา' : run ? 'เหลือ' : 'หยุดชั่วคราว', k = lab + txt;
    if (el.dataset.k !== k) { el.dataset.k = k; el.innerHTML = '<small>' + lab + '</small>' + txt; }
    paint(el, MARKS.filter((m) => m * 60 < st.duration_s && ms <= m * 6e4).pop() || 0);
    let hit = 0;
    if (run && prev && prev.end === st.ends_ms) for (const m of MARKS) if (prev.ms > m * 6e4 && ms <= m * 6e4 && ms > m * 6e4 - 15000) hit = m;
    prev = run ? { ms, end: st.ends_ms } : null;
    if (hit) {
      until = performance.now() + 8000; el.classList.add('hit');
      if (o.alert) { close(); full = document.createElement('div'); full.className = 'agat-full'; full.setAttribute('role', 'alert'); full.innerHTML = '<p>เหลือเวลา</p><strong>' + hit + '</strong><p>นาที</p>'; paint(full, hit); document.body.appendChild(full); }
    }
    if (performance.now() > until || !run) { el.classList.remove('hit'); close(); }
  }, 200);
  poll();
};
