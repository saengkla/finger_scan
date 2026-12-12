if (Auth.token) location.replace('/index.html');
const $ = (id) => document.getElementById(id);

const tick = () => {
  const d = new Date();
  $('clock').textContent = `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
  $('dateLong').textContent = `วัน${DAYS[d.getDay()]}ที่ ${thaiDate(today(), true)}`;
};
tick(); setInterval(tick, 1000);

let tempToken = null;
const steps = ['stepCred', 'stepSetup', 'stepCode'];
function show(id, sub) {
  steps.forEach((s) => $(s).classList.toggle('d-none', s !== id));
  $('restart').classList.toggle('d-none', id === 'stepCred');
  if (sub) $('sub').textContent = sub;
  $('err').classList.add('d-none');
  const focus = { stepCred: 'u', stepSetup: 'c1', stepCode: 'c2' }[id]; $(focus).focus();
}
const fail = (m) => { const e = $('err'); e.textContent = m; e.className = 'alert alert-danger py-2'; };
const done = (r) => { Auth.save(r.token, r.user); if (r.idleMinutes) localStorage.setItem('idleMin', String(r.idleMinutes)); location.replace('/index.html'); };
const busy = (form, on) => form.querySelectorAll('button').forEach((b) => (b.disabled = on));

$('eye').onclick = () => { $('p').type = $('p').type === 'password' ? 'text' : 'password'; };
$('restart').onclick = (e) => { e.preventDefault(); tempToken = null; $('p').value = ''; $('c1').value = ''; $('c2').value = ''; show('stepCred', 'ใช้บัญชีเดียวกับโปรแกรม HOSxP XE'); };

$('stepCred').addEventListener('submit', async (e) => {
  e.preventDefault(); busy(e.target, true); $('err').classList.add('d-none');
  try {
    const r = await api('/auth/login', { method: 'POST', body: { username: $('u').value, password: $('p').value } });
    if (r.token) return done(r);
    tempToken = r.tempToken;
    if (r.step === 'setup') {
      const s = await api('/auth/2fa/setup', { method: 'POST', body: { tempToken } });
      $('qr').src = s.qr; $('secret').textContent = s.secret;
      show('stepSetup', 'ตั้งค่าการยืนยันตัวตนสองขั้นตอน (ทำครั้งเดียว)');
    } else show('stepCode', 'ยืนยันตัวตนสองขั้นตอน');
  } catch (ex) { fail(ex.message); } finally { busy(e.target, false); }
});

async function sendCode(e, path, input) {
  e.preventDefault(); busy(e.target, true);
  try { done(await api(path, { method: 'POST', body: { tempToken, code: input.value } })); }
  catch (ex) { fail(ex.message); input.select(); } finally { busy(e.target, false); }
}
$('stepSetup').addEventListener('submit', (e) => sendCode(e, '/auth/2fa/enable', $('c1')));
$('stepCode').addEventListener('submit', (e) => sendCode(e, '/auth/2fa/verify', $('c2')));

// แจ้งเหตุผลที่ถูกออกจากระบบ (ไม่มีการใช้งาน / เซสชันหมดอายุ)
(() => {
  const reason = new URLSearchParams(location.search).get('reason');
  if (!reason) return;
  const e = $('err');
  e.textContent = reason === 'idle'
    ? `ออกจากระบบอัตโนมัติ เนื่องจากไม่มีการใช้งานเกิน ${localStorage.getItem('idleMin') || 15} นาที กรุณาเข้าสู่ระบบใหม่`
    : 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่';
  e.className = 'alert alert-warning py-2';
})();
