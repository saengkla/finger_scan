const router = require('express').Router();
const pool = require('../db');

// รายชื่อหน่วยงานสำหรับตัวกรอง
router.get('/departments', async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      `SELECT dprtmcode AS code, dprtmname AS name FROM psn_dprtm
       WHERE dprtmname IS NOT NULL AND dprtmname <> '' ORDER BY dprtmname`
    );
    res.json(rows);
  } catch (e) { next(e); }
});

module.exports = router;
