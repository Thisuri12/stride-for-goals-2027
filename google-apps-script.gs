/**
 * Stride for Goals 2027 registration receiver.
 * Script properties: REGISTRATION_TOKEN, SPREADSHEET_ID.
 * Deploy as a web app, execute as the organizer, access: Anyone.
 */
const ENTRY_FEE_LKR = 2500;
const BIB_STARTS = { "2K Fun Run": 2001, "5K Community Run": 5001, "10K Competitive Run": 1001 };
const BIB_PROPERTY_KEYS = { "2K Fun Run": "NEXT_BIB_2K", "5K Community Run": "NEXT_BIB_5K", "10K Competitive Run": "NEXT_BIB_10K" };
const VALID_OFFER_CODES = ["LOSSFG", "CXR20", "STRIDERS20", "ECOFIT20"];
const BIB_REISSUE_ENDPOINT = "https://stride-for-goals-2027.vercel.app/api/reissue-bibs";
const BIB_REISSUE_BATCH_SIZE = 12;
const REGISTRATION_HEADERS = [
  "Submitted at", "BIB", "Full name", "Email", "Phone", "Age", "Run club / team",
  "Distance", "Emergency contact name", "Emergency contact phone", "Guardian consent",
  "Entry fee (LKR)", "Club member", "Membership code", "Discount (LKR)", "Payment receipt (private Drive file)", "QR email status", "Request ID", "Entry package", "Package slot", "Package total (LKR)", "Health and distance declaration"
];

function doPost(event) {
  try {
    const properties = PropertiesService.getScriptProperties();
    const expectedToken = properties.getProperty("REGISTRATION_TOKEN");
    const spreadsheetId = properties.getProperty("SPREADSHEET_ID");
    if (!expectedToken || !spreadsheetId) return respond({ ok: false, error: "not_configured" });
    const data = JSON.parse(event.postData.contents || "{}");
    if (data.token !== expectedToken) return respond({ ok: false, error: "unauthorized" });
    if (data.action === "registerPackage") return registerPackage(data, spreadsheetId);
    if (data.action === "register") return registerRunner(data, spreadsheetId);
    if (data.action === "sendConfirmations") return sendConfirmations(data, spreadsheetId);
    if (data.action === "sendConfirmation") return sendConfirmation(data, spreadsheetId);
    return respond({ ok: false, error: "unknown_action" });
  } catch (error) {
    console.error(error);
    return respond({ ok: false, error: "registration_failed" });
  }
}

function registerPackage(data, spreadsheetId) {
  const packages = { individual: { count: 1, fee: 2500 }, squad: { count: 6, fee: 12000 }, club: { count: 12, fee: 24000 } };
  const packageType = clean(data.packageType, 20), pack = packages[packageType];
  const requestId = clean(data.requestId, 80), input = Array.isArray(data.runners) ? data.runners : [];
  if (!pack || input.length !== pack.count) return respond({ ok: false, error: "invalid_package" });
  if (!/^[a-f0-9-]{36}$/i.test(requestId) || data.consent !== true || data.healthDeclaration !== true) return respond({ ok: false, error: "invalid_registration" });
  const groupTeam = clean(data.team, 100);
  const runners = input.map(function (item) { return {
    name: clean(item.name, 100), email: clean(item.email, 254).toLowerCase(), phone: clean(item.phone, 30),
    emergencyName: clean(item.emergencyName, 100), emergencyPhone: clean(item.emergencyPhone, 30), age: Number(item.age),
    team: clean(item.team, 100) || groupTeam, distance: clean(item.distance, 40), guardianConsent: item.guardianConsent === true
  }; });
  const distances = ["2K Fun Run", "5K Community Run", "10K Competitive Run"];
  if (runners.some(function (r) { return !r.name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.email) || r.phone.length < 7 || !r.emergencyName || r.emergencyPhone.length < 7 || !Number.isInteger(r.age) || r.age < 1 || r.age > 110 || distances.indexOf(r.distance) < 0; })) return respond({ ok: false, error: "invalid_registration" });
  if (runners.some(function (r) { return r.distance === "10K Competitive Run" && r.age < 16; })) return respond({ ok: false, error: "age_requirement" });
  if (runners.some(function (r) { return r.age < 18 && !r.guardianConsent; })) return respond({ ok: false, error: "guardian_consent_required" });
  const emails = runners.map(function (r) { return r.email; });
  if (emails.some(function (email, index) { return emails.indexOf(email) !== index; })) return respond({ ok: false, error: "duplicate_group_email" });
  const clubMember = packageType === "individual" && data.clubMember === true;
  const clubCode = clean(data.clubCode, 20).toUpperCase();
  if (packageType !== "individual" && (data.clubMember === true || clubCode)) return respond({ ok: false, error: "invalid_entry_fee" });
  const fee = pack.fee - (clubMember ? 500 : 0);
  if ((clubMember && VALID_OFFER_CODES.indexOf(clubCode) < 0) || Number(data.entryFeeLkr) !== fee) return respond({ ok: false, error: "invalid_entry_fee" });
  const proof = data.paymentProof || {}, allowedTypes = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
  if (allowedTypes.indexOf(proof.mimeType) < 0 || typeof proof.base64 !== "string" || proof.base64.length > 2800000) return respond({ ok: false, error: "invalid_payment_receipt" });
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const sheet = getRegistrationSheet(spreadsheetId);
    const requestColumn = REGISTRATION_HEADERS.indexOf("Request ID") + 1, emailColumn = REGISTRATION_HEADERS.indexOf("Email") + 1, lastRow = sheet.getLastRow();
    const keys = runners.map(function (_, i) { return requestId + "-" + (i + 1); });
    if (lastRow > 1) {
      const oldIds = sheet.getRange(2, requestColumn, lastRow - 1, 1).getDisplayValues().map(function (r) { return String(r[0]); });
      const rowsFound = keys.map(function (key) { const i = oldIds.indexOf(key); return i < 0 ? 0 : i + 2; });
      if (rowsFound.every(function (row) { return row > 0; })) return respond({ ok: true, entries: rowsFound.map(function (row) { return { bibNumber: Number(sheet.getRange(row, 2).getValue()), rowNumber: row }; }) });
      if (rowsFound.some(function (row) { return row > 0; })) return respond({ ok: false, error: "registration_failed" });
      const oldEmails = sheet.getRange(2, emailColumn, lastRow - 1, 1).getDisplayValues().map(function (r) { return String(r[0]).trim().toLowerCase(); });
      if (emails.some(function (email) { return oldEmails.indexOf(email) >= 0; })) return respond({ ok: false, error: "email_already_registered" });
    }
    const bytes = Utilities.base64Decode(proof.base64);
    if (!bytes.length || bytes.length > 2097152) return respond({ ok: false, error: "invalid_payment_receipt" });
    const safeName = clean(proof.fileName, 120).replace(/[\\/:*?"<>|]/g, "_") || "payment-receipt";
    const blob = Utilities.newBlob(bytes, proof.mimeType, requestId + "-" + safeName);
    const folderId = PropertiesService.getScriptProperties().getProperty("RECEIPT_FOLDER_ID");
    const receipt = folderId ? DriveApp.getFolderById(folderId).createFile(blob) : DriveApp.createFile(blob);
    const bibNumbers = allocateBibNumbers(sheet, runners);
    const firstName = runners[0].name.split(/\s+/)[0].replace(/[^A-Za-z0-9_-]/g, "") || "Runner";
    const ext = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" }[proof.mimeType] || "file";
    receipt.setName("BIB-" + bibNumbers[0] + "-" + firstName + (runners.length > 1 ? "-group" : "") + "." + ext);
    const firstRow = sheet.getLastRow() + 1, submittedAt = new Date();
    const rows = runners.map(function (runner, index) {
      const runnerFee = packageType === "individual" ? fee : (index < (packageType === "squad" ? 5 : 10) ? 2500 : 0);
      const slotType = packageType === "individual" || index < (packageType === "squad" ? 5 : 10) ? "Paid" : "Complimentary";
      return [submittedAt, bibNumbers[index], safeCell(runner.name), safeCell(runner.email), safeCell(runner.phone), runner.age,
        safeCell(runner.team), safeCell(runner.distance), safeCell(runner.emergencyName), safeCell(runner.emergencyPhone),
        runner.age < 18 ? "Confirmed" : "Not applicable", runnerFee, clubMember ? "Yes" : "No", clubMember ? clubCode : "",
        clubMember ? 500 : 0, receipt.getUrl(), "Pending", keys[index], packageType, slotType, fee, "Confirmed"];
    });
    sheet.getRange(firstRow, 1, rows.length, REGISTRATION_HEADERS.length).setValues(rows);
    return respond({ ok: true, entries: runners.map(function (r, i) { return { bibNumber: bibNumbers[i], rowNumber: firstRow + i, name: r.name, age: r.age, distance: r.distance, team: r.team }; }) });
  } finally { lock.releaseLock(); }
}

function registerRunner(data, spreadsheetId) {
  const runner = {
    requestId: clean(data.requestId, 80), name: clean(data.name, 100), email: clean(data.email, 254).toLowerCase(),
    phone: clean(data.phone, 30), emergencyName: clean(data.emergencyName, 100), emergencyPhone: clean(data.emergencyPhone, 30),
    age: Number(data.age), team: clean(data.team, 100), distance: clean(data.distance, 40),
    guardianConsent: data.guardianConsent === true, consent: data.consent === true, healthDeclaration: data.healthDeclaration === true, clubMember: data.clubMember === true, clubCode: clean(data.clubCode, 20).toUpperCase()
  };
  const distances = ["2K Fun Run", "5K Community Run", "10K Competitive Run"];
  if (!/^[a-f0-9-]{36}$/i.test(runner.requestId) || !runner.name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(runner.email) || runner.phone.length < 7 || !runner.emergencyName || runner.emergencyPhone.length < 7 || !Number.isInteger(runner.age) || runner.age < 1 || runner.age > 110 || distances.indexOf(runner.distance) < 0 || runner.consent !== true || runner.healthDeclaration !== true) return respond({ ok: false, error: "invalid_registration" });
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
    const bib = allocateBibNumbers(sheet, [runner])[0];
    const firstName = clean(runner.name, 120).split(/\s+/)[0].replace(/[^A-Za-z0-9_-]/g, "") || "Runner";
    const extension = {"application/pdf":"pdf","image/jpeg":"jpg","image/png":"png","image/webp":"webp"}[proof.mimeType] || "file";
    receipt.setName("BIB-" + bib + "-" + firstName + "." + extension);
    const row = sheet.getLastRow() + 1;
    sheet.appendRow([new Date(), bib, safeCell(runner.name), safeCell(runner.email), safeCell(runner.phone), runner.age,
      safeCell(runner.team), safeCell(runner.distance), safeCell(runner.emergencyName), safeCell(runner.emergencyPhone),
      runner.age < 18 ? "Confirmed" : "Not applicable", fee, runner.clubMember ? "Yes" : "No", runner.clubMember ? runner.clubCode : "", runner.clubMember ? 500 : 0, receipt.getUrl(), "Pending", runner.requestId, "individual", "Paid", fee, "Confirmed"]);
    return respond({ ok: true, bibNumber: bib, rowNumber: row });
  } finally { lock.releaseLock(); }
}

function sendConfirmations(data, spreadsheetId) {
  const registrations = Array.isArray(data.registrations) ? data.registrations : [];
  if (!registrations.length || registrations.length > 12) return respond({ ok: false, error: "invalid_confirmation" });
  let allSent = true;
  for (let i = 0; i < registrations.length; i++) {
    const item = registrations[i];
    const result = JSON.parse(sendConfirmation({ bibNumber: item.bibNumber, rowNumber: item.rowNumber, qrPngBase64: item.qrPngBase64 }, spreadsheetId).getContent());
    if (result.ok !== true || result.emailSent !== true) allSent = false;
  }
  return respond({ ok: true, emailSent: allSent });
}

function sendConfirmation(data, spreadsheetId) {
  const bib = Number(data.bibNumber), row = Number(data.rowNumber), qrBase64 = data.qrPngBase64;
  if (!Number.isInteger(bib) || bib < 1 || !Number.isInteger(row) || row < 2 || typeof qrBase64 !== "string" || qrBase64.length > 200000) return respond({ ok: false, error: "invalid_confirmation" });
  const sheet = getRegistrationSheet(spreadsheetId);
  if (Number(sheet.getRange(row, 2).getValue()) !== bib) return respond({ ok: false, error: "registration_not_found" });
  const recipient = String(sheet.getRange(row, 4).getValue()), name = String(sheet.getRange(row, 3).getValue()), distance = String(sheet.getRange(row, 8).getValue());
  const packageColumn = REGISTRATION_HEADERS.indexOf("Entry package") + 1;
  const packageType = String(sheet.getRange(row, packageColumn).getValue() || "individual");
  const packageName = packageType === "squad" ? "Squad Pack (5 paid + 1 free)" : packageType === "club" ? "Club Pack (10 paid + 2 free)" : "Individual Entry";
  const eventLocation = "Viharamahadevi Park, Colombo 07";
  const eventStartTime = "6:00 AM";
  const entryFee = Number(sheet.getRange(row, 12).getValue()) || 0;
  const feeText = entryFee ? "LKR " + entryFee : "Included in the group package";
  if (!recipient || !name) return respond({ ok: false, error: "registration_not_found" });
  const qrBlob = Utilities.newBlob(Utilities.base64Decode(qrBase64), "image/png", "stride-for-goals-bib-" + bib + ".png");
  const safeHtmlName = name.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  MailApp.sendEmail({to: recipient, subject: "Stride for Goals 2027 registration - BIB " + bib,
    body: "Hello " + name + ",\n\nYour registration for " + distance + " is recorded under the " + packageName + ". Your BIB number is " + bib + ". Your QR code is included below. Please bring it on event day for check-in.\n\nEvent: Sunday, 17 January 2027\nStarting at: " + eventStartTime + "\nLocation: " + eventLocation + "\nEntry fee: " + feeText + "\n\nLeo Club of Colombo Millennium",
    htmlBody: '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#f1efe8;padding:24px 10px;font-family:Arial,sans-serif;color:#111a30;">' +
    '<tr><td align="center"><table role="presentation" width="620" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:620px;background:#fffdf7;border:1px solid #ddd8ca;">' +
    '<tr><td style="height:6px;background:#efb916;font-size:0;line-height:6px;">&nbsp;</td></tr>' +
    '<tr><td style="padding:20px 26px;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td width="78"><img src="https://stride-for-goals-2027.vercel.app/assets/stride-for-goals-logo.png" alt="Stride for Goals" width="72" height="72" style="display:block;border:0;"></td><td style="padding-left:14px;"><span style="font-size:18px;font-weight:800;letter-spacing:1px;color:#111a30;">STRIDE FOR GOALS</span><br><span style="font-size:10px;font-weight:bold;letter-spacing:1.5px;color:#6c7280;">2027 COMMUNITY MARATHON</span></td><td width="60" align="right"><img src="https://stride-for-goals-2027.vercel.app/assets/leo-club-logo.png" alt="Leo Club of Colombo Millennium" width="58" height="58" style="display:block;border:0;"></td></tr></table></td></tr>' +
    '<tr><td style="background:#111a30;padding:28px 30px 30px;"><p style="margin:0 0 10px;color:#efb916;font-size:11px;font-weight:bold;letter-spacing:2px;">REGISTRATION CONFIRMED</p><h1 style="margin:0;color:#fffdf7;font-size:30px;line-height:1.1;letter-spacing:1px;">YOU ARE ON THE LIST</h1><p style="margin:15px 0 0;color:#e9e7e1;font-size:15px;line-height:1.6;">Hi ' + safeHtmlName + ', your registration is confirmed. We are looking forward to seeing you at the start line.</p></td></tr>' +
    '<tr><td style="padding:24px 30px 10px;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td style="background:#efb916;padding:16px 20px;border-radius:4px;"><span style="font-size:10px;font-weight:bold;letter-spacing:2px;color:#111a30;">YOUR BIB NUMBER</span><br><strong style="display:block;margin-top:4px;font-size:38px;line-height:1;color:#111a30;">' + bib + '</strong></td></tr></table></td></tr>' +
    '<tr><td style="padding:8px 30px 18px;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #e1ddcf;"><tr><td colspan="2" style="padding:12px 16px;border-bottom:1px solid #e1ddcf;"><span style="font-size:10px;font-weight:bold;letter-spacing:1.5px;color:#777d88;">ENTRY PACKAGE</span><br><strong style="display:block;margin-top:5px;font-size:15px;color:#111a30;">' + packageName + '</strong></td></tr><tr><td style="padding:14px 16px;border-bottom:1px solid #e1ddcf;"><span style="font-size:10px;font-weight:bold;letter-spacing:1.5px;color:#777d88;">RACE DISTANCE</span><br><strong style="display:block;margin-top:5px;font-size:16px;color:#111a30;">' + distance + '</strong></td><td style="padding:14px 16px;border-bottom:1px solid #e1ddcf;"><span style="font-size:10px;font-weight:bold;letter-spacing:1.5px;color:#777d88;">RACE DAY</span><br><strong style="display:block;margin-top:5px;font-size:16px;color:#111a30;">17 JANUARY 2027</strong></td></tr><tr><td colspan="2" style="padding:14px 16px;border-bottom:1px solid #e1ddcf;background:#fff8dd;"><span style="font-size:10px;font-weight:bold;letter-spacing:1.5px;color:#777d88;">EVENT LOCATION</span><br><strong style="display:block;margin-top:5px;font-size:16px;color:#111a30;">' + eventLocation + '</strong></td></tr><tr><td colspan="2" style="padding:14px 16px;border-bottom:1px solid #e1ddcf;background:#fff8dd;"><span style="font-size:10px;font-weight:bold;letter-spacing:1.5px;color:#777d88;">STARTING AT</span><br><strong style="display:block;margin-top:5px;font-size:20px;color:#111a30;">' + eventStartTime + '</strong></td></tr><tr><td colspan="2" style="padding:14px 16px;"><span style="font-size:10px;font-weight:bold;letter-spacing:1.5px;color:#777d88;">ENTRY FEE PAID</span><br><strong style="display:block;margin-top:5px;font-size:16px;color:#111a30;">' + feeText + '</strong></td></tr></table></td></tr>' +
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
  } else {
    let currentHeaders = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getDisplayValues()[0];
    REGISTRATION_HEADERS.forEach(function (header) {
      if (currentHeaders.indexOf(header) < 0) {
        const column = sheet.getLastColumn() + 1;
        sheet.getRange(1, column).setValue(header);
        currentHeaders[column - 1] = header;
      }
    });
  }
  return sheet;
}

function allocateBibNumbers(sheet, runners) {
  const properties = PropertiesService.getScriptProperties();
  const distanceColumn = REGISTRATION_HEADERS.indexOf("Distance") + 1;
  const bibColumn = REGISTRATION_HEADERS.indexOf("BIB") + 1;
  const lastRow = sheet.getLastRow();
  const nextByDistance = {};
  const usedBibs = new Set();
  let existing = [];
  if (lastRow > 1) {
    existing = sheet.getRange(2, 1, lastRow - 1, Math.max(bibColumn, distanceColumn)).getValues();
    existing.forEach(function (row) {
      const bib = Number(row[bibColumn - 1]);
      if (Number.isInteger(bib) && bib > 0) usedBibs.add(bib);
    });
  }
  Object.keys(BIB_STARTS).forEach(function (distance) {
    let next = Math.max(BIB_STARTS[distance], Number(properties.getProperty(BIB_PROPERTY_KEYS[distance])) || BIB_STARTS[distance]);
    existing.forEach(function (row) {
      if (String(row[distanceColumn - 1]) === distance) {
        const bib = Number(row[bibColumn - 1]);
        if (Number.isInteger(bib) && bib >= BIB_STARTS[distance]) next = Math.max(next, bib + 1);
      }
    });
    nextByDistance[distance] = next;
  });
  const allocated = runners.map(function (runner) {
    const distance = runner.distance;
    if (!BIB_STARTS[distance]) throw new Error("unsupported_distance");
    while (usedBibs.has(nextByDistance[distance])) nextByDistance[distance]++;
    const bib = nextByDistance[distance]++;
    usedBibs.add(bib);
    return bib;
  });
  Object.keys(nextByDistance).forEach(function (distance) {
    if (nextByDistance[distance] > BIB_STARTS[distance]) properties.setProperty(BIB_PROPERTY_KEYS[distance], String(nextByDistance[distance]));
  });
  return allocated;
}

function clearRegistrationData() {
  const properties = PropertiesService.getScriptProperties();
  const spreadsheetId = properties.getProperty("SPREADSHEET_ID");
  if (!spreadsheetId) throw new Error("SPREADSHEET_ID is not configured.");
  const sheet = getRegistrationSheet(spreadsheetId);
  const lastRow = sheet.getLastRow();
  if (lastRow > 1) sheet.getRange(2, 1, lastRow - 1, Math.max(sheet.getLastColumn(), REGISTRATION_HEADERS.length)).clearContent();
  Object.keys(BIB_PROPERTY_KEYS).forEach(function (distance) { properties.deleteProperty(BIB_PROPERTY_KEYS[distance]); });
  return "Registration data cleared; BIB sequences will restart at their distance-specific starting numbers.";
}

function renumberExistingRegistrationsAndEmailUpdatedPasses() {
  const properties = PropertiesService.getScriptProperties();
  if (properties.getProperty("BIB_REISSUE_CURSOR")) throw new Error("A BIB update email run is already in progress.");
  const spreadsheetId = properties.getProperty("SPREADSHEET_ID");
  const token = properties.getProperty("REGISTRATION_TOKEN");
  if (!spreadsheetId || !token) throw new Error("Registration spreadsheet or token is not configured.");
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  let count = 0, lastRow = 1;
  try {
    const sheet = getRegistrationSheet(spreadsheetId);
    lastRow = sheet.getLastRow();
    if (lastRow <= 1) {
      Object.keys(BIB_PROPERTY_KEYS).forEach(function (distance) { properties.setProperty(BIB_PROPERTY_KEYS[distance], String(BIB_STARTS[distance])); });
      return "No current runners to renumber. New BIBs will start at the distance-specific numbers.";
    }
    const rows = sheet.getRange(2, 1, lastRow - 1, sheet.getLastColumn()).getValues();
    const nextByDistance = Object.assign({}, BIB_STARTS), usedBibs = new Set();
    const bibs = rows.map(function (row, index) {
      const name = String(row[2] || "").trim(), email = String(row[3] || "").trim();
      if (!name && !email) return [row[1]];
      const distance = String(row[7] || "").trim();
      if (!BIB_STARTS[distance]) throw new Error("Cannot renumber row " + (index + 2) + ": unknown distance " + distance + ". No BIBs were changed.");
      count++;
      while (usedBibs.has(nextByDistance[distance])) nextByDistance[distance]++;
      usedBibs.add(nextByDistance[distance]);
      return [nextByDistance[distance]++];
    });
    sheet.getRange(2, 2, bibs.length, 1).setValues(bibs);
    Object.keys(BIB_PROPERTY_KEYS).forEach(function (distance) { properties.setProperty(BIB_PROPERTY_KEYS[distance], String(nextByDistance[distance])); });
    properties.setProperty("BIB_REISSUE_CURSOR", "2");
    properties.setProperty("BIB_REISSUE_LAST_ROW", String(lastRow));
    properties.setProperty("BIB_REISSUE_STATUS", "Sending updated BIB and QR emails");
  } finally { lock.releaseLock(); }
  processBIBReissueBatch();
  return "Renumbered " + count + " current runners by distance and started sending their updated BIB and QR emails in batches.";
}

function processBIBReissueBatch() {
  const properties = PropertiesService.getScriptProperties();
  const cursor = Number(properties.getProperty("BIB_REISSUE_CURSOR"));
  const lastRow = Number(properties.getProperty("BIB_REISSUE_LAST_ROW"));
  if (!cursor || !lastRow) return "No BIB email updates are queued.";
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const sheet = getRegistrationSheet(properties.getProperty("SPREADSHEET_ID"));
    const endRow = Math.min(lastRow, cursor + BIB_REISSUE_BATCH_SIZE - 1);
    const values = sheet.getRange(cursor, 1, endRow - cursor + 1, sheet.getLastColumn()).getValues();
    const registrations = values.map(function (row, offset) {
      if (!row[2] && !row[3]) return null;
      return { bibNumber: Number(row[1]), rowNumber: cursor + offset, name: String(row[2]), age: Number(row[5]), team: String(row[6] || ""), distance: String(row[7]), packageType: String(row[18] || "individual") };
    }).filter(function (item) { return item !== null; });
    if (registrations.length) {
      const response = UrlFetchApp.fetch(BIB_REISSUE_ENDPOINT, {
        method: "post", contentType: "application/json", payload: JSON.stringify({ token: properties.getProperty("REGISTRATION_TOKEN"), runners: registrations }),
        muteHttpExceptions: true
      });
      let result;
      try { result = JSON.parse(response.getContentText()); } catch (_) { result = null; }
      if (response.getResponseCode() < 200 || response.getResponseCode() >= 300 || !result || result.ok !== true || result.emailSent !== true) {
        properties.setProperty("BIB_REISSUE_STATUS", "Email batch failed at row " + cursor + ". Fix the issue and resume this batch.");
        throw new Error("Updated BIB email batch failed at row " + cursor + ". Response: " + response.getResponseCode());
      }
    }
    const nextRow = endRow + 1;
    if (nextRow <= lastRow) {
      properties.setProperty("BIB_REISSUE_CURSOR", String(nextRow));
      properties.setProperty("BIB_REISSUE_STATUS", "Updated email batches sent through row " + endRow + " of " + lastRow);
      ScriptApp.getProjectTriggers().filter(function (trigger) { return trigger.getHandlerFunction() === "processBIBReissueBatch"; }).forEach(function (trigger) { ScriptApp.deleteTrigger(trigger); });
      ScriptApp.newTrigger("processBIBReissueBatch").timeBased().after(60000).create();
      return "Sent updated BIB and QR emails through row " + endRow + ". The remaining emails are queued.";
    }
    properties.deleteProperty("BIB_REISSUE_CURSOR");
    properties.deleteProperty("BIB_REISSUE_LAST_ROW");
    properties.setProperty("BIB_REISSUE_STATUS", "All updated BIB and QR emails have been sent.");
    ScriptApp.getProjectTriggers().filter(function (trigger) { return trigger.getHandlerFunction() === "processBIBReissueBatch"; }).forEach(function (trigger) { ScriptApp.deleteTrigger(trigger); });
    return "All updated BIB and QR emails have been sent.";
  } finally { lock.releaseLock(); }
}

function clean(value, limit) { return typeof value === "string" ? value.trim().slice(0, limit) : ""; }
function safeCell(value) { const text = String(value || ""); return /^[=+@-]/.test(text) ? "'" + text : text; }
function respond(payload) { return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(ContentService.MimeType.JSON); }
