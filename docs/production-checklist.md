# Development values to replace before going fully live

Checked on 22 December 2026 against the code and the local `.env` files. Render's own settings were not visible, so each item says where to check. No secret values are written here.

Where things are set:
- **Render**: the backend's Environment page. This is what production uses; the local `Backend/.env` only matters on this computer.
- **EAS**: `eas env:list production` in each app folder. These values are built into the app.
- **Code**: needs a code change, then a new app build or a backend deploy.

## 1. Must fix

| # | What | Found | Change to | Where |
|---|---|---|---|---|
| 1 | Email sender (`BREVO_SENDER_EMAIL`) | A personal Gmail address | `no-reply@22-logistics.com`, after verifying the domain in Brevo (Senders, Domains: add the DKIM, SPF and DMARC records in Cloudflare). Gmail addresses sent through Brevo often land in spam or are refused. | Render |
| 2 | Support email in the apps, emails and PDFs | `hello@22logistics.com` (no hyphen). That domain is set to refuse all mail, so these addresses bounce. The website uses `support@22logistics.com`, which bounces too. | One real address, such as `support@22-logistics.com` | Code: `Business-User/src/ui/SupportSheet.tsx`, `Driver/src/ui/SupportSheet.tsx`, `Business-User/app/screens/payment-details.tsx`, `payment-success.tsx`, `src/utils/businessPdf.ts`, `Backend/src/lib/email.service.ts`, `22LOGISTICS/src/routes/contact.tsx` |
| 3 | A mailbox for that address | `22-logistics.com` has no mail records, so it can't receive email yet | Turn on Cloudflare Email Routing (free) to forward `support@` to the inbox you read, or use Google Workspace or Zoho | Cloudflare |
| 4 | `SUPPORT_EMAIL` | A personal Gmail address | The same support address as item 2 | Render |
| 5 | Support phone | `+1238095832217` in both apps and the emails is not a valid number. The website numbers (`+234 80719934`, `+234 90999934`) are too short. | The real number, written as `+234…` with 10 digits after `+234` | Code (same files as item 2) |
| 6 | Paystack keys | The local secret key starts with `rk_live…`. Paystack secret keys start with `sk_live_` or `sk_test_`, and `rk_` is the format of a Stripe restricted key, so it may be the wrong key. The public key is a **test** key (`pk_test_…`). | Copy the live secret key (`sk_live_…`) from Paystack (Settings, API Keys) into Render and `Backend/.env`. Set the public key to `pk_live_…`, or delete it, since the code doesn't use it. In the Paystack dashboard (Live mode), set the callback and webhook URLs to `https://two2-logistics.onrender.com/api/payments/callback`. | Render, Paystack |
| 7 | `JWT_SECRET` | 23 characters and contains the word "secret": easy to guess | A random 64-character value (`node -e "console.log(require('crypto').randomBytes(48).toString('base64'))"`). Everyone is signed out once. **First** make sure `TWO_FACTOR_KEY` is set on Render: without it, two-step secrets are locked with `JWT_SECRET` and would stop working. | Render |
| 8 | Admin account | The default password starts with "ChangeMe". A personal Gmail is hard-coded as the fallback admin email in `Backend/src/lib/seed-admin.ts`. | Change the password in the admin dashboard and turn on two-step verification. Set `ADMIN_PASSWORD` on Render to something new, and remove the fallback email and password from the code. | Admin dashboard, Render, code |
| 9 | Firebase admin key | `logistics-69f96-firebase-adminsdk-…json` was likely uploaded with every earlier app build | Generate a new key in Firebase (Project settings, Service accounts), use it on the server, then delete the old one | Firebase |
| 10 | One database for everything | Development, production and the test suite all use the same Supabase database | A separate Supabase project for development and tests, with production kept apart | Supabase, Render, `tests/.env` |

## 2. Wrong or dead addresses

| # | What | Found | Change to | Where |
|---|---|---|---|---|
| 11 | `API_URL` (backend) | `two2-logistics-project.onrender.com`, which returns 503 (not running). The backend uses this value for the Paystack return link. | `https://two2-logistics.onrender.com` (this one answers) | Render; check its value there |
| 12 | `VITE_API_URL` (admin dashboard) | The same dead `-project` address | `https://two2-logistics.onrender.com/api` | Wherever the admin site is hosted, and `ADMIN/.env` |
| 13 | `APP_BASE_URL` | Not set, so emails link to `https://22logistics.com` (no hyphen: the wrong site) | `https://22-logistics.com` | Render |
| 14 | `APP_STORE_URL` | **Done.** The App Store link is now the default in the code (staff invite emails), and also in Refer a Friend and the website buttons. | `https://apps.apple.com/app/22logistics/id6849325346` | Nothing to set. Only set it on Render to override. |
| 15 | `BASE_URL` | A home-network address (`http://10.199.…`). Nothing uses it. | Delete it | Render, `Backend/.env` |
| 16 | Driver licence upload | Hard-coded to the Render address instead of the app's setting | Use `EXPO_PUBLIC_API_URL`, like the rest of the app | Code: `Driver/app/(auth)/complete-profile.tsx` |

## 3. Should tidy up

| # | What | Found | Suggestion |
|---|---|---|---|
| 17 | Call relay (Metered) | The username and password are written into both apps, so anyone can pull them out of the app | Check that the Metered plan is paid and covers your call volume. Later, have the backend hand out short-lived call credentials. |
| 18 | Google sign-in | Client IDs are in place | In Google Cloud, OAuth consent screen: set it to **In production**. "Testing" mode only lets up to 100 listed test users sign in. |
| 19 | Open access to the backend | `cors()` lets any website call the API | Allow only `https://22-logistics.com` and the admin site's address |
| 20 | Render plan | The service runs in Oregon; the plan wasn't visible | On the free plan the server sleeps and the first request takes 30–60 seconds. Use a paid instance for production. A Frankfurt region is closer to Nigeria. |
| 21 | Upstash Redis and Cloudinary | Both appear to be free-tier accounts; the email logo is stored on the Cloudinary account `df7l33e7p` | Make sure both belong to a company account with limits that fit your traffic |
| 22 | Server address in the apps and website | Every app has `two2-logistics.onrender.com` written in | Add a custom domain such as `api.22-logistics.com` on Render and point the apps to it, so a future hosting move doesn't need app updates |
| 23 | Test login files | `tests/.env` and `tests/.tokens.env` hold test accounts and saved login tokens | Keep them out of git (they are ignored now) and point them at the development database |
| 24 | Admin sign-in page | The email box hint shows `admin@22logistics.com` | Cosmetic: use the real domain |

## Already fine

- The Apple bundle IDs (`com.vendoramarketplace.…`) are permanent once published, and they are set correctly.
- Expo has the production API URL and Google client IDs for both apps.
- Sign-in codes are random six-digit numbers, and nothing prints them to the logs.
- `TWO_FACTOR_KEY` is set locally (check that Render has it too; see item 7).

## Suggested order

1. Items 11 and 6 (payments) and item 9 (leaked key).
2. Items 1–5 (email and phone). The code changes in 2, 5 and 16 go into the next app update.
3. Items 7 and 8 (secrets and admin), at a quiet time.
4. The rest when convenient.
