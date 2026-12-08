# Telegram New-Order Alerts (`@mishtibag_alert_bot`)

Mishtibag sends instant admin notifications via Telegram Bot API alongside WhatsApp Cloud API whenever a new customer order is placed. Each channel runs independently in parallel after the database transaction commits, so failure or misconfiguration in either channel never breaks checkout or affects the other channel.

## 1. Create / Connect Your Bot with BotFather

1. Open [@BotFather](https://t.me/BotFather) on Telegram and run `/newbot` (for this project: `@mishtibag_alert_bot`).
2. Copy the bot token (`123456789:ABC...`) into your server environment (`TELEGRAM_BOT_TOKEN`). **Never commit or expose this token in client code, logs, or API responses.**

## 2. Discover Your Numeric Chat ID

Telegram bots cannot initiate messages until the recipient starts the bot first:

1. Open your bot on Telegram (e.g., `https://t.me/mishtibag_alert_bot`) and tap **Start** (`/start`).
   - For a group alert channel: add the bot to your admin group and send any message in the group (e.g. `/start`).
2. Fetch recent updates locally (without printing or logging the URL/token):
   ```bash
   curl -s "https://api.telegram.org/bot<YOUR_BOT_TOKEN>/getUpdates" | jq '.result[].message.chat | {id, type, title, username}'
   ```
   - Private chats have positive numeric IDs (`123456789`).
   - Supergroups/channels have negative numeric IDs (`-1001234567890`).

## 3. Environment Variables

Set these on the server (`mishtibag-Server/.env` locally, and Vercel Project Settings -> Environment Variables in Production):

```env
TELEGRAM_BOT_TOKEN=<your-botfather-token>
TELEGRAM_CHAT_IDS=<comma-separated-numeric-chat-ids>
TELEGRAM_API_BASE=https://api.telegram.org
```

## 4. Admin Settings Card & Test Alert

Open `/admin/settings` -> **Telegram New-Order Alerts**:

- **Enable / Disable**: Toggle live order alerts on Telegram without redeploying.
- **Extra Chat IDs**: Add up to 5 extra numeric chat IDs (`123456789, -1001234567890`) directly from the admin UI.
- **Send Test Alert**: Triggers `POST /api/v1/admin/notifications/telegram/test` (rate-limited to 5 requests/minute) and records the result (`SENT` / `FAILED` / `SKIPPED`) in paginated notification logs.

## 5. Failure Modes & Security Guarantees

- **`401 UNAUTHORIZED`**: Bot token is missing, invalid, or revoked.
- **`403 FORBIDDEN`**: The recipient hasn't sent `/start` to the bot yet, or blocked the bot.
- **`400 BAD_REQUEST`**: Invalid chat ID format or unsupported chat.
- **`429 RATE_LIMITED`**: Telegram rate limit exceeded (automatically retries once when `retry_after <= 3s`).
- **`TIMEOUT` / `NETWORK_ERROR`**: Bounded by a ~6s request timeout and ~10s parallel dispatch ceiling; failed attempts are recorded in `NotificationLog` without affecting order creation.
- **No Secret Leakage**: The bot token is never included in client bundles, status responses, error messages, or logs.
- **Privacy in Messages**: Alerts include order number, customer name, phone, district/thana, items summary, totals, payment method (last 4 digits of TrxID + verification warning for bKash), and a direct link to `/admin/orders` — never full street addresses or full TrxIDs.
