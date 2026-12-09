/*
 * สถิติสำหรับ Dashboard: คำนวณจาก "คน-วัน" โดยใช้กติกาเดียวกับรายงาน (shift.js)
 * - วันราชการ (ใช้คิดเงิน) นับแยกจากวันหยุด/นอกเวลาราชการ
 * - เปอร์เซ็นต์ = ทันเวลา หรือ สาย ÷ (ทันเวลา + สาย)  โดย "ออกเวร (ไม่ประเมิน)" ไม่นำมาคิด
 * ดึงข้อมูลครั้งเดียวแล้วคำนวณในหน่วยความจำ (ไม่ดึงรายการเวลาสแกนทั้งหมด จึงเบากว่าหน้ารายงาน)
 */
const pool = require('../db');
const cfg = require('../config');
const { FROM, D } = require('./report');
const { toDb, fromDb, addDays } = require('./dates');
const { judge } = require('./shift');
const { getHolidays, dayTypeOf } = require('./attendance');

const T = 'c.' + cfg.timeCol;
const t8 = (t) => (t ? String(t).slice(-8) : null);
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);
const blank = () => ({ days: 0, ontime: 0, late: 0, exit: 0 });
const bump = (o, st) => { o.days++; if (st === 'ontime') o.ontime++; else if (st === 'late') o.late++; else o.exit++; };
const finish = (o) => { const ev = o.ontime + o.late; return { ...o, evaluated: ev, ontimePct: pct(o.ontime, ev), latePct: pct(o.late, ev) }; };

async function computeStats({ from, to, trendFrom, bucket }) {
  const [rows] = await pool.query(
    `SELECT p.pcode, CONCAT(IFNULL(p.pname,''), IFNULL(p.fname,''), ' ', IFNULL(p.lname,'')) AS full_name,
            d.dprtmcode, d.dprtmname, ${D} AS d, MIN(${T}) AS first_in, MAX(${T}) AS last_out, COUNT(*) AS cnt
     ${FROM} WHERE ${D} BETWEEN ? AND ?
     GROUP BY p.pcode, p.pname, p.fname, p.lname, d.dprtmcode, d.dprtmname, ${D}`,
    [toDb(addDays(trendFrom, -1)), toDb(to)]); // ถอยหลัง 1 วันเพื่อใช้แยกการออกเวรข้ามเที่ยงคืน

  const hol = await getHolidays(trendFrom, to);
  const lastOut = new Map();
  for (const r of rows) lastOut.set(`${String(r.pcode).trim()}|${fromDb(String(r.d).slice(0, 10))}`, t8(r.last_out));

  const prevMemo = new Map();
  const prevOf = (d) => prevMemo.get(d) ?? (prevMemo.set(d, addDays(d, -1)), prevMemo.get(d));

  const official = blank(), off = blank();
  const depts = new Map(), people = new Map(), trend = new Map(), staff = new Set();
  let scans = 0;

  for (const r of rows) {
    const date = fromDb(String(r.d).slice(0, 10));
    if (date < trendFrom) continue;
    const pcode = String(r.pcode).trim();
    const j = judge(t8(r.first_in), lastOut.get(`${pcode}|${prevOf(date)}`));
    const st = j ? j.status : 'exit';
    const isOfficial = dayTypeOf(date, hol[date]) === 'official';

    const key = bucket === 'month' ? date.slice(0, 7) : date;
    const tp = trend.get(key) || trend.set(key, { ontime: 0, late: 0, offOntime: 0, offLate: 0 }).get(key);
    if (st === 'ontime') isOfficial ? tp.ontime++ : tp.offOntime++;
    if (st === 'late') isOfficial ? tp.late++ : tp.offLate++;

    if (date < from) continue; // อยู่นอกช่วงที่เลือก (ใช้เฉพาะกราฟแนวโน้ม)
    staff.add(pcode); scans += Number(r.cnt);
    bump(isOfficial ? official : off, st);

    const dk = r.dprtmcode ?? '-';
    const dp = depts.get(dk) || depts.set(dk, { dprtmcode: dk, dprtmname: r.dprtmname || 'ไม่ระบุหน่วยงาน', staff: new Set(), o: blank(), f: blank() }).get(dk);
    dp.staff.add(pcode); bump(isOfficial ? dp.o : dp.f, st);

    const pp = people.get(pcode) || people.set(pcode, { pcode, name: (r.full_name || '').trim(), dprtmname: r.dprtmname || 'ไม่ระบุหน่วยงาน', o: blank(), f: blank() }).get(pcode);
    bump(isOfficial ? pp.o : pp.f, st);
  }

  const flat = (x) => ({ ...finish(x.o), offDays: x.f.days, offOntime: x.f.ontime, offLate: x.f.late });
  return {
    scannedStaff: staff.size, totalScans: scans,
    official: finish(official), off: finish(off),
    departments: [...depts.values()].map((x) => ({ dprtmcode: x.dprtmcode, dprtmname: x.dprtmname, staff: x.staff.size, ...flat(x) }))
      .sort((a, b) => a.dprtmname.localeCompare(b.dprtmname, 'th')),
    people: [...people.values()].map((x) => ({ pcode: x.pcode, name: x.name, dprtmname: x.dprtmname, ...flat(x) }))
      .sort((a, b) => b.late - a.late || a.pcode.localeCompare(b.pcode)),
    trend,
  };
}

// แคชสั้นๆ กันการคำนวณซ้ำเมื่อสลับหน้า/รีเฟรช
const cache = new Map();
async function getStats(args) {
  const key = JSON.stringify(args);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.t < 120000) return hit.v;
  const v = await computeStats(args);
  cache.set(key, { t: Date.now(), v });
  if (cache.size > 40) cache.delete(cache.keys().next().value);
  return v;
}

module.exports = { getStats };
