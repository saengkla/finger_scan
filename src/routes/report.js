const router = require('express').Router();
const svc = require('../services/report');
const { toCsv, toXlsx } = require('../services/export');

function parse(q, scope) {
  const type = ['day', 'month', 'year', 'range'].includes(q.type) ? q.type : 'day';
  const t = svc.todayStr();
  const value = q.value || (type === 'day' ? t : type === 'month' ? t.slice(0, 7) : type === 'range' ? `${t}_${t}` : t.slice(0, 4));
  const clamp = (n, a, b, d) => Math.min(b, Math.max(a, parseInt(n, 10) || d));
  return {
    type, value,
    dept: q.dept ? String(q.dept).slice(0, 20) : '',
    q: q.q ? String(q.q).trim().slice(0, 100) : '',
    page: clamp(q.page, 1, 1e6, 1),
    pageSize: clamp(q.pageSize, 5, 200, 25),
    scopeDepts: scope.all ? null : scope.depts,
    scopePcodes: null,
    counts: q.counts === '1',
    dayType: ['official', 'off'].includes(q.dayType) ? q.dayType : '',
  };
}

// GET /api/report?type=day|month|year|range&value=(range = YYYY-MM-DD_YYYY-MM-DD)&value=...&dept=&q=&page=&pageSize=
router.get('/', async (req, res, next) => {
  try { res.json(await svc.getReport(parse(req.query, req.scope))); } catch (e) { next(e); }
});

// GET /api/report/export?format=csv|xlsx|json&...
router.get('/export', async (req, res, next) => {
  try {
    const o = parse(req.query, req.scope);
    const range = svc.getRange(o.type, o.value);
    const rows = await svc.getAllRows({ range, dept: o.dept, q: o.q, dayType: o.dayType, scopeDepts: o.scopeDepts, scopePcodes: o.scopePcodes });
    const format = ['csv', 'xlsx', 'json'].includes(req.query.format) ? req.query.format : 'csv';
    if (format === 'json') return res.json({ range, rows });
    const name = `attendance_${o.type}_${o.value}`;
    if (format === 'csv') {
      res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}.csv"` });
      return res.send(toCsv(rows));
    }
    res.set({
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${name}.xlsx"`,
    });
    await toXlsx(rows, o, res);
  } catch (e) { next(e); }
});

module.exports = router;
