const router = require('express').Router();
const svc = require('../services/report');
const { aggregate } = require('../services/dashboard');

// GET /api/dashboard?type=day|month|year&value=&dayType=official|off|all
router.get('/', async (req, res, next) => {
  try {
    const q = req.query;
    const type = ['day', 'month', 'year', 'range'].includes(q.type) ? q.type : 'day';
    const t = svc.todayStr();
    const value = q.value || (type === 'day' ? t : type === 'month' ? t.slice(0, 7) : type === 'range' ? `${t}_${t}` : t.slice(0, 4));
    const dayType = ['official', 'off', 'all'].includes(q.dayType) ? q.dayType : 'official';
    const sc = req.scope;
    // กราฟ/ตัวเลขรวม: ทุกคนเห็นทั้งหมด · รายบุคคล: จำกัดตามหน่วยงานที่มีสิทธิ์ (Admin/Supervisor เห็นทั้งหมด)
    res.json(await aggregate({ type, value, dayType, peopleDepts: sc.all ? null : sc.depts, scopeKind: sc.kind }));
  } catch (e) { next(e); }
});

module.exports = router;
