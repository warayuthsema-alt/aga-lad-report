/* AGA LEED IPM monthly report engine — ใช้กับ rasa.html, aia.html
   รายงานตามข้อกำหนด LEED O+M (EQ: Integrated Pest Management): บันทึกการตรวจ/เฝ้าระวัง, log การใช้สารเคมี 100%,
   แยก Least-toxic / Non least-toxic, การแจ้งเตือนผู้ใช้อาคารล่วงหน้า (Universal notification), มาตรการป้องกันไม่ใช้สารเคมี,
   บันทึกข้อร้องเรียน, ทะเบียนสารที่อนุมัติ, รูปภาพ และการรับรอง
   Backend: Supabase lad_sites / lad_reports ผ่าน lad_* (พนักงาน) และ lad_c_* (ลิงก์ลูกค้า) — ไม่ยุ่งกับระบบมูลนิธิ */
"use strict";
const SITE = window.SITE;
const DEF = LEED_SITES[SITE];
const SB = 'https://zhdigumxkjfvrkkmqqpk.supabase.co';
const ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InpoZGlndW14a2pmdnJra21xcXBrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODIyMjI2NjcsImV4cCI6MjA5Nzc5ODY2N30.NJpFFXX_KYGgICo3WNaevMxjXc0EB9X7rOzOhWXiIK0';
const BUCKET = 'pest-reports';
const LOGO = 'img/logo.png';
const TH_M = ['มกราคม','กุมภาพันธ์','มีนาคม','เมษายน','พฤษภาคม','มิถุนายน','กรกฎาคม','สิงหาคม','กันยายน','ตุลาคม','พฤศจิกายน','ธันวาคม'];
const EN_M = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const EN_S = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

/* ───────── helpers ───────── */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const nl = s => esc(s).replace(/\n/g, '<br>');
const pad = n => String(n).padStart(2, '0');
const mk = (y, m) => y + '-' + pad(m);
const clone = o => JSON.parse(JSON.stringify(o));
const sum = a => (a || []).reduce((t, v) => t + (+v || 0), 0);
const chunk = (a, n) => { const o = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o.length ? o : [[]]; };
function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(e._t); e._t = setTimeout(() => e.classList.remove('on'), 2600); }
function setStatus(t) { $('#status').textContent = t; }
function deepMerge(a, b) { for (const k of Object.keys(b || {})) { const v = b[k]; if (v && typeof v === 'object' && !Array.isArray(v) && a[k] && typeof a[k] === 'object' && !Array.isArray(a[k])) deepMerge(a[k], v); else a[k] = v; } return a; }
function addMonths(k, d) { let [y, m] = k.split('-').map(Number); m += d; while (m > 12) { m -= 12; y++ } while (m < 1) { m += 12; y-- } return mk(y, m); }
const mName = k => { const [y, m] = k.split('-').map(Number); return TH_M[m - 1] + ' ' + (y + 543) + ' / ' + EN_M[m - 1] + ' ' + y; };
const mShort = k => { const [y, m] = k.split('-').map(Number); return EN_S[m - 1] + '-' + String(y).slice(-2); };
function dBoth(iso) { if (!iso) return '-'; const [y, m, d] = iso.slice(0, 10).split('-').map(Number); return pad(d) + '/' + pad(m) + '/' + y; }
function dtBoth(iso) { if (!iso) return '-'; return dBoth(iso) + (iso.length > 10 ? ' ' + iso.slice(11, 16) : ''); }

/* ───────── backend ───────── */
let cfg = clone(DEF);
let Y, M;
const reports = {};
let KEY = null, ROLE = 'staff', STATUS = {};
const isClient = () => ROLE === 'client';
async function rpc(fn, args) {
  const r = await fetch(SB + '/rest/v1/rpc/' + fn, { method: 'POST', headers: { apikey: ANON, Authorization: 'Bearer ' + ANON, 'Content-Type': 'application/json' }, body: JSON.stringify(args || {}) });
  const t = await r.text(); if (!r.ok) { let m = t; try { m = JSON.parse(t).message } catch (e) { } throw new Error(m); } return t ? JSON.parse(t) : null;
}
async function loadCfg() {
  const c = isClient() ? (await rpc('lad_c_bootstrap', { k: KEY })).config : (await rpc('lad_bootstrap', { p_site: SITE })).config;
  cfg = deepMerge(clone(DEF), c || {});
}
async function loadReports() {
  const a = '2025-01', b = '2029-12';
  const o = (isClient() ? await rpc('lad_c_year', { k: KEY, p_from: a, p_to: b }) : await rpc('lad_year', { p_site: SITE, p_from: a, p_to: b })) || {};
  Object.keys(reports).forEach(k => delete reports[k]); Object.entries(o).forEach(([k, v]) => reports[k] = v);
}
async function loadStatus() {
  STATUS = {};
  try { const l = (isClient() ? await rpc('lad_c_list', { k: KEY }) : await rpc('lad_list', { p_site: SITE })) || []; l.forEach(x => STATUS[x.month] = x); } catch (e) { }
  renderSendBox(); labelMonths();
}
async function saveCfg() { await rpc('lad_save_config', { p_site: SITE, p_config: clone(cfg) }); }
let saveTimer = null, saving = false; const pending = new Set();
function markDirty() {
  if (isClient()) return; const k = curKey(); pending.add(k); if (reports[k]) delete reports[k]._new;
  setStatus('ยังไม่บันทึก…'); clearTimeout(saveTimer); saveTimer = setTimeout(flush, 900);
}
async function flush() {
  if (saving) { clearTimeout(saveTimer); saveTimer = setTimeout(flush, 600); return; }
  saving = true;
  try {
    for (const k of [...pending]) {
      pending.delete(k); const r = clone(reports[k]); delete r._new; r.updatedAt = new Date().toISOString();
      try { await rpc('lad_save_report', { p_site: SITE, p_month: k, p_data: r, p_send: false }); }
      catch (e) { pending.add(k); setStatus('บันทึกไม่สำเร็จ จะลองใหม่'); saveTimer = setTimeout(flush, 4000); return; }
    }
    setStatus('บันทึกแล้ว ✓'); clearTimeout(lsT); lsT = setTimeout(loadStatus, 1500);
  } finally { saving = false; }
}
let lsT = null;
async function uploadImg(blob, ext = 'jpg', type = 'image/jpeg') {
  const path = SITE + '/' + new Date().toISOString().slice(0, 7) + '/' + (crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(36).slice(2)) + '.' + ext;
  const r = await fetch(SB + '/storage/v1/object/' + BUCKET + '/' + path, { method: 'POST', headers: { apikey: ANON, Authorization: 'Bearer ' + ANON, 'Content-Type': type }, body: blob });
  if (!r.ok) throw new Error('อัปโหลดไม่สำเร็จ (' + r.status + ')'); return path;
}
const imgURL = id => !id ? '' : /^(data:|blob:|img\/|https?:)/.test(id) ? id : SB + '/storage/v1/object/public/' + BUCKET + '/' + id;
async function shrink(file, max = 1600, q = .84) {
  let bmp; try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }) } catch (e) { bmp = await createImageBitmap(file) }
  const s = Math.min(1, max / Math.max(bmp.width, bmp.height)); const c = document.createElement('canvas'); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
  return await new Promise(res => c.toBlob(res, 'image/jpeg', q));
}
function pickFiles(multiple, accept = 'image/*') { return new Promise(res => { const fi = $('#fileIn'); fi.value = ''; fi.multiple = multiple; fi.accept = accept; fi.onchange = () => res([...fi.files]); fi.click(); }); }

/* ───────── report model ───────── */
const LV = { none: 'ไม่พบ / None', low: 'ต่ำ / Low', med: 'ปานกลาง / Moderate', high: 'สูง / High' };
const NOTI = { pre: 'แจ้งล่วงหน้า / Prior notice', emg: 'ฉุกเฉิน แจ้งภายหลัง / Emergency (post-notice)', none: 'ไม่ได้แจ้ง / Not notified' };
const ST = { open: 'ดำเนินการอยู่ / Open', done: 'แก้ไขแล้ว / Closed' };
const RESP = ['AGA', 'อาคาร / Building', 'ผู้เช่า / Tenant'];
function prevReport(k) { const ks = Object.keys(reports).filter(x => x < k && !reports[x]._new).sort(); return ks.length ? reports[ks[ks.length - 1]] : null; }
function blank(k) {
  const p = prevReport(k) ? normalize(clone(prevReport(k))) : null;
  return {
    visits: [{ date: '', time: (p && p.visits[0] && p.visits[0].time) || cfg.svcTime || '', techs: (p && p.visits[0] && p.visits[0].techs) || (cfg.techs || []).join(', ') }],
    insp: (cfg.areas || []).map(a => ({ area: a, pest: '', level: 'none', cond: '', act: 'ตรวจสอบ ไม่พบสัตว์พาหะ / Inspected, no pest activity' })),
    dev: p ? p.dev.map(d => ({ type: d.type, area: d.area, total: d.total, active: 0, count: 0, note: '' })) : (cfg.devices || []).map(d => ({ type: d.type, area: d.area, total: d.total, active: 0, count: 0, note: '' })),
    apps: [], acts: p ? p.acts.filter(a => a.status !== 'done').map(a => Object.assign({}, a, { from: a.from || addMonths(k, -1) })) : [],
    cmp: [], photos: [], summary: '', rec: (p && p.rec) || '', bait: []
  };
}
function normalize(r) {
  r.visits = Array.isArray(r.visits) && r.visits.length ? r.visits : [{ date: '', time: '', techs: '' }];
  ['insp', 'dev', 'apps', 'acts', 'cmp', 'photos'].forEach(k => { if (!Array.isArray(r[k])) r[k] = []; });
  r.summary = r.summary || ''; r.rec = r.rec || '';
  if (hasBait()) { const cap = +cfg.bait.cap || 2; r.bait = cfg.bait.st.map((_, i) => { const x = (r.bait || [])[i] || {}; const n = Math.max(0, Math.min(cap, Math.round(+x.n || 0))); return { s: n && (!x.s || x.s === 'ok') ? 'gnaw' : (x.s || 'ok'), n, rep: x.rep || '', rem: x.rem || '' }; }); }
  return r;
}
const curKey = () => mk(Y, M);
function cur() { const k = curKey(); if (!reports[k]) { reports[k] = blank(k); reports[k]._new = true; } return normalize(reports[k]); }
function dataOf(k) { if (k === curKey()) return cur(); const r = reports[k]; return r && !r._new ? normalize(r) : null; }
function yearKeys() { const ys = cfg.yearStart || 1; const fy = M >= ys ? Y : Y - 1; return Array.from({ length: 12 }, (_, i) => addMonths(mk(fy, ys), i)); }
const hasBait = () => !!(cfg.bait && cfg.bait.st && cfg.bait.st.length);
const BS = { ok: 'ปกติ ไม่กัดแทะ / No activity', gnaw: 'กัดแทะ / Gnawed', lost: 'เหยื่อหาย / Bait missing', dmg: 'กล่องชำรุด-เคลื่อนย้าย / Damaged-moved', na: 'เข้าตรวจไม่ได้ / No access' };
const BS_S = { ok: 'ปกติ', gnaw: 'กัดแทะ', lost: 'เหยื่อหาย', dmg: 'ชำรุด', na: 'เข้าไม่ได้' };
function baitStat(r) { if (!r || !hasBait() || !r.bait || !r.bait.length) return null; const b = r.bait; const cap = +cfg.bait.cap || 2;
  const act = b.filter(x => x.s === 'gnaw' || x.s === 'lost' || x.n > 0).length, blocks = sum(b.map(x => x.n));
  return { tot: b.length, act, blocks, pct: Math.round(blocks * 1000 / (b.length * cap)) / 10, stPct: Math.round(act * 1000 / b.length) / 10, issue: b.filter(x => x.s === 'dmg' || x.s === 'na').length }; }
function syncBaitDev(r) { const bs = baitStat(r); if (!bs) return; let d = r.dev.find(x => /เหยื่อ|bait/i.test(x.type));
  if (!d) { d = { type: 'กล่องเหยื่อพิษกำจัดหนู / Rodent bait station', area: 'รอบอาคาร / Perimeter', note: '' }; r.dev.unshift(d); }
  d.total = bs.tot; d.active = bs.act; d.count = bs.blocks; d.note = `กัดแทะ ${bs.blocks} ก้อน (${bs.pct}%) / ${bs.blocks} blocks gnawed`; }
const chemOf = n => (cfg.chems || []).find(c => c.name === n);
const isLeast = a => (a.cat || (chemOf(a.chem) || {}).cat) === 'least';

/* ───────── LEED compliance checks ───────── */
function notifyOk(a) {
  if (isLeast(a)) return { ok: true, t: 'ไม่ต้องแจ้ง (Least-toxic) / Not required' };
  const at = a.date ? new Date(a.date + 'T' + (a.time || '00:00')) : null, nt = a.notice ? new Date(a.notice) : null;
  if (a.noti === 'pre' && at && nt) { const h = (at - nt) / 3600000; return { ok: h >= cfg.notifyBefore, t: `แจ้ง ${dtBoth(a.notice)} (ล่วงหน้า ${Math.floor(h)} ชม. / ${Math.floor(h)} h prior)` }; }
  if (a.noti === 'emg' && at && nt) { const h = (nt - at) / 3600000; return { ok: h >= 0 && h <= cfg.emergencyHours, t: `ฉุกเฉิน แจ้ง ${dtBoth(a.notice)} (ภายใน ${Math.ceil(h)} ชม. / within ${Math.ceil(h)} h)` }; }
  return { ok: false, t: a.noti === 'none' ? 'ไม่ได้แจ้ง / Not notified' : 'ไม่ระบุวันที่แจ้ง / Notice date missing' };
}
function stats(r) {
  const apps = r.apps, nonL = apps.filter(a => !isLeast(a)), least = apps.length - nonL.length;
  const notiOk = nonL.filter(a => notifyOk(a).ok).length;
  const logOk = apps.filter(a => a.date && a.area && a.chem && a.qty && a.by).length;
  const inReg = apps.filter(a => chemOf(a.chem)).length;
  const activeAreas = r.insp.filter(x => x.level && x.level !== 'none').length;
  const devTot = sum(r.dev.map(d => d.total)), devAct = sum(r.dev.map(d => d.active));
  return { apps: apps.length, least, nonL: nonL.length, notiOk, logOk, inReg, insp: r.insp.length, activeAreas, devTot, devAct,
    devCount: sum(r.dev.map(d => d.count)), actOpen: r.acts.filter(a => a.status !== 'done').length, actDone: r.acts.filter(a => a.status === 'done').length,
    cmp: r.cmp.length, cmpOpen: r.cmp.filter(c => c.status !== 'done').length, leastPct: apps.length ? Math.round(least * 100 / apps.length) : 100 };
}
function compliance(r) {
  const s = stats(r);
  return [
    ['มีแผน IPM ที่ครอบคลุมอาคารและพื้นที่ภายนอก / IPM plan in place covering building & grounds', true, 'ตามแผน IPM ของอาคาร / Per building IPM plan'],
    ['ตรวจสอบและเฝ้าระวังก่อนใช้สารเคมี / Inspection & monitoring conducted before treatment', s.insp > 0 && r.visits.some(v => v.date), `${s.insp} พื้นที่ · ${r.visits.filter(v => v.date).length} ครั้ง / ${s.insp} areas · ${r.visits.filter(v => v.date).length} visit(s)`],
    ['บันทึกการใช้สารเคมีครบทุกครั้ง (100%) / Pesticide applications logged 100%', s.apps === s.logOk, s.apps ? `${s.logOk}/${s.apps} รายการครบถ้วน / complete` : 'ไม่มีการใช้สารเคมี / No application'],
    ['ใช้เฉพาะสารในทะเบียนที่อนุมัติ / Only approved products used', s.apps === s.inReg, s.apps ? `${s.inReg}/${s.apps}` : '-'],
    ['ใช้สาร Least-toxic เป็นลำดับแรก / Least-toxic methods prioritized', s.leastPct >= 50 || !s.apps, `Least-toxic ${s.least} · Non ${s.nonL} (${s.leastPct}%)`],
    [`แจ้งผู้ใช้อาคารก่อนใช้สาร Non least-toxic ≥ ${cfg.notifyBefore} ชม. (ฉุกเฉินแจ้งภายใน ${cfg.emergencyHours} ชม.) / Universal notification`, s.nonL === s.notiOk, s.nonL ? `${s.notiOk}/${s.nonL} ถูกต้อง / compliant` : 'ไม่มีการใช้สาร Non least-toxic / None applied'],
    ['มาตรการป้องกันแบบไม่ใช้สารเคมี & ติดตามการแก้ไข / Non-chemical controls & corrective actions tracked', true, `แก้ไขแล้ว ${s.actDone} · ค้าง ${s.actOpen} / Closed ${s.actDone} · Open ${s.actOpen}`],
    ['บันทึกและตอบสนองข้อร้องเรียน / Occupant pest sightings recorded & responded', s.cmpOpen === 0, `${s.cmp} รายการ · ค้าง ${s.cmpOpen} / ${s.cmp} reported · ${s.cmpOpen} open`]
  ];
}

/* ───────── page builders ───────── */
function head(t, sub) { return `<div class="hd"><img src="${LOGO}"><div><div class="t1">${esc(t)}</div><div class="t2">${esc(sub || cfg.building)}</div></div>
  <div class="rt"><span class="lb">${esc(cfg.leed)}</span><br>${esc(cfg.client)}<br>${esc(mName(curKey()))}</div></div>`; }
function foot() { return `<div class="ft"><span>Advance Group Asia Co., Ltd. · Integrated Pest Management Monthly Report</span><span>${esc(cfg.contracts.join(', '))}</span></div>`; }
function page(o, name, title, sub, body) { return { o, name, html: `<div class="pg ${o} lp">${head(title, sub)}<div class="bd">${body}</div>${foot()}</div>` }; }
function cover() {
  const k = curKey();
  return { o: 'P', name: 'หน้าปก', html: `<div class="pg P cov th"><div class="cv-bar"></div><img class="cv-logo" src="${LOGO}"><div class="cv-body">
  <div class="cv-t">รายงานการจัดการสัตว์พาหะแบบผสมผสาน</div><div class="cv-s">Integrated Pest Management (IPM) Monthly Report</div>
  <div class="cv-s" style="font-size:17px;margin-top:10px">${esc(cfg.leed)}</div>
  ${cfg.contracts.map(c => `<div class="cv-s" style="margin-top:10px">เลขที่สัญญา / Contract No. ${esc(c)}</div>`).join('')}
  <div class="cv-t" style="margin-top:14px">ประจำเดือน ${esc(mName(k))}</div>
  <div class="cv-s" style="margin-top:22px">เสนอ / Present to</div><div class="cv-s">${esc(cfg.client)}</div>${cfg.clientEN && cfg.clientEN !== cfg.client ? `<div class="cv-s">${esc(cfg.clientEN)}</div>` : ''}<div class="cv-s" style="font-weight:400">${esc(cfg.building)}</div>
  <div class="cv-s" style="margin-top:22px">จัดทำโดย / Prepared by</div><div class="cv-s">${esc(cfg.preparer)}</div><div class="cv-s" style="font-weight:400;font-size:17px">${esc(cfg.preparerTitle)}</div></div>
  <div class="cv-wave2"></div><div class="cv-wave"></div><div class="cv-band"><div class="cv-aipm">Advance<br>Integrated<br>Pest Management</div><div class="cv-tel">02 704 5333</div>
  <div class="cv-foot"><b>Advance Group Asia Co.,Ltd | บริษัท แอ๊ดวานซ์ กรุ๊ป เอเซีย จำกัด</b><br>234/9 ถนนเสรีไทย แขวงคันนายาว เขตคันนายาว กรุงเทพมหานคร 10230 · โทร 02-704-5333 · แฟกซ์ 02-704-5353<br>callcenter@advancegroupasia.com · www.advancegroupasia.com</div></div></div>` };
}
function barChart(labels, series, w, h, title) {
  const max = Math.max(1, ...labels.map((_, i) => sum(series.map(s => s.v[i] || 0))));
  const step = max <= 5 ? 1 : Math.ceil(max / 5); const top = step * Math.ceil(max / step);
  const L = 34, B = 34, T = 30, pw = w - L - 10, ph = h - B - T, bw = pw / labels.length;
  let g = `<text x="${w / 2}" y="14" text-anchor="middle" font-size="12" font-weight="700">${esc(title)}</text>`;
  for (let v = 0; v <= top; v += step) { const y = T + ph - v / top * ph; g += `<line x1="${L}" x2="${w - 10}" y1="${y}" y2="${y}" stroke="#ddd"/><text x="${L - 5}" y="${y + 4}" font-size="10" text-anchor="end">${v}</text>`; }
  labels.forEach((lb, i) => { let base = 0; series.forEach(s => { const v = s.v[i]; if (v == null) return; const hh = v / top * ph; const y = T + ph - (base + v) / top * ph;
     const bwd = Math.min(bw * .6, 70); if (hh > 0) g += `<rect x="${L + i * bw + (bw - bwd) / 2}" y="${y}" width="${bwd}" height="${hh}" fill="${s.c}"/>`; base += v; });
    if (base) g += `<text x="${L + i * bw + bw / 2}" y="${T + ph - base / top * ph - 3}" font-size="10" text-anchor="middle">${base}</text>`;
    g += `<text x="${L + i * bw + bw / 2}" y="${T + ph + 13}" font-size="10" text-anchor="middle">${esc(lb)}</text>`; });
  g += series.map((s, j) => `<rect x="${L + j * 170}" y="${h - 12}" width="10" height="10" fill="${s.c}"/><text x="${L + j * 170 + 14}" y="${h - 3}" font-size="10">${esc(s.n)}</text>`).join('');
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="Sarabun,sans-serif">${g}</svg>`;
}
function pageSummary(r) {
  const s = stats(r), ks = yearKeys(), k = curKey();
  const Dm = ks.map(x => x <= k ? dataOf(x) : null);
  const visits = r.visits.filter(v => v.date).map(v => dBoth(v.date) + (v.time ? ' ' + v.time : '')).join(', ') || '-';
  const comp = compliance(r);
  return page('P', 'สรุปผลและการปฏิบัติตาม LEED', 'สรุปผลและการปฏิบัติตาม LEED', 'Executive Summary & LEED IPM Compliance', `
  <table class="kv t" style="font-size:12px"><tr><td>อาคาร / Building</td><td>${esc(cfg.building)}</td></tr><tr><td>ลูกค้า / Client</td><td>${esc(cfg.client)}${cfg.clientEN && cfg.clientEN !== cfg.client ? ' · ' + esc(cfg.clientEN) : ''}</td></tr>
  <tr><td>สัตว์พาหะตามสัญญา / Target pests</td><td>${esc(cfg.pests)}</td></tr><tr><td>วันที่เข้าบริการ / Service dates</td><td>${esc(visits)}</td></tr>
  <tr><td>ผู้ปฏิบัติงาน / Technicians</td><td>${esc([...new Set(r.visits.map(v => v.techs).filter(Boolean))].join(', ') || '-')}</td></tr></table>
  <div class="tiles"><div class="tile"><b>${s.insp}</b><span>พื้นที่ตรวจ<br>Areas inspected</span></div><div class="tile"><b class="${s.activeAreas ? 'mid' : 'ok'}">${s.activeAreas}</b><span>พื้นที่พบสัตว์พาหะ<br>Areas with activity</span></div>
  <div class="tile"><b>${s.apps}</b><span>ครั้งที่ใช้สารเคมี<br>Applications</span></div><div class="tile"><b>${s.leastPct}%</b><span>Least-toxic<br>(${s.least} / ${s.apps})</span></div>
  <div class="tile"><b class="${s.nonL === s.notiOk ? 'ok' : 'bad'}">${s.notiOk}/${s.nonL}</b><span>แจ้งเตือนถูกต้อง<br>Notification compliant</span></div><div class="tile"><b>${s.devAct}/${s.devTot}</b><span>อุปกรณ์ที่พบกิจกรรม<br>Devices with activity</span></div>
  <div class="tile"><b class="${s.actOpen ? 'mid' : 'ok'}">${s.actOpen}</b><span>มาตรการค้างดำเนินการ<br>Open corrective actions</span></div><div class="tile"><b class="${s.cmpOpen ? 'bad' : 'ok'}">${s.cmp}</b><span>ข้อร้องเรียน<br>Occupant complaints</span></div></div>
  <h3>ตรวจสอบการปฏิบัติตามข้อกำหนด <small>LEED IPM compliance checklist</small></h3>
  <table class="t"><tr><th style="width:52%">ข้อกำหนด<small>Requirement</small></th><th style="width:12%">ผล<small>Status</small></th><th>รายละเอียด<small>Evidence</small></th></tr>
  ${comp.map(([t, ok, e]) => `<tr><td>${esc(t)}</td><td class="c ${ok ? 'ok' : 'bad'}">${ok ? '✔ ผ่าน / Met' : '✘ ไม่ผ่าน / Not met'}</td><td>${esc(e)}</td></tr>`).join('')}</table>
  <div style="display:flex;gap:6px;margin-top:8px">${barChart(ks.map(x => EN_S[+x.slice(5) - 1]), [{ n: 'Least-toxic', c: '#2e8b57', v: Dm.map(d => d ? stats(d).least : null) }, { n: 'Non least-toxic', c: '#e0531f', v: Dm.map(d => d ? stats(d).nonL : null) }], 362, 190, 'การใช้สารเคมีรายเดือน / Monthly applications')}
  ${barChart(ks.map(x => EN_S[+x.slice(5) - 1]), [{ n: 'อุปกรณ์ที่พบกิจกรรม / Active devices', c: '#1f5fa8', v: Dm.map(d => d ? stats(d).devAct : null) }], 362, 190, 'การเฝ้าระวังด้วยอุปกรณ์ / Monitoring activity')}</div>
  <h3>สรุปผล / Summary</h3><div class="note">${nl(r.summary || autoSummary(r))}</div>`);
}
function autoSummary(r) {
  const s = stats(r); const act = r.insp.filter(x => x.level !== 'none');
  return `ทีมบริการเข้าตรวจสอบและเฝ้าระวัง ${s.insp} พื้นที่ ${act.length ? 'พบกิจกรรมสัตว์พาหะ ' + act.length + ' พื้นที่ (' + act.map(x => x.area.split(' / ')[0]).join(', ') + ')' : 'ไม่พบกิจกรรมสัตว์พาหะ'} มีการใช้สารเคมี ${s.apps} ครั้ง เป็น Least-toxic ${s.least} ครั้ง${s.nonL ? ' และ Non least-toxic ' + s.nonL + ' ครั้ง ซึ่งแจ้งผู้ใช้อาคารตามข้อกำหนด ' + s.notiOk + ' ครั้ง' : ''}
Inspected and monitored ${s.insp} areas; ${act.length ? 'pest activity found in ' + act.length + ' area(s)' : 'no pest activity found'}. ${s.apps} application(s) made — ${s.least} least-toxic${s.nonL ? ', ' + s.nonL + ' non least-toxic with ' + s.notiOk + ' meeting the notification requirement' : ''}.`;
}
function pagesInsp(r) {
  return chunk(r.insp, 15).map((rows, pi, all) => page('L', 'การตรวจสอบพื้นที่', 'บันทึกการตรวจสอบและเฝ้าระวังรายพื้นที่' + (all.length > 1 ? ` (${pi + 1}/${all.length})` : ''), 'Inspection & Monitoring Log', `
  <table class="t"><tr><th style="width:4%">#</th><th style="width:18%">พื้นที่<small>Area / Location</small></th><th style="width:12%">สัตว์พาหะที่พบ<small>Pest observed</small></th><th style="width:10%">ระดับ<small>Activity level</small></th>
  <th style="width:26%">สภาพเอื้อต่อสัตว์พาหะ<small>Conducive conditions</small></th><th>การดำเนินการ<small>Action taken</small></th></tr>
  ${rows.map((x, i) => `<tr><td class="c">${pi * 15 + i + 1}</td><td>${esc(x.area)}</td><td>${esc(x.pest || '-')}</td><td class="c ${x.level === 'none' ? 'ok' : x.level === 'high' ? 'bad' : 'mid'}">${esc(LV[x.level] || '-')}</td><td>${nl(x.cond || '-')}</td><td>${nl(x.act || '-')}</td></tr>`).join('') || '<tr><td colspan="6" class="c">-</td></tr>'}</table>`));
}
function pageDev(r) {
  const s = stats(r);
  return page('P', 'อุปกรณ์เฝ้าระวัง', 'ผลการตรวจอุปกรณ์เฝ้าระวังสัตว์พาหะ', 'Pest Monitoring Devices', `
  <table class="t"><tr><th>อุปกรณ์<small>Device</small></th><th>พื้นที่<small>Area</small></th><th style="width:10%">จำนวนจุด<small>Total</small></th><th style="width:12%">จุดที่พบกิจกรรม<small>With activity</small></th><th style="width:10%">% พบ<small>% Active</small></th><th style="width:11%">จำนวนที่จับได้<small>Catch / count</small></th><th>หมายเหตุ<small>Remark</small></th></tr>
  ${r.dev.map(d => { const p = +d.total ? Math.round(+d.active * 100 / +d.total) : 0; return `<tr><td>${esc(d.type)}</td><td>${esc(d.area)}</td><td class="c">${+d.total || 0}</td><td class="c">${+d.active || 0}</td><td class="c ${p ? (p >= 30 ? 'bad' : 'mid') : 'ok'}">${p}%</td><td class="c">${+d.count || 0}</td><td>${nl(d.note || '-')}</td></tr>`; }).join('') || '<tr><td colspan="7" class="c">-</td></tr>'}
  <tr><td colspan="2"><b>รวม / Total</b></td><td class="c"><b>${s.devTot}</b></td><td class="c"><b>${s.devAct}</b></td><td class="c"><b>${s.devTot ? Math.round(s.devAct * 100 / s.devTot) : 0}%</b></td><td class="c"><b>${s.devCount}</b></td><td></td></tr></table>
  <div style="margin-top:14px">${barChart(r.dev.map((d, i) => String(i + 1)), [{ n: 'จุดที่พบกิจกรรม / Active', c: '#e0531f', v: r.dev.map(d => +d.active || 0) }, { n: 'ไม่พบ / No activity', c: '#9bc7b0', v: r.dev.map(d => Math.max(0, (+d.total || 0) - (+d.active || 0))) }], 726, 260, 'สัดส่วนจุดที่พบกิจกรรมแยกตามอุปกรณ์ (ลำดับตามตาราง) / Activity by device (row no.)')}</div>
  <div class="note def">ใช้อุปกรณ์เฝ้าระวังเพื่อตรวจหาสัตว์พาหะก่อนตัดสินใจใช้สารเคมี ตามหลัก IPM ของ LEED (Monitoring before treatment). หากจุดใดพบกิจกรรมต่อเนื่อง จะเพิ่มมาตรการป้องกันแบบไม่ใช้สารเคมีเป็นลำดับแรก
Monitoring devices are used to detect pests before any treatment decision, as required by the LEED IPM approach. Recurring activity triggers non-chemical controls first.</div>`);
}
function pagesApps(r) {
  if (!r.apps.length) return [page('L', 'บันทึกการใช้สารเคมี', 'บันทึกการใช้สารเคมี', 'Pesticide Application Log', `<div class="empty">ไม่มีการใช้สารเคมีในเดือนนี้ / No pesticide applications this month</div>`)];
  return chunk(r.apps, 11).map((rows, pi, all) => page('L', 'บันทึกการใช้สารเคมี', 'บันทึกการใช้สารเคมี' + (all.length > 1 ? ` (${pi + 1}/${all.length})` : ''), 'Pesticide Application Log & Notification Record', `
  <table class="t" style="font-size:10.5px"><tr><th>#</th><th>วัน-เวลา<small>Date / Time</small></th><th>พื้นที่<small>Location</small></th><th>เป้าหมาย<small>Target pest</small></th><th>ชื่อการค้า<small>Product</small></th><th>สารออกฤทธิ์<small>Active ingredient</small></th><th>ทะเบียน<small>Reg. No.</small></th>
  <th>ปริมาณ<small>Quantity</small></th><th>วิธีการ<small>Method</small></th><th>ประเภท<small>LEED class</small></th><th style="width:15%">การแจ้งเตือน<small>Occupant notification</small></th><th>ผู้ใช้สาร<small>Applicator</small></th></tr>
  ${rows.map((a, i) => { const c = chemOf(a.chem) || {}; const n = notifyOk(a); const L = isLeast(a); return `<tr><td class="c">${pi * 11 + i + 1}</td><td>${esc(dBoth(a.date))}<br>${esc(a.time || '')}</td><td>${esc(a.area)}</td><td>${esc(a.pest)}</td><td>${esc(a.chem)}</td><td>${esc(a.active || c.active || '-')}</td><td>${esc(a.reg || c.reg || '-')}</td><td class="c">${esc(a.qty)}</td><td>${esc(a.method || c.form || '-')}</td>
    <td class="c ${L ? 'ok' : 'mid'}">${L ? 'Least-toxic' : 'Non least-toxic'}</td><td class="${n.ok ? '' : 'bad'}">${n.ok ? '✔ ' : '✘ '}${esc(n.t)}</td><td>${esc(a.by)}</td></tr>`; }).join('')}</table>
  <div class="def" style="margin-top:6px">วิธีแจ้งเตือน / Notification method: ${esc(cfg.notifyMethod)} · เกณฑ์: แจ้งล่วงหน้าอย่างน้อย ${cfg.notifyBefore} ชม. และติดประกาศต่ออีก ${cfg.notifyAfter} ชม. หลังใช้สาร; กรณีฉุกเฉินแจ้งภายใน ${cfg.emergencyHours} ชม. หลังใช้สาร
  / Notice ≥ ${cfg.notifyBefore} h before and kept ${cfg.notifyAfter} h after application; emergency applications notified within ${cfg.emergencyHours} h after.</div>`));
}
function pagesActs(r) {
  if (!r.acts.length) return [page('L', 'มาตรการป้องกัน', 'มาตรการป้องกันแบบไม่ใช้สารเคมีและการแก้ไข', 'Non-chemical Controls & Corrective Actions', `<div class="empty">ไม่มีประเด็นที่ต้องแก้ไขในเดือนนี้ / No corrective actions required this month</div>`)];
  return chunk(r.acts, 10).map((rows, pi, all) => page('L', 'มาตรการป้องกัน', 'มาตรการป้องกันแบบไม่ใช้สารเคมีและการแก้ไข' + (all.length > 1 ? ` (${pi + 1}/${all.length})` : ''), 'Non-chemical Controls & Corrective Actions (Sanitation, Exclusion, Maintenance)', `
  <table class="t"><tr><th>#</th><th style="width:20%">ประเด็นที่พบ<small>Finding</small></th><th style="width:13%">พื้นที่<small>Location</small></th><th style="width:27%">ข้อเสนอแนะ / มาตรการ<small>Recommendation / control</small></th><th>ผู้รับผิดชอบ<small>Responsible</small></th><th>กำหนดเสร็จ<small>Due</small></th><th>สถานะ<small>Status</small></th><th>รูป<small>Photo</small></th></tr>
  ${rows.map((a, i) => `<tr><td class="c">${pi * 10 + i + 1}</td><td>${nl(a.issue)}${a.from ? `<br><small>(ยกมาจาก / carried from ${esc(mShort(a.from))})</small>` : ''}</td><td>${esc(a.area)}</td><td>${nl(a.rec)}</td><td>${esc(a.resp)}</td><td class="c">${esc(dBoth(a.due))}</td><td class="c ${a.status === 'done' ? 'ok' : 'mid'}">${esc(ST[a.status] || ST.open)}</td>
  <td class="c" style="width:90px">${a.photo ? `<div style="width:84px;height:60px;background:url('${imgURL(a.photo)}') center/cover"></div>` : '-'}</td></tr>`).join('')}</table>`));
}
function pageCmp(r) {
  return page('L', 'ข้อร้องเรียน', 'บันทึกการพบเห็นสัตว์พาหะ / ข้อร้องเรียนจากผู้ใช้อาคาร', 'Occupant Pest Sighting & Complaint Log', r.cmp.length ? `
  <table class="t"><tr><th>#</th><th>วันที่แจ้ง<small>Reported</small></th><th>ผู้แจ้ง<small>Reported by</small></th><th>พื้นที่<small>Location</small></th><th>สัตว์พาหะ<small>Pest</small></th><th style="width:22%">รายละเอียด<small>Details</small></th><th style="width:24%">การตอบสนอง / แก้ไข<small>Response</small></th><th>วันที่ดำเนินการ<small>Responded</small></th><th>สถานะ<small>Status</small></th></tr>
  ${r.cmp.map((c, i) => `<tr><td class="c">${i + 1}</td><td>${esc(dBoth(c.date))}</td><td>${esc(c.by)}</td><td>${esc(c.area)}</td><td>${esc(c.pest)}</td><td>${nl(c.detail)}</td><td>${nl(c.resp)}</td><td>${esc(dBoth(c.rdate))}</td><td class="c ${c.status === 'done' ? 'ok' : 'bad'}">${esc(ST[c.status] || ST.open)}</td></tr>`).join('')}</table>`
    : `<div class="empty">ไม่มีข้อร้องเรียนหรือการแจ้งพบสัตว์พาหะในเดือนนี้ / No pest sightings or complaints reported this month</div>`);
}
function pageChem() {
  return page('L', 'ทะเบียนสารเคมี', 'ทะเบียนสารเคมีและอุปกรณ์ที่ได้รับอนุมัติ', 'Approved Product List & LEED Classification', `
  <table class="t"><tr><th>#</th><th>ชื่อการค้า<small>Product</small></th><th>สารออกฤทธิ์<small>Active ingredient</small></th><th>เลขทะเบียน<small>Reg. No. (Thai FDA)</small></th><th>รูปแบบการใช้<small>Formulation / method</small></th><th>เป้าหมาย<small>Target pest</small></th><th>ประเภท LEED<small>Classification</small></th></tr>
  ${(cfg.chems || []).map((c, i) => `<tr><td class="c">${i + 1}</td><td>${esc(c.name)}</td><td>${esc(c.active || '-')}</td><td>${esc(c.reg || '-')}</td><td>${esc(c.form)}</td><td>${esc(c.pest)}</td><td class="c ${c.cat === 'least' ? 'ok' : 'mid'}">${c.cat === 'least' ? 'Least-toxic' : 'Non least-toxic'}</td></tr>`).join('')}</table>
  <div class="note def"><b>นิยาม Least-toxic ตาม LEED:</b> เหยื่อในภาชนะ/กล่องล็อกที่ป้องกันการสัมผัส, เจลหรือครีมที่หยอดตามรอยแยกซอกมุม (Crack & crevice), สารที่ไม่ฟุ้งกระจาย, กับดักและอุปกรณ์ไม่ใช้สารเคมี — การฉีดพ่น พ่นหมอกควัน หรือรมยา ถือเป็น Non least-toxic ต้องแจ้งผู้ใช้อาคารล่วงหน้า
<b>LEED least-toxic definition:</b> baits in tamper-resistant/enclosed containers, gels or pastes applied as crack-and-crevice treatment, non-volatile products and non-chemical traps. Sprays, fogging and fumigation are non least-toxic and require universal notification.</div>`);
}
function pageBait(r) {
  const bs = baitStat(r), cap = +cfg.bait.cap || 2, half = Math.ceil(r.bait.length / 2), ks = yearKeys(), k = curKey();
  const tb = (from, to) => `<table class="t" style="font-size:10.5px"><tr><th style="width:42%">จุดวางกล่อง<small>Station</small></th><th>สถานะ<small>Status</small></th><th style="width:15%">กัดแทะ (ก้อน)<small>Gnawed</small></th><th style="width:16%">หมายเหตุ<small>Remark</small></th></tr>
    ${r.bait.slice(from, to).map((x, j) => `<tr><td>${esc(cfg.bait.st[from + j])}</td><td class="c ${x.s === 'ok' ? 'ok' : x.s === 'gnaw' || x.s === 'lost' ? 'bad' : 'mid'}">${esc(BS_S[x.s] || '-')}</td><td class="c">${x.n}</td><td>${esc([x.rep ? 'เปลี่ยนเหยื่อ' : '', x.rem].filter(Boolean).join(' · ') || '')}</td></tr>`).join('')}</table>`;
  return page('P', 'กล่องเหยื่อพิษกำจัดหนู', 'ผลตรวจกล่องเหยื่อพิษกำจัดหนู', 'Rodent Bait Station Inspection Record', `
  <div class="tiles"><div class="tile"><b>${bs.tot}</b><span>กล่องทั้งหมด<br>Total stations</span></div><div class="tile"><b class="${bs.act ? 'bad' : 'ok'}">${bs.act}</b><span>กล่องที่พบกัดแทะ<br>Stations with activity (${bs.stPct}%)</span></div>
  <div class="tile"><b class="${bs.blocks ? 'bad' : 'ok'}">${bs.blocks}</b><span>เหยื่อถูกกัดแทะ (ก้อน)<br>Blocks gnawed (${bs.pct}%)</span></div><div class="tile"><b class="${bs.issue ? 'mid' : 'ok'}">${bs.issue}</b><span>ชำรุด / เข้าไม่ได้<br>Damaged / no access</span></div></div>
  <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">${tb(0, half)}${tb(half, r.bait.length)}</div>
  <div style="margin-top:6px">${barChart(ks.map(x => EN_S[+x.slice(5) - 1]), [{ n: 'กล่องที่พบกัดแทะ / Stations with activity', c: '#c0392b', v: ks.map(x => { const d = x <= k ? dataOf(x) : null; const b = baitStat(d); return b ? b.act : null; }) }], 726, 175, 'จำนวนกล่องที่พบการกัดแทะรายเดือน / Monthly stations with rodent activity')}</div>
  <div class="def">% การกัดแทะ = จำนวนก้อนที่ถูกกัดแทะ × 100 ÷ (จำนวนกล่อง × ${cap} ก้อน) / Gnawing % = blocks gnawed × 100 ÷ (stations × ${cap} blocks) · กล่องเหยื่อเป็นแบบล็อกกันเปิด จัดเป็น Least-toxic ตาม LEED / Tamper-resistant stations = least-toxic under LEED</div>`);
}
function pagesLayout() {
  return (cfg.layouts || []).filter(l => l.id).map(l => page(l.o || 'L', 'แผนผัง', l.label || 'แผนผังตำแหน่งจุดวางอุปกรณ์', 'Pest Monitoring Device Location Plan', `<div style="position:absolute;inset:0;background:url('${imgURL(l.id)}') center/contain no-repeat"></div>`));
}
function pagesPhotos(r) {
  const ph = r.photos.filter(p => p.id); if (!ph.length) return [];
  return chunk(ph, 6).map((rows, pi, all) => page('P', 'รูปภาพ', 'รูปภาพการปฏิบัติงาน' + (all.length > 1 ? ` (${pi + 1}/${all.length})` : ''), 'Service Photographs', `<div class="pgrid">${rows.map(p => `<div class="ph"><div class="im" style="background-image:url('${imgURL(p.id)}')"></div><p>${esc(p.cap || '')}</p></div>`).join('')}</div>`));
}
function pageSign(r) {
  const last = r.visits.map(v => v.date).filter(Boolean).sort().pop();
  return page('P', 'การรับรอง', 'ข้อเสนอแนะและการรับรองรายงาน', 'Recommendations & Certification', `
  <h3>ข้อเสนอแนะสำหรับอาคาร <small>Recommendations to building management</small></h3><div class="note">${nl(r.rec || '-')}</div>
  <h3>การรับรอง <small>Certification</small></h3>
  <div class="note">ขอรับรองว่าการให้บริการกำจัดสัตว์พาหะในเดือน ${esc(mName(curKey()))} ได้ดำเนินการตามแผนการจัดการสัตว์พาหะแบบผสมผสาน (IPM) ของอาคาร โดยตรวจสอบและเฝ้าระวังก่อนใช้สารเคมี เลือกใช้วิธีที่มีความเป็นพิษน้อยที่สุดเป็นลำดับแรก และบันทึกการใช้สารเคมีทุกครั้งตามข้อกำหนด ${esc(cfg.leed)}
We certify that pest management services for ${esc(EN_M[M - 1] + ' ' + Y)} were performed in accordance with the building's Integrated Pest Management plan: monitoring before treatment, least-toxic methods first, and 100% of pesticide applications recorded as required by ${esc(cfg.leed)}.</div>
  <div class="sg"><div><div class="ln"></div><b>ผู้ปฏิบัติงาน / Applicator</b><br>${esc((r.visits[0] && r.visits[0].techs || '').split(',')[0] || '')}<br>วันที่ / Date ${esc(dBoth(last))}</div>
  <div><div class="ln">${cfg.sign ? `<img src="${imgURL(cfg.sign)}">` : ''}</div><b>ผู้จัดทำรายงาน / Prepared by</b><br>${esc(cfg.preparer)}<br>${esc(cfg.preparerTitle)}</div>
  <div><div class="ln"></div><b>ผู้รับรายงาน / Acknowledged by</b><br>${esc(cfg.coordinator || '……………………………')}<br>${esc(cfg.coordinatorTitle)}</div></div>`);
}
function buildPages() {
  const r = cur(); const off = cfg.off || {}; const P = [cover()];
  P.push(pageSummary(r));
  if (!off.insp) P.push(...pagesInsp(r)); if (!off.dev) P.push(pageDev(r)); if (hasBait() && !off.bait) P.push(pageBait(r)); if (!off.layout) P.push(...pagesLayout()); P.push(...pagesApps(r));
  if (!off.acts) P.push(...pagesActs(r)); if (!off.cmp) P.push(pageCmp(r)); if (!off.chem) P.push(pageChem());
  P.push(...pagesPhotos(r)); P.push(pageSign(r));
  return P;
}

/* ───────── generic table editor ───────── */
function tableEd(el, rows, cols, blankRow, opt = {}) {
  const cell = (c, x, i) => {
    const v = x[c.k] ?? '';
    if (c.ro) return `<td class="ro">${c.ro(x)}</td>`;
    if (c.t === 'sel') return `<td><select data-i="${i}" data-k="${c.k}">${(typeof c.o === 'function' ? c.o() : c.o).map(o => { const [val, lab] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(val)}" ${val === v ? 'selected' : ''}>${esc(lab)}</option>`; }).join('')}${c.free && v && !(typeof c.o === 'function' ? c.o() : c.o).some(o => (Array.isArray(o) ? o[0] : o) === v) ? `<option selected>${esc(v)}</option>` : ''}</select></td>`;
    if (c.t === 'area') return `<td><textarea data-i="${i}" data-k="${c.k}" rows="2">${esc(v)}</textarea></td>`;
    if (c.t === 'photo') return `<td style="min-width:80px">${v ? `<img src="${esc(imgURL(v))}" style="width:70px;height:50px;object-fit:cover;display:block">` : ''}<button class="btn sm" data-ph="${i}" data-k="${c.k}">${v ? 'เปลี่ยน' : '+ รูป'}</button></td>`;
    return `<td><input type="${c.t || 'text'}" ${c.list ? `list="${c.list}"` : ''} data-i="${i}" data-k="${c.k}" value="${esc(v)}" ${c.t === 'number' ? 'min="0" style="width:80px"' : ''}></td>`;
  };
  const draw = () => {
    el.innerHTML = `<div class="edw"><table class="ed"><tr><th>#</th>${cols.map(c => `<th${c.w ? ` style="min-width:${c.w}px"` : ''}>${esc(c.h)}</th>`).join('')}<th></th></tr>
    ${rows.map((x, i) => `<tr><td class="ro">${i + 1}</td>${cols.map(c => cell(c, x, i)).join('')}<td class="x"><button data-del="${i}" title="ลบแถว">✕</button></td></tr>`).join('')}</table></div>
    <div class="row"><button class="btn" data-add>+ เพิ่มแถว</button>${opt.extra || ''}</div>`;
    el.querySelectorAll('[data-k]').forEach(e => { if (e.dataset.ph != null) return; const ev = e.tagName === 'SELECT' ? 'onchange' : 'oninput';
      e[ev] = () => { const x = rows[+e.dataset.i]; x[e.dataset.k] = e.type === 'number' ? +e.value : e.value; opt.onEdit && opt.onEdit(x, e.dataset.k, draw); markDirty(); }; });
    el.querySelectorAll('[data-ph]').forEach(b => b.onclick = async () => { const [f] = await pickFiles(false); if (!f) return; b.disabled = true; b.textContent = 'กำลังอัปโหลด…';
      try { rows[+b.dataset.ph][b.dataset.k] = await uploadImg(await shrink(f)); markDirty(); draw(); } catch (e) { toast(e.message); draw(); } });
    el.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { if (!confirm('ลบแถวที่ ' + (+b.dataset.del + 1) + ' ?')) return; rows.splice(+b.dataset.del, 1); markDirty(); draw(); });
    el.querySelector('[data-add]').onclick = () => { rows.push(blankRow()); markDirty(); draw(); };
    opt.after && opt.after(el, draw);
  };
  draw();
}

/* ───────── UI ───────── */
let TABS = [];
const mkTabs = () => [['info', 'การเข้าบริการ & สรุป'], ['insp', 'ตรวจพื้นที่'], ['dev', 'อุปกรณ์เฝ้าระวัง'], ...(hasBait() ? [['bait', 'กล่องเหยื่อหนู']] : []), ['apps', 'การใช้สารเคมี & แจ้งเตือน'], ['acts', 'มาตรการป้องกัน'], ['cmp', 'ข้อร้องเรียน'], ['photos', 'รูปภาพ'], ['out', 'ตรวจ & PDF'], ['cfg', 'ตั้งค่า']];
function buildShell() {
  TABS = mkTabs();
  document.title = cfg.title; $('#appTitle').textContent = cfg.title;
  $('#tabs').innerHTML = TABS.map(([k, t], i) => `<button data-t="${k}" class="${i ? '' : 'on'}">${k !== 'cfg' ? (i + 1) + ' ' : ''}${esc(t)}</button>`).join('');
  $('#tabs').querySelectorAll('button').forEach(b => b.onclick = () => goTab(b.dataset.t));
  $('main').insertAdjacentHTML('beforeend', TABS.map(([k], i) => `<section class="tab ${i ? '' : 'on'}" id="t-${k}"></section>`).join(''));
  document.body.insertAdjacentHTML('beforeend', '<datalist id="dlArea"></datalist><datalist id="dlTech"></datalist>');
}
function lists() {
  $('#dlArea').innerHTML = (cfg.areas || []).map(a => `<option value="${esc(a)}">`).join('');
  $('#dlTech').innerHTML = (cfg.techs || []).map(a => `<option value="${esc(a)}">`).join('');
}
function goTab(t) {
  document.querySelectorAll('#tabs button').forEach(x => x.classList.toggle('on', x.dataset.t === t));
  document.querySelectorAll('section.tab').forEach(s => s.classList.toggle('on', s.id === 't-' + t));
  if (t === 'out') renderOut(); if (t === 'dev' && hasBait()) renderDev(); window.scrollTo(0, 0);
}
function navRow(t) { const i = TABS.findIndex(x => x[0] === t); const p = TABS[i - 1], n = TABS[i + 1]; return `<div class="row" style="margin-top:8px">${p ? `<button class="btn" data-go="${p[0]}">← ย้อนกลับ</button>` : ''}${n && n[0] !== 'cfg' ? `<button class="btn pri" data-go="${n[0]}">ถัดไป: ${esc(n[1])} →</button>` : ''}</div>`; }
function bindNav(el) { el.querySelectorAll('[data-go]').forEach(b => b.onclick = () => goTab(b.dataset.go)); }
function card(title, hint, id) { return `<div class="card"><h2>${title}</h2>${hint ? `<p class="hint">${hint}</p>` : ''}<div id="${id}"></div></div>`; }

function renderInfo() {
  const r = cur(), el = $('#t-info');
  el.innerHTML = card('วันเข้าบริการ · ' + esc(mName(curKey())), 'เพิ่มได้หลายครั้งต่อเดือน · ผู้ปฏิบัติงานคั่นด้วย , ', 'edVisits')
    + `<div class="card"><h2>สรุปผลประจำเดือน (ไทย + อังกฤษ)</h2><p class="hint">เว้นว่างไว้ ระบบจะเขียนสรุปให้อัตโนมัติจากข้อมูลทุกแท็บ</p><textarea id="sumTx" rows="5" style="width:100%;font:inherit">${esc(r.summary)}</textarea>
    <div class="row"><button class="btn sm" id="autoSum">ใส่สรุปอัตโนมัติให้แก้ต่อ</button></div></div>
    <div class="card"><h2>ข้อเสนอแนะสำหรับอาคาร (หน้าสุดท้าย)</h2><textarea id="recTx" rows="5" style="width:100%;font:inherit" placeholder="เช่น ควรปิดช่องว่างใต้ประตูห้องขยะ / Seal the gap under the garbage room door">${esc(r.rec)}</textarea></div>` + navRow('info');
  tableEd($('#edVisits'), r.visits, [{ k: 'date', h: 'วันที่', t: 'date' }, { k: 'time', h: 'เวลา', t: 'time' }, { k: 'techs', h: 'ผู้ปฏิบัติงาน / Technicians', w: 300, list: 'dlTech' }], () => ({ date: '', time: '', techs: (r.visits[0] || {}).techs || '' }));
  $('#sumTx').oninput = e => { r.summary = e.target.value; markDirty(); };
  $('#recTx').oninput = e => { r.rec = e.target.value; markDirty(); };
  $('#autoSum').onclick = () => { r.summary = autoSummary(r); $('#sumTx').value = r.summary; markDirty(); };
  bindNav(el);
}
function renderInsp() {
  const r = cur(), el = $('#t-insp');
  el.innerHTML = card('บันทึกการตรวจสอบรายพื้นที่ (Inspection & Monitoring)', 'LEED กำหนดให้ตรวจและเฝ้าระวังก่อนตัดสินใจใช้สารเคมี · รายชื่อพื้นที่ตั้งต้นแก้ได้ในแท็บตั้งค่า', 'edInsp') + navRow('insp');
  tableEd($('#edInsp'), r.insp, [{ k: 'area', h: 'พื้นที่', w: 170, list: 'dlArea' }, { k: 'pest', h: 'สัตว์พาหะที่พบ', w: 110 }, { k: 'level', h: 'ระดับ', t: 'sel', o: Object.entries(LV) },
    { k: 'cond', h: 'สภาพเอื้อ (ขยะ ความชื้น ช่องโหว่)', t: 'area', w: 200 }, { k: 'act', h: 'การดำเนินการ', t: 'area', w: 220 }],
    () => ({ area: '', pest: '', level: 'none', cond: '', act: '' }));
  bindNav(el);
}
function renderDev() {
  const r = cur(), el = $('#t-dev');
  if (hasBait()) syncBaitDev(r);
  el.innerHTML = card('ผลตรวจอุปกรณ์เฝ้าระวัง', 'ดึงรายการจากเดือนก่อนมาให้ (ค่าตัวเลขเริ่มที่ 0) · จุดที่พบกิจกรรม = จำนวนกล่อง/จุดที่มีร่องรอย', 'edDev') + navRow('dev');
  tableEd($('#edDev'), r.dev, [{ k: 'type', h: 'อุปกรณ์', w: 200 }, { k: 'area', h: 'พื้นที่', w: 160, list: 'dlArea' }, { k: 'total', h: 'จำนวนจุด', t: 'number' }, { k: 'active', h: 'จุดที่พบ', t: 'number' }, { k: 'count', h: 'จำนวนที่จับได้', t: 'number' }, { k: 'note', h: 'หมายเหตุ', t: 'area', w: 160 }],
    () => ({ type: '', area: '', total: 0, active: 0, count: 0, note: '' }), { onEdit: (x, k) => { if (k === 'active' && +x.active > +x.total) toast('จุดที่พบมากกว่าจำนวนจุดทั้งหมด'); } });
  bindNav(el);
}
let appsT = null;
function renderBait() {
  const el = $('#t-bait'); if (!el) return; const r = cur(), cap = +cfg.bait.cap || 2;
  el.innerHTML = `<div class="card"><h2>บันทึกผลกล่องเหยื่อพิษกำจัดหนู ${r.bait.length} กล่อง</h2><p class="hint">กล่องละ ${cap} ก้อน · ใส่จำนวนก้อนที่ถูกกัดแทะ ระบบตั้งสถานะ "กัดแทะ" ให้เอง · ผลรวมจะไปอัปเดตตารางอุปกรณ์เฝ้าระวังให้อัตโนมัติ</p>
  <div class="row" style="margin-bottom:8px"><button class="btn sm" id="bAllOk">ตั้งทุกกล่องเป็น "ปกติ" (0 ก้อน)</button><span class="hint" id="bSum"></span></div>
  <div class="edw"><table class="ed"><tr><th>#</th><th>จุดวางกล่อง</th><th>สถานะ</th><th>กัดแทะ (ก้อน)</th><th>เปลี่ยนเหยื่อ</th><th>หมายเหตุ</th></tr>
  ${r.bait.map((x, i) => `<tr><td class="ro">${i + 1}</td><td class="ro" style="color:var(--ink);font-size:14px">${esc(cfg.bait.st[i])}</td><td><select data-b="${i}" data-k="s">${Object.entries(BS).map(([v, t]) => `<option value="${v}" ${x.s === v ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></td>
  <td><input type="number" min="0" max="${cap}" data-b="${i}" data-k="n" value="${x.n}" class="num"></td><td style="text-align:center"><input type="checkbox" data-b="${i}" data-k="rep" ${x.rep ? 'checked' : ''} style="width:auto"></td><td><input data-b="${i}" data-k="rem" value="${esc(x.rem)}"></td></tr>`).join('')}</table></div></div>` + navRow('bait');
  const upd = () => { syncBaitDev(r); const b = baitStat(r); $('#bSum').textContent = `พบกัดแทะ ${b.act}/${b.tot} กล่อง · ${b.blocks} ก้อน (${b.pct}%)`; };
  el.querySelectorAll('[data-b]').forEach(e => { e[e.tagName === 'SELECT' || e.type === 'checkbox' ? 'onchange' : 'oninput'] = () => { const x = r.bait[+e.dataset.b], k = e.dataset.k;
    if (k === 'n') { x.n = Math.max(0, Math.min(cap, Math.round(+e.value || 0))); if (x.n && x.s === 'ok') { x.s = 'gnaw'; e.closest('tr').querySelector('select').value = 'gnaw'; } if (!x.n && x.s === 'gnaw') { x.s = 'ok'; e.closest('tr').querySelector('select').value = 'ok'; } if (+e.value > cap) { e.value = cap; toast('สูงสุด ' + cap + ' ก้อนต่อกล่อง'); } }
    else if (k === 'rep') x.rep = e.checked ? 1 : ''; else x[k] = e.value; upd(); markDirty(); }; });
  $('#bAllOk').onclick = () => { r.bait.forEach(x => { x.s = 'ok'; x.n = 0; }); markDirty(); renderBait(); renderDev(); };
  upd(); bindNav(el);
}
function renderApps() {
  const r = cur(), el = $('#t-apps');
  el.innerHTML = card('บันทึกการใช้สารเคมี (ต้องบันทึกทุกครั้ง)', `เลือกสารจากทะเบียน ระบบเติมสารออกฤทธิ์/ทะเบียน/ประเภท LEED ให้ · สาร Non least-toxic ต้องแจ้งผู้ใช้อาคาร ≥ ${cfg.notifyBefore} ชม. ก่อนใช้ (ฉุกเฉินแจ้งภายใน ${cfg.emergencyHours} ชม. หลังใช้) · ไม่มีการใช้สาร = ไม่ต้องเพิ่มแถว`, 'edApps') + navRow('apps');
  const chemOpts = () => [['', '— เลือกสาร —'], ...(cfg.chems || []).map(c => [c.name, c.name + (c.cat === 'least' ? ' (Least-toxic)' : ' (Non least-toxic)')])];
  tableEd($('#edApps'), r.apps, [{ k: 'date', h: 'วันที่', t: 'date' }, { k: 'time', h: 'เวลา', t: 'time' }, { k: 'area', h: 'พื้นที่', w: 150, list: 'dlArea' }, { k: 'pest', h: 'เป้าหมาย', w: 90 },
    { k: 'chem', h: 'สารเคมี', t: 'sel', o: chemOpts, free: true, w: 190 }, { k: 'qty', h: 'ปริมาณ (เช่น 5 g, 2 L)', w: 90 }, { k: 'method', h: 'วิธีการ', w: 140 }, { k: 'by', h: 'ผู้ใช้สาร', w: 130, list: 'dlTech' },
    { k: 'noti', h: 'การแจ้งเตือน', t: 'sel', o: Object.entries(NOTI) }, { k: 'notice', h: 'วัน-เวลาที่แจ้ง', t: 'datetime-local' },
    { k: '_c', h: 'ผลตรวจ LEED', ro: a => { if (!a.chem) return ''; const n = notifyOk(a); return `<span class="pill ${isLeast(a) ? 'ok' : 'mid'}">${isLeast(a) ? 'Least' : 'Non-least'}</span><br><span class="pill ${n.ok ? 'ok' : 'bad'}">${n.ok ? 'ผ่าน' : 'ไม่ผ่าน'}</span>`; } }],
    () => ({ date: (r.visits.find(v => v.date) || {}).date || '', time: '', area: '', pest: '', chem: '', qty: '', method: '', by: ((r.visits[0] || {}).techs || '').split(',')[0].trim(), noti: 'pre', notice: '' }),
    { onEdit: (x, k, draw) => { if (k === 'chem') { const c = chemOf(x.chem) || {}; x.active = c.active || ''; x.reg = c.reg || ''; x.cat = c.cat || ''; if (!x.method) x.method = c.form || ''; if (!x.pest) x.pest = c.pest || ''; if (c.cat === 'least') x.noti = 'pre'; draw(); }
      else if (['noti', 'notice', 'date', 'time'].includes(k)) { clearTimeout(appsT); appsT = setTimeout(draw, 700); } } });
  bindNav(el);
}
function renderActs() {
  const r = cur(), el = $('#t-acts');
  el.innerHTML = card('มาตรการป้องกันแบบไม่ใช้สารเคมี & การแก้ไข', 'เช่น ปิดช่องโหว่ (Exclusion) สุขาภิบาล/การจัดการขยะ (Sanitation) ซ่อมบำรุง · รายการที่ยังไม่ปิดจะยกไปเดือนถัดไปให้อัตโนมัติ', 'edActs') + navRow('acts');
  tableEd($('#edActs'), r.acts, [{ k: 'issue', h: 'ประเด็นที่พบ', t: 'area', w: 180 }, { k: 'area', h: 'พื้นที่', w: 140, list: 'dlArea' }, { k: 'rec', h: 'ข้อเสนอแนะ / มาตรการ', t: 'area', w: 220 },
    { k: 'resp', h: 'ผู้รับผิดชอบ', t: 'sel', o: RESP, free: true }, { k: 'due', h: 'กำหนดเสร็จ', t: 'date' }, { k: 'status', h: 'สถานะ', t: 'sel', o: Object.entries(ST) }, { k: 'photo', h: 'รูป', t: 'photo' }],
    () => ({ issue: '', area: '', rec: '', resp: 'อาคาร / Building', due: '', status: 'open', photo: '' }));
  bindNav(el);
}
function renderCmp() {
  const r = cur(), el = $('#t-cmp');
  el.innerHTML = card('บันทึกการพบเห็นสัตว์พาหะ / ข้อร้องเรียนจากผู้ใช้อาคาร', 'LEED ให้มีช่องทางรับแจ้งและบันทึกการตอบสนอง · ไม่มีข้อร้องเรียน = ไม่ต้องเพิ่มแถว (รายงานจะแสดงว่า "ไม่มีข้อร้องเรียน")', 'edCmp') + navRow('cmp');
  tableEd($('#edCmp'), r.cmp, [{ k: 'date', h: 'วันที่แจ้ง', t: 'date' }, { k: 'by', h: 'ผู้แจ้ง', w: 120 }, { k: 'area', h: 'พื้นที่', w: 130, list: 'dlArea' }, { k: 'pest', h: 'สัตว์พาหะ', w: 90 },
    { k: 'detail', h: 'รายละเอียด', t: 'area', w: 180 }, { k: 'resp', h: 'การตอบสนอง/แก้ไข', t: 'area', w: 200 }, { k: 'rdate', h: 'วันที่ดำเนินการ', t: 'date' }, { k: 'status', h: 'สถานะ', t: 'sel', o: Object.entries(ST) }],
    () => ({ date: '', by: '', area: '', pest: '', detail: '', resp: '', rdate: '', status: 'open' }));
  bindNav(el);
}
function renderPhotos() {
  const r = cur(), el = $('#t-photos');
  el.innerHTML = `<div class="card"><h2>รูปภาพการปฏิบัติงาน (หน้าละ 6 รูป)</h2><p class="hint">เช่น การตรวจพื้นที่ การหยอดเจล ป้ายแจ้งเตือนผู้ใช้อาคาร (หลักฐานการแจ้งเตือน) จุดที่ต้องแก้ไข</p>
  <div class="row" style="margin-bottom:10px"><button class="btn pri" id="addPh">+ เพิ่มรูป (เลือกได้หลายรูป)</button><span class="hint" id="phMsg"></span></div><div class="phs" id="phs"></div></div>` + navRow('photos');
  const draw = () => {
    $('#phs').innerHTML = r.photos.map((p, i) => `<div class="ph"><img src="${esc(imgURL(p.id))}"><input data-cap="${i}" value="${esc(p.cap || '')}" placeholder="คำอธิบายรูป / Caption">
    <div class="row"><button class="btn sm" data-mv="${i}" ${i ? '' : 'disabled'}>←</button><button class="btn sm" data-rm="${i}" style="color:#d92d20">ลบ</button><button class="btn sm" data-mv2="${i}" ${i < r.photos.length - 1 ? '' : 'disabled'}>→</button></div></div>`).join('') || '<p class="hint">ยังไม่มีรูป</p>';
    el.querySelectorAll('[data-cap]').forEach(e => e.oninput = () => { r.photos[+e.dataset.cap].cap = e.value; markDirty(); });
    el.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { r.photos.splice(+b.dataset.rm, 1); markDirty(); draw(); });
    el.querySelectorAll('[data-mv]').forEach(b => b.onclick = () => { const i = +b.dataset.mv; [r.photos[i - 1], r.photos[i]] = [r.photos[i], r.photos[i - 1]]; markDirty(); draw(); });
    el.querySelectorAll('[data-mv2]').forEach(b => b.onclick = () => { const i = +b.dataset.mv2; [r.photos[i + 1], r.photos[i]] = [r.photos[i], r.photos[i + 1]]; markDirty(); draw(); });
  };
  $('#addPh').onclick = async () => { const fs = await pickFiles(true); let n = 0;
    for (const f of fs) { $('#phMsg').textContent = `กำลังอัปโหลด ${++n}/${fs.length}`; try { r.photos.push({ id: await uploadImg(await shrink(f)), cap: '' }); markDirty(); draw(); } catch (e) { toast(e.message); } }
    $('#phMsg').textContent = fs.length ? 'อัปโหลดแล้ว ✓' : ''; };
  draw(); bindNav(el);
}
function issues() {
  const r = cur(), s = stats(r), o = [];
  if (!r.visits.some(v => v.date)) o.push(['bad', 'ยังไม่ใส่วันที่เข้าบริการ']);
  r.visits.forEach(v => { if (v.date && v.date.slice(0, 7) !== curKey()) o.push(['warn', 'วันที่บริการ ' + dBoth(v.date) + ' ไม่ตรงกับเดือนที่เลือก']); });
  if (s.apps !== s.logOk) o.push(['bad', `บันทึกการใช้สารยังไม่ครบ ${s.apps - s.logOk} รายการ (ต้องมีวันที่ พื้นที่ สาร ปริมาณ ผู้ใช้สาร)`]);
  if (s.apps !== s.inReg) o.push(['bad', `มีสาร ${s.apps - s.inReg} รายการที่ไม่อยู่ในทะเบียนที่อนุมัติ`]);
  if (s.nonL !== s.notiOk) o.push(['bad', `สาร Non least-toxic ${s.nonL - s.notiOk} รายการ แจ้งเตือนผู้ใช้อาคารไม่ตามเกณฑ์ (ไม่ผ่าน LEED)`]);
  if (s.cmpOpen) o.push(['warn', `ข้อร้องเรียนยังไม่ปิด ${s.cmpOpen} รายการ`]);
  if (s.actOpen) o.push(['warn', `มาตรการป้องกันยังค้าง ${s.actOpen} รายการ (จะยกไปเดือนหน้า)`]);
  if (r.dev.some(d => +d.active > +d.total)) o.push(['bad', 'อุปกรณ์บางรายการ จุดที่พบ > จำนวนจุด']);
  const bs = baitStat(r); if (bs && bs.issue) o.push(['warn', `กล่องเหยื่อชำรุด/เข้าตรวจไม่ได้ ${bs.issue} กล่อง`]);
  if (!r.photos.length) o.push(['warn', 'ยังไม่มีรูปภาพ']);
  if (!o.some(x => x[0] === 'bad')) o.unshift(['ok', 'ข้อมูลครบตามข้อกำหนด LEED IPM']);
  return o;
}
function renderOut() {
  const el = $('#t-out');
  el.innerHTML = `${isClient() ? '' : `<div class="card"><h2>ตรวจก่อนส่ง (ตามข้อกำหนด LEED)</h2><ul class="checks">${issues().map(([c, t]) => `<li class="${c}">${c === 'ok' ? '✓' : c === 'warn' ? '!' : '•'} ${esc(t)}</li>`).join('')}</ul></div>`}
  <div class="card"><h2>${isClient() ? 'ดาวน์โหลดรายงาน' : 'ส่งให้ลูกค้า & ดาวน์โหลด PDF'}</h2><div id="sendBox" style="margin-bottom:10px"></div>
  <div class="row"><button class="btn pri" id="btnPdf">ดาวน์โหลด PDF ทั้งเล่ม</button><span class="hint" id="pdfInfo"></span></div><div class="prog" id="prog" style="display:none"><i></i></div><p class="hint" id="pdfMsg"></p></div>
  <div class="card"><div class="row"><h2 style="margin:0;flex:1">ตัวอย่างทุกหน้า</h2><button class="btn sm" id="btnPreview">สร้างตัวอย่าง</button></div><div id="preview"><p class="hint">กด "สร้างตัวอย่าง" เพื่อดูทุกหน้า</p></div></div>`;
  $('#btnPreview').onclick = renderPreview; $('#btnPdf').onclick = downloadPdf; renderSendBox();
}
function renderSendBox() {
  const b = $('#sendBox'); if (!b) return; if (isClient()) { b.innerHTML = ''; return; }
  const st = STATUS[curKey()];
  b.innerHTML = `<div class="row"><span>สถานะเดือนนี้: <b>${st ? (st.status === 'draft' ? 'ฉบับร่าง (ลูกค้ายังไม่เห็น)' : 'ส่งให้ลูกค้าแล้ว') : 'ยังไม่บันทึก'}</b>${st && st.sent_at ? ' · ส่งเมื่อ ' + new Date(st.sent_at).toLocaleString('th-TH') : ''}</span>
  <button class="btn" id="btnSend">${st && st.status !== 'draft' ? 'ส่งฉบับแก้ไขให้ลูกค้าอีกครั้ง' : 'ส่งรายงานให้ลูกค้า'}</button></div>`;
  $('#btnSend').onclick = async () => { const bad = issues().filter(x => x[0] === 'bad'); const btn = $('#btnSend');
    if (bad.length && !btn.dataset.sure) { btn.dataset.sure = 1; btn.textContent = 'ยังมี ' + bad.length + ' รายการที่ควรแก้ · กดอีกครั้งเพื่อส่งเลย'; return; }
    btn.disabled = true; try { await flush(); const r = clone(cur()); delete r._new; await rpc('lad_save_report', { p_site: SITE, p_month: curKey(), p_data: r, p_send: true }); toast('ส่งรายงานให้ลูกค้าแล้ว'); await loadStatus(); } catch (e) { toast('ส่งไม่สำเร็จ: ' + e.message); btn.disabled = false; } };
}
function renderPreview() {
  const pages = buildPages(); const box = $('#preview'); const sc = Math.min(1, (box.clientWidth || 900) / 1150) * 0.66;
  box.innerHTML = pages.map((p, i) => { const w = p.o === 'P' ? 794 : 1123, h = p.o === 'P' ? 1123 : 794; return `<div class="pvlab">หน้า ${i + 1} · ${esc(p.name || '')}</div><div class="pvw" style="width:${w * sc}px;height:${h * sc}px">${p.html.replace('class="pg ', `style="transform:scale(${sc})" class="pg `)}</div>`; }).join('');
  $('#pdfInfo').textContent = `ทั้งหมด ${pages.length} หน้า`;
}
let fontCSS = null;
async function getFontCSS() {
  if (fontCSS) return fontCSS;
  const files = { 'sarabun-thai-400-normal': 'U+0E01-0E5B,U+200C-200D,U+25CC', 'sarabun-thai-700-normal': 'U+0E01-0E5B,U+200C-200D,U+25CC', 'sarabun-latin-400-normal': 'U+0000-00FF,U+2000-206F,U+2212,U+2264,U+2265', 'sarabun-latin-700-normal': 'U+0000-00FF,U+2000-206F,U+2212,U+2264,U+2265' };
  let css = ''; for (const [f, u] of Object.entries(files)) { const b = await (await fetch('fonts/' + f + '.woff2')).blob(); const d = await new Promise(rs => { const fr = new FileReader(); fr.onload = () => rs(fr.result); fr.readAsDataURL(b); });
    css += `@font-face{font-family:'Sarabun';font-weight:${f.includes('700') ? 700 : 400};src:url(${d}) format('woff2');unicode-range:${u};}`; }
  return fontCSS = css;
}
function loadImg(src) { return new Promise((res, rej) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = () => rej(new Error('โหลดรูปไม่ได้: ' + src)); i.src = src; }); }
async function waitImgs(el) {
  await Promise.all([...el.querySelectorAll('img')].map(i => i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r; })));
  const bgs = [...el.querySelectorAll('[style*="background"]')].map(d => (d.getAttribute('style').match(/url\('?"?(.*?)'?"?\)/) || [])[1]).filter(Boolean);
  await Promise.all(bgs.map(s => loadImg(s).catch(() => 0)));
}
async function makePdf(onProg) {
  const { jsPDF } = window.jspdf; const pages = buildPages(); const root = $('#exportRoot');
  await document.fonts.ready; const fcss = await getFontCSS(); let pdf = null;
  for (let i = 0; i < pages.length; i++) {
    const p = pages[i]; const o = p.o === 'P' ? 'portrait' : 'landscape';
    if (!pdf) pdf = new jsPDF({ orientation: o, unit: 'mm', format: 'a4', compress: true }); else pdf.addPage('a4', o);
    const W = o === 'portrait' ? 210 : 297, Hh = o === 'portrait' ? 297 : 210;
    root.innerHTML = p.html; const el = root.firstElementChild; await waitImgs(el);
    const url = await htmlToImage.toJpeg(el, { quality: .9, pixelRatio: 1.8, backgroundColor: '#ffffff', fontEmbedCSS: fcss, cacheBust: false });
    pdf.addImage(url, 'JPEG', 0, 0, W, Hh, undefined, 'FAST');
    onProg && onProg((i + 1) / pages.length, i + 1, pages.length); await new Promise(r => setTimeout(r, 0));
  }
  root.innerHTML = ''; return pdf.output('blob');
}
async function downloadPdf() {
  const b = $('#btnPdf'); b.disabled = true; $('#prog').style.display = 'block'; const bar = $('#prog i'); $('#pdfMsg').textContent = 'กำลังสร้าง PDF…';
  try { if (!isClient()) await flush();
    const blob = await makePdf((f, i, n) => { bar.style.width = (f * 100) + '%'; $('#pdfMsg').textContent = `กำลังสร้างหน้า ${i}/${n}`; });
    const [y, m] = curKey().split('-').map(Number);
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `LEED IPM Report ${cfg.clientEN || cfg.client} ${EN_M[m - 1]} ${y}.pdf`; a.textContent = 'ถ้าไฟล์ไม่ดาวน์โหลดเอง กดที่นี่';
    $('#pdfMsg').innerHTML = 'ดาวน์โหลดแล้ว ✓ (' + (blob.size / 1048576).toFixed(1) + ' MB) · '; $('#pdfMsg').appendChild(a); a.click();
  } catch (e) { console.error(e); $('#pdfMsg').textContent = 'สร้าง PDF ไม่สำเร็จ: ' + (e.message || e); }
  b.disabled = false;
}
window.__buildPages = buildPages; window.__makePdf = makePdf;

/* ───────── settings ───────── */
function renderCfg() {
  const el = $('#t-cfg'); const off = cfg.off || {};
  const inp = (k, label, type) => `<label class="f">${label}<input data-c="${k}" ${type ? `type="${type}"` : ''} value="${esc(cfg[k] ?? '')}"></label>`;
  el.innerHTML = `<div class="card"><h2>ข้อมูลลูกค้า / หน้าปก</h2><div class="grid2">
  ${inp('client', 'ชื่อลูกค้า (ไทย)')}${inp('clientEN', 'ชื่อลูกค้า (อังกฤษ)')}${inp('building', 'ชื่ออาคาร')}
  <label class="f">เลขที่สัญญา (คั่นด้วย ,)<input data-c="contracts" value="${esc(cfg.contracts.join(', '))}"></label>
  ${inp('pests', 'สัตว์พาหะตามสัญญา')}${inp('leed', 'มาตรฐาน LEED ที่อ้างอิง')}
  ${inp('preparer', 'ผู้จัดทำ')}${inp('preparerTitle', 'ตำแหน่งผู้จัดทำ')}${inp('coordinator', 'ผู้ประสานงาน IPM ของอาคาร (ผู้รับรายงาน)')}${inp('coordinatorTitle', 'ตำแหน่งผู้รับรายงาน')}
  </div></div>
  <div class="card"><h2>เกณฑ์การแจ้งเตือนผู้ใช้อาคาร (Universal notification)</h2><p class="hint">LEED v4 กำหนดแจ้งล่วงหน้า 72 ชม. · LEED v4.1/v5 แจ้งล่วงหน้า 24 ชม. และติดประกาศหลังใช้อีก 24 ชม. · ฉุกเฉินแจ้งภายใน 24 ชม. — ตั้งตามที่อาคารกำหนด</p><div class="grid2">
  ${inp('notifyBefore', 'แจ้งล่วงหน้าอย่างน้อย (ชม.)', 'number')}${inp('notifyAfter', 'ติดประกาศหลังใช้สาร (ชม.)', 'number')}${inp('emergencyHours', 'กรณีฉุกเฉิน แจ้งภายใน (ชม.)', 'number')}${inp('notifyMethod', 'วิธีแจ้งเตือน')}</div></div>
  <div class="card"><h2>ทะเบียนสารเคมีที่อนุมัติ</h2><p class="hint">Least-toxic = เหยื่อในกล่อง/ภาชนะปิด, เจลหยอดรอยแยก, กับดัก · Non least-toxic = ฉีดพ่น พ่นหมอก รมยา (ต้องแจ้งเตือน) · พิมพ์ชื่อสารเพื่อดึงจากทะเบียนบริษัท</p><div id="edChem"></div></div>
  <div class="card"><h2>รายชื่อพื้นที่ตรวจ (บรรทัดละ 1 พื้นที่)</h2><textarea id="cfAreas" rows="8" style="width:100%;font:inherit">${esc((cfg.areas || []).join('\n'))}</textarea>
  <h2 style="margin-top:14px">กล่องเหยื่อพิษกำจัดหนู (บรรทัดละ 1 กล่อง · เว้นว่าง = ไม่ใช้แท็บนี้)</h2><textarea id="cfBait" rows="8" style="width:100%;font:inherit">${esc(((cfg.bait || {}).st || []).join('\n'))}</textarea>
  <label class="f" style="max-width:220px">จำนวนก้อนต่อกล่อง<input id="cfCap" type="number" min="1" value="${(cfg.bait || {}).cap || 2}"></label>
  <h2 style="margin-top:14px">รายชื่อช่าง (บรรทัดละ 1 คน)</h2><textarea id="cfTechs" rows="4" style="width:100%;font:inherit">${esc((cfg.techs || []).join('\n'))}</textarea>
  <p class="hint">พื้นที่ใหม่จะมีผลกับเดือนที่ยังไม่เริ่มทำ (เดือนที่ทำแล้วแก้ในแท็บตรวจพื้นที่)</p></div>
  <div class="card"><h2>หน้าที่แสดงในรายงาน</h2><div class="row">${[['insp', 'การตรวจพื้นที่'], ['dev', 'อุปกรณ์เฝ้าระวัง'], ['bait', 'กล่องเหยื่อหนู'], ['layout', 'แผนผัง (Layout)'], ['acts', 'มาตรการป้องกัน'], ['cmp', 'ข้อร้องเรียน'], ['chem', 'ทะเบียนสารเคมี']].map(([k, t]) => `<label><input type="checkbox" data-off="${k}" ${off[k] ? '' : 'checked'}> ${t}</label>`).join(' ')}</div>
  <p class="hint">หน้าปก สรุปผล/ตรวจสอบ LEED บันทึกการใช้สาร และหน้ารับรอง แสดงเสมอ (เป็นข้อกำหนดหลักของ LEED)</p></div>
  <div class="card"><h2>แผนผัง (Layout) ตำแหน่งจุดวางอุปกรณ์</h2><p class="hint">อัปโหลดรูปแผนผังได้หลายแผ่น (เช่น แยกชั้น) · 1 แผ่นต่อ 1 หน้า ต่อจากหน้าอุปกรณ์เฝ้าระวัง · ไฟล์ PDF ให้แปลงเป็นรูปก่อน (JPG/PNG)</p>
  <div class="phs" id="lays">${(cfg.layouts || []).map((l, i) => `<div class="ph"><img src="${esc(imgURL(l.id))}" style="object-fit:contain;background:#fff"><input data-lay="${i}" value="${esc(l.label || '')}" placeholder="ชื่อแผนผัง เช่น Location Plan ชั้น 1">
  <div class="row"><select data-lo="${i}"><option value="L" ${l.o !== 'P' ? 'selected' : ''}>แนวนอน</option><option value="P" ${l.o === 'P' ? 'selected' : ''}>แนวตั้ง</option></select><button class="btn sm" data-lrm="${i}" style="color:#d92d20">ลบ</button></div></div>`).join('') || '<p class="hint">ยังไม่มีแผนผัง</p>'}</div>
  <div class="row" style="margin-top:8px"><button class="btn" id="addLay">+ อัปโหลดแผนผัง</button><span class="hint" id="layMsg"></span></div><p class="hint">ชื่อ/แนวกระดาษ กด "บันทึกการตั้งค่า" ด้านล่าง</p></div>
  <div class="card"><h2>ลายเซ็นผู้จัดทำ</h2><div class="row">${cfg.sign ? `<img src="${esc(imgURL(cfg.sign))}" style="height:50px">` : ''}<button class="btn sm" id="upSign">อัปโหลดลายเซ็น (PNG พื้นใส)</button></div></div>
  <div class="card"><h2>ลิงก์สำหรับลูกค้า</h2><p class="hint">ลูกค้าดูและดาวน์โหลดได้เฉพาะรายงานที่กด "ส่งให้ลูกค้า" แล้ว แก้ไขไม่ได้</p>
  <div class="row"><button class="btn" id="btnClientLink">แสดงลิงก์ลูกค้า</button><input type="text" id="clientLink" readonly style="flex:1"><button class="btn" id="copyLink">คัดลอก</button></div></div>
  <div class="row"><button class="btn pri" id="saveCfg">บันทึกการตั้งค่า</button><span class="hint" id="cfgMsg"></span></div>`;
  const chems = clone(cfg.chems || []);
  if (!document.getElementById('dlChem') && typeof CHEM_MASTER !== 'undefined') document.body.insertAdjacentHTML('beforeend', `<datalist id="dlChem">${[...new Set(CHEM_MASTER.map(c => c[1]))].map(n => `<option value="${esc(n)}">`).join('')}</datalist>`);
  tableEd($('#edChem'), chems, [{ k: 'name', h: 'ชื่อการค้า', w: 170, list: 'dlChem' }, { k: 'active', h: 'สารออกฤทธิ์', w: 140 }, { k: 'reg', h: 'เลขทะเบียน วอส.', w: 110 }, { k: 'form', h: 'รูปแบบการใช้', w: 170 }, { k: 'pest', h: 'เป้าหมาย', w: 120 },
    { k: 'cat', h: 'ประเภท LEED', t: 'sel', o: [['least', 'Least-toxic'], ['non', 'Non least-toxic']] }], () => ({ name: '', active: '', reg: '', form: '', pest: '', cat: 'non' }),
    { onEdit: (x, k, draw) => { if (k === 'name' && typeof CHEM_MASTER !== 'undefined') { const m = CHEM_MASTER.find(c => c[1] === x.name); if (m) { x.active = m[2]; x.form = m[4]; x.pest = m[0]; x.cat = /เหยื่อ|เจล|กาว|IGR|กับดัก/.test(m[4] + m[5]) ? 'least' : 'non'; draw(); } } } });
  const lays = clone(cfg.layouts || []);
  el.querySelectorAll('[data-lay]').forEach(e => e.oninput = () => { lays[+e.dataset.lay].label = e.value; });
  el.querySelectorAll('[data-lo]').forEach(e => e.onchange = () => { lays[+e.dataset.lo].o = e.value; });
  el.querySelectorAll('[data-lrm]').forEach(b => b.onclick = async () => { if (!confirm('ลบแผนผังนี้?')) return; cfg.layouts.splice(+b.dataset.lrm, 1); await saveCfg(); renderCfg(); toast('ลบแล้ว'); });
  $('#addLay').onclick = async () => { const fs = await pickFiles(true); let n = 0;
    for (const f of fs) { $('#layMsg').textContent = `กำลังอัปโหลด ${++n}/${fs.length}`; try { const id = await uploadImg(await shrink(f, 2600, .9)); cfg.layouts = cfg.layouts || []; cfg.layouts.push({ id, label: 'แผนผังตำแหน่งจุดวางอุปกรณ์ / Location Plan', o: 'L' }); } catch (e) { toast(e.message); } }
    if (fs.length) { await saveCfg(); renderCfg(); toast('อัปโหลดแผนผังแล้ว'); } };
  $('#upSign').onclick = async () => { const [f] = await pickFiles(false, 'image/png,image/*'); if (!f) return; try { cfg.sign = await uploadImg(f, 'png', f.type || 'image/png'); await saveCfg(); renderCfg(); toast('อัปโหลดลายเซ็นแล้ว'); } catch (e) { toast(e.message); } };
  $('#btnClientLink').onclick = async () => { try { const ck = await rpc('lad_client_key', { p_site: SITE }); $('#clientLink').value = location.origin + location.pathname + '?k=' + ck; } catch (e) { toast(e.message); } };
  $('#copyLink').onclick = () => { const i = $('#clientLink'); i.select(); navigator.clipboard?.writeText(i.value).then(() => toast('คัดลอกแล้ว'), () => { }); };
  $('#saveCfg').onclick = async () => {
    try {
      el.querySelectorAll('[data-c]').forEach(e => { let v = e.value; if (e.type === 'number') v = +v; if (e.dataset.c === 'contracts') v = v.split(',').map(s => s.trim()).filter(Boolean); cfg[e.dataset.c] = v; });
      cfg.areas = $('#cfAreas').value.split('\n').map(s => s.trim()).filter(Boolean); cfg.techs = $('#cfTechs').value.split('\n').map(s => s.trim()).filter(Boolean);
      cfg.chems = chems.filter(c => c.name.trim()); cfg.layouts = lays; const hadBait = hasBait(); cfg.bait = { st: $('#cfBait').value.split('\n').map(x => x.trim()).filter(Boolean), cap: Math.max(1, +$('#cfCap').value || 2) }; cfg.off = {}; el.querySelectorAll('[data-off]').forEach(c => { if (!c.checked) cfg.off[c.dataset.off] = true; });
      await saveCfg(); if (hadBait !== hasBait()) { location.reload(); return; } $('#cfgMsg').textContent = 'บันทึกแล้ว ✓'; renderAll(); goTab('cfg');
    } catch (e) { $('#cfgMsg').textContent = 'บันทึกไม่สำเร็จ: ' + e.message; }
  };
}

/* ───────── month selector & boot ───────── */
function buildSelectors() {
  const ys = $('#selYear'); ys.innerHTML = ''; for (let y = 2026; y <= 2029; y++) ys.add(new Option(y + 543 + ' / ' + y, y)); ys.value = Y;
  const ms = $('#selMonth'); ms.innerHTML = ''; TH_M.forEach((t, i) => ms.add(new Option(t, i + 1))); ms.value = M;
  ys.onchange = async () => { if (!isClient()) await flush(); Y = +ys.value; renderAll(); };
  ms.onchange = async () => { if (!isClient()) await flush(); M = +ms.value; renderAll(); };
  labelMonths();
}
function labelMonths() {
  const ms = $('#selMonth'); if (!ms) return;
  [...ms.options].forEach((o, i) => { const k = mk(Y, i + 1); const st = STATUS[k]; const x = reports[k]; o.textContent = TH_M[i] + (st ? (st.status === 'draft' ? ' · ร่าง' : ' · ส่งแล้ว ✓') : (x && !x._new ? ' · มีข้อมูล' : '')); });
}
function renderAll() {
  $('#selYear').value = Y; $('#selMonth').value = M; lists();
  if (!isClient()) { renderInfo(); renderInsp(); renderDev(); renderBait(); renderApps(); renderActs(); renderCmp(); renderPhotos(); renderCfg(); }
  renderOut(); labelMonths();
}
function applyRole() {
  if (!isClient()) return;
  document.querySelectorAll('#tabs button').forEach(b => { if (b.dataset.t !== 'out') b.style.display = 'none'; });
  goTab('out'); const bn = $('#banner'); bn.style.display = 'block'; bn.textContent = 'โหมดลูกค้า: เลือกเดือนด้านบน แล้วกด "สร้างตัวอย่าง" หรือ "ดาวน์โหลด PDF"';
  $('#btnHome').style.display = 'none';
}
(async function boot() {
  const now = new Date(); Y = now.getFullYear(); M = now.getMonth() + 1;
  const km = (location.search + location.hash).match(/[?#&]k=([A-Za-z0-9_-]+)/);
  setStatus('กำลังเชื่อมต่อ…');
  try { if (km) { const w = await rpc('lad_c_bootstrap', { k: km[1] }); if (w.site !== SITE) throw new Error('ลิงก์นี้ไม่ใช่ของลูกค้ารายนี้'); KEY = km[1]; ROLE = 'client'; } } catch (e) { toast(e.message); }
  try { await loadCfg(); await loadReports(); } catch (e) { setStatus('โหลดข้อมูลไม่สำเร็จ'); toast(e.message); }
  buildShell();
  const ks = Object.keys(reports).sort(); const last = ks[ks.length - 1];
  if (isClient() && last) [Y, M] = last.split('-').map(Number);
  buildSelectors(); renderAll(); applyRole(); await loadStatus();
  setStatus(isClient() ? 'ลูกค้า · ดูอย่างเดียว' : 'บันทึกอัตโนมัติ');
})();
window.addEventListener('beforeunload', () => { if (pending.size) flush(); });
