# ระบบรายงานผลลงเวลาเจ้าหน้าที่จากการสแกนลายนิ้วมือ

Node.js + Express (API) · MariaDB/MySQL · HTML5 + Tailwind CSS + Bootstrap 5 · JWT · Docker Compose

## โครงสร้างโปรเจกต์
```
attendance-report/
├─ docker-compose.yml        # app (+ db ทดสอบด้วย --profile dev)
├─ Dockerfile
├─ .env.example              # คัดลอกเป็น .env แล้วแก้ค่า
├─ package.json
├─ db/init/01-schema.sql     # ตารางและข้อมูลตัวอย่าง รวม opduser/holiday (เฉพาะโหมดทดสอบ)
├─ src/
│  ├─ server.js              # จุดเริ่มต้น, middleware, routes
│  ├─ config.js / db.js      # ตั้งค่า และ connection pool
│  ├─ middleware/auth.js     # ตรวจ JWT
│  ├─ routes/                # auth, dashboard, report (+export), staff, meta
│  └─ services/              # report.js (SQL), shift.js (กติกาทันเวลา/สาย), attendance.js (วันหยุด), export.js
└─ public/                   # login, index (ภาพรวม), report, staff + css/js
```

## ฟีเจอร์หลัก
- รายงานรายวัน/เดือน/ปี พร้อม **สถานะทันเวลา (ตัวอักษรสีเขียว) / สาย (ตัวอักษรสีแดง)** ทั้งในหน้าจอ, CSV, Excel และพิมพ์
- **ล็อกอินด้วยบัญชี HOSxP XE** (ตาราง `opduser`) + **2FA ด้วย Google Authenticator**
- แสดง **วันหยุด** จากตาราง `holiday` ของ HOSxP

## กติกาประเมินการทันเวลา
ระบบอ่านการสแกนของแต่ละคนเรียงต่อเนื่องข้ามวัน แล้วแยกเป็น **เข้าเวร / ต่อเวร / ออกเวร** (แก้ช่วงเวลาได้ที่ `src/services/shift.js`)

| เวร | ทันเวลา | สาย |
|---|---|---|
| เช้า (เริ่ม 08:00) | 07:30:00 – 08:15:59 | หลัง 08:15:59 (ถึง 14:29) |
| บ่าย (เริ่ม 16:00) | 15:30:00 – 16:15:59 | หลัง 16:15:59 (ถึง 22:29) |
| ดึก (เริ่ม 00:00) | 23:30:00 – 00:15:59 | หลัง 00:15:59 (ถึง 06:29) |

- **มาก่อนเวลาเปิดสแกนได้ไม่เกิน 1 ชั่วโมง** (06:30 / 14:30 / 22:30) นับเป็นทันเวลา ก่อนหน้านั้นนับเป็นสายของเวรก่อนหน้า เช่น สแกนครั้งแรกตอน **12:06 = สายเวรเช้า**
- **ทุกเวรที่เข้า ถูกประเมินแยกกัน** วันเดียวมีหลายเวรได้ เช่น บ่ายต่อดึก: เข้าบ่าย 17:09 (สาย) → ต่อดึก 23:51 (ทันเวลา)
- รองรับทุกตำแหน่ง (แพทย์ พยาบาล ผู้ช่วยเหลือคนไข้ พนักงานเปล รปภ.) ที่เข้าเวร เช้า / บ่าย / ดึก และ **ต่อเวร** เช้าต่อบ่าย, บ่ายต่อดึก (รองรับทั้งกรณีสแกนตอนส่งเวรและกรณี **ไม่สแกนตอนส่งเวร**)
- **ต่อเวร** = สแกนใกล้เวลาเลิกเวรเดิม และมีสแกนถัดไปใกล้เวลาเลิกของเวรถัดไป ระบบถือเป็นการเข้าเวรถัดไป (ประเมินตามช่วงเวลาข้างบน)
- **ต่อเวรโดยไม่สแกนตอนส่งเวร** (สแกนแค่เข้าและออกสุดท้าย): เช้าต่อบ่ายออกราว 24:00 หรือบ่ายต่อดึกออกราว 08:00 ระบบถือเป็น “ออกเวร (ต่อเวร ไม่มีสแกนส่งเวร)” ไม่ถูกนับเป็นการเข้าเวรใหม่ (เช่น เข้าบ่าย 15:55 ออก 08:30 จะไม่ถูกนับว่า “สายเวรเช้า”) — เวรที่สองในกรณีนี้ไม่มีเวลาสแกนจึงไม่ถูกประเมินและไม่ถูกนับในจำนวนเวร
- **ออกเวร** (เช่น ออกเวรเช้า 17:40, ออกเวรบ่าย 00:40, ออกเวรดึก 08:30) และสแกนซ้ำ/สแกนกลางเวร ไม่ถูกประเมิน จึงไม่ถูกนับว่าสาย — สแกนหลังเข้าเวรแล้วจะถูกมองเป็นการออกเวรได้จนถึง 4 ชั่วโมงหลังเวลาเลิกเวร (เผื่อทำงานเกินเวลา)
- สถานะรายวัน = **สาย** ถ้ามีเวรใดสาย · **ทันเวลา** ถ้ามีการเข้าเวรและไม่สาย · ไม่ประเมิน ถ้ามีแต่การออกเวร
- ตัวเลขสรุปนับได้ทั้ง **รายวัน** และ **รายเวร** (ชีตสรุปรายบุคคลใน Excel และหมายเหตุหน้าภาพรวม)
- การต่อเวรที่สแกนช้ากว่าเวลาทันเวลา (เช่น ต่อดึกตอน 00:40) ถูกนับเป็นสายตามกติกาเดียวกัน
- **วันหยุดประเมินแยกต่างหาก** (ดูหัวข้อถัดไป)
- รายงานเป็นรายวันตามปฏิทิน เวรที่คาบเกี่ยวเที่ยงคืนจึงอาจเห็นเวลาออกในอีกวันหนึ่ง

## สิทธิ์การเข้าถึงข้อมูล
| ผู้ใช้ | หน้า “ออกรายงาน” / รายละเอียดรายบุคคล / ส่งออก | หน้า “ภาพรวม” (Dashboard) |
|---|---|---|
| **ผู้ใช้ทั่วไป — ไม่ได้ตั้งสิทธิ์ (ค่าเริ่มต้น)** | **ทุกคนในหน่วยงานของตนเอง** (เช่น หน่วยงานมี 10 คน ก็เห็นเพื่อนทั้ง 10 คน) · หน่วยงานอื่นเปิดดูไม่ได้ | **กราฟ ตัวเลข และตารางสรุปตามหน่วยงาน/เวร ทั้งหมด** · ตารางรายบุคคลเห็นเฉพาะหน่วยงานของตนเอง |
| **ผู้ใช้ที่ Admin ตั้งสิทธิ์ไว้** (เช่น หัวหน้าหลายหน่วยงาน) | หน่วยงานตนเอง (ถ้าติ๊ก “รวมหน่วยงานของตนเอง”) + หน่วยงานที่กำหนดเพิ่ม | เหมือนด้านบน (กราฟรวมทั้งหมด, รายบุคคลตามหน่วยงานที่กำหนด) |
| **Supervisor / Admin** | ทุกคน ทุกหน่วยงาน | ทุกคน (Admin ตั้งค่าสิทธิ์ได้) |

- **หน่วยงานของผู้ใช้** หาอัตโนมัติจากข้อมูลบุคลากร: `opduser.cid` ตรงกับ `p_psn.pop_id` (ถ้าไม่พบ ลอง `opduser.loginname` = `p_psn.pcode`) ปรับด้วย `OWN_DEPT_BY` — ถ้าจับคู่ไม่พบ ผู้ใช้จะเห็นข้อความ “ไม่พบหน่วยงานของคุณ” และไม่มีรายการให้แสดง (แต่ยังดูกราฟภาพรวมได้) ตรวจได้ด้วยแท็บ “ตรวจสอบสิทธิ์ผู้ใช้” หรือ `node scripts/whoami.js <loginname>`
- **ตั้งค่าสิทธิ์** (เมนู Admin → “ตั้งค่าสิทธิ์”): เลือกผู้ใช้จาก HOSxP, เลือกบทบาท, เลือกหน่วยงานที่ให้ดูรายการเพิ่ม และเลือกได้ว่ารวมหน่วยงานตนเองหรือไม่ มีผลภายในประมาณ 10 วินาที
- ใช้บังคับทุกจุดที่ฝั่งเซิร์ฟเวอร์: รายงาน, Dashboard (ตารางรายบุคคล), หน้ารายละเอียดเจ้าหน้าที่ (นอกหน่วยงาน = 403), รายชื่อหน่วยงานในตัวกรอง, CSV/Excel/พิมพ์
- ข้อควรทราบ: ตารางสรุปตามหน่วยงาน/เวรในหน้าภาพรวมเป็นตัวเลขรวม ผู้ใช้ทั่วไปจึงเห็นได้ ถ้าหน่วยงานใดมีคนเดียว ตัวเลขนั้นก็คือของคนนั้นโดยปริยาย
- Admin ตั้งต้นจาก `ADMIN_LOGINS` ใน `.env` (ลบไม่ได้จากหน้าเว็บ) · Supervisor ตั้งจาก `SUPERVISOR_LOGINS` หรือในหน้าเว็บ

### ตั้งผู้ดูแลระบบ (Admin) คนแรก
ระบบไม่ตั้งใคร (รวมถึงผู้ที่ล็อกอินคนแรก) เป็น Admin เอง ต้องกำหนดเองด้วยวิธีใดวิธีหนึ่ง ใช้ **loginname เดียวกับที่ใช้ล็อกอิน HOSxP**:

1. **แก้ `.env`**: `ADMIN_LOGINS=loginname` (หลายคนคั่นด้วย `,`) แล้วรัน `docker compose up -d --force-recreate` (แค่ `restart` ไม่อ่านค่า `.env` ใหม่)
2. **ไม่แก้ `.env`**: รัน `docker compose exec app node scripts/make-admin.js loginname` (ต้องมีตาราง `report_access` แล้ว)
3. **SQL** (ผู้ดูแลฐานข้อมูล): `INSERT INTO hi.report_access (loginname, role) VALUES ('loginname', 'admin') ON DUPLICATE KEY UPDATE role = 'admin';`

หลังตั้งแล้วรอไม่เกิน ~15 วินาที (หรือออกจากระบบแล้วเข้าใหม่) จะเห็นป้าย **Admin** และปุ่มสีเหลือง **“ตั้งค่า”** มุมขวาบน (เห็นตลอดแม้เมนูถูกพับบนจอแคบ) รวมถึงเมนู “ตั้งค่าสิทธิ์” · ถ้าตารางของระบบเพิ่งถูกแก้ แอปตรวจซ้ำเองทุก ~15 วินาที ไม่ต้องรีสตาร์ท · ตรวจว่าระบบมองผู้ใช้เป็นบทบาทอะไร: `docker compose exec app node scripts/whoami.js <loginname>` · ถ้ายังไม่มี Admin ระบบจะขึ้นแถบเตือนบนหน้ารายงาน/ภาพรวม และมีคำเตือนใน `docker compose logs app` · ตรวจ loginname/บทบาทของผู้ที่ล็อกอินได้จาก log บรรทัด `[auth] ผ่านรหัสผ่าน loginname=... role=...`

## รูปแบบการประเมิน (เวร 3 ผลัด / แพทย์-On-call)
ตั้งค่าได้ 3 ระดับ ในหน้า “ตั้งค่าสิทธิ์” แท็บ “รูปแบบการประเมินตามหน่วยงาน” (มีผลกับรายงานทันที)

**ลำดับความสำคัญ: รายบุคคล → ตำแหน่ง → หน่วยงาน → เวร 3 ผลัด (ค่าเริ่มต้น)**

- **เวร 3 ผลัด** (ค่าเริ่มต้น): ตามหัวข้อ “กติกาประเมินการทันเวลา” เหมาะกับพยาบาล ผู้ช่วยเหลือคนไข้ พนักงานเปล รปภ. และแพทย์ที่ขึ้นเวร
- **แพทย์ / On-call**: ประเมินเฉพาะ **สแกนเข้างานเช้าครั้งเดียวต่อวัน** (สแกนแรกในช่วง 06:30–14:29) ทันเวลาถ้าไม่เกิน 08:15:59 นอกนั้นสาย (เช่น 09:33, 12:06 = สายเวรเช้า) การสแกนอื่นทั้งหมดของวัน (เช่น 17:15, 19:31) ถือเป็น **สแกนอื่น/On-call ไม่ประเมิน**
- ตัวอย่างการใช้: ตั้งตำแหน่ง “แพทย์” เป็นแพทย์/On-call แล้วยกเว้นเฉพาะแพทย์ที่ขึ้นเวร 3 ผลัดเป็นรายบุคคล (หรือกลับกัน) ในแท็บ “ตามตำแหน่ง” / “รายบุคคล” เลือก “ตามหน่วยงาน/ยกเลิก” เพื่อกลับไปใช้ระดับถัดไป
- กฎตำแหน่งและรายบุคคลเก็บในตาราง `report_dept_rules` เดิม (คีย์ `pos:<รหัสตำแหน่ง>` และ `psn:<รหัสบุคลากร>`) จึงไม่ต้องสร้างตารางหรือ GRANT เพิ่ม

## หน้าภาพรวม (Dashboard)
- เลือกช่วงเวลาได้ **รายวัน / รายเดือน / รายปี / ช่วงวันที่ (ตั้งแต่ – ถึง)** จากปฏิทิน (ช่วงวันที่เลือกได้ไม่เกิน 366 วัน; ช่วงยาวเกิน ~2 เดือนสรุปแนวโน้มเป็นรายเดือน) และเลือกประเภทวัน (เฉพาะวันราชการ [ค่าเริ่มต้น] / เฉพาะวันหยุด-นอกเวลาราชการ / ทุกวัน)
- การ์ดสรุปจำนวนและร้อยละของ **ทันเวลา เทียบกับ สาย** + กราฟสัดส่วน + กราฟแนวโน้ม (รายวัน=แยกตามเวร, รายเดือน=รายวัน, รายปี=รายเดือน) + กราฟเปรียบเทียบตามหน่วยงาน (สลับจำนวน/ร้อยละได้)
- ตารางด้านล่างมี 3 แท็บ: ตามหน่วยงาน (มีแถวรวม), รายบุคคล (ค้นหา/แบ่งหน้า/คลิกดูรายละเอียด), ตามเวร — แสดงจำนวนและร้อยละ พร้อมแถบสัดส่วนสีเขียว/แดง
- ร้อยละ = ทันเวลา ÷ (ทันเวลา + สาย) ไม่รวมการสแกนออกเวร · รายปีประมวลผลทีละเดือน และมีแคช 60 วินาที

## การนับวันราชการ (สำหรับคิดเงิน)
- **วันราชการ** = ไม่ใช่วันหยุดในตาราง `holiday` และไม่ใช่เสาร์-อาทิตย์ (ปิดเงื่อนไขเสาร์-อาทิตย์ได้ด้วย `OFFICIAL_DAY_EXCLUDE_WEEKENDS=false`)
- วันหยุด/เสาร์-อาทิตย์ยังแสดงสถานะทันเวลา/สายเหมือนกัน แต่ **ถูกนับแยก** และติดป้าย "ไม่นับวันราชการ"
- ตัวเลขสรุปในรายงาน หน้ารายละเอียดเจ้าหน้าที่ และชีต Excel มี 2 ส่วนแยกกัน: วันราชการ (ทันเวลา/สาย) และวันหยุด/นอกเวลาราชการ (ทันเวลา/สาย)
- กรองรายงานได้: ทุกวัน / เฉพาะวันราชการ / เฉพาะวันหยุด-นอกเวลาราชการ
- ส่งออก Excel มีชีต **สรุปรายบุคคล** (จำนวนวันที่มาปฏิบัติงาน ทันเวลา สาย แยกวันราชการกับนอกเวลาราชการ) เหมาะใช้ประกอบการคิดเงิน — ระบบนับ "วันที่มีการสแกน" ไม่ได้คำนวณจำนวนเงินให้

## วิธีติดตั้งและรัน

### Docker (แนะนำ) — เชื่อมฐานข้อมูลจริง
```bash
cp .env.example .env     # ตั้ง JWT_SECRET, TOTP_ENC_KEY, DB_*, HOSXP_DB_*
docker compose up -d --build
```
เปิด http://localhost:3000 (เปลี่ยนพอร์ตด้วย `APP_PORT` ใน `.env` ถ้าชนกับโปรแกรมอื่น)

### ทดลองด้วยฐานข้อมูลตัวอย่าง
ตั้ง `DB_HOST=db DB_USER=report DB_PASSWORD=report1234 DB_NAME=hi` และเว้น `HOSXP_DB_HOST` ให้ว่าง แล้วรัน
`docker compose --profile dev up -d --build` และตั้ง `ADMIN_LOGINS=demo` — เข้าด้วย **demo / demo1234** (Admin), **opd01 / demo1234** (เห็นเฉพาะงานผู้ป่วยนอก), **pharm01 / demo1234** (เห็นเฉพาะงานเภสัชกรรม)

### Node.js โดยตรง (Node 18+)
`npm install && cp .env.example .env && npm start`

## การเข้าสู่ระบบและ 2FA
1. กรอกชื่อผู้ใช้/รหัสผ่านเดียวกับ HOSxP XE → ระบบตรวจกับ `opduser` (เทียบ MD5 ของรหัสผ่านกับคอลัมน์ใน `HOSXP_PASS_COLS`, ค่าเริ่มต้น `passweb`; บัญชี `account_disable='Y'` เข้าไม่ได้)
2. **ครั้งแรก**: ระบบแสดง QR Code ให้สแกนด้วย Google Authenticator แล้วกรอกรหัส 6 หลักเพื่อเปิดใช้
3. **ครั้งต่อไป**: กรอกรหัส 6 หลักจากแอปทุกครั้งที่ล็อกอิน (รหัสเดิมใช้ซ้ำไม่ได้, ผิดบ่อยจะถูกจำกัด)
4. เปลี่ยนเครื่อง/ทำโทรศัพท์หาย: ผู้ดูแลใน `ADMIN_LOGINS` เรียก `POST /api/auth/2fa/reset {"loginname":"..."}` หรือรัน `DELETE FROM report_2fa WHERE loginname='...'`

ต้องตรวจกับฐานข้อมูลจริง: คอลัมน์ไหนใน `opduser` เก็บ MD5 ของรหัสผ่าน ลองดูด้วย
`SELECT loginname, passweb, password_text FROM opduser LIMIT 3;` — ค่าที่เป็นอักขระฐาน 16 ยาว 32 ตัวคือ MD5 แล้วตั้ง `HOSXP_PASS_COLS` ให้ตรง
(MD5 เป็นรูปแบบที่ HOSxP ใช้อยู่ ระบบนี้ไม่เขียนหรือแก้ไขตารางของ HOSxP เลย)

## สิทธิ์ฐานข้อมูล
- ผู้ใช้ `HOSXP_DB_*` ใช้ `SELECT` บน `opduser`, `holiday` พอ
- ผู้ใช้ `DB_*` ใช้ `SELECT` บน `p_psn`, `psn_dprtm`, `psn_checkinout`, `psn_position` และต้องอ่าน/เขียนตารางของระบบนี้ 3 ตาราง: `report_2fa` (secret ของ 2FA เข้ารหัส AES-256-GCM ด้วย `TOTP_ENC_KEY`), `report_access` (สิทธิ์), `report_dept_rules` (รูปแบบการประเมิน)

**ตรวจว่าตารางพร้อมหรือไม่**: `docker compose exec app node scripts/check-tables.js` (บอกว่าแต่ละตารางมี/ขาดคอลัมน์ใด พร้อมคำสั่งแก้ และแสดงสิทธิ์ของบัญชีที่ใช้) — ระบบตรวจแต่ละตารางแยกกัน เช่น ถ้า `report_dept_rules` มีปัญหา ก็ยังตั้ง Admin และกำหนดสิทธิ์ได้ (เฉพาะรูปแบบการประเมินที่ใช้ไม่ได้ จนกว่าจะแก้ตาราง)

**ไฟล์ SQL สำเร็จรูป (สำหรับผู้ดูแลฐานข้อมูล):**
- `db/setup-tables.sql` — สร้างทั้ง 3 ตาราง + GRANT ให้บัญชีที่แอปใช้ (รันซ้ำได้ปลอดภัย) แก้ชื่อฐานข้อมูล/ผู้ใช้/โฮสต์ในไฟล์ให้ตรงของจริงก่อนรัน
- `db/fix-wrong-tables.sql` — ใช้ก่อน เฉพาะเมื่อมีตารางชื่อเดียวกันที่โครงสร้างผิดอยู่ก่อน: เปลี่ยนชื่อเป็น `*_old` (เก็บข้อมูลเดิมไว้ ไม่ลบ) แล้วค่อยรัน `setup-tables.sql` — **ห้ามรันซ้ำหลังสร้างตารางที่ถูกต้องแล้ว**

ถ้าขึ้น `Unknown column ... ` แปลว่ามีตารางชื่อนี้อยู่แล้วแต่คอลัมน์ไม่ตรง (ระบบจะไม่สร้างทับให้) ให้ผู้ดูแล DB เทียบกับ SQL ด้านล่าง: ถ้ายังไม่มีข้อมูลสำคัญ ใช้ `DROP TABLE hi.<ชื่อตาราง>;` แล้วสร้างใหม่ หรือใช้ `ALTER TABLE ... ADD COLUMN` ตามที่สคริปต์แนะนำ

ถ้าบัญชีไม่มีสิทธิ์ CREATE ให้ผู้ดูแลฐานข้อมูลรันครั้งเดียว (แก้ชื่อผู้ใช้/โฮสต์ให้ตรง) แล้ว `docker compose restart app`:
```sql
CREATE TABLE IF NOT EXISTS hi.report_2fa (
  loginname VARCHAR(100) NOT NULL PRIMARY KEY,
  secret_enc VARCHAR(255) NOT NULL,
  enabled TINYINT(1) NOT NULL DEFAULT 0,
  last_step BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS hi.report_access (
  loginname VARCHAR(100) NOT NULL PRIMARY KEY,
  role VARCHAR(20) NOT NULL DEFAULT 'viewer',
  include_own TINYINT(1) NOT NULL DEFAULT 1,
  depts TEXT NULL,
  updated_by VARCHAR(100) NULL,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS hi.report_dept_rules (
  dprtmcode VARCHAR(20) NOT NULL PRIMARY KEY,
  mode VARCHAR(20) NOT NULL DEFAULT 'shift',
  updated_by VARCHAR(100) NULL,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

GRANT SELECT, INSERT, UPDATE, DELETE ON hi.report_2fa TO 'attendance_user'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON hi.report_access TO 'attendance_user'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON hi.report_dept_rules TO 'attendance_user'@'%';
FLUSH PRIVILEGES;
```

ควรตั้ง `ALLOWED_LOGINS` หรือ `ALLOWED_GROUPS` เพื่อจำกัดเฉพาะผู้ที่ควรดูข้อมูลลงเวลา เพราะค่าเริ่มต้นคือทุกบัญชี HOSxP ที่ไม่ถูกระงับเข้าได้

## ตัวแปรสำคัญ
| ตัวแปร | ความหมาย |
|---|---|
| `SCAN_DATE_COL` / `SCAN_TIME_COL` | คอลัมน์วัน-เวลาสแกนจริง (`REGIST_*` หรือ `GET_*`) |
| `DB_YEAR_OFFSET` | `543` ถ้าตารางลายนิ้วมือเก็บปี พ.ศ. (ตาราง holiday ของ HOSxP ใช้ ค.ศ.) |
| `REQUIRE_2FA` | `true` บังคับ 2FA ทุกคน (ค่าเริ่มต้น) |
| `OFFICIAL_DAY_EXCLUDE_WEEKENDS` | `true` = เสาร์-อาทิตย์ไม่ใช่วันราชการ (ค่าเริ่มต้น) |
| `ACTIVE_STAFF_SQL` | เงื่อนไขนับเจ้าหน้าที่ที่ยังปฏิบัติงาน |

ตาราง `tis620` ถูกอ่านผ่านการเชื่อมต่อแบบ `utf8mb4` ให้เซิร์ฟเวอร์แปลงอักขระ ถ้าเจอ `Illegal mix of collations` ตอน JOIN ให้ตรวจ collation ของ `p_psn.pcode` กับ `psn_checkinout.PCODE`

## API (ทุกเส้นทางยกเว้น login/health ต้องส่ง `Authorization: Bearer <token>`)
| Method | Path | รายละเอียด |
|---|---|---|
| POST | `/api/auth/login` | `{username, password}` → `{step:'setup'\|'verify', tempToken}` (หรือ `{token}` ถ้าปิด 2FA) |
| POST | `/api/auth/2fa/setup` | `{tempToken}` → `{secret, qr}` |
| POST | `/api/auth/2fa/enable` | `{tempToken, code}` → `{token, user}` |
| POST | `/api/auth/2fa/verify` | `{tempToken, code}` → `{token, user}` |
| POST | `/api/auth/2fa/reset` | ผู้ดูแลเท่านั้น `{loginname}` |
| GET | `/api/auth/me` | ข้อมูลผู้ใช้ปัจจุบัน |
| POST | `/api/auth/logout` | ออกจากระบบ (ยกเลิก token ปัจจุบัน) |
| GET | `/api/dashboard?type=day\|month\|year\|range&value=&dayType=official\|off\|all` | สรุปทันเวลา/สาย: ภาพรวม, ตามหน่วยงาน, ตามเวร, แนวโน้ม, รายบุคคล (พร้อมร้อยละ) |
| GET | `/api/departments` | รายชื่อหน่วยงาน |
| GET | `/api/report?type=day\|month\|year\|range&value=&dept=&q=&page=&pageSize=&counts=1` | รายงานแบบแบ่งหน้า |
| GET | `/api/report/export?format=csv\|xlsx\|json&...` | ส่งออกทั้งหมดตามตัวกรอง |
| GET | `/api/staff/:pcode?from=&to=` | รายละเอียดเจ้าหน้าที่ + ประวัติสแกนรายวัน |
| GET | `/api/admin/rules` `/users` `/effective/:login` `/dept-modes` | (Admin) ดูสิทธิ์ ค้นหาผู้ใช้ ตรวจสิทธิ์ รูปแบบการประเมิน |
| PUT/DELETE | `/api/admin/rules/:login` · PUT `/api/admin/dept-modes/:code` | (Admin) บันทึก/ลบสิทธิ์ · ตั้งรูปแบบการประเมินตามหน่วยงาน |
| GET/PUT | `/api/admin/pos-modes[/:code]` · `/api/admin/person-modes[/:pcode]` · GET `/api/admin/staff?q=` | (Admin) รูปแบบการประเมินตามตำแหน่ง / รายบุคคล / ค้นหาบุคลากร (`mode` = `shift`, `office`, `inherit`) |
| GET | `/api/health` | ตรวจสถานะระบบ/ฐานข้อมูล |

`value` คือ `YYYY-MM-DD` (day), `YYYY-MM` (month), `YYYY` (year), `YYYY-MM-DD_YYYY-MM-DD` (range: ตั้งแต่_ถึง) เป็นปี ค.ศ.

## SQL รายงาน (ตัวอย่างใน `src/services/report.js`)
ทั้ง 3 แบบใช้โครงเดียวกัน ต่างกันที่ช่วงวันที่ (ใช้ `BETWEEN` เพื่อให้ใช้ index ได้) — 1 แถว = 1 คน ต่อ 1 วัน
```sql
SELECT p.pcode,
       CONCAT(IFNULL(p.pname,''),IFNULL(p.fname,''),' ',IFNULL(p.lname,'')) AS full_name,
       d.dprtmname,
       c.REGIST_DATE AS scan_date,
       MIN(c.REGIST_TIME) AS first_in,
       MAX(c.REGIST_TIME) AS last_out,
       COUNT(*) AS scan_count,
       GROUP_CONCAT(c.REGIST_TIME ORDER BY c.REGIST_TIME SEPARATOR ',') AS scan_times
FROM psn_checkinout c
JOIN p_psn p ON p.pcode = c.PCODE
LEFT JOIN psn_dprtm d ON d.dprtmcode = p.dprtmcode
WHERE c.REGIST_DATE BETWEEN :from AND :to        -- ดูตารางด้านล่าง
  AND (:dept IS NULL OR p.dprtmcode = :dept)
  AND (:q IS NULL OR p.pcode LIKE :like OR p.fname LIKE :like OR p.lname LIKE :like)
GROUP BY p.pcode, p.pname, p.fname, p.lname, d.dprtmname, c.REGIST_DATE
ORDER BY scan_date, d.dprtmname, p.pcode
LIMIT :pageSize OFFSET :offset;
```
| รายงาน | :from | :to |
|---|---|---|
| รายวัน | `'2026-12-08'` | `'2026-12-08'` |
| รายเดือน | `'2026-12-01'` | `'2026-12-31'` |
| รายปี | `'2026-01-01'` | `'2026-12-31'` |

ถ้ามีการสแกนครั้งเดียวในวัน หน้าเว็บจะแสดง "ไม่มีเวลาออก" (ไม่นำเวลาเข้าไปซ้ำเป็นเวลาออก)

## แก้ข้อความ Footer (ลิขสิทธิ์)
แก้ที่ `public/js/common.js` บรรทัด `const FOOTER = { year: 2026, org: 'โรงพยาบาลสิรินธร', dev: 'Varawut Saengkla' };` ที่เดียว ข้อความจะเปลี่ยนทุกหน้า (ไม่แสดงตอนพิมพ์)

## ความปลอดภัย
- ตั้ง `JWT_SECRET` และ `TOTP_ENC_KEY` ให้ยาวและสุ่ม (แอปจะไม่เริ่มในโหมด production ถ้า `JWT_SECRET` สั้นเกินไป)
- ใช้ SQL แบบ parameterized ทั้งหมด; ชื่อคอลัมน์สแกนจำกัดด้วย whitelist
- จำกัดการล็อกอิน 20 ครั้ง/15 นาที; CSV/Excel กันสูตรอันตราย
- ควรวางหลัง HTTPS (เช่น Nginx / reverse proxy ของโรงพยาบาล)
- หน้าเว็บโหลด Tailwind, Bootstrap, Chart.js และฟอนต์จาก CDN — ถ้าเครื่องเซิร์ฟเวอร์/ผู้ใช้ไม่มีอินเทอร์เน็ต ให้ดาวน์โหลดไฟล์มาเก็บไว้ใน `public/` แล้วแก้ลิงก์ใน HTML
