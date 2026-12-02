# Stride for Goals 2027

Responsive event website and registration page for the Leo Club of Colombo Millennium community marathon.

## Event details used

- Sunday, 17 January 2027
- Youth Centre, Colombo 07 (Wijerama Mawatha)
- 2K family fun run, 5K community run, and 10K competitive run
- Entry fee: LKR 2,000 per person
- The 10K is for participants aged 16 and over; awards are described in the proposal
- Event schedule is shown as tentative, as specified in the proposal
- Contact: cmillenniumleos@gmail.com

## Deploy the site

This is a static site with one small serverless registration endpoint. No framework or build command is needed.

1. Put this folder in a GitHub repository.
2. Import the repository in Vercel and deploy it as a static project. Leave the build command blank and use `.` as the output directory.
3. The site can render immediately. Set up the Google Sheet receiver below before accepting online registrations.

Vercel's free Hobby plan is intended for personal and non-commercial use. This is a charity/community event; confirm the event website fits the current Hobby-plan terms before publishing. The free plan includes usage caps, so a larger audience may need another plan or host. See [Vercel Hobby](https://vercel.com/docs/plans/hobby) and [Vercel pricing](https://vercel.com/pricing).

## Enable online registration storage (free)

The registration API forwards only the submitted registration fields to a Google Apps Script web app. The Apps Script app appends them to a private Google Sheet. It does not collect or store payment details.

1. Create a Google Sheet for event registrations.
2. In the sheet, choose **Extensions → Apps Script**, then paste the contents of `google-apps-script.gs` and save.
3. In Apps Script **Project Settings → Script properties**, add:
   - `SPREADSHEET_ID` — the ID from the Google Sheet URL (between `/d/` and `/edit`).
   - `REGISTRATION_TOKEN` — a long, random secret string. Use a different token from any account password.
4. Deploy the script as a **Web app**, executing as your account, with access set to **Anyone**. Copy the web app URL ending in `/exec`.
5. In Vercel **Project → Settings → Environment Variables**, set:
   - `REGISTRATION_SHEET_WEBHOOK` = the Apps Script `/exec` URL.
   - `REGISTRATION_TOKEN` = the same secret set in Apps Script.
6. Redeploy the project. New submissions will create a `Registrations` tab and append the entry.

The Apps Script URL is publicly reachable, but the Vercel API keeps the shared token out of the browser. Do not publish the token or add it to a client-side file. Limit access to the Google Sheet to the organizing team. The sheet stores contact details and should be managed as personal data.

Until both Vercel environment variables are configured, submitting the form opens a prefilled email to the event team instead of saving the details online. The participant must review and send that email to finish registration. Payment instructions are not included because the proposal did not provide them; the site displays only the confirmed LKR 2,000 per-person fee.

## Files

- `index.html`, `styles.css`, `script.js` — page and client-side form
- `api/register.js` — Vercel serverless form endpoint
- `google-apps-script.gs` — Google Sheet receiver
- `assets/` — the supplied Stride for Goals and Leo Club logos
