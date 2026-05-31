const $ = (id) => document.getElementById(id);

const loginScreen = $("loginScreen");
const appShell = $("appShell");
const loginForm = $("loginForm");
const loginError = $("loginError");
const form = $("memberForm");
const rows = $("memberRows");
const emptyState = $("emptyState");
const renewDialog = $("renewDialog");

let members = [];
let renewingId = null;

const todayISO = () => new Date().toISOString().slice(0, 10);

async function api(path, options = {}) {
  const response = await fetch(path, {
    credentials: "same-origin",
    headers: { "content-type": "application/json", ...(options.headers || {}) },
    ...options,
  });

  if (response.status === 401 && path !== "/api/login") {
    showLogin();
    throw new Error("Please log in again.");
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Request failed");
  return data;
}

function addMonths(dateString, months) {
  const safeMonths = Math.min(12, Math.max(1, Number(months) || 1));
  const date = new Date(`${dateString}T12:00:00`);
  const day = date.getDate();
  date.setMonth(date.getMonth() + safeMonths);
  if (date.getDate() < day) date.setDate(0);
  return date.toISOString().slice(0, 10);
}

function daysUntil(dateString) {
  const today = new Date(`${todayISO()}T00:00:00`);
  const expiry = new Date(`${dateString}T00:00:00`);
  return Math.ceil((expiry - today) / 86400000);
}

function clampDuration() {
  const duration = Math.min(12, Math.max(1, Number($("duration").value) || 1));
  $("duration").value = String(duration);
  return duration;
}

function updateExpiryDate(shouldClamp = false) {
  const duration = shouldClamp ? clampDuration() : $("duration").value;
  $("expiryDate").value = addMonths($("startDate").value || todayISO(), duration);
}

function statusFor(member) {
  const days = daysUntil(member.expiryDate);
  if (days < 0) return { key: "expired", label: `Expired ${Math.abs(days)} day${Math.abs(days) === 1 ? "" : "s"} ago` };
  if (days <= 30) return { key: "soon", label: `Expires in ${days} day${days === 1 ? "" : "s"}` };
  return { key: "active", label: "Active" };
}

function showLogin() {
  appShell.hidden = true;
  loginScreen.hidden = false;
  loginForm.reset();
}

async function showApp() {
  loginScreen.hidden = true;
  appShell.hidden = false;
  resetForm();
  await loadMembers();
}

async function loadMembers() {
  const data = await api("/api/members");
  members = data.members || [];
  render();
}

function showToast(message) {
  const toast = $("toast");
  toast.textContent = message;
  toast.classList.add("show");
  window.setTimeout(() => toast.classList.remove("show"), 2200);
}

function formatDate(dateString) {
  if (!dateString) return "";
  const [year, month, day] = dateString.split("-");
  return `${month}/${day}/${year}`;
}

function normalize(text) {
  return String(text || "").toLowerCase().trim();
}

function filteredMembers() {
  const query = normalize($("searchInput").value);
  const status = $("statusFilter").value;

  return members
    .filter((member) => {
      const haystack = normalize([
        member.name,
        member.gender,
        member.phone,
        member.email,
        member.plan,
        member.notes,
      ].join(" "));
      const matchesQuery = !query || haystack.includes(query);
      const matchesStatus = status === "all" || statusFor(member).key === status;
      return matchesQuery && matchesStatus;
    })
    .sort((a, b) =>
      a.name.localeCompare(b.name, "en", { sensitivity: "base", numeric: true })
    );
}

function renderStats() {
  const counts = members.reduce(
    (acc, member) => {
      acc.total += 1;
      acc[statusFor(member).key] += 1;
      return acc;
    },
    { total: 0, active: 0, soon: 0, expired: 0 }
  );

  $("totalCount").textContent = counts.total;
  $("activeCount").textContent = counts.active;
  $("soonCount").textContent = counts.soon;
  $("expiredCount").textContent = counts.expired;
}

function renderRows() {
  const visible = filteredMembers();
  rows.innerHTML = "";
  emptyState.style.display = visible.length ? "none" : "grid";

  for (const member of visible) {
    const status = statusFor(member);
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>
        <div class="member-name">
          <strong>${escapeHtml(member.name)}</strong>
          <span>${escapeHtml(genderLabel(member.gender) || "Gender not set")}</span>
          <span>${escapeHtml([member.phone, member.email].filter(Boolean).join(" · "))}</span>
          ${member.notes ? `<span>${escapeHtml(member.notes)}</span>` : ""}
        </div>
      </td>
      <td>${planLabel(member.plan)}</td>
      <td>${formatDate(member.startDate)}</td>
      <td>${formatDate(member.expiryDate)}</td>
      <td><span class="badge ${status.key}">${status.label}</span></td>
      <td>
        <div class="row-actions">
          <button class="small-button renew" type="button" data-action="renew" data-id="${member.id}">Renew</button>
          <button class="small-button" type="button" data-action="edit" data-id="${member.id}">Edit</button>
          <button class="small-button delete" type="button" data-action="delete" data-id="${member.id}">Delete</button>
        </div>
      </td>
    `;
    rows.appendChild(tr);
  }
}

function render() {
  renderStats();
  renderRows();
}

function planLabel(plan) {
  const labels = {
    Monthly: "Monthly",
    Annual: "Annual",
    "Beginner Team": "Beginner Team",
    "Competition Team": "Competition Team",
    "Adult Team": "Adult Team",
  };
  return labels[plan] || plan || "";
}

function genderLabel(gender) {
  const labels = {
    "男": "Male",
    "女": "Female",
    "其他": "Other",
    Male: "Male",
    Female: "Female",
    Other: "Other",
  };
  return labels[gender] || gender || "";
}

function escapeHtml(value) {
  return String(value || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function resetForm() {
  form.reset();
  $("memberId").value = "";
  $("startDate").value = todayISO();
  $("duration").value = "1";
  $("expiryDate").value = addMonths(todayISO(), 1);
  $("formMode").textContent = "New Member Registration";
  $("saveBtn").textContent = "Save Member";
}

function fillForm(member) {
  $("memberId").value = member.id;
  $("name").value = member.name || "";
  $("gender").value = genderLabel(member.gender);
  $("phone").value = member.phone || "";
  $("email").value = member.email || "";
  $("plan").value = member.plan || "Monthly";
  $("duration").value = "1";
  $("startDate").value = member.startDate || todayISO();
  $("expiryDate").value = member.expiryDate || addMonths(todayISO(), 1);
  $("notes").value = member.notes || "";
  $("formMode").textContent = "Editing Member";
  $("saveBtn").textContent = "Update Member";
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function memberFromForm() {
  return {
    id: $("memberId").value,
    name: $("name").value.trim(),
    gender: $("gender").value,
    phone: $("phone").value.trim(),
    email: $("email").value.trim(),
    plan: $("plan").value,
    startDate: $("startDate").value,
    expiryDate: $("expiryDate").value,
    notes: $("notes").value.trim(),
  };
}

function openRenew(member) {
  renewingId = member.id;
  $("renewTitle").textContent = `Renew: ${member.name}`;
  $("renewMeta").textContent = `Current expiration date: ${formatDate(member.expiryDate)}`;
  $("renewMonths").value = "1";
  renewDialog.showModal();
}

function exportCsv() {
  const headers = ["Name", "Gender", "Phone", "Email", "Plan", "Start Date", "Expiry Date", "Status", "Notes"];
  const lines = members.map((member) => {
    const values = [
      member.name,
      genderLabel(member.gender),
      member.phone,
      member.email,
      planLabel(member.plan),
      member.startDate,
      member.expiryDate,
      statusFor(member).label,
      member.notes,
    ];
    return values.map(csvCell).join(",");
  });
  downloadFile(`socal-ttc-members-${todayISO()}.csv`, [headers.join(","), ...lines].join("\n"), "text/csv");
}

async function exportJson() {
  const data = await api("/api/backup");
  downloadFile(
    `socal-ttc-members-${todayISO()}.json`,
    JSON.stringify(data, null, 2),
    "application/json"
  );
}

function csvCell(value) {
  return `"${String(value || "").replaceAll('"', '""')}"`;
}

function downloadFile(filename, content, type) {
  const blob = new Blob([content], { type });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  URL.revokeObjectURL(link.href);
}

async function seedDemo() {
  if (members.length && !confirm("Adding demo records will keep existing data and add a few sample members. Continue?")) return;
  const base = todayISO();
  const demoMembers = [
    {
      name: "Jenny Lee",
      gender: "Female",
      phone: "(626) 555-0148",
      email: "jenny@example.com",
      plan: "Annual",
      startDate: addMonths(base, -10),
      expiryDate: addMonths(base, 2),
      notes: "Weekend training",
    },
    {
      name: "Michael Chen",
      gender: "Male",
      phone: "(213) 555-0186",
      email: "michael@example.com",
      plan: "Beginner Team",
      startDate: addMonths(base, -1),
      expiryDate: addMonths(base, 0),
      notes: "Needs expiration reminder",
    },
    {
      name: "Sophia Wang",
      gender: "Female",
      phone: "(949) 555-0173",
      email: "sophia@example.com",
      plan: "Competition Team",
      startDate: addMonths(base, -3),
      expiryDate: addMonths(base, -1),
      notes: "Competition team",
    },
  ];

  for (const member of demoMembers) {
    await api("/api/members", { method: "POST", body: JSON.stringify(member) });
  }
  await loadMembers();
  showToast("Demo members added");
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  loginError.textContent = "";
  try {
    await api("/api/login", {
      method: "POST",
      body: JSON.stringify({
        username: $("loginUsername").value,
        password: $("loginPassword").value,
      }),
    });
    await showApp();
  } catch (error) {
    loginError.textContent = error.message;
  }
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const member = memberFromForm();
  if (!member.name) {
    showToast("Please enter a name");
    return;
  }

  const isEdit = Boolean(member.id);
  const path = isEdit ? `/api/members/${encodeURIComponent(member.id)}` : "/api/members";
  await api(path, {
    method: isEdit ? "PUT" : "POST",
    body: JSON.stringify(member),
  });

  await loadMembers();
  resetForm();
  showToast(isEdit ? "Member updated" : "Member saved");
});

$("clearFormBtn").addEventListener("click", resetForm);
$("backupBtn").addEventListener("click", exportJson);
$("csvBtn").addEventListener("click", exportCsv);
$("seedDemoBtn").addEventListener("click", seedDemo);
$("searchInput").addEventListener("input", renderRows);
$("statusFilter").addEventListener("change", renderRows);

$("logoutBtn").addEventListener("click", async () => {
  await api("/api/logout", { method: "POST", body: "{}" });
  members = [];
  render();
  showLogin();
});

$("startDate").addEventListener("change", () => {
  updateExpiryDate(true);
});

$("duration").addEventListener("change", () => {
  updateExpiryDate(true);
});

$("duration").addEventListener("input", () => {
  updateExpiryDate();
});

document.querySelectorAll("[data-duration-step]").forEach((button) => {
  button.addEventListener("click", () => {
    const nextDuration = (Number($("duration").value) || 1) + Number(button.dataset.durationStep);
    $("duration").value = String(Math.min(12, Math.max(1, nextDuration)));
    updateExpiryDate(true);
  });
});

rows.addEventListener("click", async (event) => {
  const button = event.target.closest("button[data-action]");
  if (!button) return;

  const member = members.find((item) => item.id === button.dataset.id);
  if (!member) return;

  if (button.dataset.action === "edit") fillForm(member);
  if (button.dataset.action === "renew") openRenew(member);
  if (button.dataset.action === "delete") {
    if (!confirm(`Delete ${member.name}'s member record?`)) return;
    await api(`/api/members/${encodeURIComponent(member.id)}`, { method: "DELETE" });
    await loadMembers();
    showToast("Member deleted");
  }
});

$("confirmRenewBtn").addEventListener("click", async () => {
  const member = members.find((item) => item.id === renewingId);
  if (!member) return;
  const baseDate = daysUntil(member.expiryDate) < 0 ? todayISO() : member.expiryDate;
  const updatedMember = {
    ...member,
    expiryDate: addMonths(baseDate, $("renewMonths").value),
  };
  await api(`/api/members/${encodeURIComponent(member.id)}`, {
    method: "PUT",
    body: JSON.stringify(updatedMember),
  });
  await loadMembers();
  renewDialog.close();
  showToast("Renewal completed");
});

async function init() {
  try {
    const session = await api("/api/session");
    if (session.authenticated) await showApp();
    else showLogin();
  } catch {
    showLogin();
  }
}

init();
