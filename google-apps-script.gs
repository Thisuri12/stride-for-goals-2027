/**
 * Stride for Goals 2027 registration receiver.
 * Script properties: REGISTRATION_TOKEN, SPREADSHEET_ID.
 * Deploy as a web app, execute as the organizer, access: Anyone.
 */
const ENTRY_FEE_LKR = 2500;
const FIRST_BIB_NUMBER = 100;
const VALID_OFFER_CODES = ["CXRSFG", "LOSSFG", "SRSFG"];
const REGISTRATION_HEADERS = [
  "Submitted at", "BIB", "Full name", "Email", "Phone", "Age", "Run club / team",
  "Distance", "Emergency contact name", "Emergency contact phone", "Guardian consent",
  "Entry fee (LKR)", "Club member", "Membership code", "Discount (LKR)", "Payment receipt (private Drive file)", "QR email status", "Request ID"
];

function doPost(event) {
  try {
    const properties = PropertiesService.getScriptProperties();
    const expectedToken = properties.getProperty("REGISTRATION_TOKEN");
    const spreadsheetId = properties.getProperty("SPREADSHEET_ID");
    if (!expectedToken || !spreadsheetId) return respond({ ok: false, error: "not_configured" });
    const data = JSON.parse(event.postData.contents || "{}");
    if (data.token !== expectedToken) return respond({ ok: false, error: "unauthorized" });
    if (data.action === "register") return registerRunner(data, spreadsheetId);
    if (data.action === "sendConfirmation") return sendConfirmation(data, spreadsheetId);
    return respond({ ok: false, error: "unknown_action" });
  } catch (error) {
    console.error(error);
    return respond({ ok: false, error: "registration_failed" });
  }
}

function registerRunner(data, spreadsheetId) {
  const runner = {
    requestId: clean(data.requestId, 80), name: clean(data.name, 100), email: clean(data.email, 254).toLowerCase(),
    phone: clean(data.phone, 30), emergencyName: clean(data.emergencyName, 100), emergencyPhone: clean(data.emergencyPhone, 30),
    age: Number(data.age), team: clean(data.team, 100), distance: clean(data.distance, 40),
    guardianConsent: data.guardianConsent === true, consent: data.consent === true, clubMember: data.clubMember === true, clubCode: clean(data.clubCode, 20).toUpperCase()
  };
  const distances = ["2K Fun Run", "5K Community Run", "10K Competitive Run"];
  if (!/^[a-f0-9-]{36}$/i.test(runner.requestId) || !runner.name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(runner.email) || runner.phone.length < 7 || !runner.emergencyName || runner.emergencyPhone.length < 7 || !Number.isInteger(runner.age) || runner.age < 1 || runner.age > 110 || distances.indexOf(runner.distance) < 0 || runner.consent !== true) return respond({ ok: false, error: "invalid_registration" });
  if (runner.distance === "10K Competitive Run" && runner.age < 16) return respond({ ok: false, error: "age_requirement" });
  if (runner.age < 18 && runner.guardianConsent !== true) return respond({ ok: false, error: "guardian_consent_required" });
  const fee = runner.clubMember ? 2000 : ENTRY_FEE_LKR;
  if ((runner.clubMember && VALID_OFFER_CODES.indexOf(runner.clubCode) < 0) || Number(data.entryFeeLkr) !== fee) return respond({ ok: false, error: "invalid_entry_fee" });
  const proof = data.paymentProof || {};
  const allowedTypes = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
  if (allowedTypes.indexOf(proof.mimeType) < 0 || typeof proof.base64 !== "string" || proof.base64.length > 2800000) return respond({ ok: false, error: "invalid_payment_receipt" });

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sheet = getRegistrationSheet(spreadsheetId);
    const requestColumn = REGISTRATION_HEADERS.indexOf("Request ID") + 1;
    const lastRow = sheet.getLastRow();
    if (lastRow > 1) {
      const match = sheet.getRange(2, requestColumn, lastRow - 1, 1).createTextFinder(runner.requestId).matchEntireCell(true).findNext();
      if (match) return respond({ ok: true, bibNumber: Number(sheet.getRange(match.getRow(), 2).getValue()), rowNumber: match.getRow() });
      const emailColumn = REGISTRATION_HEADERS.indexOf("Email") + 1;
      const registeredEmails = sheet.getRange(2, emailColumn, lastRow - 1, 1).getDisplayValues();
      if (registeredEmails.some(function (row) { return String(row[0]).trim().toLowerCase() === runner.email; })) {
        return respond({ ok: false, error: "email_already_registered" });
      }
    }
    const bytes = Utilities.base64Decode(proof.base64);
    if (!bytes.length || bytes.length > 2097152) return respond({ ok: false, error: "invalid_payment_receipt" });
    const safeName = clean(proof.fileName, 120).replace(/[\\/:*?"<>|]/g, "_") || "payment-receipt";
    const receiptBlob = Utilities.newBlob(bytes, proof.mimeType, runner.requestId + "-" + safeName);
    const receiptFolderId = PropertiesService.getScriptProperties().getProperty("RECEIPT_FOLDER_ID");
    const receipt = receiptFolderId ? DriveApp.getFolderById(receiptFolderId).createFile(receiptBlob) : DriveApp.createFile(receiptBlob);
    const bib = Math.max(FIRST_BIB_NUMBER, Number(PropertiesService.getScriptProperties().getProperty("NEXT_BIB_NUMBER")) || FIRST_BIB_NUMBER);
    const row = sheet.getLastRow() + 1;
    sheet.appendRow([new Date(), bib, safeCell(runner.name), safeCell(runner.email), safeCell(runner.phone), runner.age,
      safeCell(runner.team), safeCell(runner.distance), safeCell(runner.emergencyName), safeCell(runner.emergencyPhone),
      runner.age < 18 ? "Confirmed" : "Not applicable", fee, runner.clubMember ? "Yes" : "No", runner.clubMember ? runner.clubCode : "", runner.clubMember ? 500 : 0, receipt.getUrl(), "Pending", runner.requestId]);
    PropertiesService.getScriptProperties().setProperty("NEXT_BIB_NUMBER", String(bib + 1));
    return respond({ ok: true, bibNumber: bib, rowNumber: row });
  } finally { lock.releaseLock(); }
}

function sendConfirmation(data, spreadsheetId) {
  const bib = Number(data.bibNumber), row = Number(data.rowNumber), qrBase64 = data.qrPngBase64;
  if (!Number.isInteger(bib) || bib < FIRST_BIB_NUMBER || !Number.isInteger(row) || row < 2 || typeof qrBase64 !== "string" || qrBase64.length > 200000) return respond({ ok: false, error: "invalid_confirmation" });
  const sheet = getRegistrationSheet(spreadsheetId);
  if (Number(sheet.getRange(row, 2).getValue()) !== bib) return respond({ ok: false, error: "registration_not_found" });
  const recipient = String(sheet.getRange(row, 4).getValue()), name = String(sheet.getRange(row, 3).getValue()), distance = String(sheet.getRange(row, 8).getValue());
  if (!recipient || !name) return respond({ ok: false, error: "registration_not_found" });
  const qrBlob = Utilities.newBlob(Utilities.base64Decode(qrBase64), "image/png", "stride-for-goals-bib-" + bib + ".png");
  MailApp.sendEmail({to: recipient, subject: "Stride for Goals 2027 registration — BIB " + bib,
    body: "Hello " + name + ",\n\nYour registration for " + distance + " is recorded. Your BIB number is " + bib + ". Your QR code is attached. Please bring it on event day for check-in.\n\nEntry fee: LKR " + sheet.getRange(row, 12).getValue() + " per person\nEvent: Sunday, 17 January 2027\n\nLeo Club of Colombo Millennium",
    attachments: [qrBlob], name: "Stride for Goals 2027"});
  sheet.getRange(row, 17).setValue("Sent " + new Date());
  return respond({ ok: true, emailSent: true });
}

function getRegistrationSheet(spreadsheetId) {
  const spreadsheet = SpreadsheetApp.openById(spreadsheetId);
  let sheet = spreadsheet.getSheetByName("Registrations");
  if (!sheet) sheet = spreadsheet.insertSheet("Registrations");
  if (sheet.getLastRow() <= 1) {
    sheet.getRange(1, 1, 1, REGISTRATION_HEADERS.length).setValues([REGISTRATION_HEADERS]);
    sheet.setFrozenRows(1);
  }
  return sheet;
}
function clean(value, limit) { return typeof value === "string" ? value.trim().slice(0, limit) : ""; }
function safeCell(value) { const text = String(value || ""); return /^[=+@-]/.test(text) ? "'" + text : text; }
function respond(payload) { return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(ContentService.MimeType.JSON); }
