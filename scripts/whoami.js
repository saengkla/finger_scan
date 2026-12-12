/*
 * ตรวจว่าระบบมองผู้ใช้คนหนึ่งเป็นบทบาทอะไร และเห็นหน่วยงานใดบ้าง
 *   docker compose exec app node scripts/whoami.js <loginname>
 */
const access = require('../src/services/access');
const cfg = require('../src/config');
const pool = require('../src/db');

(async () => {
  const login = String(process.argv[2] || '').trim();
  if (!login) { console.error('วิธีใช้: node scripts/whoami.js <loginname>'); process.exit(1); }
  await access.init();
  const s = await access.getScope({ username: login });
  const [dept] = await pool.query('SELECT dprtmcode AS c, dprtmname AS n FROM psn_dprtm');
  const nm = new Map(dept.map((d) => [String(d.c), d.n]));
  const show = (a) => (a.length ? a.map((c) => `${nm.get(c) || '?'} (${c})`).join(', ') : '-');
  console.log(`loginname        : ${login}`);
  console.log(`บทบาท            : ${s.role}`);
  console.log(`ระดับข้อมูล       : ${(s.kind === 'all' ? 'all — เห็นทุกคนทุกหน่วยงาน' : s.isDefault ? 'dept (ค่าเริ่มต้น) — รายการของหน่วยงานตนเอง + กราฟภาพรวมทั้งหมด' : 'dept (ตั้งสิทธิ์) — รายการของหน่วยงานที่กำหนด + กราฟภาพรวมทั้งหมด')}`);
  console.log(`ที่มาของบทบาท     : ${cfg.adminLogins.includes(login.toLowerCase()) ? 'ADMIN_LOGINS ใน .env' : s.rule ? 'ตาราง report_access (role=' + s.rule.role + ')' : 'ไม่มีการตั้งค่า (ค่าเริ่มต้น)'}`);
  if (!s.all) {
    console.log(`บุคลากรของผู้ใช้  : ${s.pcodes.length ? s.pcodes.join(', ') : '(ไม่พบ — opduser.cid ไม่ตรง p_psn.pop_id)'}`);
    console.log(`หน่วยงานของตนเอง : ${show(s.own)}`);
    console.log(`หน่วยงานที่เห็นรายการได้ : ${show(s.depts)}`);
  }
  console.log(`สถานะตาราง       : ${JSON.stringify(access.tableState())}`);
  console.log(`มี Admin ในระบบ   : ${(await access.adminConfigured()) ? 'มี' : 'ยังไม่มี'}`);
  process.exit(0);
})().catch((e) => { console.error('ผิดพลาด:', e.message); process.exit(1); });
