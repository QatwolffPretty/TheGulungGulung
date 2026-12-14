# The Gulung Gulung / Business HQ
GitHub-ready static frontend + Supabase PostgreSQL, Auth and Edge Function. No build step. This is a deployment starter, not a live store. Shop is closed by default.

## 1. Supabase
1. Create a new project at https://supabase.com/dashboard. SQL Editor > New query: paste and run `supabase/migrations/001_init.sql` once in an empty project. It creates the real catalog (18 products), orders, private owner authorization, ingredients, recipes, expenses and RPCs. Do not run on an existing conflicting schema.
2. Authentication > Users > Add user: create your owner account with a strong password; confirm the email. Copy its user UUID. Disable public sign-ups in Auth settings if not needed; public customers order as guests. Enable MFA for owner if you implement an MFA-enforced login flow (not included in this starter).
3. In SQL Editor, add the owner using your actual UUID:
   ```sql
   insert into private.admins(user_id) values ('REPLACE_WITH_AUTH_USER_UUID');
   ```
   Never create a public policy that lets customers insert themselves into this table.
4. From Project Connect / API Keys, copy the project URL and **publishable** key (legacy anon key also supported) into `public/config.js`. Do not use service_role, secret keys, passwords or bot tokens in frontend code. The publishable key is expected to be public; security comes from RLS and controlled RPCs.
5. Start locally with `python -m http.server 8000 --directory public`, open http://localhost:8000/admin.html, sign in. The shop is initially closed. Sessions stay in memory only; reload/expiry requires login again. Ensure owner and non-owner tests pass before opening.

## 2. Content and QR
- Admin > Website: edit hero, description, announcement, location, terms, WhatsApp (e.g. 60123456789), payment QR and open/close the shop. Changes are saved to Supabase; customer page reloads show latest content.
- Admin > Menu: edit name, category, rolls per set, price, image URL and availability. Add new menu items. Images are HTTPS URLs or repo assets; image-upload CMS is not included. Prior product photos/logo are included. No photos invented for ramen, mix or sauces.
- Optional `setup/qr-candidate.png` is extracted from the old prototype. **Verify recipient and QR against your banking app before use**. Copy the verified file to `public/assets/qr.png` (or upload to a trusted HTTPS image host) and enter `assets/qr.png` or its HTTPS URL. Do not commit the candidate in `setup/`. Actual payment is manual: after order creation the customer sees authoritative amount and QR, then enters bank reference. Receipt may be sent via WhatsApp. No automatic bank verification or receipt upload in this version.
- Set a real WhatsApp number and verify QR before opening the store. Review terms, privacy notice, pickup location and fulfilment options. Existing lead times: 2 days; 20+ rolls: 4 days. Website uses Malaysia calendar date. Only pickup and customer-arranged rider (delivery fee separate) are included.

## 3. GitHub and hosting
Create a private GitHub repo, e.g. `thegulunggulung`, and upload the contents of this folder (not the outer folder). Use GitHub as source control. GitHub Pages is not intended/permitted for free hosting commercial online shops: https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits . Use a commercial-capable static hosting provider connected to GitHub (e.g. Cloudflare Pages, subject to its current terms, or a paid commercial hosting plan). Set branch `main`, framework None, no build command, publish/output directory `public`; HTTPS on. Do NOT publish the whole repo: only public/. Admin URL is your deployed domain/admin.html. For local preview, use an HTTP server, not iPhone's file preview. No host account or repo was connected or deployed by this package.

## 4. Phone notifications (Telegram)
1. Create bot with Telegram @BotFather; send a message to your bot in your private chat. Obtain bot token and your chat ID (Telegram Bot API getUpdates, using your token locally; never expose token). Keep these private.
2. Use Supabase CLI from repo root (`supabase login`, `supabase link --project-ref YOUR_PROJECT_REF`). Generate a random webhook secret e.g. `openssl rand -hex 32`. Set secrets locally via Supabase Dashboard > Edge Functions > Secrets or CLI:
   `supabase secrets set TELEGRAM_BOT_TOKEN=... TELEGRAM_CHAT_ID=... TGG_NOTIFY_SECRET=...`
3. Deploy `supabase functions deploy notify-order --no-verify-jwt`. The function checks the custom secret itself; never remove this check. The hosted runtime supplies SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY automatically. No PII in messages, only ID, amount, channel and requested date.
4. Database > Webhooks > Create webhook: table `public.orders`, event INSERT, HTTP Request POST to `https://YOUR_PROJECT_REF.supabase.co/functions/v1/notify-order`; header `x-tgg-secret` = same random secret, `Content-Type` = application/json. If available, timeout 20s. The function claims pending orders from DB; it ignores incoming record payload. See https://supabase.com/docs/guides/database/webhooks .
5. Run `supabase/notification-cron.sql` once (replace both placeholders in SQL Editor, not GitHub) for every-minute retry. Enable pg_cron/pg_net/Vault as required. If using Supabase Cron UI instead, configure a POST every minute with same URL/header. See https://supabase.com/docs/guides/functions/schedule-functions .
6. Test with a real test order; confirm `notified_at` populated, Telegram message received, and admin's notification count decreases. Temporarily use wrong bot configuration to verify retry, then restore. Notification is at-least-once: duplicate alerts are possible if Telegram accepts a message but DB acknowledgment fails. A retry lease expires in two minutes. Supabase downtime or paused projects delay notification. No guarantee until configured and tested.

## 5. Daily operation
Customer: choose menu, date, method → place order → save order ID and private tracking code → pay confirmed QR amount → submit bank reference → track. If reference not yet submitted, use tracking to resume payment. Customer orders appear in admin immediately on refresh, notifications separately via Telegram.
Admin: review payment reference against actual bank account → verify cleared payment → Ongoing → OTW (delivery) → Delivered; pickup goes directly to collected/delivered. Cancellation before payment confirmation; refund handling not implemented. For WhatsApp orders, record them in Admin > WhatsApp orders and share tracking codes with customer. WhatsApp chat cannot automatically appear in database without official integration; direct WhatsApp chat alerts come from WhatsApp itself. Manually recorded orders also get Telegram alert.

## 6. Costing
Admin > Costing: add ingredients, pack purchase price, usable quantity and unit. For each product, specify ingredient amounts per sellable unit/set, direct extra cost (e.g. packaging if not ingredient, direct labour) and allocated overhead for pricing. Use consistent units, include waste via usable yield. Save recipe and target. Suggested prices round UP to nearest RM0.05 and may be applied only by explicit owner action.
- Unit ingredient cost = purchase price / usable quantity.
- Direct product cost = sum of recipe quantities × ingredient unit costs + direct extras, rounded to cents.
- Gross margin = (selling price - direct cost) / selling price × 100.
- Suggested selling price = (direct cost + allocated overhead) / (1 - target margin/100).
- Example: total allocated unit cost RM2.10, target 40%, suggested RM3.50. 40% markup is not 40% margin.
- P&L uses delivered orders, historical direct cost snapshots, and recorded operating expenses. Allocated overhead for pricing is NOT deducted again in P&L. Record actual overhead expenses, not ingredient costs already included in COGS. Cost snapshots are captured at order placement; recipe completeness is owner responsibility. Missing recipes cause incomplete P&L, not fake zero cost. No historical reconciliation, refund handling, stock valuation or accounting-grade reports yet. All-time reporting only.

## 7. Before public launch
- Run migration and test actual Supabase RLS: anonymous SELECT orders/ingredients/expenses blocked; non-admin authenticated user cannot edit or view private records; forged price ignored; tracking requires both random UUIDs; status update requires admin. Confirm payment and content changes across two separate browsers/devices.
- Public checkout validates and applies a simple per-phone throttle; add server-verified CAPTCHA / stronger abuse controls before public launch. Do not publish public ordering with no abuse monitoring. Review privacy, retention, backups, MFA enforcement, payment recipient, notification retries and refund process. Add monitoring and reconciliation for failed messages and abandoned orders.
- This starter has no actual production credentials, no live database, no automatic payment gateway, no receipt upload, and no automatic WhatsApp inbox integration. Test with fake customer details and do not accept real payments until verified.

## Test status
`node --check public/app.js` passed. Chromium mobile-width test with in-memory mocked API passed checkout, payment reference, owner login, status update, customer tracking, target price and content publishing. Re-run `python tests/browser_mock_test.py` with Python Playwright and Chromium at `/usr/bin/chromium` (test-only dependency). Direct browser navigation was restricted in the build environment, so the test mounts HTML/CSS/JS into the browser and mocks fetch. It does not validate actual Supabase authentication, SQL execution, RLS, network transport, Telegram, or hosting. Those are mandatory live acceptance tests above.
