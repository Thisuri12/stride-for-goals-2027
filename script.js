const form = document.querySelector("#registration-form");
const statusBox = document.querySelector("#form-status");
const ageInput = form.elements.age;
const guardianRow = document.querySelector("#guardian-row");
const guardianInput = form.elements.guardianConsent;
const submitButton = form.querySelector(".submit-button");
const menuButton = document.querySelector(".menu-toggle");
const nav = document.querySelector("#site-nav");
const memberToggle = form.elements.clubMember;
const clubCodeInput = form.elements.clubCode;
const validOfferCodes = new Set(["CXRSFG", "LOSSFG", "SRSFG"]);

const paymentSummary = document.createElement("section");
paymentSummary.className = "payment-summary";
paymentSummary.setAttribute("aria-live", "polite");
paymentSummary.innerHTML = '<p class="payment-summary-kicker">PAYMENT SUMMARY</p><div class="payment-summary-row"><span>Standard entry fee</span><strong>LKR 2,500</strong></div><div class="payment-summary-row payment-summary-discount" id="summary-discount-row" hidden><span>20% club offer · you save</span><strong id="summary-savings">− LKR 500</strong></div><div class="payment-summary-total"><span>AMOUNT TO PAY</span><strong id="summary-total">LKR 2,500</strong></div>';
document.querySelector(".payment-panel").append(paymentSummary);

function updateGuardianField() {
  const minor = Number(ageInput.value) > 0 && Number(ageInput.value) < 18;
  guardianRow.classList.toggle("visible", minor);
  guardianInput.required = minor;
  if (!minor) guardianInput.checked = false;
}
function updateClubDiscount() {
  const enabled = memberToggle.checked;
  document.querySelector("#club-code-row").classList.toggle("visible", enabled);
  clubCodeInput.required = enabled;
  const discounted = enabled && validOfferCodes.has(clubCodeInput.value.trim().toUpperCase());
  const amount = discounted ? 2000 : 2500;
  document.querySelector("#summary-total").textContent = "LKR " + amount.toLocaleString("en-LK");
  document.querySelector("#summary-discount-row").hidden = !discounted;
  document.querySelector("#summary-savings").textContent = "− LKR " + (discounted ? 500 : 0).toLocaleString("en-LK");
  return { discounted, amount };
}
ageInput.addEventListener("input", updateGuardianField);
memberToggle.addEventListener("change", updateClubDiscount);
clubCodeInput.addEventListener("input", updateClubDiscount);
menuButton.addEventListener("click", () => {
  const open = menuButton.getAttribute("aria-expanded") === "true";
  menuButton.setAttribute("aria-expanded", String(!open));
  menuButton.setAttribute("aria-label", open ? "Open navigation" : "Close navigation");
  nav.classList.toggle("open", !open);
});
nav.addEventListener("click", event => {
  if (event.target.closest("a")) {
    nav.classList.remove("open");
    menuButton.setAttribute("aria-expanded", "false");
    menuButton.setAttribute("aria-label", "Open navigation");
  }
});
function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
    reader.onerror = () => reject(new Error("The payment receipt could not be read. Please choose it again."));
    reader.readAsDataURL(file);
  });
}
function registrationDetails() {
  const values = new FormData(form);
  return {
    name: String(values.get("name") || "").trim(),
    email: String(values.get("email") || "").trim(),
    phone: String(values.get("phone") || "").trim(),
    emergencyName: String(values.get("emergencyName") || "").trim(),
    emergencyPhone: String(values.get("emergencyPhone") || "").trim(),
    age: Number(values.get("age")),
    team: String(values.get("team") || "").trim(),
    distance: String(values.get("distance") || ""),
    guardianConsent: values.get("guardianConsent") === "on",
    consent: values.get("consent") === "on",
    website: String(values.get("website") || "")
  };
}
form.addEventListener("submit", async event => {
  event.preventDefault();
  statusBox.textContent = "";
  statusBox.classList.remove("error");
  if (!form.reportValidity()) return;
  const details = registrationDetails();
  if (details.distance === "10K Competitive Run" && details.age < 16) {
    statusBox.classList.add("error");
    statusBox.textContent = "The 10 KM competitive category is for runners aged 16 and over. Please choose the 2 KM or 5 KM instead.";
    return;
  }
  if (details.age < 18 && !details.guardianConsent) {
    statusBox.classList.add("error");
    statusBox.textContent = "Please confirm that a parent or guardian has agreed to your participation.";
    return;
  }
  const discount = updateClubDiscount();
  if (memberToggle.checked && !discount.discounted) {
    statusBox.classList.add("error");
    statusBox.textContent = "That membership code isn’t valid. Check it and try again, or turn off club membership to continue at the standard fee.";
    clubCodeInput.focus();
    return;
  }
  const proof = form.elements.paymentProof.files[0];
  const allowed = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp"]);
  if (!proof || !allowed.has(proof.type) || proof.size > 2 * 1024 * 1024) {
    statusBox.classList.add("error");
    statusBox.textContent = "Choose a PDF, JPG, PNG or WebP payment receipt no larger than 2 MB.";
    return;
  }
  submitButton.disabled = true;
  submitButton.querySelector("span").textContent = "Submitting…";
  try {
    const response = await fetch("/api/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...details,
        requestId: crypto.randomUUID(),
        clubMember: memberToggle.checked,
        clubCode: clubCodeInput.value.trim().toUpperCase(),
        entryFeeLkr: discount.amount,
        paymentProof: {
          fileName: proof.name,
          mimeType: proof.type,
          base64: await readFileAsBase64(proof)
        }
      })
    });
    const responseText = await response.text();
    let result;
    try {
      result = responseText ? JSON.parse(responseText) : {};
    } catch {
      throw new Error(response.ok
        ? "The registration service returned an unreadable response. Please try again or contact the event team."
        : "The registration service is temporarily unavailable (HTTP " + response.status + "). Please try again shortly or contact the event team.");
    }
    if (response.ok && result.ok) {
      form.reset();
      updateGuardianField();
      updateClubDiscount();
      statusBox.textContent = result.emailSent
                ? "Registration successful! We emailed your BIB number " + result.bibNumber + " and registration details with the confirmation QR code. Please check your inbox and spam folder."
        : "Registration saved. Your BIB is " + result.bibNumber + ". Please contact the event team to receive your confirmation QR code.";
      statusBox.scrollIntoView({ behavior: "smooth", block: "nearest" });
      return;
    }
    throw new Error(result.message || "We couldn’t send your registration. Please email the event team.");
  } catch (error) {
    statusBox.classList.add("error");
    statusBox.textContent = error.message || "We couldn’t send your registration. Please email strideforgoals@gmail.com.";
  } finally {
    submitButton.disabled = false;
    submitButton.querySelector("span").textContent = "Send registration";
  }
});
updateClubDiscount();
