const pool = require('../db');
const cfg = require('../config');
const svc = require('./report');
const { getHolidays, dayTypeOf } = require('./attendance');
const { pad, addDays } = require('./dates');

const CACHE_MS = 60 * 1000;
const cache = new Map();

const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);
const blank = () => ({ records: 0, ontime: 0, late: 0, exit: 0, dutyOntime: 0, dutyLate: 0 });
const add = (o, r) => {
  o.records++;
  o.dutyOntime += r.dutyOntime || 0; // นับรายเวร (วันเดียวอาจมีหลายเวร เช่น บ่ายต่อดึก)
  o.dutyLate += r.dutyLate || 0;
  if (r.status === 'ontime') o.ontime++;
  else if (r.status === 'late') o.late++;
  else o.exit++; // ออกเวร/ไม่ประเมิน
};
// ร้อยละคิดจากรายการที่ "ประเมินได้" (ทันเวลา + สาย) ไม่รวมการสแกนออกเวร
const fin = (o) => {
  const ev = o.ontime + o.late;
  return { ...o, evaluated: ev, pctOn: pct(o.ontime, ev), pctLate: pct(o.late, ev) };
};

// แบ่งช่วงยาวเป็นทีละเดือน เพื่อไม่ให้เกินเพดาน 200,000 แถวต่อครั้ง
function monthChunks(range) {
  const out = [];
  let cur = range.from;
  while (cur <= range.to) {
    const [y, m] = cur.split('-').map(Number);
    const monthEnd = `${y}-${pad(m)}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`;
    out.push({ from: cur, to: monthEnd < range.to ? monthEnd : range.to });
    cur = addDays(monthEnd, 1);
  }
  return out;
}

const SHIFT_ORDER = ['morning', 'afternoon', 'night'];

/**
 * สรุปแดชบอร์ดตามช่วงเวลา (day | month | year)
 * dayType: official = เฉพาะวันราชการ (ค่าเริ่มต้น, ใช้คิดเงิน) | off = วันหยุด/นอกเวลาราชการ | all = ทุกวัน
 * รายปีประมวลผลทีละเดือนเพื่อไม่ให้เกินเพดาน 200,000 แถวต่อครั้ง
 */
async function aggregate({ type, value, dayType, scopeDepts = null, peopleDepts = null, scopeKind = 'all' }) {
  // ผลรวม (กราฟ/ตัวเลข) แคชแบบรวม แต่รายการรายบุคคลถูกกรองตามหน่วยงานของผู้ขอทุกครั้ง ไม่ปล่อยข้อมูลหน่วยงานอื่น
  const finish = (d) => {
    const ok = peopleDepts ? new Set(peopleDepts.map(String)) : null;
    return { ...d, scopeKind, peopleScoped: !!ok, people: ok ? d.people.filter((p) => ok.has(String(p.dprtmcode))) : d.people };
  };
  const key = `${type}|${value}|${dayType}|${scopeDepts ? [...scopeDepts].sort().join(',') : '*'}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.t < CACHE_MS) return finish(hit.data);

  const range = svc.getRange(type, value);
  const ranges = type === 'year' || type === 'range' ? monthChunks(range) : [range];
  const spanDays = (Date.parse(range.to) - Date.parse(range.from)) / 864e5 + 1;
  const monthly = type === 'year' || (type === 'range' && spanDays > 62); // ช่วงยาวเกิน ~2 เดือน สรุปแนวโน้มรายเดือน
  const inScope = (r) => dayType === 'all' || (dayType === 'official' ? r.isOfficial : !r.isOfficial);

  const total = blank(), off = blank();
  const staff = new Set(), staffAll = new Set();
  const depts = new Map(), shifts = new Map(), people = new Map(), trend = new Map();
  let truncated = false;

  for (const rg of ranges) {
    const rows = await svc.getAllRows({ range: rg, scopeDepts });
    if (rows.length >= 200000) truncated = true;
    for (const r of rows) {
      staffAll.add(r.pcode);
      if (!r.isOfficial) add(off, r);
      if (!inScope(r)) continue;
      staff.add(r.pcode);
      add(total, r);

      let d = depts.get(r.dprtmcode);
      if (!d) depts.set(r.dprtmcode, (d = { dprtmcode: r.dprtmcode, dprtmname: r.dprtmname, staffSet: new Set(), ...blank() }));
      d.staffSet.add(r.pcode); add(d, r);

      let p = people.get(r.pcode);
      if (!p) people.set(r.pcode, (p = { pcode: r.pcode, fullName: r.fullName, dprtmcode: r.dprtmcode, dprtmname: r.dprtmname, ...blank() }));
      add(p, r);

      for (const dd of r.duties || []) { // แยกตามเวร: นับเฉพาะการเข้าเวร (รวมต่อเวร)
        if (dd.kind !== 'in') continue;
        let s = shifts.get(dd.shift);
        if (!s) shifts.set(dd.shift, (s = { shift: dd.shift, name: dd.shiftName, ...blank() }));
        s.records++;
        if (dd.status === 'ontime') s.ontime++; else s.late++;
      }
      if (type !== 'day') {
        const k = monthly ? r.scanDate.slice(0, 7) : r.scanDate;
        let t = trend.get(k);
        if (!t) trend.set(k, (t = { key: k, ...blank() }));
        add(t, r);
      }
    }
  }

  let dayInfo = null, notScanned = null;
  if (type === 'day') {
    const holiday = (await getHolidays(value, value))[value] || null;
    dayInfo = { dayType: dayTypeOf(value, holiday), holiday };
    if (dayInfo.dayType === 'official') {
      const [[a]] = scopeDepts
        ? await pool.query(`SELECT COUNT(*) AS n FROM p_psn p WHERE ${cfg.activeSql} AND p.dprtmcode IN (?)`, [scopeDepts.length ? scopeDepts : ['']])
        : await pool.query(`SELECT COUNT(*) AS n FROM p_psn p WHERE ${cfg.activeSql}`);
      notScanned = Math.max(0, Number(a.n) - staffAll.size);
    }
  }

  const data = {
    type, value, dayType, range, dayInfo, truncated, trendUnit: type === 'day' ? null : monthly ? 'month' : 'day',
    summary: { staff: staff.size, ...fin(total), notScanned, off: fin(off) },
    byDept: [...depts.values()]
      .map(({ staffSet, ...d }) => ({ ...fin(d), staff: staffSet.size }))
      .sort((a, b) => String(a.dprtmname).localeCompare(String(b.dprtmname), 'th')),
    byShift: SHIFT_ORDER.filter((c) => shifts.has(c)).map((c) => fin(shifts.get(c))),
    trend: [...trend.values()].sort((a, b) => a.key.localeCompare(b.key)).map(fin),
    people: [...people.values()]
      .map(fin)
      .sort((a, b) => b.late - a.late || b.records - a.records || String(a.pcode).localeCompare(String(b.pcode))),
  };
  if (cache.size > 50) cache.clear();
  cache.set(key, { t: Date.now(), data });
  return finish(data);
}

module.exports = { aggregate };
