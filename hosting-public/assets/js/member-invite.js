import { auth, db } from "../../firebase/firebase-config.js";
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  doc,
  getDoc,
  runTransaction,
  serverTimestamp,
  tenantDoc
} from "../../firebase/tenant-data.js";
import {
  assertInvitationCanBeAccepted,
  normalizeInvitationEmail
} from "./member-invitation-helpers.mjs";

const parameters = new URLSearchParams(window.location.search);
const messId = parameters.get("messId") || "";
const invitationId = parameters.get("invitationId") || "";
let invitedEmail = "";
let currentMode = "signup";
let invitationData = null;

const inviteState = document.getElementById("inviteState");
const invitationSummary = document.getElementById("invitationSummary");
const signInForm = document.getElementById("memberSignInForm");
const signUpForm = document.getElementById("memberSignUpForm");
const verificationPanel = document.getElementById("verificationPanel");
const acceptButton = document.getElementById("acceptInvitation");
const signOutButton = document.getElementById("signOutOtherAccount");
const toggleAuthMode = document.getElementById("toggleAuthMode");

function showMessage(message, type = "error"){
  if(typeof showToast === "function"){
    showToast(message, type);
  }else{
    console.error(message);
  }
}

function userFacingError(error){
  const messages = {
    "auth/operation-not-allowed": "Firebase Email/Password sign-in is unavailable.",
    "auth/email-already-in-use": "This email already has an account. Sign in instead.",
    "auth/invalid-email": "Invalid email address",
    "auth/weak-password": "Password must contain at least 6 characters",
    "auth/invalid-credential": "Authentication failed. Check the email and password, then try again.",
    "auth/wrong-password": "Authentication failed. Check the email and password, then try again.",
    "auth/user-not-found": "Authentication failed. Check the email and password, then try again.",
    "auth/too-many-requests": "Too many attempts. Try again later.",
    "auth/network-request-failed": "Network unavailable. Check your connection and try again.",
    "auth/unauthorized-continue-uri": "Verification redirect domain is not authorized in Firebase.",
    "auth/invalid-continue-uri": "Verification redirect domain is not authorized in Firebase."
  };
  return messages[error?.code] || error?.message || "Invitation operation failed.";
}

function setState(message, type = "info"){
  inviteState.textContent = message;
  inviteState.className = `alert alert-${type}`;
}

function updateMode(){
  signInForm.classList.toggle("d-none", currentMode !== "signin");
  signUpForm.classList.toggle("d-none", currentMode !== "signup");
  toggleAuthMode.textContent = currentMode === "signup"
    ? "Already have an account? Sign In"
    : "Need an account? Create One";
}

function showSignedOutState(){
  verificationPanel.classList.add("d-none");
  signOutButton.classList.add("d-none");
  toggleAuthMode.classList.remove("d-none");
  signInForm.classList.remove("d-none");
  updateMode();
  setState("Sign in or create an account using the invited email.", "info");
}

function invitationReference(){
  return tenantDoc(db, messId, "invitations", invitedEmail);
}

async function loadCurrentInvitation(user){
  if(!user){
    showSignedOutState();
    return;
  }

  const signedInEmail = normalizeInvitationEmail(user.email || "");
  if(signedInEmail !== invitedEmail){
    signInForm.classList.add("d-none");
    signUpForm.classList.add("d-none");
    verificationPanel.classList.add("d-none");
    toggleAuthMode.classList.add("d-none");
    signOutButton.classList.remove("d-none");
    setState("Signed-in email does not match the invitation.", "danger");
    return;
  }

  const invitationSnapshot = await getDoc(invitationReference());
  if(!invitationSnapshot.exists()){
    throw new Error("Invitation not found.");
  }

  invitationData = invitationSnapshot.data();
  if(
    invitationData.invitationId !== invitationId ||
    invitationData.messId !== messId ||
    invitationData.email !== invitedEmail
  ){
    throw new Error("Invitation link is invalid or has been replaced.");
  }
  if(invitationData.status !== "pending"){
    throw new Error("Invitation is no longer pending");
  }

  if(!invitationData.memberId || !invitationData.invitationId){
    throw new Error("Invitation data is incomplete");
  }
  signInForm.classList.add("d-none");
  signUpForm.classList.add("d-none");
  signOutButton.classList.add("d-none");
  toggleAuthMode.classList.add("d-none");
  verificationPanel.classList.remove("d-none");

  if(user.emailVerified){
    assertInvitationCanBeAccepted(invitationData, user, messId);
    setState("Email verified. You can accept the invitation.", "success");
    acceptButton.disabled = false;
  }else{
    setState("Verify your email before accepting this invitation.", "warning");
    acceptButton.disabled = true;
  }
}

async function sendVerification(user){
  const continueUrl = new URL(window.location.href);
  await sendEmailVerification(user, {
    url: continueUrl.href,
    handleCodeInApp: false
  });
  showMessage("Verification email sent. Check your inbox.", "success");
}

signUpForm.addEventListener("submit", async(event)=>{
  event.preventDefault();
  try{
    if(auth.currentUser){
      throw new Error("Sign out of the other account before creating the invited account.");
    }

    const email = normalizeInvitationEmail(
      document.getElementById("signUpEmail").value
    );
    if(email !== invitedEmail){
      throw new Error("Signed-in email does not match the invitation");
    }

    const password = document.getElementById("memberPassword").value;
    if(password.length < 6){
      throw new Error("Password must contain at least 6 characters");
    }

    const { user } = await createUserWithEmailAndPassword(auth, email, password);
    await loadCurrentInvitation(user);
    await sendVerification(user);
  }catch(error){
    console.error("Invited member account creation failed:", error);
    showMessage(userFacingError(error));
  }
});

signInForm.addEventListener("submit", async(event)=>{
  event.preventDefault();
  try{
    if(auth.currentUser){
      throw new Error("Sign out of the other account before signing in.");
    }

    const email = normalizeInvitationEmail(
      document.getElementById("signInEmail").value
    );
    if(email !== invitedEmail){
      throw new Error("Signed-in email does not match the invitation");
    }

    const password = document.getElementById("signInPassword").value;
    const credential = await signInWithEmailAndPassword(auth, email, password);
    await loadCurrentInvitation(credential.user);
  }catch(error){
    console.error("Invited member sign-in failed:", error);
    showMessage(userFacingError(error));
  }
});

document.getElementById("resendVerification").addEventListener("click", async()=>{
  try{
    const user = auth.currentUser;
    if(!user || normalizeInvitationEmail(user.email || "") !== invitedEmail){
      throw new Error("Sign in with the invited email first.");
    }
    await sendVerification(user);
  }catch(error){
    console.error("Verification email send failed:", error);
    showMessage(userFacingError(error));
  }
});

document.getElementById("refreshVerification").addEventListener("click", async()=>{
  try{
    const user = auth.currentUser;
    if(!user){
      throw new Error("Sign in with the invited email first.");
    }
    await reload(user);
    await user.getIdToken(true);
    await loadCurrentInvitation(user);
  }catch(error){
    console.error("Email verification refresh failed:", error);
    showMessage(userFacingError(error));
  }
});

acceptButton.addEventListener("click", async()=>{
  acceptButton.disabled = true;
  try{
    const user = auth.currentUser;
    if(!user){
      throw new Error("Sign in with the invited email first.");
    }
    await reload(user);
    await user.getIdToken(true);
    assertInvitationCanBeAccepted(invitationData, user, messId);

    const userProfileRef = doc(db, "users", user.uid);
    const invitationRef = invitationReference();
    const memberRef = tenantDoc(db, messId, "members", invitationData.memberId);
    const auditRef = tenantDoc(
      db,
      messId,
      "membershipAudit",
      crypto.randomUUID()
    );

    await runTransaction(db, async(transaction)=>{
      const [profileSnapshot, liveInvitation, memberSnapshot] = await Promise.all([
        transaction.get(userProfileRef),
        transaction.get(invitationRef),
        transaction.get(memberRef)
      ]);

      if(profileSnapshot.exists()){
        // Profile already exists - this is not a failure; the user's account
        // was already created/linked. Show message and redirect to login
 // instead of deleting Auth account
        throw new Error("An account profile already exists. Sign in instead of accepting again.");
      }

      const currentInvitation = liveInvitation.data();
      assertInvitationCanBeAccepted(currentInvitation, user, messId);
      if(currentInvitation.invitationId !== invitationId){
        throw new Error("Invitation link is invalid or has been replaced.");
      }
      if(!memberSnapshot.exists()){
        throw new Error("Invited member record not found.");
      }

      const member = memberSnapshot.data();
      if(
        member.status !== "Active" ||
        member.accessStatus !== "pending" ||
        member.invitationId !== invitationId ||
        member.invitationEmail !== invitedEmail ||
        member.authUid
      ){
        throw new Error("Membership is no longer eligible for acceptance.");
      }

      transaction.update(invitationRef, {
        status: "accepted",
        acceptedUid: user.uid,
        acceptedAt: serverTimestamp()
      });
      transaction.update(memberRef, {
        authUid: user.uid,
        accessStatus: "active",
        acceptedAt: serverTimestamp()
      });
      transaction.set(userProfileRef, {
        username: member.name,
        email: invitedEmail,
        role: "viewer",
        accountType: "mess_member",
        messId,
        memberId: invitationData.memberId,
        invitationId,
        invitationEmail: invitedEmail,
        status: "active",
        createdAt: serverTimestamp()
      });
      transaction.set(auditRef, {
        messId,
        actorUid: user.uid,
        actorRole: "viewer",
        targetMemberId: invitationData.memberId,
        targetUid: user.uid,
        targetInvitationId: invitationId,
        action: "invitation_accepted",
        beforeStatus: "pending",
        afterStatus: "active",
        createdAt: serverTimestamp()
      });
    });

    sessionStorage.setItem("userRole", "viewer");
    sessionStorage.setItem("userStatus", "active");
    sessionStorage.setItem("username", invitationData.memberName || invitedEmail);
    sessionStorage.setItem("messId", messId);
    sessionStorage.setItem("accountType", "mess_member");
    sessionStorage.setItem("memberId", invitationData.memberId);
    localStorage.setItem("userRole", "viewer");
    localStorage.setItem("userStatus", "active");
    localStorage.setItem("username", invitationData.memberName || invitedEmail);
    localStorage.setItem("messId", messId);
    localStorage.setItem("accountType", "mess_member");
    localStorage.setItem("memberId", invitationData.memberId);
    localStorage.setItem("loginTime", new Date().toLocaleString());
    showMessage("Invitation Accepted", "success");
    window.location.href = "pages/members/dashboard.html";
  }catch(error){
    console.error("Invitation acceptance failed:", error);
    // If profile already exists, don't delete Auth account - just show message
    if(error.message.includes("already exists") || error.message.includes("Sign in instead")){
      showMessage(error.message, "info");
    }else{
      showMessage(userFacingError(error));
    }
    acceptButton.disabled = false;
  }
});

toggleAuthMode.addEventListener("click", ()=>{
  currentMode = currentMode === "signup" ? "signin" : "signup";
  updateMode();
});

signOutButton.addEventListener("click", async()=>{
  try{
    await signOut(auth);
  }catch(error){
    console.error("Could not sign out the other account:", error);
    showMessage(userFacingError(error));
  }
});

let validInvitationUrl = false;
try{
  if(!messId || !invitationId){
    throw new Error("Invitation link is incomplete.");
  }
  invitedEmail = normalizeInvitationEmail(parameters.get("email") || "");
  document.getElementById("signInEmail").value = invitedEmail;
  document.getElementById("signUpEmail").value = invitedEmail;
  invitationSummary.textContent =
    "Verify the email invited by your mess manager to continue.";
  updateMode();
  validInvitationUrl = true;
}catch(error){
  console.error("Invalid invitation URL:", error);
  setState(error.message || "Invitation link is invalid.", "danger");
  signInForm.classList.add("d-none");
  signUpForm.classList.add("d-none");
}

if(validInvitationUrl){
  onAuthStateChanged(auth, (user)=>{
    loadCurrentInvitation(user).catch((error)=>{
      console.error("Invitation load failed:", error);
      signInForm.classList.add("d-none");
      signUpForm.classList.add("d-none");
      verificationPanel.classList.add("d-none");
      setState(error.message || "Invitation Load Failed", "danger");
    });
  });
}
