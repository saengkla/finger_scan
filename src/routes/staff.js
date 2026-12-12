const router = require('express').Router();
const pool = require('../db');
const svc = require('../services/report');

// GET /api/staff/:pcode?from=YYYY-MM-DD&to=YYYY-MM-DD  (ค่าเริ่มต้น = เดือนปัจจุบัน)
router.get('/:pcode', async (req, res, next) => {
  try {
    const pcode = String(req.params.pcode).slice(0, 30);
    const t = svc.todayStr();
    const from = svc.isDate(req.query.from) ? req.query.from : `${t.slice(0, 7)}-01`;
    const to = svc.isDate(req.query.to) ? req.query.to : t;
    if (to < from) return res.status(400).json({ message: 'วันที่สิ้นสุดต้องไม่น้อยกว่าวันที่เริ่มต้น' });
    if ((new Date(to) - new Date(from)) / 864e5 > 366) return res.status(400).json({ message: 'เลือกช่วงวันที่ได้ไม่เกิน 1 ปี' });

    const [[info]] = await pool.query(
      `SELECT p.pcode, p.hn, p.pname, p.fname, p.lname, p.type, p.start_date, p.finish_date, p.p_status,
              p.dprtmcode, d.dprtmname, pos.positionname
       FROM p_psn p
       LEFT JOIN psn_dprtm d ON d.dprtmcode = p.dprtmcode
       LEFT JOIN psn_position pos ON pos.positioncode = p.positioncode
       WHERE p.pcode = ? LIMIT 1`, [pcode]);
    if (!info) return res.status(404).json({ message: 'ไม่พบเจ้าหน้าที่รหัสนี้' });

    const sc = req.scope;
    if (!sc.all && !sc.depts.includes(String(info.dprtmcode)))
      return res.status(403).json({ message: 'ไม่มีสิทธิ์ดูข้อมูลเจ้าหน้าที่นอกหน่วยงานของคุณ (หรือหน่วยงานที่ได้รับสิทธิ์)' });

    const days = await svc.getAllRows({ range: { from, to }, pcode });
    res.json({
      staff: {
        pcode: info.pcode,
        fullName: `${info.pname || ''}${info.fname || ''} ${info.lname || ''}`.trim(),
        hn: info.hn, type: info.type, status: info.p_status,
        dprtmcode: info.dprtmcode, dprtmname: info.dprtmname || '-',
        positionname: info.positionname || '-',
        startDate: info.start_date, finishDate: info.finish_date,
      },
      range: { from, to },
      summary: { days: days.length, scans: days.reduce((a, b) => a + b.scanCount, 0) },
      days,
    });
  } catch (e) { next(e); }
});

module.exports = router;
