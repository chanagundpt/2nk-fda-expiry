// Screens: first-time setup, login, the certificate list with alerts, settings.
import { VERSION, $, esc, today, dayDiff, dL, when, ago, download, debounce, ls } from './util.js?v=1.0.5';
import { loadAuth, getSession, login, logout, makeUser, saveAuth, connOf, guessPages, passwordProblem } from './auth.js?v=1.0.5';
import { GH, Conflict } from './github.js?v=1.0.5';

const root = $('#root'), layer = $('#layer');
const WF = 'check.yml';
const ST = {
  expired: { t: 'หมดอายุแล้ว', c: 'bad' }, soon: { t: 'ใกล้หมดอายุ', c: 'warn' }, ok: { t: 'ใช้ได้', c: 'good' },
  renewed: { t: 'ต่ออายุแล้ว', c: 'mute' }, unknown: { t: 'อ่านวันที่ไม่ได้', c: 'mute' }, cancelled: { t: 'ยกเลิกการนำเข้า', c: 'gray' },
};
const FILTERS = [['all', 'ทั้งหมด'], ['expired', 'หมดอายุ'], ['soon', 'ใกล้หมด'], ['ok', 'ใช้ได้'], ['renewed', 'ต่ออายุแล้ว'], ['review', 'ต้องตรวจสอบ'], ['cancelled', 'ยกเลิกการนำเข้า']];
const S = { sess: null, gh: null, data: null, cfg: null, run: null, q: '', f: ls.get('fx.f', 'all'), brand: '', sort: 'expiry', demo: null,
  cancel: { items: {} }, sel: new Set() };
const CANCEL_PATH = 'data/cancelled.json';
const ckey = c => c.number || c.files[0].path;   // same key as tools/scan.py

// ---------- small UI helpers ----------
let toastT;
function toast(msg, ms = 3500) {
  let el = $('#toast'); if (!el) { el = document.createElement('div'); el.id = 'toast'; el.className = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
  el.textContent = msg; el.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { el.hidden = true; }, ms);
}
const fail = e => { console.error(e); toast(e.message || String(e), 6000); };
let M = null;
function openModal(html, handlers = {}, cls = '') {
  layer.innerHTML = `<div class="ov" data-ov><div class="modal ${cls}" role="dialog" aria-modal="true">${html}</div></div>`;
  M = handlers;
}
function closeModal() { const m = M; M = null; layer.innerHTML = ''; m?.onClose?.(); }
layer.addEventListener('click', e => {
  const op = e.target.closest('[data-open]'); if (op) return openFile(op.dataset.open);
  const tr = e.target.closest('.ptbl tbody tr'); if (tr) { const c = M?.rows?.[+tr.dataset.i]; if (c) return details(c); }
  if (e.target.matches('[data-ov]') || e.target.closest('[data-close]')) return closeModal();
  const b = e.target.closest('[data-act]'); if (b && M?.acts?.[b.dataset.act]) M.acts[b.dataset.act](b, e);
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && M) closeModal(); });
const icon = n => ({
  copy: '<svg viewBox="0 0 24 24"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
  sync: '<svg viewBox="0 0 24 24"><path d="M20 11a8 8 0 0 0-14.9-3.9M4 4v4h4M4 13a8 8 0 0 0 14.9 3.9M20 20v-4h-4"/></svg>',
  gear: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  out: '<svg viewBox="0 0 24 24"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/></svg>',
  file: '<svg viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>',
  dl: '<svg viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/></svg>',
  bell: '<svg viewBox="0 0 24 24"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0"/></svg>',
  moon: '<svg viewBox="0 0 24 24"><path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z"/></svg>',
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>',
}[n] || '');

// ---------- theme ----------
function applyMode(m) { if (m === undefined) m = ls.get('fx.mode', 'dark'); else ls.set('fx.mode', m); document.documentElement.dataset.mode = m; }
applyMode();

// ---------- data ----------
const D = () => S.data || { certs: [], counts: {}, other_files: [] };
const warnDays = () => +(S.cfg?.warn_days ?? D().warn_days ?? 90);
const now = () => S.demo?.today || today();
// status is recomputed on the device so it is right even between checks
function statusOf(c) {
  if (S.cancel.items[ckey(c)]) return 'cancelled';
  if (c.status === 'renewed') return 'renewed';
  if (!c.expiry) return 'unknown';
  const left = dayDiff(c.expiry, now());
  if (left < 0) return c.renewed_by ? 'renewed' : 'expired';
  return left <= warnDays() ? 'soon' : 'ok';
}
const needsReview = c => c._s !== 'cancelled' && (!!(c.problems && c.problems.length) || !c.expiry);
function enrich() {
  for (const c of D().certs) { c._s = statusOf(c); c._left = c.expiry ? dayDiff(c.expiry, now()) : null; }
}
function counts() {
  const n = { all: 0, expired: 0, soon: 0, ok: 0, renewed: 0, unknown: 0, review: 0, cancelled: 0 };
  for (const c of D().certs) { if (c._s !== 'cancelled') n.all++; n[c._s]++; if (needsReview(c)) n.review++; }
  return n;
}
function visible() {
  const q = S.q.trim().toLowerCase();
  let list = D().certs.filter(c => (S.f === 'all' ? c._s !== 'cancelled' : S.f === 'review' ? needsReview(c) : c._s === S.f) && (!S.brand || c.brand === S.brand));
  if (q) list = list.filter(c => [c.number, c.name_en, c.name_th, c.manufacturer, c.site, c.brand, c.country, ...c.files.map(f => f.path)].join(' ').toLowerCase().includes(q));
  const k = S.sort;
  list.sort((a, b) => k === 'name' ? (a.name_en || '').localeCompare(b.name_en || '') : k === 'brand' ? (a.brand + a.name_en).localeCompare(b.brand + b.name_en) : (a.expiry || '9999').localeCompare(b.expiry || '9999'));
  return list;
}

async function loadData() {
  if (S.demo) { S.data = S.demo.data; enrich(); return; }
  const { owner, repo } = S.sess;
  const [certs, cfg, can] = await Promise.all([S.gh.getText(owner, repo, 'data/certs.json'), S.gh.getText(owner, repo, 'config.json'), S.gh.getText(owner, repo, CANCEL_PATH)]);
  S.data = certs ? JSON.parse(certs.text) : null;
  S.cancel = can ? JSON.parse(can.text) : { items: {} }; S.cancel.items ||= {};
  S.cfg = cfg ? JSON.parse(cfg.text) : {}; S.cfgSha = cfg?.sha;
  ls.set('fx.cache', { data: S.data, cfg: S.cfg, cancel: S.cancel });
  enrich();
}
async function loadRun() {
  if (S.demo) { S.run = { status: 'completed', conclusion: 'success', updated_at: new Date().toISOString() }; return; }
  try {
    const r = await S.gh.req('GET', `/repos/${S.sess.owner}/${S.sess.repo}/actions/workflows/${WF}/runs?per_page=1`);
    S.run = r.ok ? (await r.json()).workflow_runs?.[0] || null : null;
    const c = await S.gh.req('GET', `/repos/${S.sess.owner}/${S.sess.repo}/commits?path=files&per_page=1`);
    const last = c.ok ? (await c.json())[0] : null;
    S.pcAt = last ? last.commit.committer.date : null;
  } catch { S.run = null; }
}
let pollT;
async function runNow() {
  if (S.demo) return toast('โหมดตัวอย่าง: ไม่ได้สั่งตรวจจริง');
  const r = await S.gh.req('POST', `/repos/${S.sess.owner}/${S.sess.repo}/actions/workflows/${WF}/dispatches`, { ref: 'main' });
  if (r.status === 403 || r.status === 404) throw new Error('โทเคนยังไม่มีสิทธิ์ Actions (Read and write) ของ repo ข้อมูล');
  if (!r.ok) throw new Error('สั่งตรวจไม่สำเร็จ ' + r.status);
  toast('สั่งตรวจแล้ว ใช้เวลาราว 2–5 นาที หน้านี้จะอัปเดตเองเมื่อเสร็จ');
  S.run = { status: 'queued', updated_at: new Date().toISOString() }; render();
  clearInterval(pollT);
  let n = 0;
  pollT = setInterval(async () => {
    if (++n > 60) return clearInterval(pollT);
    await loadRun();
    if (S.run && S.run.status === 'completed') { clearInterval(pollT); await loadData().catch(fail); toast(S.run.conclusion === 'success' ? 'ตรวจเสร็จแล้ว' : 'การตรวจรอบนี้ไม่สำเร็จ ดูรายละเอียดได้ที่ลิงก์สถานะ'); }
    render();
  }, 15000);
}

// "ยกเลิกการนำเข้า": kept in data/cancelled.json of the data repo; the daily check skips these (no expiry check, no alerts)
async function setCancelled(certs, on) {
  if (!certs.length) return;
  const by = S.sess.name || S.sess.u, at = new Date().toISOString();
  const apply = items => { for (const c of certs) { const k = ckey(c); if (on) items[k] = { at, by, name: c.name_en || c.name_th || '', brand: c.brand || '' }; else delete items[k]; } };
  if (S.demo) { apply(S.cancel.items); }
  else {
    for (let i = 0; ; i++) {
      const cur = await S.gh.getText(S.sess.owner, S.sess.repo, CANCEL_PATH);
      const next = cur ? JSON.parse(cur.text) : { items: {} }; next.items ||= {};
      apply(next.items);
      try {
        await S.gh.putText(S.sess.owner, S.sess.repo, CANCEL_PATH, JSON.stringify(next, null, 1) + '\n', cur?.sha,
          (on ? 'ยกเลิกการนำเข้า ' : 'นำกลับมาตรวจ ') + certs.length + ' ใบ (' + by + ')');
        S.cancel = next; break;
      } catch (e) { if (!(e instanceof Conflict) || i >= 2) throw e; }
    }
    ls.set('fx.cache', { data: S.data, cfg: S.cfg, cancel: S.cancel });
  }
  S.sel.clear(); enrich(); render();
  toast(on ? `ย้าย ${certs.length} ใบไปหมวด “ยกเลิกการนำเข้า” แล้ว — ไม่ตรวจวันหมดอายุและไม่แจ้งเตือนอีก` : `นำกลับมาตรวจ ${certs.length} ใบแล้ว`);
}
function askCancel(certs, on) {
  if (!certs.length) return;
  const list = certs.slice(0, 8).map(c => `<li>${esc(c.name_en || c.name_th || c.files[0].path)} <span class="mute mono">${esc(c.number || '')}</span></li>`).join('') + (certs.length > 8 ? `<li class="mute">…และอีก ${certs.length - 8} ใบ</li>` : '');
  openModal(on
    ? `<h2>ยกเลิกการนำเข้า ${certs.length} ใบ?</h2><ul class="clist">${list}</ul><p class="mute">ใบเหล่านี้จะย้ายไปหมวด “ยกเลิกการนำเข้า” ระบบจะไม่ตรวจวันหมดอายุและไม่แจ้งเตือนอีก (กดนำกลับมาตรวจได้ทุกเมื่อ)</p>
       <div class="mrow"><button class="btn" data-close>ไม่ใช่</button><button class="btn danger" data-act="go">ยกเลิกการนำเข้า</button></div>`
    : `<h2>นำกลับมาตรวจ ${certs.length} ใบ?</h2><ul class="clist">${list}</ul><p class="mute">ระบบจะกลับมาตรวจวันหมดอายุและแจ้งเตือนใบเหล่านี้ตามปกติ</p>
       <div class="mrow"><button class="btn" data-close>ไม่ใช่</button><button class="btn pri" data-act="go">นำกลับมาตรวจ</button></div>`,
    { acts: { async go(b) { b.disabled = true; b.textContent = 'กำลังบันทึก…'; try { await setCancelled(certs, on); closeModal(); } catch (e) { b.disabled = false; b.textContent = 'ลองอีกครั้ง'; fail(e); } } } });
}

// ---------- rendering ----------
function pcLine() {
  if (S.demo) return '';
  if (!S.pcAt) return '<div class="pcl twarn">ยังไม่มีไฟล์จากคอม — ติดตั้งสคริปต์บนคอมออฟฟิศก่อน (README)</div>';
  const days = (Date.now() - new Date(S.pcAt)) / 864e5;
  const pend = D().pending ? `<div class="pcl twarn">ระบบยังอ่านไฟล์ไม่ครบ เหลืออีก ${D().pending} ไฟล์ — กำลังอ่านต่ออัตโนมัติ (ยังไม่แจ้งเตือนจนกว่าจะอ่านครบ)</div>` : '';
  return pend + `<div class="pcl ${days > 14 ? 'twarn' : 'mute'}">คอมส่งไฟล์ใหม่ล่าสุด ${esc(ago(S.pcAt))}${days > 14 ? ' — มีใบใหม่ใน Dropbox ให้กด “คัดลอกสำเนาจากคอม” บนคอมออฟฟิศ' : ''}</div>`;
}
function runLine() {
  const r = S.run;
  if (!r) return '<span class="mute">ยังไม่มีข้อมูลการตรวจ</span>';
  const link = r.html_url ? ` <a href="${r.html_url}" target="_blank" rel="noopener">รายละเอียด</a>` : '';
  if (r.status !== 'completed') return `<span class="dot spin"></span>กำลังตรวจ…${link}`;
  return `<span class="dot ${r.conclusion === 'success' ? 'g' : 'r'}"></span>ตรวจล่าสุด ${esc(ago(r.updated_at))} <span class="mute">(${esc(when(r.updated_at))})</span>${r.conclusion !== 'success' ? ' · <b class="tbad">ไม่สำเร็จ</b>' : ''}${link}`;
}
function chip(c) {
  const s = ST[c._s];
  let left = '';
  if (c._left != null && c._s !== 'renewed' && c._s !== 'cancelled') left = c._left < 0 ? `เกินมา ${-c._left} วัน` : c._left === 0 ? 'หมดอายุวันนี้' : `เหลือ ${c._left} วัน`;
  return `<span class="chip ${s.c}">${s.t}</span>${left ? `<span class="left ${s.c}">${left}</span>` : ''}`;
}
const fileLinks = c => c.files.map(f => `<button class="flink" data-open="${esc(f.path)}">${icon('file')}${esc(f.path.split('/').pop())}</button>`).join('');
const FIELDS6 = [
  ['ใบรับจดแจ้งเลขที่', c => `<b class="mono">${esc(c.number || '-')}</b>`],
  ['ออกให้ ณ วันที่', c => esc(c.issued_text || dL(c.issued))],
  ['ให้ใช้ได้จนถึงวันที่', c => `<b class="${ST[c._s].c === 'bad' ? 'tbad' : ST[c._s].c === 'warn' ? 'twarn' : ''}">${esc(c.expiry_text || dL(c.expiry))}</b>`],
  ['ชื่อการค้าและชื่อเครื่องสำอาง (อังกฤษ)', c => esc(c.name_en || '-')],
  ['ชื่อผู้ผลิตต่างประเทศ', c => esc(c.manufacturer || '-')],
  ['ที่ตั้งสถานที่ผลิต', c => esc(c.site || '-')],
];
function card(c) {
  const probs = (c.problems || []).filter(Boolean);
  return `<article class="cert s-${c._s}">
    <div class="ch">${chip(c)}<span class="brand">${esc(c.brand)}</span></div>
    <h3>${esc(c.name_en || c.name_th || c.files[0].path)}</h3>
    ${c.name_th ? `<div class="th">${esc(c.name_th)}</div>` : ''}
    <dl>${FIELDS6.map(([k, f]) => `<div><dt>${k}</dt><dd>${f(c)}</dd></div>`).join('')}</dl>
    ${S.cancel.items[ckey(c)] ? `<div class="note">ยกเลิกการนำเข้าเมื่อ ${esc(when(S.cancel.items[ckey(c)].at))} โดย ${esc(S.cancel.items[ckey(c)].by || '-')}</div>` : ''}
    ${c.renewed_by ? `<div class="note">มีใบใหม่แล้ว: <b class="mono">${esc(c.renewed_by)}</b></div>` : ''}
    ${probs.length ? `<div class="note warn">${probs.map(esc).join('<br>')}</div>` : ''}
    <div class="files">${fileLinks(c)}</div>
  </article>`;
}
// Excel-like list: one line per certificate, details in a pop-up on click
const COLS = [
  ['สถานะ', c => `${chip(c)}${needsReview(c) ? `<span class="pb" title="${esc((c.problems || []).join(' / ') || 'อ่านวันหมดอายุไม่ได้')}">⚠</span>` : ''}`, 'st'],
  ['แบรนด์', c => esc(c.brand), 'br'],
  ['ใบรับจดแจ้งเลขที่', c => `<span class="mono">${esc(c.number || '-')}</span>`, 'no'],
  ['ออกให้ ณ วันที่', c => esc(c.issued_text || dL(c.issued)), 'dt'],
  ['ให้ใช้ได้จนถึงวันที่', c => `<b class="${ST[c._s].c === 'bad' ? 'tbad' : ST[c._s].c === 'warn' ? 'twarn' : ''}">${esc(c.expiry_text || dL(c.expiry))}</b>`, 'dt'],
  ['ชื่อการค้าและชื่อเครื่องสำอาง (อังกฤษ)', c => esc(c.name_en || c.name_th || '-'), 'nm'],
  ['ชื่อผู้ผลิตต่างประเทศ', c => esc(c.manufacturer || '-'), 'mf'],
  ['ที่ตั้งสถานที่ผลิต', c => esc(c.site || '-'), 'si'],
];
const canEdit = () => S.sess?.role === 'admin';
function row(c, i, pick) {
  const k = ckey(c);
  return `<tr class="s-${c._s}${S.sel.has(k) ? ' on' : ''}" data-i="${i}">
    ${pick ? `<td class="ck"><input type="checkbox" data-k="${esc(k)}" ${S.sel.has(k) ? 'checked' : ''} aria-label="เลือก"></td>` : ''}
    ${COLS.map(([h, f, cl]) => `<td class="${cl}" title="${esc(String(f(c)).replace(/<[^>]+>/g, ''))}">${f(c)}</td>`).join('')}
    <td class="fl">${c.files.map(f => `<button class="ib" data-open="${esc(f.path)}" title="${esc(f.path)}">${icon('file')}</button>`).join('')}</td>
  </tr>`;
}
function table(list, pick = canEdit()) {
  if (!list.length) return '<div class="empty sm">ไม่มีรายการที่ตรงเงื่อนไข</div>';
  const keys = list.map(ckey), all = keys.length && keys.every(k => S.sel.has(k));
  return `<div class="tw"><table class="tbl">
    <thead><tr>${pick ? `<th class="ck"><input type="checkbox" id="ckall" ${all ? 'checked' : ''} aria-label="เลือกทั้งหมดที่แสดง" title="เลือกทั้งหมดที่แสดง"></th>` : ''}${COLS.map(([h, , cl]) => `<th class="${cl}">${h}</th>`).join('')}<th class="fl">ไฟล์</th></tr></thead>
    <tbody>${list.map((c, i) => row(c, i, pick)).join('')}</tbody></table></div>`;
}
function bulkBar() {
  const n = S.sel.size;
  if (!canEdit()) return '<div id="bulk"></div>';
  const inCancel = S.f === 'cancelled';
  return `<div id="bulk" class="bulk ${n ? 'on' : ''}">
    <span>${n ? `เลือกแล้ว <b>${n}</b> ใบ` : 'ติ๊กเลือกรายการ แล้วกดปุ่มเพื่อทำพร้อมกันทั้งหมด'}</span>
    ${n ? `<button class="btn sm" id="selclear">ล้างที่เลือก</button>` : ''}
    ${inCancel
      ? `<button class="btn sm pri" id="bulkrestore" ${n ? '' : 'disabled'}>นำกลับมาตรวจ${n ? ` (${n})` : ''}</button>`
      : `<button class="btn sm danger" id="bulkcancel" ${n ? '' : 'disabled'}>ยกเลิกการนำเข้า${n ? ` (${n})` : ''}</button>`}
  </div>`;
}
function refreshSel() {
  const b = $('#bulk'); if (b) b.outerHTML = bulkBar();
  const list = S.list || [], all = $('#ckall');
  if (all) all.checked = list.length > 0 && list.every(c => S.sel.has(ckey(c)));
  root.querySelectorAll('tbody tr').forEach(tr => {
    const on = !!list[+tr.dataset.i] && S.sel.has(ckey(list[+tr.dataset.i]));
    tr.classList.toggle('on', on); const cb = tr.querySelector('td.ck input'); if (cb) cb.checked = on;
  });
}
function details(c) {
  const on = !!S.cancel.items[ckey(c)];
  openModal(`<div class="plist">${card(c)}</div>
    <div class="mrow sticky">${canEdit() ? (on ? `<button class="btn pri" data-act="tog">นำกลับมาตรวจ</button>` : `<button class="btn danger" data-act="tog">ยกเลิกการนำเข้า</button>`) : ''}<button class="btn" data-close>ปิด</button></div>`,
    { acts: { tog() { closeModal(); askCancel([c], !on); } } }, 'wide');
}

function alertBox(n) {
  if (!n.expired && !n.soon) return '';
  const parts = [];
  if (n.expired) parts.push(`<button class="al bad" data-f="expired">${icon('bell')}<span><b>${n.expired}</b> ใบหมดอายุแล้ว</span></button>`);
  if (n.soon) parts.push(`<button class="al warn" data-f="soon">${icon('bell')}<span><b>${n.soon}</b> ใบจะหมดอายุภายใน ${warnDays()} วัน</span></button>`);
  return `<div class="alerts">${parts.join('')}</div>`;
}
function seg(n) {
  return `<div class="seg" role="tablist">${FILTERS.map(([k, t]) => `<button role="tab" data-f="${k}" aria-selected="${S.f === k}">${t}<i>${n[k] ?? 0}</i></button>`).join('')}<span class="glider"></span></div>`;
}
function render() {
  if (!S.sess) return;
  const n = counts(), list = visible();
  S.list = list;
  const brands = [...new Set(D().certs.map(c => c.brand).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const other = D().other_files || [];
  const admin = S.sess.role === 'admin';
  const tw = $('.tw'), twX = tw?.scrollLeft || 0, twY = tw?.scrollTop || 0;
  const scrollY = window.scrollY, focus = document.activeElement?.id, selS = document.activeElement?.selectionStart;
  root.innerHTML = `<div class="app">
  <header class="top">
    <div class="brandmark"><img src="icons/icon.svg" alt=""><div><h1>ใบรับจดแจ้ง อย.</h1><div class="run">${runLine()}</div>${pcLine()}</div></div>
    <div class="acts">
      <button class="btn pri" id="pccopy" ${S.pcWait ? 'disabled' : ''} title="ใช้ได้บนคอมออฟฟิศที่ติดตั้งสคริปต์">${icon('copy')}<span>${S.pcWait ? 'รอคอมส่งไฟล์…' : 'คัดลอกสำเนาจากคอม'}</span></button>
      <button class="btn icon" id="run" ${S.run && S.run.status !== 'completed' ? 'disabled' : ''} title="อ่านไฟล์ที่ส่งมาแล้วซ้ำ (ตรวจตอนนี้)">${icon('sync')}</button>
      <button class="btn icon" id="mode" title="สลับโหมดสว่าง/มืด">${icon('moon')}</button>
      ${admin ? `<button class="btn icon" id="settings" title="ตั้งค่า">${icon('gear')}</button>` : ''}
      <button class="btn icon" id="logout" title="ออกจากระบบ (${esc(S.sess.name)})">${icon('out')}</button>
    </div>
  </header>
  ${S.demo ? '<div class="demo">โหมดตัวอย่าง — ข้อมูลจากไฟล์ตัวอย่าง 5 ใบ' + (S.demo.today ? `, สมมติวันนี้ = ${dL(S.demo.today)}` : '') + '</div>' : ''}
  ${!S.data ? `<div class="empty"><h2>ยังไม่มีผลตรวจ</h2><p>ติดตั้งสคริปต์บนคอมออฟฟิศ (ดู README ของ repo ข้อมูล) ระบบจะอ่านเองเมื่อคอมส่งไฟล์ขึ้นมา</p></div>` : `
  ${alertBox(n)}
  <section class="kpis">
    <div class="kpi"><span>ใบรับจดแจ้งทั้งหมด</span><b>${n.all}</b></div>
    <div class="kpi bad"><span>หมดอายุแล้ว</span><b>${n.expired}</b></div>
    <div class="kpi warn"><span>ใกล้หมด (≤ ${warnDays()} วัน)</span><b>${n.soon}</b></div>
    <div class="kpi good"><span>ใช้ได้</span><b>${n.ok}</b></div>
  </section>
  <section class="tools">
    ${seg(n)}
    <div class="row">
      <label class="search">${icon('search')}<input id="q" type="search" placeholder="ค้นหา ชื่อสินค้า / เลขที่ / ผู้ผลิต" value="${esc(S.q)}"></label>
      <select id="brand" aria-label="แบรนด์"><option value="">ทุกแบรนด์ (${brands.length})</option>${brands.map(b => `<option ${b === S.brand ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select>
      <select id="sort" aria-label="เรียง"><option value="expiry" ${S.sort === 'expiry' ? 'selected' : ''}>เรียง: หมดอายุก่อน</option><option value="name" ${S.sort === 'name' ? 'selected' : ''}>เรียง: ชื่อสินค้า</option><option value="brand" ${S.sort === 'brand' ? 'selected' : ''}>เรียง: แบรนด์</option></select>
      <button class="btn" id="csv">${icon('dl')}<span>Excel</span></button>
    </div>
  </section>
  <div class="count mute">แสดง ${list.length} ใบ${S.f === 'all' && n.cancelled ? ` · ไม่รวมที่ยกเลิกการนำเข้า ${n.cancelled} ใบ` : ''} · กดที่แถวเพื่อดูรายละเอียด</div>
  ${bulkBar()}
  <section class="grid">${table(list)}</section>
  ${other.length ? `<details class="other"><summary>ไฟล์อื่นในโฟลเดอร์ที่ไม่ใช่ใบรับจดแจ้ง (${other.length})</summary><ul>${other.map(f => `<li><button class="flink" data-open="${esc(f.path)}">${icon('file')}${esc(f.path)}</button>${f.problems?.length ? ` <span class="mute">— ${esc(f.problems.join(', '))}</span>` : ''}</li>`).join('')}</ul><p class="mute">ถ้ามีใบรับจดแจ้งหลุดมาอยู่ในนี้ แปลว่าอ่านไฟล์ไม่ได้ ให้แจ้งแก้ไขได้</p></details>` : ''}`}
  <footer class="mute">v${VERSION} · ${esc(S.sess.name)}${S.sess.role === 'admin' ? ' (ผู้ดูแล)' : ''}</footer>
</div>`;
  window.scrollTo(0, scrollY);
  const tw2 = $('.tw'); if (tw2) { tw2.scrollLeft = twX; tw2.scrollTop = twY; }
  if (focus) { const el = document.getElementById(focus); if (el) { el.focus(); if (selS != null && el.setSelectionRange) try { el.setSelectionRange(selS, selS); } catch { } } }
  glide(false);
}
// sliding highlight under the selected filter (moves from the old one to the new one)
let lastGlide = null;
function glide(animate) {
  const s = $('.seg'), g = s && $('.glider', s), b = s && $('[aria-selected="true"]', s);
  if (!g || !b) return;
  const to = { x: b.offsetLeft, w: b.offsetWidth, h: b.offsetHeight, y: b.offsetTop };
  if (animate && lastGlide) { g.style.transition = 'none'; g.style.transform = `translate(${lastGlide.x}px,${lastGlide.y}px)`; g.style.width = lastGlide.w + 'px'; g.offsetWidth; g.style.transition = ''; }
  g.style.transform = `translate(${to.x}px,${to.y}px)`; g.style.width = to.w + 'px'; g.style.height = to.h + 'px';
  lastGlide = to;
}

// File viewer: the copy in the private repo (files/<path>), fetched with the user's token
async function openFile(path) {
  const name = path.split('/').pop(), isPdf = /\.pdf$/i.test(name);
  openModal(`<h2 style="word-break:break-all">${esc(name)}</h2><div class="viewer"><div class="loading"><span class="dot spin"></span>กำลังเปิดไฟล์…</div></div><div class="mrow"><button class="btn" data-close>ปิด</button></div>`, {}, 'wide');
  try {
    if (S.demo) throw new Error('โหมดตัวอย่าง: ไม่มีไฟล์จริง');
    const bytes = await S.gh.getBytes(S.sess.owner, S.sess.repo, 'files/' + path);
    if (!bytes) throw new Error('ไม่พบไฟล์ (อาจถูกเอาออกจากโฟลเดอร์สำเนาแล้ว)');
    const type = isPdf ? 'application/pdf' : /\.png$/i.test(name) ? 'image/png' : 'image/jpeg';
    const url = URL.createObjectURL(new Blob([bytes], { type }));
    const v = $('.viewer', layer); if (!v) return;
    v.innerHTML = isPdf ? `<iframe src="${url}" title="${esc(name)}"></iframe>` : `<img src="${url}" alt="${esc(name)}">`;
    $('.mrow', layer).insertAdjacentHTML('afterbegin', `<a class="btn" href="${url}" download="${esc(name)}">${icon('dl')}ดาวน์โหลด</a><a class="btn" href="${url}" target="_blank" rel="noopener">เปิดแท็บใหม่</a>`);
  } catch (err) { const v = $('.viewer', layer); if (v) v.innerHTML = `<div class="empty sm">${esc(err.message)}</div>`; }
}

root.addEventListener('click', e => {
  const op = e.target.closest('[data-open]'); if (op) return openFile(op.dataset.open);
  if (e.target.matches('input[type=checkbox]')) return;
  const cell = e.target.closest('td.ck'); if (cell) { $('input', cell)?.click(); return; }
  const f = e.target.closest('[data-f]');
  if (f) { if (S.f !== f.dataset.f) S.sel.clear(); S.f = f.dataset.f; ls.set('fx.f', S.f); render(); glide(true); if (f.classList.contains('al')) $('.grid')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
  const id = e.target.closest('button')?.id;
  const tr = !id && e.target.closest('tbody tr');
  if (tr) { const c = S.list?.[+tr.dataset.i]; if (c) details(c); return; }
  const picked = () => D().certs.filter(c => S.sel.has(ckey(c)));
  if (id === 'bulkcancel') askCancel(picked(), true);
  else if (id === 'bulkrestore') askCancel(picked(), false);
  else if (id === 'selclear') { S.sel.clear(); render(); }
  else if (id === 'pccopy') pcCopy();
  else if (id === 'run') runNow().catch(fail);
  else if (id === 'mode') applyMode(document.documentElement.dataset.mode === 'light' ? 'dark' : 'light');
  else if (id === 'logout') { logout(); location.reload(); }
  else if (id === 'settings') settings();
  else if (id === 'csv') exportCsv();
});
root.addEventListener('input', debounce(e => { if (e.target.id === 'q') { S.q = e.target.value; render(); } }, 200));
root.addEventListener('change', e => {
  if (e.target.id === 'ckall') { for (const c of S.list || []) e.target.checked ? S.sel.add(ckey(c)) : S.sel.delete(ckey(c)); return refreshSel(); }
  if (e.target.matches('td.ck input')) { const k = e.target.dataset.k; e.target.checked ? S.sel.add(k) : S.sel.delete(k); return refreshSel(); }
  if (e.target.id === 'brand') { S.brand = e.target.value; S.sel.clear(); render(); }
  if (e.target.id === 'sort') { S.sort = e.target.value; render(); }
});
window.addEventListener('resize', debounce(() => glide(false), 100));

function exportCsv() {
  const head = ['สถานะ', 'เหลือ (วัน)', 'แบรนด์', 'ใบรับจดแจ้งเลขที่', 'ออกให้ ณ วันที่', 'ให้ใช้ได้จนถึงวันที่', 'ชื่อการค้าและชื่อเครื่องสำอาง (อังกฤษ)', 'ชื่อการค้าและชื่อเครื่องสำอาง (ไทย)', 'ชื่อผู้ผลิตต่างประเทศ', 'ที่ตั้งสถานที่ผลิต', 'ประเทศผู้ผลิต', 'ไฟล์', 'หมายเหตุ'];
  const q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  const rows = visible().map(c => [ST[c._s].t, c._left ?? '', c.brand, c.number, c.issued_text || dL(c.issued), c.expiry_text || dL(c.expiry), c.name_en, c.name_th, c.manufacturer, c.site, c.country, c.files.map(f => f.path).join(' | '), (c.problems || []).join(' / ')]);
  download(new Blob(['﻿' + [head, ...rows].map(r => r.map(q).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }), `ใบรับจดแจ้ง-${today()}.csv`);
}

// Pop-up on opening the app when something has expired or is about to (once per session)
function alertPopup() {
  if (sessionStorage.getItem('fx.alerted')) return;
  const bad = D().certs.filter(c => c._s === 'expired' || c._s === 'soon').sort((a, b) => (a.expiry || '').localeCompare(b.expiry || ''));
  if (!bad.length) return;
  sessionStorage.setItem('fx.alerted', '1');
  const ne = bad.filter(c => c._s === 'expired').length;
  openModal(`<h2 class="${ne ? 'tbad' : 'twarn'}">${icon('bell')} ${ne ? `พบใบรับจดแจ้งหมดอายุ ${ne} ใบ` : ''}${ne && bad.length - ne ? ' · ' : ''}${bad.length - ne ? `ใกล้หมดอายุ ${bad.length - ne} ใบ` : ''}</h2>
    <div class="ptbl">${table(bad, false)}</div>
    <p class="mute" style="font-size:13.5px">ใบที่เลิกนำเข้าแล้ว: ติ๊กเลือกในรายการ แล้วกด “ยกเลิกการนำเข้า” ระบบจะไม่แจ้งเตือนอีก</p>
    <div class="mrow sticky"><button class="btn pri" data-close>รับทราบ</button></div>`, { rows: bad }, 'wide');
}

// ---------- settings (admin) ----------
async function settings() {
  const cfg = { warn_days: 90, ...(S.cfg || {}) };
  const auth = await loadAuth();
  const draw = () => `<h2>ตั้งค่า</h2>
  <form id="cfgf" class="form">
    <label>เตือนล่วงหน้ากี่วันก่อนหมดอายุ<input name="warn_days" type="number" min="1" max="730" value="${esc(cfg.warn_days)}" required></label>
    <p class="mute" style="margin:0;font-size:13.5px">ไฟล์มาจากคอมออฟฟิศ: กดปุ่ม “คัดลอกสำเนาจากคอม” บนคอมออฟฟิศ → คัดลอกจากโฟลเดอร์ Dropbox ในเครื่อง (อ่านอย่างเดียว) ไป D:\\สำเนาใบรับจดแจ้ง แล้วส่งสำเนาขึ้นระบบ (ไม่กด = ไม่คัดลอก) · เปลี่ยนโฟลเดอร์ได้ด้วยการรัน install.bat ใหม่</p>
    <div class="mrow"><button class="btn pri" type="submit">บันทึกการตั้งค่า</button></div>
  </form>
  <h3>ผู้ใช้</h3>
  <ul class="users">${auth.users.map(u => `<li><b>${esc(u.n)}</b> <span class="mute">${esc(u.u)} · ${u.role === 'admin' ? 'ผู้ดูแล' : 'ดูอย่างเดียว'}</span>${u.u !== S.sess.u ? `<button class="btn sm" data-act="deluser" data-u="${esc(u.u)}">ลบ</button>` : ''}</li>`).join('')}</ul>
  <form id="userf" class="form two">
    <label>ชื่อผู้ใช้<input name="u" autocapitalize="none" required></label>
    <label>ชื่อที่แสดง<input name="n"></label>
    <label>รหัสผ่าน<input name="p" type="password" autocomplete="new-password" required></label>
    <label>สิทธิ์<select name="role"><option value="viewer">ดูอย่างเดียว</option><option value="admin">ผู้ดูแล</option></select></label>
    <div class="mrow"><button class="btn" type="submit">เพิ่ม/เปลี่ยนรหัสผ่านผู้ใช้</button></div>
  </form>
  <div class="mrow"><button class="btn" data-close>ปิด</button></div>`;
  openModal(draw(), {
    acts: {
      async deluser(b) {
        if (!confirm('ลบผู้ใช้ ' + b.dataset.u + ' ?')) return;
        auth.users = auth.users.filter(x => x.u !== b.dataset.u);
        try { await saveAuth(auth, connOf(S.sess)); toast('ลบแล้ว (เครื่องอื่นมีผลในราว 1 นาที)'); closeModal(); } catch (e) { fail(e); }
      },
    },
  }, 'wide');
  $('#cfgf', layer).addEventListener('submit', async e => {
    e.preventDefault(); const fd = new FormData(e.target);
    const next = { ...cfg, warn_days: +fd.get('warn_days') };
    try {
      if (S.demo) { S.cfg = next; } else {
        const cur = await S.gh.getText(S.sess.owner, S.sess.repo, 'config.json');
        await S.gh.putText(S.sess.owner, S.sess.repo, 'config.json', JSON.stringify(next, null, 1) + '\n', cur?.sha, 'แก้ตั้งค่าจากหน้าโปรแกรม');
        S.cfg = next;
      }
      enrich(); closeModal(); render(); toast('บันทึกแล้ว');
    } catch (err) { fail(err); }
  });
  $('#userf', layer).addEventListener('submit', async e => {
    e.preventDefault(); const fd = new FormData(e.target);
    const pw = String(fd.get('p')), prob = passwordProblem(pw); if (prob) return toast(prob);
    const u = await makeUser(connOf(S.sess), fd.get('u'), String(fd.get('n') || fd.get('u')), fd.get('role'), pw);
    auth.users = auth.users.filter(x => x.u !== u.u).concat(u);
    try { await saveAuth(auth, connOf(S.sess)); toast('บันทึกผู้ใช้แล้ว (เครื่องอื่นเข้าได้ในราว 1 นาที)'); closeModal(); } catch (err) { fail(err); }
  });
}

// ---------- login / first-time setup ----------
function gate(html) { root.innerHTML = `<div class="gate"><div class="gcard"><div class="gbrand"><img src="icons/icon.svg" alt=""><h1>ใบรับจดแจ้ง อย.</h1><p>ตรวจวันหมดอายุใบรับจดแจ้งเครื่องสำอาง</p></div>${html}</div><div class="ver">v${VERSION}</div></div>`; }
function showLogin(msg = '') {
  gate(`<form id="lf" class="form">
    <label>ชื่อผู้ใช้<input name="u" autocomplete="username" autocapitalize="none" required></label>
    <label>รหัสผ่าน<input name="p" type="password" autocomplete="current-password" required></label>
    <label class="chk"><input type="checkbox" name="r" checked> จำการเข้าสู่ระบบบนเครื่องนี้ 30 วัน</label>
    <div class="err">${esc(msg)}</div>
    <button class="btn pri wide" type="submit">เข้าสู่ระบบ</button></form>`);
  $('#lf').addEventListener('submit', async e => {
    e.preventDefault(); const fd = new FormData(e.target), b = $('button', e.target);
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
    <label>GitHub token (fine-grained)<input name="token" type="password" autocomplete="off" required><small>สิทธิ์: Contents = Read and write ทั้ง 2 repo · Actions = Read and write ที่ repo ข้อมูล (ดู README)</small></label>
    <div class="two"><label>ชื่อผู้ใช้ผู้ดูแล<input name="u" autocapitalize="none" value="admin" required></label>
    <label>รหัสผ่าน<input name="p" type="password" autocomplete="new-password" required></label></div>
    <div class="err">${esc(msg)}</div>
    <button class="btn pri wide" type="submit">เชื่อมต่อและสร้างผู้ใช้</button></form>`);
  $('#sf').addEventListener('submit', async e => {
    e.preventDefault(); const fd = new FormData(e.target), b = $('button', e.target);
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
  root.innerHTML = '<div class="loading"><span class="dot spin"></span>กำลังโหลด…</div>';
  const cached = ls.get('fx.cache');
  if (cached && !S.demo) { S.data = cached.data; S.cfg = cached.cfg; S.cancel = cached.cancel || { items: {} }; enrich(); render(); }
  try { await Promise.all([loadData(), loadRun()]); }
  catch (e) { if (/โทเคน/.test(e.message)) { logout(); return showLogin(e.message); } fail(e); }
  render(); alertPopup();
  if (S.run && S.run.status !== 'completed') runNowPoll();
}
// "คัดลอกสำเนาจากคอม": opens the twonk-fda-sync: command that install.bat registered on the office PC.
// The page cannot run anything itself; the browser asks once whether to open it. Then wait for the PC's upload
// and for the check that follows it, and reload.
function pcCopy() {
  if (S.demo) return toast('โหมดตัวอย่าง: ไม่ได้สั่งคอมจริง');
  if (!/Windows/i.test(navigator.userAgent)) {
    return openModal(`<h2>ใช้ได้บนคอมออฟฟิศ</h2><p>ปุ่มนี้สั่งคอมออฟฟิศ (ที่ติดตั้งสคริปต์ไว้) ให้คัดลอกสำเนาจากโฟลเดอร์ Dropbox ในเครื่องแล้วส่งขึ้นระบบ — กดจากมือถือไม่ได้</p><p class="mute">เปิดหน้าเว็บนี้บนคอมออฟฟิศแล้วกดปุ่มเดียวกัน</p><div class="mrow"><button class="btn pri" data-close>ตกลง</button></div>`);
  }
  const a = document.createElement('a'); a.href = 'twonk-fda-sync:run'; document.body.appendChild(a); a.click(); a.remove();
  toast('ถ้าเบราว์เซอร์ถาม ให้กด “เปิด” (ติ๊ก “อนุญาตเสมอ” ได้) · มีหน้าต่างคัดลอกขึ้นมาสักครู่', 7000);
  const t0 = Date.now(), before = S.pcAt;
  S.pcWait = true; render();
  clearInterval(pollT);
  pollT = setInterval(async () => {
    await loadRun();
    const got = S.pcAt && S.pcAt !== before;
    const checked = got && S.run && S.run.status === 'completed' && new Date(S.run.created_at) >= new Date(S.pcAt);
    if (checked) { clearInterval(pollT); S.pcWait = false; await loadData().catch(fail); toast('ได้ไฟล์ใหม่จากคอมและตรวจเสร็จแล้ว'); }
    else if (Date.now() - t0 > 4 * 6e4) { clearInterval(pollT); S.pcWait = false; toast(got ? 'คอมส่งไฟล์แล้ว ระบบยังตรวจอยู่ หน้านี้จะอัปเดตเมื่อเสร็จ' : 'ยังไม่มีไฟล์ใหม่จากคอม — ไม่มีไฟล์เปลี่ยนใน Dropbox หรือยังไม่ได้กด “เปิด” ในเบราว์เซอร์', 8000); if (got) runNowPoll(); }
    render();
  }, 10000);
}
function runNowPoll() { clearInterval(pollT); pollT = setInterval(async () => { await loadRun(); if (S.run?.status === 'completed') { clearInterval(pollT); await loadData().catch(fail); } render(); }, 20000); }

(async function boot() {
  const p = new URLSearchParams(location.search);
  if (p.has('demo')) {
    const data = await (await fetch('./demo.json', { cache: 'no-store' })).json();
    S.demo = { data, today: p.get('today') || '' };
    S.sess = { u: 'demo', name: 'ตัวอย่าง', role: 'admin' };
    return start();
  }
  S.sess = getSession();
  if (S.sess) return start();
  const auth = await loadAuth();
  auth.users.length ? showLogin() : showSetup();
})();
