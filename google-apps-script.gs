/**
 * Stride for Goals registration receiver.
 * Set REGISTRATION_TOKEN and SPREADSHEET_ID in Project Settings > Script properties.
 * Deploy as a Web app: execute as yourself; allow access to anyone.
 */
function doPost(event) {
  try {
    const properties = PropertiesService.getScriptProperties();
    const expectedToken = properties.getProperty("REGISTRATION_TOKEN");
    const spreadsheetId = properties.getProperty("SPREADSHEET_ID");
    if (!expectedToken || !spreadsheetId) return respond({ ok: false, error: "not_configured" });

    const data = JSON.parse(event.postData.contents || "{}");
    if (data.token !== expectedToken) return respond({ ok: false, error: "unauthorized" });

    const name = clean(data.name, 100);
    const email = clean(data.email, 254).toLowerCase();
    const phone = clean(data.phone, 30);
    const age = Number(data.age);
    const team = clean(data.team, 100);
    const distance = clean(data.distance, 40);
    const distances = ["2K Fun Run", "5K Community Run", "10K Competitive Run"];

    if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || phone.length < 7 || phone.length > 30 || !Number.isInteger(age) || age < 1 || age > 110 || distances.indexOf(distance) < 0 || data.consent !== true) {
      return respond({ ok: false, error: "invalid_registration" });
    }
    if (distance === "10K Competitive Run" && age < 16) return respond({ ok: false, error: "age_requirement" });
    if (age < 18 && data.guardianConsent !== true) return respond({ ok: false, error: "guardian_consent_required" });

    const spreadsheet = SpreadsheetApp.openById(spreadsheetId);
    let sheet = spreadsheet.getSheetByName("Registrations");
    if (!sheet) {
      sheet = spreadsheet.insertSheet("Registrations");
      sheet.appendRow(["Submitted at", "Full name", "Email", "Phone", "Age", "Run club / team", "Distance", "Guardian consent", "Entry fee (LKR)"]);
      sheet.setFrozenRows(1);
    }

    const row = [
      new Date(),
      safeCell(name),
      safeCell(email),
      safeCell(phone),
      age,
      safeCell(team),
      safeCell(distance),
      age < 18 ? "Confirmed" : "Not applicable",
      2000,
    ];
    const lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      sheet.appendRow(row);
    } finally {
      lock.releaseLock();
    }
    return respond({ ok: true });
  } catch (error) {
    return respond({ ok: false, error: "registration_failed" });
  }
}

function clean(value, limit) {
  return typeof value === "string" ? value.trim().slice(0, limit) : "";
}

function safeCell(value) {
  const text = String(value || "");
  return /^[=+@-]/.test(text) ? "'" + text : text;
}

function respond(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(ContentService.MimeType.JSON);
}
