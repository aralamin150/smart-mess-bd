// =====================================
// Smart Mess BD ERP
// Dashboard Enterprise v5.0
// =====================================

import {
db,
auth
}
from '../../firebase/firebase-config.js';

import {
collection,
getDocs,
doc,
getDoc
}
from "../../firebase/tenant-data.js";

import {
signOut,
onAuthStateChanged
}
from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  calculateMonthlyMealSummary,
  currentMonthKey,
  formatCents
} from "./meal-helpers.mjs";
import { canManageFund, summarizeFundLedger, formatFundMoney } from "./fund-helpers.mjs";

let dashboardRefreshTimer = null;
let dashboardAuthGeneration = 0;
let dashboardProfile = null;
document.body.classList.add('dashboard-auth-pending');

// =====================================
// ELEMENTS
// =====================================

const totalMembersText =
document.getElementById(
'totalMembers'
);

const totalMealsText =
document.getElementById(
'totalMeals'
);

const mealRateText =
document.getElementById(
'mealRate'
);

const foodExpenseText =
document.getElementById(
'foodExpense'
);

const fixedBillsText =
document.getElementById(
'fixedBills'
);

const currentDueText =
document.getElementById(
'currentDue'
);

const activeMembersText =
document.getElementById(
'activeMembers'
);

const currentMonthName =
document.getElementById(
'currentMonthName'
);

const totalRoomsText =
document.getElementById(
'totalRooms'
);

const dueMembersText =
document.getElementById(
'dueMembers'
);

const cashBalanceText =
document.getElementById(
'cashBalance'
);

const todayBreakfast =
document.getElementById(
'todayBreakfast'
);

const todayLunch =
document.getElementById(
'todayLunch'
);

const todayDinner =
document.getElementById(
'todayDinner'
);

const activityList =
document.getElementById(
'activityList'
);

const logoutBtn =
document.getElementById(
'logoutBtn'
);


// =====================================
// SAFE FUNCTION
// =====================================

function setText(
element,
value
){

if(element){

element.innerText =
value;

}

}

// =====================================
// DASHBOARD LOAD
// =====================================

function renderDashboardSubscription(profile){
  const subscription = profile?.subscription && typeof profile.subscription === "object"
    ? profile.subscription : {};
  const plan = subscription.planName || subscription.plan || profile?.subscriptionPlan || "Not assigned";
  const status = String(subscription.status || profile?.subscriptionStatus || "active").replaceAll("_", " ");
  const expiryValue = subscription.expiresAt || subscription.validUntil || subscription.endDate || profile?.subscriptionExpiresAt || profile?.subscription?.expiresAt || null;
  let expiryText = "Expiry not configured by Admin";
  if(expiryValue){
    const expiryDate = expiryValue?.toDate ? expiryValue.toDate() : (typeof expiryValue === "number" ? new Date(expiryValue) : new Date(expiryValue));
    if(!Number.isNaN(expiryDate.getTime())){
      const days = Math.ceil((expiryDate.getTime() - Date.now()) / 86400000);
      expiryText = expiryDate.toLocaleDateString("en-GB") + (days >= 0 ? ` · ${days} days left` : " · Expired");
    }else{
      expiryText = "Expiry date is invalid";
    }
  }
  setText(document.getElementById("dashboardSubscriptionPlan"), plan);
  setText(document.getElementById("dashboardSubscriptionStatus"), status);
  setText(document.getElementById("dashboardSubscriptionExpiry"), expiryText);
  const statusNode = document.getElementById("dashboardSubscriptionStatus");
  if(statusNode){
    statusNode.classList.toggle("text-danger", ["expired","suspended","cancelled"].includes(status.toLowerCase()));
    statusNode.classList.toggle("text-success", ["active","trial","paid"].includes(status.toLowerCase()));
  }
}

async function loadDashboard(){

try{

const requestUid = auth.currentUser?.uid;
const requestGeneration = dashboardAuthGeneration;

const memberSnapshot =
await getDocs(
collection(
db,
'members'
)
);

const mealSnapshot =
await getDocs(
collection(
db,
'meals'
)
);

const expenseSnapshot =
await getDocs(
collection(
db,
'expenses'
)
);

const menuSnapshot =
await getDocs(
collection(
db,
'menus'
)
);

if(
requestGeneration !== dashboardAuthGeneration ||
auth.currentUser?.uid !== requestUid
){
return;
}


// ====================
// VARIABLES
// ====================

let totalMeals = 0;

let foodExpense = 0;

let fixedExpense = 0;

let currentDue = 0;

let activeMembers = 0;

let dueMembers = 0;

const roomNumbers = new Set();

const currentMonth = currentMonthKey();


// ====================
// FOOD CATEGORY
// ====================

const foodCategories = [

'Bazaar',

'Fish',

'Meat',

'Rice',

'Oil',

'Vegetables'

];


// ====================
// MEMBERS
// ====================

memberSnapshot.forEach(

(memberDoc)=>{

const member =

memberDoc.data();
const roomValue = member.roomNumber ?? member.roomNo ?? member.room;
if(roomValue !== undefined && roomValue !== null && String(roomValue).trim()){
  roomNumbers.add(String(roomValue).trim());
}

if(

member.status ==

'Active'

){

activeMembers++;

}

if(

Number(

member.due || 0

)

> 0

){

dueMembers++;

}

currentDue +=

Number(

member.due || 0

);

}

);


// ====================
// SHOW MEMBER DATA
// ====================

setText(

totalMembersText,

memberSnapshot.size

);

setText(

activeMembersText,

activeMembers

);

setText(

currentDueText,

currentDue.toFixed(2)

+ ' ৳'

);

setText(

currentMonthName,

currentMonth

);

setText(totalRoomsText, roomNumbers.size);

setText(

dueMembersText,

dueMembers

);

// ====================
// MEALS
// ====================

const mealSummary = calculateMonthlyMealSummary(
  mealSnapshot.docs.map((mealDoc)=>({
    id: mealDoc.id,
    ...mealDoc.data()
  })),
  currentMonth
);
totalMeals = mealSummary.mealUnits;

setText(

totalMealsText,

totalMeals.toFixed(1)

);


// ====================
// EXPENSES
// ====================

expenseSnapshot.forEach(

(expenseDoc)=>{

const expense =

expenseDoc.data();

if(expense.status === "void"){
  return;
}

if(
(expense.month || expense.date?.substring(0, 7)) !==
currentMonth
){

return;

}

if(

foodCategories.includes(

expense.category

)

){

foodExpense +=

Number(

expense.amount || 0

);

}else{

fixedExpense +=

Number(

expense.amount || 0

);

}

}

);


// ====================
// SHOW EXPENSE
// ====================

setText(

foodExpenseText,

foodExpense.toFixed(2)

+ ' ৳'

);

setText(

fixedBillsText,

fixedExpense.toFixed(2)

+ ' ৳'

);
setText(document.getElementById('monthlyTotalExpense'), (foodExpense + fixedExpense).toFixed(2) + ' ৳');
setText(document.getElementById('averageMealsPerMember'), activeMembers > 0 ? (totalMeals / activeMembers).toFixed(1) : '—');


// ====================
// MEAL RATE
// ====================

const mealRateCents = mealSummary.mealRateCents;
const mealRateTitle = document.getElementById("mealRateTitle");
const mealRateNote = document.getElementById("mealRateNote");
if(mealRateCents !== null){
  setText(mealRateText, `${formatCents(mealRateCents)} ৳`);
  setText(mealRateTitle, "Verified Meal Rate");
  setText(mealRateNote, "Based on verified monthly food cost");
}else if(totalMeals > 0 && foodExpense > 0){
  const estimatedRate = foodExpense / totalMeals;
  setText(mealRateText, `${estimatedRate.toFixed(2)} ৳`);
  setText(mealRateTitle, "Estimated Meal Rate");
  setText(mealRateNote, "Provisional: food expenses ÷ meal units; not a closed monthly rate");
}else{
  setText(mealRateText, "Not available");
  setText(mealRateTitle, "Meal Rate");
  setText(mealRateNote, mealSummary.warnings?.[0] || "Add meal and food-cost records first");
}


// ====================
// CASH BALANCE
// ====================

let cashBalanceDisplay = "Unavailable";
if (canManageFund(dashboardProfile, dashboardProfile?.messId)) {
  try {
    const fundSnapshot = await getDocs(collection(db, "fundTransactions"));
    const fundSummary = summarizeFundLedger(
      fundSnapshot.docs.map(item => item.data())
    );
    cashBalanceDisplay = fundSummary.verified
      ? formatFundMoney(fundSummary.balanceCents)
      : fundSummary.reason === "opening_balance_required"
        ? "Unavailable — Opening Balance Required"
        : "Unavailable — Ledger Review Required";
  } catch (fundError) {
    console.warn("Verified Fund balance unavailable on dashboard:", fundError);
  }
}
setText(cashBalanceText, cashBalanceDisplay);

// ====================
// TODAY MENU
// ====================

const today =

new Date()

.toLocaleDateString(

'en-US',

{ weekday:'long' }

);

let menuFound = false;

menuSnapshot.forEach(

(menuDoc)=>{

const menu =

menuDoc.data();

if(

menu.day ===

today

){

menuFound = true;

setText(

todayBreakfast,

menu.breakfast ||

'No Menu'

);

setText(

todayLunch,

menu.lunch ||

'No Menu'

);

setText(

todayDinner,

menu.dinner ||

'No Menu'

);

}

}

);

if(!menuFound){

setText(

todayBreakfast,

'No Menu'

);

setText(

todayLunch,

'No Menu'

);

setText(

todayDinner,

'No Menu'

);

}


// ====================
// RECENT ACTIVITY
// ====================

if(activityList){

activityList.innerHTML =

`

<div class="menu-item">

✅ Dashboard Loaded

<br>

🕒

${new Date().toLocaleString()}

</div>

<div class="menu-item">

👥 Members :

${memberSnapshot.size}

</div>

<div class="menu-item">

🍽 Meals :

${totalMeals.toFixed(1)}

</div>

<div class="menu-item">

💰 Expense :

${foodExpense.toFixed(2)} ৳

</div>

`;

}


// ====================
// DEBUG
// ====================

console.log({

members:

memberSnapshot.size,

meals:

totalMeals,

foodExpense,

fixedExpense,

currentDue,

mealRateCents,

cashBalance: cashBalanceDisplay

});

}catch(error){

console.error(

error

);

if(

typeof showToast

===

'function'

){

showToast(

error.message,

'error'

);

}

}

}

// ====================
// MESS INFORMATION
// ====================

async function loadMessInfo(){

try{

const requestUid = auth.currentUser?.uid;
const requestGeneration = dashboardAuthGeneration;

const docRef =

doc(
db,
'settings',
'mess_settings'
);

const docSnap =
await getDoc(
docRef
);

if(
requestGeneration !== dashboardAuthGeneration ||
auth.currentUser?.uid !== requestUid
){
return;
}

if(docSnap.exists()){

const data =
docSnap.data();

setText(
document.getElementById(
'dashboardMessName'
),
data.messName ||
'Smart Mess BD'
);

setText(
document.getElementById(
'dashboardAddress'
),
data.address ||
''
);

setText(
document.getElementById(
'dashboardOwner'
),
data.adminName ||
''
);

setText(
document.getElementById(
'dashboardMobile'
),
data.contactNumber ||
''
);

if(
data.logo &&
document.getElementById(
'dashboardLogo'
)
){

document.getElementById(
'dashboardLogo'
).src =
data.logo;

}

}

}catch(error){

console.error(
error
);

}

}


// ====================
// LOGOUT
// ====================

if(logoutBtn){

logoutBtn.addEventListener(

'click',

async()=>{

const confirmLogout =
confirm(
'Logout now?'
);

if(
!confirmLogout
){
return;
}

try{

await signOut(
auth
);

localStorage.removeItem(
'userRole'
);

localStorage.removeItem(
'rememberUser'
);

sessionStorage.clear();

window.location.href =
'login.html';

}catch(error){

console.error(
error
);

}

}

);

}


// ====================
// DARK MODE
// ====================

const darkModeBtn =
document.getElementById(
'darkModeBtn'
);

if(darkModeBtn){

darkModeBtn.addEventListener(

'click',

()=>{

document.body.classList.toggle(
'dark-mode'
);

localStorage.setItem(

'darkMode',

document.body.classList.contains(
'dark-mode'
)

);

}

);

}

if(

localStorage.getItem(
'darkMode'
)

===

'true'

){

document.body.classList.add(
'dark-mode'
);

}


// ====================
// LIVE CLOCK
// ====================

setInterval(()=>{

const now =
new Date();

const daysBn = [

'রবিবার',
'সোমবার',
'মঙ্গলবার',
'বুধবার',
'বৃহস্পতিবার',
'শুক্রবার',
'শনিবার'

];

const daysEn = [

'Sunday',
'Monday',
'Tuesday',
'Wednesday',
'Thursday',
'Friday',
'Saturday'

];

const dayIndex =
now.getDay();

setText(

document.getElementById(
'liveTime'
),

now.toLocaleTimeString(
'en-US'
)

);

setText(

document.getElementById(
'liveDate'
),

`${daysBn[dayIndex]}
(${daysEn[dayIndex]})
|
${now.toLocaleDateString('en-GB')}`

);

},1000);


const userRole =
localStorage.getItem(
"userRole"
);

if(

userRole ===
"member"

){

document.getElementById(
"cashBalanceCard"
)?.remove();

document.getElementById(
"mealRateCard"
)?.remove();

document.getElementById(
"dueCard"
)?.remove();

}
// ====================
// INITIALIZE
// ====================

function clearDashboardAccountCache(){
  dashboardProfile = null;
const keys = [
  'userRole',
  'userStatus',
  'username',
  'messId',
  'accountType',
  'memberId',
  'loginTime'
];

keys.forEach((key)=>{
  sessionStorage.removeItem(key);
  localStorage.removeItem(key);
});
}

function withDashboardStartupTimeout(promise, timeoutMs = 15000){
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject)=>{
      timer = window.setTimeout(()=>{
        const error = new Error('Firebase account check timed out. Check your connection and try again.');
        error.code = 'smart-mess/dashboard-startup-timeout';
        reject(error);
      }, timeoutMs);
    })
  ]).finally(()=>window.clearTimeout(timer));
}

function isCurrentDashboardUser(generation, uid){
return generation === dashboardAuthGeneration
  && auth.currentUser?.uid === uid;
}

const stopDashboardAuthListener = onAuthStateChanged(auth, async(user)=>{
const generation = ++dashboardAuthGeneration;
document.body.classList.add('dashboard-auth-pending');

if(dashboardRefreshTimer){
  clearInterval(dashboardRefreshTimer);
  dashboardRefreshTimer = null;
}

if(!user?.emailVerified){
  clearDashboardAccountCache();
  window.location.replace('login.html');
  return;
}

try{
  const profileSnapshot = await withDashboardStartupTimeout(getDoc(doc(db, 'users', user.uid)));
  if(!isCurrentDashboardUser(generation, user.uid)){
    return;
  }

  if(!profileSnapshot.exists()){
    throw new Error('Account profile not found. Contact your administrator.');
  }

  const profile = profileSnapshot.data();
  if(
    typeof profile.email !== 'string' ||
    profile.email.trim().toLowerCase() !== user.email?.trim().toLowerCase()
  ){
    throw new Error('Account profile does not match the signed-in account.');
  }

  if(profile.status === 'disabled'){
    await signOut(auth);
    clearDashboardAccountCache();
    window.location.replace('login.html');
    return;
  }

  // Spark-plan compatible account resolution:
  // Cloud Functions are unavailable on Firebase Spark. Legacy/single-Mess
  // accounts are resolved from the authenticated user's own profile document.
  // Do not call listMyMessMemberships() here: that callable would leave the
  // dashboard permanently pending on projects that cannot deploy Functions.
  if(!isCurrentDashboardUser(generation, user.uid)) return;
  const selectedMessId = profile.messId;
  if(typeof selectedMessId !== 'string' || !selectedMessId.trim()){
    throw new Error('এই অ্যাকাউন্টের সঙ্গে কোনো মেস যুক্ত নেই।');
  }
  if(!['admin', 'manager', 'viewer', 'member'].includes(profile.role)){
    throw new Error('এই অ্যাকাউন্টের Mess role যাচাই করা যায়নি।');
  }
  const selectedMembership = {
    messId: selectedMessId,
    messName: profile.messName || profile.name || 'My Mess',
    role: profile.role,
    status: profile.status || 'active',
    ...(profile.memberId ? { memberId: profile.memberId } : {})
  };
  const memberships = [selectedMembership];
  if(selectedMembership.role === "viewer" && typeof selectedMembership.memberId === "string"){
    sessionStorage.setItem("messId", selectedMessId);
    localStorage.setItem("messId", selectedMessId);
    sessionStorage.setItem("userRole", "viewer");
    localStorage.setItem("userRole", "viewer");
    sessionStorage.setItem("accountType", "mess_member");
    localStorage.setItem("accountType", "mess_member");
    sessionStorage.setItem("memberId", selectedMembership.memberId);
    localStorage.setItem("memberId", selectedMembership.memberId);
    window.location.replace("pages/members/dashboard.html");
    return;
  }
  let messSubscription = {};
  try{
    const messSnapshot = await withDashboardStartupTimeout(
      getDoc(doc(db, "messes", selectedMessId)),
      10000
    );
    if(messSnapshot.exists()) messSubscription = messSnapshot.data();
  }catch(subscriptionReadError){
    console.warn("Mess subscription summary could not be read:", subscriptionReadError);
  }
  const profileWithSubscription = {
    ...profile,
    messName: profile.messName || messSubscription.name,
    subscription: {
      ...(messSubscription.subscription && typeof messSubscription.subscription === "object" ? messSubscription.subscription : {}),
      ...(profile.subscription && typeof profile.subscription === "object" ? profile.subscription : {})
    },
    subscriptionPlan: profile.subscriptionPlan || messSubscription.subscriptionPlan,
    subscriptionStatus: profile.subscriptionStatus || messSubscription.subscriptionStatus,
    subscriptionExpiresAt: profile.subscriptionExpiresAt || messSubscription.subscriptionExpiresAt
  };
  dashboardProfile = { ...profileWithSubscription, ...selectedMembership, uid: user.uid, messId: selectedMessId };
  renderDashboardSubscription(dashboardProfile);
  const switcherWrap = document.getElementById('messSwitcherWrap');
  const switcher = document.getElementById('messSwitcher');
  if(switcher && switcherWrap){
    switcher.replaceChildren();
    memberships.forEach(item=>{
      const option = document.createElement('option');
      option.value = item.messId;
      option.textContent = `${item.messName} (${item.role})`;
      option.selected = item.messId === selectedMessId;
      switcher.appendChild(option);
    });
    switcherWrap.classList.toggle('d-none', memberships.length < 2);
    switcher.onchange = ()=>{
      const next = memberships.find(item => item.messId === switcher.value);
      if(!next) return;
      sessionStorage.setItem('messId', next.messId);
      localStorage.setItem('messId', next.messId);
      sessionStorage.setItem('userRole', next.role);
      localStorage.setItem('userRole', next.role);
      window.location.reload();
    };
  }

  const storedAccount = {
    userRole: selectedMembership.role,
    userStatus: selectedMembership.status || 'active',
    username: profile.username || user.email,
    messId: selectedMessId,
    accountType: selectedMembership.role === 'viewer' && typeof selectedMembership.memberId === 'string'
      ? 'mess_member' : 'user',
    ...(selectedMembership.memberId ? {memberId: selectedMembership.memberId} : {})
  };
  Object.entries(storedAccount).forEach(([key, value])=>{
    sessionStorage.setItem(key, value);
    localStorage.setItem(key, value);
  });

  for(const id of ['usersMenu', 'settingsMenu', 'adminDashboardMenu']){
    document.getElementById(id)?.classList.toggle('d-none', selectedMembership.role !== 'admin');
  }
  document.getElementById('expenseQuickBtn')?.classList.toggle('d-none', selectedMembership.role === 'member');

  const dashboardLoader = document.getElementById('loader');
  if(dashboardLoader){
    dashboardLoader.style.display = 'none';
  }
  document.body.classList.remove('dashboard-auth-pending');
  loadDashboard();
  loadMessInfo();
  if(typeof window.loadActivities === 'function'){
    window.loadActivities().catch((error)=>{
      console.error('Activity load failed:', error);
    });
  }
  document.body.classList.remove('dashboard-auth-pending');
  dashboardRefreshTimer = setInterval(()=>{
    if(auth.currentUser?.uid === user.uid){
      loadDashboard();
    }
  },30000);
}catch(error){
  if(!isCurrentDashboardUser(generation, user.uid)){
    return;
  }
  console.error('Dashboard access check failed:', error);
  clearDashboardAccountCache();
  if(typeof showToast === 'function'){
    showToast(error.message || 'Dashboard access could not be verified.', 'error');
  }
  window.location.replace('login.html');
}
});

window.addEventListener('pagehide', ()=>{
  stopDashboardAuthListener();
  if(dashboardRefreshTimer){
    clearInterval(dashboardRefreshTimer);
  }
}, {once:true});

console.log(
'Smart Mess BD Dashboard Enterprise Loaded'
);
