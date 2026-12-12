const router = require('express').Router();
const pool = require('../db');

// รายชื่อหน่วยงานสำหรับตัวกรอง
router.get('/departments', async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      `SELECT dprtmcode AS code, dprtmname AS name FROM psn_dprtm
       WHERE dprtmname IS NOT NULL AND dprtmname <> '' ORDER BY dprtmname`
    );
    const sc = req.scope, allow = sc.all ? null : sc.depts;
    res.json(allow ? rows.filter((r) => allow.includes(String(r.code))) : rows);
  } catch (e) { next(e); }
});

module.exports = router;
