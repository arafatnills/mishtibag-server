# WhatsApp New-Order Alerts

Mishtibag sends instant WhatsApp alerts to admin phone numbers via Meta's **WhatsApp Cloud API** whenever a new order is placed. Failures, timeouts (8 seconds), or incomplete config never block or alter order creation.

---

## 1. Environment Variables (Names Only)

| Variable | Required | Default | Purpose |
| :--- | :--- | :--- | :--- |
| `WHATSAPP_ACCESS_TOKEN` | Yes | `""` | Meta Cloud API Bearer token (never commit or log). |
| `WHATSAPP_PHONE_NUMBER_ID` | Yes | `""` | Meta WhatsApp Business Phone Number ID. |
| `WHATSAPP_BUSINESS_ACCOUNT_ID` | Recommended | `""` | Meta WhatsApp Business Account ID (WABA ID). |
| `WHATSAPP_ADMIN_NUMBERS` | Yes | `""` | Comma-separated admin numbers (`01XXXXXXXXX`, `+8801XXXXXXXXX`, or `8801XXXXXXXXX`; normalized to `8801XXXXXXXXX`). |
| `WHATSAPP_TEMPLATE_NAME` | No | `""` | If set, switches to **Template Mode**. Leave empty for **Text Mode**. |
| `WHATSAPP_TEMPLATE_LANG` | No | `bn` | Template language code (for example `bn` or `en_US`). |
| `WHATSAPP_API_VERSION` | No | `v25.0` | Meta Graph API version. |

---

## 2. Text Mode vs. Template Mode

### Text Mode (Default when `WHATSAPP_TEMPLATE_NAME` is unset)
- Sends a concise Bangla order summary (`type: "text"`) containing: order number, customer name, phone, district and thana, item list (`name × qty` + free quantity), subtotal, discount, delivery charge, grand total, and payment method (`ক্যাশ অন ডেলিভারি` or `বিকাশ` with only the last 4 characters of `TrxID` and `পেমেন্ট ভেরিফিকেশন বাকি`).
- Full street address is omitted.
- **Important Meta Limitation**: Free-form text messages only deliver if the admin recipient has messaged the business WhatsApp number within the **last 24 hours** (Meta's customer service window).

### Template Mode (Recommended for Production)
- Automatically activates when `WHATSAPP_TEMPLATE_NAME` is set.
- Delivers reliably **at any time**, even outside the 24-hour customer service window.
- Sends 6 sanitized body parameters (newlines, tabs, and >4 consecutive spaces stripped; capped at 120 chars) in this **fixed order**:
  1. `{{1}}` — Order number (e.g. `MB-2026-000123`)
  2. `{{2}}` — Customer name
  3. `{{3}}` — Customer phone
  4. `{{4}}` — District name
  5. `{{5}}` — Grand total amount (number only, e.g. `1250`)
  6. `{{6}}` — Payment method label (`ক্যাশ অন ডেলিভারি` or `বিকাশ`)

---

## 3. Ready-to-Paste Bangla Template

- **Template Name**: `mishtibag_new_order_alert`
- **Category**: `Utility`
- **Language**: `Bengali (bn)`
- **Body**:

```text
মিষ্টিব্যাগ — নতুন অর্ডার এসেছে!
অর্ডার নম্বর: {{1}}
গ্রাহক: {{2}}
ফোন: {{3}}
জেলা: {{4}}
সর্বমোট: ৳{{5}}
পেমেন্ট: {{6}}
```

---

## 4. Creating & Submitting the Template in Meta WhatsApp Manager

1. Open [Meta Business Suite -> WhatsApp Manager](https://business.facebook.com/wa/manage/message-templates/).
2. Select your WhatsApp Business Account and click **Create Template**.
3. Choose **Category: Utility**, enter name `mishtibag_new_order_alert`, and select **Bengali (bn)**.
4. Paste the Bangla body above into the Body field.
5. Add sample values for all 6 variables (`MB-2026-000123`, `রহিম আহমেদ`, `01712345678`, `ঢাকা`, `1250`, `ক্যাশ অন ডেলিভারি`).
6. Click **Submit for Review** and wait for Meta approval (usually a few minutes to a few hours).

---

## 5. Switching to Template Mode

Once the template status is **Approved**:

```bash
cd mishtibag-Server
printf '%s' "mishtibag_new_order_alert" | vercel env add WHATSAPP_TEMPLATE_NAME production
printf '%s' "bn" | vercel env add WHATSAPP_TEMPLATE_LANG production
vercel --prod
```

---

## 6. Replacing the Temporary Token with a Permanent System User Token

The 24-hour temporary token from the Meta App Dashboard expires daily. For production:

1. Open **Meta Business Settings -> Users -> System Users**.
2. Create an **Admin** System User (or select an existing one).
3. Click **Assign Assets -> Apps** and assign your WhatsApp app with **Full Control** (`Manage app`).
4. Click **Assign Assets -> WhatsApp Accounts** and assign your WABA with **Full Control**.
5. Click **Generate New Token**, select your app, set expiration to **Never**, and grant permissions:
   - `whatsapp_business_messaging`
   - `whatsapp_business_management`
6. Update `WHATSAPP_ACCESS_TOKEN` in `.env` and on Vercel (`vercel env rm WHATSAPP_ACCESS_TOKEN production` then `printf '%s' "$NEW_TOKEN" | vercel env add WHATSAPP_ACCESS_TOKEN production`), then redeploy (`vercel --prod`).

---

## 7. Moving from Meta Test Number to Production Business Number

1. Complete **Business Verification** in Meta Business Settings -> Security Center.
2. In WhatsApp Manager -> **Phone Numbers**, click **Add Phone Number** and verify your real business number via SMS or voice call (the number must not be actively registered on the standard WhatsApp mobile app).
3. Update `WHATSAPP_PHONE_NUMBER_ID` in `.env` and Vercel production to the new phone number's ID, then redeploy.
4. Any admin number can now receive alerts without needing to be added to Meta's test recipient allowlist.

---

## 8. Troubleshooting Common Meta Errors

| Error / Code | Cause | Fix |
| :--- | :--- | :--- |
| `190` / HTTP `401` | Access token expired or invalid | Generate a permanent System User token and update `WHATSAPP_ACCESS_TOKEN`. |
| `132000` / `132001` / `132012` | Template missing, wrong language, or not approved | Verify `WHATSAPP_TEMPLATE_NAME`, `WHATSAPP_TEMPLATE_LANG`, and approval status in WhatsApp Manager. |
| `131030` | Recipient not in Meta allowed test list | Add the admin number to Meta App Dashboard -> WhatsApp -> API Setup -> To list, or move to a production number. |
| `131047` | 24-hour customer service window closed (Text Mode) | Send any message from the admin phone to the business number, or switch to Template Mode. |
| `130429` / `131056` / HTTP `429` | Meta Cloud API rate limit | Wait briefly and retry; normal order volume will not hit this. |
| `TIMEOUT` / `NETWORK_ERROR` | Meta API unreachable within 8s | Check connectivity; order creation still succeeds and the attempt is logged as `FAILED`. |
