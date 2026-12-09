const pool = require('../db');
const cfg = require('../config');
const svc = require('./report');
const { getHolidays, dayTypeOf } = require('./attendance');
const { pad } = require('./dates');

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

const SHIFT_ORDER = ['morning', 'afternoon', 'night'];

/**
 * สรุปแดชบอร์ดตามช่วงเวลา (day | month | year)
 * dayType: official = เฉพาะวันราชการ (ค่าเริ่มต้น, ใช้คิดเงิน) | off = วันหยุด/นอกเวลาราชการ | all = ทุกวัน
 * รายปีประมวลผลทีละเดือนเพื่อไม่ให้เกินเพดาน 200,000 แถวต่อครั้ง
 */
async function aggregate({ type, value, dayType }) {
  const key = `${type}|${value}|${dayType}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.t < CACHE_MS) return hit.data;

  const range = svc.getRange(type, value);
  const ranges = type === 'year'
    ? Array.from({ length: 12 }, (_, i) => svc.getRange('month', `${value}-${pad(i + 1)}`))
    : [range];
  const inScope = (r) => dayType === 'all' || (dayType === 'official' ? r.isOfficial : !r.isOfficial);

  const total = blank(), off = blank();
  const staff = new Set(), staffAll = new Set();
  const depts = new Map(), shifts = new Map(), people = new Map(), trend = new Map();
  let truncated = false;

  for (const rg of ranges) {
    const rows = await svc.getAllRows({ range: rg });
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
      if (!p) people.set(r.pcode, (p = { pcode: r.pcode, fullName: r.fullName, dprtmname: r.dprtmname, ...blank() }));
      add(p, r);

      for (const dd of r.duties || []) { // แยกตามเวร: นับเฉพาะการเข้าเวร (รวมต่อเวร)
        if (dd.kind !== 'in') continue;
        let s = shifts.get(dd.shift);
        if (!s) shifts.set(dd.shift, (s = { shift: dd.shift, name: dd.shiftName, ...blank() }));
        s.records++;
        if (dd.status === 'ontime') s.ontime++; else s.late++;
      }
      if (type !== 'day') {
        const k = type === 'year' ? r.scanDate.slice(0, 7) : r.scanDate;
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
      const [[a]] = await pool.query(`SELECT COUNT(*) AS n FROM p_psn p WHERE ${cfg.activeSql}`);
      notScanned = Math.max(0, Number(a.n) - staffAll.size);
    }
  }

  const data = {
    type, value, dayType, range, dayInfo, truncated,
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
  return data;
}

module.exports = { aggregate };
