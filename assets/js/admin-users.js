import { auth, db } from "../../firebase/firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { collection, getDocs, limit, query, where } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { doc, getDoc, tenantCollection, getCurrentMessActor, currentMessId } from "../../firebase/tenant-data.js";
import { manageRole, setUserStatus, setUserActionPermissions, newRequestKey } from "./backend-client.js";

const state = document.getElementById("usersState");
const contentPanel = document.getElementById("usersContent");
const rows = document.getElementById("usersRows");
const search = document.getElementById("usersSearch");
const pageInfo = document.getElementById("usersPageInfo");
const previous = document.getElementById("usersPrev");
const next = document.getElementById("usersNext");
const limitNote = document.getElementById("usersLimitNote");
const pageSize = 20;
const fetchLimit = 200;
const permissionOptions = [
  ["view_meals", "View meals"],
  ["view_expenses", "View expenses"],
  ["view_market", "View market"],
  ["view_deposits", "View deposits"],
  ["view_reports", "View reports"],
  ["view_member_directory", "View member directory"]
];
const managerActionOptions = ["meals.create","meals.update","meals.delete","menus.create","menus.update","menus.delete","activities.create","activities.update","activities.delete","bills.create","bills.update","bills.delete","invoices.create","invoices.update","invoices.delete","payments.create","payments.update","payments.delete","rooms.create","rooms.update","rooms.delete","notices.create","notices.update","notices.delete","reports.create","reports.update","reports.delete","settings.create","settings.update","settings.delete","bazarDutySchedules.create","bazarDutySchedules.update","expenses.create","expenses.update","personalExpenses.create","personalExpenses.update","deposits.create","fundTransactions.create","fundReconciliations.create","members.create","members.update","invitations.create","invitations.update"];
function sortedManagerActions(value) {
  return Array.isArray(value) ? [...new Set(value.filter(item => managerActionOptions.includes(item)))].sort() : [];
}
function managerActionLabel(value) {
  const [collection, action] = value.split(".");
  const resource = collection.replace(/([A-Z])/g, " $1").replace(/^./, char => char.toUpperCase());
  const verb = action === "create" ? "Add" : action === "update" ? "Edit" : "Delete";
  return `${resource} · ${verb}`;
}
let accounts = [];
let page = 1;
let messId = "";
let currentUid = "";

function showMessage(message, kind = "info") {
  state.hidden = false;
  state.className = `alert alert-${kind}`;
  state.textContent = message;
}
function makeCell(value) {
  const node = document.createElement("td");
  node.textContent = value == null || value === "" ? "—" : String(value);
  return node;
}
function normalizeStatus(value) {
  return ["disabled", "inactive"].includes(String(value || "").toLowerCase()) ? "disabled" : "active";
}
function sortedPermissions(value) {
  return Array.isArray(value) ? [...new Set(value.filter(item => permissionOptions.some(([key]) => key === item)))].sort() : [];
}
function filteredAccounts() {
  const term = search.value.trim().toLowerCase();
  if (!term) return accounts;
  return accounts.filter(account =>
    [account.username, account.name, account.email, account.role, account.status, account.accountType]
      .filter(Boolean).join(" ").toLowerCase().includes(term)
  );
}
function addOption(select, value, label) {
  const option = document.createElement("option");
  option.value = value;
  option.textContent = label;
  select.append(option);
}
function buildPermissionPicker(account, roleSelect, disabled) {
  const details = document.createElement("details");
  details.className = "user-permissions";
  const summary = document.createElement("summary");
  summary.textContent = "Viewer permissions";
  details.append(summary);
  const list = document.createElement("div");
  list.className = "user-permission-list";
  const selected = new Set(sortedPermissions(account.permissions));
  for (const [key, label] of permissionOptions) {
    const wrapper = document.createElement("label");
    wrapper.className = "user-permission-option";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.value = key;
    input.checked = selected.has(key);
    input.disabled = disabled || roleSelect.value !== "viewer";
    input.dataset.permission = key;
    const text = document.createElement("span");
    text.textContent = label;
    wrapper.append(input, text);
    list.append(wrapper);
  }
  details.append(list);
  const hint = document.createElement("small");
  hint.className = "text-muted";
  hint.textContent = "Permissions are used only for Viewer accounts.";
  details.append(hint);
  roleSelect.addEventListener("change", () => {
    for (const input of list.querySelectorAll("input")) {
      input.disabled = disabled || roleSelect.value !== "viewer";
      if (roleSelect.value !== "viewer") input.checked = false;
    }
  });
  return details;
}
function buildManagerPermissionPicker(account, roleSelect, disabled) {
  const details = document.createElement("details");
  details.className = "user-permissions";
  const summary = document.createElement("summary");
  summary.textContent = "Manager Add / Edit / Delete permissions";
  details.append(summary);
  const list = document.createElement("div");
  list.className = "user-permission-list";
  const selected = new Set(sortedManagerActions(account.managerActionPermissions ?? managerActionOptions));
  for (const key of managerActionOptions) {
    const wrapper = document.createElement("label");
    wrapper.className = "user-permission-option";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.value = key;
    input.checked = selected.has(key);
    input.disabled = disabled || roleSelect.value !== "manager";
    input.dataset.actionPermission = key;
    const text = document.createElement("span");
    text.textContent = managerActionLabel(key);
    wrapper.append(input, text);
    list.append(wrapper);
  }
  details.append(list);
  const hint = document.createElement("small");
  hint.className = "text-muted";
  hint.textContent = "New Manager accounts keep the current default access unless you uncheck an action. Changes are enforced by Firestore Rules.";
  details.append(hint);
  roleSelect.addEventListener("change", () => {
    for (const input of list.querySelectorAll("input")) {
      input.disabled = disabled || roleSelect.value !== "manager";
      input.checked = roleSelect.value === "manager" && selected.has(input.value);
    }
  });
  return details;
}
function buildManagementCell(account) {
  const cell = document.createElement("td");
  const wrapper = document.createElement("div");
  wrapper.className = "user-management-controls";
  const self = account.id === currentUid;
  const supportedAccount = account.accountType === "mess_member";
  const roleSelect = document.createElement("select");
  roleSelect.className = "form-select form-select-sm";
  roleSelect.setAttribute("aria-label", `Role for ${account.email || account.id}`);
  addOption(roleSelect, "admin", "Admin");
  addOption(roleSelect, "manager", "Manager");
  addOption(roleSelect, "viewer", "Viewer");
  const originalRole = ["admin", "manager", "viewer"].includes(account.role) ? account.role : "";
  if (!originalRole) {
    const legacy = document.createElement("option");
    legacy.value = "";
    legacy.textContent = account.role || "Legacy role";
    roleSelect.prepend(legacy);
  }
  roleSelect.value = originalRole;
  const originalStatus = normalizeStatus(account.status);
  const statusSelect = document.createElement("select");
  statusSelect.className = "form-select form-select-sm";
  statusSelect.setAttribute("aria-label", `Status for ${account.email || account.id}`);
  addOption(statusSelect, "active", "Active");
  addOption(statusSelect, "disabled", "Disabled");
  statusSelect.value = originalStatus;
  const locked = self;
  roleSelect.disabled = locked || !supportedAccount || !originalRole || originalStatus === "disabled";
  statusSelect.disabled = locked;
  const permissions = buildPermissionPicker(account, roleSelect, locked || !supportedAccount);
  const managerPermissions = buildManagerPermissionPicker(account, roleSelect, locked);
  const save = document.createElement("button");
  save.type = "button";
  save.className = "btn btn-success btn-sm";
  save.textContent = "Save changes";
  save.disabled = locked;
  const note = document.createElement("small");
  note.className = "user-save-note";
  save.addEventListener("click", async () => {
    save.disabled = true;
    roleSelect.disabled = true;
    statusSelect.disabled = true;
    note.textContent = "Saving securely…";
    note.className = "user-save-note text-muted";
    try {
      const nextRole = roleSelect.value;
      const nextPermissions = nextRole === "viewer"
        ? [...permissions.querySelectorAll('input[data-permission]:checked')].map(input => input.dataset.permission)
        : [];
      const roleChanged = nextRole && (nextRole !== account.role
        || JSON.stringify(sortedPermissions(account.permissions)) !== JSON.stringify([...nextPermissions].sort()));
      const nextManagerPermissions = nextRole === "manager"
        ? [...managerPermissions.querySelectorAll('input[data-action-permission]:checked')].map(input => input.dataset.actionPermission).sort()
        : [];
      const currentManagerPermissions = sortedManagerActions(account.managerActionPermissions ?? managerActionOptions);
      const managerPermissionsChanged = nextRole === "manager"
        && JSON.stringify(currentManagerPermissions) !== JSON.stringify(nextManagerPermissions);
      const nextStatus = statusSelect.value;
      if (roleChanged) {
        await manageRole({
          messId,
          targetUid: account.id,
          role: nextRole,
          permissions: nextPermissions,
          idempotencyKey: newRequestKey("admin-role")
        });
      }
      if (managerPermissionsChanged) {
        await setUserActionPermissions({
          messId,
          targetUid: account.id,
          permissions: nextManagerPermissions,
          idempotencyKey: newRequestKey("manager-permissions")
        });
      }
      if (nextStatus !== originalStatus) {
        await setUserStatus({
          messId,
          targetUid: account.id,
          status: nextStatus,
          idempotencyKey: newRequestKey("admin-status")
        });
      }
      note.textContent = "Saved and audited.";
      note.className = "user-save-note text-success";
      await loadAccounts();
    } catch (error) {
      note.textContent = error.message || "The change was rejected.";
      note.className = "user-save-note text-danger";
      save.disabled = false;
      roleSelect.disabled = locked || !supportedAccount || !originalRole || originalStatus === "disabled";
      statusSelect.disabled = locked;
    }
  });
  wrapper.append(roleSelect, statusSelect, permissions, managerPermissions, save, note);
  cell.append(wrapper);
  return cell;
}
function render() {
  const list = filteredAccounts();
  const pages = Math.max(1, Math.ceil(list.length / pageSize));
  page = Math.min(page, pages);
  rows.replaceChildren();
  const visible = list.slice((page - 1) * pageSize, page * pageSize);
  if (!visible.length) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = 6;
    td.textContent = accounts.length ? "No accounts match this search." : "No accounts were found for this Mess.";
    tr.append(td);
    rows.append(tr);
  } else {
    for (const account of visible) {
      const tr = document.createElement("tr");
      const nameCell = document.createElement("td");
      const avatar = document.createElement("span");
      const name = document.createElement("span");
      const label = account.username || account.name || "Unnamed account";
      avatar.className = "user-avatar";
      avatar.textContent = label.trim().charAt(0).toUpperCase() || "U";
      name.className = "fw-semibold";
      name.textContent = label;
      nameCell.append(avatar, name);
      tr.append(nameCell, makeCell(account.email), makeCell(account.role || "user"),
        makeCell(account.status || "active"), makeCell(account.accountType || "legacy"),
        buildManagementCell(account));
      rows.append(tr);
    }
  }
  pageInfo.textContent = `Page ${page} of ${pages} · ${list.length} account(s)`;
  previous.disabled = page <= 1;
  next.disabled = page >= pages;
}
async function loadAccounts() {
  const [snapshot, permissionSnapshot] = await Promise.all([
    getDocs(query(collection(db, "users"), where("messId", "==", messId), limit(fetchLimit))),
    getDocs(tenantCollection(db, messId, "userPermissions"))
  ]);
  if (auth.currentUser?.uid !== currentUid) return;
  const actionPermissionsByUid = new Map(permissionSnapshot.docs.map(item => [item.id, sortedManagerActions(item.data().permissions)]));
  accounts = snapshot.docs.map(item => ({
    id: item.id,
    ...item.data(),
    managerActionPermissions: actionPermissionsByUid.has(item.id) ? actionPermissionsByUid.get(item.id) : null
  }));
  accounts.sort((a, b) => String(a.username || a.email || "").localeCompare(String(b.username || b.email || "")));
  render();
  limitNote.textContent = accounts.length === fetchLimit
    ? `Showing the first ${fetchLimit} matching Mess accounts. Contact support if the directory is larger.`
    : `Loaded ${accounts.length} Mess account(s). Role and status changes are recorded by the secure backend.`;
}
search.addEventListener("input", () => { page = 1; render(); });
previous.addEventListener("click", () => { page = Math.max(1, page - 1); render(); });
next.addEventListener("click", () => { page++; render(); });

onAuthStateChanged(auth, async user => {
  if (!user) { showMessage("Sign in with an approved administrator account."); return; }
  currentUid = user.uid;
  try {
    await user.reload();
    if (auth.currentUser?.uid !== user.uid || !user.emailVerified) throw new Error("A verified email is required.");
    const profileSnapshot = await getDoc(doc(db, "users", user.uid));
    if (!profileSnapshot.exists()) throw new Error("Your account profile could not be verified.");
    const profile = profileSnapshot.data();
    const tokenResult = await user.getIdTokenResult(true);
    const globalAdmin = tokenResult.claims.globalAdmin === true;
    const actor = globalAdmin ? profile : await getCurrentMessActor(db, user.uid);
    if(globalAdmin){
      document.querySelectorAll('[id="adminDashboardMenu"]').forEach((item)=>item.classList.remove("d-none"));
      sessionStorage.setItem("userRole","admin");
    }
    if (!globalAdmin && (!actor || actor.role !== "admin" || !["active", "Active", undefined].includes(actor.status))) {
      throw new Error("This page is restricted to an active Mess Admin.");
    }
    messId = globalAdmin ? (sessionStorage.getItem("globalAdminMessId") || profile.messId) : currentMessId();
    if (globalAdmin) { sessionStorage.setItem("messId", messId); sessionStorage.setItem("userRole", "admin"); }
    await loadAccounts();
    if (auth.currentUser?.uid !== user.uid) return;
    state.hidden = true;
    contentPanel.hidden = false;
  } catch (error) {
    showMessage(error.message || "The Mess user directory could not be loaded.", "danger");
  }
});
