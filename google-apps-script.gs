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
    const firstName = clean(runner.name, 120).split(/\s+/)[0].replace(/[^A-Za-z0-9_-]/g, "") || "Runner";
    const extension = {"application/pdf":"pdf","image/jpeg":"jpg","image/png":"png","image/webp":"webp"}[proof.mimeType] || "file";
    receipt.setName("BIB-" + bib + "-" + firstName + "." + extension);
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
  const safeHtmlName = name.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  MailApp.sendEmail({to: recipient, subject: "Stride for Goals 2027 registration - BIB " + bib,
    body: "Hello " + name + ",\n\nYour registration for " + distance + " is recorded. Your BIB number is " + bib + ". Your QR code is included below. Please bring it on event day for check-in.\n\nEntry fee: LKR " + sheet.getRange(row, 12).getValue() + " per person\nEvent: Sunday, 17 January 2027\n\nLeo Club of Colombo Millennium",
    htmlBody: '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#f1efe8;padding:24px 10px;font-family:Arial,sans-serif;color:#111a30;">' +
    '<tr><td align="center"><table role="presentation" width="620" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:620px;background:#fffdf7;border:1px solid #ddd8ca;">' +
    '<tr><td style="height:6px;background:#efb916;font-size:0;line-height:6px;">&nbsp;</td></tr>' +
    '<tr><td style="padding:20px 26px;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td width="78"><img src="https://stride-for-goals-2027.vercel.app/assets/stride-for-goals-logo.png" alt="Stride for Goals" width="72" height="72" style="display:block;border:0;"></td><td style="padding-left:14px;"><span style="font-size:18px;font-weight:800;letter-spacing:1px;color:#111a30;">STRIDE FOR GOALS</span><br><span style="font-size:10px;font-weight:bold;letter-spacing:1.5px;color:#6c7280;">2027 COMMUNITY MARATHON</span></td><td width="60" align="right"><img src="https://stride-for-goals-2027.vercel.app/assets/leo-club-logo.png" alt="Leo Club of Colombo Millennium" width="58" height="58" style="display:block;border:0;"></td></tr></table></td></tr>' +
    '<tr><td style="background:#111a30;padding:28px 30px 30px;"><p style="margin:0 0 10px;color:#efb916;font-size:11px;font-weight:bold;letter-spacing:2px;">REGISTRATION CONFIRMED</p><h1 style="margin:0;color:#fffdf7;font-size:30px;line-height:1.1;letter-spacing:1px;">YOU ARE ON THE LIST</h1><p style="margin:15px 0 0;color:#e9e7e1;font-size:15px;line-height:1.6;">Hi ' + safeHtmlName + ', your registration is confirmed. We are looking forward to seeing you at the start line.</p></td></tr>' +
    '<tr><td style="padding:24px 30px 10px;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td style="background:#efb916;padding:16px 20px;border-radius:4px;"><span style="font-size:10px;font-weight:bold;letter-spacing:2px;color:#111a30;">YOUR BIB NUMBER</span><br><strong style="display:block;margin-top:4px;font-size:38px;line-height:1;color:#111a30;">' + bib + '</strong></td></tr></table></td></tr>' +
    '<tr><td style="padding:8px 30px 18px;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #e1ddcf;"><tr><td style="padding:14px 16px;border-bottom:1px solid #e1ddcf;"><span style="font-size:10px;font-weight:bold;letter-spacing:1.5px;color:#777d88;">RACE DISTANCE</span><br><strong style="display:block;margin-top:5px;font-size:16px;color:#111a30;">' + distance + '</strong></td><td style="padding:14px 16px;border-bottom:1px solid #e1ddcf;"><span style="font-size:10px;font-weight:bold;letter-spacing:1.5px;color:#777d88;">RACE DAY</span><br><strong style="display:block;margin-top:5px;font-size:16px;color:#111a30;">17 JANUARY 2027</strong></td></tr><tr><td colspan="2" style="padding:14px 16px;"><span style="font-size:10px;font-weight:bold;letter-spacing:1.5px;color:#777d88;">ENTRY FEE PAID</span><br><strong style="display:block;margin-top:5px;font-size:16px;color:#111a30;">LKR ' + sheet.getRange(row, 12).getValue() + '</strong></td></tr></table></td></tr>' +
    '<tr><td align="center" style="padding:12px 30px 28px;"><table role="presentation" cellspacing="0" cellpadding="0" border="0" style="background:#ffffff;border:1px solid #ddd8ca;"><tr><td align="center" style="padding:18px 24px;"><p style="margin:0 0 12px;font-size:11px;font-weight:bold;letter-spacing:2px;color:#111a30;">YOUR CHECK-IN QR CODE</p><img src="cid:confirmationQr" alt="Check-in QR code for BIB ' + bib + '" width="220" height="220" style="display:block;border:0;width:220px;height:220px;"><p style="margin:12px 0 0;font-size:12px;line-height:1.5;color:#555d6b;">Save this email and show the QR code at event check-in.</p></td></tr></table></td></tr>' +
    '<tr><td style="background:#111a30;padding:18px 26px;text-align:center;"><p style="margin:0 0 7px;color:#fffdf7;font-size:12px;">Questions? <a href="mailto:strideforgoals@gmail.com" style="color:#efb916;text-decoration:none;">strideforgoals@gmail.com</a></p><p style="margin:0;color:#c6c9d0;font-size:9px;letter-spacing:1px;">LEO CLUB OF COLOMBO MILLENNIUM &middot; LEO DISTRICT 306 D1</p></td></tr>' +
    '</table></td></tr></table>', inlineImages: {confirmationQr: qrBlob}, name: "Stride for Goals 2027"});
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
