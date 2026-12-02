const form = document.querySelector("#registration-form");
const statusBox = document.querySelector("#form-status");
const ageInput = form.elements.age;
const guardianRow = document.querySelector("#guardian-row");
const guardianInput = form.elements.guardianConsent;
const submitButton = form.querySelector(".submit-button");
const menuButton = document.querySelector(".menu-toggle");
const nav = document.querySelector("#site-nav");

function updateGuardianField() {
  const isMinor = Number(ageInput.value) > 0 && Number(ageInput.value) < 18;
  guardianRow.classList.toggle("visible", isMinor);
  guardianInput.required = isMinor;
  if (!isMinor) guardianInput.checked = false;
}

ageInput.addEventListener("input", updateGuardianField);

menuButton.addEventListener("click", () => {
  const isOpen = menuButton.getAttribute("aria-expanded") === "true";
  menuButton.setAttribute("aria-expanded", String(!isOpen));
  menuButton.setAttribute("aria-label", isOpen ? "Open navigation" : "Close navigation");
  nav.classList.toggle("open", !isOpen);
});

nav.addEventListener("click", (event) => {
  if (event.target.closest("a")) {
    nav.classList.remove("open");
    menuButton.setAttribute("aria-expanded", "false");
    menuButton.setAttribute("aria-label", "Open navigation");
  }
});

function registrationDetails() {
  const values = new FormData(form);
  return {
    name: String(values.get("name") || "").trim(),
    email: String(values.get("email") || "").trim(),
    phone: String(values.get("phone") || "").trim(),
    age: Number(values.get("age")),
    team: String(values.get("team") || "").trim(),
    distance: String(values.get("distance") || ""),
    guardianConsent: values.get("guardianConsent") === "on",
    consent: values.get("consent") === "on",
    website: String(values.get("website") || ""),
  };
}

function openEmailFallback(details) {
  const subject = "Stride for Goals 2027 — Registration";
  const lines = [
    "Stride for Goals 2027 registration",
    "",
    `Name: ${details.name}`,
    `Email: ${details.email}`,
    `Phone: ${details.phone}`,
    `Age: ${details.age}`,
    `Distance: ${details.distance}`,
    `Run club / team: ${details.team || "Not provided"}`,
    `Parent / guardian consent confirmed: ${details.age < 18 ? "Yes" : "Not applicable"}`,
    "Entry fee: LKR 2,000 per person",
  ];
  window.location.href = `mailto:cmillenniumleos@gmail.com?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(lines.join("\n"))}`;
  statusBox.classList.remove("error");
  statusBox.textContent = "Your email app should open with your registration details. Review the message and send it to complete your registration. If it doesn’t open, email cmillenniumleos@gmail.com directly.";
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  statusBox.textContent = "";
  statusBox.classList.remove("error");

  if (!form.reportValidity()) return;

  const details = registrationDetails();
  if (details.distance === "10K Competitive Run" && details.age < 16) {
    statusBox.classList.add("error");
    statusBox.textContent = "The 10K competitive category is for runners aged 16 and over. Please choose the 2K or 5K instead.";
    return;
  }
  if (details.age < 18 && !details.guardianConsent) {
    statusBox.classList.add("error");
    statusBox.textContent = "Please confirm that a parent or guardian has agreed to your participation.";
    return;
  }

  submitButton.disabled = true;
  submitButton.querySelector("span").textContent = "Sending…";

  try {
    const response = await fetch("/api/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(details),
    });
    const result = await response.json();
    if (response.ok && result.ok) {
      form.reset();
      updateGuardianField();
      statusBox.textContent = "You’re on the list! The event team will follow up with your registration details.";
      statusBox.scrollIntoView({ behavior: "smooth", block: "nearest" });
      return;
    }
    if (result.code === "registration_not_configured") {
      openEmailFallback(details);
      return;
    }
    throw new Error(result.message || "We couldn’t send your registration. Please email the event team.");
  } catch (error) {
    statusBox.classList.add("error");
    statusBox.textContent = error.message || "We couldn’t send your registration. Please email cmillenniumleos@gmail.com.";
  } finally {
    submitButton.disabled = false;
    submitButton.querySelector("span").textContent = "Send registration";
  }
});
