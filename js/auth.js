// Login with username + password (same approach as 2nk-pettycash).
// Each user entry in the public auth.json holds the connection (GitHub token + repo names) encrypted with that
// user's password, so no readable token is ever published. Wrong password = decryption fails = no access.
import { encryptJSON, decryptJSON, ls } from './util.js?v=1.0.4';
import { GH } from './github.js?v=1.0.4';

const K_SESS = 'fx.session', K_AUTH = 'fx.auth';
export const normUser = u => String(u || '').trim().toLowerCase();

export async function loadAuth() {
  let remote = null;
  try { const r = await fetch('./auth.json', { cache: 'no-store' }); if (r.ok) remote = await r.json(); } catch { }
  const local = ls.get(K_AUTH);
  const users = [...(remote?.users || [])];
  (local?.users || []).forEach(u => { if (!users.some(x => x.u === u.u)) users.push(u); });
  return { v: 1, users };
}

export function getSession() {
  try {
    const raw = sessionStorage.getItem(K_SESS) || localStorage.getItem(K_SESS);
    if (!raw) return null;
    const s = JSON.parse(raw);
    if (s.exp && s.exp < Date.now()) { logout(); return null; }
    return s;
  } catch { return null; }
}
function setSession(sess, remember) {
  const raw = JSON.stringify({ ...sess, exp: remember ? Date.now() + 30 * 864e5 : 0 });
  try { sessionStorage.setItem(K_SESS, raw); if (remember) localStorage.setItem(K_SESS, raw); else localStorage.removeItem(K_SESS); } catch { }
}
export function logout() { try { sessionStorage.removeItem(K_SESS); localStorage.removeItem(K_SESS); } catch { } }

export async function login(cfg, username, password, remember) {
  const u = cfg.users.find(x => x.u === normUser(username));
  if (!u) throw new Error('ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
  let conn;
  try { conn = await decryptJSON(u.enc, password); } catch { throw new Error('ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง'); }
  const sess = { u: u.u, name: u.n, role: u.role, ...conn };
  setSession(sess, remember);
  return sess;
}

// conn = {token, owner, repo, appOwner, appRepo}
export async function makeUser(conn, username, name, role, password) {
  return { u: normUser(username), n: name || username, role, enc: await encryptJSON(conn, password) };
}

// Publish the user list as auth.json in the app repo, so every device can log in. Also kept on this device.
export async function saveAuth(cfg, conn) {
  ls.set(K_AUTH, cfg);
  const gh = new GH(conn.token);
  const cur = await gh.getText(conn.appOwner, conn.appRepo, 'auth.json');
  await gh.putText(conn.appOwner, conn.appRepo, 'auth.json', JSON.stringify(cfg, null, 1) + '\n', cur?.sha, 'อัปเดตรายชื่อผู้ใช้');
}

export const connOf = s => ({ token: s.token, owner: s.owner, repo: s.repo, appOwner: s.appOwner, appRepo: s.appRepo });
// https://<owner>.github.io/<repo>/
export function guessPages() {
  const m = location.hostname.match(/^([^.]+)\.github\.io$/);
  return m ? { owner: m[1], repo: location.pathname.split('/').filter(Boolean)[0] || m[1] + '.github.io' } : { owner: '', repo: '' };
}
export function passwordProblem(pw) {
  if (pw.length < 8) return 'รหัสผ่านต้องยาวอย่างน้อย 8 ตัวอักษร';
  if (!/[a-zA-Zก-๙]/.test(pw) || !/\d/.test(pw)) return 'รหัสผ่านต้องมีทั้งตัวอักษรและตัวเลข';
  return '';
}
