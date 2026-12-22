import { auth, app, db, functionsRegion } from "../../firebase/firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-functions.js";
import { collection, doc, getDoc, getDocs, currentMessId } from "../../firebase/tenant-data.js";
import { SUPPORTED_CURRENCIES } from "./mess-config-helpers.mjs";

const functions = getFunctions(app, functionsRegion);
const openPeriod = httpsCallable(functions, "openCurrencyPeriod");
const closePeriod = httpsCallable(functions, "closeCurrencyPeriod");
const reopenPeriod = httpsCallable(functions, "reopenCurrencyPeriod");
const status = document.getElementById("currencyPeriodStatus");
const activeLabel = document.getElementById("activeCurrencyPeriodLabel");
const history = document.getElementById("currencyPeriodHistory");
const message = document.getElementById("currencyPeriodMessage");
const startDate = document.getElementById("currencyPeriodStartDate");
const openButton = document.getElementById("openCurrencyPeriod");
const closeButton = document.getElementById("closeCurrencyPeriod");
const currencySelect = document.getElementById("currency");
let busy = false;

function tell(text, danger=false){
  message.textContent = text;
  message.className = danger ? "small mt-2 text-danger" : "small mt-2 text-success";
}
function escapeText(value){
  return String(value ?? "").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;");
}
function dateToday(){
  return new Date().toISOString().slice(0,10);
}
function setBusy(value){
  busy=value;
  openButton.disabled=value;
  closeButton.disabled=value || !activePeriodId;
}
let activePeriodId=null;

async function loadPeriods(){
  const messId=currentMessId();
  const [settingsSnap,periodSnap,auditSnap]=await Promise.all([
    getDoc(doc(db,"settings","mess_settings")),
    getDocs(collection(db,"currencyPeriods")),
    getDocs(collection(db,"currencyPeriodAudit"))
  ]);
  const settings=settingsSnap.exists()?settingsSnap.data():{};
  activePeriodId=settings.activeCurrencyPeriodId || null;
  const periods=periodSnap.docs.map(item=>({id:item.id,...item.data()}))
    .sort((a,b)=>String(b.startDate||"").localeCompare(String(a.startDate||"")));
  const active=periods.find(item=>item.id===activePeriodId && item.status==="open");
  status.textContent=active?"Active currency period":"No active currency period";
  status.className=active?"badge text-bg-success":"badge text-bg-warning";
  activeLabel.textContent=active
    ? `${active.currencyCode} (${active.currencySymbol}) · starts ${active.startDate}`
    : "Open an initial period before recording new financial entries.";
  closeButton.disabled=busy || !active;
  history.replaceChildren();
  if(!periods.length){history.textContent="No currency period history yet.";return;}
  const table=document.createElement("table");
  table.className="table table-sm align-middle";
  table.innerHTML="<thead><tr><th>Period</th><th>Currency</th><th>Start</th><th>End</th><th>Status</th><th>Action</th></tr></thead>";
  const body=document.createElement("tbody");
  for(const period of periods){
    const tr=document.createElement("tr");
    const values=[period.id,period.currencyCode,period.startDate,period.endDate||"—",period.status];
    for(const value of values){const td=document.createElement("td");td.textContent=String(value??"—");tr.appendChild(td);}
    const action=document.createElement("td");
    if(period.status==="closed"){
      const button=document.createElement("button");
      button.type="button";button.className="btn btn-sm btn-outline-warning";button.textContent="Reopen";
      button.addEventListener("click",()=>handleReopen(period.id));
      action.appendChild(button);
    }else action.textContent="Current";
    tr.appendChild(action);body.appendChild(tr);
  }

  table.appendChild(body);history.appendChild(table);
  const auditTitle=document.createElement("h3");
  auditTitle.className="h6 mt-3";
  auditTitle.textContent="Currency Period Audit History";
  history.appendChild(auditTitle);
  const events=auditSnap.docs.map(item=>({id:item.id,...item.data()}))
    .sort((a,b)=>(b.createdAt?.seconds||0)-(a.createdAt?.seconds||0));
  if(!events.length){const empty=document.createElement("p");empty.className="small text-muted";empty.textContent="No audit events yet.";history.appendChild(empty);}
  else{
    const auditTable=document.createElement("table");
    auditTable.className="table table-sm";
    auditTable.innerHTML="<thead><tr><th>Action</th><th>Period</th><th>Reason</th><th>Actor</th><th>Time</th></tr></thead>";
    const auditBody=document.createElement("tbody");
    for(const event of events){
      const tr=document.createElement("tr");
      for(const value of [event.action,event.periodId,event.reason,event.actorUid,event.createdAt?.toDate?.()?.toLocaleString?.()||"—"]){
        const td=document.createElement("td");td.textContent=String(value??"—");tr.appendChild(td);
      }
      auditBody.appendChild(tr);
    }
    auditTable.appendChild(auditBody);history.appendChild(auditTable);
  }
}

async function initialize(user){
  if(!user){status.textContent="Sign in required";openButton.disabled=true;return;}
  const messId=currentMessId();
  const [profile, tokenResult] = await Promise.all([
    getDoc(doc(db,"users",user.uid)),
    user.getIdTokenResult(true)
  ]);
  const actorProfile = profile.exists() ? profile.data() : null;
  const globalAdmin = tokenResult.claims.globalAdmin === true;
  if(!actorProfile || (!globalAdmin && (actorProfile.messId !== messId || actorProfile.role !== "admin")) ||
    !["active","Active",undefined].includes(actorProfile.status)){
    openButton.disabled=true;closeButton.disabled=true;
    tell("Only an active Mess Admin or verified Global Admin can manage currency periods.",true);return;
  }
  startDate.value=dateToday();
  await loadPeriods();
}
async function handleOpen(){
  if(busy)return;
  try{
    const code=currencySelect.value;
    const currency=SUPPORTED_CURRENCIES.find(item=>item.code===code);
    if(!currency)throw new Error("Select a supported currency.");
    const date=startDate.value;
    if(!date)throw new Error("Select the period start date.");
    if(!confirm(`Open a new ${currency.code} currency period from ${date}? Previous financial records will not be converted.`))return;
    setBusy(true);
    const result=await openPeriod({messId:currentMessId(),currencyCode:currency.code,currencySymbol:currency.symbol,countryCode:currency.countryCode,startDate:date,reason:"Currency period opened from Mess Settings"});
    tell(`Currency period ${result.data.periodId} opened.`);
    await loadPeriods();
    window.dispatchEvent(new CustomEvent("mess-currency-changed",{detail:{currency:currency.symbol,currencyCode:currency.code}}));
  }catch(error){tell(error.message||"Could not open currency period.",true);}
  finally{setBusy(false);await loadPeriods().catch(()=>{});}
}
async function handleClose(){
  if(busy || !activePeriodId)return;
  const why=prompt("Closing reason (minimum 8 characters):");
  if(why===null)return;
  try{
    setBusy(true);
    await closePeriod({messId:currentMessId(),periodId:activePeriodId,reason:why,endDate:dateToday()});
    tell("Currency period closed. New financial entries are blocked until another period is opened.");
    await loadPeriods();
  }catch(error){tell(error.message||"Could not close currency period.",true);}
  finally{setBusy(false);await loadPeriods().catch(()=>{});}
}
async function handleReopen(periodId){
  if(busy)return;
  const why=prompt("Reopen reason (minimum 8 characters):");
  if(why===null)return;
  try{
    setBusy(true);
    await reopenPeriod({messId:currentMessId(),periodId,reason:why});
    tell("Currency period reopened.");
    await loadPeriods();
  }catch(error){tell(error.message||"Could not reopen currency period.",true);}
  finally{setBusy(false);await loadPeriods().catch(()=>{});}
}
openButton.addEventListener("click",handleOpen);
closeButton.addEventListener("click",handleClose);
onAuthStateChanged(auth,user=>initialize(user).catch(error=>tell(error.message||"Could not load currency periods.",true)));
