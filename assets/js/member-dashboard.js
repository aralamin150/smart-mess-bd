import { auth, db } from "../../firebase/firebase-config.js";
import { doc, getDoc, tenantDoc } from "../../firebase/tenant-data.js";
import { listMyMessMemberships } from "./backend-client.js";
import {
  buildMemberDashboardModel,
  resolveMemberDashboardAccess
} from "./member-dashboard-helpers.mjs";
import {
  onAuthStateChanged,
  signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

const statePanel = document.getElementById("memberDashboardState");
const stateTitle = document.getElementById("memberDashboardStateTitle");
const stateMessage = document.getElementById("memberDashboardStateMessage");
const loginLink = document.getElementById("memberLoginLink");
const dashboardContent = document.getElementById("memberDashboardContent");
const logoutButton = document.getElementById("memberLogout");
const activityNotice = document.getElementById("personalActivityNotice");
const messSwitcherWrap = document.getElementById("memberMessSwitcherWrap");
const messSwitcher = document.getElementById("memberMessSwitcher");

let authGeneration = 0;
let unsubscribeAuth = null;

function isCurrentRequest(generation, uid){
  return generation === authGeneration && auth.currentUser?.uid === uid;
}

function clearStoredAccount(){
  const keys = [
    "userRole",
    "userStatus",
    "username",
    "messId",
    "accountType",
    "memberId",
    "loginTime"
  ];

  for(const key of keys){
    sessionStorage.removeItem(key);
    localStorage.removeItem(key);
  }
}

function showState(title, message, type = "info", showLogin = false){
  dashboardContent.classList.add("d-none");
  statePanel.className = `alert alert-${type}`;
  stateTitle.textContent = title;
  stateMessage.textContent = message;
  loginLink.classList.toggle("d-none", !showLogin);
  statePanel.classList.remove("d-none");
}

function setLoading(){
  showState(
    "Loading your member dashboard...",
    "Please wait while your membership is verified.",
    "info"
  );
}

function showAccessState(state, user){
  const messages = {
    "not-accepted": [
      "Membership Not Accepted",
      user?.emailVerified
        ? "No accepted membership is linked to this account. If you have an invitation, open its link and complete acceptance."
        : "Verify your email through the invitation link, then accept the invitation to access your membership.",
      "warning"
    ],
    "email-unverified": [
      "Email Verification Required",
      "Verify your email through the invitation link before accessing member information.",
      "warning"
    ],
    "inactive": [
      "Membership Inactive",
      "Your membership is inactive or deactivated. Contact your mess manager.",
      "warning"
    ],
    "profile-incomplete": [
      "Membership Information Unavailable",
      "The member profile is incomplete. Contact your mess manager.",
      "warning"
    ],
    "identity-mismatch": [
      "Account Verification Failed",
      "This signed-in email does not match the member profile.",
      "danger"
    ],
    "membership-mismatch": [
      "Membership Verification Failed",
      "The membership could not be verified for this account. Contact your mess manager.",
      "danger"
    ],
    "membership-unavailable": [
      "Membership Details Unavailable",
      "Membership details could not be verified. Check your connection or contact your mess manager.",
      "warning"
    ]
  };
  const [title, message, type] = messages[state] || [
    "Membership Details Unavailable",
    "Membership details could not be loaded. Please try again.",
    "warning"
  ];
  showState(title, message, type, state === "not-accepted");
}

function formatDate(value){
  if(!value){
    return "Not available";
  }

  let date;
  if(typeof value.toDate === "function"){
    date = value.toDate();
  }else if(typeof value === "string"){
    date = /^\d{4}-\d{2}-\d{2}$/.test(value)
      ? new Date(`${value}T00:00:00`)
      : new Date(value);
  }else{
    return "Not available";
  }

  if(Number.isNaN(date.getTime())){
    return "Not available";
  }

  const locale = localStorage.getItem("language") === "bn" ? "bn-BD" : "en-US";
  return date.toLocaleDateString(locale, {
    year: "numeric",
    month: "short",
    day: "numeric"
  });
}

function renderDashboard(model){
  document.getElementById("memberDisplayName").textContent = model.name;
  document.getElementById("memberAvatar").textContent =
    model.name.trim().charAt(0).toUpperCase() || "M";
  document.getElementById("memberEmail").textContent = model.email;
  document.getElementById("memberVerificationStatus").textContent =
    model.verificationStatus;
  document.getElementById("memberMessName").textContent =
    model.messName || "Information unavailable";
  document.getElementById("memberRole").textContent = model.role;
  document.getElementById("memberStatus").textContent =
    model.membershipStatus;
  document.getElementById("memberInvitationStatus").textContent =
    model.invitationStatus;
  document.getElementById("memberAcceptedAt").textContent =
    model.acceptedAt ? formatDate(model.acceptedAt) : "Not available";
  document.getElementById("memberJoiningDate").textContent =
    formatDate(model.joiningDate);

  const permissionList = document.getElementById("memberPermissions");
  permissionList.replaceChildren();
  if(model.permissions.length === 0){
    const item = document.createElement("li");
    item.textContent = "No operational permissions";
    permissionList.appendChild(item);
  }else{
    for(const permission of model.permissions){
      const item = document.createElement("li");
      item.textContent = permission;
      permissionList.appendChild(item);
    }
  }

  const activityPermissions = [
    "View meals",
    "View expenses",
    "View market records",
    "View deposits",
    "View reports"
  ];
  activityNotice.textContent = model.permissions.some(
    (permission)=>activityPermissions.includes(permission)
  )
    ? "Personal activity records are unavailable because existing permissions are not scoped to this member."
    : "No personal activity permissions have been granted.";

  statePanel.classList.add("d-none");
  dashboardContent.classList.remove("d-none");
}

function updateStoredAccount(profile, user){
  const values = {
    userRole: profile.role,
    userStatus: profile.status,
    username: profile.username || user.email,
    messId: profile.messId,
    accountType: profile.accountType,
    memberId: profile.memberId
  };

  clearStoredAccount();
  for(const [key, value] of Object.entries(values)){
    if(typeof value !== "string" || !value.trim()){
      continue;
    }
    sessionStorage.setItem(key, value);
    localStorage.setItem(key, value);
  }
}

async function loadMemberDashboard(user, generation){
  setLoading();
  const profileSnapshot = await getDoc(doc(db, "users", user.uid));
  if(!isCurrentRequest(generation, user.uid)) return;
  if(!profileSnapshot.exists()){
    showAccessState("not-accepted", user);
    return;
  }
  const profile = profileSnapshot.data();
  const memberships = await listMyMessMemberships();
  if(!isCurrentRequest(generation, user.uid)) return;
  if(!Array.isArray(memberships) || memberships.length === 0){
    showAccessState("not-accepted", user);
    return;
  }
  const requestedMessId = sessionStorage.getItem("messId") || localStorage.getItem("messId") || profile.messId;
  const selected = memberships.find(item => item.messId === requestedMessId) || memberships[0];
  if(!selected || typeof selected.messId !== "string"){
    showAccessState("not-accepted", user);
    return;
  }
  if(messSwitcher && messSwitcherWrap){
    messSwitcher.replaceChildren();
    memberships.forEach(item=>{
      const option = document.createElement("option");
      option.value = item.messId;
      option.textContent = `${item.messName} — ${item.role}`;
      option.selected = item.messId === selected.messId;
      messSwitcher.appendChild(option);
    });
    messSwitcherWrap.classList.toggle("d-none", memberships.length < 2);
    messSwitcher.onchange = ()=>{
      const next = memberships.find(item => item.messId === messSwitcher.value);
      if(!next) return;
      sessionStorage.setItem("messId", next.messId);
      localStorage.setItem("messId", next.messId);
      sessionStorage.setItem("userRole", next.role);
      localStorage.setItem("userRole", next.role);
      const memberMode = next.role === "viewer" && typeof next.memberId === "string";
      sessionStorage.setItem("accountType", memberMode ? "mess_member" : "user");
      localStorage.setItem("accountType", memberMode ? "mess_member" : "user");
      if(memberMode){
        sessionStorage.setItem("memberId", next.memberId);
        localStorage.setItem("memberId", next.memberId);
      }else{
        sessionStorage.removeItem("memberId");
        localStorage.removeItem("memberId");
      }
      window.location.reload();
    };
  }
  const selectedMemberId = selected.memberId ||
    (profile.messId === selected.messId ? profile.memberId : null);
  if(selected.role !== "viewer" || typeof selectedMemberId !== "string" || !selected.invitationId){
    const nextProfile = { ...profile, ...selected, messId:selected.messId };
    updateStoredAccount(nextProfile, user);
    window.location.replace("../../dashboard.html");
    return;
  }
  const selectedProfile = {
    ...profile,
    ...selected,
    messId:selected.messId,
    memberId:selectedMemberId,
    invitationId:selected.invitationId,
    role:"viewer",
    accountType:"mess_member"
  };
  const profileAccess = resolveMemberDashboardAccess(user, selectedProfile, null);
  if(profileAccess === "other-account"){
    updateStoredAccount(selectedProfile, user);
    window.location.replace("../../dashboard.html");
    return;
  }
  if(profileAccess !== "membership-unavailable"){
    showAccessState(profileAccess, user);
    return;
  }

  const membershipSnapshot = await getDoc(tenantDoc(
    db,
    selected.messId,
    "members",
    selectedMemberId
  ));
  if(!isCurrentRequest(generation, user.uid)) return;
  if(!membershipSnapshot.exists()){
    showAccessState("membership-unavailable", user);
    return;
  }
  const membership = membershipSnapshot.data();
  const membershipAccess = resolveMemberDashboardAccess(user, selectedProfile, membership);
  if(membershipAccess !== "active"){
    showAccessState(membershipAccess, user);
    return;
  }

  let messName = "";
  try{
    const messSnapshot = await getDoc(doc(db, "messes", selected.messId));
    if(!isCurrentRequest(generation, user.uid)) return;
    if(messSnapshot.exists() && typeof messSnapshot.data().name === "string"){
      messName = messSnapshot.data().name;
    }
  }catch(error){
    console.warn("Member dashboard could not load the mess name:", error);
  }
  if(!isCurrentRequest(generation, user.uid)) return;
  updateStoredAccount(selectedProfile, user);
  renderDashboard(buildMemberDashboardModel(user, selectedProfile, membership, messName));
}

function attachAuthListener(){
unsubscribeAuth = onAuthStateChanged(auth, async(user)=>{
  const generation = ++authGeneration;
  if(!user){
    clearStoredAccount();
    window.location.replace("../../login.html");
    return;
  }

  const preferredMessId = sessionStorage.getItem("messId") || localStorage.getItem("messId");
  clearStoredAccount();
  if(preferredMessId){
    sessionStorage.setItem("messId", preferredMessId);
    localStorage.setItem("messId", preferredMessId);
  }
  try{
    await loadMemberDashboard(user, generation);
  }catch(error){
    if(!isCurrentRequest(generation, user.uid)){
      return;
    }
    console.error("Member dashboard load failed:", error);
    const message = error?.code === "permission-denied"
      ? "Membership details could not be verified. Contact your mess manager."
      : error?.code === "unavailable"
        ? "Membership details could not be loaded. Check your connection and try again."
        : "Membership details could not be loaded. Please try again.";
    showState("Membership Details Unavailable", message, "warning");
  }
});
}

logoutButton.addEventListener("click", async()=>{
  logoutButton.disabled = true;
  try{
    await signOut(auth);
    clearStoredAccount();
    window.location.replace("../../login.html");
  }catch(error){
    console.error("Member sign out failed:", error);
    if(typeof showToast === "function"){
      showToast(error.message || "Logout Failed", "error");
    }
    logoutButton.disabled = false;
  }
});

window.addEventListener("pagehide", ()=>{
  authGeneration++;
  unsubscribeAuth?.();
  unsubscribeAuth = null;
});

window.addEventListener("pageshow", ()=>{
  if(!unsubscribeAuth){
    attachAuthListener();
  }
});

attachAuthListener();
