const mysql = require('mysql2/promise');
const { hosxp } = require('./config');

// เชื่อมต่อแบบอ่านอย่างเดียวกับ HOSxP XE (opduser, holiday)
module.exports = mysql.createPool({
  ...hosxp,
  charset: 'UTF8MB4_UNICODE_CI',
  waitForConnections: true,
  connectionLimit: 5,
  dateStrings: true,
});
