const pool = require('../db');
const cfg = require('../config');

const D = 'c.' + cfg.dateCol;
const T = 'c.' + cfg.timeCol;
const { pad } = require('./dates');
const { enrich, getHolidays } = require('./attendance');
const bad = (m) => Object.assign(new Error(m), { status: 400 });

// ---------- วันที่ ----------
const { toDb, fromDb, todayStr, addDays, isDate } = require('./dates');

function getRange(type, value) {
  if (type === 'day') {
    if (!isDate(value)) throw bad('รูปแบบวันที่ไม่ถูกต้อง (YYYY-MM-DD)');
    return { from: value, to: value };
  }
  if (type === 'month') {
    const m = /^(\d{4})-(\d{2})$/.exec(value || '');
    if (!m || +m[2] < 1 || +m[2] > 12) throw bad('รูปแบบเดือนไม่ถูกต้อง (YYYY-MM)');
    const last = new Date(Date.UTC(+m[1], +m[2], 0)).getUTCDate();
    return { from: `${value}-01`, to: `${value}-${pad(last)}` };
  }
  if (type === 'range') { // ช่วงวันที่: value = 'YYYY-MM-DD_YYYY-MM-DD'
    const m = /^(\d{4}-\d{2}-\d{2})_(\d{4}-\d{2}-\d{2})$/.exec(value || '');
    if (!m || !isDate(m[1]) || !isDate(m[2])) throw bad('รูปแบบช่วงวันที่ไม่ถูกต้อง');
    if (m[2] < m[1]) throw bad('วันที่สิ้นสุดต้องไม่น้อยกว่าวันที่เริ่มต้น');
    if ((Date.parse(m[2]) - Date.parse(m[1])) / 864e5 > 366) throw bad('เลือกช่วงวันที่ได้ไม่เกิน 1 ปี (366 วัน)');
    return { from: m[1], to: m[2] };
  }
  if (type === 'year') {
    if (!/^\d{4}$/.test(value || '')) throw bad('รูปแบบปีไม่ถูกต้อง (YYYY)');
    return { from: `${value}-01-01`, to: `${value}-12-31` };
  }
  throw bad('ประเภทรายงานต้องเป็น day, month, year หรือ range');
}

// ---------- SQL ----------
const FROM = `FROM psn_checkinout c
  JOIN p_psn p ON p.pcode = c.PCODE
  LEFT JOIN psn_dprtm d ON d.dprtmcode = p.dprtmcode`;

const FULLNAME = `CONCAT(IFNULL(p.pname,''), IFNULL(p.fname,''), ' ', IFNULL(p.lname,''))`;

const SELECT = `SELECT p.pcode, p.positioncode, ${FULLNAME} AS full_name, d.dprtmcode, d.dprtmname,
  ${D} AS scan_date, MIN(${T}) AS first_in, MAX(${T}) AS last_out, COUNT(*) AS scan_count,
  GROUP_CONCAT(${T} ORDER BY ${T} SEPARATOR ',') AS scan_times`;

const GROUP = `GROUP BY p.pcode, p.positioncode, p.pname, p.fname, p.lname, d.dprtmcode, d.dprtmname, ${D}`;
const ORDER = `ORDER BY scan_date, d.dprtmname, p.pcode`;

function where(range, { dept, q, pcode, scopeDepts, scopePcodes }) {
  const params = [toDb(range.from), toDb(range.to)];
  let sql = `${D} BETWEEN ? AND ?`;
  if (pcode) { sql += ' AND p.pcode = ?'; params.push(pcode); }
  if (scopePcodes) { // ผู้ใช้ทั่วไป (ไม่ได้ตั้งสิทธิ์): เห็นเฉพาะข้อมูลของตนเอง
    if (!scopePcodes.length) sql += ' AND 1=0';
    else { sql += ' AND p.pcode IN (?)'; params.push(scopePcodes); }
  }
  if (scopeDepts) { // จำกัดตามสิทธิ์ (null = เห็นทุกหน่วยงาน)
    if (!scopeDepts.length || (dept && !scopeDepts.includes(String(dept)))) sql += ' AND 1=0';
    else if (!dept) { sql += ' AND p.dprtmcode IN (?)'; params.push(scopeDepts); }
  }
  if (dept) { sql += ' AND p.dprtmcode = ?'; params.push(dept); }
  if (q) {
    const like = `%${q}%`;
    sql += ` AND (p.pcode LIKE ? OR p.fname LIKE ? OR p.lname LIKE ? OR CONCAT(IFNULL(p.fname,''),' ',IFNULL(p.lname,'')) LIKE ?)`;
    params.push(like, like, like, like);
  }
  return { sql, params };
}

// กรองประเภทวัน: official = เฉพาะวันราชการ | off = เฉพาะวันหยุด/นอกเวลาราชการ
async function dayFilter(range, dayType) {
  if (dayType !== 'official' && dayType !== 'off') return { sql: '', params: [] };
  const hol = Object.keys(await getHolidays(range.from, range.to)).map(toDb);
  const parts = [];
  if (cfg.officialExcludeWeekends) parts.push(`DAYOFWEEK(${D}) IN (1,7)`);
  if (hol.length) parts.push(`${D} IN (?)`);
  const off = parts.length ? `(${parts.join(' OR ')})` : '0=1';
  return { sql: dayType === 'off' ? ` AND ${off}` : ` AND NOT ${off}`, params: hol.length ? [hol] : [] };
}
async function buildWhere(range, o) {
  const w = where(range, o);
  const f = await dayFilter(range, o.dayType);
  return { sql: w.sql + f.sql, params: [...w.params, ...f.params] };
}

const hhmmss = (t) => (t ? String(t).slice(-8).replace(/^(\d{2}:\d{2})$/, '$1:00') : null);

function mapRow(r) {
  const times = (r.scan_times || '').split(',').filter(Boolean).map(hhmmss);
  const count = Number(r.scan_count);
  return {
    pcode: r.pcode,
    positioncode: r.positioncode,
    fullName: (r.full_name || '').trim(),
    dprtmcode: r.dprtmcode,
    dprtmname: r.dprtmname || '-',
    scanDate: fromDb(String(r.scan_date).slice(0, 10)),
    firstIn: hhmmss(r.first_in),
    lastOut: count > 1 ? hhmmss(r.last_out) : null, // สแกนครั้งเดียว = ยังไม่มีเวลาออก
    scanCount: count,
    scanTimes: times,
  };
}

// ---------- Public API ----------
async function getReport(o) {
  const range = getRange(o.type, o.value);
  const w = await buildWhere(range, o);
  const [[s]] = await pool.query(
    `SELECT COUNT(DISTINCT p.pcode) AS staff, COUNT(*) AS scans,
            COUNT(DISTINCT CONCAT(p.pcode, '|', ${D})) AS records
     ${FROM} WHERE ${w.sql}`,
    w.params
  );
  const [rows] = await pool.query(
    `${SELECT} ${FROM} WHERE ${w.sql} ${GROUP} ${ORDER} LIMIT ? OFFSET ?`,
    [...w.params, o.pageSize, (o.page - 1) * o.pageSize]
  );
  const total = Number(s.records);
  const summary = { staff: Number(s.staff), scans: Number(s.scans), records: total };
  if (o.counts) { // นับทันเวลา/สายทั้งช่วง (ข้ามถ้าข้อมูลเยอะเกิน 20,000 รายการ)
    if (total <= 20000) {
      const all = await getAllRows({ range, dept: o.dept, q: o.q, dayType: o.dayType, scopeDepts: o.scopeDepts, scopePcodes: o.scopePcodes });
      const c = (official, st) => all.filter((r) => r.isOfficial === official && r.status === st).length;
      // ontime/late = นับเฉพาะวันราชการ (ใช้คิดเงิน) | offOntime/offLate = วันหยุด/นอกเวลาราชการ (แยกต่างหาก)
      summary.ontime = c(true, 'ontime'); summary.late = c(true, 'late');
      summary.offOntime = c(false, 'ontime'); summary.offLate = c(false, 'late');
    } else { Object.assign(summary, { ontime: null, late: null, offOntime: null, offLate: null }); }
  }
  return {
    range,
    summary,
    rows: await enrich(rows.map(mapRow)),
    pagination: { page: o.page, pageSize: o.pageSize, total, totalPages: Math.max(1, Math.ceil(total / o.pageSize)) },
  };
}

// ดึงทั้งหมด (ใช้กับ Export / Print / หน้ารายละเอียด) จำกัดสูงสุด 200,000 แถว
async function getAllRows({ range, dept, q, pcode, dayType, scopeDepts, scopePcodes }) {
  const w = await buildWhere(range, { dept, q, pcode, dayType, scopeDepts, scopePcodes });
  const [rows] = await pool.query(`${SELECT} ${FROM} WHERE ${w.sql} ${GROUP} ${ORDER} LIMIT 200000`, w.params);
  return enrich(rows.map(mapRow));
}

module.exports = { getReport, getAllRows, getRange, isDate, todayStr, addDays, toDb, fromDb, D, FROM, pad };
