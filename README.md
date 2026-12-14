# scarlett-booking-site

A website for a manicure and pedicure studio with online booking and an admin panel for the master. Russian and Estonian, no frameworks, runs on Netlify Functions and Netlify Blobs.

Contact details in this repository are placeholders. The original hand-over document for the studio owner, in Russian: [README.ru.md](README.ru.md).

![Home page](screenshots/home-desktop.png)

## What it does

**For the client**

1. Chooses a service.
2. Sees only days and times that are really free: working days and hours, breaks, service duration and existing bookings are all taken into account.
3. Leaves a name and phone number, checks the request with its price and sends it.

**For the master**

- A new request appears in the admin panel and the slot is held immediately.
- Confirm, move, change or cancel a booking; a cancelled slot becomes free on the site again.
- Add bookings taken by phone, and block time off.
- New requests arrive as a Telegram notification with a link to the admin panel.

## What is handled

- **No double booking.** Each day is saved atomically using ETags. A test sends eight simultaneous requests for one slot and exactly one wins.
- **Admin access.** One password from the `ADMIN_PASSWORD` variable, a session cookie with `HttpOnly`, `Secure` and `SameSite=Strict`, and a lock after ten wrong attempts.
- **Spam.** A honeypot field, at most ten requests per hour from one address and two active requests per day from one phone number.
- **Output safety.** Client text is rendered as text, never as HTML.
- **Data retention.** Past bookings older than twelve months are deleted by a daily scheduled function; the period is configurable.
- **Graceful failure.** If the booking service is unavailable, the site shows the phone number and messengers instead of the form.

## Run locally

Node 20+.

```bash
npm install
npm run dev      # http://localhost:8080, admin panel at /admin/
```

The local server serves `site/`, runs the same API function as production and emulates Netlify Blobs in `.netlify-local/`.

```bash
npm test         # 15 API tests
npm run build    # regenerates the pages in site/ from src/content.mjs
```

## Layout

```
site/                     published pages and assets (RU, ET, admin panel)
netlify/functions/api.mjs API: free slots, requests, admin actions
netlify/functions/cleanup.mjs  daily clean-up of old bookings
netlify/lib/              schedule, storage, sign-in, Telegram
src/content.mjs           all texts, prices and contacts in both languages
src/build.mjs             builds the pages into site/
src/serve.mjs             local server with API and storage
tests/api.test.mjs        API tests
```

## Deploy

Connect the repository to Netlify; build settings come from `netlify.toml`. Set `ADMIN_PASSWORD` (required) and `TELEGRAM_BOT_TOKEN` (optional) in the site's environment variables. Netlify Drop does not work for this project because it publishes files only, without functions.
