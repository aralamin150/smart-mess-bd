import { app } from "../../firebase/firebase-config.js";
import { getCurrencyByCountry } from "./mess-config-helpers.mjs";
import { managerRegistrationError, managerRegistrationMessage, registerMessManager } from "./manager-registration.js";
import {
  getAuth,
  signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getApps,
  initializeApp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const registrationApp = getApps().find(
  (firebaseApp)=>firebaseApp.name === "mess-registration"
) || initializeApp(app.options, "mess-registration");
const registrationAuth = getAuth(registrationApp);
const registrationDb = getFirestore(registrationApp);
const registerForm = document.getElementById("messRegisterForm");
const pendingRegistrationKey = "smartMessPendingRegistration";
try{
  const pending = JSON.parse(localStorage.getItem(pendingRegistrationKey) || "null");
  if(pending && typeof pending === "object"){
    for(const [id,key] of [["managerName","managerName"],["messName","messName"],["email","email"],["messCountry","countryCode"],["messCurrency","currencyCode"],["messLanguage","language"]]){
      const field = document.getElementById(id);
      if(field && typeof pending[key] === "string" && !field.value) field.value = pending[key];
    }
  }
}catch{
  // The registration form remains usable when browser storage is unavailable.
}
if(new URLSearchParams(window.location.search).get("resume") === "1"){
  showToast("ইমেইল যাচাই সম্পন্ন। একই তথ্য দিয়ে মেস নিবন্ধন শেষ করুন।", "success");
}
const countrySelect = document.getElementById("messCountry");
const currencySelect = document.getElementById("messCurrency");
countrySelect.addEventListener("change", ()=>{
  const currency = getCurrencyByCountry(countrySelect.value);
  if(currency) currencySelect.value = currency.code;
});
currencySelect.addEventListener("change", ()=>{
  const selected = Array.from(currencySelect.options).find((option)=>option.value === currencySelect.value);
  const countryForCurrency = {
    BDT:"BD",INR:"IN",USD:"US",GBP:"GB",AED:"AE",SAR:"SA",QAR:"QA",
    KWD:"KW",OMR:"OM",BHD:"BH",MYR:"MY",SGD:"SG",CAD:"CA",AUD:"AU",
    EUR:"EU",JPY:"JP",KRW:"KR",TRY:"TR",PKR:"PK",NPR:"NP",LKR:"LK",ZAR:"ZA"
  }[selected?.value];
  if(countryForCurrency) countrySelect.value = countryForCurrency;
});

registerForm.addEventListener("submit", async(event)=>{
  event.preventDefault();

  const username = document.getElementById("managerName").value.trim();
  const messName = document.getElementById("messName").value.trim();
  const email = document.getElementById("email").value.trim().toLowerCase();
  const password = document.getElementById("password").value;
  const confirmPassword = document.getElementById("confirmPassword").value;

  if(!username || !messName || !email || !password){
    showToast("Please Fill All Fields", "error");
    return;
  }

  if(password.length < 6){
    showToast("Password must contain at least 6 characters", "error");
    return;
  }

  if(password !== confirmPassword){
    showToast("Passwords do not match", "error");
    return;
  }

  try{
    localStorage.setItem(pendingRegistrationKey, JSON.stringify({
      managerName: username,
      messName,
      email,
      countryCode: countrySelect.value,
      currencyCode: currencySelect.value,
      language: document.getElementById("messLanguage").value
    }));
  }catch{
    // Registration can continue without a local draft.
  }

  const submitButton = registerForm.querySelector('button[type="submit"]');
  if(submitButton.disabled){
    return;
  }
  submitButton.disabled = true;

  let result;
  try{
    result = await registerMessManager(registrationAuth, registrationDb, {
      email, password, managerName: username, messName,
      countryCode:countrySelect.value,
      currencyCode:currencySelect.value,
      language:document.getElementById("messLanguage").value
    });
  }catch(error){
    showToast(managerRegistrationError(error), "error");
  }

  try{
    await signOut(registrationAuth);
  }catch{
    showToast("নিবন্ধন সেশন বন্ধ করা যায়নি। পেজটি আবার খুলুন।", "error");
    submitButton.disabled = false;
    return;
  }

  if(!result){
    submitButton.disabled = false;
    return;
  }
  if(result.user?.emailVerified && result.recordPlan){
    localStorage.removeItem(pendingRegistrationKey);
  }
  localStorage.setItem("language", document.getElementById("messLanguage").value);
  showToast(managerRegistrationMessage(result), result.verificationError ? "error" : "success");
  setTimeout(()=>{
    window.location.href = "login.html";
  }, 1800);
});
