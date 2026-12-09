const cfg = require('../config');
const pad = (n) => String(n).padStart(2, '0');
const toDb = (s) => (s ? String(parseInt(s.slice(0, 4), 10) + cfg.yearOffset) + s.slice(4) : s);
const fromDb = (s) => (s ? String(parseInt(s.slice(0, 4), 10) - cfg.yearOffset) + s.slice(4, 10) : s);
const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const addDays = (s, n) => {
  const d = new Date(s + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !isNaN(new Date(s + 'T00:00:00Z'));
const dow = (s) => new Date(s + 'T00:00:00Z').getUTCDay(); // 0 = อาทิตย์, 6 = เสาร์
module.exports = { dow, pad, toDb, fromDb, todayStr, addDays, isDate };
