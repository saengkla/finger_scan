/* ฟังก์ชันกลางที่ใช้ทุกหน้า */
const Auth = {
  get token() { return localStorage.getItem('token'); },
  save(token, user) { localStorage.setItem('token', token); localStorage.setItem('user', JSON.stringify(user)); },
  get user() { try { return JSON.parse(localStorage.getItem('user')); } catch { return null; } },
  clear() { localStorage.removeItem('token'); localStorage.removeItem('user'); },
};

function requireAuth() {
  if (!Auth.token) { location.replace('/login.html'); return false; }
  return true;
}

let lastApiAt = Date.now();
async function api(path, { method = 'GET', body, raw = false } = {}) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (Auth.token) headers.Authorization = 'Bearer ' + Auth.token;
  const res = await fetch('/api' + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const renewed = res.headers.get('X-Access-Token'); // token ที่ต่ออายุจากเซิร์ฟเวอร์ (idle timeout แบบ sliding)
  if (renewed && Auth.token) localStorage.setItem('token', renewed);
  lastApiAt = Date.now();
  if (res.status === 401 && !path.startsWith('/auth/')) {
    const j = await res.clone().json().catch(() => ({}));
    Auth.clear(); location.replace('/login.html?reason=' + (j.code === 'IDLE' ? 'idle' : 'expired')); throw new Error('เซสชันหมดอายุ');
  }
  if (raw) return res;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || 'เกิดข้อผิดพลาด');
  return data;
}

const qs = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== '' && v != null)).toString();
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad2 = (n) => String(n).padStart(2, '0');
const nf = (n) => Number(n || 0).toLocaleString('th-TH');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };

const MONTHS_L = ['มกราคม','กุมภาพันธ์','มีนาคม','เมษายน','พฤษภาคม','มิถุนายน','กรกฎาคม','สิงหาคม','กันยายน','ตุลาคม','พฤศจิกายน','ธันวาคม'];
const MONTHS_S = ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'];
const DAYS = ['อาทิตย์','จันทร์','อังคาร','พุธ','พฤหัสบดี','ศุกร์','เสาร์'];

function thaiDate(s, long = false) {
  if (!s) return '-';
  const [y, m, d] = s.slice(0, 10).split('-').map(Number);
  return `${d} ${(long ? MONTHS_L : MONTHS_S)[m - 1]} ${y + 543}`;
}
function thaiDow(s) { const [y, m, d] = s.split('-').map(Number); return DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]; }
function periodTitle(type, value) {
  if (type === 'day') return 'ประจำวันที่ ' + thaiDate(value, true);
  if (type === 'month') { const [y, m] = value.split('-').map(Number); return `ประจำเดือน${MONTHS_L[m - 1]} ${y + 543}`; }
  if (type === 'range') {
    const [a, b] = value.split('_');
    return a === b ? 'ประจำวันที่ ' + thaiDate(a, true) : `ระหว่างวันที่ ${thaiDate(a, true)} ถึง ${thaiDate(b, true)}`;
  }
  return `ประจำปี ${Number(value) + 543}`;
}

function toast(msg, type = 'danger') {
  let box = document.getElementById('toastBox');
  if (!box) { box = document.createElement('div'); box.id = 'toastBox'; box.className = 'toast-container position-fixed top-0 end-0 p-3 d-print-none'; document.body.appendChild(box); }
  const el = document.createElement('div');
  el.className = `toast align-items-center text-bg-${type} border-0`;
  el.innerHTML = `<div class="d-flex"><div class="toast-body">${esc(msg)}</div><button class="btn-close btn-close-white me-2 m-auto" data-bs-dismiss="toast" aria-label="ปิด"></button></div>`;
  box.appendChild(el);
  const t = new bootstrap.Toast(el, { delay: 4500 }); t.show();
  el.addEventListener('hidden.bs.toast', () => el.remove());
}

async function logout(ask = true, reason = '') {
  if (ask && !confirm('ต้องการออกจากระบบใช่หรือไม่?')) return;
  try { await fetch('/api/auth/logout', { method: 'POST', headers: { Authorization: 'Bearer ' + Auth.token } }); } catch { /* ออกจากเครื่องนี้ได้แม้ติดต่อเซิร์ฟเวอร์ไม่ได้ */ }
  Auth.clear(); sessionStorage.clear();
  location.replace('/login.html' + (reason ? '?reason=' + reason : ''));
}

function renderNav(active) {
  const u = Auth.user || {};
  const link = (id, href, icon, label, cta = false) =>
    `<li class="nav-item"><a class="nav-link ${cta ? 'nav-cta' : ''} ${active === id ? 'active' : ''}" href="${href}"><i class="bi ${icon} me-1"></i>${label}</a></li>`;
  document.getElementById('nav').innerHTML = `
  <nav class="navbar navbar-expand-md navbar-dark app-nav d-print-none">
    <div class="container-xl">
      <a class="navbar-brand fw-semibold" href="/index.html"><i class="bi bi-fingerprint me-2"></i>รายงานลงเวลา</a>
      <div class="d-flex align-items-center gap-2 ms-auto order-md-last">
        <span class="text-white small d-none d-lg-inline"><i class="bi bi-person-circle me-1"></i>${esc(u.name || u.username || '')}</span>
        <span class="badge ${u.role === 'admin' ? 'text-bg-warning' : u.role === 'supervisor' ? 'text-bg-info' : 'text-bg-secondary'} fw-normal d-none d-sm-inline" title="${esc(u.username || '')}">${esc(({ admin: 'Admin', supervisor: 'Supervisor' })[u.role] || 'ผู้ใช้ทั่วไป')}</span>
        ${u.role === 'admin' ? '<a href="/admin.html" class="btn btn-warning btn-sm fw-semibold text-nowrap" title="ตั้งค่าสิทธิ์และรูปแบบการประเมิน"><i class="bi bi-gear-fill me-1"></i>ตั้งค่า</a>' : ''}
        <button id="btnLogout" type="button" class="btn btn-light btn-sm fw-semibold btn-logout"><i class="bi bi-box-arrow-right me-1"></i>ออกจากระบบ</button>
      </div>
      <button class="navbar-toggler ms-2" type="button" data-bs-toggle="collapse" data-bs-target="#navMenu" aria-label="เมนู"><span class="navbar-toggler-icon"></span></button>
      <div class="collapse navbar-collapse" id="navMenu">
        <ul class="navbar-nav me-auto">
          ${link('dashboard', '/index.html', 'bi-speedometer2', 'ภาพรวม')}
          ${link('report', '/report.html', 'bi-file-earmark-bar-graph-fill', 'ออกรายงาน', true)}
          ${u.role === 'admin' ? link('admin', '/admin.html', 'bi-shield-lock-fill', 'ตั้งค่าสิทธิ์') : ''}
        </ul>
      </div>
    </div>
  </nav>`;
  document.getElementById('btnLogout').onclick = () => logout();
  refreshMe(active);
  IdleWatch.start();
}

// ตรวจสิทธิ์ล่าสุดจากเซิร์ฟเวอร์ (บทบาทอาจถูก Admin เปลี่ยน) และแสดงขอบเขตข้อมูลที่ผู้ใช้เห็นได้
const ROLE_LABEL = { admin: 'ผู้ดูแลระบบ', supervisor: 'Supervisor', viewer: 'ผู้ใช้ทั่วไป' };
let meLoaded = false;
async function refreshMe(active) {
  if (meLoaded) return;
  meLoaded = true;
  try {
    const res = await api('/auth/me', { raw: true });
    if (res.status === 401) { const j = await res.clone().json().catch(() => ({})); Auth.clear(); location.replace('/login.html?reason=' + (j.code === 'IDLE' ? 'idle' : 'expired')); return; }
    const me = await res.json();
    if (me.idleMinutes) localStorage.setItem('idleMin', String(me.idleMinutes));
    const old = Auth.user || {};
    if (me.user.role !== old.role) { localStorage.setItem('user', JSON.stringify({ ...old, role: me.user.role })); renderNav(active); }
    const el = document.getElementById('accessNote');
    if (el && me.adminConfigured === false) el.insertAdjacentHTML('beforebegin', '<div class="alert alert-warning py-2 small"><i class="bi bi-exclamation-triangle me-1"></i>ระบบยังไม่มีผู้ดูแลระบบ (Admin) จึงยังตั้งค่าสิทธิ์ไม่ได้ — ให้ผู้ดูแลเซิร์ฟเวอร์ตั้ง <code>ADMIN_LOGINS</code> ใน .env หรือรัน <code>node scripts/make-admin.js &lt;loginname&gt;</code> (ดู README)</div>');
    if (el) {
      const s = me.scope, isDashboard = location.pathname.endsWith('index.html') || location.pathname === '/';
      const none = s.kind === 'dept' && !s.depts.length;
      el.className = 'small ' + (none ? 'text-danger fw-semibold' : 'text-secondary');
      el.innerHTML = '<i class="bi bi-shield-check me-1"></i>' + (
        s.kind === 'all' ? `ขอบเขตข้อมูล: <b>ทุกหน่วยงาน</b> (${ROLE_LABEL[me.user.role]})`
        : none ? (s.isDefault
            ? 'ไม่พบหน่วยงานของคุณ (เลขบัตรประชาชนใน HOSxP ไม่ตรงกับข้อมูลบุคลากร) จึงไม่มีรายการให้แสดง กรุณาติดต่อผู้ดูแลระบบ — กราฟภาพรวมยังดูได้'
            : 'บัญชีของคุณถูกกำหนดสิทธิ์แต่ยังไม่มีหน่วยงานที่ดูข้อมูลได้ กรุณาติดต่อผู้ดูแลระบบ')
        : `ขอบเขตรายบุคคล: <b>${esc(s.depts.map((d) => d.name).join(', '))}</b>${s.isDefault ? ' (หน่วยงานของคุณ)' : ''}${isDashboard ? ' · กราฟและตัวเลขภาพรวมแสดงทั้งหมด' : ' · หน้าภาพรวมดูกราฟรวมได้ทั้งหมด'}`);
    }
  } catch { /* แสดงหน้าต่อได้ แม้ตรวจสิทธิ์ไม่สำเร็จ */ }
}

const timeChips = (times) => (times || []).map((t) => `<span class="t-chip time">${esc(t.slice(0, 8))}</span>`).join('');
const debounce = (fn, ms = 400) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

// รายการเวรของวัน: เข้าเวร (ทันเวลา = สีเขียว / สาย = สีแดง), ต่อเวร, ออกเวร (ไม่ประเมิน)
const dutyLines = (x) => (x.duties || []).map((d) => d.kind === 'in'
  ? { cls: 'st-' + d.status, tag: d.statusText, text: `${d.shiftName} ${d.time}${d.continued ? ' (ต่อเวร)' : ''}` }
  : d.kind === 'other' ? { cls: 'st-exit', tag: '', text: `สแกนอื่น/On-call ${d.time}` }
  : { cls: 'st-exit', tag: '', text: `ออก${d.shiftName} ${d.time}${d.implied ? ' (ต่อเวร ไม่มีสแกนส่งเวร)' : ''}` });
const statusHtml = (x) => {
  const lines = dutyLines(x);
  let h = lines.length
    ? lines.map((l) => `<div class="duty">${l.tag ? `<span class="${l.cls}">${esc(l.tag)}</span> <span class="small text-secondary">${esc(l.text)}</span>` : `<span class="small st-exit">${esc(l.text)}</span>`}</div>`).join('')
    : `<span class="st-${esc(x.status || 'exit')}">${esc(x.statusText || '-')}</span>`;
  if (!(x.duties || []).some((d) => d.kind === 'in')) h += '<div class="small st-exit">ไม่ประเมิน</div>';
  if (x.isOfficial === false) h += '<div class="small text-secondary">ไม่นับวันราชการ</div>';
  return h;
};
const printDuties = (x) => dutyLines(x).map((l) => `<div>${l.tag ? `<span class="${l.cls}">${esc(l.tag)}</span> ` : ''}${esc(l.text)}</div>`).join('') || esc(x.statusText || '-');
const holidayBadge = (x) =>
  x.dayType === 'holiday' ? `<div><span class="badge text-bg-warning fw-normal">วันหยุด: ${esc(x.holiday)}</span></div>`
  : x.dayType === 'weekend' ? `<div><span class="badge text-bg-secondary fw-normal">เสาร์-อาทิตย์</span></div>` : '';

// ---------- Footer (ลิขสิทธิ์) — แก้ข้อความได้ที่นี่ที่เดียว ----------
const FOOTER = { year: 2026, org: 'โรงพยาบาลสิรินธร', dev: 'Varawut Saengkla' };
function renderFooter() {
  const html = `<span>© ${FOOTER.year} ${esc(FOOTER.org)}</span><span class="sep" aria-hidden="true">·</span><span>Dev by ${esc(FOOTER.dev)}</span>`;
  let el = document.getElementById('appFooter');
  if (!el) { el = document.createElement('footer'); document.body.appendChild(el); }
  el.className = 'app-footer d-print-none' + (el.dataset.login ? ' login-footer' : '');
  el.innerHTML = html;
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', renderFooter); else renderFooter();

// ช่วงวันที่ (ตั้งแต่ – ถึง): คืนค่า 'YYYY-MM-DD_YYYY-MM-DD' ถ้าวันเริ่มมากกว่าวันสิ้นสุดจะสลับให้
const monthStart = () => today().slice(0, 7) + '-01';
function rangeValue() {
  const f = document.getElementById('vFrom'), t = document.getElementById('vTo');
  if (!f.value || !t.value) return '';
  if (f.value > t.value) [f.value, t.value] = [t.value, f.value];
  return `${f.value}_${t.value}`;
}

/*
 * ออกจากระบบอัตโนมัติเมื่อไม่มีการใช้งาน (ค่าเริ่มต้น 15 นาที กำหนดที่เซิร์ฟเวอร์ IDLE_TIMEOUT_MINUTES)
 *  - นับจากการขยับเมาส์ / คีย์บอร์ด / สัมผัส / เลื่อนหน้า (ร่วมกันทุกแท็บ)
 *  - เตือนก่อนหมดเวลา 60 วินาที พร้อมปุ่ม “ใช้งานต่อ”
 *  - ถ้ายังใช้งานอยู่ จะต่ออายุเซสชันกับเซิร์ฟเวอร์เป็นระยะ (ทุก ~4 นาที)
 */
const IdleWatch = (() => {
  const KEY = 'lastActivity', WARN_MS = 60 * 1000, PING_MS = 4 * 60 * 1000, TICK_MS = 5000;
  const limit = () => (Number(localStorage.getItem('idleMin')) || 15) * 60 * 1000;
  let started = false, mem = Date.now(), lastPing = 0, warn = null, timer = null;

  const touch = () => { const n = Date.now(); if (n - mem > 1000) { mem = n; try { localStorage.setItem(KEY, String(n)); } catch { /* ข้าม */ } } };
  const last = () => Math.max(mem, Number(localStorage.getItem(KEY)) || 0);
  const serverAt = () => Math.max(lastPing, lastApiAt);

  function hideWarn() { if (warn) { warn.remove(); warn = null; } }
  function showWarn(secs) {
    if (!warn) {
      warn = document.createElement('div');
      warn.id = 'idleWarn';
      warn.className = 'position-fixed top-0 start-0 w-100 h-100 d-flex align-items-center justify-content-center d-print-none';
      warn.style.cssText = 'background:rgba(18,48,74,.6);z-index:2000';
      warn.innerHTML = `<div class="panel p-4 text-center shadow" role="alertdialog" aria-labelledby="idleT" style="max-width:420px;margin:1rem">
        <div class="fs-1 text-warning"><i class="bi bi-hourglass-split"></i></div>
        <h2 class="h5" id="idleT">ไม่มีการใช้งานเป็นเวลานาน</h2>
        <p class="mb-3">ระบบจะออกจากระบบอัตโนมัติใน <b id="idleLeft" class="num"></b> วินาที</p>
        <div class="d-flex gap-2 justify-content-center">
          <button type="button" id="idleStay" class="btn btn-teal">ใช้งานต่อ</button>
          <button type="button" id="idleOut" class="btn btn-outline-secondary">ออกจากระบบ</button></div></div>`;
      document.body.appendChild(warn);
      warn.querySelector('#idleStay').onclick = () => { mem = 0; touch(); hideWarn(); ping(); };
      warn.querySelector('#idleOut').onclick = () => logout(false);
    }
    warn.querySelector('#idleLeft').textContent = secs;
  }

  async function ping() { lastPing = Date.now(); try { await api('/auth/ping', { method: 'POST' }); } catch { /* 401 จัดการใน api() */ } }

  function tick() {
    if (!Auth.token) { location.replace('/login.html'); return; } // ออกจากระบบจากแท็บอื่นแล้ว
    const now = Date.now(), idle = now - last(), lim = limit();
    if (idle >= lim) { logout(false, 'idle'); return; }
    if (idle >= lim - WARN_MS) showWarn(Math.max(1, Math.ceil((lim - idle) / 1000))); else hideWarn();
    // ยังใช้งานอยู่แต่นานแล้วไม่ได้คุยกับเซิร์ฟเวอร์ -> ต่ออายุเซสชัน
    if (last() > serverAt() && now - serverAt() >= PING_MS) ping();
  }

  function start() {
    if (started) return;
    started = true; mem = 0; touch();
    ['mousemove', 'mousedown', 'keydown', 'wheel', 'scroll', 'touchstart', 'click'].forEach((e) => window.addEventListener(e, touch, { passive: true, capture: true }));
    document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); }); // เครื่องหลับ/สลับแท็บ แล้วกลับมา ตรวจทันที
    timer = setInterval(tick, TICK_MS);
  }
  return { start, tick, touch, _state: () => ({ warn: !!warn, mem, lastPing }) };
})();
