const ExcelJS = require('exceljs');

const HEAD = ['ลำดับ', 'รหัสเจ้าหน้าที่', 'ชื่อ-นามสกุล', 'หน่วยงาน', 'วันที่สแกน', 'ประเภทวัน', 'เวลาเข้าแรก', 'เวลาออกล่าสุด', 'จำนวนครั้งที่สแกน', 'สถานะ', 'รายละเอียดเวร', 'รายการเวลาสแกนทั้งหมด'];
const MONTHS = ['มกราคม','กุมภาพันธ์','มีนาคม','เมษายน','พฤษภาคม','มิถุนายน','กรกฎาคม','สิงหาคม','กันยายน','ตุลาคม','พฤศจิกายน','ธันวาคม'];

const thaiDate = (s) => { if (!s) return '-'; const [y, m, d] = s.split('-'); return `${d}/${m}/${+y + 543}`; };

function thaiTitle(type, value) {
  if (type === 'day') { const [y, m, d] = value.split('-'); return `รายงานผลลงเวลาเจ้าหน้าที่ ประจำวันที่ ${+d} ${MONTHS[+m - 1]} ${+y + 543}`; }
  if (type === 'month') { const [y, m] = value.split('-'); return `รายงานผลลงเวลาเจ้าหน้าที่ ประจำเดือน${MONTHS[+m - 1]} ${+y + 543}`; }
  if (type === 'range') {
    const f = (s) => { const [y, m, d] = s.split('-'); return `${+d} ${MONTHS[+m - 1]} ${+y + 543}`; };
    const [a, b] = value.split('_');
    return a === b ? `รายงานผลลงเวลาเจ้าหน้าที่ ประจำวันที่ ${f(a)}` : `รายงานผลลงเวลาเจ้าหน้าที่ ระหว่างวันที่ ${f(a)} ถึง ${f(b)}`;
  }
  return `รายงานผลลงเวลาเจ้าหน้าที่ ประจำปี ${+value + 543}`;
}

// รายละเอียดเวรของวัน เช่น "เวรบ่าย 17:09:00 สาย" / "ออกเวรดึก 07:58:00"
const dutyList = (r) => (r.duties || []).map((d) => (d.kind === 'in'
  ? `${d.shiftName} ${d.time} ${d.statusText}${d.continued ? ' (ต่อเวร)' : ''}`
  : d.kind === 'other' ? `สแกนอื่น/On-call ${d.time}` : `ออก${d.shiftName} ${d.time}${d.implied ? ' (ต่อเวร ไม่มีสแกนส่งเวร)' : ''}`));
const toLine = (r, i, sep = ' | ') => [i + 1, r.pcode, r.fullName, r.dprtmname, thaiDate(r.scanDate), r.dayTypeText || '', r.firstIn || '-', r.lastOut || '-', r.scanCount, r.statusText || '-', dutyList(r).join(sep), r.scanTimes.join(', ')];

// กันสูตรใน Excel (CSV injection)
const safe = (v) => (typeof v === 'string' && v !== '-' && /^[=+\-@]/.test(v) ? "'" + v : v);

function summarize(rows) {
  const m = new Map();
  for (const r of rows) {
    let s = m.get(r.pcode);
    if (!s) m.set(r.pcode, (s = { pcode: r.pcode, name: r.fullName, dept: r.dprtmname, od: 0, oOn: 0, oLate: 0, oDOn: 0, oDLate: 0, fd: 0, fDOn: 0, fDLate: 0 }));
    if (r.isOfficial) {
      s.od++; s.oDOn += r.dutyOntime || 0; s.oDLate += r.dutyLate || 0;
      if (r.status === 'ontime') s.oOn++;
      if (r.status === 'late') s.oLate++;
    } else { s.fd++; s.fDOn += r.dutyOntime || 0; s.fDLate += r.dutyLate || 0; }
  }
  return [...m.values()].sort((x, y) => x.dept.localeCompare(y.dept, 'th') || x.pcode.localeCompare(y.pcode));
}

function toCsv(rows) {
  const esc = (v) => { v = String(safe(v) ?? ''); return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  const lines = [HEAD, ...rows.map((r, i) => toLine(r, i))].map((l) => l.map(esc).join(','));
  return '\uFEFF' + lines.join('\r\n'); // BOM ให้ Excel อ่านภาษาไทยถูกต้อง
}

async function toXlsx(rows, { type, value }, res) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Attendance Report';
  const ws = wb.addWorksheet('รายงานลงเวลา', { views: [{ state: 'frozen', ySplit: 3 }], pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  ws.mergeCells(1, 1, 1, HEAD.length);
  ws.getCell('A1').value = thaiTitle(type, value);
  ws.getCell('A1').font = { name: 'Tahoma', size: 14, bold: true, color: { argb: 'FF12304A' } };
  ws.getCell('A1').alignment = { horizontal: 'center' };
  ws.mergeCells(2, 1, 2, HEAD.length);
  ws.getCell('A2').value = `พิมพ์เมื่อ ${new Date().toLocaleString('th-TH')}  |  ทั้งหมด ${rows.length} รายการ`;
  ws.getCell('A2').alignment = { horizontal: 'center' };
  ws.getCell('A2').font = { name: 'Tahoma', size: 10, color: { argb: 'FF5B6B78' } };

  const h = ws.getRow(3);
  HEAD.forEach((t, i) => (h.getCell(i + 1).value = t));
  h.eachCell((c) => {
    c.font = { name: 'Tahoma', bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF12304A' } };
    c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    c.border = { bottom: { style: 'thin' } };
  });
  rows.forEach((r, i) => {
    const row = ws.addRow(toLine(r, i, '\n').map(safe));
    row.font = { name: 'Tahoma', size: 10 };
    [1, 2, 5, 7, 8, 9, 10].forEach((c) => (row.getCell(c).alignment = { horizontal: 'center', vertical: 'top' }));
    [11, 12].forEach((c) => (row.getCell(c).alignment = { wrapText: true, vertical: 'top' }));
    // ทันเวลา = ตัวอักษรสีเขียว, สาย = สีแดง
    if (r.status === 'ontime') row.getCell(10).font = { name: 'Tahoma', size: 10, bold: true, color: { argb: 'FF15803D' } };
    if (r.status === 'late') row.getCell(10).font = { name: 'Tahoma', size: 10, bold: true, color: { argb: 'FFDC2626' } };
  });
  [7, 15, 26, 26, 13, 24, 12, 13, 12, 18, 34, 48].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  ws.autoFilter = { from: { row: 3, column: 1 }, to: { row: 3, column: HEAD.length } };

  // ชีตสรุปรายบุคคล: แยกวันราชการ (ใช้คิดเงิน) ออกจากวันหยุด/นอกเวลาราชการ
  const sh = wb.addWorksheet('สรุปรายบุคคล', { views: [{ state: 'frozen', ySplit: 3 }] });
    sh.getCell('A1').value = 'สรุปรายบุคคล — ' + thaiTitle(type, value).replace('รายงานผลลงเวลาเจ้าหน้าที่ ', '');
  sh.getCell('A1').font = { name: 'Tahoma', size: 14, bold: true, color: { argb: 'FF12304A' } };
  sh.getCell('A1').alignment = { horizontal: 'center' };
  sh.getCell('A2').value = 'วันราชการ = ไม่ใช่วันหยุดตาราง holiday และไม่ใช่เสาร์-อาทิตย์ · นับรายวัน (วันที่มีเวรสาย = นับเป็นวันสาย) และรายเวร (วันเดียวอาจมีหลายเวร เช่น บ่ายต่อดึก) · วันหยุดแยกต่างหาก';
  sh.getCell('A2').alignment = { horizontal: 'center' };
  sh.getCell('A2').font = { name: 'Tahoma', size: 10, color: { argb: 'FF5B6B78' } };
  const SH = ['รหัส', 'ชื่อ-นามสกุล', 'หน่วยงาน', 'วันราชการที่มาปฏิบัติงาน', 'วันที่ทันเวลา', 'วันที่สาย', 'เวรที่ทันเวลา', 'เวรที่สาย', 'วันหยุด/นอกเวลาราชการ (วัน)', 'เวรที่ทันเวลา', 'เวรที่สาย'];
  sh.mergeCells(1, 1, 1, SH.length); sh.mergeCells(2, 1, 2, SH.length);
  const hr = sh.getRow(3);
  SH.forEach((t, i) => (hr.getCell(i + 1).value = t));
  hr.eachCell((c) => {
    c.font = { name: 'Tahoma', bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF12304A' } };
    c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  });
  summarize(rows).forEach((s) => {
    const row = sh.addRow([s.pcode, s.name, s.dept, s.od, s.oOn, s.oLate, s.oDOn, s.oDLate, s.fd, s.fDOn, s.fDLate]);
    row.font = { name: 'Tahoma', size: 10 };
    [1, 4, 5, 6, 7, 8, 9, 10, 11].forEach((c) => (row.getCell(c).alignment = { horizontal: 'center' }));
    if (s.oLate) row.getCell(6).font = { name: 'Tahoma', size: 10, bold: true, color: { argb: 'FFDC2626' } };
    if (s.oDLate) row.getCell(8).font = { name: 'Tahoma', size: 10, bold: true, color: { argb: 'FFDC2626' } };
    if (s.oOn) row.getCell(5).font = { name: 'Tahoma', size: 10, bold: true, color: { argb: 'FF15803D' } };
    if (s.oDOn) row.getCell(7).font = { name: 'Tahoma', size: 10, bold: true, color: { argb: 'FF15803D' } };
  });
  [12, 28, 26, 16, 12, 10, 12, 10, 18, 12, 10].forEach((w, i) => (sh.getColumn(i + 1).width = w));
  await wb.xlsx.write(res);
  res.end();
}

module.exports = { toCsv, toXlsx, thaiTitle };
