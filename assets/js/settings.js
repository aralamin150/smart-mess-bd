import { auth, db } from "../../firebase/firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { currentMessId, collection, doc, getDoc, getDocs, serverTimestamp, setDoc } from "../../firebase/tenant-data.js";
import { canManageExpenses } from "./expense-helpers.mjs";
import { getCurrencyByCountry, SUPPORTED_CURRENCIES } from "./mess-config-helpers.mjs";

const form = document.getElementById("settingsForm");
const statusBox = document.getElementById("settingsStatus");
const saveButton = document.getElementById("saveSettingsButton");
const languageSelect = document.getElementById("languageSelect");
let loadedSettings = {};
const inputs = [
  "messName", "adminName", "contactNumber", "email", "address", "logo",
  "countryCode", "currency", "buaSalary", "bazaarAlertEnabled", "bazaarMonthlyLimit",
  "fundLowAlertEnabled", "fundLowBalanceLimit", "notifyBazarDuty", "notifyBazarExpense", "notifyFundAlerts", "notifyMealReminder", "notifyMonthlyClose", "notifySystem"
];

function showStatus(message, kind = "info"){
  statusBox.textContent = message;
  statusBox.className = `alert alert-${kind}`;
  statusBox.classList.remove("d-none");
}

function value(id){
  return document.getElementById(id).value.trim();
}

function nonNegativeAmount(id, label, { allowZero = true } = {}){
  const raw = value(id);
  if(!raw) return 0;
  const number = Number(raw);
  if(!Number.isFinite(number) || number < 0 || (!allowZero && number === 0)){
    throw new Error(`${label} must be ${allowZero ? "zero or more" : "greater than zero"}.`);
  }
  return Math.round(number * 100) / 100;
}

function applySettings(data = {}){
  document.getElementById("messName").value = data.messName || "";
  document.getElementById("adminName").value = data.adminName || "";
  document.getElementById("contactNumber").value = data.contactNumber || "";
  document.getElementById("email").value = data.email || "";
  document.getElementById("address").value = data.address || "";
  document.getElementById("logo").value = data.logo || "";
  document.getElementById("countryCode").value = data.countryCode || "BD";
  document.getElementById("currency").value = data.currencyCode || "BDT";
  languageSelect.value = data.language || localStorage.getItem("language") || "en";
  document.getElementById("buaSalary").value = data.buaSalary ?? 600;
  document.getElementById("bazaarAlertEnabled").checked = data.bazaarAlertEnabled === true;
  document.getElementById("bazaarMonthlyLimit").value = data.bazaarMonthlyLimit ?? 20000;
  document.getElementById("fundLowAlertEnabled").checked = data.fundLowAlertEnabled === true;
  document.getElementById("fundLowBalanceLimit").value = data.fundLowBalanceLimit ?? 1000;
  for(const id of ["notifyBazarDuty","notifyBazarExpense","notifyFundAlerts","notifyMealReminder","notifyMonthlyClose","notifySystem"]){ document.getElementById(id).checked = data[id] !== false; }
}

async function initialize(user){
  if(!user){
    window.location.href = "../../login.html";
    return;
  }
  const messId = currentMessId();
  const profileSnapshot = await getDoc(doc(db, "users", user.uid));
  if(!profileSnapshot.exists() || !canManageExpenses(profileSnapshot.data(), messId)){
    form.hidden = true;
    showStatus("Only an active mess manager or admin can change settings.", "danger");
    return;
  }
  const snapshot = await getDoc(doc(db, "settings", "mess_settings"));
  loadedSettings = snapshot.exists() ? snapshot.data() : {};
  applySettings(loadedSettings);
  inputs.forEach((id)=>{document.getElementById(id).disabled = false;});
}

onAuthStateChanged(auth, (user)=>{
  initialize(user).catch((error)=>{
    console.error("Settings could not be loaded:", error);
    inputs.forEach((id)=>{document.getElementById(id).disabled = true;});
    saveButton.disabled = true;
    showStatus(error.message || "Settings could not be loaded.", "danger");
  });
});

form.addEventListener("submit", async(event)=>{
  event.preventDefault();
  if(!form.reportValidity()) return;
  saveButton.disabled = true;
  try{
    const user = auth.currentUser;
    if(!user) throw new Error("Sign in again before saving settings.");
    const messId = currentMessId();
    const profileSnapshot = await getDoc(doc(db, "users", user.uid));
    if(!profileSnapshot.exists() || !canManageExpenses(profileSnapshot.data(), messId)){
      throw new Error("Only an active mess manager or admin can save settings.");
    }
    const bazaarAlertEnabled = document.getElementById("bazaarAlertEnabled").checked;
    const fundLowAlertEnabled = document.getElementById("fundLowAlertEnabled").checked;
    const bazaarMonthlyLimit = nonNegativeAmount(
      "bazaarMonthlyLimit", "Monthly bazaar limit", {allowZero:false}
    );
    const fundLowBalanceLimit = nonNegativeAmount(
      "fundLowBalanceLimit", "Fund balance threshold"
    );
    if(bazaarAlertEnabled && bazaarMonthlyLimit <= 0){
      throw new Error("Set a positive monthly bazaar limit before enabling its alert.");
    }
    const logo = value("logo");
    if(logo && new URL(logo).protocol !== "https:"){
      throw new Error("Use a secure HTTPS logo URL.");
    }
    const currency = SUPPORTED_CURRENCIES.find((item)=>item.code === value("currency"));
    const country = value("countryCode");
    if(!currency || currency.countryCode !== country){
      throw new Error("Country and currency must match.");
    }
    const previousCurrencyCode = loadedSettings.currencyCode || "BDT";
    const currencyChanged = previousCurrencyCode !== currency.code;
    if(currencyChanged){
      const ledgers = await Promise.all([
        getDocs(collection(db,"expenses")),
        getDocs(collection(db,"personalExpenses")),
        getDocs(collection(db,"deposits")),
        getDocs(collection(db,"fundTransactions")),
        getDocs(collection(db,"fundReconciliations"))
      ]);
      if(ledgers.some((snapshot)=>!snapshot.empty)){
        throw new Error("This mess already has financial history. Currency cannot be relabelled; start a separate mess for another currency until a safe currency-period migration is available.");
      }
    }
    const currencySettings = {
      countryCode:country,
      currencyCode:currency.code,
      currency:currency.symbol,
      currencyName:currency.name,
      language:languageSelect.value,
      currencyVersion:(Number.isSafeInteger(loadedSettings.currencyVersion) ? loadedSettings.currencyVersion : 1)
        + (currencyChanged ? 1 : 0),
      ...(currencyChanged ? {currencyEffectiveAt:serverTimestamp()} : {})
    };
    const settings = {
      messName:value("messName"),
      adminName:value("adminName"),
      contactNumber:value("contactNumber"),
      email:value("email"),
      address:value("address"),
      logo,
      ...currencySettings,
      buaSalary:nonNegativeAmount("buaSalary", "Monthly cook salary"),
      bazaarAlertEnabled,
      bazaarMonthlyLimit,
      fundLowAlertEnabled,
      fundLowBalanceLimit,
      notifyBazarDuty:document.getElementById("notifyBazarDuty").checked,
      notifyBazarExpense:document.getElementById("notifyBazarExpense").checked,
      notifyFundAlerts:document.getElementById("notifyFundAlerts").checked,
      notifyMealReminder:document.getElementById("notifyMealReminder").checked,
      notifyMonthlyClose:document.getElementById("notifyMonthlyClose").checked,
      notifySystem:document.getElementById("notifySystem").checked,
      updatedBy:user.uid,
      updatedAt:serverTimestamp()
    };
    await setDoc(doc(db, "settings", "mess_settings"), settings, {merge:true});
    loadedSettings = {...loadedSettings,...settings};
    localStorage.setItem("language", settings.language);
    window.dispatchEvent(new CustomEvent("mess-currency-changed",{detail:{
      currency:settings.currency,currencyCode:settings.currencyCode,
      currencyVersion:settings.currencyVersion,language:settings.language
    }}));
    showStatus("Settings saved. No existing financial entries were converted or relabelled.", "success");
    window.setTimeout(()=>window.location.reload(),900);
  }catch(error){
    console.error("Settings save failed:", error);
    showStatus(error.message || "Settings could not be saved.", "danger");
  }finally{
    saveButton.disabled = false;
  }
});

if(languageSelect){
  languageSelect.value = localStorage.getItem("language") || "en";
  document.getElementById("countryCode").addEventListener("change", ()=>{
    const currency = getCurrencyByCountry(value("countryCode"));
    if(currency) document.getElementById("currency").value = currency.code;
  });
  document.getElementById("currency").addEventListener("change", ()=>{
    const currency = SUPPORTED_CURRENCIES.find((item)=>item.code === value("currency"));
    if(currency) document.getElementById("countryCode").value = currency.countryCode;
  });
}
