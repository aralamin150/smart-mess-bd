const loginForm = document.getElementById("loginForm");
const emailInput = document.getElementById("username");
const passwordInput = document.getElementById("password");
const submitButton = loginForm.querySelector('button[type="submit"]');
const buttonLabel = document.getElementById("loginButtonLabel");
const pendingLabel = document.getElementById("loginPendingLabel");
const loginFeedback = document.getElementById("loginFeedback");

function withStartupTimeout(promise, stage, timeoutMs = 15000){
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject)=>{
      timer = window.setTimeout(()=>{
        const error = new Error(`${stage} timed out`);
        error.code = "smart-mess/startup-timeout";
        reject(error);
      }, timeoutMs);
    })
  ]).finally(()=>window.clearTimeout(timer));
}

function showLoginFeedback(message){
  loginFeedback.textContent = message;
  loginFeedback.hidden = !message;
}

function setLoginPending(pending){
  submitButton.disabled = pending;
  submitButton.setAttribute("aria-busy", String(pending));
  buttonLabel.hidden = pending;
  pendingLabel.hidden = !pending;
}

function getSignInFeedback(code){
  switch(code){
    case "auth/network-request-failed":
      return navigator.onLine === false
        ? "ব্রাউজার অফলাইনে আছে। সংযোগ চালু করে আবার চেষ্টা করুন।"
        : "এই ব্রাউজার থেকে Firebase লগইন সেবায় পৌঁছানো যায়নি। আবার চেষ্টা করুন বা অ্যাডমিনকে জানান।";
    case "auth/unauthorized-domain":
    case "auth/app-not-authorized":
      return "এই ওয়েব ঠিকানা থেকে লগইনের অনুমতি নেই। Smart Mess BD-এর অনুমোদিত ঠিকানা ব্যবহার করুন।";
    case "auth/invalid-api-key":
    case "auth/operation-not-allowed":
      return "লগইন সেবার কনফিগারেশনে সমস্যা হয়েছে। অ্যাডমিনের সঙ্গে যোগাযোগ করুন।";
    case "auth/web-storage-unsupported":
      return "এই ব্রাউজারে লগইন সংরক্ষণ করা যাচ্ছে না। সাইটের স্টোরেজ অনুমতি পরীক্ষা করুন।";
    case "auth/too-many-requests":
      return "অনেকবার লগইনের চেষ্টা হয়েছে। কিছুক্ষণ পরে আবার চেষ্টা করুন।";
    case "auth/user-disabled":
      return "অ্যাকাউন্টটি নিষ্ক্রিয়। অ্যাডমিনের সঙ্গে যোগাযোগ করুন।";
    case "auth/invalid-credential":
    case "auth/invalid-login-credentials":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "ইমেইল বা পাসওয়ার্ড সঠিক নয়। আবার চেষ্টা করুন। পুরোনো ইউজারনেম অ্যাকাউন্ট হলে অ্যাডমিনের সঙ্গে যোগাযোগ করুন।";
    case "auth/invalid-email":
      return "সঠিক ইমেইল ঠিকানা লিখুন।";
    default:
      return "লগইন করা যায়নি। আবার চেষ্টা করুন বা অ্যাডমিনের সঙ্গে যোগাযোগ করুন।";
  }
}

loginForm.addEventListener("invalid", (event)=>{
  event.preventDefault();
  const input = loginForm.querySelector(":invalid");
  if(submitButton.disabled || event.target !== input){
    return;
  }
  const message = input === passwordInput
    ? "পাসওয়ার্ড লিখুন।"
    : input.validity.valueMissing
      ? "ইমেইল ঠিকানা লিখুন।"
      : "সঠিক ইমেইল ঠিকানা লিখুন।";
  showLoginFeedback(message);
  input.focus();
}, true);

loginForm.addEventListener("submit", async(event)=>{
  event.preventDefault();
  if(submitButton.disabled){
    return;
  }

  const email = emailInput.value;
  const password = passwordInput.value;
  const rememberMe = document.getElementById("rememberMe").checked;

  setLoginPending(true);
  showLoginFeedback("");

  let stage = "Firebase initialization";
  let failureMessage = "লগইন সেবা লোড করা যায়নি। পেজটি আবার খুলুন বা অ্যাডমিনকে জানান।";
  let clearSignIn;
  let redirecting = false;
  try{
    const [
      { db, auth },
      { sendEmailVerification, signInWithEmailAndPassword, signOut },
      { loadOrLinkProfile }
    ] = await withStartupTimeout(Promise.all([
      import("../../firebase/firebase-config.js"),
      import("https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js"),
      import("./legacy-account-link.js")
    ]), "Firebase modules");

    stage = "Firebase sign-in";
    const credential = await withStartupTimeout(signInWithEmailAndPassword(auth, email, password), "Firebase sign-in", 20000);
    clearSignIn = ()=>signOut(auth);

    if(!credential.user.emailVerified){
      stage = "Email verification";
      failureMessage = "ইমেইল যাচাই করা হয়নি। যাচাইকরণ ইমেইল পাঠাতে সমস্যা হয়েছে। পরে আবার চেষ্টা করুন।";
      await sendEmailVerification(credential.user);
      failureMessage = "ইমেইল যাচাই করা হয়নি। ইনবক্সে পাঠানো লিংক দিয়ে ইমেইল যাচাই করুন।";
      await clearSignIn();
      showLoginFeedback(failureMessage);
      return;
    }

    stage = "Account profile";
    failureMessage = "অ্যাকাউন্টের প্রোফাইল চালু করা যায়নি। পুরোনো অ্যাকাউন্ট হলে ইমেইল ও ইউজারনেম যাচাইয়ের জন্য অ্যাডমিনের সঙ্গে যোগাযোগ করুন।";
    const profile = await withStartupTimeout(loadOrLinkProfile(db, credential.user), "Account profile", 15000);
    if(!profile){
      let pendingRegistration = null;
      try{
        pendingRegistration = JSON.parse(localStorage.getItem("smartMessPendingRegistration") || "null");
      }catch{
        pendingRegistration = null;
      }
      if(
        pendingRegistration &&
        typeof pendingRegistration.email === "string" &&
        pendingRegistration.email.trim().toLowerCase() === credential.user.email?.trim().toLowerCase()
      ){
        failureMessage = "ইমেইল যাচাই সম্পন্ন হয়েছে। মেস তৈরির তথ্য শেষ করতে নিবন্ধন ফর্মে নেওয়া হচ্ছে।";
        await clearSignIn();
        window.location.replace("mess-register.html?resume=1");
        redirecting = true;
        return;
      }
      failureMessage = "ইমেইল যাচাই হয়েছে, কিন্তু মেস তৈরির ধাপ অসম্পূর্ণ। Create Mess Account-এ গিয়ে একই ইমেইল ও পাসওয়ার্ড দিয়ে মেসের তথ্য পূরণ করে নিবন্ধন শেষ করুন।";
      throw new Error("No approved account profile.");
    }

    if(profile.email !== credential.user.email){
      failureMessage = "প্রোফাইলের ইমেইল লগইন অ্যাকাউন্টের সঙ্গে মেলে না। অ্যাডমিনের সঙ্গে যোগাযোগ করুন।";
      throw new Error("Account profile does not match the signed-in account.");
    }

    if(profile.status === "disabled"){
      if(profile.accountType === "mess_member"){
        window.location.href = "pages/members/dashboard.html";
        redirecting = true;
        return;
      }
      failureMessage = "অ্যাকাউন্টটি নিষ্ক্রিয়। অ্যাডমিনের সঙ্গে যোগাযোগ করুন।";
      await clearSignIn();
      showLoginFeedback(failureMessage);
      return;
    }

    if(!profile.messId){
      failureMessage = "অ্যাকাউন্টটি কোনো মেসের সঙ্গে যুক্ত নয়। অ্যাডমিনের সঙ্গে যোগাযোগ করুন।";
      throw new Error("Account is not linked to a mess.");
    }

    stage = "Browser session";
    failureMessage = "লগইনের তথ্য ব্রাউজারে সংরক্ষণ করা যায়নি। ব্রাউজারের সেটিংস পরীক্ষা করুন।";
    sessionStorage.setItem("userRole", profile.role);
    sessionStorage.setItem("userStatus", profile.status || "active");
    sessionStorage.setItem("username", profile.username || email);
    sessionStorage.setItem("messId", profile.messId);
    sessionStorage.setItem("accountType", profile.accountType || "user");
    if(profile.memberId){
      sessionStorage.setItem("memberId", profile.memberId);
    }
    localStorage.setItem("userRole", profile.role);
    localStorage.setItem("userStatus", profile.status || "active");
    localStorage.setItem("username", profile.username || email);
    localStorage.setItem("messId", profile.messId);
    localStorage.setItem("accountType", profile.accountType || "user");
    if(profile.memberId){
      localStorage.setItem("memberId", profile.memberId);
    }
    localStorage.setItem("loginTime", new Date().toLocaleString());

    if(rememberMe){
      localStorage.setItem("rememberUser", email);
    }else{
      localStorage.removeItem("rememberUser");
    }

    window.showToast?.("Login Successful");
    setTimeout(()=>{
      window.location.href = profile.accountType === "mess_member"
        ? "pages/members/dashboard.html"
        : "dashboard.html";
    }, 800);
    redirecting = true;
  }catch(error){
    console.warn("Login failed", { stage, code: error?.code || error?.name || "unknown" });
    showLoginFeedback(stage === "Firebase sign-in"
      ? getSignInFeedback(error?.code)
      : failureMessage);
    // Cleanup must never keep the login button disabled after a timeout.
    try{
      const cleanup = clearSignIn?.();
      if(cleanup) void cleanup.catch(()=>{});
    }catch{
      // Keep the login failure visible if Firebase cannot sign out.
    }
  }finally{
    if(!redirecting){
      setLoginPending(false);
    }
  }
});

try{
  const rememberedUser = localStorage.getItem("rememberUser");
  if(rememberedUser){
    emailInput.defaultValue = rememberedUser;
  }
}catch{
  // Leave the form available when the browser blocks the remembered email.
}
