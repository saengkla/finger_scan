/*
 * สิทธิ์การเข้าถึงข้อมูลตามหน่วยงาน
 *   admin / supervisor  -> เห็นทุกหน่วยงาน (admin จัดการสิทธิ์ได้)
 *   viewer (ค่าเริ่มต้น) -> เห็นเฉพาะหน่วยงานของตนเอง (หาจาก opduser.cid = p_psn.pop_id)
 *                          ถ้ามีการตั้งสิทธิ์ใน report_access: หน่วยงานตนเอง (ถ้า include_own) + หน่วยงานที่กำหนดเพิ่ม
 * รูปแบบการประเมินตามหน่วยงาน (report_dept_rules): shift = เวร 3 ผลัด | office = แพทย์/เวลาราชการ (สแกนเข้าเช้าเท่านั้นที่ประเมิน ที่เหลือ = On-call)
 */
const pool = require('./../db');
const hosxp = require('./../hosxpDb');
const cfg = require('./../config');

const TTL = 10 * 1000, OWN_TTL = 5 * 60 * 1000;
const ROLES = ['admin', 'supervisor', 'viewer'];
const MODES = ['shift', 'office'];
const ruleCache = new Map(), ownCache = new Map();
let modeCache = null;

const codes = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);
const clear = () => { ruleCache.clear(); ownCache.clear(); modeCache = null; };

// ตรวจแต่ละตารางแยกกัน: ถ้าตารางหนึ่งมีปัญหา อีกตารางยังใช้งานได้ (เช่น ตั้ง Admin ได้แม้ตารางรูปแบบการประเมินยังไม่พร้อม)
const TABLES = {
  report_access: {
    cols: 'loginname, role, include_own, depts, updated_by',
    ddl: `CREATE TABLE IF NOT EXISTS report_access (
      loginname VARCHAR(100) NOT NULL PRIMARY KEY,
      role VARCHAR(20) NOT NULL DEFAULT 'viewer',
      include_own TINYINT(1) NOT NULL DEFAULT 1,
      depts TEXT NULL,
      updated_by VARCHAR(100) NULL,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  },
  report_dept_rules: {
    cols: 'dprtmcode, mode, updated_by',
    ddl: `CREATE TABLE IF NOT EXISTS report_dept_rules (
      dprtmcode VARCHAR(20) NOT NULL PRIMARY KEY,
      mode VARCHAR(20) NOT NULL DEFAULT 'shift',
      updated_by VARCHAR(100) NULL,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
  },
};
const state = { report_access: 'unknown', report_dept_rules: 'unknown' }; // ok | missing | badcols | error
const accessOk = () => state.report_access === 'ok';
const rulesOk = () => state.report_dept_rules === 'ok';

async function prepare(name, quiet = false) {
  const log = (m) => { if (!quiet) console.error(m); };
  const t = TABLES[name];
  try { await pool.query(`SELECT ${t.cols} FROM ${name} LIMIT 1`); return 'ok'; }
  catch (e) {
    if (e.code === 'ER_BAD_FIELD_ERROR') {
      log(`[access] ตาราง ${name} มีอยู่แล้วแต่โครงสร้างไม่ตรงกับที่ระบบต้องการ (ต้องมีคอลัมน์ ${t.cols}): ${e.message} — ตรวจด้วย: docker compose exec app node scripts/check-tables.js`);
      return 'badcols';
    }
    if (e.code !== 'ER_NO_SUCH_TABLE') { log(`[access] ตรวจตาราง ${name} ไม่ได้: ${e.message}`); return 'error'; }
  }
  try { await pool.query(t.ddl); return 'ok'; }
  catch (e) {
    log(`[access] ไม่มีตาราง ${name} และสร้างเองไม่ได้ (${e.message}) — ให้ผู้ดูแล DB สร้างตาม README หัวข้อ “สิทธิ์ฐานข้อมูล” แล้วรีสตาร์ท`);
    return 'missing';
  }
}

async function init() {
  state.report_access = await prepare('report_access');
  state.report_dept_rules = await prepare('report_dept_rules');
}

// ถ้าตารางยังไม่พร้อมตอนเริ่มระบบ (เช่น ผู้ดูแล DB เพิ่งแก้ตาราง) ให้ตรวจซ้ำเองทุก ~15 วินาที ไม่ต้องรีสตาร์ท
let lastTry = 0;
async function maybeRetry() {
  if (accessOk() && rulesOk()) return;
  if (Date.now() - lastTry < 15000) return;
  lastTry = Date.now();
  const before = `${state.report_access}/${state.report_dept_rules}`;
  if (!accessOk()) state.report_access = await prepare('report_access', true);
  if (!rulesOk()) state.report_dept_rules = await prepare('report_dept_rules', true);
  const after = `${state.report_access}/${state.report_dept_rules}`;
  if (after !== before) console.log(`[access] สถานะตารางเปลี่ยน: report_access=${state.report_access}, report_dept_rules=${state.report_dept_rules}`);
}

async function getRule(login) {
  if (!accessOk()) return null;
  const k = login.toLowerCase(), c = ruleCache.get(k);
  if (c && Date.now() - c.t < TTL) return c.v;
  const [rows] = await pool.query('SELECT * FROM report_access WHERE loginname = ? LIMIT 1', [login]);
  ruleCache.set(k, { t: Date.now(), v: rows[0] || null });
  return rows[0] || null;
}

// ข้อมูลบุคลากรของผู้ใช้ (รหัสบุคลากร + หน่วยงาน) จากข้อมูลบุคลากร
// ใช้บุคลากรที่ยังปฏิบัติงานก่อน ถ้าไม่พบใช้ทุกรายการ
async function ownInfo(login) {
  const k = login.toLowerCase(), c = ownCache.get(k);
  if (c && Date.now() - c.t < OWN_TTL) return c.v;
  const depts = new Set(), pcodes = new Set();
  try {
    const [u] = await hosxp.query('SELECT cid FROM opduser WHERE loginname = ? LIMIT 1', [login]);
    const cid = String((u[0] && u[0].cid) || '').trim();
    const q = async (col, val) => {
      for (const where of [`p.${col} = ? AND ${cfg.activeSql}`, `p.${col} = ?`]) {
        const [rows] = await pool.query(`SELECT p.pcode, p.dprtmcode FROM p_psn p WHERE ${where}`, [val]);
        rows.forEach((r) => { pcodes.add(String(r.pcode).trim()); if (r.dprtmcode != null) depts.add(String(r.dprtmcode)); });
        if (pcodes.size) return;
      }
    };
    for (const m of cfg.ownDeptBy) {
      if (m === 'cid' && cid) await q('pop_id', cid);
      if (m === 'loginname') await q('pcode', login);
      if (pcodes.size) break;
    }
  } catch (e) { console.warn('[access] หาข้อมูลบุคลากรของผู้ใช้ไม่ได้:', e.message); }
  const v = { pcodes: [...pcodes], depts: [...depts] };
  ownCache.set(k, { t: Date.now(), v });
  return v;
}
const ownDepts = async (login) => (await ownInfo(login)).depts;

/*
 * ระดับขอบเขตข้อมูล (kind)
 *   all  = admin / supervisor: เห็นทุกคนทุกหน่วยงาน
 *   dept = ผู้ใช้ทั่วไป: เห็น "รายการรายบุคคล" ของทุกคนในหน่วยงานของตนเอง (ค่าเริ่มต้น เมื่อไม่ได้ตั้งสิทธิ์)
 *          ถ้า Admin ตั้งสิทธิ์ไว้: หน่วยงานตนเอง (ถ้า include_own) + หน่วยงานที่กำหนดเพิ่ม
 *   หน้าภาพรวม: ทุกคนดูกราฟ/ตัวเลขรวมทั้งหมดได้ ส่วนตารางรายบุคคลถูกจำกัดตาม depts ข้างต้น
 */
async function getScope(user) {
  await maybeRetry();
  const login = String(user.username), lower = login.toLowerCase();
  const rule = await getRule(login);
  let role = 'viewer';
  if (cfg.adminLogins.includes(lower)) role = 'admin';
  else if (rule && ['admin', 'supervisor'].includes(rule.role)) role = rule.role;
  else if (cfg.supervisorLogins.includes(lower)) role = 'supervisor';
  if (role !== 'viewer') return { role, kind: 'all', all: true, isDefault: false, depts: [], own: [], pcodes: [], rule };
  const info = await ownInfo(login);
  const base = !rule || rule.include_own ? info.depts : [];
  return { role, kind: 'dept', all: false, isDefault: !rule, depts: [...new Set([...base, ...codes(rule && rule.depts)])], own: info.depts, pcodes: info.pcodes, rule };
}

async function deptModes() {
  await maybeRetry();
  if (!rulesOk()) return new Map();
  if (modeCache && Date.now() - modeCache.t < 60 * 1000) return modeCache.v;
  const [rows] = await pool.query('SELECT dprtmcode, mode FROM report_dept_rules');
  const v = new Map(rows.map((r) => [String(r.dprtmcode), r.mode]));
  modeCache = { t: Date.now(), v };
  return v;
}

// มีผู้ดูแลระบบ (Admin) อย่างน้อย 1 คนหรือไม่ (จาก ADMIN_LOGINS หรือตาราง report_access)
async function adminConfigured() {
  await maybeRetry();
  if (cfg.adminLogins.length) return true;
  if (!accessOk()) return false;
  const [r] = await pool.query("SELECT 1 FROM report_access WHERE role = 'admin' LIMIT 1");
  return r.length > 0;
}

async function listRules() { const [rows] = await pool.query('SELECT * FROM report_access ORDER BY loginname'); return rows; }
async function saveRule({ loginname, role, includeOwn, depts, by }) {
  await pool.query(
    `INSERT INTO report_access (loginname, role, include_own, depts, updated_by) VALUES (?,?,?,?,?)
     ON DUPLICATE KEY UPDATE role = VALUES(role), include_own = VALUES(include_own), depts = VALUES(depts), updated_by = VALUES(updated_by)`,
    [loginname, role, includeOwn ? 1 : 0, depts.join(','), by]);
  clear();
}
async function deleteRule(loginname) { const [r] = await pool.query('DELETE FROM report_access WHERE loginname = ?', [loginname]); clear(); return r.affectedRows > 0; }
async function setMode(dprtmcode, mode, by) {
  await pool.query(
    `INSERT INTO report_dept_rules (dprtmcode, mode, updated_by) VALUES (?,?,?)
     ON DUPLICATE KEY UPDATE mode = VALUES(mode), updated_by = VALUES(updated_by)`, [dprtmcode, mode, by]);
  clear();
}

async function deleteMode(key) { const [r] = await pool.query('DELETE FROM report_dept_rules WHERE dprtmcode = ?', [key]); clear(); return r.affectedRows > 0; }

module.exports = { adminConfigured, deleteMode, init, isReady: accessOk, rulesReady: rulesOk, tableState: () => ({ ...state }), getScope, ownDepts, ownInfo, deptModes, listRules, saveRule, deleteRule, setMode, ROLES, MODES, codes };
