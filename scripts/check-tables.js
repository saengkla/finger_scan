/*
 * ตรวจตารางของระบบนี้ในฐานข้อมูลหลัก: มีตารางหรือไม่ คอลัมน์ครบหรือไม่ และสิทธิ์ของบัญชีที่ใช้อยู่
 *   docker compose exec app node scripts/check-tables.js
 */
const pool = require('../src/db');
const cfg = require('../src/config');

const T = {
  report_2fa: { key: 'loginname', cols: { loginname: '', secret_enc: '', enabled: '', last_step: '' } },
  report_access: {
    key: 'loginname',
    cols: { loginname: '', role: "VARCHAR(20) NOT NULL DEFAULT 'viewer'", include_own: 'TINYINT(1) NOT NULL DEFAULT 1', depts: 'TEXT NULL', updated_by: 'VARCHAR(100) NULL' },
  },
  report_dept_rules: {
    key: 'dprtmcode',
    cols: { dprtmcode: '', mode: "VARCHAR(20) NOT NULL DEFAULT 'shift'", updated_by: 'VARCHAR(100) NULL' },
  },
};

(async () => {
  console.log(`ฐานข้อมูล ${cfg.db.database} @ ${cfg.db.host}\n`);
  let bad = 0;
  for (const [name, t] of Object.entries(T)) {
    try {
      const [rows] = await pool.query(`SHOW COLUMNS FROM \`${name}\``);
      const have = rows.map((r) => r.Field);
      const miss = Object.keys(t.cols).filter((c) => !have.includes(c));
      console.log(`${miss.length ? '✖' : '✔'} ${name}\n    คอลัมน์ที่มี : ${have.join(', ')}`);
      if (miss.length) {
        bad++;
        console.log(`    คอลัมน์ที่ขาด: ${miss.join(', ')}`);
        try { const [[c]] = await pool.query(`SHOW CREATE TABLE \`${name}\``); console.log('    โครงสร้างปัจจุบัน:\n' + String(c['Create Table']).split('\n').map((l) => '      ' + l).join('\n')); } catch { /* ข้าม */ }
        if (miss.includes(t.key)) console.log(`    -> ไม่มีคอลัมน์หลัก ${t.key}: โครงสร้างต่างจากที่ระบบต้องการ ถ้าตารางนี้ยังไม่มีข้อมูลสำคัญ ให้ผู้ดูแล DB รัน DROP TABLE ${cfg.db.database}.${name}; แล้วสร้างใหม่ตาม README (หรือใช้ db/fix-wrong-tables.sql ที่เก็บตารางเดิมไว้ แล้วรัน db/setup-tables.sql)`);
        else miss.forEach((c) => console.log(`    -> ALTER TABLE ${cfg.db.database}.${name} ADD COLUMN ${c} ${t.cols[c]};`));
      }
    } catch (e) {
      bad++;
      console.log(`✖ ${name}: ${e.code === 'ER_NO_SUCH_TABLE' ? 'ไม่มีตาราง (ให้ผู้ดูแล DB สร้างตาม README หัวข้อ “สิทธิ์ฐานข้อมูล”)' : e.message}`);
    }
  }
  try {
    const [g] = await pool.query('SHOW GRANTS FOR CURRENT_USER()');
    console.log('\nสิทธิ์ของบัญชีที่ระบบใช้:');
    g.forEach((r) => console.log('    ' + Object.values(r)[0]));
  } catch (e) { console.log('\nอ่านสิทธิ์ไม่ได้:', e.message); }
  console.log(bad ? '\nสรุป: มีตารางที่ต้องแก้ (ดูรายการ ✖ ด้านบน)' : '\nสรุป: ตารางพร้อมใช้งานครบ');
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error('ผิดพลาด:', e.message); process.exit(1); });
