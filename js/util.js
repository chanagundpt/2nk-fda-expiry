// Shared helpers: escaping, Thai dates, storage, base64, password-based encryption.
export const VERSION = '1.3.3';
export const BUILT = '2026-12-08T10:54:39Z';  // เวลาที่อัปเดตเวอร์ชันนี้ (bump.py เขียนให้)
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = s => String(s ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));

export const MS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const p2 = n => String(n).padStart(2, '0');
// "today" in Thai time, whatever the device's time zone is
export const today = () => { const t = new Date(Date.now() + 7 * 36e5); return t.getUTCFullYear() + '-' + p2(t.getUTCMonth() + 1) + '-' + p2(t.getUTCDate()); };
export const dayDiff = (a, b) => Math.round((Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / 864e5);
export const dL = s => { if (!s) return '-'; const [y, m, d] = s.split('-').map(Number); return d + ' ' + MS[m - 1] + ' ' + (y + 543); };
export const when = iso => { const d = new Date(iso); if (isNaN(d)) return ''; const t = new Date(d.getTime() + 7 * 36e5); return t.getUTCDate() + ' ' + MS[t.getUTCMonth()] + ' ' + (t.getUTCFullYear() + 543) + ' ' + p2(t.getUTCHours()) + ':' + p2(t.getUTCMinutes()) + ' น.'; };
export const ago = iso => { const m = Math.round((Date.now() - new Date(iso)) / 6e4); if (m < 1) return 'เมื่อสักครู่'; if (m < 60) return m + ' นาทีที่แล้ว'; const h = Math.round(m / 60); if (h < 24) return h + ' ชั่วโมงที่แล้ว'; return Math.round(h / 24) + ' วันที่แล้ว'; };

export function download(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}
export const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
export const ls = {
  get(k, d = null) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { } },
  del(k) { try { localStorage.removeItem(k); } catch { } },
};

// ---- bytes / base64 ----
export const bytesToB64 = bytes => { let s = ''; const b = new Uint8Array(bytes); for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); };
export const b64ToBytes = b64 => { const s = atob(b64.replace(/\s/g, '')); const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; };
export const utf8ToB64 = str => bytesToB64(new TextEncoder().encode(str));
export const b64ToUtf8 = b64 => new TextDecoder().decode(b64ToBytes(b64));

// ---- password-based encryption (PBKDF2 + AES-GCM), same scheme as 2nk-pettycash ----
const ITER = 310000;
async function keyFrom(password, salt, iter) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export async function encryptJSON(obj, password) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await keyFrom(password, salt, ITER);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(obj)));
  return { s: bytesToB64(salt), i: ITER, v: bytesToB64(iv), c: bytesToB64(ct) };
}
export async function decryptJSON(rec, password) {
  const key = await keyFrom(password, b64ToBytes(rec.s), rec.i);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64ToBytes(rec.v) }, key, b64ToBytes(rec.c)); // throws on wrong password
  return JSON.parse(new TextDecoder().decode(pt));
}
