const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DISTANCES = new Set(["2K Fun Run", "5K Community Run", "10K Competitive Run"]);

module.exports = async function register(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ ok: false, message: "Use POST to submit a registration." });
  }

  let data = req.body;
  if (typeof data === "string") {
    try {
      data = JSON.parse(data);
    } catch {
      return res.status(400).json({ ok: false, message: "The registration details could not be read." });
    }
  }

  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return res.status(400).json({ ok: false, message: "Please enter your registration details." });
  }

  // Quietly discard likely bot submissions from the hidden honeypot field.
  if (typeof data.website === "string" && data.website.trim()) {
    return res.status(200).json({ ok: true });
  }

  const registration = {
    name: clean(data.name, 100),
    email: clean(data.email, 254).toLowerCase(),
    phone: clean(data.phone, 30),
    age: Number(data.age),
    team: clean(data.team, 100),
    distance: clean(data.distance, 40),
    guardianConsent: data.guardianConsent === true,
    consent: data.consent === true,
  };

  if (!registration.name || !EMAIL_PATTERN.test(registration.email) || registration.phone.length < 7 || registration.phone.length > 30 || !Number.isInteger(registration.age) || registration.age < 1 || registration.age > 110 || !DISTANCES.has(registration.distance) || !registration.consent) {
    return res.status(400).json({ ok: false, message: "Some details are missing or invalid. Please check the form and try again." });
  }
  if (registration.distance === "10K Competitive Run" && registration.age < 16) {
    return res.status(400).json({ ok: false, message: "The 10K competitive category is for runners aged 16 and over." });
  }
  if (registration.age < 18 && !registration.guardianConsent) {
    return res.status(400).json({ ok: false, message: "Please confirm parent or guardian consent for participants under 18." });
  }

  const endpoint = process.env.REGISTRATION_SHEET_WEBHOOK;
  const token = process.env.REGISTRATION_TOKEN;
  if (!endpoint || !token) {
    return res.status(503).json({ ok: false, code: "registration_not_configured", message: "Online registration storage is not configured yet." });
  }

  try {
    const upstream = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ ...registration, token, entryFeeLkr: 2000 }),
      signal: AbortSignal.timeout(8000),
    });
    const result = await upstream.json();
    if (!upstream.ok || !result.ok) {
      return res.status(502).json({ ok: false, message: "The event registration sheet could not accept your details. Please email the event team." });
    }
    return res.status(200).json({ ok: true });
  } catch {
    return res.status(502).json({ ok: false, message: "We couldn’t reach the event registration sheet. Please email the event team." });
  }
};

function clean(value, maxLength) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}
