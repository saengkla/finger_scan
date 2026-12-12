const access = require('../services/access');

async function build(req) {
  const s = await access.getScope(req.user);
  req.scope = s;
  req.user.role = s.role;
  return s;
}

// ใส่ขอบเขตข้อมูล (req.scope) ให้ API ที่แสดงรายการรายบุคคล: admin/supervisor = ทุกหน่วยงาน, อื่นๆ = เฉพาะหน่วยงานที่มีสิทธิ์
async function withScope(req, res, next) {
  try {
    const s = await build(req);
    if (s.kind === 'dept' && !s.depts.length)
      return res.status(403).json({
        code: 'NO_SCOPE',
        message: s.isDefault
          ? 'ไม่พบหน่วยงานของคุณ (เลขบัตรประชาชนใน HOSxP ไม่ตรงกับข้อมูลบุคลากร) จึงไม่มีรายการให้แสดง กรุณาติดต่อผู้ดูแลระบบ'
          : 'บัญชีของคุณถูกกำหนดสิทธิ์แต่ยังไม่มีหน่วยงานที่ดูข้อมูลได้ กรุณาติดต่อผู้ดูแลระบบ',
      });
    next();
  } catch (e) { next(e); }
}

// หน้าภาพรวม: ทุกคนดูกราฟ/ตัวเลขรวมได้ (ไม่บล็อกถ้าไม่มีหน่วยงาน) — ตารางรายบุคคลจำกัดที่ชั้นบริการ
withScope.lenient = async (req, res, next) => { try { await build(req); next(); } catch (e) { next(e); } };

module.exports = withScope;
