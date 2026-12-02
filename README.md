# Open Storefront

**Current system version: `v1.2.0`**

Open Storefront คือระบบหน้าร้านอีคอมเมิร์ซแบบ self-hosted ที่ทำงานบน **Google Apps Script (GAS)** ทั้งระบบ
ไม่ต้อง build โปรเจกต์ ไม่ต้องใช้ package manager และไม่ต้องเช่า server เพิ่ม โดย backend เป็น Apps Script Web App เพียงตัวเดียว
ข้อมูลจัดเก็บใน Google Sheets และรูปสินค้าเก็บใน Google Drive

ระบบมาพร้อมหน้าร้านสำหรับลูกค้า แผงจัดการหลังบ้านแบบครบชุด เช่น สินค้า คำสั่งซื้อ โปรโมชัน ของแถม การจัดส่ง การชำระเงิน และผู้ใช้
รองรับการติดตามคำสั่งซื้อกับหลายขนส่ง การเข้าสู่ระบบแบบ 2FA ด้วย OTP ทางอีเมล และการเข้ารหัสข้อมูลส่วนบุคคลตามแนวทาง PDPA

> UI ของระบบเป็น **ภาษาไทย** โดยข้อความ ปุ่ม toast และ alert ถูกออกแบบให้ใช้ภาษาไทยเป็นหลัก

## คู่มือการใช้งาน

เปิดคู่มือ PDF ได้ที่ [คู่มือการใช้งาน Open Storefront.pdf](<คู่มือการใช้งาน Open Storefront.pdf>)

## คุณสมบัติหลัก

- หน้าร้านพร้อมตะกร้าสินค้า checkout ตัวเลือกสินค้า และการตรวจราคา/สต็อก/variant จากข้อมูล authoritative ฝั่ง server
- โปรโมชันแบบลดทันทีหรือมีเงื่อนไข รองรับส่วนลดต่อสินค้าและส่วนลดท้ายบิล (`order_total`) โดยเลือกส่วนลดที่คุ้มที่สุดและไม่ stack
- แคมเปญของแถมแบบครั้งเดียวหรือแจกซ้ำตามจำนวน threshold รองรับเงื่อนไขสินค้า/variant แบบ ALL และ ANY
- แผงจัดการหลังบ้านสำหรับสินค้า คำสั่งซื้อ โปรโมชัน ของแถม ขนส่ง การชำระเงิน และผู้ใช้
- แยกวิธีจัดส่งที่ลูกค้าจ่ายเงินออกจากบริษัทขนส่งจริงที่ร้านเลือกใช้ โดยไม่แก้ snapshot ราคาเดิมของออเดอร์
- หน้าติดตามคำสั่งซื้อสำหรับลูกค้าผ่านลิงก์ส่วนตัวแบบ `?token=` โดยไม่ต้องเข้าสู่ระบบ
- รองรับการเชื่อมต่อสถานะขนส่ง เช่น AfterShip, Thailand Post และ ETracking
- ระบบเข้าสู่ระบบผู้ดูแลด้วยการ hash รหัสผ่านแบบ PBKDF2 และเลือกเปิดใช้ OTP 2FA ทางอีเมลได้
- เข้ารหัสข้อมูลส่วนบุคคลของลูกค้าในชีตคำสั่งซื้อด้วย HMAC-SHA256 keystream XOR cipher พร้อม authentication tag
- ตั้งค่าการชำระเงินได้ 2 แบบ: PromptPay QR ที่ใส่ยอดให้อัตโนมัติ หรืออัปโหลดรูป QR ของร้านเอง (ลูกค้ากรอกยอดเอง)
- ตัวเลือกสินค้า (variant) กำหนดราคาได้ทั้งแบบราคาเต็ม (`set`) และบวกเพิ่ม (`add`) พร้อมสต็อก น้ำหนัก และราคาแยกตามแต่ละชุดตัวเลือก (SKU)
- สไตล์หน้าร้าน 4 แบบ (classic / cinematic / gallery / night) และสไตล์ป้ายสินค้า เลือกได้จากหน้าแก้ไขร้าน
- เลือกสินค้าเป้าหมายและเงื่อนไขของโปรโมชันและของแถมจากรายการเดียว ผสมทั้งสินค้าทั้งตัวและตัวเลือกเจาะจงได้
- ยกเลิกคำสั่งซื้อที่ค้างชำระเกินเวลาที่กำหนดและคืนสต็อกให้อัตโนมัติ

## โครงสร้างโปรเจกต์

ไฟล์ source หลักถูกจัดไว้ใต้โฟลเดอร์ `System/` เพื่อให้อ่านง่าย แต่โปรเจกต์ GAS จะทำงานในรูปแบบไฟล์แบน
ดังนั้นตอนนำไป deploy จะต้องคัดลอกไฟล์ทั้งหมดเข้าไปอยู่ใน Apps Script project เดียวกัน

| Path | หน้าที่ |
|---|---|
| `System/Backend/code.gs` | Backend ของ Apps Script เช่น RPC functions, routing และ storage |
| `System/Backend/shipping.gs` | โมดูลติดตามขนส่ง เช่น AfterShip / Thailand Post / ETracking |
| `System/Frontend/index.html` | หน้าร้านสำหรับลูกค้า |
| `System/Frontend/edit-store.html` | หน้าร้านพร้อมตัวแก้ไขธีม/หน้าตาแบบ live editor |
| `System/Frontend/product.html`, `order.html`, `promotion.html`, `gift.html`, `shipping-page.html`, `payment.html`, `user.html`, `system.html`, `legal.html`, `print-order.html` | หน้าจัดการหลังบ้าน |
| `System/Frontend/order-view.html` | หน้ารายละเอียดคำสั่งซื้อ/อัปโหลดสลิปของลูกค้า ผ่าน token access |
| `System/Frontend/login.html` | หน้าเข้าสู่ระบบผู้ดูแลและ OTP 2FA |
| `System/Frontend/admin-shared.html` | ส่วน UI กลางของหลังบ้าน เช่น sidebar, topbar และ helper ต่าง ๆ |
| `System/Frontend/privacy-policy.html`, `term_and_service.html` | หน้าเอกสารทางกฎหมายสำหรับผู้ใช้ทั่วไป |
| `QA/` | ชุดทดสอบ unit, integration, E2E และเครื่องมือ load test ด้าน performance |
| `docs/` | เอกสาร architecture และ logging |

## การติดตั้ง

1. สร้าง Google Apps Script project ใหม่
2. คัดลอก `System/Backend/code.gs` เข้าไปใน project เป็นไฟล์ script หนึ่งไฟล์ โดยตั้งชื่ออะไรก็ได้ เช่น `backend`
3. คัดลอก `System/Backend/shipping.gs` เข้าไปเป็นไฟล์ script อีกหนึ่งไฟล์
4. คัดลอกไฟล์ทั้งหมดจาก `System/Frontend/` เข้าไปเป็นไฟล์ HTML โดยคงชื่อไฟล์เดิมไว้
5. ไปที่ **Project Settings -> Script Properties** แล้วตั้งค่า:
   - `SHEET_ID` คือ ID ของ Google Sheet ที่ระบบจะใช้เก็บข้อมูล
   - `DRIVE_FOLDER_ID` คือ ID ของ Google Drive folder สำหรับเก็บรูปสินค้า/รูปหน้าร้าน
   - *(ไม่บังคับ)* `DATA_ENCRYPT_KEY` คือ key สำหรับเข้ารหัสข้อมูลส่วนบุคคลของลูกค้า
   - *(ไม่บังคับ สำหรับขนส่ง)* `AFTERSHIP_API_KEY`, `THP_STATIC_TOKEN`, `ETRACK_API_KEY`, `ETRACK_KEY_SECRET`
6. Deploy เป็น **Web App** โดยตั้งค่า Execute as: you และ Access: anyone
7. เรียกใช้ `setupAll()` หนึ่งครั้งจาก Apps Script editor เพื่อสร้างชีต โฟลเดอร์ Drive และ trigger sync ทุก 1 นาที
8. เปิด Web App URL ครั้งแรก ระบบจะพาไปยังขั้นตอนตั้งค่าเพื่อสร้างบัญชี owner คนแรก

อ่านโครงสร้างระบบเพิ่มเติมได้ที่ [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)

## อัปเกรดจาก v1.1.0

1. สำรอง Google Sheet ก่อนอัปเดต เพราะเมื่อบันทึกโปรโมชันหรือกฎของแถมในเวอร์ชันใหม่แล้ว v1.1.0 จะอ่านแถวนั้นไม่ได้
2. อัปเดตไฟล์ backend และไฟล์ HTML ทั้งหมดพร้อมกัน ถ้าติดตั้งแบบคัดลอกเอง ต้องสร้างไฟล์ HTML ใหม่ชื่อ `storefront-layouts` ด้วย
3. Deploy Web App เวอร์ชันใหม่ แล้วเรียกใช้ `migrateOrderTokenLookup_()` หนึ่งครั้งจาก Apps Script editor
4. ข้อมูลเดิมใช้ต่อได้โดยไม่ต้องย้าย ระบบเพิ่มคอลัมน์ใหม่ให้ชีตเอง ถ้าโปรโมชันไหนขึ้นคำเตือนว่าอ้างถึงสินค้าที่ไม่มีแล้ว ให้นำสินค้านั้นออกก่อนกดบันทึก

ผู้พัฒนาที่ต้องการ deploy อัตโนมัติด้วย clasp ดูได้ที่ `deploy/deploy.mjs`

## การพรีวิวในเครื่อง

สามารถเปิดไฟล์ `.html` ใน browser ได้โดยตรง แต่ backend calls จะเป็น stub (`GAS.available = false`)
ดังนั้นฟีเจอร์ที่ต้องเรียก Apps Script backend จะยังไม่ทำงานในการเปิดไฟล์แบบ local

## QA

- `QA/unit/` คือ dependency-free Node.js unit tests สำหรับตรวจ pricing parity ระหว่างหน้าร้านกับ live editor
  และตรวจ zero-trust cart/variant/quantity contract ของ backend รันจาก root ด้วย `npm --prefix QA/unit test`
- `QA/Integration/` คือชุดทดสอบ integration ให้คัดลอก `integration-tests.gs` และ `integration-dashboard.html`
  เข้า Apps Script project อัปเดต test deployment แล้วเปิด `?page=qa-integration` บน Web App URL
- `QA/performance/` คือ Node.js load test สำหรับ Node 18+ ให้คัดลอก `config.example.json`
  เป็น `config.json` ตั้งค่า deployed Web App URL จากนั้นรัน `npm install` และ `npm run smoke`
- `QA/E2E/` คือ Playwright Chromium E2E tests สำหรับทดสอบกับ deployed Web App ให้คัดลอก
  `e2e.config.example.json` เป็น `e2e.config.local.json` แล้วตั้งค่า URL และ admin token
  จากนั้นรัน `npm install && npx playwright install chromium` และ `npm run e2e`

อ่านคู่มือ QA แบบเต็มได้ที่ [QA/Dev.md](QA/Dev.md)

ลำดับตรวจรุ่นที่แนะนำคือ Unit → Integration บน QA deployment → E2E → Performance smoke

## Activity logging (ไม่บังคับ)

ระบบมี activity log แบบ best-effort สำหรับบันทึกเหตุการณ์ เช่น auth, order, payment และ admin events
เป็นไฟล์ JSON Lines ใน Drive `/log` โดยค่าเริ่มต้นจะ **ปิดอยู่** ทำให้การติดตั้งใหม่จะยังไม่บันทึก log ใด ๆ
เจ้าของระบบสามารถเปิดใช้งานได้จากหน้าตั้งค่าระบบ รวมถึง sub-toggle สำหรับการสังเกต IP จาก third-party แยกต่างหาก
อ่านรายละเอียด บันทึกด้าน privacy และเหตุผลที่ client-fetched IPs ไม่ถูก server-verified ได้ที่ [docs/LOGGING.md](docs/LOGGING.md)

## ความปลอดภัย

ห้าม commit ค่า Script Property, API keys หรือไฟล์ `QA/performance/config.json`

## License

[GNU Affero General Public License v3.0 (AGPLv3)](LICENSE)
