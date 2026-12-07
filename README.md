# Stride for Goals 2027

Responsive event site and registration form for the Leo Club of Colombo Millennium community marathon.

## Event and entry packages

- Sunday, 17 January 2027, Youth Centre, Colombo 07 (Wijerama Mawatha)
- 2 KM Family Fun Run, 5 KM Community Run, and 10 KM Competitive Run (ages 16+)
- Individual entry: LKR 2,500 for one runner
- Squad Pack: LKR 12,500 for 6 runners (5 paid + 1 free)
- Club Pack: LKR 25,000 for 12 runners (10 paid + 2 free)
- Every runner receives an official race BIB, finisher medal, e-certificate, and prize eligibility
- Valid individual club and sponsor codes reduce the individual entry fee by 20% to LKR 2,000
- Contact: strideforgoals@gmail.com

## Registration flow

The form lets a participant choose Individual, Squad Pack, or Club Pack. Group coordinators enter the contact, emergency contact, age, and distance for every runner and upload one payment receipt for the package. Each runner needs a unique email address; the system assigns each runner a separate BIB and emails each runner their own confirmation QR code. A group receipt is stored once and linked to all registrations in that package.

The Vercel API validates the package, runner details, entry fee, and receipt before sending the registration to Google Apps Script. Apps Script uses a lock while checking email uniqueness and allocating consecutive BIBs, then writes one row per runner to the private Google Sheet. It saves the receipt to the organizer's private Drive folder and sends the confirmation emails.

## Deploy the site

This is a static site with one serverless registration endpoint. It needs no build command; use `.` as the output directory in Vercel.

Required Vercel environment variables:

- `REGISTRATION_SHEET_WEBHOOK` — the deployed Apps Script web app URL ending in `/exec`
- `REGISTRATION_TOKEN` — the same private token configured in Apps Script

After changing `google-apps-script.gs`, paste the updated source into the organizer's Apps Script project, save, and deploy a new web app version. The Vercel API must use that deployment URL and the matching token. Do not publish the token. Limit the spreadsheet and receipt folder to the organizing team.

The Apps Script source handles both single-entry and package submissions. It adds `Entry package`, `Package slot`, and `Package total (LKR)` columns to an existing `Registrations` sheet when needed. `clearRegistrationData` clears registration rows while retaining headers and resets the next BIB to 100.

## Files

- `index.html`, `styles.css`, `script.js` — page, package selector, and client-side form
- `api/register.js` — Vercel registration endpoint and per-runner QR generation
- `google-apps-script.gs` — Google Sheet, Drive, BIB allocation, and email receiver
- `runner.html` — participant QR details page
- `assets/` — Stride for Goals and Leo Club logos
