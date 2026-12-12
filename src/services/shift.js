/*
 * กติกาประเมินการทันเวลา (แยกการสแกนเป็น เข้าเวร / ออกเวร / ต่อเวร)
 *
 * เวลาเริ่มเวร: เช้า 08:00 · บ่าย 16:00 · ดึก 00:00 (เวรละ 8 ชั่วโมง)
 * ทันเวลา (ตามที่กำหนด): เช้า 07:30:00–08:15:59 · บ่าย 15:30:00–16:15:59 · ดึก 23:30:00–00:15:59
 * หลังจากนั้น = สาย (จนถึงช่วงมาก่อนเวลาของเวรถัดไป)
 *
 * ช่วงเวลาทั้งหมดของวัน (แก้ได้ที่ตาราง SHIFTS; หน่วย = วินาทีนับจาก 00:00, [เริ่ม, สิ้นสุด)):
 *   ดึก   ทันเวลา 22:30–00:15:59 (มาก่อนได้ 1 ชม.)  | สาย 00:16–06:29
 *   เช้า  ทันเวลา 06:30–08:15:59 (มาก่อนได้ 1 ชม.)  | สาย 08:16–14:29
 *   บ่าย  ทันเวลา 14:30–16:15:59 (มาก่อนได้ 1 ชม.)  | สาย 16:16–22:29
 * คือ "มาก่อนเวลาเปิดสแกนได้ไม่เกิน 1 ชั่วโมง" นับเป็นทันเวลา; การสแกนที่ไกลจากเวรถัดไปกว่านั้น
 * ถือเป็นการมาสายของเวรก่อนหน้า (เช่น สแกนครั้งแรกตอน 12:06 = สายเวรเช้า ไม่ใช่มาก่อนเวรบ่าย)
 *
 * การแยกการสแกน (segment) — อ่านเรียงตามเวลาต่อเนื่องข้ามวัน:
 *   - ไม่มีเวรที่เปิดอยู่  -> สแกนนี้คือ "เข้าเวร" ประเมินตามช่วงเวลาข้างบน
 *   - มีเวรเปิดอยู่ และสแกนอยู่กลางเวร -> สแกนซ้ำ/พัก ไม่ประเมิน
 *   - สแกนใกล้/หลังเวลาเลิกเวร (เลิกเวร -60 นาที ถึง +4 ชั่วโมง เผื่อทำงานเกินเวลา):
 *       ถ้ามีสแกนถัดไปใกล้เวลาเลิกของเวรถัดไป (-30 ถึง +45 นาที) = "ต่อเวร"
 *         (ออกเวรเดิมและเข้าเวรถัดไปทันที เช่น บ่ายต่อดึก ประเมินเป็นการเข้าเวรถัดไป)
 *       มิฉะนั้น = "ออกเวร" ไม่ประเมิน (จึงไม่ถูกนับว่าสาย)
 *   - ต่อเวรโดยไม่มีสแกนส่งเวร: เช้าต่อบ่ายออกราว 24:00, บ่ายต่อดึกออกราว 08:00 ถือเป็น "ออกเวร" (ระบุว่าไม่มีสแกนส่งเวร)
 *   - เวรที่เปิดค้างและไม่มีการสแกนออก จะถูกปิดเมื่อเลยเวลาเลิก +4 ชั่วโมง (สแกนถัดไปจึงนับเป็นการเข้าเวรใหม่)
 */
const H = 3600, M = 60, LEN = 8 * H;

const SHIFTS = [
  { code: 'night', name: 'เวรดึก', bands: [[0, 16 * M, 'ontime'], [16 * M, 6 * H + 30 * M, 'late'], [22 * H + 30 * M, 24 * H, 'ontime']] },
  { code: 'morning', name: 'เวรเช้า', bands: [[6 * H + 30 * M, 8 * H + 16 * M, 'ontime'], [8 * H + 16 * M, 14 * H + 30 * M, 'late']] },
  { code: 'afternoon', name: 'เวรบ่าย', bands: [[14 * H + 30 * M, 16 * H + 16 * M, 'ontime'], [16 * H + 16 * M, 22 * H + 30 * M, 'late']] },
];
const DEF = { morning: { start: 8 * H, next: 'afternoon' }, afternoon: { start: 16 * H, next: 'night' }, night: { start: 0, next: 'morning' } };

const STATUS_TEXT = { ontime: 'ทันเวลา', late: 'สาย', exit: 'ไม่ประเมิน (ออกเวร)' };
const SHIFT_NAME = Object.fromEntries(SHIFTS.map((s) => [s.code, s.name]));

// ต่อเวรโดยไม่สแกนตอนส่งเวร (สแกนแค่เข้าและออกสุดท้าย) รองรับเฉพาะ เช้าต่อบ่าย และ บ่ายต่อดึก
const IMPLIED_CHAIN = { morning: 'afternoon', afternoon: 'night' };
const EXIT_BEFORE = 60 * M, EXIT_AFTER = 4 * H, HAND_BEFORE = 30 * M, HAND_AFTER = 45 * M;

const toSec = (t) => {
  const [h = 0, m = 0, s = 0] = String(t).split(':').map(Number);
  return h * H + m * M + s;
};

function classifyArrival(sec) {
  for (const sh of SHIFTS) for (const [a, b, st] of sh.bands) if (sec >= a && sec < b) return { shift: sh.code, status: st };
  return null;
}

// เวลาเลิกเวร (วินาทีสัมบูรณ์) ของเวรที่เข้าจากการสแกน e = { t: วินาทีสัมบูรณ์, sec: วินาทีของวัน }
function instanceEnd(shift, e) {
  let start = e.t - e.sec + DEF[shift].start;
  if (shift === 'night' && e.sec >= 12 * H) start += 24 * H; // มาก่อนเวรดึกของวันถัดไป
  return start + LEN;
}

/**
 * events เรียงตามเวลา: [{ t, sec }] -> คืน [{ role: 'in'|'out'|'mid', shift, status, continued }]
 */
function segment(ev) {
  const res = ev.map(() => ({ role: 'mid', shift: null, status: null, continued: false, implied: false }));
  let open = null; // { shift, end }
  for (let i = 0; i < ev.length; i++) {
    const e = ev[i], r = res[i];
    if (open) {
      if (e.t > open.end + EXIT_AFTER) {
        // เลยเวลาออกเวรแรกไปแล้ว: ถ้าตรงกับเวลาเลิกของ "เวรที่ต่อกัน" (เช่น เข้าบ่าย 15:55 ออก 08:30 หลังดึก)
        // ให้ถือเป็นการออกเวรหลังต่อเวร ไม่ใช่การเข้าเวรใหม่ (ไม่งั้นจะถูกนับว่า "สายเวรเช้า")
        const nxt = IMPLIED_CHAIN[open.shift], end2 = open.end + LEN;
        if (nxt && e.t >= end2 - EXIT_BEFORE && e.t <= end2 + EXIT_AFTER) {
          Object.assign(r, { role: 'out', shift: nxt, implied: true }); open = null; continue;
        }
        open = null; // เวรค้างโดยไม่มีสแกนออก
      }
      else if (e.t < open.end - EXIT_BEFORE) { r.shift = open.shift; continue; } // สแกนกลางเวร
      else {
        const nextShift = DEF[open.shift].next;
        const arr = classifyArrival(e.sec);
        const nextEnd = open.end + LEN, nx = ev[i + 1];
        const handover = arr && arr.shift === nextShift && nx && nx.t >= nextEnd - HAND_BEFORE && nx.t <= nextEnd + HAND_AFTER;
        if (handover) { Object.assign(r, { role: 'in', shift: nextShift, status: arr.status, continued: true }); open = { shift: nextShift, end: nextEnd }; }
        else { Object.assign(r, { role: 'out', shift: open.shift }); open = null; }
        continue;
      }
    }
    const arr = classifyArrival(e.sec);
    if (!arr) continue;
    Object.assign(r, { role: 'in', shift: arr.shift, status: arr.status });
    open = { shift: arr.shift, end: instanceEnd(arr.shift, e) };
  }
  return res;
}

/**
 * โหมด office (แพทย์ / เวลาราชการ) — ตั้งค่าต่อหน่วยงานในหน้า “ตั้งค่าสิทธิ์”
 *   ประเมิน "การสแกนเข้างานเช้า" ครั้งเดียวต่อวัน = สแกนแรกในช่วง 06:30–14:29
 *     ทันเวลาถ้าไม่เกิน 08:15:59 · สายถ้าหลังจากนั้น (เช่น 09:33, 12:06 = สายเวรเช้า)
 *   การสแกนอื่นทั้งหมดของวัน (ก่อน 06:30, หลังสแกนเข้างานแล้ว, หรือหลัง 14:30 เช่น 17:15, 19:31)
 *   ถือเป็นการสแกนอื่น/On-call ไม่ประเมิน — แพทย์ที่เข้า-ออกเวลา On-call จะไม่ถูกนับว่าสาย
 */
const OFFICE_FROM = 6 * H + 30 * M, OFFICE_TO = 14 * H + 30 * M, OFFICE_ONTIME_END = 8 * H + 16 * M;
function officeDuties(events) {
  let arrived = false;
  return events.map((e) => {
    if (!arrived && e.sec >= OFFICE_FROM && e.sec < OFFICE_TO) {
      arrived = true;
      return { time: e.time, kind: 'in', shift: 'morning', status: e.sec < OFFICE_ONTIME_END ? 'ontime' : 'late', continued: false };
    }
    return { time: e.time, kind: 'other', shift: null, status: null, continued: false };
  });
}

module.exports = { officeDuties, segment, classifyArrival, STATUS_TEXT, SHIFT_NAME, toSec };
