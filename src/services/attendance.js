const pool = require('../db');
const hosxp = require('../hosxpDb');
const cfg = require('../config');
const { toDb, fromDb, addDays, dow } = require('./dates');
const { segment, officeDuties, STATUS_TEXT, SHIFT_NAME, toSec } = require('./shift');
const access = require('./access');

const D = 'c.' + cfg.dateCol;
const T = 'c.' + cfg.timeCol;
const dayIdx = (d) => Math.floor(Date.parse(d + 'T00:00:00Z') / 86400000);
const hhmmss = (t) => String(t).slice(-8);

// วันหยุดจากตาราง holiday ของ HOSxP -> { 'YYYY-MM-DD': 'ชื่อวันหยุด' }
async function getHolidays(from, to) {
  try {
    const [rows] = await hosxp.query(
      'SELECT holiday_date AS d, day_name AS n FROM holiday WHERE holiday_date BETWEEN ? AND ?', [from, to]);
    return Object.fromEntries(rows.map((r) => [String(r.d).slice(0, 10), (r.n || 'วันหยุด').trim()]));
  } catch (e) {
    console.warn('[holiday] อ่านตาราง holiday ไม่ได้:', e.message);
    return {};
  }
}

// การสแกนทั้งหมดของแต่ละคน ตั้งแต่ 1 วันก่อนช่วงที่ขอ ถึง 1 วันหลังช่วงที่ขอ (ไม่ขึ้นกับตัวกรองของรายงาน)
// เพื่อให้แยก เข้าเวร/ออกเวร/ต่อเวร ข้ามเที่ยงคืนได้ถูกต้อง -> Map(pcode -> events เรียงตามเวลา)
async function getTimeline(pcodes, from, to) {
  const params = [toDb(addDays(from, -1)), toDb(addDays(to, 1))];
  let extra = '';
  if (pcodes.length <= 500) { extra = ' AND c.PCODE IN (?)'; params.push(pcodes); }
  const [res] = await pool.query(
    `SELECT c.PCODE AS pcode, ${D} AS d, GROUP_CONCAT(${T} ORDER BY ${T} SEPARATOR ',') AS ts
     FROM psn_checkinout c WHERE ${D} BETWEEN ? AND ?${extra} GROUP BY c.PCODE, ${D}`, params);
  const want = new Set(pcodes);
  const map = new Map();
  for (const r of res) {
    const pc = String(r.pcode).trim();
    if (!want.has(pc)) continue;
    const date = fromDb(String(r.d).slice(0, 10));
    const base = dayIdx(date) * 86400;
    if (!map.has(pc)) map.set(pc, []);
    for (const t of String(r.ts || '').split(',').filter(Boolean)) {
      const time = hhmmss(t), sec = toSec(time);
      map.get(pc).push({ date, time, sec, t: base + sec });
    }
  }
  for (const evs of map.values()) evs.sort((a, b) => a.t - b.t);
  return map;
}

// ประเภทวัน: official = วันราชการ | holiday = วันหยุดตาราง holiday | weekend = เสาร์-อาทิตย์
function dayTypeOf(date, holidayName) {
  if (holidayName) return 'holiday';
  if (cfg.officialExcludeWeekends && [0, 6].includes(dow(date))) return 'weekend';
  return 'official';
}
const dayText = (type, name) => (type === 'official' ? 'วันราชการ' : type === 'holiday' ? `วันหยุด: ${name}` : 'เสาร์-อาทิตย์');

/**
 * เติมประเภทวัน และรายการเวรของแต่ละแถว (person-day)
 *  r.duties = [{ time, kind: 'in'|'out', shift, shiftName, status, statusText, continued }]
 *  r.status = สายถ้ามีเวรใดสาย | ทันเวลาถ้ามีเวรที่เข้าและไม่สาย | exit (ไม่มีการเข้าเวรให้ประเมิน)
 *  r.dutyOntime / r.dutyLate = จำนวนเวรที่ทันเวลา/สายในวันนั้น (นับรายเวร)
 */
async function enrich(rows) {
  if (!rows.length) return rows;
  const dates = rows.map((r) => r.scanDate).sort();
  const from = dates[0], to = dates[dates.length - 1];
  const pcodes = [...new Set(rows.map((r) => String(r.pcode).trim()))];
  const [holidays, timeline, modes] = await Promise.all([getHolidays(from, to), getTimeline(pcodes, from, to), access.deptModes()]);

  const byPerson = new Map(); // pcode -> Map(date -> events ที่เป็น in/out)
  const rawByPerson = new Map(); // pcode -> Map(date -> การสแกนทั้งหมด) ใช้กับโหมด office
  for (const [pc, events] of timeline) {
    const seg = segment(events);
    const days = new Map(), raw = new Map();
    events.forEach((e, i) => {
      if (!raw.has(e.date)) raw.set(e.date, []);
      raw.get(e.date).push(e);
      if (seg[i].role === 'mid') return;
      if (!days.has(e.date)) days.set(e.date, []);
      days.get(e.date).push({ ...e, ...seg[i] });
    });
    byPerson.set(pc, days);
    rawByPerson.set(pc, raw);
  }

  for (const r of rows) {
    r.holiday = holidays[r.scanDate] || null;
    r.dayType = dayTypeOf(r.scanDate, r.holiday);
    r.isOfficial = r.dayType === 'official';
    r.dayTypeText = dayText(r.dayType, r.holiday);

    const pc = String(r.pcode).trim();
    // รูปแบบการประเมิน: รายบุคคล > ตำแหน่ง > หน่วยงาน > เวร 3 ผลัด
    r.evalMode = modes.get('psn:' + pc) || modes.get('pos:' + r.positioncode) || modes.get(String(r.dprtmcode)) || 'shift';
    const evs = r.evalMode === 'office'
      ? officeDuties(rawByPerson.get(pc)?.get(r.scanDate) || []).map((d) => ({ ...d, role: d.kind }))
      : byPerson.get(pc)?.get(r.scanDate) || [];
    r.duties = evs.map((e) => ({
      time: e.time, kind: e.role, shift: e.shift, shiftName: e.shift ? SHIFT_NAME[e.shift] : null,
      status: e.status, statusText: e.status ? STATUS_TEXT[e.status] : null, continued: e.continued, implied: !!e.implied,
    }));
    const ins = r.duties.filter((d) => d.kind === 'in');
    r.dutyOntime = ins.filter((d) => d.status === 'ontime').length;
    r.dutyLate = ins.filter((d) => d.status === 'late').length;
    const status = r.dutyLate ? 'late' : r.dutyOntime ? 'ontime' : 'exit';
    r.status = status;
    r.statusText = status === 'exit' && r.evalMode === 'office' ? 'ไม่ประเมิน (On-call)' : STATUS_TEXT[status];
    r.shift = (ins[0] || r.duties[0] || {}).shift || null;
    r.shiftName = r.shift ? SHIFT_NAME[r.shift] : null;
  }
  return rows;
}

module.exports = { enrich, getHolidays, dayTypeOf };
