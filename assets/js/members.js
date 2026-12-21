import { auth, app, db, functionsRegion } from "../../firebase/firebase-config.js";
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-functions.js";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  writeBatch,
  currentMessId
} from "../../firebase/tenant-data.js";
import { normalizeInvitationEmail } from "./member-invitation-helpers.mjs";
import { newRequestKey, setUserStatus } from "./backend-client.js";

const userRole =
  sessionStorage.getItem("userRole") ||
  localStorage.getItem("userRole");
const accountType =
  sessionStorage.getItem("accountType") ||
  localStorage.getItem("accountType");
const canManageMembers =
  userRole === "admin" || userRole === "manager";
const isInvitedMember = accountType === "mess_member";

const memberForm = document.getElementById("memberForm");
const memberTable = document.getElementById("memberTable");
const searchInput = document.getElementById("searchInput");
const memberStatusFilter = document.getElementById("memberStatusFilter");
const memberNameInput = document.getElementById("memberName");
const memberMobileInput = document.getElementById("memberMobile");
const memberEmailInput = document.getElementById("memberEmail");
const memberStatusInput = document.getElementById("memberStatus");
const saveMemberButton = memberForm?.querySelector('button[type="submit"], button:not([type])');
const inviteResult = document.getElementById("inviteResult");
const invitationLinkInput = document.getElementById("invitationLink");
const inviteResultMessage = document.getElementById("inviteResultMessage");
const memberHistoryPanel = document.getElementById("memberHistoryPanel");
const membershipAuditTable = document.getElementById("membershipAuditTable");
const cancelMemberEditButton = document.getElementById("cancelMemberEdit");

let editingMemberId = null;
let memberCache = new Map();

if(!canManageMembers){
  memberForm?.classList.add("d-none");
  document.getElementById("toggleMemberHistory")?.classList.add("d-none");
  inviteResult?.classList.add("d-none");
}

if(isInvitedMember){
  document.getElementById("memberSelfStatus")?.classList.remove("d-none");
  document.getElementById("memberManagementHeader")?.classList.add("d-none");
  document.getElementById("memberFilters")?.classList.add("d-none");
  document.getElementById("memberDirectory")?.classList.add("d-none");
  document.querySelectorAll(
    ".erp-btn.home, .erp-btn.dashboard, .erp-btn.reports, .erp-btn.quick, .erp-btn.settings, .erp-btn.developer"
  ).forEach((link)=>link.classList.add("d-none"));
}

function showMessage(message, type = "error"){
  if(typeof showToast === "function"){
    showToast(message, type);
  }else{
    console.error(message);
  }
}

function memberErrorMessage(error){
  if(error?.code === "permission-denied"){
    return "Permission Denied";
  }
  if(error?.code === "unavailable"){
    return "Network unavailable. Check your connection and try again.";
  }
  return error?.message || "Membership Update Failed";
}

function escapeHtml(value){
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

async function allocateMemberId(){
  if(!auth.currentUser){
    throw new Error("Sign in again before creating a member.");
  }
  const allocate = httpsCallable(getFunctions(app, functionsRegion), "allocateMemberId");
  const result = await allocate({ messId: currentMessId() });
  const memberId = result.data?.memberId;
  if(typeof memberId !== "string" || !memberId.startsWith(`${currentMessId()}-U`)){
    throw new Error("The server returned an invalid Member ID.");
  }
  return memberId;
}

function createId(){
  if(!globalThis.crypto?.randomUUID){
    throw new Error("Secure random IDs are unavailable in this browser.");
  }

  return crypto.randomUUID();
}

function normalizeMobile(value){
  return String(value || "").replace(/\D/g, "");
}

function auditRecord(action, member, beforeStatus, afterStatus){
  const actor = auth.currentUser;
  if(!actor){
    throw new Error("Sign in again before managing memberships.");
  }

  return {
    messId: currentMessId(),
    actorUid: actor.uid,
    actorRole: userRole,
    targetMemberId: member.id,
    targetUid: member.authUid || null,
    targetInvitationId: member.invitationId || null,
    action,
    beforeStatus: beforeStatus || "unlinked",
    afterStatus,
    createdAt: serverTimestamp()
  };
}

function setInviteLink(email, invitationId){
  const inviteUrl = new URL("../../member-invite.html", window.location.href);
  inviteUrl.searchParams.set("messId", currentMessId());
  inviteUrl.searchParams.set("email", email);
  inviteUrl.searchParams.set("invitationId", invitationId);

  invitationLinkInput.value = inviteUrl.href;
  inviteResultMessage.textContent =
    "Invitation created. It has not been emailed; copy and share this link securely.";
  inviteResult.classList.remove("d-none");
}

function readMemberForm(){
  const name = memberNameInput.value.trim();
  const mobile = memberMobileInput.value.trim();
  const emailValue = memberEmailInput.value.trim();

  if(!name){
    throw new Error("Enter a member name.");
  }
  if(!mobile && !emailValue){
    throw new Error("Enter a mobile number or invitation email.");
  }
  if(mobile && (normalizeMobile(mobile).length < 7 || normalizeMobile(mobile).length > 15)){
    throw new Error("Invalid phone number");
  }

  const email = emailValue ? normalizeInvitationEmail(emailValue) : "";
  const rentValue = Number(document.getElementById("monthlyRent").value || 0);
  const advanceValue = Number(document.getElementById("advance").value || 0);
  if(!Number.isFinite(rentValue) || rentValue < 0 ||
     !Number.isFinite(advanceValue) || advanceValue < 0){
    throw new Error("Rent and advance must be valid non-negative amounts.");
  }

  return {
    name,
    mobile,
    room: document.getElementById("roomNumber").value.trim(),
    rent: rentValue,
    advance: advanceValue,
    joiningDate: document.getElementById("joiningDate").value,
    status: memberStatusInput.value,
    cookBill: document.getElementById("cookBill").value,
    due: 0,
    invitationEmail: email || null
  };
}

async function ensureUniqueMobile(mobile, exceptId = null){
  if(!mobile){
    return;
  }

  const snapshot = await getDocs(collection(db, "members"));
  const normalized = normalizeMobile(mobile);
  const duplicate = snapshot.docs.some((item)=>{
    if(item.id === exceptId){
      return false;
    }

    return normalizeMobile(item.data().mobile) === normalized;
  });

  if(duplicate){
    throw new Error("Mobile Number Already Exists");
  }
}

async function createMember(memberData){
  const email = memberData.invitationEmail;

  if(!email){
    const memberId = await allocateMemberId();
    await setDoc(doc(db, "members", memberId), {
      ...memberData,
      accessStatus: "unlinked",
      permissions: []
    });
    showMessage("Member Added Successfully", "success");
    return;
  }

  if(memberData.status !== "Active"){
    throw new Error("Only active members can receive an app invitation.");
  }
  if(!auth.currentUser){
    throw new Error("Sign in again before creating an invitation.");
  }

  const memberRef = doc(db, "members", await allocateMemberId());
  const invitationRef = doc(db, "invitations", email);
  const existingInvitation = await getDoc(invitationRef);
  if(existingInvitation.exists()){
    throw new Error("An invitation or membership already exists for this email in this mess.");
  }

  const invitationId = createId();
  const member = {
    ...memberData,
    role: "viewer",
    permissions: [],
    accessStatus: "pending",
    invitationId
  };
  const invitation = {
    invitationId,
    messId: currentMessId(),
    memberId: memberRef.id,
    memberName: memberData.name,
    email,
    role: "viewer",
    permissions: [],
    invitedBy: auth.currentUser.uid,
    status: "pending",
    createdAt: serverTimestamp()
  };
  const auditRef = doc(db, "membershipAudit", createId());
  const batch = writeBatch(db);

  batch.set(memberRef, member);
  batch.set(invitationRef, invitation);
  batch.set(auditRef, auditRecord("invitation_created", {
    id: memberRef.id,
    name: memberData.name,
    invitationId
  }, "none", "pending"));
  await batch.commit();

  setInviteLink(email, invitationId);
  showMessage("Invitation Created", "success");
}

async function updateMember(memberData){
  const memberRef = doc(db, "members", editingMemberId);
  const currentMember = await getDoc(memberRef);
  if(!currentMember.exists()){
    throw new Error("Member record not found.");
  }

  const before = currentMember.data();
  const batch = writeBatch(db);
  batch.update(memberRef, {
    name: memberData.name,
    mobile: memberData.mobile,
    room: memberData.room,
    rent: memberData.rent,
    advance: memberData.advance,
    joiningDate: memberData.joiningDate,
    cookBill: memberData.cookBill
  });

  const statusChanged = before.status !== memberData.status;
  if(statusChanged && !before.authUid){
    batch.update(memberRef, {status: memberData.status});
    batch.set(doc(db, "membershipAudit", createId()), auditRecord(
      memberData.status === "Active" ? "member_reactivated" : "member_deactivated",
      {...before, id: editingMemberId},
      before.accessStatus || "unlinked",
      memberData.status === "Active" ? "active" : "deactivated"
    ));
  }

  await batch.commit();

  // Linked accounts must be changed through the trusted backend so only this
  // Mess membership, its member record and its invitation are updated together.
  if(statusChanged && before.authUid){
    await setUserStatus({
      messId: currentMessId(),
      targetUid: before.authUid,
      status: memberData.status === "Active" ? "active" : "disabled",
      idempotencyKey: newRequestKey("member-status")
    });
  }
  showMessage("Member Updated Successfully", "success");
}

memberForm?.addEventListener("submit", async(event)=>{
  event.preventDefault();
  if(!canManageMembers){
    showMessage("Permission Denied");
    return;
  }

  if(saveMemberButton){
    saveMemberButton.disabled = true;
  }
  inviteResult?.classList.add("d-none");

  try{
    const memberData = readMemberForm();
    await ensureUniqueMobile(memberData.mobile, editingMemberId);
    if(editingMemberId){
      await updateMember(memberData);
    }else{
      await createMember(memberData);
    }

    const hadInvite = !editingMemberId && Boolean(memberData.invitationEmail);
    memberForm.reset();
    editingMemberId = null;
    memberEmailInput.disabled = false;
    memberStatusInput.disabled = false;
    if(saveMemberButton){
      saveMemberButton.textContent = "Add Member";
    }
    cancelMemberEditButton?.classList.add("d-none");
    if(!hadInvite){
      inviteResult?.classList.add("d-none");
    }
    await loadMembers();
  }catch(error){
    console.error("Member save failed:", error);
    showMessage(memberErrorMessage(error));
  }finally{
    if(saveMemberButton){
      saveMemberButton.disabled = false;
    }
  }
});

function appAccessLabel(member){
  const state = member.accessStatus || "unlinked";
  const labels = {
    pending: "Pending Invitation",
    active: "Member — Read Only",
    revoked: "Invitation Revoked",
    deactivated: "Deactivated",
    unlinked: "No App Account"
  };
  const badge = state === "active"
    ? "bg-success"
    : state === "pending"
      ? "bg-warning text-dark"
      : "bg-secondary";

  const role = member.role === "viewer" ? "Member" : "No app role";
  const permissions = Array.isArray(member.permissions) && member.permissions.length
    ? member.permissions.join(", ")
    : "No operational permissions";
  return `<span class="badge ${badge}">${escapeHtml(labels[state] || labels.unlinked)}</span>
    <div><small>${escapeHtml(role)} · ${escapeHtml(permissions)}</small></div>`;
}

function actionButtons(member){
  if(!canManageMembers){
    return "";
  }

  const id = escapeHtml(member.id);
  let stateAction = "";
  if(member.accessStatus === "pending"){
    stateAction = `<button type="button" class="btn btn-outline-danger btn-sm"
      data-member-action="revoke" data-member-id="${id}">Revoke Invitation</button>`;
  }else if(
    member.accessStatus === "active" ||
    (member.accessStatus === "unlinked" && member.status === "Active")
  ){
    stateAction = `<button type="button" class="btn btn-outline-warning btn-sm"
      data-member-action="deactivate" data-member-id="${id}">Deactivate</button>`;
  }else if(
    member.accessStatus === "deactivated" ||
    (member.accessStatus === "unlinked" && member.status === "Inactive")
  ){
    stateAction = `<button type="button" class="btn btn-outline-success btn-sm"
      data-member-action="reactivate" data-member-id="${id}">Reactivate</button>`;
  }

  return `<div class="d-flex gap-2 flex-wrap">
    <button type="button" class="btn btn-primary btn-sm"
      data-member-action="edit" data-member-id="${id}">Edit</button>
    ${stateAction}
  </div>`;
}

async function loadMembers(){
  if(!memberTable){
    return;
  }

  memberTable.innerHTML = "";
  try{
    if(isInvitedMember){
      const memberId =
        sessionStorage.getItem("memberId") ||
        localStorage.getItem("memberId");
      if(!memberId){
        throw new Error("Member profile is missing its membership link.");
      }

      const memberSnapshot = await getDoc(doc(db, "members", memberId));
      if(!memberSnapshot.exists()){
        throw new Error("Member record not found.");
      }

      const member = {id: memberSnapshot.id, ...memberSnapshot.data()};
      memberCache = new Map([[member.id, member]]);
      document.getElementById("myMembershipStatus").textContent =
        member.accessStatus === "active" ? "Active" : "Inactive";
      document.getElementById("myMembershipRole").textContent =
        member.role === "viewer" ? "Member" : "No app role";
      document.getElementById("myMembershipPermissions").textContent =
        Array.isArray(member.permissions) && member.permissions.length
          ? member.permissions.join(", ")
          : "No operational permissions";
      return;
    }

    const snapshot = await getDocs(collection(db, "members"));
    memberCache = new Map(snapshot.docs.map((item)=>[
      item.id,
      {id: item.id, ...item.data()}
    ]));

    const search = (searchInput?.value || "").trim().toLowerCase();
    const selectedStatus = memberStatusFilter?.value || "all";
    const rows = [];

    for(const member of memberCache.values()){
      const name = String(member.name || "");
      if(search && !name.toLowerCase().includes(search)){
        continue;
      }
      if(selectedStatus !== "all" && member.status !== selectedStatus){
        continue;
      }

      const statusBadge = member.status === "Active"
        ? '<span class="badge bg-success">Active</span>'
        : '<span class="badge bg-danger">Inactive</span>';
      rows.push(`<tr>
        <td>
          <div class="member-profile">
            <div class="member-avatar">${escapeHtml(name.charAt(0) || "?")}</div>
            <div><div class="fw-bold">${escapeHtml(name)}</div>
              <small>Joined: ${escapeHtml(member.joiningDate || "N/A")}</small></div>
          </div>
        </td>
        <td>${escapeHtml(member.mobile || "-")}</td>
        <td>${escapeHtml(member.room || "-")}</td>
        <td>${escapeHtml(member.rent || 0)} ৳</td>
        <td>${statusBadge}</td>
        <td>${appAccessLabel(member)}</td>
        <td>${member.cookBill === "yes" ? "✅ প্রযোজ্য" : "❌ নয়"}</td>
        <td>${actionButtons(member)}</td>
      </tr>`);
    }

    memberTable.innerHTML = rows.join("") ||
      '<tr><td colspan="8" class="text-center">No members found.</td></tr>';
  }catch(error){
    console.error("Member load failed:", error);
    showMessage(memberErrorMessage(error));
  }
}

function resetMemberForm(){
  memberForm.reset();
  editingMemberId = null;
  memberEmailInput.disabled = false;
  memberStatusInput.disabled = false;
  cancelMemberEditButton?.classList.add("d-none");
  if(saveMemberButton){
    saveMemberButton.textContent = "Add Member";
  }
}

async function editMember(id){
  if(!canManageMembers){
    showMessage("Permission Denied");
    return;
  }

  const member = memberCache.get(id);
  if(!member){
    throw new Error("Member record not found.");
  }

  editingMemberId = id;
  memberNameInput.value = member.name || "";
  memberMobileInput.value = member.mobile || "";
  memberEmailInput.value = member.invitationEmail || "";
  memberEmailInput.disabled = true;
  document.getElementById("roomNumber").value = member.room || "";
  document.getElementById("monthlyRent").value = member.rent || "";
  document.getElementById("advance").value = member.advance || "";
  document.getElementById("joiningDate").value = member.joiningDate || "";
  memberStatusInput.value = member.status || "Active";
  memberStatusInput.disabled = true;
  document.getElementById("cookBill").value = member.cookBill || "no";
  if(saveMemberButton){
    saveMemberButton.textContent = "Update Member";
  }
  cancelMemberEditButton?.classList.remove("d-none");
  memberForm.scrollIntoView({behavior: "smooth", block: "start"});
}

async function changeMembershipState(id, action){
  if(!canManageMembers || !auth.currentUser){
    throw new Error("Permission Denied");
  }

  const member = memberCache.get(id);
  if(!member){
    throw new Error("Member record not found.");
  }

  const memberRef = doc(db, "members", id);
  const batch = writeBatch(db);
  const beforeStatus = member.accessStatus || "unlinked";
  let afterStatus;
  let auditAction;

  if(action === "revoke"){
    if(member.accessStatus !== "pending" || member.authUid){
      throw new Error("Only pending invitations can be revoked.");
    }
    afterStatus = "revoked";
    auditAction = "invitation_revoked";
    batch.update(memberRef, {accessStatus: afterStatus});
    batch.update(doc(db, "invitations", member.invitationEmail), {
      status: afterStatus,
      revokedAt: serverTimestamp()
    });
  }else if(action === "deactivate"){
    if(member.accessStatus === "pending"){
      return changeMembershipState(id, "revoke");
    }
    if(member.accessStatus === "deactivated"){
      throw new Error("Membership is already deactivated.");
    }
    if(member.authUid){
      await setUserStatus({
        messId: currentMessId(),
        targetUid: member.authUid,
        status: "disabled",
        idempotencyKey: newRequestKey("member-status")
      });
      showMessage("Membership Deactivated", "success");
      await loadMembers();
      return;
    }
    afterStatus = "deactivated";
    auditAction = "member_deactivated";
    batch.update(memberRef, {
      accessStatus: afterStatus,
      status: "Inactive"
    });
  }else if(action === "reactivate"){
    if(member.accessStatus !== "deactivated"){
      throw new Error("Only deactivated memberships can be reactivated.");
    }
    if(member.authUid){
      await setUserStatus({
        messId: currentMessId(),
        targetUid: member.authUid,
        status: "active",
        idempotencyKey: newRequestKey("member-status")
      });
      showMessage("Membership Reactivated", "success");
      await loadMembers();
      return;
    }
    afterStatus = "unlinked";
    auditAction = "member_reactivated";
    batch.update(memberRef, {
      accessStatus: afterStatus,
      status: "Active"
    });
  }else{
    throw new Error("Unsupported membership action.");
  }

  batch.set(
    doc(db, "membershipAudit", createId()),
    auditRecord(auditAction, member, beforeStatus, afterStatus)
  );
  await batch.commit();
  showMessage(
    action === "revoke"
      ? "Invitation Revoked"
      : action === "deactivate"
        ? "Membership Deactivated"
        : "Membership Reactivated",
    "success"
  );
  await loadMembers();
}

memberTable?.addEventListener("click", async(event)=>{
  const button = event.target.closest("[data-member-action]");
  if(!button || !memberTable.contains(button)){
    return;
  }

  button.disabled = true;
  try{
    const action = button.getAttribute("data-member-action");
    const id = button.getAttribute("data-member-id");
    if(action === "edit"){
      await editMember(id);
    }else{
      const actionLabel = action === "revoke"
        ? "Revoke this invitation?"
        : action === "deactivate"
          ? "Deactivate this membership?"
          : "Reactivate this membership?";
      if(confirm(actionLabel)){
        await changeMembershipState(id, action);
      }
    }
  }catch(error){
    console.error("Membership action failed:", error);
    showMessage(memberErrorMessage(error));
  }finally{
    button.disabled = false;
  }
});

async function loadMembershipHistory(){
  if(!canManageMembers || !membershipAuditTable){
    return;
  }

  membershipAuditTable.innerHTML = "";
  try{
    const snapshot = await getDocs(query(
      collection(db, "membershipAudit"),
      orderBy("createdAt", "desc"),
      limit(100)
    ));

    const rows = snapshot.docs.map((item)=>{
      const audit = item.data();
      const time = audit.createdAt?.toDate
        ? audit.createdAt.toDate().toLocaleString()
        : "—";
      const member = memberCache.get(audit.targetMemberId);
      return `<tr>
        <td>${escapeHtml(time)}</td>
        <td>${escapeHtml(audit.action || "")}</td>
        <td>${escapeHtml(audit.actorRole || "")} (${escapeHtml(audit.actorUid || "")})</td>
        <td>${escapeHtml(member?.name || audit.targetMemberId || "")}</td>
      </tr>`;
    });
    membershipAuditTable.innerHTML = rows.join("") ||
      '<tr><td colspan="4" class="text-center">No membership history found.</td></tr>';
  }catch(error){
    console.error("Membership history load failed:", error);
    showMessage(memberErrorMessage(error));
  }
}

document.getElementById("toggleMemberHistory")?.addEventListener("click", async()=>{
  memberHistoryPanel.classList.toggle("d-none");
  if(!memberHistoryPanel.classList.contains("d-none")){
    await loadMembershipHistory();
  }
});

searchInput?.addEventListener("input", loadMembers);
memberStatusFilter?.addEventListener("change", loadMembers);

document.getElementById("copyInvitationLink")?.addEventListener("click", async()=>{
  try{
    await navigator.clipboard.writeText(invitationLinkInput.value);
    showMessage("Invitation Link Copied", "success");
  }catch(error){
    console.error("Invitation link copy failed:", error);
    invitationLinkInput.focus();
    invitationLinkInput.select();
    showMessage("Copy the selected invitation link manually.");
  }
});

cancelMemberEditButton?.addEventListener("click", resetMemberForm);

loadMembers();

window.editMember = editMember;
