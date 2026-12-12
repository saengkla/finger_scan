const path = require('path');
const express = require('express');
const helmet = require('helmet');
const compression = require('compression');
const cfg = require('./config');
const pool = require('./db');
const auth = require('./middleware/auth');
const withScope = require('./middleware/scope');
const access = require('./services/access');
const { router: authRouter, initMfa } = require('./routes/auth');

if (process.env.NODE_ENV === 'production' && (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 24)) {
  console.error('JWT_SECRET ต้องตั้งค่าและยาวอย่างน้อย 24 ตัวอักษร'); process.exit(1);
}

const app = express();
app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: false })); // หน้าเว็บโหลด Tailwind/Bootstrap จาก CDN
app.use(compression());
app.use(express.json({ limit: '100kb' }));

app.get('/api/health', async (req, res) => {
  try { await pool.query('SELECT 1'); res.json({ ok: true }); }
  catch (e) { res.status(503).json({ ok: false, message: e.message }); }
});

app.use('/api/auth', authRouter);
app.use('/api/admin', auth, require('./routes/admin'));
app.use('/api/dashboard', auth, withScope.lenient, require('./routes/dashboard'));
app.use('/api/report', auth, withScope, require('./routes/report'));
app.use('/api/staff', auth, withScope, require('./routes/staff'));
app.use('/api', auth, withScope, require('./routes/meta'));

app.use('/api', (req, res) => res.status(404).json({ message: 'ไม่พบ API ที่เรียก' }));
app.use(express.static(path.join(__dirname, '..', 'public')));

app.use((err, req, res, next) => {
  if (err.status) return res.status(err.status).json({ message: err.message });
  console.error(err);
  res.status(500).json({ message: 'เกิดข้อผิดพลาดในระบบ กรุณาลองใหม่อีกครั้ง' });
});

Promise.all([initMfa(), access.init()]).finally(() =>
  app.listen(cfg.port, async () => {
    console.log(`Attendance Report running on http://0.0.0.0:${cfg.port}`);
    try {
      if (!(await access.adminConfigured()))
        console.warn('[access] ⚠ ยังไม่มีผู้ดูแลระบบ (Admin) จึงเข้าหน้า “ตั้งค่าสิทธิ์” ไม่ได้ — ตั้ง ADMIN_LOGINS=<loginname> ใน .env แล้วรัน docker compose up -d --force-recreate หรือรัน: docker compose exec app node scripts/make-admin.js <loginname>');
    } catch { /* ไม่ขัดการเริ่มระบบ */ }
  })
);
