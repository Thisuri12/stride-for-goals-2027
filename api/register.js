const QRCode = require("qrcode");
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DISTANCES = new Set(["2K Fun Run", "5K Community Run", "10K Competitive Run"]);
const VALID_OFFER_CODES = new Set(["LOSSFG", "CXR20", "STRIDERS20", "ECOFIT20"]);
const PACKAGES = {
  individual: { count: 1, fee: 2500 },
  squad: { count: 6, fee: 12000 },
  club: { count: 12, fee: 24000 }
};
const FILE_TYPES = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp"]);
const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;

module.exports = async function register(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return res.status(405).json({ ok: false, message: "Use POST to submit a registration." }); }
  let data = req.body;
  if (typeof data === "string") { try { data = JSON.parse(data); } catch { return res.status(400).json({ ok: false, message: "The registration details could not be read." }); } }
  if (!data || typeof data !== "object" || Array.isArray(data)) return res.status(400).json({ ok: false, message: "Please enter your registration details." });
  if (typeof data.website === "string" && data.website.trim()) return res.status(200).json({ ok: true });

  const requestId = clean(data.requestId, 80);
  const packageType = clean(data.packageType, 20) || "individual";
  const packageInfo = PACKAGES[packageType];
  const incomingRunners = Array.isArray(data.runners) ? data.runners : [data];
  if (!packageInfo || incomingRunners.length !== packageInfo.count) return res.status(400).json({ ok: false, message: "Select a package and enter the required details for every runner." });
  const runners = incomingRunners.map(normalizeRunner);
  if (data.healthDeclaration !== true) return res.status(400).json({ ok: false, message: "Please confirm that every runner is in suitable health and understands their selected distance." });
  if (!/^[a-f0-9-]{36}$/i.test(requestId) || runners.some(runner => !validRunner(runner, data.consent === true))) return res.status(400).json({ ok: false, message: "Some runner details are missing or invalid. Please check every runner and try again." });
  if (new Set(runners.map(runner => runner.email)).size !== runners.length) return res.status(400).json({ ok: false, message: "Each runner needs a different email address so we can send their BIB and QR code." });
  if (runners.some(runner => runner.distance === "10K Competitive Run" && runner.age < 16)) return res.status(400).json({ ok: false, message: "The 10K competitive category is for runners aged 16 and over." });
  if (runners.some(runner => runner.age < 18 && !runner.guardianConsent)) return res.status(400).json({ ok: false, message: "Please confirm parent or guardian consent for every runner under 18." });

  const clubMember = packageType === "individual" && data.clubMember === true;
  const clubCode = clean(data.clubCode, 20).toUpperCase();
  if (packageType !== "individual" && (data.clubMember === true || clubCode)) return res.status(400).json({ ok: false, message: "Club and sponsor offer codes are available for individual entries only." });
  const fee = packageInfo.fee - (clubMember ? 500 : 0);
  if ((clubMember && !VALID_OFFER_CODES.has(clubCode)) || Number(data.entryFeeLkr) !== fee) return res.status(400).json({ ok: false, message: "The membership offer or package amount could not be verified. Check the code and amount, then try again." });

  const proof = data.paymentProof;
  if (!proof || typeof proof !== "object" || !FILE_TYPES.has(proof.mimeType) || typeof proof.base64 !== "string" || proof.base64.length > Math.ceil(MAX_UPLOAD_BYTES / 3) * 4 + 8) return res.status(400).json({ ok: false, message: "Attach a PDF, JPG, PNG or WebP receipt no larger than 2 MB." });
  const bytes = Buffer.from(proof.base64, "base64");
  if (!bytes.length || bytes.length > MAX_UPLOAD_BYTES || !validSignature(bytes, proof.mimeType)) return res.status(400).json({ ok: false, message: "The receipt file is invalid or unsupported." });

  const endpoint = process.env.REGISTRATION_SHEET_WEBHOOK;
  const token = process.env.REGISTRATION_TOKEN;
  if (!endpoint || !token) return res.status(503).json({ ok: false, message: "Online registration is temporarily unavailable. Please contact the event team." });
  try {
    const stored = await callSheet(endpoint, {
      action: "registerPackage", token, requestId, packageType,
      consent: data.consent === true, healthDeclaration: data.healthDeclaration === true, clubMember, clubCode,
      entryFeeLkr: fee, team: clean(data.team, 100),
      paymentProof: { fileName: clean(proof.fileName, 150), mimeType: proof.mimeType, base64: proof.base64 },
      runners
    });
    const webhookError = typeof stored.error === "string" ? stored.error : "";
    if (!stored.ok) {
      if (webhookError) console.error("Registration webhook rejected request:", webhookError);
      const failures = {
        not_configured: { status: 503, message: "The registration service needs organizer setup. Please contact the event team." },
        unauthorized: { status: 503, message: "The registration service connection needs attention. Please contact the event team." },
        email_already_registered: { status: 409, message: "One or more email addresses are already registered. Each runner needs a unique email. Contact the event team if you need help." },
        duplicate_group_email: { status: 400, message: "Each runner needs a different email address." },
        invalid_registration: { status: 400, message: "Some runner details could not be verified. Please review every runner and try again." },
        invalid_package: { status: 400, message: "Select an available entry package and enter all required runner details." },
        age_requirement: { status: 400, message: "The 10K competitive category is for runners aged 16 and over." },
        guardian_consent_required: { status: 400, message: "Please confirm parent or guardian consent for every runner under 18." },
        invalid_entry_fee: { status: 400, message: "The membership offer or package amount could not be verified. Check the code and amount, then try again." },
        invalid_payment_receipt: { status: 400, message: "The payment receipt could not be accepted. Upload a PDF, JPG, PNG or WebP file up to 2 MB and try again." },
        registration_failed: { status: 503, message: "The registration service could not save your details. Please contact the event team." }
      };
      const failure = failures[webhookError];
      return res.status(failure ? failure.status : 502).json({ ok: false, message: failure ? failure.message : "The registration could not be saved. Please contact the event team." });
    }
    const entries = Array.isArray(stored.entries) ? stored.entries : (Number.isInteger(Number(stored.bibNumber)) && Number.isInteger(Number(stored.rowNumber))
      ? [{ bibNumber: Number(stored.bibNumber), rowNumber: Number(stored.rowNumber), name: runners[0].name, age: runners[0].age, distance: runners[0].distance, team: runners[0].team }]
      : []);
    if (entries.length !== runners.length || entries.some(entry => !Number.isInteger(Number(entry.bibNumber)) || !Number.isInteger(Number(entry.rowNumber)))) {
      console.error("Registration webhook returned an incomplete success response.");
      return res.status(502).json({ ok: false, message: "The registration could not be saved. Please contact the event team." });
    }
    let emailSent = false;
    try {
      const qrEntries = await Promise.all(entries.map(async (entry, index) => {
        const runner = runners[index];
        const payload = { event: "Stride for Goals 2027", bib: Number(entry.bibNumber), name: runner.name, age: runner.age, distance: runner.distance, team: runner.team || clean(data.team, 100), packageType };
        const runnerUrl = "https://stride-for-goals-2027.vercel.app/runner.html#" + Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
        const qr = await QRCode.toDataURL(runnerUrl, { errorCorrectionLevel: "M", margin: 2, width: 420, color: { dark: "#111a30", light: "#ffffff" } });
        return { bibNumber: Number(entry.bibNumber), rowNumber: Number(entry.rowNumber), qrPngBase64: qr.split(",")[1] };
      }));
      const mail = await callSheet(endpoint, { action: "sendConfirmations", token, registrations: qrEntries });
      emailSent = mail.ok === true && mail.emailSent === true;
    } catch { emailSent = false; }
    return res.status(200).json({ ok: true, packageType, bibNumbers: entries.map(entry => Number(entry.bibNumber)), emailSent });
  } catch (error) {
    console.error("Registration request failed:", error);
    return res.status(502).json({ ok: false, message: "We could not save your registration. Please try again or contact the event team." });
  }
};
module.exports.config = { api: { bodyParser: { sizeLimit: "3mb" } } };

function normalizeRunner(data) {
  return {
    name: clean(data && data.name, 100), email: clean(data && data.email, 254).toLowerCase(),
    phone: clean(data && data.phone, 30), emergencyName: clean(data && data.emergencyName, 100),
    emergencyPhone: clean(data && data.emergencyPhone, 30), age: Number(data && data.age),
    team: clean(data && data.team, 100), distance: clean(data && data.distance, 40),
    guardianConsent: data && data.guardianConsent === true
  };
}
function validRunner(runner, consent) {
  return !!(runner.name && EMAIL_PATTERN.test(runner.email) && runner.phone.length >= 7 && runner.emergencyName && runner.emergencyPhone.length >= 7 && Number.isInteger(runner.age) && runner.age >= 1 && runner.age <= 110 && DISTANCES.has(runner.distance) && consent);
}
async function callSheet(endpoint, payload) {
  const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(payload), signal: AbortSignal.timeout(payload.action === "registerPackage" ? 30000 : payload.action === "sendConfirmations" ? 50000 : 20000) });
  const responseText = await response.text();
  let result;
  try { result = responseText ? JSON.parse(responseText) : null; }
  catch { throw new Error("Registration service returned a non-JSON response (HTTP " + response.status + ")"); }
  if (!response.ok || !result || typeof result !== "object") throw new Error("Registration service unavailable");
  return result;
}
function validSignature(bytes, type) {
  if (type === "application/pdf") return bytes.subarray(0, 5).toString("ascii") === "%PDF-";
  if (type === "image/jpeg") return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (type === "image/png") return bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a";
  if (type === "image/webp") return bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP";
  return false;
}
function clean(value, max) { return typeof value === "string" ? value.trim().slice(0, max) : ""; }
