const QRCode = require("qrcode");
const DISTANCES = new Set(["2K Fun Run", "5K Community Run", "10K Competitive Run"]);

module.exports = async function reissueBibs(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ ok: false, error: "method_not_allowed" });
  }
  const data = typeof req.body === "string" ? parseJson(req.body) : req.body;
  if (!data || typeof data !== "object" || Array.isArray(data)) return res.status(400).json({ ok: false, error: "invalid_request" });
  const token = process.env.REGISTRATION_TOKEN;
  const endpoint = process.env.REGISTRATION_SHEET_WEBHOOK;
  if (!token || data.token !== token) return res.status(401).json({ ok: false, error: "unauthorized" });
  if (!endpoint) return res.status(503).json({ ok: false, error: "not_configured" });
  const runners = Array.isArray(data.runners) ? data.runners : [];
  if (!runners.length || runners.length > 12 || runners.some(runner => !validRunner(runner))) return res.status(400).json({ ok: false, error: "invalid_runners" });

  try {
    const confirmations = await Promise.all(runners.map(async runner => {
      const payload = {
        event: "Stride for Goals 2027", bib: runner.bibNumber,
        name: runner.name, age: runner.age, distance: runner.distance,
        team: runner.team || "", packageType: runner.packageType || "individual"
      };
      const url = "https://stride-for-goals-2027.vercel.app/runner.html#" + Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
      const qr = await QRCode.toDataURL(url, { errorCorrectionLevel: "M", margin: 2, width: 420, color: { dark: "#111a30", light: "#ffffff" } });
      return { bibNumber: runner.bibNumber, rowNumber: runner.rowNumber, qrPngBase64: qr.split(",")[1] };
    }));
    const response = await fetch(endpoint, {
      method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action: "sendConfirmations", token, registrations: confirmations }),
      signal: AbortSignal.timeout(50000)
    });
    const text = await response.text();
    let result;
    try { result = text ? JSON.parse(text) : null; } catch { result = null; }
    if (!response.ok || !result || result.ok !== true || result.emailSent !== true) {
      console.error("BIB reissue email batch failed:", response.status, result && result.error);
      return res.status(502).json({ ok: false, error: "email_batch_failed" });
    }
    return res.status(200).json({ ok: true, emailSent: true, count: confirmations.length });
  } catch (error) {
    console.error("BIB reissue failed:", error);
    return res.status(502).json({ ok: false, error: "reissue_failed" });
  }
};

function parseJson(text) { try { return JSON.parse(text); } catch { return null; } }
function validRunner(runner) {
  return !!(runner && Number.isInteger(Number(runner.bibNumber)) && Number(runner.bibNumber) > 0 &&
    Number.isInteger(Number(runner.rowNumber)) && Number(runner.rowNumber) >= 2 &&
    typeof runner.name === "string" && runner.name.trim() && runner.name.length <= 100 &&
    Number.isInteger(Number(runner.age)) && Number(runner.age) >= 1 && Number(runner.age) <= 110 &&
    DISTANCES.has(runner.distance) && (runner.team === undefined || typeof runner.team === "string") &&
    (runner.packageType === undefined || ["individual", "squad", "club"].includes(runner.packageType)));
}
