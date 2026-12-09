/*
 * กติกาประเมินการทันเวลา (แยกการสแกนเป็น เข้าเวร / ออกเวร / ต่อเวร)
 *
 * เวลาเริ่มเวร: เช้า 08:00 · บ่าย 16:00 · ดึก 00:00 (เวรละ 8 ชั่วโมง)
 * ทันเวลา (ตามที่กำหนด): เช้า 07:30:00–08:15:59 · บ่าย 15:30:00–16:15:59 · ดึก 23:30:00–00:15:59
 * หลังจากนั้นถึงเพดาน (lateUntil) = สาย · มาก่อนเวลา นับเป็นทันเวลา
 *
 * ช่วงเวลาทั้งหมดของวัน (แก้ได้ที่ตาราง SHIFTS; หน่วย = วินาทีนับจาก 00:00, [เริ่ม, สิ้นสุด)):
 *   00:00–00:15:59 ดึก ทันเวลา | 00:16–04:59 ดึก สาย
 *   05:00–08:15:59 เช้า ทันเวลา | 08:16–11:59 เช้า สาย
 *   12:00–16:15:59 บ่าย ทันเวลา | 16:16–19:59 บ่าย สาย
 *   20:00–23:59 ดึก ทันเวลา (มาก่อนเข้าเวรดึกของวันถัดไป)
 *
 * การแยกการสแกน (segment) — อ่านเรียงตามเวลาต่อเนื่องข้ามวัน:
 *   - ไม่มีเวรที่เปิดอยู่  -> สแกนนี้คือ "เข้าเวร" ประเมินตามช่วงเวลาข้างบน
 *   - มีเวรเปิดอยู่ และสแกนอยู่กลางเวร -> สแกนซ้ำ/พัก ไม่ประเมิน
 *   - สแกนใกล้/หลังเวลาเลิกเวร (เลิกเวร -60 นาที ถึง +4 ชั่วโมง เผื่อทำงานเกินเวลา):
 *       ถ้ามีสแกนถัดไปใกล้เวลาเลิกของเวรถัดไป (-30 ถึง +45 นาที) = "ต่อเวร"
 *         (ออกเวรเดิมและเข้าเวรถัดไปทันที เช่น บ่ายต่อดึก ประเมินเป็นการเข้าเวรถัดไป)
 *       มิฉะนั้น = "ออกเวร" ไม่ประเมิน (จึงไม่ถูกนับว่าสาย)
 *   - เวรที่เปิดค้างและไม่มีการสแกนออก จะถูกปิดเมื่อเลยเวลาเลิก +4 ชั่วโมง (สแกนถัดไปจึงนับเป็นการเข้าเวรใหม่)
 */
const H = 3600, M = 60, LEN = 8 * H;

const SHIFTS = [
  { code: 'night', name: 'เวรดึก', bands: [[0, 16 * M, 'ontime'], [16 * M, 5 * H, 'late'], [20 * H, 24 * H, 'ontime']] },
  { code: 'morning', name: 'เวรเช้า', bands: [[5 * H, 8 * H + 16 * M, 'ontime'], [8 * H + 16 * M, 12 * H, 'late']] },
  { code: 'afternoon', name: 'เวรบ่าย', bands: [[12 * H, 16 * H + 16 * M, 'ontime'], [16 * H + 16 * M, 20 * H, 'late']] },
];
const DEF = { morning: { start: 8 * H, next: 'afternoon' }, afternoon: { start: 16 * H, next: 'night' }, night: { start: 0, next: 'morning' } };

const STATUS_TEXT = { ontime: 'ทันเวลา', late: 'สาย', exit: 'ไม่ประเมิน (ออกเวร)' };
const SHIFT_NAME = Object.fromEntries(SHIFTS.map((s) => [s.code, s.name]));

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
  const res = ev.map(() => ({ role: 'mid', shift: null, status: null, continued: false }));
  let open = null; // { shift, end }
  for (let i = 0; i < ev.length; i++) {
    const e = ev[i], r = res[i];
    if (open) {
      if (e.t > open.end + EXIT_AFTER) open = null; // เวรค้างโดยไม่มีสแกนออก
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

module.exports = { segment, classifyArrival, STATUS_TEXT, SHIFT_NAME, toSec };
