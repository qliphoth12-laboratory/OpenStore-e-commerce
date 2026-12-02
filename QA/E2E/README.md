# Chromium E2E Tests

ชุดนี้อ้างอิง **Open Storefront `v1.2.0`** และรัน Browser E2E บน Chromium กับ deployed Google Apps Script Web App จริง
helper สำหรับสร้าง/แก้/ล้างข้อมูลทดสอบอยู่เฉพาะใน `QA/Integration/integration-tests.gs`

## เตรียม Apps Script

1. Copy หรือ deploy ไฟล์ `QA/Integration/integration-tests.gs` เข้า Apps Script project สำหรับ test deployment
2. Update deployment ของ Web App ให้ใช้โค้ดล่าสุด
3. อย่า copy ไฟล์ integration test นี้เข้า production deployment

## ติดตั้งครั้งแรก

```powershell
cd QA\e2e
npm install
npx playwright install chromium
```

## ตั้งค่า URL

แนะนำให้ใช้ไฟล์ local config:

```powershell
Copy-Item e2e.config.example.json e2e.config.local.json
```

จากนั้นแก้ `e2e.config.local.json`:

```json
{
  "baseUrl": "https://script.google.com/macros/s/YOUR_DEPLOYMENT_ID/exec",
  "adminToken": "PASTE_ADMIN_SESSION_V1_HERE",
  "gasRpcTimeoutMs": 120000,
  "fixtureVisibleTimeoutMs": 180000,
  "fixturePollMs": 3000,
  "swalTimeoutMs": 90000,
  "googleScriptTimeoutMs": 180000
}
```

ไฟล์ `e2e.config.local.json` ถูกใส่ใน `.gitignore` แล้ว จึงใช้เก็บ URL test deployment ของเครื่องนี้ได้

`adminToken` คือค่าจาก localStorage key `ADMIN_SESSION_V1` หลังจาก login หน้า admin สำเร็จแล้ว ใช้เพื่อให้ integration helper ตรวจสิทธิ์ก่อนสร้าง/แก้/ล้าง fixture ทดสอบ

ถ้าต้องการ override ชั่วคราว ยังใช้ env ได้เหมือนเดิม:

```powershell
$env:E2E_BASE_URL="https://script.google.com/macros/s/YOUR_DEPLOYMENT_ID/exec"
$env:E2E_ADMIN_TOKEN="PASTE_ADMIN_SESSION_V1_HERE"
```

ค่า env จะชนะค่าในไฟล์ config

Apps Script อาจโหลดช้าได้ โดยเฉพาะตอนเพิ่ง update deployment หรือ rebuild snapshot ค่า timeout ด้านบนจึงตั้งไว้เผื่อไว้แล้ว ระบบจะรอได้สูงสุด 3 นาที แต่ถ้าพร้อมก่อนก็เริ่มทดสอบทันที

## รันเทส

```powershell
npm run e2e
npm run e2e:headed
npm run e2e:ui
```

ค่า default รันเฉพาะ Chromium desktop, `workers=1`, เก็บ trace และ screenshot เฉพาะตอน fail

รันเฉพาะ Mega promotion/gift workflow:

```powershell
npm run e2e:mega
```

รันเฉพาะ order-total promotion workflow:

```powershell
npm run e2e:order-total
```

## Scenarios

- `product-stock-zero-after-cart`
- `product-stock-partial-after-cart`
- `gift-already-out-of-stock`
- `gift-stock-depleted-after-preview`
- `price-changed-after-cart`
- `promotion-ended-after-cart`
- `active-promotion-stable` — โปรโมชันยัง active และราคาจาก preview/client pricing ต้องตรงกัน
- `sale-not-active-after-cart`
- `happy-path` — สินค้าพร้อมขายปกติ สต็อกเยอะ ไม่มี gift/promo/variant (ใช้กับ validation, cart, success)
- `happy-path-variants` — สินค้าพร้อมขาย มีกลุ่มตัวเลือก "ขนาด" (S / M) สำหรับทดสอบ variant
- `mega-promotion-gift` — 1 order, 6 product lines, item/order-total promotions 8 รายการ และ gift rules 5 รายการ; ตรวจ UI ตั้งแต่ cart ถึง customer order-view
- `promotion-order-total` — conditional fixed discount หักครั้งเดียวจากยอดสินค้าโดยไม่เปลี่ยน unit price

ทุก test จะเรียก cleanup ใน `afterEach` เพื่อลบ order/product/gift/promotion/shipping ของ fixture run นั้น

## Test specs

- `tests/checkout-warnings.spec.js` — popup เตือนตอน checkout: สต็อก/ราคา/โปรโมชัน/ของแถม/ช่วงการขาย (areas 5–7)
- `tests/checkout-validation.spec.js` — ตรวจฟอร์ม checkout: ชื่อ/เบอร์โทร/ที่อยู่/จังหวัด/รหัสไปรษณีย์/เงื่อนไข (area 4)
- `tests/cart.spec.js` — ตะกร้า: เพิ่มสินค้า · เพิ่มจำนวน · ลบสินค้า → ตะกร้าว่าง (area 3)
- `tests/product-variants.spec.js` — ตัวเลือกสินค้า: ตัวเลือกเริ่มต้นถูกเลือก + เปลี่ยนตัวเลือกแล้วราคาปรับ (area 2/3)
- `tests/order-success.spec.js` — สั่งซื้อสำเร็จ: การ์ดสำเร็จ + ลิงก์ชำระเงิน · ปุ่มถูก disable ระหว่างส่ง (area 9/10)
- `tests/mega-promotion-gift.spec.js` — Mega workflow หนึ่ง order: best-price/outpriced promotions, gift quantities, checkout totals, success popup, token order-view และ stocks
- `tests/promotion-order-total.spec.js` — conditional order-total promotion: preview, cart display, checkout total, persisted snapshot และ stock
- `tests/layout-style.spec.js`: สไตล์หน้าแรก classic/cinematic/gallery/night: ช่องโปรไฟล์, การ์ด, ปุ่มรายละเอียด, ตะกร้า, ไม่ล้นจอ (มือถือ + เดสก์ท็อป)
- `tests/unified-items.spec.js`: โปรและกฎของแถมรูปแบบใหม่ (`target_type: items`, `condition_type: required_items`): การ์ด "เพิ่มอีก N ชิ้น", ป้าย "ทุกตัวเลือก", เงื่อนไขทั้งสินค้านับรวมทุกตัวเลือก, ส่วนลดลงทุกตัวเลือก, ยอด checkout, สต็อก และ order-view
- `tests/unpaid-expiry.spec.js`: order ค้างจ่ายเกิน `unpaid_hold_hours`: ถูกยกเลิกอัตโนมัติ, คืนสต็อก, order-view แสดง "ยกเลิกแล้ว" และอัปโหลดสลิปได้ `ORDER_EXPIRED` (skip เองถ้าปิดฟีเจอร์หรือยังอยู่ในช่วง grace)
- `tests/payment-custom-qr.spec.js`: โหมดชำระเงิน QR อัปโหลดเอง: order-view แสดงรูป QR ของร้าน, ซ่อนเบอร์พร้อมเพย์, เตือนให้กรอกยอดเอง **เปลี่ยน payment config ทั้งร้านชั่วคราว** จึงรันเฉพาะเมื่อตั้ง `E2E_ALLOW_PAYMENT_CONFIG=1` (backup/restore อัตโนมัติ)

Mega spec ต้องรันบน dedicated QA deployment ที่ไม่มี promotion `target=all` หรือ min-subtotal gift จากข้อมูลภายนอกมารบกวนผลลัพธ์ ตัว test สร้าง fixture ผ่าน QA RPC และ cleanup order/promotion/gift/rule/product/shipping แม้ assertion หลัง submit ล้ม

## ยังไม่ครอบคลุม (แนะนำให้เพิ่มภายหลัง)

- **โหลดรายการสินค้าล้มเหลว (area 1)** — รายการสินค้าถูก server-render ฝังมากับหน้า (`#server-cfg`)
  จึงจำลอง popup error ตอนโหลดผ่าน fixture ไม่ได้ ทดสอบได้เฉพาะสถานะ empty ("ยังไม่มีสินค้าในขณะนี้")
- **จัดส่งแบบแยกพัสดุ (area 8)** — ต้องมี fixture สินค้า 2 ชิ้น + วิธีจัดส่ง 2 แบบ (ขยาย backend เพิ่ม)
  หมายเหตุ: ปัจจุบัน frontend แสดงข้อความ `SHIPPING_INVALID` แบบรวม ไม่ได้โชว์ `message` ละเอียด
  ที่ backend ส่งกลับ (เช่น "มีสินค้าที่ยังไม่ได้กำหนดวิธีจัดส่ง") — เป็นจุดที่ควรปรับปรุงใน production ภายหลัง

ก่อนเริ่ม suite จะเรียก `e2eCleanupAllCheckoutWarningFixturesRpc()` เพื่อล้าง fixture `E2E-...` ที่ค้างจากรอบก่อน
spec ทั่วไปใช้ `e2ePrepareCheckoutWarningFixtureRpc()` ส่วน mega, order-total และ unified-items ใช้ fixture RPC เฉพาะของตน; unpaid-expiry ใช้ mutation `order-expire` และ payment-custom-qr ใช้ `e2eSetPaymentModeFixtureRpc` / `e2eRestorePaymentConfigRpc`
ทุก spec รอจนสินค้าขึ้นบนหน้าร้านจริงก่อนเริ่มกด UI และ cleanup ข้อมูลของ run ใน `afterEach`
