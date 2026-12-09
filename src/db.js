const mysql = require('mysql2/promise');
const { db } = require('./config');

// ใช้ utf8mb4 ที่ฝั่ง connection ให้เซิร์ฟเวอร์แปลงจาก tis620 ให้อัตโนมัติ
module.exports = mysql.createPool({
  ...db,
  charset: 'UTF8MB4_UNICODE_CI',
  waitForConnections: true,
  connectionLimit: 10,
  dateStrings: true,
  timezone: '+07:00',
});
