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
const packageInputs = [...form.querySelectorAll('input[name="packageType"]')];
const groupRunnerSection = document.querySelector("#group-runners");
const groupRunnerFields = document.querySelector("#group-runner-fields");
const groupRunnerTitle = document.querySelector("#group-runners-title");
const groupPrimaryDistance = form.elements.runner1Distance;
const groupPrimaryDistanceField = document.querySelector("#group-primary-distance");
const individualDistanceSection = document.querySelector(".distance-select");
const validOfferCodes = new Set(["LOSSFG", "CXR20", "STRIDERS20", "ECOFIT20"]);
let groupRunnerDrafts = {};
const packageOptions = {
  individual: { label: "Individual", count: 1, amount: 2500 },
  squad: { label: "Squad Pack", count: 6, amount: 12000 },
  club: { label: "Club Pack", count: 12, amount: 24000 }
};
const distances = ["2K Fun Run", "5K Community Run", "10K Competitive Run"];

const paymentSummary = document.createElement("section");
paymentSummary.className = "payment-summary";
paymentSummary.setAttribute("aria-live", "polite");
paymentSummary.innerHTML = '<p class="payment-summary-kicker">PAYMENT SUMMARY</p><div class="payment-summary-row"><span id="summary-base-label">Standard entry fee</span><strong id="summary-base">LKR 2,500</strong></div><div class="payment-summary-row payment-summary-discount" id="summary-discount-row" hidden><span>20% club offer · you save</span><strong id="summary-savings">− LKR 500</strong></div><div class="payment-summary-total"><span>AMOUNT TO PAY</span><strong id="summary-total">LKR 2,500</strong></div>';
document.querySelector(".payment-panel").append(paymentSummary);

function selectedPackage() {
  const key = packageInputs.find(input => input.checked)?.value || "individual";
  return { key, ...packageOptions[key] };
}
function formatLkr(amount) {
  return "LKR " + Number(amount).toLocaleString("en-LK");
}
function updateGuardianField() {
  const minor = Number(ageInput.value) > 0 && Number(ageInput.value) < 18;
  guardianRow.classList.toggle("visible", minor);
  guardianInput.required = minor;
  if (!minor) guardianInput.checked = false;
}
function renderGroupRunners(count) {
  groupRunnerFields.querySelectorAll("input, select").forEach(input => {
    groupRunnerDrafts[input.name] = input.type === "checkbox" ? input.checked : input.value;
  });
  groupRunnerFields.innerHTML = Array.from({ length: Math.max(0, count - 1) }, (_, offset) => {
    const number = offset + 2;
    return `<article class="group-runner-card" data-runner-number="${number}">
      <h4>RUNNER ${number}</h4>
      <div class="group-runner-grid">
        <label class="field"><span>FULL NAME <i>*</i></span><input name="runner${number}Name" autocomplete="name" required maxlength="100" placeholder="Runner ${number} name" /></label>
        <label class="field"><span>EMAIL ADDRESS <i>*</i></span><input name="runner${number}Email" type="email" autocomplete="email" required maxlength="254" placeholder="runner${number}@example.com" /></label>
        <label class="field"><span>PHONE NUMBER <i>*</i></span><input name="runner${number}Phone" type="tel" required maxlength="30" placeholder="+94 7X XXX XXXX" /></label>
        <label class="field"><span>AGE <i>*</i></span><input name="runner${number}Age" type="number" min="1" max="110" required placeholder="Age" /></label>
        <label class="field"><span>EMERGENCY CONTACT NAME <i>*</i></span><input name="runner${number}EmergencyName" required maxlength="100" placeholder="Contact person" /></label>
        <label class="field"><span>EMERGENCY CONTACT PHONE <i>*</i></span><input name="runner${number}EmergencyPhone" type="tel" required maxlength="30" placeholder="+94 7X XXX XXXX" /></label>
        <label class="field"><span>DISTANCE <i>*</i></span><select name="runner${number}Distance" required><option value="">Choose a distance</option><option value="2K Fun Run">2 KM · Family Fun Run</option><option value="5K Community Run">5 KM · Community Run</option><option value="10K Competitive Run">10 KM · Competitive Run (16+)</option></select></label>
        <label class="runner-guardian-row" hidden><input name="runner${number}GuardianConsent" type="checkbox" /><span>Parent or guardian consent confirmed for this runner.</span></label>
      </div>
    </article>`;
  }).join("");
  groupRunnerFields.querySelectorAll("input, select").forEach(input => {
    if (Object.prototype.hasOwnProperty.call(groupRunnerDrafts, input.name)) {
      if (input.type === "checkbox") input.checked = groupRunnerDrafts[input.name];
      else input.value = groupRunnerDrafts[input.name];
    }
  });
  groupRunnerFields.querySelectorAll('input[name$="Age"]').forEach(input => {
    input.addEventListener("input", () => {
      const card = input.closest(".group-runner-card");
      const consent = card.querySelector(".runner-guardian-row");
      const checkbox = consent.querySelector("input");
      const minor = Number(input.value) > 0 && Number(input.value) < 18;
      consent.hidden = !minor;
      checkbox.required = minor;
      if (!minor) checkbox.checked = false;
    });
    input.dispatchEvent(new Event("input"));
  });
}
function updateClubDiscount() {
  const pack = selectedPackage();
  const group = pack.count > 1;
  if (group) {
    memberToggle.checked = false;
    clubCodeInput.value = "";
  }
  const enabled = !group && memberToggle.checked;
  const codeRow = document.querySelector("#club-code-row");
  const memberRow = memberToggle.closest(".club-member-row");
  memberRow.hidden = group;
  codeRow.hidden = group;
  codeRow.classList.toggle("visible", enabled);
  clubCodeInput.required = enabled;
  const discounted = enabled && validOfferCodes.has(clubCodeInput.value.trim().toUpperCase());
  const savings = discounted ? 500 : 0;
  const amount = pack.amount - savings;
  const baseLabel = document.querySelector("#summary-base-label");
  const baseAmount = document.querySelector("#summary-base");
  baseLabel.textContent = group ? `${pack.label} · ${pack.count} runners` : "Standard entry fee";
  baseAmount.textContent = formatLkr(group ? pack.amount : 2500);
  document.querySelector("#summary-total").textContent = formatLkr(amount);
  document.querySelector("#summary-discount-row").hidden = !discounted;
  document.querySelector("#summary-discount-row span").textContent = "20% club offer · you save";
  document.querySelector("#summary-savings").textContent = "− LKR " + savings.toLocaleString("en-LK");
  return { discounted, amount };
}
function updatePackageSelection() {
  const pack = selectedPackage();
  const group = pack.count > 1;
  groupRunnerSection.hidden = !group;
  groupRunnerTitle.textContent = `RUNNERS 2–${pack.count} · DETAILS FOR EACH RUNNER`;
  groupPrimaryDistance.required = group;
  groupPrimaryDistanceField.hidden = !group;
  individualDistanceSection.hidden = group;
  individualDistanceSection.querySelectorAll('input[name="distance"]').forEach(input => { input.required = !group && input.value === "2K Fun Run"; });
  document.querySelector("#primary-runner-note").hidden = !group;
  renderGroupRunners(pack.count);
  document.querySelector("#entry-fee-label").textContent = group
    ? `${pack.label.toUpperCase()} · ${formatLkr(pack.amount)} FOR ${pack.count} RUNNERS`
    : "ENTRY FEE · LKR 2,500 PER PERSON";
  document.querySelector(".form-footer > p").textContent = group
    ? `${pack.label}: ${formatLkr(pack.amount)} for ${pack.count} runners. One receipt covers the full package.`
    : "Entry fee: LKR 2,500 per person. A valid club or sponsor code reduces individual entry by 20%.";
  updateClubDiscount();
}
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
    distance: String(values.get(selectedPackage().count > 1 ? "runner1Distance" : "distance") || ""),
    guardianConsent: values.get("guardianConsent") === "on",
    healthDeclaration: values.get("healthDeclaration") === "on",
    consent: values.get("consent") === "on",
    website: String(values.get("website") || "")
  };
}
function collectRunners(firstRunner, pack) {
  if (pack.count === 1) return [firstRunner];
  return [firstRunner, ...groupRunnerFields.querySelectorAll(".group-runner-card")].map((item, index) => {
    if (index === 0) return firstRunner;
    const card = item;
    const value = name => String(card.querySelector(`[name="${name}"]`)?.value || "").trim();
    return {
      name: value(`runner${index + 1}Name`), email: value(`runner${index + 1}Email`).toLowerCase(),
      phone: value(`runner${index + 1}Phone`), age: Number(value(`runner${index + 1}Age`)),
      emergencyName: value(`runner${index + 1}EmergencyName`), emergencyPhone: value(`runner${index + 1}EmergencyPhone`),
      distance: value(`runner${index + 1}Distance`),
      guardianConsent: card.querySelector(`[name="runner${index + 1}GuardianConsent"]`)?.checked === true,
      team: firstRunner.team
    };
  });
}
function validateRunners(runners) {
  const emails = runners.map(runner => runner.email.toLowerCase());
  if (new Set(emails).size !== emails.length) {
    statusBox.classList.add("error");
    statusBox.textContent = "Each runner needs a different email address so we can send their BIB and QR code.";
    return false;
  }
  const ageMismatch = runners.find(runner => runner.distance === "10K Competitive Run" && runner.age < 16);
  if (ageMismatch) {
    statusBox.classList.add("error");
    statusBox.textContent = "The 10 KM competitive category is for runners aged 16 and over. Check the age and distance for each runner.";
    return false;
  }
  const missingGuardian = runners.find(runner => runner.age < 18 && !runner.guardianConsent);
  if (missingGuardian) {
    statusBox.classList.add("error");
    statusBox.textContent = "Please confirm parent or guardian consent for every runner under 18.";
    return false;
  }
  return true;
}

ageInput.addEventListener("input", updateGuardianField);
memberToggle.addEventListener("change", updateClubDiscount);
clubCodeInput.addEventListener("input", updateClubDiscount);
packageInputs.forEach(input => input.addEventListener("change", updatePackageSelection));
document.querySelectorAll("[data-package-select]").forEach(link => {
  link.addEventListener("click", () => {
    const input = packageInputs.find(option => option.value === link.dataset.packageSelect);
    if (input) { input.checked = true; updatePackageSelection(); }
  });
});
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
form.addEventListener("submit", async event => {
  event.preventDefault();
  statusBox.textContent = "";
  statusBox.classList.remove("error");
  if (!form.reportValidity()) return;
  const details = registrationDetails();
  const pack = selectedPackage();
  const runners = collectRunners(details, pack);
  if (!validateRunners(runners)) return;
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
        ...details, requestId: crypto.randomUUID(), packageType: pack.key, runners,
        clubMember: pack.key === "individual" && memberToggle.checked,
        clubCode: pack.key === "individual" ? clubCodeInput.value.trim().toUpperCase() : "",
        entryFeeLkr: discount.amount,
        paymentProof: { fileName: proof.name, mimeType: proof.type, base64: await readFileAsBase64(proof) }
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
      const bibNumbers = Array.isArray(result.bibNumbers) ? result.bibNumbers : [result.bibNumber];
      const bibText = bibNumbers.length > 1 ? `BIB numbers ${bibNumbers.join(", ")}` : `BIB number ${bibNumbers[0]}`;
      form.reset();
      groupRunnerDrafts = {};
      updateGuardianField();
      updatePackageSelection();
      statusBox.textContent = result.emailSent
        ? `Registration successful! We emailed each runner their ${bibText}, registration details, and personal confirmation QR code. Check your inbox and spam folder.`
        : `Registration saved. ${bibText} assigned. The event team will email each runner their confirmation QR code.`;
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
updatePackageSelection();
