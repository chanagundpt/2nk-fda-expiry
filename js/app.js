// App shell: left menu (bottom bar on phones) + top bar + one view at a time.
// Views: home (overview), the certificate lists (one per status), other files, settings.
// The shell is drawn once; changing page only swaps the view, so the menu highlight can glide and the page can fade.
import { VERSION, BUILT, $, esc, today, dayDiff, dL, when, ago, download, debounce, ls } from './util.js?v=1.4.0';
import { loadAuth, getSession, login, logout, makeUser, saveAuth, connOf, guessPages, passwordProblem } from './auth.js?v=1.4.0';
import { GH, Conflict } from './github.js?v=1.4.0';

const root = $('#root'), layer = $('#layer');
const WF = 'check.yml', CANCEL_PATH = 'data/cancelled.json', REMOVE_PATH = 'data/removed.json';
const VERIFY_WF = 'verify.yml', VERIFY_PATH = 'data/verified.json', VREQ_PATH = 'data/verify-request.json';   // ตรวจสถานะกับเว็บ อย. (คอมออฟฟิศค้น → GitHub Actions ตัดสินผล)
const rm = matchMedia('(prefers-reduced-motion: reduce)');
const motion = () => !rm.matches;

const ST = {
  expired: { t: 'หมดอายุแล้ว', c: 'bad' }, soon: { t: 'ใกล้หมดอายุ', c: 'warn' }, ok: { t: 'ใช้ได้', c: 'good' },
  unknown: { t: 'ไม่มีวันหมดอายุ', c: 'mute' }, verified: { t: 'ตรวจสอบแล้ว', c: 'ver' }, cancelled: { t: 'ยกเลิกการนำเข้า', c: 'gray' },
};
// The three companies. Taken from the importer named on the certificate; folder name "(2NK …)" when it is missing.
const COS = [['', 'ทุกบริษัท'], ['trd', '2NK Trading Co., LTD.'], ['t17', '2NK Trading (2017) Co., LTD.'], ['agy', '2NK Agency Co., LTD.']];
const CO_SHORT = { trd: '2NK Trading', t17: '2NK Trading (2017)', agy: '2NK Agency' };
const VIEWS = {
  home: { t: 'ภาพรวม', ic: 'home' },
  all: { t: 'ใบรับจดแจ้งทั้งหมด', ic: 'list', d: 'ทุกใบที่ยังตรวจอยู่ (ไม่รวมที่ยกเลิกการนำเข้า)' },
  expired: { t: 'หมดอายุแล้ว', ic: 'x', d: 'เลยวันที่ “ให้ใช้ได้จนถึง” แล้ว' },
  soon: { t: 'ใกล้หมดอายุ', ic: 'clock', d: 'จะหมดอายุภายในจำนวนวันที่ตั้งไว้' },
  verified: { t: 'ตรวจสอบแล้ว', ic: 'shield', d: 'ตรวจกับเว็บ อย. แล้ว: สถานะ “อนุมัติ” และวันหมดอายุตาม อย. ไกลกว่าในไฟล์ = ต่ออายุแล้ว แต่ยังไม่ได้โหลดใบใหม่มา · เอาใบใหม่ทับไฟล์เดิมแล้วกด “update FDA” ใบจะกลับไปแยกตามวันหมดอายุเอง และขึ้นในเมนู “ประวัติการต่ออายุ”' },
  history: { t: 'ประวัติการต่ออายุ', ic: 'repeat', d: 'ใบที่ตรวจกับ อย. แล้วว่าต่ออายุแล้ว และโหลดใบใหม่มาแทนแล้ว · กดที่รายการเพื่อดูใบปัจจุบัน' },
  ok: { t: 'ยังใช้ได้', ic: 'check', d: 'ยังไม่หมดอายุ' },
  review: { t: 'ต้องตรวจสอบ', ic: 'eye', d: 'อ่านข้อมูลจากไฟล์ได้ไม่ครบ หรือไฟล์ไม่ใช่ใบรับจดแจ้ง ควรเปิดไฟล์ดูอีกครั้ง' },
  cancelled: { t: 'ยกเลิกการนำเข้า', ic: 'ban', d: 'ไม่ตรวจวันหมดอายุและไม่แจ้งเตือน · ติ๊กเลือกแล้วกด “นำกลับมาตรวจ” ได้ทุกเมื่อ' },
  other: { t: 'ไฟล์อื่น', ic: 'folder', d: 'ไฟล์ในโฟลเดอร์ที่ไม่ใช่ใบรับจดแจ้ง' },
  settings: { t: 'ตั้งค่า', ic: 'gear' },
};
const LISTS = new Set(['all', 'expired', 'soon', 'verified', 'ok', 'review', 'cancelled']);
const S = {
  sess: null, gh: null, data: null, cfg: null, run: null, demo: null, pcAt: null, pcWait: false,
  view: ls.get('fx.view', 'home'), co: ls.get('fx.co', ''), q: '', brand: '', sort: 'expiry', page: 0,
  cancel: { items: {} }, removed: { items: {} }, ver: { items: {}, history: [] }, sel: new Set(), list: [],
  vjob: ls.get('fx.vjob', null),   // คำสั่งตรวจกับ อย. ที่ยังรอผล { req, numbers, at }
};
if (!VIEWS[S.view]) S.view = 'home';   // a page that was removed (e.g. the old "ต่ออายุแล้ว")

// ---------- icons ----------
const P = {
  home: '<path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/>',
  x: '<circle cx="12" cy="12" r="9"/><path d="m15 9-6 6M9 9l6 6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  trash: '<path d="M3 6h18"/><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/>',
  repeat: '<path d="M17 2l4 4-4 4"/><path d="M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4"/><path d="M21 13v2a3 3 0 0 1-3 3H3"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  ban: '<circle cx="12" cy="12" r="9"/><path d="m5.6 5.6 12.8 12.8"/>',
  shield: '<path d="M12 3 5 6v5.5c0 4.3 3 8 7 9.5 4-1.5 7-5.2 7-9.5V6z"/><path d="m9 12 2.2 2.2L15.5 10"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  sync: '<path d="M20 11a8 8 0 0 0-14.9-3.9M4 4v4h4M4 13a8 8 0 0 0 14.9 3.9M20 20v-4h-4"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>',
  dl: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
  back: '<path d="M19 12H5M12 19l-7-7 7-7"/>',
  bell: '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  down: '<path d="m6 9 6 6 6-6"/>', tick: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  up: '<circle cx="12" cy="12" r="9"/><path d="m8 12 4-4 4 4M12 16V8"/>',
  out: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  pc: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  chev: '<path d="m9 6 6 6-6 6"/>',
  left: '<path d="m15 6-6 6 6 6"/>', right: '<path d="m9 6 6 6-6 6"/>',
  building: '<path d="M4 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16M16 9h2a2 2 0 0 1 2 2v10M8 7h4M8 11h4M8 15h4M3 21h18"/>',
};
const icon = n => `<svg viewBox="0 0 24 24" aria-hidden="true">${P[n] || ''}</svg>`;

// ---------- toast (dark glass pill, optional action such as “เลิกทำ”) ----------
let toastT;
// gone by itself after `ms` (3 s by default, owner's choice): it fades out over the last 0.5 s
let toastF;
function toast(msg, { ms = 3000, act, onAct } = {}) {
  let el = $('#toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; el.className = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
  el.innerHTML = `<span>${esc(msg)}</span>${act ? `<button type="button">${esc(act)}</button>` : ''}`;
  clearTimeout(toastT); clearTimeout(toastF);
  el.hidden = false; el.classList.toggle('out', false); el.classList.toggle('in', false); void el.offsetWidth; el.classList.add('in');
  if (act) $('button', el).onclick = () => { clearTimeout(toastT); clearTimeout(toastF); el.hidden = true; onAct(); };
  const fade = motion() ? 500 : 0;
  toastF = setTimeout(() => el.classList.add('out'), ms - fade);
  toastT = setTimeout(() => { el.hidden = true; el.classList.toggle('out', false); }, ms);
}
const fail = e => { console.error(e); toast(e.message || String(e), { ms: 6500 }); };

// ---------- pop-ups ----------
// ปิดได้เฉพาะปุ่มปิด หรือ Esc (เจ้าของสั่ง 2026-12-12: คลิกที่ว่างรอบๆ ไม่ปิด กันปิดพลาด)
let M = null, Mcur = null;
function openModal(html, handlers = {}, cls = '') {
  layer.innerHTML = `<div class="ov" data-ov><div class="modal ${cls}" role="dialog" aria-modal="true">${html}</div></div>`;
  M = handlers; Mcur = { html, handlers, cls };
}
function closeModal() {
  const m = M; M = null;
  const ov = $('.ov', layer);
  if (ov && motion()) { ov.classList.add('closing'); setTimeout(() => { if (!M) layer.innerHTML = ''; }, 260); }
  else layer.innerHTML = '';
  m?.onClose?.();
}
layer.addEventListener('click', e => {
  const cp = e.target.closest('[data-copy]'); if (cp) return copyText(cp.dataset.copy, cp);
  const op = e.target.closest('[data-open]'); if (op) return openFile(op.dataset.open);
  const g = e.target.closest('[data-go]'); if (g) { closeModal(); return go(g.dataset.go); }
  const co = e.target.closest('[data-co]'); if (co) { closeModal(); return setCo(co.dataset.co); }
  const tr = e.target.closest('tbody tr[data-i]'); if (tr && M?.rows) { const c = M.rows[+tr.dataset.i]; if (c) return details(c); }
  if (e.target.closest('[data-close]')) return closeModal();
  const b = e.target.closest('[data-act]'); if (b && M?.acts?.[b.dataset.act]) M.acts[b.dataset.act](b, e);
  if (e.target.closest('#chkup2')) checkUpdate(true);
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && M) closeModal(); });

// ---------- theme: light (day) by default, dark (night) on request; the two backgrounds cross-fade ----------
function applyMode(m) {
  if (m === undefined) m = ls.get('fx.mode2', 'light'); else ls.set('fx.mode2', m);
  document.documentElement.dataset.mode = m;
  $('meta[name=theme-color]')?.setAttribute('content', m === 'dark' ? '#121b26' : '#e3e9ec');
  const b = $('#mode'); if (b) b.innerHTML = icon(m === 'dark' ? 'sun' : 'moon');
}
applyMode();

// ---------- data ----------
let VD = null;   // S.data minus what the owner deleted (application/renewal forms are left out by tools/scan.py)
const D = () => VD || S.data || { certs: [], counts: {}, other_files: [] };
const warnDays = () => +(S.cfg?.warn_days ?? D().warn_days ?? 90);
const now = () => S.demo?.today || today();
const ckey = c => c.number || c.files[0].path;   // same key as tools/scan.py
// an entry of removed.json / cancelled.json matches a certificate (or a file) like marked() in tools/scan.py:
// same number · or any file with the same content (md5) · or same path when the entry has no md5 (older entries)
const entryMatches = (k, e, number, fl) => (number && k === number) || fl.some(x => (x.md5 && (e.md5s || []).includes(x.md5)) || (k === x.path && (!e.md5s?.length || (e.md5s || []).includes(x.md5))));
const markOf = (items, number, fl) => { for (const [k, e] of Object.entries(items || {})) if (entryMatches(k, e, number, fl)) return e; return null; };
const canOf = c => markOf(S.cancel.items, c.number, c.files);
// FDA result for this certificate, as long as its file is still the one that was checked (new file = new certificate)
// ผลตรวจ อย. ยังใช้กับใบนี้ไหม: ไฟล์เดิมยังอยู่ และไม่มีไฟล์ใบใหม่ที่วันหมดอายุไกลกว่าตอนตรวจ (เหมือน verified_status ใน scan.py)
const verOf = c => {
  const v = c.number && S.ver.items?.[c.number]; if (!v) return null;
  if (!v.md5s?.length) return v;
  const newer = c.files.some(f => f.md5 && !v.md5s.includes(f.md5)) && v.expiry && c.expiry && c.expiry > v.expiry;
  return !newer && c.files.some(f => v.md5s.includes(f.md5)) ? v : null;
};
const md5sOf = x => (x.files ? x.files.map(f => f.md5) : [x.md5]).filter(Boolean);
function coOf(c) {
  const imp = c.importer || c.holder || '';
  if (/2017/.test(imp)) return 't17';
  if (/เอเจนซี่|agency/i.test(imp)) return 'agy';
  if (/เทรดดิ้ง|trading/i.test(imp)) return 'trd';
  const b = c.brand || '';
  if (/\(\s*2NK\s*2017\s*\)/i.test(b)) return 't17';
  if (/agency/i.test(b)) return 'agy';
  if (/\(\s*2NK\s*\)/i.test(b)) return 'trd';
  return '';
}
const brandName = c => (c.brand || '').replace(/\s*\(\s*2NK[^)]*\)\s*$/i, '').trim() || c.brand || '-';
function statusOf(c) {
  if (canOf(c)) return 'cancelled';
  const v = verOf(c);
  if (v?.result === 'active') {
    if (!v.fda_expiry) return 'verified';
    const l = dayDiff(v.fda_expiry, now());
    return l < 0 ? 'expired' : l <= warnDays() ? 'soon' : 'verified';
  }
  if (!c.expiry) return 'unknown';
  const left = dayDiff(c.expiry, now());
  if (left < 0) return 'expired';
  return left <= warnDays() ? 'soon' : 'ok';
}
const needsReview = c => c._s !== 'cancelled' && (!!(c.problems && c.problems.length) || !c.expiry);
function enrich() {
  const rm = S.removed.items, src = S.data;
  VD = src ? { ...src, certs: (src.certs || []).filter(c => !markOf(rm, c.number, c.files)), other_files: (src.other_files || []).filter(f => !markOf(rm, '', [f]) && !/คำขอจดแจ้ง/.test((f.problems || []).join(' '))) } : null;
  for (const c of D().certs) { c._s = statusOf(c); const fe = verOf(c)?.result === 'active' && verOf(c).fda_expiry; c._fda = !!fe; c._left = fe ? dayDiff(fe, now()) : c.expiry ? dayDiff(c.expiry, now()) : null; c._co = coOf(c); c._b = brandName(c); }
}
const inCo = c => !S.co || c._co === S.co;
const certsInCo = () => D().certs.filter(inCo);
function counts(list = certsInCo()) {
  const n = { all: 0, expired: 0, soon: 0, verified: 0, ok: 0, unknown: 0, review: 0, cancelled: 0 };
  for (const c of list) { if (c._s !== 'cancelled') n.all++; n[c._s]++; if (needsReview(c)) n.review++; }
  n.other = (D().other_files || []).length;
  n.history = (S.ver.history || []).length;
  return n;
}
const inView = (c, v) => v === 'all' ? c._s !== 'cancelled' : v === 'review' ? needsReview(c) : c._s === v;
function visible() {
  const q = S.q.trim().toLowerCase();
  let list = certsInCo().filter(c => inView(c, S.view) && (!S.brand || c._b === S.brand));
  if (q) list = list.filter(c => [c.number, c.name_en, c.name_th, c.manufacturer, c.site, c.brand, c.country, ...c.files.map(f => f.path)].join(' ').toLowerCase().includes(q));
  const k = S.sort;
  list.sort((a, b) => k === 'name' ? (a.name_en || '').localeCompare(b.name_en || '') : k === 'brand' ? (a._b + a.name_en).localeCompare(b._b + b.name_en)
    : k === 'late' ? (b.expiry || '').localeCompare(a.expiry || '') : (a.expiry || '9999').localeCompare(b.expiry || '9999'));
  return list;
}

async function loadData() {
  if (S.demo) { S.data = S.demo.data; enrich(); return; }
  const { owner, repo } = S.sess;
  const [certs, cfg, can, rm, ver] = await Promise.all([S.gh.getText(owner, repo, 'data/certs.json'), S.gh.getText(owner, repo, 'config.json'), S.gh.getText(owner, repo, CANCEL_PATH), S.gh.getText(owner, repo, REMOVE_PATH), S.gh.getText(owner, repo, VERIFY_PATH)]);
  S.ver = ver ? JSON.parse(ver.text) : {}; S.ver.items ||= {}; S.ver.history ||= [];
  S.data = certs ? JSON.parse(certs.text) : null;
  S.cancel = can ? JSON.parse(can.text) : { items: {} }; S.cancel.items ||= {};
  S.removed = rm ? JSON.parse(rm.text) : { items: {} }; S.removed.items ||= {};
  S.cfg = cfg ? JSON.parse(cfg.text) : {};
  saveCache();
  enrich();
}
const saveCache = () => ls.set('fx.cache', { data: S.data, cfg: S.cfg, cancel: S.cancel, removed: S.removed, ver: S.ver });
async function loadRun() {
  if (S.demo) { S.run = { status: 'completed', conclusion: 'success', updated_at: new Date().toISOString() }; S.pcAt = new Date(Date.now() - 36e5).toISOString(); return; }
  try {
    const r = await S.gh.req('GET', `/repos/${S.sess.owner}/${S.sess.repo}/actions/workflows/${WF}/runs?per_page=1`);
    S.run = r.ok ? (await r.json()).workflow_runs?.[0] || null : null;
    const c = await S.gh.req('GET', `/repos/${S.sess.owner}/${S.sess.repo}/commits?path=files&per_page=1`);
    const last = c.ok ? (await c.json())[0] : null;
    S.pcAt = last ? last.commit.committer.date : null;
  } catch { S.run = null; }
}
// after new data: counts and the current view update in place, without replaying the page animation
function refresh() { enrich(); updateShell(false); drawView(false); }

let pollT;
async function runNow() {
  if (S.demo) return toast('โหมดตัวอย่าง: ไม่ได้สั่งตรวจจริง');
  const r = await S.gh.req('POST', `/repos/${S.sess.owner}/${S.sess.repo}/actions/workflows/${WF}/dispatches`, { ref: 'main' });
  if (r.status === 403 || r.status === 404) throw new Error('โทเคนยังไม่มีสิทธิ์ Actions (Read and write) ของ repo ข้อมูล');
  if (!r.ok) throw new Error('สั่งตรวจไม่สำเร็จ ' + r.status);
  toast('สั่งตรวจแล้ว ใช้เวลาราว 2–5 นาที หน้านี้จะอัปเดตเองเมื่อเสร็จ');
  S.run = { status: 'queued', updated_at: new Date().toISOString() }; updateShell(false); drawStatus();
  runNowPoll(15000);
}
function runNowPoll(ms = 20000) {
  clearInterval(pollT); let n = 0;
  pollT = setInterval(async () => {
    if (++n > 60) return clearInterval(pollT);
    await loadRun();
    if (S.run?.status === 'completed') { clearInterval(pollT); await loadData().catch(fail); refresh(); toast(S.run.conclusion === 'success' ? 'ตรวจเสร็จแล้ว' : 'การตรวจรอบนี้ไม่สำเร็จ ดูรายละเอียดที่หน้าภาพรวม'); }
    else { updateShell(false); drawStatus(); }
  }, ms);
}
// "คัดลอกสำเนาจากคอม": opens the twonk-fda-sync: command that install.bat registered on the office PC, then waits
// for the PC's upload and the check that follows it.
function pcCopy() {
  if (S.demo) return toast('โหมดตัวอย่าง: ไม่ได้สั่งคอมจริง');
  if (!/Windows/i.test(navigator.userAgent)) {
    return openModal(`<h2>${icon('pc')} ใช้ได้บนคอมออฟฟิศ</h2><p>ปุ่มนี้สั่งคอมออฟฟิศ (ที่ติดตั้งสคริปต์ไว้) ให้คัดลอกสำเนาจากโฟลเดอร์ Dropbox ในเครื่อง แล้วส่งขึ้นระบบ — กดจากมือถือไม่ได้</p><p class="mute">เปิดหน้าเว็บนี้บนคอมออฟฟิศแล้วกดปุ่มเดียวกัน</p><div class="mrow"><button class="btn pri" data-close>ตกลง</button></div>`);
  }
  const a = document.createElement('a'); a.href = 'twonk-fda-sync:run'; document.body.appendChild(a); a.click(); a.remove();
  toast('ถ้าเบราว์เซอร์ถาม ให้กด “เปิด” (ติ๊ก “อนุญาตเสมอ” ได้) · คอมจะคัดลอกเบื้องหลัง (ไม่มีหน้าต่าง)', { ms: 7000 });
  const t0 = Date.now(), before = S.pcAt;
  S.pcWait = true; updateShell(false);
  clearInterval(pollT);
  pollT = setInterval(async () => {
    await loadRun();
    // sync.ps1 (เบื้องหลัง) แจ้งผลที่ sync-status.json บน branch verify-progress: ผิดพลาด / ไม่มีไฟล์ใหม่ → บอกทันที ไม่ต้องรอ 4 นาที
    const st = await S.gh.getText(S.sess.owner, S.sess.repo, 'sync-status.json', 'verify-progress').then(x => x && JSON.parse(x.text)).catch(() => null);
    if (st && new Date(st.at) >= t0 - 1e4 && (!st.ok || !st.changed)) {
      clearInterval(pollT); S.pcWait = false; updateShell(false); drawStatus();
      return toast(!st.ok ? 'คัดลอกจากคอมไม่สำเร็จ: ' + (st.msg || 'ดู sync.log ในคอม') : st.msg || 'คอมคัดลอกแล้ว — ไม่มีไฟล์ใหม่หรือไฟล์ที่แก้ใน Dropbox', { ms: 9000 });
    }
    const got = S.pcAt && S.pcAt !== before;
    const checked = got && S.run && S.run.status === 'completed' && new Date(S.run.created_at) >= new Date(S.pcAt);
    if (checked) { clearInterval(pollT); S.pcWait = false; await loadData().catch(fail); refresh(); toast('ได้ไฟล์ใหม่จากคอมและตรวจเสร็จแล้ว'); return; }
    if (Date.now() - t0 > 4 * 6e4) {
      clearInterval(pollT); S.pcWait = false;
      toast(got ? 'คอมส่งไฟล์แล้ว ระบบยังตรวจอยู่ หน้านี้จะอัปเดตเมื่อเสร็จ' : 'ยังไม่มีไฟล์ใหม่จากคอม — ไม่มีไฟล์เปลี่ยนใน Dropbox หรือยังไม่ได้กด “เปิด” ในเบราว์เซอร์', { ms: 8000 });
      if (got) runNowPoll();
    }
    updateShell(false); drawStatus();
  }, 10000);
}

async function saveList(path, apply, msg) {
  for (let i = 0; ; i++) {
    const cur = await S.gh.getText(S.sess.owner, S.sess.repo, path);
    const next = cur ? JSON.parse(cur.text) : { items: {} }; next.items ||= {};
    apply(next.items);
    try { await S.gh.putText(S.sess.owner, S.sess.repo, path, JSON.stringify(next, null, 1) + '\n', cur?.sha, msg); return next; }
    catch (e) { if (!(e instanceof Conflict) || i >= 2) throw e; }
  }
}
// ---------- ลบออกจากระบบ (data/removed.json; the check skips these forever — no file anywhere is deleted) ----------
// items: certificates (key = ckey) or other files ({ path }) — key = path
async function setRemoved(items, on, undoing = false) {
  if (!items.length) return;
  const by = S.sess.name || S.sess.u, at = new Date().toISOString();
  const keyOf = x => x._key || (x.files ? ckey(x) : x.path);
  const apply = it => { for (const x of items) { const k = keyOf(x); if (on) it[k] = { at, by, name: x.name_en || x.name_th || x.path || '', number: x.number || '', brand: x.brand || '', file: x.files?.[0]?.path || x.path || '', md5s: md5sOf(x) }; else delete it[k]; } };
  if (S.demo) apply(S.removed.items);
  else { S.removed = await saveList(REMOVE_PATH, apply, (on ? 'ลบออกจากระบบ ' : 'นำกลับเข้าระบบ ') + items.length + ' รายการ (' + by + ')'); saveCache(); }
  S.sel.clear(); refresh();
  const msg = on ? `ลบ ${items.length} รายการออกจากระบบแล้ว` : `นำกลับเข้าระบบ ${items.length} รายการแล้ว`;
  if (undoing) toast(msg); else toast(msg, { act: 'เลิกทำ', onAct: () => setRemoved(items, !on, true).catch(fail) });
}
function askRemove(items) {
  if (!items.length) return;
  const list = items.slice(0, 8).map(x => `<li>${esc(x.name_en || x.name_th || x.files?.[0]?.path || x.path)} <span class="mute mono">${esc(x.number || '')}</span></li>`).join('') + (items.length > 8 ? `<li class="mute">…และอีก ${items.length - 8} รายการ</li>` : '');
  openModal(`<h2>${icon('trash')} ลบ ${items.length} รายการออกจากระบบ?</h2><ul class="clist">${list}</ul>
    <p class="mute">รายการนี้จะหายจากทุกหน้า และไม่กลับเข้ามาอีกแม้คอมจะส่งไฟล์เดิมมา · <b>ไม่ได้ลบไฟล์ใน Dropbox หรือในคอม</b> · นำกลับได้ที่ ตั้งค่า → รายการที่ลบออก</p>
    <div class="mrow"><button class="btn" data-close>ไม่ใช่</button><button class="btn danger" data-act="go">${icon('trash')}ลบออกจากระบบ</button></div>`,
    { acts: { async go(b) { b.disabled = true; b.textContent = 'กำลังบันทึก…'; try { await setRemoved(items, true); closeModal(); } catch (e) { b.disabled = false; b.textContent = 'ลองอีกครั้ง'; fail(e); } } } });
}
// ---------- ยกเลิกการนำเข้า (data/cancelled.json in the data repo; the daily check skips these) ----------
async function setCancelled(certs, on, undoing = false) {
  if (!certs.length) return;
  const by = S.sess.name || S.sess.u, at = new Date().toISOString();
  const apply = items => { for (const c of certs) { if (on) items[ckey(c)] = { at, by, name: c.name_en || c.name_th || '', brand: c.brand || '', md5s: md5sOf(c) }; else for (const [k, e] of Object.entries(items)) if (entryMatches(k, e, c.number, c.files)) delete items[k]; } };
  if (S.demo) apply(S.cancel.items);
  else { S.cancel = await saveList(CANCEL_PATH, apply, (on ? 'ยกเลิกการนำเข้า ' : 'นำกลับมาตรวจ ') + certs.length + ' ใบ (' + by + ')'); saveCache(); }
  S.sel.clear(); refresh();
  const msg = on ? `ย้าย ${certs.length} ใบไปที่ “ยกเลิกการนำเข้า” แล้ว` : `นำกลับมาตรวจ ${certs.length} ใบแล้ว`;
  if (undoing) toast(msg);
  else toast(msg, { act: 'เลิกทำ', onAct: () => setCancelled(certs, !on, true).catch(fail) });
}
function askCancel(certs, on) {
  if (!certs.length) return;
  const list = certs.slice(0, 8).map(c => `<li>${esc(c.name_en || c.name_th || c.files[0].path)} <span class="mute mono">${esc(c.number || '')}</span></li>`).join('') + (certs.length > 8 ? `<li class="mute">…และอีก ${certs.length - 8} ใบ</li>` : '');
  openModal(on
    ? `<h2>${icon('ban')} ยกเลิกการนำเข้า ${certs.length} ใบ?</h2><ul class="clist">${list}</ul><p class="mute">ใบเหล่านี้จะย้ายไปที่ “ยกเลิกการนำเข้า” ระบบจะไม่ตรวจวันหมดอายุและไม่แจ้งเตือนอีก (นำกลับมาตรวจได้ทุกเมื่อ)</p>
       <div class="mrow"><button class="btn" data-close>ไม่ใช่</button><button class="btn danger" data-act="go">ยกเลิกการนำเข้า</button></div>`
    : `<h2>${icon('repeat')} นำกลับมาตรวจ ${certs.length} ใบ?</h2><ul class="clist">${list}</ul><p class="mute">ระบบจะกลับมาตรวจวันหมดอายุและแจ้งเตือนใบเหล่านี้ตามปกติ</p>
       <div class="mrow"><button class="btn" data-close>ไม่ใช่</button><button class="btn pri" data-act="go">นำกลับมาตรวจ</button></div>`,
    { acts: { async go(b) { b.disabled = true; b.textContent = 'กำลังบันทึก…'; try { await setCancelled(certs, on); closeModal(); } catch (e) { b.disabled = false; b.textContent = 'ลองอีกครั้ง'; fail(e); } } } });
}

// ---------- ตรวจสถานะกับ อย. ----------
// เว็บ อย. ไม่ตอบเครื่องนอกประเทศไทย (ตั้งแต่ 2026-12-12) → หน้าเว็บเขียนเลขที่ลง data/verify-request.json แล้วเปิดคำสั่ง
// twonk-fda-verify: บนคอมออฟฟิศ (pc/verify.ps1 ค้นเว็บ อย. แล้วส่งผลดิบ data/verify-raw.json) → workflow verify.yml ตัดสินผล
// อนุมัติ (สถานที่ คงอยู่ หรือ unknown) → "ตรวจสอบแล้ว" · สิ้นอายุ/ยกเลิก → "ยกเลิกการนำเข้า" (verify.py เขียน cancelled.json) · ไม่พบ → อยู่ที่เดิม
const vPending = c => !!(S.vjob && c.number && S.vjob.numbers.includes(c.number));
function askVerify(certs) {
  if (!certs.length) return;
  if (S.vjob) return toast('กำลังตรวจชุดก่อนกับ อย. อยู่ รอให้เสร็จก่อน');
  if (!S.demo && !/Windows/i.test(navigator.userAgent)) {
    return openModal(`<h2>${icon('pc')} ใช้ได้บนคอมออฟฟิศ</h2><p>เว็บ อย. ไม่ให้เครื่องที่อยู่ต่างประเทศเข้าค้น ระบบจึงให้คอมออฟฟิศ (ที่ติดตั้งสคริปต์ไว้) เป็นตัวค้นแทน — กดจากมือถือไม่ได้</p><p class="mute">เปิดหน้าเว็บนี้บนคอมออฟฟิศ ติ๊กเลือกใบ แล้วกดปุ่มเดียวกัน · ผลตรวจดูได้ทุกเครื่อง</p><div class="mrow"><button class="btn pri" data-close>ตกลง</button></div>`);
  }
  const ok = certs.filter(c => c.number), no = certs.length - ok.length;
  if (!ok.length) return toast('ใบที่เลือกไม่มีเลขที่ใบรับจดแจ้ง ตรวจกับ อย. ไม่ได้');
  const mins = Math.max(1, Math.ceil(ok.length * 3 / 60));
  openModal(`<h2>${icon('shield')} ตรวจสถานะกับ อย. ${ok.length} ใบ?</h2>
    <p>คอมเครื่องนี้จะค้นเลขที่ทีละใบในเว็บ อย. <b>เบื้องหลัง (ไม่มีหน้าต่าง)</b> — ใช้เวลาราว ${mins} นาที · ปิดหน้าเว็บได้ แต่<b>อย่าปิดหรือพักเครื่อง</b>จนกว่าจะเสร็จ</p>
    <ul class="clist"><li><b class="tgood">อนุมัติ + วันหมดอายุตาม อย. ไกลกว่าในไฟล์</b> → ต่ออายุแล้ว ย้ายไป “ตรวจสอบแล้ว” (รอโหลดใบใหม่)</li>
    <li><b class="twarn">อนุมัติ แต่วันหมดอายุเท่ากับในไฟล์</b> → ยังไม่ได้ต่อ อยู่ที่เดิม (ป้าย “อย.: ยังไม่ต่ออายุ”)</li>
    <li><b class="tbad">สิ้นอายุ / ยกเลิก / เพิกถอน</b> → ย้ายไป “ยกเลิกการนำเข้า”</li>
    <li><span class="mute">ไม่พบในเว็บ อย. → อยู่ที่เดิม</span></li></ul>
    ${no ? `<p class="mute small">ข้าม ${no} ใบที่ไม่มีเลขที่</p>` : ''}
    <div class="mrow"><button class="btn" data-close>ไม่ใช่</button><button class="btn pri" data-act="go">${icon('shield')}เริ่มตรวจ</button></div>`,
    { acts: { async go(b) { b.disabled = true; b.textContent = 'กำลังส่งคำสั่ง…'; try { await startVerify(ok); closeModal(); } catch (e) { b.disabled = false; b.textContent = 'ลองอีกครั้ง'; fail(e); } } } });
}
async function startVerify(certs) {
  const numbers = [...new Set(certs.map(c => c.number))], req = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const at = new Date().toISOString();
  if (!S.demo) {   // คำสั่งไปทาง GitHub (คอมอ่านเอง) — ลิงก์ twonk-fda-verify: ไม่พาค่าใดๆ ไป
    const body = JSON.stringify({ req, by: S.sess.name || S.sess.u, at, numbers }, null, 1) + '\n';
    for (let i = 0; ; i++) {
      const cur = await S.gh.getText(S.sess.owner, S.sess.repo, VREQ_PATH);
      try { await S.gh.putText(S.sess.owner, S.sess.repo, VREQ_PATH, body, cur?.sha, `สั่งตรวจกับ อย. ${numbers.length} ใบ (${S.sess.name || S.sess.u})`); break; }
      catch (e) { if (!(e instanceof Conflict) || i >= 2) throw e; }
    }
    const a = document.createElement('a'); a.href = 'twonk-fda-verify:run'; document.body.appendChild(a); a.click(); a.remove();
  }
  S.vjob = { req, numbers, at }; ls.set('fx.vjob', S.vjob);
  S.sel.clear(); refresh();
  toast(S.demo ? `กำลังตรวจ ${numbers.length} ใบกับ อย.` : 'ถ้าเบราว์เซอร์ถาม ให้กด “เปิด” (ติ๊ก “อนุญาตเสมอ” ได้) · คอมจะตรวจเบื้องหลัง ดูความคืบหน้าที่แถบด้านล่าง', { ms: 8000 });
  vPoll();
}
let vT;
function vDone(msg, ms) { clearInterval(vT); S.vjob = null; S.vprog = null; ls.set('fx.vjob', null); drawProg(); refresh(); if (msg) toast(msg, { ms }); }
// progress bar while the FDA check runs: verify.py writes progress.json on the "verify-progress" branch every ~8 s
// (a floating glass panel outside #root, so page changes don't remove it)
function drawProg() {
  let el = $('#vprog');
  const job = S.vjob;
  if (!job) { if (el && !el.classList.contains('bye')) { el.classList.add('bye'); setTimeout(() => el.remove(), motion() ? 420 : 0); } return; }
  if (!el || el.classList.contains('bye')) {
    el?.remove(); el = document.createElement('div'); el.id = 'vprog'; el.className = 'vprog'; el.setAttribute('role', 'status');
    el.innerHTML = `<div class="vph">${icon('shield')}<b>กำลังตรวจกับ อย.</b><span class="vpn"></span></div><div class="vpbar"><i></i></div><small class="vps"></small>`;
    document.body.appendChild(el);
  }
  const p = S.vprog?.req === job.req ? S.vprog : null, total = p?.total || job.numbers.length, done = p?.done || 0, n = p?.counts || {};
  const odd = (n.notfound || 0) + (n.unclear || 0) + (n.error || 0);   // n.approved = คอมเจอ "อนุมัติ" (ต่อแล้ว/ยังไม่ต่อ ตัดสินตอนบันทึกผล)
  el.classList.toggle('wait', !p);
  $('.vpn', el).textContent = p ? `${done.toLocaleString('en-US')} / ${total.toLocaleString('en-US')} ใบ · ${Math.round(done / total * 100)}%` : `${total.toLocaleString('en-US')} ใบ`;
  $('.vpbar i', el).style.transform = `scaleX(${p ? Math.max(.02, done / total) : 0})`;
  $('.vps', el).textContent = !p ? 'รอคอมออฟฟิศเริ่มงาน… (ถ้าเบราว์เซอร์ถาม ให้กด “เปิด”)'
    : done >= total ? 'ค้นครบแล้ว กำลังบันทึกผล…'
    : [n.approved && `อนุมัติ ${n.approved} (รอเทียบวันหมดอายุ)`, n.active && `ต่อแล้ว ${n.active}`, n.notrenewed && `ยังไม่ต่อ ${n.notrenewed}`, n.inactive && `ไม่ต่ออายุ ${n.inactive}`, odd && `ไม่ชัด ${odd}`].filter(Boolean).join(' · ') || 'เริ่มค้นแล้ว…';
}
function vPoll() {
  clearInterval(vT); drawProg();
  if (S.demo) { let k = 0; return (vT = setInterval(() => demoVerify(++k), 1200)); }
  let k = 0;
  vT = setInterval(async () => {
    const job = S.vjob; if (!job) return clearInterval(vT);
    if (Date.now() - new Date(job.at) > 120 * 6e4) return vDone('ไม่ได้ผลตรวจกับ อย. (เกินเวลา) ลองสั่งใหม่อีกครั้ง');
    try {
      const pr = await S.gh.getText(S.sess.owner, S.sess.repo, 'progress.json', 'verify-progress').catch(() => null);
      if (pr) { S.vprog = JSON.parse(pr.text); drawProg(); }
      if (S.vprog?.req === job.req && S.vprog.error) return vDone('คอมออฟฟิศตรวจไม่สำเร็จ: ' + S.vprog.error, 9000);
      if (++k % 3 && !(S.vprog?.req === job.req && S.vprog.done >= S.vprog.total)) return;   // result file: every 15 s, or as soon as the search is complete
      const v = await S.gh.getText(S.sess.owner, S.sess.repo, VERIFY_PATH), ver = v ? JSON.parse(v.text) : null;
      if (ver?.last?.req === job.req) { await loadData(); return vDone(vSummary(ver.last.counts)); }
      if (S.vprog?.req !== job.req && Date.now() - new Date(job.at) > 3 * 6e4)
        return vDone('คอมออฟฟิศยังไม่เริ่มตรวจ — ยังไม่ได้กด “เปิด” ในเบราว์เซอร์ หรือยังไม่ได้รัน install.bat ใหม่ ลองกดตรวจอีกครั้ง');
      const r = await S.gh.req('GET', `/repos/${S.sess.owner}/${S.sess.repo}/actions/workflows/${VERIFY_WF}/runs?per_page=1`);
      const run = r.ok ? (await r.json()).workflow_runs?.[0] : null;
      if (run && run.status === 'completed' && run.conclusion !== 'success' && new Date(run.created_at) >= new Date(job.at) - 6e4) vDone('บันทึกผลตรวจกับ อย. ไม่สำเร็จ ลองใหม่ภายหลัง');
    } catch (e) { console.warn(e); }
  }, 5000);
}
function vSummary(n = {}) {
  const p = [];
  if (n.active) p.push(`ต่อแล้ว ${n.active} ใบ`);
  if (n.notrenewed) p.push(`ยังไม่ต่อ ${n.notrenewed} ใบ`);
  if (n.inactive) p.push(`ไม่ต่ออายุ ${n.inactive} ใบ`);
  if (n.notfound || n.unclear || n.error) p.push(`ไม่ชัด ${(n.notfound || 0) + (n.unclear || 0) + (n.error || 0)} ใบ`);
  return 'ตรวจกับ อย. เสร็จ: ' + (p.join(' · ') || 'ไม่มีผล');
}
// demo: no FDA — numbers ending in an odd digit come back "คงอยู่", even "สิ้นอายุ"
function demoVerify(k) {   // demo: odd last digit = renewed (every third = not yet), even = expired at FDA
  const job = S.vjob; if (!job) return clearInterval(vT);
  const kind = num => +num.slice(-1) % 2 ? (+num.slice(-2, -1) % 3 ? 'active' : 'notrenewed') : 'inactive';
  const total = job.numbers.length, done = Math.min(total, Math.max(0, k - 2));   // k 1–2: waiting for the machine
  if (k > 2 && done <= total && k <= total + 3) {
    const counts = {}; for (const num of job.numbers.slice(0, done)) counts[kind(num)] = (counts[kind(num)] || 0) + 1;
    S.vprog = { req: job.req, total, done, counts }; drawProg();
  }
  if (k <= total + 3) return;
  const at = new Date().toISOString(), n = {};
  for (const num of job.numbers) {
    const c = D().certs.find(x => x.number === num), r = kind(num), md5s = (c?.files || []).map(f => f.md5).filter(Boolean);
    n[r] = (n[r] || 0) + 1;
    S.ver.items[num] = { result: r, status: r === 'inactive' ? 'สิ้นอายุ' : 'อนุมัติ', location: 'คงอยู่', at, by: 'ตัวอย่าง', md5s, expiry: c?.expiry };
    if (r === 'inactive') S.cancel.items[num] = { at, by: 'ตรวจกับ อย. (ตัวอย่าง)', name: c?.name_en || '', md5s, fda: 'สิ้นอายุ · สถานที่ คงอยู่' };
  }
  vDone(vSummary(n));
}
function vNote(c) {
  const v = verOf(c); if (!v) return '';
  const t = { active: `อนุมัติ · สถานที่ ${v.location === 'ไม่ระบุ' ? 'unknown' : v.location} = ต่ออายุแล้ว (วันหมดอายุตาม อย. ไกลกว่าในไฟล์ · รอโหลดใบใหม่มาทับไฟล์เดิม)`,
    notrenewed: 'อนุมัติ แต่วันหมดอายุตาม อย. เท่ากับในไฟล์ = ยังไม่ได้ต่ออายุ', inactive: `${v.status} · สถานที่ ${v.location} = ไม่มีการต่ออายุ`,
    notfound: 'ไม่พบเลขนี้ในเว็บ อย.', unclear: `${v.status} · สถานที่ ${v.location} — ผลไม่ชัด ควรเปิดดูในเว็บ อย.`, error: 'ค้นเว็บ อย. ไม่สำเร็จ ลองตรวจใหม่ (กดจากคอมออฟฟิศ)' }[v.result] || '';
  const exp = v.fda_expiry_text ? ` · <b>หมดอายุตาม อย. ${esc(v.fda_expiry_text)}</b>` : '';
  return `<div class="note ${v.result === 'active' ? 'ver' : v.result === 'inactive' ? '' : 'warn'}">${icon('shield')} ตรวจกับ อย. เมื่อ ${esc(when(v.at))} โดย ${esc(v.by || '-')}: ${esc(t)}${exp}</div>`;
}
// เมนู "ประวัติการต่ออายุ": ใบที่ตรวจกับ อย. แล้ว → โหลดใบใหม่มาแทนแล้ว (data/verified.json history) · ค้นหาได้ · กดเพื่อเปิดใบปัจจุบัน
function viewHistory() {
  const h = S.ver.history || [];
  return `${head(VIEWS.history.t, VIEWS.history.d)}
  <section class="card rv">
    <div class="ch2"><label class="search">${icon('search')}<input id="hq" type="search" placeholder="ค้นหา ชื่อสินค้า / เลขที่ / แบรนด์" value="${esc(S.hq || '')}"></label><span class="mute small nowrap">ทั้งหมด ${h.length} ใบ</span></div>
    <div id="hbox">${historyList()}</div></section>`;
}
function historyList() {
  const all = S.ver.history || [], q = (S.hq || '').trim().toLowerCase(), qd = q.replace(/\D/g, '');
  const h = !q ? all : all.filter(x => `${x.name || ''} ${x.brand || ''} ${x.number || ''}`.toLowerCase().includes(q) || (qd.length >= 4 && (x.number || '').replace(/\D/g, '').includes(qd)));
  if (!all.length) return `<div class="empty sm">${icon('clock')}<p>ยังไม่มี — เมื่อเอาใบใหม่ทับไฟล์ของใบที่ “ตรวจสอบแล้ว” แล้วกด “update FDA” ใบนั้นจะขึ้นที่นี่</p></div>`;
  if (!h.length) return `<div class="empty sm">${icon('search')}<p>ไม่พบ “${esc(S.hq)}”</p></div>`;
  return `${q ? `<p class="mute small">พบ ${h.length} ใบ</p>` : ''}<ul class="hlist">${h.map(x => `<li${x.number ? ` data-hnum="${esc(x.number)}" class="go"` : ''}><div><b>${esc(x.name || '-')}</b><small>${esc(x.brand || '')}${x.number ? ` · ${cpNo(x.number)}` : ''}</small></div>
      <div class="hmeta"><span>${icon('shield')}ตรวจกับ อย. ${esc(dL((x.checked_at || '').slice(0, 10)))}${x.checked_by ? ` · ${esc(x.checked_by)}` : ''}</span>
      <span>${icon('repeat')}อัปเดตไฟล์ ${esc(dL((x.updated_at || '').slice(0, 10)))}</span>
      <span class="mono">${esc(dL(x.old_expiry) || '-')} → <b>${esc(dL(x.new_expiry) || '-')}</b></span></div></li>`).join('')}</ul>`;
}

// ---------- small pieces ----------
function chip(c) {
  const s = ST[c._s];
  let left = '';
  if (c._left != null && c._s !== 'cancelled' && c._s !== 'verified') left = c._left < 0 ? `เกิน ${-c._left} วัน` : c._left === 0 ? 'หมดวันนี้' : `เหลือ ${c._left} วัน`;
  const v = verOf(c), odd = v && /notfound|unclear|error|notrenewed/.test(v.result);
  if (c._s === 'verified' && v?.fda_expiry) left = `อย. ถึง ${dL(v.fda_expiry)}`;
  else if (c._fda && left) left += ' (ตาม อย.)';   // counted from the FDA expiry date, not the file's
  return `<span class="chip ${s.c}">${s.t}</span>${left ? `<span class="left ${s.c}">${left}</span>` : ''}`
    + (vPending(c) ? '<span class="vtag run" title="กำลังตรวจกับ อย. เบื้องหลัง"><span class="dot spin"></span>ตรวจกับ อย.</span>' : '')
    + (odd && !vPending(c) ? `<span class="vtag odd" title="${esc(v.result === 'notrenewed' ? 'วันหมดอายุตาม อย. ' + (v.fda_expiry_text || '') + ' เท่ากับในไฟล์' : v.result === 'notfound' ? 'ไม่พบเลขนี้ในเว็บ อย.' : (v.status || '') + ' · สถานที่ ' + (v.location || ''))}">อย.: ${{ notfound: 'ไม่พบ', error: 'ไม่ตอบ', notrenewed: 'ยังไม่ต่ออายุ' }[v.result] || 'ไม่ชัด'}</span>` : '');
}
function runLine() {
  const r = S.run;
  if (!r) return '<span class="mute">ยังไม่มีข้อมูลการตรวจ</span>';
  if (r.status !== 'completed') return `<span class="dot spin"></span>กำลังตรวจ…`;
  return `<span class="dot ${r.conclusion === 'success' ? 'g' : 'r'}"></span>ตรวจล่าสุด ${esc(ago(r.updated_at))}${r.conclusion !== 'success' ? ' · <b class="tbad">ไม่สำเร็จ</b>' : ''}`;
}
function pcText() {
  if (S.demo) return 'โหมดตัวอย่าง';
  if (!S.pcAt) return '<span class="twarn">ยังไม่มีไฟล์จากคอม</span>';
  const days = (Date.now() - new Date(S.pcAt)) / 864e5;
  return `คอมส่งไฟล์ล่าสุด ${esc(ago(S.pcAt))}${days > 14 ? ' · <span class="twarn">ควรกดคัดลอกสำเนาใหม่</span>' : ''}`;
}
const FIELDS6 = [
  ['ใบรับจดแจ้งเลขที่', c => c.number ? cpNo(c.number, true) : '-'],
  ['ออกให้ ณ วันที่', c => esc(c.issued_text || dL(c.issued))],
  ['ให้ใช้ได้จนถึงวันที่', c => `<b class="${ST[c._s].c === 'bad' ? 'tbad' : ST[c._s].c === 'warn' ? 'twarn' : ''}">${esc(c.expiry_text || dL(c.expiry))}</b>`],
  ['ชื่อการค้าและชื่อเครื่องสำอาง (อังกฤษ)', c => esc(c.name_en || '-')],
  ['ชื่อผู้ผลิตต่างประเทศ', c => esc(c.manufacturer || '-')],
  ['ที่ตั้งสถานที่ผลิต', c => esc(c.site || '-')],
];
function card(c) {
  const probs = (c.problems || []).filter(Boolean), can = canOf(c);
  return `<article class="cert s-${c._s}">
    <div class="ch">${chip(c)}<span class="tag">${esc(c._b)}</span>${c._co ? `<span class="tag">${esc(CO_SHORT[c._co])}</span>` : ''}</div>
    <h3>${esc(c.name_en || c.name_th || c.files[0].path)}</h3>
    ${c.name_th ? `<div class="th">${esc(c.name_th)}</div>` : ''}
    <dl>${FIELDS6.map(([k, f]) => `<div><dt>${k}</dt><dd>${f(c)}</dd></div>`).join('')}</dl>
    ${can ? `<div class="note">ยกเลิกการนำเข้าเมื่อ ${esc(when(can.at))} โดย ${esc(can.by || '-')}${can.fda ? ` · ผล อย.: ${esc(can.fda)}` : ''}</div>` : ''}
    ${vNote(c)}
    ${probs.length ? `<div class="note warn">${probs.map(esc).join('<br>')}</div>` : ''}
    <div class="files">${c.files.map(f => `<button class="flink" data-open="${esc(f.path)}">${icon('file')}${esc(f.path.split('/').pop())}</button>`).join('')}</div>
  </article>`;
}
// certificate number: one click copies it (to paste into the FDA search)
const cpNo = (n, big) => `<button type="button" class="cp mono${big ? ' big' : ''}" data-copy="${esc(n)}" title="คลิกเพื่อคัดลอกเลขนี้">${esc(n)}${icon('copy')}</button>`;
async function copyText(t, el) {
  let ok = false;
  try { await navigator.clipboard.writeText(t); ok = true; } catch {
    const ta = document.createElement('textarea'); ta.value = t; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;opacity:0;left:-9999px';
    document.body.appendChild(ta); ta.select(); try { ok = document.execCommand('copy'); } catch {} ta.remove();
  }
  if (!ok) return toast('คัดลอกไม่สำเร็จ — เลือกข้อความแล้วกด Ctrl+C แทน');
  if (el) { el.classList.remove('done'); void el.offsetWidth; el.classList.add('done'); setTimeout(() => el.classList.remove('done'), 1400); }
  toast(`คัดลอก ${t} แล้ว`, { ms: 2200 });
}
const canEdit = () => S.sess?.role === 'admin';
const COLS = [
  ['สถานะ', c => `${chip(c)}${needsReview(c) ? `<span class="pb" title="${esc((c.problems || []).join(' / ') || 'ไม่มีวันหมดอายุในไฟล์')}">⚠</span>` : ''}`, 'st'],
  ['แบรนด์', c => esc(c._b), 'br'],
  ['ใบรับจดแจ้งเลขที่', c => c.number ? cpNo(c.number) : '<span class="mute">-</span>', 'no'],
  ['ออกให้ ณ วันที่', c => esc(c.issued_text || dL(c.issued)), 'dt'],
  ['ให้ใช้ได้จนถึงวันที่', c => `<b class="${ST[c._s].c === 'bad' ? 'tbad' : ST[c._s].c === 'warn' ? 'twarn' : ''}">${esc(c.expiry_text || dL(c.expiry))}</b>`, 'dt'],
  ['ชื่อการค้าและชื่อเครื่องสำอาง (อังกฤษ)', c => esc(c.name_en || c.name_th || '-'), 'nm'],
  ['ชื่อผู้ผลิตต่างประเทศ', c => esc(c.manufacturer || '-'), 'mf'],
  ['ที่ตั้งสถานที่ผลิต', c => esc(c.site || '-'), 'si'],
];
const plain = h => String(h).replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
function row(c, i, pick) {
  const k = ckey(c);
  return `<tr class="s-${c._s}${S.sel.has(k) ? ' on' : ''}" data-i="${i}">
    ${pick ? `<td class="ck"><input type="checkbox" data-k="${esc(k)}" ${S.sel.has(k) ? 'checked' : ''} aria-label="เลือก"></td>` : ''}
    ${COLS.map(([, f, cl]) => { const h = f(c); return `<td class="${cl}" title="${esc(plain(h))}">${h}</td>`; }).join('')}
    <td class="fl">${c.files.map(f => `<button class="ib" data-open="${esc(f.path)}" title="${esc(f.path)}">${icon('file')}</button>`).join('')}</td>
  </tr>`;
}
const PAGE = 50;   // rows per page (owner asked for 50); the pager under the table moves between pages
function table(list, pick = canEdit(), page = null) {
  if (!list.length) return `<div class="empty">${icon('check')}<p>ไม่มีรายการที่ตรงเงื่อนไข</p></div>`;
  const rows = page == null ? list : list.slice(page * PAGE, page * PAGE + PAGE), all = rows.every(c => S.sel.has(ckey(c)));
  return `<div class="tw"><table class="tbl">
    <thead><tr>${pick ? `<th class="ck"><input type="checkbox" id="ckall" ${all ? 'checked' : ''} aria-label="เลือกทั้งหน้านี้" title="เลือกทั้งหน้านี้ (${rows.length} ใบ)"></th>` : ''}${COLS.map(([h, , cl]) => `<th class="${cl}">${h}</th>`).join('')}<th class="fl">ไฟล์</th></tr></thead>
    <tbody>${rows.map((c, i) => row(c, (page || 0) * PAGE + i, pick)).join('')}</tbody></table></div>
    ${page == null ? '' : pager(list.length, page)}`;
}
// pager: ‹ 1 … 4 5 [6] 7 8 … 19 › · "ใบที่ 251–300 จาก 903"
function pager(total, page) {
  const pages = Math.ceil(total / PAGE); if (pages <= 1) return '';
  const nums = new Set([0, pages - 1, page - 2, page - 1, page, page + 1, page + 2].filter(n => n >= 0 && n < pages));
  let last = -1, btns = '';
  for (const n of [...nums].sort((a, b) => a - b)) {
    if (n - last > 1) btns += '<span class="pgap">…</span>';
    btns += `<button class="pg${n === page ? ' on' : ''}" data-page="${n}" ${n === page ? 'aria-current="page"' : ''}>${n + 1}</button>`;
    last = n;
  }
  return `<nav class="pager" aria-label="หน้า">
    <span class="pinfo">ใบที่ ${(page * PAGE + 1).toLocaleString('en-US')}–${Math.min(total, page * PAGE + PAGE).toLocaleString('en-US')} จาก ${total.toLocaleString('en-US')}</span>
    <div class="pbtns"><button class="pg nav" data-page="${page - 1}" ${page ? '' : 'disabled'} aria-label="หน้าก่อน">${icon('left')}</button>${btns}<button class="pg nav" data-page="${page + 1}" ${page < pages - 1 ? '' : 'disabled'} aria-label="หน้าถัดไป">${icon('right')}</button></div>
  </nav>`;
}
function bulkBar() {
  const n = S.sel.size;
  if (!canEdit()) return '<div id="bulk"></div>';
  const inCancel = S.view === 'cancelled';
  return `<div id="bulk" class="bulk ${n ? 'on' : ''}">
    <span>${n ? `เลือกแล้ว <b>${n}</b> ใบ` : 'ติ๊กเลือกรายการ แล้วกดปุ่มเพื่อทำพร้อมกันทั้งหมดที่เลือก'}</span>
    ${n ? `<button class="btn sm ghost" id="selclear">ล้างที่เลือก</button>` : ''}
    ${inCancel
      ? `<button class="btn sm pri" id="bulkrestore" ${n ? '' : 'disabled'}>${icon('repeat')}นำกลับมาตรวจ${n ? ` (${n})` : ''}</button>`
      : `${S.view === 'expired' || S.view === 'soon' ? `<button class="btn sm ver" id="bulkverify" ${n ? '' : 'disabled'} title="คอมออฟฟิศค้นเลขที่ในเว็บ อย.: ต่ออายุแล้ว → ตรวจสอบแล้ว · สิ้นอายุ/ยกเลิก → ยกเลิกการนำเข้า">${icon('shield')}ตรวจสถานะการต่อใบรับจดแจ้ง${n ? ` (${n})` : ''}</button>` : ''}<button class="btn sm danger" id="bulkcancel" ${n ? '' : 'disabled'}>${icon('ban')}ยกเลิกการนำเข้า${n ? ` (${n})` : ''}</button>`}
    <button class="btn sm ghost" id="bulkremove" ${n ? '' : 'disabled'} title="ลบออกจากระบบ (ไม่ได้ลบไฟล์)">${icon('trash')}ลบ${n ? ` (${n})` : ''}</button>
  </div>`;
}
const pageRows = () => (S.list || []).slice((S.page || 0) * PAGE, (S.page || 0) * PAGE + PAGE);   // rows on the page being shown
function refreshSel() {
  const b = $('#bulk'); if (b) b.outerHTML = bulkBar();
  const list = S.list || [], all = $('#ckall');
  const rows = pageRows(), n = rows.filter(c => S.sel.has(ckey(c))).length;
  if (all) { all.checked = rows.length > 0 && n === rows.length; all.indeterminate = n > 0 && n < rows.length; }
  root.querySelectorAll('#view tbody tr').forEach(tr => {
    const c = list[+tr.dataset.i], on = !!c && S.sel.has(ckey(c));
    tr.classList.toggle('on', on); const cb = $('td.ck input', tr); if (cb) cb.checked = on;
  });
}
function details(c) {
  const on = !!canOf(c);
  openModal(`${card(c)}
    <div class="mrow sticky">${canEdit() ? `<button class="btn ghost" data-act="rm" style="margin-right:auto">${icon('trash')}ลบออกจากระบบ</button>` : ''}${canEdit() ? (on ? `<button class="btn pri" data-act="tog">${icon('repeat')}นำกลับมาตรวจ</button>` : `<button class="btn danger" data-act="tog">${icon('ban')}ยกเลิกการนำเข้า</button>`) : ''}<button class="btn" data-close>ปิด</button></div>`,
    { acts: { tog() { closeModal(); setTimeout(() => askCancel([c], !on), motion() ? 270 : 0); }, rm() { closeModal(); setTimeout(() => askRemove([c]), motion() ? 270 : 0); } } }, 'wide');
}

// ---------- shell ----------
const navItems = () => ['home', 'all', 'expired', 'soon', 'verified', 'history', 'ok', 'review', 'cancelled', 'other', ...(canEdit() ? ['settings'] : [])];
const BNAV = [['home', 'ภาพรวม'], ['expired', 'หมดอายุ'], ['soon', 'ใกล้หมด'], ['all', 'ทั้งหมด']];
function verBox(id) {
  return `<div class="verbox"><div><b>v${VERSION}</b><small>อัปเดต ${BUILT ? esc(when(BUILT)) : '-'}</small></div><button class="btn sm ghost" id="${id}" title="ตรวจสอบว่ามีเวอร์ชันใหม่หรือไม่">${icon('up')}<span>ตรวจสอบอัปเดต</span></button></div>`;
}
function shell() {
  const initial = (S.sess.name || S.sess.u || '?').trim().charAt(0).toUpperCase();
  root.innerHTML = `<div class="shell">
  <aside class="side glass">
    <div class="logo"><img src="icons/icon.svg" alt=""><div><b>ใบรับจดแจ้ง อย.</b><small>2NK · ตรวจวันหมดอายุ</small></div></div>
    <div class="sec">เมนู</div>
    <nav class="nav" id="nav"><span class="pill"></span>${navItems().map(k => `<button data-go="${k}" class="${k === 'settings' ? 'gap' : ''}">${icon(VIEWS[k].ic)}<span>${VIEWS[k].t}</span><i class="badge" data-n="${k}"></i></button>`).join('')}</nav>
    <div class="sec">บริษัท</div>
    <nav class="cos" id="cos"><span class="pill"></span>${COS.map(([k, t]) => `<button data-co="${k}"><span class="cdot c-${k || 'all'}"></span><span>${t}</span><i data-c="${k}"></i></button>`).join('')}</nav>
    <div class="sfoot">${verBox('chkup')}<button class="btn ghost wide sm lo" id="logout" title="ออกจากระบบ">${icon('out')}ออกจากระบบ</button></div>
  </aside>
  <div class="main">
    <header class="bar glass">
      <button class="btn icon mob" id="more" title="เมนู">${icon('menu')}</button>
      <div class="crumb"><div class="path" id="crumb"></div><div class="sub" id="barsub"></div></div>
      <div class="acts">
        <button class="btn pri" id="pccopy">${icon('copy')}<span>update FDA</span></button>
        <button class="btn icon" id="run" title="ตรวจตอนนี้ (อ่านไฟล์ที่ส่งมาแล้วซ้ำ)">${icon('sync')}</button>
        <button class="btn icon" id="mode" title="สลับโหมดกลางวัน/กลางคืน"></button>
        <button class="avatar" id="me" title="${esc(S.sess.name)}">${esc(initial)}</button>
      </div>
    </header>
    ${S.demo ? `<div class="demo">โหมดตัวอย่าง${S.demo.today ? ` · สมมติวันนี้ = ${dL(S.demo.today)}` : ''}</div>` : ''}
    <main id="view" class="view"></main>
    <footer class="foot">v${VERSION}${BUILT ? ` · อัปเดต ${esc(when(BUILT))}` : ''} · ${esc(S.sess.name)}${canEdit() ? ' (ผู้ดูแล)' : ''}</footer>
  </div>
  <nav class="bnav glass" id="bnav"><span class="pill"></span>${BNAV.map(([k, t]) => `<button data-go="${k}">${icon(VIEWS[k].ic)}<span>${t}</span><i class="badge" data-n="${k}"></i></button>`).join('')}<button id="more2">${icon('menu')}<span>เพิ่มเติม</span></button></nav>
</div>`;
  applyMode(document.documentElement.dataset.mode);
}
function updateShell(animate) {
  const n = counts(), cc = {};
  for (const c of D().certs) if (c._s !== 'cancelled') { cc[c._co] = (cc[c._co] || 0) + 1; cc[''] = (cc[''] || 0) + 1; }
  root.querySelectorAll('[data-n]').forEach(el => {
    const k = el.dataset.n, v = k === 'home' || k === 'settings' ? '' : (n[k] ?? '');
    el.textContent = v === 0 ? '' : v; el.className = 'badge' + (k === 'expired' && v ? ' bad' : k === 'soon' && v ? ' warn' : '');
  });
  root.querySelectorAll('[data-c]').forEach(el => { el.textContent = cc[el.dataset.c] || 0; });
  root.querySelectorAll('[data-go]').forEach(b => b.setAttribute('aria-current', b.dataset.go === S.view ? 'true' : 'false'));
  root.querySelectorAll('#cos [data-co]').forEach(b => b.setAttribute('aria-current', b.dataset.co === S.co ? 'true' : 'false'));
  const more2 = $('#more2'); if (more2) more2.setAttribute('aria-current', BNAV.some(([k]) => k === S.view) ? 'false' : 'true');
  const crumb = $('#crumb');
  if (crumb) crumb.innerHTML = `<span>ใบรับจดแจ้ง</span>${icon('chev')}<b>${esc(VIEWS[S.view].t)}</b>${S.co ? `<span class="cochip">${esc(CO_SHORT[S.co])}</span>` : ''}`;
  const sub = $('#barsub'); if (sub) sub.innerHTML = runLine();
  const pc = $('#pccopy'); if (pc) { pc.disabled = S.pcWait; $('span', pc).textContent = S.pcWait ? 'รอคอมส่งไฟล์…' : 'update FDA'; }
  const run = $('#run'); if (run) run.disabled = !!(S.run && S.run.status !== 'completed');
  glide($('#nav'), 'nav', animate); glide($('#cos'), 'cos', animate); glide($('#bnav'), 'bnav', animate);
}

// Sliding highlight: the pill moves from the old item to the new one (0.9 s, fast start, slow finish).
// A group that was redrawn gets a new pill that starts where the old one was.
const gpos = {};
function glide(box, key, animate = true) {
  if (!box) return;
  let pill = box.querySelector(':scope > .pill');
  if (!pill) { pill = document.createElement('span'); pill.className = 'pill'; box.prepend(pill); }
  const on = box.querySelector('[aria-current="true"]');
  if (!on || !on.offsetWidth) { pill.style.opacity = '0'; gpos[key] = null; return; }
  const to = { x: on.offsetLeft, y: on.offsetTop, w: on.offsetWidth, h: on.offsetHeight };
  const set = r => { pill.style.width = r.w + 'px'; pill.style.height = r.h + 'px'; pill.style.transform = `translate3d(${r.x}px,${r.y}px,0)`; };
  const from = gpos[key], move = animate && motion() && from && (from.x !== to.x || from.y !== to.y || from.w !== to.w);
  pill.style.opacity = '1';
  if (!pill.dataset.placed) { pill.dataset.placed = '1'; pill.classList.remove('go'); set(move ? from : to); void pill.offsetWidth; }
  pill.classList.toggle('go', !!move);
  if (move) requestAnimationFrame(() => set(to)); else set(to);
  gpos[key] = to;
}
addEventListener('resize', debounce(() => { glide($('#nav'), 'nav', false); glide($('#cos'), 'cos', false); glide($('#bnav'), 'bnav', false); glide($('#mco'), 'mco', false); }, 120));

// ---------- page change: the old page fades away, the new one rises in, block by block ----------
let navTok = 0;
function go(view) {
  if (!VIEWS[view] || (view === 'settings' && !canEdit())) view = 'home';
  if (view === S.view) { if ($('#view')?.childElementCount) return; }
  S.view = view; ls.set('fx.view', view); S.sel.clear(); S.q = ''; S.hq = ''; S.page = 0;
  updateShell(true); swap();
}
function setCo(co) {
  if (co === S.co) return;
  S.co = co; ls.set('fx.co', co); S.brand = ''; S.sel.clear(); S.page = 0;
  updateShell(true); swap();
}
function swap() {
  const v = $('#view'), tok = ++navTok;
  if (!motion() || !v.childElementCount) { drawView(true); return; }
  v.classList.add('out');
  setTimeout(() => {
    if (tok !== navTok) return;
    window.scrollTo(0, 0);
    v.classList.remove('out'); drawView(true);
  }, 340);
}
function drawView(animate) {
  const v = $('#view'); if (!v) return;
  const tw = $('.tw', v), keep = !animate && tw ? { x: tw.scrollLeft, y: tw.scrollTop } : null;
  const fn = { home: viewHome, other: viewOther, history: viewHistory, settings: viewSettings }[S.view] || viewList;
  v.innerHTML = fn();
  if (keep) { const t = $('.tw', v); if (t) { t.scrollLeft = keep.x; t.scrollTop = keep.y; } }
  glide($('#mco'), 'mco', animate);
  if (S.view === 'settings') bindSettings();
  if (animate && motion()) reveal(v);
}
let settleT;
function reveal(v) {
  clearTimeout(settleT);
  const blocks = [...v.querySelectorAll('.rv')];
  blocks.forEach((el, i) => { el.style.setProperty('--i', Math.min(i, 9)); el.classList.add('mo-rv'); });
  const base = Math.min(blocks.length, 9);
  [...v.querySelectorAll('.tbl tbody tr, .ulist li, .flist li')].slice(0, 14).forEach((el, i) => { el.style.setProperty('--i', base + i * 0.6); el.classList.add('mo-rv'); });
  v.querySelectorAll('.barx i, .stack i').forEach((el, i) => { el.style.setProperty('--i', Math.min(i, 20)); el.classList.add('mo-gx'); });
  v.querySelectorAll('[data-count]').forEach(el => countUp(el));
  settleT = setTimeout(() => v.querySelectorAll('.mo-rv,.mo-gx').forEach(el => { el.classList.remove('mo-rv', 'mo-gx'); el.style.removeProperty('--i'); }), 3200);
}
// numbers in the summary boxes count up from 0 (1.1 s, slowing at the end)
function countUp(el, delay = 250, dur = 1100) {
  const final = el.textContent, v = parseFloat(final.replace(/,/g, ''));
  if (!(v > 0)) return;
  el.textContent = '0';
  const t0 = performance.now() + delay;
  const tick = t => { if (!el.isConnected) return; const p = Math.min(1, Math.max(0, (t - t0) / dur)); el.textContent = Math.round(v * (1 - Math.pow(1 - p, 4))).toLocaleString('en-US'); if (p < 1) requestAnimationFrame(tick); else el.textContent = final; };
  requestAnimationFrame(tick);
  setTimeout(() => { if (el.isConnected) el.textContent = final; }, delay + dur + 150);
}

// ---------- views ----------
function coStrip() { // company picker at the top of each page on phones (the side menu holds it on computers)
  return `<nav class="mco" id="mco"><span class="pill"></span>${COS.map(([k, t]) => `<button data-co="${k}" aria-current="${k === S.co}">${esc(k ? CO_SHORT[k] : t)}</button>`).join('')}</nav>`;
}
function head(t, d, extra = '') {
  return `<div class="phead rv"><div><h1>${esc(t)}</h1>${d ? `<p>${esc(d)}</p>` : ''}</div>${extra}</div>${coStrip()}`;
}
function greet() {
  const h = new Date(Date.now() + 7 * 36e5).getUTCHours();
  return h < 12 ? 'สวัสดีตอนเช้า' : h < 17 ? 'สวัสดีตอนบ่าย' : 'สวัสดีตอนเย็น';
}
const DAYS = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
const MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
function clockText() {
  const t = new Date(Date.now() + 7 * 36e5);
  return { hm: String(t.getUTCHours()).padStart(2, '0') + ':' + String(t.getUTCMinutes()).padStart(2, '0'), day: `วัน${DAYS[t.getUTCDay()]}ที่ ${t.getUTCDate()} ${MONTHS[t.getUTCMonth()]} ${t.getUTCFullYear() + 543}` };
}
setInterval(() => { const el = $('#clock'); if (el) el.textContent = clockText().hm; }, 15000);
function drawStatus() { const el = $('#status'); if (el) el.innerHTML = statusInner(); }
function statusInner() {
  return `<div class="srow">${icon('sync')}<div><b>${runLine()}</b><small>${S.run?.updated_at ? esc(when(S.run.updated_at)) : ''}</small></div></div>
    <div class="srow">${icon('pc')}<div><b>${pcText()}</b><small>${S.pcAt ? esc(when(S.pcAt)) : 'กด “update FDA” บนคอมออฟฟิศ'}</small></div></div>
    ${D().pending ? `<div class="srow twarn">${icon('clock')}<div><b>ระบบยังอ่านไฟล์ไม่ครบ เหลืออีก ${D().pending} ไฟล์</b><small>กำลังอ่านต่ออัตโนมัติ</small></div></div>` : ''}`;
}
function viewHome() {
  if (!S.data) return `${head('ภาพรวม', '')}<div class="card rv empty">${icon('folder')}<h3>ยังไม่มีผลตรวจ</h3><p>ติดตั้งสคริปต์บนคอมออฟฟิศ แล้วกด “update FDA” ระบบจะอ่านเองเมื่อคอมส่งไฟล์ขึ้นมา</p></div>`;
  const list = certsInCo(), n = counts(list), ck = clockText();
  const soon = list.filter(c => c._s === 'soon').sort((a, b) => a.expiry.localeCompare(b.expiry)).slice(0, 7);
  const kpi = (k, label, cls) => `<button class="card kpi rv ${cls}" data-go="${k}"><span>${label}</span><b data-count>${n[k].toLocaleString('en-US')}</b><i>${icon(VIEWS[k].ic)}</i></button>`;
  // per company: share of each status
  const coRows = COS.slice(1).map(([k, t]) => {
    const cs = D().certs.filter(c => c._co === k), m = counts(cs), tot = m.all || 1;
    const seg = (s, cls) => m[s] ? `<i class="${cls}" style="width:${(m[s] / tot * 100).toFixed(2)}%"></i>` : '';
    return `<button class="corow ${S.co === k ? 'on' : ''}" data-co="${k}"><div class="cot"><span class="cdot c-${k}"></span><b>${esc(t)}</b><span class="mute">${m.all} ใบ</span></div>
      <div class="stack">${seg('expired', 'bad')}${seg('soon', 'warn')}${seg('ok', 'good')}${seg('unknown', 'mute')}</div>
      <div class="col3"><span class="tbad">หมด ${m.expired}</span><span class="twarn">ใกล้หมด ${m.soon}</span><span class="tgood">ใช้ได้ ${m.ok}</span></div></button>`;
  }).join('');
  // brands with the most expired certificates
  const bc = {}; for (const c of list) if (c._s === 'expired') bc[c._b] = (bc[c._b] || 0) + 1;
  const top = Object.entries(bc).sort((a, b) => b[1] - a[1]).slice(0, 8), mx = top[0]?.[1] || 1;
  return `${head(`${greet()}, ${S.sess.name || ''}`, S.co ? 'ข้อมูลของ ' + COS.find(x => x[0] === S.co)[1] : 'ข้อมูลรวมทั้ง 3 บริษัท')}
  <section class="g2">
    <div class="card rv hero"><div class="clock" id="clock">${ck.hm}</div><div class="date">${ck.day}</div>
      ${n.expired || n.soon ? `<div class="heroal">${n.expired ? `<button class="hal bad" data-go="expired">${icon('bell')}<b>${n.expired}</b> ใบหมดอายุแล้ว</button>` : ''}${n.soon ? `<button class="hal warn" data-go="soon">${icon('clock')}<b>${n.soon}</b> ใบจะหมดภายใน ${warnDays()} วัน</button>` : ''}</div>` : `<div class="heroal"><span class="hal good">${icon('check')}ไม่มีใบหมดอายุหรือใกล้หมด</span></div>`}
    </div>
    <div class="card rv status"><h3>สถานะระบบ</h3><div id="status">${statusInner()}</div></div>
  </section>
  <section class="kpis">
    ${kpi('all', 'ใบรับจดแจ้งที่ตรวจอยู่', '')}${kpi('expired', 'หมดอายุแล้ว', 'bad')}${kpi('soon', `ใกล้หมด (≤ ${warnDays()} วัน)`, 'warn')}${kpi('ok', 'ยังใช้ได้', 'good')}
  </section>
  <section class="g2">
    <div class="card rv"><div class="ch2"><h3>ใกล้หมดอายุเร็ว ๆ นี้</h3><button class="lnk" data-go="soon">ดูทั้งหมด ${icon('chev')}</button></div>
      ${soon.length ? `<ul class="ulist">${soon.map(c => `<li data-key="${esc(ckey(c))}"><div><b>${esc(c.name_en || c.name_th || '-')}</b><small>${esc(c._b)} · <span class="mono">${esc(c.number)}</span></small></div><span class="left warn">เหลือ ${c._left} วัน</span></li>`).join('')}</ul>`
        : `<div class="empty sm">${icon('check')}<p>ไม่มีใบที่จะหมดอายุภายใน ${warnDays()} วัน</p></div>`}</div>
    <div class="card rv"><div class="ch2"><h3>แยกตามบริษัท</h3>${S.co ? `<button class="lnk" data-co="">ดูทุกบริษัท</button>` : ''}</div><div class="colist">${coRows}</div></div>
  </section>
  ${top.length ? `<section class="card rv"><div class="ch2"><h3>แบรนด์ที่มีใบหมดอายุมากที่สุด</h3><button class="lnk" data-go="expired">ดูรายการ ${icon('chev')}</button></div>
    <div class="bars">${top.map(([b, v]) => `<button class="brow" data-brand="${esc(b)}"><span>${esc(b)}</span><div class="barx"><i style="width:${(v / mx * 100).toFixed(1)}%"></i></div><b>${v}</b></button>`).join('')}</div></section>` : ''}`;
}
// glass drop-down (instead of <select>): the list keeps its order, the chosen item is ticked and highlighted,
// and the list opens scrolled to it
function dd(id, label, value, opts) {
  const cur = opts.find(([v]) => v === value) || opts[0];
  return `<div class="dd" data-dd="${id}">
    <button type="button" class="ddb" aria-haspopup="listbox" aria-expanded="false" aria-label="${esc(label)}"><span>${esc(cur[1])}</span>${icon('down')}</button>
    <div class="ddm" role="listbox" aria-label="${esc(label)}" hidden>${opts.map(([v, t]) => `<button type="button" role="option" class="ddo${v === cur[0] ? ' on' : ''}" data-v="${esc(v)}" aria-selected="${v === cur[0]}">${icon('tick')}<span>${esc(t)}</span></button>`).join('')}</div>
  </div>`;
}
function ddClose(box = $('.dd.open')) {
  if (!box) return;
  box.classList.toggle('open', false); $('.ddb', box).setAttribute('aria-expanded', 'false');
  const m = $('.ddm', box);
  if (motion()) { m.classList.add('closing'); setTimeout(() => { if (!box.classList.contains('open')) { m.hidden = true; m.classList.toggle('closing', false); } }, 180); }
  else m.hidden = true;
}
function ddOpen(box) {
  ddClose();
  const m = $('.ddm', box), on = $('.ddo.on', m);
  m.classList.toggle('closing', false); m.hidden = false; box.classList.add('open'); $('.ddb', box).setAttribute('aria-expanded', 'true');
  if (on) { m.scrollTop = on.offsetTop - m.clientHeight / 2 + on.offsetHeight / 2; on.focus({ preventScroll: true }); }
}
function ddPick(box, v) {
  box.querySelectorAll('.ddo').forEach(o => { const y = o.dataset.v === v; o.classList.toggle('on', y); o.setAttribute('aria-selected', y); });
  $('.ddb span', box).textContent = $(`.ddo[data-v="${CSS.escape(v)}"] span`, box)?.textContent || '';
  ddClose(box); $('.ddb', box).focus({ preventScroll: true });
  const id = box.dataset.dd;
  if (id === 'brand') { S.brand = v; S.sel.clear(); S.page = 0; drawTable(); }
  if (id === 'sort') { S.sort = v; S.page = 0; drawTable(); }
}
document.addEventListener('click', e => {
  const o = e.target.closest('.ddo'); if (o) return ddPick(o.closest('.dd'), o.dataset.v);
  const b = e.target.closest('.ddb'); if (b) { const box = b.closest('.dd'); return box.classList.contains('open') ? ddClose(box) : ddOpen(box); }
  if (!e.target.closest('.dd')) ddClose();
});
document.addEventListener('keydown', e => {
  const box = $('.dd.open'); if (!box) return;
  if (e.key === 'Escape') { e.stopPropagation(); ddClose(box); $('.ddb', box).focus(); return; }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    const os = [...box.querySelectorAll('.ddo')], i = os.indexOf(document.activeElement);
    os[Math.max(0, Math.min(os.length - 1, (i < 0 ? os.findIndex(o => o.classList.contains('on')) : i) + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus();
  }
}, true);
function viewList() {
  const list = visible(); S.list = list;
  const brands = [...new Set(certsInCo().filter(c => inView(c, S.view)).map(c => c._b))].sort((a, b) => a.localeCompare(b));
  if (S.brand && !brands.includes(S.brand)) { brands.push(S.brand); brands.sort((a, b) => a.localeCompare(b)); }   // keep alphabetical order
  return `${head(VIEWS[S.view].t, VIEWS[S.view].d)}
  <div class="toprow">
  <div class="card rv tools">
    <label class="search">${icon('search')}<input id="q" type="search" placeholder="ค้นหา ชื่อสินค้า / เลขที่ / ผู้ผลิต / ไฟล์" value="${esc(S.q)}"></label>
    ${dd('brand', 'แบรนด์', S.brand, [['', `ทุกแบรนด์ (${brands.length})`], ...brands.map(b => [b, b])])}
    ${dd('sort', 'เรียง', S.sort, [['expiry', 'เรียง: หมดอายุก่อน'], ['late', 'เรียง: หมดอายุล่าสุดก่อน'], ['name', 'เรียง: ชื่อสินค้า'], ['brand', 'เรียง: แบรนด์']])}
    <button class="btn" id="csv">${icon('dl')}<span>Excel</span></button>
  </div>
  <div class="rv bulkw">${bulkBar()}</div>
  </div>
  <div class="count" id="cnt">${countText(list)}</div>
  <div class="card rv tcard" id="tbl">${table(list, canEdit(), clampPage(list))}</div>
`;
}
const countText = list => `แสดง ${list.length.toLocaleString('en-US')} ใบ${S.brand ? ` · แบรนด์ ${esc(S.brand)}` : ''}${S.co ? ` · ${esc(CO_SHORT[S.co])}` : ''} · กดที่แถวเพื่อดูรายละเอียด`;
const clampPage = list => (S.page = Math.max(0, Math.min(S.page || 0, Math.ceil(list.length / PAGE) - 1)));
function drawTable() { // search / brand / sort: only the table changes
  const list = visible(); S.list = list;
  const t = $('#tbl'), c = $('#cnt'); if (!t) return;
  t.innerHTML = table(list, canEdit(), clampPage(list)); if (c) c.innerHTML = countText(list); refreshSel();
}
function viewOther() {
  const other = D().other_files || [];
  return `${head('ไฟล์อื่น', 'ไฟล์ในโฟลเดอร์ที่ระบบไม่นับเป็นใบรับจดแจ้ง (เช่น เอกสารอื่น ป้าย รูปภาพ) ถ้ามีใบรับจดแจ้งหลุดมาอยู่ในนี้ แปลว่าอ่านไฟล์ไม่ได้ แจ้งแก้ไขได้')}
  <div class="card rv">${other.length ? `<ul class="flist">${other.map(f => `<li class="frow"><button class="flink" data-open="${esc(f.path)}">${icon('file')}<span>${esc(f.path)}</span></button>${canEdit() ? `<button class="ib rm" data-rmfile="${esc(f.path)}" data-md5="${esc(f.md5 || '')}" title="ลบออกจากระบบ (ไม่ได้ลบไฟล์)" aria-label="ลบออกจากระบบ">${icon('trash')}</button>` : ''}</li>`).join('')}</ul>` : `<div class="empty sm">${icon('check')}<p>ไม่มีไฟล์อื่น</p></div>`}</div>`;
}
function viewSettings() {
  const cfg = { warn_days: 90, ...(S.cfg || {}) };
  return `${head('ตั้งค่า', '')}
  <section class="g2">
    <div class="card rv"><h3>การแจ้งเตือน</h3>
      <form id="cfgf" class="form">
        <label>เตือนล่วงหน้ากี่วันก่อนหมดอายุ<input name="warn_days" type="number" min="1" max="730" value="${esc(cfg.warn_days)}" required></label>
        <p class="mute small">ไฟล์มาจากคอมออฟฟิศ: กด “update FDA” บนคอมออฟฟิศ → คัดลอกจากโฟลเดอร์ Dropbox ในเครื่อง (อ่านอย่างเดียว) ไป D:\\สำเนาใบรับจดแจ้ง แล้วส่งสำเนาขึ้นระบบ · เปลี่ยนโฟลเดอร์ได้ด้วยการรัน install.bat ใหม่</p>
        <div class="mrow"><button class="btn pri" type="submit">บันทึก</button></div>
      </form></div>
    <div class="card rv"><h3>เวอร์ชันโปรแกรม</h3>${verBox('chkup3')}<p class="mute small">หน้าเว็บตรวจหาเวอร์ชันใหม่ให้เองเป็นระยะ ถ้ามีจะขึ้นหน้าต่างให้กดอัปเดต</p></div>
  </section>
  <section class="card rv"><h3>รายการที่ลบออกจากระบบ</h3>${removedList()}</section>
  <section class="card rv"><h3>ผู้ใช้</h3>
    <ul class="users" id="users"><li class="mute">กำลังโหลด…</li></ul>
    <form id="userf" class="form four">
      <label>ชื่อผู้ใช้<input name="u" autocapitalize="none" required></label>
      <label>ชื่อที่แสดง<input name="n"></label>
      <label>รหัสผ่าน<input name="p" type="password" autocomplete="new-password" required></label>
      <label>สิทธิ์<select name="role"><option value="viewer">ดูอย่างเดียว</option><option value="admin">ผู้ดูแล</option></select></label>
      <label class="wide2">โทเคนอ่านอย่างเดียว (ใส่เมื่อเลือก “ดูอย่างเดียว”)<input name="rt" type="password" autocomplete="off" placeholder="github_pat_… (repo ข้อมูล: Contents = Read-only, Actions = Read-only)"></label>
      <p class="mute small wide2">ผู้ใช้ “ดูอย่างเดียว” ใช้โทเคนแยกที่แก้อะไรไม่ได้ — สร้างที่ GitHub → Settings → Developer settings → Fine-grained tokens เลือกเฉพาะ repo ข้อมูล สิทธิ์ Contents และ Actions เป็น Read-only</p>
      <div class="mrow"><button class="btn" type="submit">เพิ่ม / เปลี่ยนรหัสผ่านผู้ใช้</button></div>
    </form>
  </section>`;
}
function removedList() {
  const it = Object.entries(S.removed.items || {}).sort((a, b) => (b[1].at || '').localeCompare(a[1].at || ''));
  if (!it.length) return `<p class="mute small">ยังไม่มี — กดปุ่ม “ลบ” ในรายการหรือในหน้ารายละเอียดเพื่อเอาเอกสารที่ไม่ต้องการออกจากระบบ (ไม่ได้ลบไฟล์จริง)</p>`;
  return `<ul class="users">${it.map(([k, v]) => `<li>${icon('trash')}<div class="rmi"><b>${esc(v.name || k)}</b><small class="mute">${v.number ? `<span class="mono">${esc(v.number)}</span> · ` : ''}ลบเมื่อ ${esc(when(v.at))} โดย ${esc(v.by || '-')}</small></div><button class="btn sm" data-restore="${esc(k)}">${icon('repeat')}นำกลับ</button></li>`).join('')}</ul>`;
}
let AUTH = null;
async function bindSettings() {
  AUTH = await loadAuth();
  const ul = $('#users'); if (!ul) return;
  ul.innerHTML = AUTH.users.map(u => `<li><span class="avatar sm">${esc((u.n || u.u).charAt(0).toUpperCase())}</span><b>${esc(u.n)}</b><span class="mute">${esc(u.u)} · ${u.role === 'admin' ? 'ผู้ดูแล' : 'ดูอย่างเดียว'}</span>${u.u !== S.sess.u ? `<button class="btn sm ghost" data-deluser="${esc(u.u)}">ลบ</button>` : ''}</li>`).join('');
}

// ---------- events (one listener for the whole app) ----------
root.addEventListener('click', e => {
  const cp = e.target.closest('[data-copy]'); if (cp) return copyText(cp.dataset.copy, cp);
  const op = e.target.closest('[data-open]'); if (op) return openFile(op.dataset.open);
  if (e.target.matches('input[type=checkbox]')) return;
  const cell = e.target.closest('td.ck'); if (cell) { $('input', cell)?.click(); return; }
  const g = e.target.closest('[data-go]'); if (g) return go(g.dataset.go);
  const co = e.target.closest('[data-co]'); if (co) return setCo(co.dataset.co);
  const br = e.target.closest('[data-brand]'); if (br) { S.brand = br.dataset.brand; return go('expired'); }
  const hl = e.target.closest('.hlist li[data-hnum]'); if (hl) { const c = D().certs.find(x => x.number === hl.dataset.hnum); if (c) details(c); else toast('ไม่พบใบนี้ในระบบแล้ว'); return; }
  const li = e.target.closest('.ulist li[data-key]'); if (li) { const c = D().certs.find(x => ckey(x) === li.dataset.key); if (c) details(c); return; }
  const rmf = e.target.closest('[data-rmfile]'); if (rmf) return askRemove([{ path: rmf.dataset.rmfile, md5: rmf.dataset.md5 }]);
  const rst = e.target.closest('[data-restore]'); if (rst) { const k = rst.dataset.restore; return setRemoved([{ ...S.removed.items[k], _key: k }], false).catch(fail); }
  const del = e.target.closest('[data-deluser]'); if (del) return delUser(del.dataset.deluser);
  const tr = e.target.closest('#view tbody tr[data-i]'); if (tr) { const c = S.list?.[+tr.dataset.i]; if (c) details(c); return; }
  const pg = e.target.closest('[data-page]');
  if (pg && !pg.disabled) {   // new page: table back to its first row, and into view if it was scrolled away
    S.page = +pg.dataset.page; drawTable();
    const t = $('#tbl'); $('.tw', t)?.scrollTo({ top: 0 });
    if (t && t.getBoundingClientRect().top < 0) t.scrollIntoView({ behavior: motion() ? 'smooth' : 'auto', block: 'start' });
    if (motion()) $('#tbl tbody')?.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 450, easing: 'cubic-bezier(.22,1,.36,1)' });
    return;
  }
  const id = e.target.closest('button')?.id;
  const picked = () => D().certs.filter(c => S.sel.has(ckey(c)));
  if (id === 'logout') return askLogout();
  if (id === 'bulkcancel') askCancel(picked(), true);
  else if (id === 'bulkverify') askVerify(picked());
  else if (id === 'bulkremove') askRemove(picked());
  else if (id === 'bulkrestore') askCancel(picked(), false);
  else if (id === 'selclear') { S.sel.clear(); refreshSel(); }
  else if (id === 'pccopy') pcCopy();
  else if (id === 'run') runNow().catch(fail);
  else if (id === 'mode') toggleMode();
  else if (id === 'me') meMenu();
  else if (id === 'chkup' || id === 'chkup3') checkUpdate(true);
  else if (id === 'more' || id === 'more2') moreSheet();
  else if (id === 'csv') exportCsv();
});
root.addEventListener('input', debounce(e => { if (e.target.id === 'hq') { S.hq = e.target.value; const b = $('#hbox'); if (b) b.innerHTML = historyList(); return; } if (e.target.id === 'q') { S.q = e.target.value; S.page = 0; drawTable(); } }, 220));
root.addEventListener('change', e => {
  if (e.target.id === 'ckall') { for (const c of pageRows()) e.target.checked ? S.sel.add(ckey(c)) : S.sel.delete(ckey(c)); return refreshSel(); }
  if (e.target.matches('td.ck input')) { const k = e.target.dataset.k; e.target.checked ? S.sel.add(k) : S.sel.delete(k); return refreshSel(); }
});
root.addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target, fd = new FormData(f);
  if (f.id === 'cfgf') {
    const next = { ...(S.cfg || {}), warn_days: +fd.get('warn_days') };
    try {
      if (!S.demo) { const cur = await S.gh.getText(S.sess.owner, S.sess.repo, 'config.json'); await S.gh.putText(S.sess.owner, S.sess.repo, 'config.json', JSON.stringify(next, null, 1) + '\n', cur?.sha, 'แก้ตั้งค่าจากหน้าโปรแกรม'); }
      S.cfg = next; enrich(); updateShell(false); toast('บันทึกแล้ว');
    } catch (err) { fail(err); }
  }
  if (f.id === 'userf') {
    const pw = String(fd.get('p')), prob = passwordProblem(pw); if (prob) return toast(prob);
    const role = fd.get('role'), rt = String(fd.get('rt') || '').trim();
    if (role === 'viewer' && !rt) return toast('ผู้ใช้ “ดูอย่างเดียว” ต้องใส่โทเคนอ่านอย่างเดียว');
    if (S.demo) return toast('โหมดตัวอย่าง: ไม่ได้บันทึกจริง');
    if (rt) { try { if (!(await new GH(rt).getText(S.sess.owner, S.sess.repo, 'config.json'))) throw 0; } catch { return toast('โทเคนนี้อ่าน repo ข้อมูลไม่ได้ ตรวจสิทธิ์อีกครั้ง'); } }
    const conn = role === 'viewer' ? { ...connOf(S.sess), token: rt } : connOf(S.sess);
    const u = await makeUser(conn, fd.get('u'), String(fd.get('n') || fd.get('u')), role, pw);
    AUTH = AUTH || await loadAuth(); AUTH.users = AUTH.users.filter(x => x.u !== u.u).concat(u);
    try { await saveAuth(AUTH, connOf(S.sess)); f.reset(); bindSettings(); toast('บันทึกผู้ใช้แล้ว (เครื่องอื่นเข้าได้ในราว 1 นาที)'); } catch (err) { fail(err); }
  }
});
async function delUser(u) {
  if (!confirm('ลบผู้ใช้ ' + u + ' ?')) return;
  AUTH = AUTH || await loadAuth(); AUTH.users = AUTH.users.filter(x => x.u !== u);
  try { await saveAuth(AUTH, connOf(S.sess)); bindSettings(); toast('ลบแล้ว (เครื่องอื่นมีผลในราว 1 นาที)'); } catch (e) { fail(e); }
}
function toggleMode() {
  const next = document.documentElement.dataset.mode === 'dark' ? 'light' : 'dark';
  if (!motion()) return applyMode(next);
  if (document.startViewTransition) {
    // the browser snapshots the old and new screens and cross-fades them on the GPU: no per-element repaint, no stutter
    document.documentElement.classList.add('vt-mode');
    const t = document.startViewTransition(() => applyMode(next));
    t.finished.finally(() => document.documentElement.classList.remove('vt-mode'));
    return;
  }
  document.documentElement.classList.add('theming'); setTimeout(() => document.documentElement.classList.remove('theming'), 1000);
  applyMode(next);
}
function askLogout() {
  openModal(`<h2>${icon('out')} ออกจากระบบ?</h2><p class="mute">ครั้งหน้าต้องใส่ชื่อผู้ใช้และรหัสผ่านใหม่</p>
    <div class="mrow"><button class="btn" data-close>ยกเลิก</button><button class="btn danger" data-act="out">${icon('out')}ออกจากระบบ</button></div>`,
    { acts: { out() { logout(); location.reload(); } } });
}
function meMenu() {
  openModal(`<div class="me"><span class="avatar lg">${esc((S.sess.name || S.sess.u).charAt(0).toUpperCase())}</span><div><b>${esc(S.sess.name)}</b><small class="mute">${esc(S.sess.u)} · ${canEdit() ? 'ผู้ดูแล' : 'ดูอย่างเดียว'}</small></div></div>
    <div class="mrow"><button class="btn" data-close>ปิด</button><button class="btn danger" data-act="out">${icon('out')}ออกจากระบบ</button></div>`,
    { acts: { out() { logout(); location.reload(); } } });
}
function moreSheet() { // phones: the whole menu + companies + version in a bottom sheet
  const n = counts();
  openModal(`<div class="sheet-h"><b>เมนู</b><button class="btn icon sm ghost" data-close aria-label="ปิด">✕</button></div>
    <div class="snav">${navItems().map(k => `<button data-go="${k}" class="${k === S.view ? 'on' : ''}">${icon(VIEWS[k].ic)}<span>${VIEWS[k].t}</span>${n[k] ? `<i class="badge ${k === 'expired' ? 'bad' : k === 'soon' ? 'warn' : ''}">${n[k]}</i>` : ''}</button>`).join('')}</div>
    <div class="sec">บริษัท</div>
    <div class="snav">${COS.map(([k, t]) => `<button data-co="${k}" class="${k === S.co ? 'on' : ''}"><span class="cdot c-${k || 'all'}"></span><span>${t}</span></button>`).join('')}</div>
    <div class="sheet-f"><div class="verbox"><div><b>v${VERSION}</b><small>อัปเดต ${BUILT ? esc(when(BUILT)) : '-'}</small></div><button class="btn sm ghost" id="chkup2">${icon('up')}<span>ตรวจสอบอัปเดต</span></button></div>
    <button class="btn ghost wide" data-act="out">${icon('out')}ออกจากระบบ (${esc(S.sess.name)})</button></div>`,
    { acts: { out() { logout(); location.reload(); } } }, 'sheet');
}

// ---------- update check: version.json is rewritten by bump.py on every release ----------
const newer = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
let upShown = '';
async function checkUpdate(manual) {
  let j;
  try { const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' }); if (!r.ok) throw 0; j = await r.json(); }
  catch { if (manual) toast('ตรวจสอบอัปเดตไม่สำเร็จ ลองใหม่อีกครั้ง'); return; }
  if (newer(j.version, VERSION)) {
    if (!manual && (upShown === j.version || sessionStorage.getItem('fx.later') === j.version || M)) return;
    upShown = j.version;
    openModal(`<div class="upd"><div class="updic">${icon('up')}</div><h2>มีเวอร์ชันใหม่</h2>
      <p class="vv"><span class="mute">v${VERSION}</span> ${icon('chev')} <b>v${esc(j.version)}</b></p>
      <p class="mute small">อัปเดตเมื่อ ${esc(when(j.updated))}</p>
      ${(j.notes || []).length ? `<ul class="notes">${j.notes.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}</div>
      <div class="mrow"><button class="btn" data-act="later">ภายหลัง</button><button class="btn pri" data-act="now">${icon('up')}อัปเดตเลย</button></div>`,
      { acts: { later() { sessionStorage.setItem('fx.later', j.version); closeModal(); }, now() { const u = new URL(location.href); u.searchParams.set('u', j.version); location.replace(u); } } });
  } else if (manual) toast(`เป็นเวอร์ชันล่าสุดแล้ว (v${VERSION})`);
}
setInterval(() => { if (S.sess && document.visibilityState === 'visible') checkUpdate(false); }, 10 * 6e4);
document.addEventListener('visibilitychange', () => { if (S.sess && document.visibilityState === 'visible') checkUpdate(false); });

// ---------- file viewer: the copy in the private repo (files/<path>) ----------
async function openFile(path) {
  const name = path.split('/').pop(), isPdf = /\.pdf$/i.test(name);
  const back = M && Mcur ? Mcur : null;   // เปิดไฟล์จากหน้ารายละเอียด → ปุ่ม "ย้อนกลับ" ไปหน้านั้น
  openModal(`<h2 class="fname">${icon('file')}<span>${esc(name)}</span></h2><div class="viewer"><div class="loading"><span class="dot spin"></span>กำลังเปิดไฟล์…</div></div><div class="mrow">${back ? `<button class="btn" data-act="back" style="margin-right:auto">${icon('back')}ย้อนกลับ</button>` : ''}<button class="btn" data-close>ปิด</button></div>`,
    back ? { acts: { back() { openModal(back.html, back.handlers, back.cls); } } } : {}, 'wide');
  try {
    if (S.demo) throw new Error('โหมดตัวอย่าง: ไม่มีไฟล์จริง');
    const bytes = await S.gh.getBytes(S.sess.owner, S.sess.repo, 'files/' + path);
    if (!bytes) throw new Error('ไม่พบไฟล์ (อาจถูกเอาออกจากโฟลเดอร์สำเนาแล้ว)');
    const type = isPdf ? 'application/pdf' : /\.png$/i.test(name) ? 'image/png' : 'image/jpeg';
    const url = URL.createObjectURL(new Blob([bytes], { type }));
    const v = $('.viewer', layer); if (!v) return;
    v.innerHTML = isPdf ? `<iframe src="${url}" title="${esc(name)}"></iframe>` : `<img src="${url}" alt="${esc(name)}">`;
    $('.mrow [data-close]', layer).insertAdjacentHTML('beforebegin', `<a class="btn" href="${url}" download="${esc(name)}">${icon('dl')}ดาวน์โหลด</a><a class="btn" href="${url}" target="_blank" rel="noopener">เปิดแท็บใหม่</a>`);
  } catch (err) { const v = $('.viewer', layer); if (v) v.innerHTML = `<div class="empty sm"><p>${esc(err.message)}</p></div>`; }
}

function exportCsv() {
  const head = ['สถานะ', 'เหลือ (วัน)', 'บริษัท', 'แบรนด์', 'ใบรับจดแจ้งเลขที่', 'ออกให้ ณ วันที่', 'ให้ใช้ได้จนถึงวันที่', 'ชื่อการค้าและชื่อเครื่องสำอาง (อังกฤษ)', 'ชื่อการค้าและชื่อเครื่องสำอาง (ไทย)', 'ชื่อผู้ผลิตต่างประเทศ', 'ที่ตั้งสถานที่ผลิต', 'ประเทศผู้ผลิต', 'ไฟล์', 'หมายเหตุ'];
  const q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  const rows = (S.list || visible()).map(c => [ST[c._s].t, c._left ?? '', COS.find(x => x[0] === c._co)?.[1] || '', c._b, c.number, c.issued_text || dL(c.issued), c.expiry_text || dL(c.expiry), c.name_en, c.name_th, c.manufacturer, c.site, c.country, c.files.map(f => f.path).join(' | '), (c.problems || []).join(' / ')]);
  download(new Blob(['\ufeff' + [head, ...rows].map(r => r.map(q).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }), `ใบรับจดแจ้ง-${VIEWS[S.view].t}-${today()}.csv`);
}

// Pop-up when the app opens and something has expired or is about to (once per session)
function alertPopup() {
  if (sessionStorage.getItem('fx.alerted')) return;
  const bad = D().certs.filter(c => c._s === 'expired' || c._s === 'soon').sort((a, b) => (a.expiry || '').localeCompare(b.expiry || ''));
  if (!bad.length) return;
  sessionStorage.setItem('fx.alerted', '1');
  const ne = bad.filter(c => c._s === 'expired').length;
  openModal(`<h2 class="${ne ? 'tbad' : 'twarn'}">${icon('bell')} ${ne ? `หมดอายุ ${ne} ใบ` : ''}${ne && bad.length - ne ? ' · ' : ''}${bad.length - ne ? `ใกล้หมดอายุ ${bad.length - ne} ใบ` : ''}</h2>
    <p class="mute small">กดที่แถวเพื่อดูรายละเอียด · ใบที่เลิกนำเข้าแล้ว ไปที่เมนู “หมดอายุแล้ว” ติ๊กเลือก แล้วกด “ยกเลิกการนำเข้า” ระบบจะไม่แจ้งเตือนอีก</p>
    <div class="ptbl">${table(bad.slice(0, 150), false)}</div>
    <div class="mrow sticky"><button class="btn" data-act="list">ไปที่รายการ</button><button class="btn pri" data-close>รับทราบ</button></div>`,
    { rows: bad, acts: { list() { closeModal(); go(ne ? 'expired' : 'soon'); } } }, 'wide');
}

// ---------- login / first-time setup ----------
function gate(html) { root.innerHTML = `<div class="gate"><div class="gcard glass mo-in"><div class="gbrand"><img src="icons/icon.svg" alt=""><h1>ใบรับจดแจ้ง อย.</h1><p>ตรวจวันหมดอายุใบรับจดแจ้งเครื่องสำอาง · 2NK</p></div>${html}</div><div class="gver">v${VERSION}${BUILT ? ` · อัปเดต ${esc(when(BUILT))}` : ''}</div></div>`; }
function showLogin(msg = '') {
  gate(`<form id="lf" class="form">
    <label>ชื่อผู้ใช้<input name="u" autocomplete="username" autocapitalize="none" required></label>
    <label>รหัสผ่าน<input name="p" type="password" autocomplete="current-password" required></label>
    <label class="chk"><input type="checkbox" name="r" checked> จำการเข้าสู่ระบบบนเครื่องนี้ 30 วัน</label>
    <div class="err">${esc(msg)}</div>
    <button class="btn pri wide" type="submit">เข้าสู่ระบบ</button></form>`);
  $('#lf').addEventListener('submit', async e => {
    e.preventDefault(); e.stopPropagation(); const fd = new FormData(e.target), b = $('button', e.target);
    b.disabled = true; b.textContent = 'กำลังตรวจสอบ…';
    try { S.sess = await login(await loadAuth(), fd.get('u'), fd.get('p'), !!fd.get('r')); await start(); }
    catch (err) { showLogin(err.message); }
  });
}
function showSetup(msg = '') {
  const g = guessPages();
  gate(`<h2 class="center">ตั้งค่าครั้งแรก</h2>
  <form id="sf" class="form">
    <label>เจ้าของ (GitHub user)<input name="owner" value="${esc(g.owner)}" autocapitalize="none" required></label>
    <div class="two"><label>repo ข้อมูล (private)<input name="repo" value="2nk-fda-expiry-data" autocapitalize="none" required></label>
    <label>repo โปรแกรม (repo นี้)<input name="app" value="${esc(g.repo || '2nk-fda-expiry')}" autocapitalize="none" required></label></div>
    <label>GitHub token (fine-grained)<input name="token" type="password" autocomplete="off" required><small>สิทธิ์: Contents = Read and write ทั้ง 2 repo · Actions = Read and write</small></label>
    <div class="two"><label>ชื่อผู้ใช้ผู้ดูแล<input name="u" autocapitalize="none" value="admin" required></label>
    <label>รหัสผ่าน<input name="p" type="password" autocomplete="new-password" required></label></div>
    <div class="err">${esc(msg)}</div>
    <button class="btn pri wide" type="submit">เชื่อมต่อและสร้างผู้ใช้</button></form>`);
  $('#sf').addEventListener('submit', async e => {
    e.preventDefault(); e.stopPropagation(); const fd = new FormData(e.target), b = $('button', e.target);
    const pw = String(fd.get('p')), prob = passwordProblem(pw); if (prob) return showSetup(prob);
    const conn = { token: String(fd.get('token')).trim(), owner: String(fd.get('owner')).trim(), repo: String(fd.get('repo')).trim(), appOwner: String(fd.get('owner')).trim(), appRepo: String(fd.get('app')).trim() };
    b.disabled = true; b.textContent = 'กำลังเชื่อมต่อ…';
    try {
      const gh = new GH(conn.token);
      await gh.repo(conn.owner, conn.repo); await gh.repo(conn.appOwner, conn.appRepo);
      const u = await makeUser(conn, fd.get('u'), String(fd.get('u')), 'admin', pw);
      await saveAuth({ v: 1, users: [u] }, conn);
      S.sess = await login({ users: [u] }, u.u, pw, true);
      toast('ตั้งค่าเรียบร้อย เครื่องอื่นเข้าสู่ระบบได้ในราว 1 นาที');
      await start();
    } catch (err) { showSetup(err.message); }
  });
}

async function start() {
  if (!S.demo) S.gh = new GH(S.sess.token);
  if (S.view === 'settings' && !canEdit()) S.view = 'home';
  const cached = ls.get('fx.cache');
  if (cached && !S.demo) { S.data = cached.data; S.cfg = cached.cfg; S.cancel = cached.cancel || { items: {} }; S.removed = cached.removed || { items: {} }; S.ver = cached.ver || { items: {}, history: [] }; }
  enrich(); shell(); updateShell(false);
  $('#view').innerHTML = cached || S.demo ? '' : '<div class="loading"><span class="dot spin"></span>กำลังโหลด…</div>';
  if (cached && !S.demo) drawView(true);
  try { await Promise.all([loadData(), loadRun()]); }
  catch (e) { if (/โทเคน/.test(e.message)) { logout(); return showLogin(e.message); } fail(e); }
  enrich(); updateShell(false);
  if (cached && !S.demo) drawView(false); else drawView(true);
  alertPopup();
  if (S.run && S.run.status !== 'completed') runNowPoll();
  if (S.vjob) vPoll();
  setTimeout(() => checkUpdate(false), 4000);
}

(async function boot() {
  const p = new URLSearchParams(location.search);
  if (p.has('u')) { p.delete('u'); history.replaceState(null, '', location.pathname + (p.toString() ? '?' + p : '')); }
  if (p.has('demo')) {
    const data = await (await fetch('./demo.json', { cache: 'no-store' })).json();
    S.demo = { data, today: p.get('today') || '' };
    try { const v = await (await fetch('./demo-verified.json', { cache: 'no-store' })).json(); S.ver = v; S.ver.items ||= {}; S.ver.history ||= []; } catch {}
    S.sess = { u: 'demo', name: 'ตัวอย่าง', role: 'admin' };
    return start();
  }
  S.sess = getSession();
  if (S.sess) return start();
  const auth = await loadAuth();
  auth.users.length ? showLogin() : showSetup();
})();
