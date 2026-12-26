# Data Collector App

A lightweight, zero-dependency web app that collects **Name**, **Gender**, **Age**, and **Gmail**. On submission, it:

1. Appends a new row (`Timestamp`, `Name`, `Gender`, `Age`, `Gmail`) to your Google Sheet:
   `https://docs.google.com/spreadsheets/d/1rq6-C0Q9EZwnH-VSBBGOqJL59u2YIlXdZi0Cwrxfqi8/edit?usp=drive_link`
2. Sends an email notification with the submitted details to **`okabhi@gmail.com`** (with `Reply-To` set to the submitter's Gmail).

## Deploy on Vercel (Shareable Public URL)

1. Import this GitHub repository (`Abhidea/DataCollect`) in [Vercel](https://vercel.com/new).
2. Under **Environment Variables**, add:
   - **Name:** `APPS_SCRIPT_URL`
   - **Value:** Your deployed Google Apps Script Web App URL (`https://script.google.com/macros/s/.../exec`)
3. Click **Deploy**.

Vercel automatically serves `public/` as the frontend and `api/submit.js` + `api/config.js` as serverless functions. In Vercel public mode, visitors see only the clean 4-field submission form (admin setup controls and other users' submissions are hidden).

## Local Development

```bash
node scripts/dev-server.js
```

Then open **http://127.0.0.1:3000** in your browser.

## Google Apps Script Setup

The Google Sheets & Email backend lives in [`google-apps-script/Code.gs`](google-apps-script/Code.gs):

1. Open your [Google Sheet](https://docs.google.com/spreadsheets/d/1rq6-C0Q9EZwnH-VSBBGOqJL59u2YIlXdZi0Cwrxfqi8/edit?usp=drive_link) → **Extensions → Apps Script**.
2. Paste `google-apps-script/Code.gs` and save.
3. Click **Deploy → New deployment → Web app** (**Execute as:** `Me`, **Who has access:** `Anyone`), authorize permissions, and copy the `/exec` URL.

## Running Tests

```bash
node --test
```

## Project Structure

- `public/index.html`, `public/styles.css`, `public/app.js` — Form UI
- `api/config.js`, `api/submit.js`, `api/submissions.js` — Vercel Serverless Functions
- `lib/core.js` — Shared validation and Apps Script response parsing
- `scripts/dev-server.js` — Local zero-dependency HTTP server
- `google-apps-script/Code.gs` — Google Apps Script for Google Sheets + Gmail notification
- `vercel.json` — Vercel static + serverless config
- `test/server.test.js` — Automated unit and integration tests
