import { auth, db } from '../../firebase/firebase-config.js';
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

import {
    collection,
    doc,
    getDocs,
    getDocsFromServer,
    getDoc,
    runTransaction,
    currentMessId
} from "../../firebase/tenant-data.js";
import {
  calculateMonthlyMealSummary,
  canManageMeals as hasMealManagementRole,
  formatCents,
  hasMealRecordChanged,
  mealQuantityToMilliUnits,
  mealRecordId,
  mealUnitsFromRecord,
  validateMealEntry
} from "./meal-helpers.mjs";
import { queueMealEntry, listPendingMealEntries, removePendingMealEntry, markPendingMealConflict } from "./offline-queue.js";

// =====================================
// Smart Mess BD ERP
// Meals Enterprise v5.0
// =====================================

// =====================
// ELEMENTS
// =====================

const mealForm =
document.getElementById(
'mealForm'
);

const memberName =
document.getElementById(
'memberName'
);

const mealTable =
document.getElementById(
'mealTable'
);

const totalMealText =
document.getElementById(
'totalMeal'
);

const searchMeal =
document.getElementById(
'searchMeal'
);

const filterDate =
document.getElementById(
'filterDate'
);

const mealDate =
document.getElementById(
'mealDate'
);

const breakfastBtn =
document.getElementById(
'breakfastBtn'
);

const lunchBtn =
document.getElementById(
'lunchBtn'
);

const dinnerBtn =
document.getElementById(
'dinnerBtn'
);

const saveMealButton =
document.getElementById(
'saveMealButton'
);

const guestMeal =
document.getElementById(
'guestMeal'
);

const summaryMonth =
document.getElementById(
'summaryMonth'
);

const monthTotalMeals =
document.getElementById(
'monthTotalMeals'
);

const monthFoodCost =
document.getElementById(
'monthFoodCost'
);

const monthMealRate =
document.getElementById(
'monthMealRate'
);

const monthCostWarning =
document.getElementById(
'monthCostWarning'
);

const monthMealWarnings =
document.getElementById(
'monthMealWarnings'
);

const monthlyMemberRows =
document.getElementById(
'monthlyMemberRows'
);

const monthlyDailyRows =
document.getElementById(
'monthlyDailyRows'
);

let userRole =
sessionStorage.getItem('userRole') ||
localStorage.getItem('userRole');
let canManageMeals = hasMealManagementRole(userRole);
const cancelMealEdit = document.getElementById('cancelMealEdit');
const mealFeedback = document.getElementById('mealFeedback');
const mealActionHeading = document.getElementById('mealActionHeading');
const todayTotalMeals = document.getElementById('todayTotalMeals');
const pendingMealPanel = document.getElementById('pendingMealPanel');
const pendingMealCount = document.getElementById('pendingMealCount');
const pendingMealList = document.getElementById('pendingMealList');
const retryPendingMeals = document.getElementById('retryPendingMeals');

function applyMealPermissions(){
  if(!mealForm || !mealActionHeading){
    return;
  }
  mealForm.classList.toggle('d-none', !canManageMeals);
  mealActionHeading.hidden = !canManageMeals;
}

function authReady(){
  return new Promise((resolve, reject)=>{
    let unsubscribe = ()=>{};
    unsubscribe = onAuthStateChanged(auth, (user)=>{
      unsubscribe();
      if(!user){
        reject(new Error('Sign in before managing meals.'));
        return;
      }
      resolve(user);
    }, reject);
  });
}


// =====================
// VALUES
// =====================

let breakfast = 0;

let lunch = 0;

let dinner = 0;

let editingMealId = null;
let editingMealCreatedAt = null;
let editingMealRevision = 0;
let editingMealOriginalData = null;
let loadedMealRecords = [];
let loadingGeneration = 0;
let isSavingMeal = false;
let membersReady = false;


// =====================
// SAFE FUNCTION
// =====================

function setText(
element,
value
){
  if(element){
    element.innerText = value;
  }
}

function escapeHtml(value){
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function localDateKey(date = new Date()){
  const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return localDate.toISOString().slice(0, 10);
}

function localMonthKey(date = new Date()){
  return localDateKey(date).slice(0, 7);
}

function showMealFeedback(message, type = 'danger'){
  mealFeedback.textContent = message;
  mealFeedback.className = message ? `alert alert-${type}` : 'd-none';
}

function showMealError(operation, error, writing = false){
  console.error(`Meal ${operation} failed`, error);
  let detail = error.message || 'Try again.';
  if(error.code === 'permission-denied'){
    detail = writing
      ? 'Check your Mess access and whether the selected accounting period is open.'
      : 'This account does not have access to these records.';
  }else if(error.code === 'unavailable' || error.code === 'deadline-exceeded'){
    detail = 'Firestore could not be reached. Try again when the service is available.';
  }
  const message = `Could not ${operation}. ${detail}`;
  showMealFeedback(message);
  if(operation !== 'save the meal'){
    window.showToast?.(message, 'error');
  }
}

function resetMealForm(){
  mealForm.reset();
  guestMeal.value = 0;
  breakfast = 0;
  lunch = 0;
  dinner = 0;
  editingMealId = null;
  editingMealCreatedAt = null;
  editingMealRevision = 0;
  editingMealOriginalData = null;
  breakfastBtn?.classList.remove('meal-active');
  lunchBtn?.classList.remove('meal-active');
  dinnerBtn?.classList.remove('meal-active');

  if(saveMealButton){
    saveMealButton.innerText = 'Save Meal Entry';
  }
  cancelMealEdit.hidden = true;

  if(mealDate){
    mealDate.value = localDateKey();
  }

  calculateMeal();
}

cancelMealEdit.addEventListener('click', ()=>{
  if(!isSavingMeal){
    resetMealForm();
    showMealFeedback('');
    memberName.focus();
  }
});


// =====================
// CALCULATE MEAL
// =====================

function calculateMeal(){
  for(const [button, selected] of [
    [breakfastBtn, breakfast === 1],
    [lunchBtn, lunch === 1],
    [dinnerBtn, dinner === 1]
  ]){
    button.classList.toggle('meal-active', selected);
    button.setAttribute('aria-pressed', String(selected));
  }

  try{
    if(![breakfast, lunch, dinner].every((quantity)=>
      quantity === 0 || quantity === 1
    )){
      throw new Error('Invalid meal category quantity');
    }
    const guestUnits = mealQuantityToMilliUnits(
      guestMeal?.value || 0,
      'Guest meals'
    );
    if(guestUnits % 1000 !== 0){
      throw new Error('Guest meals must be a whole meal unit');
    }
    const total = breakfast + lunch + dinner + guestUnits / 1000;
    setText(totalMealText, total);
  }catch{
    setText(totalMealText, '—');
  }
}

// =====================
// BREAKFAST
// =====================

if(breakfastBtn){

breakfastBtn.addEventListener(

'click',

()=>{

breakfast =

breakfast ? 0 : 1;

calculateMeal();

}

);

}


// =====================
// LUNCH
// =====================

if(lunchBtn){

lunchBtn.addEventListener(

'click',

()=>{

lunch =

lunch ? 0 : 1;

calculateMeal();

}

);

}


// =====================
// DINNER
// =====================

if(dinnerBtn){

dinnerBtn.addEventListener(

'click',

()=>{

dinner =

dinner ? 0 : 1;

calculateMeal();

}

);

}


// =====================
// GUEST MEAL
// =====================

if(guestMeal){

guestMeal.addEventListener(

'input',

calculateMeal

);

}


// =====================
// LOAD MEMBERS
// =====================

async function loadMembers(){
  if(!memberName){
    return;
  }

  membersReady = false;
  if(saveMealButton){
    saveMealButton.disabled = true;
  }
  memberName.replaceChildren(new Option('Select Member', ''));

  // Always read the tenant member directory from the server. A cached/empty
  // snapshot can otherwise leave the meal form without members after a
  // tenant switch or a browser session restore.
  const querySnapshot = await getDocsFromServer(collection(db, 'members'));
  const members = querySnapshot.docs
    .map((memberDoc)=>({id: memberDoc.id, ...memberDoc.data()}))
    .filter((member)=>typeof member.name === 'string' && member.name.trim())
    .sort((left, right)=>left.name.trim().localeCompare(right.name.trim()));

  for(const member of members){
    const name = member.name.trim();
    memberName.add(new Option(name, member.id));
    memberName.options[memberName.options.length - 1].dataset.memberName = name;
  }

  membersReady = memberName.options.length > 1;
  if(saveMealButton){
    saveMealButton.disabled = !membersReady;
  }
  if(!membersReady){
    showMealFeedback(
      'No members were returned for this Mess. Check the selected Mess and member access.',
      'warning'
    );
  }else{
    showMealFeedback('');
  }
}

// =====================
// SAVE MEAL
// =====================

if(mealForm){
  mealForm.addEventListener('submit', async(event)=>{
    event.preventDefault();
    if(isSavingMeal || !membersReady){
      return;
    }

    if(!canManageMeals){
      showMealFeedback('Only Mess Managers and Admins can update meals.');
      return;
    }

    showMealFeedback('');
    const selectedMember = memberName.selectedOptions[0];
    let mealEntry;
    try{
      mealEntry = validateMealEntry({
        memberId: memberName.value,
        member: selectedMember?.dataset.memberName || '',
        date: mealDate.value,
        breakfast,
        lunch,
        dinner,
        guestMeals: guestMeal.value || 0
      });
    }catch(error){
      showMealFeedback(error.message || 'Invalid meal entry.');
      return;
    }

    isSavingMeal = true;
    if(saveMealButton){
      saveMealButton.disabled = true;
    }

    try{
      const wasEditing = Boolean(editingMealId);
      const keepingMemberAndDate = wasEditing &&
        mealEntry.date === editingMealOriginalData.date &&
        (editingMealOriginalData.memberId
          ? mealEntry.memberId === editingMealOriginalData.memberId
          : mealEntry.member === String(editingMealOriginalData.member ?? '').trim());
      const targetId = keepingMemberAndDate
        ? editingMealId
        : mealRecordId(mealEntry.memberId, mealEntry.date, mealEntry.member);
      const targetRef = doc(db, 'meals', targetId);
      const timestamp = new Date().toISOString();
      const mealData = {
        ...mealEntry,
        createdAt: editingMealCreatedAt || timestamp,
        updatedAt: timestamp,
        revision: editingMealRevision + 1
      };
      if (!navigator.onLine && !wasEditing) {
        validateMealEntry(mealEntry, loadedMealRecords);
        const currentUser = auth.currentUser;
        if (!currentUser?.uid) throw new Error("Sign in before queuing an offline Meal Entry.");
        await queueMealEntry({
          messId: currentMessId(),
          uid: currentUser.uid,
          targetId,
          data: mealData
        });
        showMealFeedback("Meal Entry এই ডিভাইসে রাখা হয়েছে। ইন্টারনেট ফিরলে Sync হবে।", "warning");
        resetMealForm();
        await refreshPendingMealPanel();
        return;
      }
      const currentMealsSnapshot = await getDocsFromServer(collection(db, 'meals'));
      const currentMeals = currentMealsSnapshot.docs.map((mealDoc)=>({
        ...mealDoc.data(),
        id: mealDoc.id
      }));
      validateMealEntry(mealEntry, currentMeals, editingMealId);

      if(wasEditing){
        const sourceRef = doc(db, 'meals', editingMealId);
        await runTransaction(db, async(transaction)=>{
          const sourceSnapshot = await transaction.get(sourceRef);
          if(!sourceSnapshot.exists()){
            throw new Error('Meal record no longer exists. Reload the page.');
          }

          const sourceData = sourceSnapshot.data();
          const sourceRevision = Number.isSafeInteger(sourceData.revision) && sourceData.revision >= 0
            ? sourceData.revision
            : 0;
          if(
            sourceRevision !== editingMealRevision ||
            hasMealRecordChanged(editingMealOriginalData, sourceData)
          ){
            throw new Error('Meal record changed elsewhere. Reload it before editing.');
          }

          const updatedMealData = { ...sourceData, ...mealData };
          if(Object.hasOwn(sourceData, 'billingMonth')){
            updatedMealData.billingMonth = mealData.month;
          }
          if(targetId === editingMealId){
            transaction.set(sourceRef, updatedMealData);
            return;
          }

          const targetSnapshot = await transaction.get(targetRef);
          if(targetSnapshot.exists()){
            throw new Error('A meal record already exists for this member and date');
          }

          transaction.set(targetRef, updatedMealData);
          transaction.delete(sourceRef);
        });
      }else{
        await runTransaction(db, async(transaction)=>{
          const targetSnapshot = await transaction.get(targetRef);
          if(targetSnapshot.exists()){
            throw new Error('A meal record already exists for this member and date');
          }
          transaction.set(targetRef, mealData);
        });
      }

      showMealFeedback(wasEditing ? 'Meal updated.' : 'Meal saved.', 'success');
      if(typeof saveActivity !== 'undefined'){
        saveActivity(
          (wasEditing ? 'Meal Updated : ' : 'Meal Added : ') +
          mealEntry.member +
          ' (' +
          mealEntry.total +
          ' Meal)'
        );
      }

      resetMealForm();
      await loadMeals();
    }catch(error){
      showMealError('save the meal', error, true);
    }finally{
      isSavingMeal = false;
      if(saveMealButton){
        saveMealButton.disabled = false;
      }
    }
  });
}
// =====================
// LOAD MEALS
// =====================

function displayMealUnits(value){
  return Number(value).toFixed(3).replace(/\.?0+$/, '');
}

function renderMonthlySummary(mealRecords = loadedMealRecords){
  if(!summaryMonth || !monthTotalMeals){
    return;
  }

  const month = summaryMonth.value || localMonthKey();
  try{
    const summary = calculateMonthlyMealSummary(mealRecords, month);
    setText(monthTotalMeals, displayMealUnits(summary.mealUnits));
    setText(
      monthFoodCost,
      summary.costStatus === 'verified'
        ? `${formatCents(summary.verifiedFoodCostCents)} ৳`
        : 'Unavailable'
    );
    setText(
      monthMealRate,
      summary.mealRateCents === null
        ? 'Unavailable'
        : `${formatCents(summary.mealRateCents)} ৳`
    );

    if(monthCostWarning){
      monthCostWarning.textContent = summary.costStatus === 'verified'
        ? ''
        : 'Verified food cost is unavailable. Purchases and expense categories are not consumed-food cost.';
    }

    if(monthMealWarnings){
      const dataWarnings = summary.warnings.filter((warning)=>
        /^(Meal record|Duplicate|Ambiguous duplicate)/.test(warning)
      );
      monthMealWarnings.textContent = dataWarnings.length
        ? 'Some invalid or ambiguous meal records were excluded from this summary.'
        : '';
      monthMealWarnings.classList.toggle('d-none', dataWarnings.length === 0);
    }

    if(monthlyMemberRows){
      monthlyMemberRows.innerHTML = summary.members.length
        ? summary.members.map((member)=>`
          <tr>
            <td>${escapeHtml(member.member)}</td>
            <td>${displayMealUnits(member.mealUnits)}</td>
            <td>${member.mealCostCents === null
              ? 'Unavailable'
              : `${formatCents(member.mealCostCents)} ৳`}</td>
          </tr>
        `).join('')
        : '<tr><td colspan="3" class="text-center">No meal records found</td></tr>';
    }

    if(monthlyDailyRows){
      monthlyDailyRows.innerHTML = summary.daily.length
        ? summary.daily.map((day)=>`
          <tr>
            <td>${escapeHtml(day.date)}</td>
            <td>${displayMealUnits(day.mealUnits)}</td>
          </tr>
        `).join('')
        : '<tr><td colspan="2" class="text-center">No meal records found</td></tr>';
    }
  }catch(error){
    console.error(error);
    setText(monthTotalMeals, 'Unavailable');
    setText(monthFoodCost, 'Unavailable');
    setText(monthMealRate, 'Unavailable');
    if(monthCostWarning){
      monthCostWarning.textContent = error.message || 'Monthly meal summary could not be calculated.';
    }
  }
}

async function loadMeals(){
  if(!mealTable){
    return;
  }

  const requestGeneration = ++loadingGeneration;
  mealTable.innerHTML = '';

  try{
    const querySnapshot = await getDocs(collection(db, 'meals'));
    if(requestGeneration !== loadingGeneration){
      return;
    }

    loadedMealRecords = querySnapshot.docs.map((mealDoc)=>({
      ...mealDoc.data(),
      id: mealDoc.id
    }));
    loadedMealRecords.sort((a, b)=>
      String(b.date || '').localeCompare(String(a.date || ''))
    );

    if(summaryMonth && !summaryMonth.value){
      summaryMonth.value = localMonthKey();
    }
    renderMonthlySummary(loadedMealRecords);

    const searchValue = searchMeal?.value?.trim().toLocaleLowerCase() || '';
    const filterValue = filterDate?.value || '';
    const today = localDateKey();
    const todaySummary = calculateMonthlyMealSummary(
      loadedMealRecords,
      today.slice(0, 7)
    );
    const todayRecord = todaySummary.daily.find((day)=>day.date === today);
    setText(todayTotalMeals, displayMealUnits(todayRecord?.mealUnits || 0));

    loadedMealRecords.forEach((meal)=>{
      const member = typeof meal.member === 'string' ? meal.member : '';
      const date = typeof meal.date === 'string' ? meal.date : '';
      if(
        (searchValue && !member.toLocaleLowerCase().includes(searchValue)) ||
        (filterValue && date !== filterValue)
      ){
        return;
      }

      let total = '—';
      try{
        total = displayMealUnits(mealUnitsFromRecord(meal) / 1000);
      }catch(error){
        console.warn(`Meal record ${meal.id} has invalid quantities:`, error.message);
      }

      mealTable.insertAdjacentHTML('beforeend', `
        <tr>
          <td>${escapeHtml(date || '—')}</td>
          <td>
            <div class="d-flex align-items-center gap-2">
              <div style="width:40px;height:40px;border-radius:50%;background:#008f4c;color:white;display:flex;justify-content:center;align-items:center;font-weight:bold;">
                ${escapeHtml(member.charAt(0) || '?')}
              </div>
              ${escapeHtml(member || 'Unknown member')}
            </div>
          </td>
          <td>${escapeHtml(meal.breakfast ?? 0)}</td>
          <td>${escapeHtml(meal.lunch ?? 0)}</td>
          <td>${escapeHtml(meal.dinner ?? 0)}</td>
          <td>${escapeHtml(meal.guestMeals ?? meal.guestMeal ?? 0)}</td>
          <td class="fw-bold text-success">${escapeHtml(total)}</td>
          ${canManageMeals ? `<td>
            <button type="button" class="btn btn-warning btn-sm me-1"
              data-meal-action="edit" data-meal-id="${escapeHtml(meal.id)}">Edit</button>
            <button type="button" class="btn btn-danger btn-sm"
              data-meal-action="delete" data-meal-id="${escapeHtml(meal.id)}">Delete</button>
          </td>` : ''}
        </tr>
      `);
    });
  }catch(error){
    if(requestGeneration !== loadingGeneration){
      return;
    }
    showMealError('load meals', error);
  }
}

mealTable.addEventListener('click',(event)=>{
if(!canManageMeals || isSavingMeal){
return;
}

const button = event.target.closest('[data-meal-action]');

if(!button || !mealTable.contains(button)){
return;
}

const mealId = button.getAttribute('data-meal-id');

if(button.getAttribute('data-meal-action') === 'edit'){
editMeal(mealId);
}else{
deleteMeal(mealId);
}
});

// =====================
// SEARCH
// =====================

if(searchMeal){

searchMeal.addEventListener(

'keyup',

loadMeals

);

}


// =====================
// FILTER
// =====================

if(filterDate){

filterDate.addEventListener(

'change',

loadMeals

);

}
// =====================
// DELETE MEAL
// =====================

async function deleteMeal(id){
  if(!canManageMeals || isSavingMeal || !confirm('Delete this meal?')){
    return;
  }
  isSavingMeal = true;
  saveMealButton.disabled = true;
  try{
    const displayedMeal = loadedMealRecords.find((meal)=>meal.id === id);
    const mealRef = doc(db, 'meals', id);
    await runTransaction(db, async(transaction)=>{
      const snapshot = await transaction.get(mealRef);
      if(!snapshot.exists() || hasMealRecordChanged(displayedMeal, snapshot.data())){
        throw new Error('The meal record changed. Reload the list and try again.');
      }
      transaction.delete(mealRef);
    });
    if(editingMealId === id){
      resetMealForm();
    }
    showMealFeedback('Meal deleted.', 'success');
    window.showToast?.('Meal deleted.');
    if(typeof saveActivity !== 'undefined'){
      saveActivity('Meal Deleted');
    }
    await loadMeals();
  }catch(error){
    showMealError('delete the meal', error, true);
  }finally{
    isSavingMeal = false;
    saveMealButton.disabled = !membersReady;
  }
}

window.deleteMeal =
deleteMeal;

async function editMeal(id){
  if(!canManageMeals || isSavingMeal || !membersReady){
    return;
  }

  isSavingMeal = true;
  saveMealButton.disabled = true;
  try{
    const mealSnapshot = await getDoc(doc(db, 'meals', id));
    if(!mealSnapshot.exists()){
      throw new Error('The meal record was not found.');
    }

    const meal = mealSnapshot.data();
    const memberOptions = [...memberName.options].filter((option)=>
      option.value && (meal.memberId
        ? option.value === meal.memberId
        : option.dataset.memberName === String(meal.member ?? '').trim())
    );
    const memberOption = memberOptions.length === 1 ? memberOptions[0] : null;
    showMealFeedback(
      memberOption ? '' : 'Select the member for this record before saving.',
      'warning'
    );

    editingMealId = id;
    editingMealCreatedAt = meal.createdAt || new Date().toISOString();
    editingMealRevision = Number.isSafeInteger(meal.revision) && meal.revision >= 0
      ? meal.revision
      : 0;
    editingMealOriginalData = meal;
    memberName.value = memberOption?.value || '';
    mealDate.value = meal.date || '';
    breakfast = Number(meal.breakfast || 0);
    lunch = Number(meal.lunch || 0);
    dinner = Number(meal.dinner || 0);
    guestMeal.value = Number(meal.guestMeals ?? meal.guestMeal ?? 0);

    saveMealButton.textContent = 'Update Meal Entry';
    cancelMealEdit.hidden = false;
    calculateMeal();
    memberName.focus({preventScroll:true});
    mealForm.scrollIntoView({block:'start'});
  }catch(error){
    showMealError('edit the meal', error);
  }finally{
    isSavingMeal = false;
    saveMealButton.disabled = !membersReady;
  }
}

window.editMeal = editMeal;


// =====================
// INITIALIZE
// =====================

if(mealDate){
  mealDate.value = localDateKey();
}

if(summaryMonth){
  summaryMonth.value = localMonthKey();
  summaryMonth.addEventListener('change', ()=>renderMonthlySummary());
}


async function refreshPendingMealPanel() {
  if (!pendingMealPanel || !pendingMealList) return;
  const user = auth.currentUser;
  const messId = sessionStorage.getItem("messId") || localStorage.getItem("messId");
  if (!user?.uid || !messId) return;
  try {
    const pending = await listPendingMealEntries(messId, user.uid);
    pendingMealPanel.hidden = pending.length === 0;
    if (pendingMealCount) pendingMealCount.textContent = String(pending.length);
    pendingMealList.replaceChildren();
    for (const entry of pending) {
      const row = document.createElement("div");
      row.className = "d-flex justify-content-between align-items-start gap-2 border-top py-2";
      const details = document.createElement("div");
      const heading = document.createElement("strong");
      heading.textContent = (entry.data.member || "Member") + " • " + (entry.data.date || "Date unavailable");
      const state = document.createElement("p");
      state.className = "small mb-0";
      state.textContent = entry.status === "conflict"
        ? "যাচাই প্রয়োজন: " + (entry.lastError || "Conflict")
        : "Sync-এর অপেক্ষায়";
      details.append(heading, state);
      const discard = document.createElement("button");
      discard.type = "button";
      discard.className = "btn btn-sm btn-outline-danger";
      discard.textContent = "Discard";
      discard.addEventListener("click", async () => {
        if (!confirm("এই Pending Meal Entry বাতিল করবেন?")) return;
        await removePendingMealEntry(entry.operationId);
        await refreshPendingMealPanel();
      });
      row.append(details, discard);
      pendingMealList.append(row);
    }
  } catch (error) {
    console.error("Pending Meal Queue display failed:", error);
  }
}

let syncingPendingMeals = false;

function sameQueuedMeal(existing, queued) {
  return Object.entries(queued).every(([key, value]) =>
    JSON.stringify(existing[key]) === JSON.stringify(value)
  );
}

async function syncPendingMealEntries() {
  const user = auth.currentUser;
  const messId = sessionStorage.getItem("messId") || localStorage.getItem("messId");
  if (syncingPendingMeals || !navigator.onLine || !canManageMeals || !user?.uid || !messId) return;
  syncingPendingMeals = true;
  let changed = false;
  try {
    const pending = await listPendingMealEntries(messId, user.uid);
    for (const entry of pending) {
      if (entry.status === "conflict") continue;
      if (auth.currentUser?.uid !== user.uid) break;
      try {
        const serverSnapshot = await getDocsFromServer(collection(db, "meals"));
        const records = serverSnapshot.docs.map(item => ({id:item.id, ...item.data()}));
        const existing = records.find(item => item.id === entry.targetId);
        if (existing) {
          if (sameQueuedMeal(existing, entry.data)) {
            await removePendingMealEntry(entry.operationId);
            changed = true;
          } else {
            await markPendingMealConflict(entry.operationId, "এই সদস্য ও তারিখের Meal Entry সার্ভারে আগে থেকেই আছে। যাচাই প্রয়োজন।");
          }
          continue;
        }
        validateMealEntry(entry.data, records);
        const targetRef = doc(db, "meals", entry.targetId);
        await runTransaction(db, async transaction => {
          const live = await transaction.get(targetRef);
          if (live.exists()) {
            if (sameQueuedMeal(live.data(), entry.data)) return;
            throw new Error("OFFLINE_CONFLICT: A different Meal Entry already uses this record ID.");
          }
          transaction.set(targetRef, entry.data);
        });
        await removePendingMealEntry(entry.operationId);
        changed = true;
      } catch (error) {
        const conflict = error.code === "permission-denied"
          || /duplicate|already exists|OFFLINE_CONFLICT|invalid meal/i.test(error.message || "");
        if (conflict) {
          await markPendingMealConflict(entry.operationId, error.message);
        } else {
          console.warn("Meal remains queued for a later retry:", error);
          break;
        }
      }
    }
    const remaining = await listPendingMealEntries(messId, user.uid);
    const conflicts = remaining.filter(item => item.status === "conflict").length;
    const waiting = remaining.length - conflicts;
    if (remaining.length) {
      showMealFeedback(remaining.length + "টি Offline Meal Entry অপেক্ষায় আছে; " + conflicts + "টি যাচাই প্রয়োজন। " + (waiting ? "Sync আবার চেষ্টা হবে।" : ""), "warning");
    } else if (changed) {
      showMealFeedback("সব Offline Meal Entry সফলভাবে Sync হয়েছে।", "success");
    }
    await refreshPendingMealPanel();
    if (changed) await loadMeals();
  } catch (error) {
    console.error("Pending Meal Sync failed:", error);
  } finally {
    syncingPendingMeals = false;
  }
}

window.addEventListener("online", syncPendingMealEntries);
window.addEventListener("pageshow", () => { if (navigator.onLine) void syncPendingMealEntries(); });
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && navigator.onLine) void syncPendingMealEntries();
});
if (retryPendingMeals) retryPendingMeals.addEventListener("click", syncPendingMealEntries);

async function initializeMeals(){
  try{
    const user = await authReady();
    const profileSnapshot = await getDoc(doc(db, 'users', user.uid));
    if(!profileSnapshot.exists()){
      throw new Error('Your Mess profile could not be verified.');
    }
    const profile = profileSnapshot.data();
    userRole = profile.role || userRole;
    canManageMeals = hasMealManagementRole(userRole) &&
      profile.status !== 'disabled' &&
      Boolean(profile.messId);
    sessionStorage.setItem('userRole', userRole || 'viewer');
    if(profile.status){
      sessionStorage.setItem('userStatus', profile.status);
    }
    if(profile.messId){
      sessionStorage.setItem('messId', profile.messId);
    }
    applyMealPermissions();
    await loadMeals();
    if(canManageMeals){
      await loadMembers();
      await refreshPendingMealPanel();
      await syncPendingMealEntries();
    }
  }catch(error){
    applyMealPermissions();
    showMealError('initialize meals', error);
  }
}

void initializeMeals();

console.log(
'Smart Mess BD ERP Meals Enterprise Loaded'
);
