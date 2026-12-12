require('dotenv').config();
const pick = (v, allowed, def) => (allowed.includes(v) ? v : def);
const list = (v) => String(v || '').split(',').map((s) => s.trim()).filter(Boolean);
// แปลง '8h' / '30m' / '45' (วินาที) เป็นวินาที
const duration = (v, d) => {
  const m = /^(\d+(?:\.\d+)?)\s*([smhd])?$/.exec(String(v || '').trim());
  return m ? Number(m[1]) * ({ s: 1, m: 60, h: 3600, d: 86400 }[m[2] || 's']) : d;
};
const bool = (v, d) => (v === undefined || v === '' ? d : /^(1|true|yes|on)$/i.test(v));

const main = {
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'hi',
};

// Idle timeout: ไม่มีการใช้งานเกิน N นาที -> token หมดอายุ (token ต่ออายุเองเมื่อมีการใช้งาน)
const idleMinutes = Number(process.env.IDLE_TIMEOUT_MINUTES) > 0 ? Number(process.env.IDLE_TIMEOUT_MINUTES) : 15;
const idleGraceSec = process.env.IDLE_GRACE_SECONDS !== undefined && process.env.IDLE_GRACE_SECONDS !== '' ? Number(process.env.IDLE_GRACE_SECONDS) : 60;
const tokenTtlSec = Math.max(1, Math.round(idleMinutes * 60 + idleGraceSec));

module.exports = {
  idleMinutes,
  tokenTtlSec,
  refreshAfterSec: Math.max(1, Math.min(60, Math.floor(tokenTtlSec / 4))),
  maxSessionSec: duration(process.env.JWT_EXPIRES || '8h', 28800), // อายุเซสชันสูงสุดแม้ใช้งานต่อเนื่อง
  port: Number(process.env.PORT) || 3000,
  jwtSecret: process.env.JWT_SECRET || 'dev-only-secret-change-me',
  jwtExpires: process.env.JWT_EXPIRES || '8h',
  db: main,
  // ฐานข้อมูล HOSxP XE (opduser, holiday) — ถ้าไม่ตั้ง HOSXP_DB_HOST จะใช้เซิร์ฟเวอร์เดียวกับ DB หลัก
  hosxp: process.env.HOSXP_DB_HOST
    ? {
        host: process.env.HOSXP_DB_HOST,
        port: Number(process.env.HOSXP_DB_PORT) || 3306,
        user: process.env.HOSXP_DB_USER || main.user,
        password: process.env.HOSXP_DB_PASSWORD ?? main.password,
        database: process.env.HOSXP_DB_NAME || 'hosxp_xedb',
      }
    : main,
  // ล็อกอิน HOSxP
  passCols: list(process.env.HOSXP_PASS_COLS || 'passweb').filter((c) => ['passweb', 'password_text', 'password'].includes(c)),
  allowPlain: bool(process.env.HOSXP_ALLOW_PLAIN, false),
  allowedLogins: list(process.env.ALLOWED_LOGINS).map((s) => s.toLowerCase()),
  allowedGroups: list(process.env.ALLOWED_GROUPS).map((s) => s.toLowerCase()),
  adminLogins: list(process.env.ADMIN_LOGINS).map((s) => s.toLowerCase()),
  supervisorLogins: list(process.env.SUPERVISOR_LOGINS).map((s) => s.toLowerCase()),
  // วิธีหาหน่วยงานของผู้ใช้อัตโนมัติ: cid = opduser.cid ตรงกับ p_psn.pop_id | loginname = opduser.loginname ตรงกับ p_psn.pcode
  ownDeptBy: list(process.env.OWN_DEPT_BY || 'cid,loginname').filter((x) => ['cid', 'loginname'].includes(x)),
  // 2FA
  require2fa: bool(process.env.REQUIRE_2FA, true),
  totpIssuer: process.env.TOTP_ISSUER || 'Attendance Report',
  totpKey: process.env.TOTP_ENC_KEY || process.env.JWT_SECRET || 'dev-only-secret-change-me',
  // ข้อมูลสแกน
  dateCol: pick(process.env.SCAN_DATE_COL, ['REGIST_DATE', 'GET_DATE'], 'REGIST_DATE'),
  timeCol: pick(process.env.SCAN_TIME_COL, ['REGIST_TIME', 'GET_TIME'], 'REGIST_TIME'),
  yearOffset: parseInt(process.env.DB_YEAR_OFFSET || '0', 10) || 0,
  // วันราชการ = ไม่ใช่วันหยุดในตาราง holiday และ (ค่าเริ่มต้น) ไม่ใช่เสาร์-อาทิตย์
  officialExcludeWeekends: bool(process.env.OFFICIAL_DAY_EXCLUDE_WEEKENDS, true),
  activeSql:
    process.env.ACTIVE_STAFF_SQL ||
    "(p.finish_date IS NULL OR p.finish_date = '0000-00-00' OR p.finish_date > CURDATE())",
};
