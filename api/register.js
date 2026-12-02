const QRCode = require("qrcode");
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DISTANCES = new Set(["2K Fun Run", "5K Community Run", "10K Competitive Run"]);
const VALID_OFFER_CODES = new Set(["CXRSFG", "LOSSFG", "SRSFG"]);
const FILE_TYPES = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp"]);
const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
module.exports = async function register(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return res.status(405).json({ok:false,message:"Use POST to submit a registration."}); }
  let data = req.body;
  if (typeof data === "string") { try { data = JSON.parse(data); } catch { return res.status(400).json({ok:false,message:"The registration details could not be read."}); } }
  if (!data || typeof data !== "object" || Array.isArray(data)) return res.status(400).json({ok:false,message:"Please enter your registration details."});
  if (typeof data.website === "string" && data.website.trim()) return res.status(200).json({ok:true});
  const registration = {
    requestId: clean(data.requestId,80), name: clean(data.name,100), email: clean(data.email,254).toLowerCase(),
    phone: clean(data.phone,30), emergencyName: clean(data.emergencyName,100), emergencyPhone: clean(data.emergencyPhone,30),
    age: Number(data.age), team: clean(data.team,100), distance: clean(data.distance,40),
    guardianConsent: data.guardianConsent === true, consent: data.consent === true, clubMember: data.clubMember === true, clubCode: clean(data.clubCode,20).toUpperCase()
  };
  if (!/^[a-f0-9-]{36}$/i.test(registration.requestId) || !registration.name || !EMAIL_PATTERN.test(registration.email) || registration.phone.length < 7 || !registration.emergencyName || registration.emergencyPhone.length < 7 || !Number.isInteger(registration.age) || registration.age < 1 || registration.age > 110 || !DISTANCES.has(registration.distance) || !registration.consent) return res.status(400).json({ok:false,message:"Some details are missing or invalid. Please check the form and try again."});
  if (registration.distance === "10K Competitive Run" && registration.age < 16) return res.status(400).json({ok:false,message:"The 10K competitive category is for runners aged 16 and over."});
  if (registration.age < 18 && !registration.guardianConsent) return res.status(400).json({ok:false,message:"Please confirm parent or guardian consent for participants under 18."});
  const fee = registration.clubMember ? 2000 : 2500;
  if ((registration.clubMember && !VALID_OFFER_CODES.has(registration.clubCode)) || Number(data.entryFeeLkr) !== fee) return res.status(400).json({ok:false,message:"That club or sponsor offer code isn’t valid. Check it and try again, or continue at the standard entry fee."});
  const proof = data.paymentProof;
  if (!proof || typeof proof !== "object" || !FILE_TYPES.has(proof.mimeType) || typeof proof.base64 !== "string" || proof.base64.length > Math.ceil(MAX_UPLOAD_BYTES / 3) * 4 + 8) return res.status(400).json({ok:false,message:"Attach a PDF, JPG, PNG or WebP receipt no larger than 2 MB."});
  const bytes = Buffer.from(proof.base64,"base64");
  if (!bytes.length || bytes.length > MAX_UPLOAD_BYTES || !validSignature(bytes,proof.mimeType)) return res.status(400).json({ok:false,message:"The receipt file is invalid or unsupported."});
  const endpoint = process.env.REGISTRATION_SHEET_WEBHOOK, token = process.env.REGISTRATION_TOKEN;
  if (!endpoint || !token) return res.status(503).json({ok:false,message:"Online registration is temporarily unavailable. Please contact the event team."});
  try {
    const stored = await callSheet(endpoint,{action:"register",...registration,token,entryFeeLkr:fee,paymentProof:{fileName:clean(proof.fileName,150),mimeType:proof.mimeType,base64:proof.base64}});
    const webhookError = typeof stored.error === "string" ? stored.error : "";
    if (!stored.ok) {
      if (webhookError) console.error("Registration webhook rejected request:", webhookError);
      const failures = {
        not_configured: { status: 503, message: "The registration service needs organizer setup. Please contact the event team." },
        unauthorized: { status: 503, message: "The registration service connection needs attention. Please contact the event team." },
        email_already_registered: { status: 409, message: "This email address is already registered. Each email can be used for one registration. Contact the event team if you need help correcting an existing entry." },
        invalid_registration: { status: 400, message: "Some registration details could not be verified. Please review the form and try again." },
        age_requirement: { status: 400, message: "The 10K competitive category is for runners aged 16 and over." },
        guardian_consent_required: { status: 400, message: "Please confirm parent or guardian consent for participants under 18." },
        invalid_entry_fee: { status: 400, message: "The membership offer or payment amount could not be verified. Check the code and amount, then try again." },
        invalid_payment_receipt: { status: 400, message: "The payment receipt could not be accepted. Upload a PDF, JPG, PNG or WebP file up to 2 MB and try again." },
        registration_failed: { status: 503, message: "The registration service could not save your details. Please contact the event team." }
      };
      const failure = failures[webhookError];
      return res.status(failure ? failure.status : 502).json({ok:false,message:failure ? failure.message : "The registration could not be saved. Please contact the event team."});
    }
    if (!Number.isInteger(Number(stored.bibNumber)) || !Number.isInteger(Number(stored.rowNumber))) {
      console.error("Registration webhook returned an incomplete success response.");
      return res.status(502).json({ok:false,message:"The registration could not be saved. Please contact the event team."});
    }
    let emailSent = false;
    try {
      const runnerPayload = {event:"Stride for Goals 2027",bib:Number(stored.bibNumber),name:registration.name,age:registration.age,distance:registration.distance,team:registration.team};
      const runnerUrl = "https://stride-for-goals-2027.vercel.app/runner.html#" + Buffer.from(JSON.stringify(runnerPayload),"utf8").toString("base64url");
      const qr = await QRCode.toDataURL(runnerUrl,{errorCorrectionLevel:"M",margin:2,width:420,color:{dark:"#111a30",light:"#ffffff"}});
      const mail = await callSheet(endpoint,{action:"sendConfirmation",token,bibNumber:Number(stored.bibNumber),rowNumber:Number(stored.rowNumber),qrPngBase64:qr.split(",")[1]});
      emailSent = mail.ok === true && mail.emailSent === true;
    } catch { emailSent = false; }
    return res.status(200).json({ok:true,bibNumber:Number(stored.bibNumber),emailSent});
  } catch { return res.status(502).json({ok:false,message:"We could not save your registration. Please try again or contact the event team."}); }
};
module.exports.config = {api:{bodyParser:{sizeLimit:"3mb"}}};
async function callSheet(endpoint,payload) {
  const response = await fetch(endpoint,{method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},body:JSON.stringify(payload),signal:AbortSignal.timeout(payload.action === "register" ? 30000 : 15000)});
  const responseText = await response.text();
  let result;
  try { result = responseText ? JSON.parse(responseText) : null; }
  catch { throw new Error("Registration service returned a non-JSON response (HTTP " + response.status + ")"); }
  if (!response.ok || !result || typeof result !== "object") throw new Error("Registration service unavailable");
  return result;
}
function validSignature(bytes,type) {
  if(type==="application/pdf") return bytes.subarray(0,5).toString("ascii")==="%PDF-";
  if(type==="image/jpeg") return bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff;
  if(type==="image/png") return bytes.subarray(0,8).toString("hex")==="89504e470d0a1a0a";
  if(type==="image/webp") return bytes.subarray(0,4).toString("ascii")==="RIFF"&&bytes.subarray(8,12).toString("ascii")==="WEBP";
  return false;
}
function clean(value,max) { return typeof value === "string" ? value.trim().slice(0,max) : ""; }
