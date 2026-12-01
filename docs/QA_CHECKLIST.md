# Mishtibag API & Order Tracking QA Checklist

Tested against built ESM server (`npm start` -> `node dist/server.js`) connected to PostgreSQL.

| # | Test Case | Expected Result | Actual Result | Status |
|---|-----------|-----------------|---------------|--------|
| 1 | Health check `GET /` | `200 OK` | `200 OK` | PASS |
| 2 | Admin login `POST /api/v1/auth/login` | `200 OK` + JWT tokens | `200 OK` + JWT tokens | PASS |
| 3 | Wrong password login | `401 Unauthorized` | `401 Unauthorized` | PASS |
| 4 | Protected admin route without token | `401 Unauthorized` | `401 Unauthorized` | PASS |
| 5 | `CUSTOMER` role token on admin route | `403 Forbidden` | `403 Forbidden` | PASS |
| 6 | Locations `GET /locations/districts` & `/thanas` | `200 OK`, 64 districts & thanas | `200 OK`, 64 districts & thanas | PASS |
| 7 | Products search/filter/sort/pagination & Patali Gur | `200 OK`, Patali Gur `basePrice = 399` | `200 OK`, `basePrice = 399` | PASS |
| 8 | Order with thana from wrong district | `400 Bad Request` | `400 Bad Request` | PASS |
| 9 | COD order (`+880...` phone, Buy 5 Get 1 Free, `MISHTI10`, stock deduction) | `201 Created`, phone `01711223344`, `freeQuantity = 1`, `grandTotal = 1876`, stock `-6` | `201 Created`, exact totals & stock `-6` | PASS |
| 10 | bKash order (`880...` phone, 10 kg -> 2 free, free delivery >= 3000) & duplicate TrxID | `201 Created` (`PENDING_VERIFICATION`), duplicate `409 Conflict` | `201 Created`, duplicate `409 Conflict` | PASS |
| 11 | Tracking: empty query `GET /orders/track` | `400 Bad Request` | `400 Bad Request` | PASS |
| 12 | Tracking: Order ID only (no dashes, lowercase) + privacy DTO | `200 OK`, masked name/phone, no `address`/`email`/`payment` | `200 OK`, masked DTO verified | PASS |
| 13 | Tracking: Phone only (`+880` format) | `200 OK`, all orders newest first | `200 OK`, sorted newest first | PASS |
| 14 | Tracking: Both Order ID & Phone matching | `200 OK`, `matchedOrderNumber` set | `200 OK`, `matchedOrderNumber` matched | PASS |
| 15 | Tracking: Both Order ID & Phone mismatching | `404 Not Found` generic message | `404 Not Found` | PASS |
| 16 | Admin: Verify bKash `PAID` & cancel orders (stock restore) | `200 OK` | `200 OK` | PASS |
| 17 | Error handling: Malformed JSON & unknown route | `400 Bad Request` & `404 Not Found` | `400` & `404` | PASS |
| 18 | Tracking rate limit (>10 req / 15 min) | `429 Too Many Requests` | `429 Too Many Requests` | PASS |
