/*
 * ตั้งผู้ดูแลระบบ (Admin) คนแรก โดยไม่ต้องแก้ .env
 *   docker compose exec app node scripts/make-admin.js <loginname HOSxP>
 */
const access = require('../src/services/access');
const hosxp = require('../src/hosxpDb');

(async () => {
  const login = String(process.argv[2] || '').trim();
  if (!login) { console.error('วิธีใช้: node scripts/make-admin.js <loginname ของ HOSxP>'); process.exit(1); }
  await access.init();
  if (!access.isReady()) {
    console.error('ตาราง report_access ยังไม่พร้อม (ดูสาเหตุด้านบน หรือรัน: node scripts/check-tables.js)');
    console.error('ให้ผู้ดูแลฐานข้อมูลรัน db/fix-wrong-tables.sql (ถ้าตารางเดิมผิดโครงสร้าง) แล้ว db/setup-tables.sql');
    console.error(`ระหว่างรอ: ตั้ง ADMIN_LOGINS=${login} ใน .env แล้วรัน docker compose up -d --force-recreate — ใช้เป็น Admin ได้ทันทีโดยไม่ต้องพึ่งตาราง`);
    process.exit(1);
  }
  const [rows] = await hosxp.query('SELECT loginname, name FROM opduser WHERE loginname = ? LIMIT 1', [login]);
  if (!rows[0]) { console.error(`ไม่พบผู้ใช้ "${login}" ในตาราง opduser ของ HOSxP (ตรวจตัวสะกด)`); process.exit(1); }
  await access.saveRule({ loginname: rows[0].loginname, role: 'admin', includeOwn: true, depts: [], by: 'make-admin' });
  const check = await access.getScope({ username: rows[0].loginname });
  console.log(`✔ ตั้ง ${rows[0].loginname} (${rows[0].name || '-'}) เป็น Admin แล้ว (ตรวจย้อนกลับ: บทบาท=${check.role})`);
  console.log('  ต่อไป: ออกจากระบบแล้วเข้าใหม่ (รอได้ถึง ~10 วินาที) แล้วกด Ctrl+F5 — จะเห็นป้าย Admin และปุ่ม “ตั้งค่า” มุมขวาบน');
  process.exit(0);
})().catch((e) => { console.error('ผิดพลาด:', e.message); process.exit(1); });
