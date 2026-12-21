import {
db
}
from '../../firebase/firebase-config.js';

import {
collection,
doc,
getDoc,
getDocs
}
from "../../firebase/tenant-data.js";

/* ELEMENTS */

const memberSelect =
document.getElementById('memberSelect');

const loadReportBtn =
document.getElementById('loadReportBtn');

const memberReportResult =
document.getElementById('memberReportResult');

const rName =
document.getElementById('rName');

const rMobile =
document.getElementById('rMobile');

const rRoom =
document.getElementById('rRoom');

const rRent =
document.getElementById('rRent');

const rAdvance =
document.getElementById('rAdvance');

const rDue =
document.getElementById('rDue');

const rBua =
document.getElementById('rBua');
const rMeals =
document.getElementById('rMeals');

const rFoodBill =
document.getElementById('rFoodBill');

const rFixedBill =
document.getElementById('rFixedBill');

const rFinalDue =
document.getElementById('rFinalDue');

const invoiceBtn =
document.getElementById('invoiceBtn');

const printMemberBtn =
document.getElementById('printMemberBtn');

/* LOAD MEMBERS */

async function loadMembers(){

const snapshot =
await getDocs(
collection(db,'members')
);

memberSelect.innerHTML =
'<option value="">Choose Member</option>';

snapshot.forEach((doc)=>{

const member = doc.data();

memberSelect.innerHTML += `

<option value="${doc.id}">
${member.name}
</option>

`;

});

}

/* GENERATE REPORT */

async function generateReport(){

const selectedMember =
memberSelect.value;

if(!selectedMember){

alert(
'Select Member First'
);

return;

}

const [snapshot, depositSnapshot, settingsSnapshot] = await Promise.all([
  getDocs(collection(db,'members')),
  getDocs(collection(db,'deposits')),
  getDoc(doc(db,'settings','mess_settings'))
]);
const settings = settingsSnapshot.exists() ? settingsSnapshot.data() : {};
const periodId = settings.activeCurrencyPeriodId || settings.lastClosedCurrencyPeriodId || null;
const currencySymbol = typeof settings.currency === "string" ? settings.currency : "৳";

snapshot.forEach((doc)=>{

const member = doc.data();

if(doc.id === selectedMember){
  const advanceCents = periodId
    ? depositSnapshot.docs.reduce((sum, item)=>{
        const record = item.data();
        if(record.currencyPeriodId !== periodId || record.memberId !== doc.id) return sum;
        const cents = Number.isSafeInteger(record.amountCents)
          ? record.amountCents
          : Math.round(Number(record.amount || 0) * 100);
        return sum + cents;
      }, 0)
    : Math.round(Number(member.advance || 0) * 100);

rName.innerText =
member.name || '';

rMobile.innerText =
member.mobile || '';

rRoom.innerText =
member.room || '';

rRent.innerText =
periodId ? 'Unavailable — period currency not recorded' : (member.rent || 0) + ' ' + currencySymbol;

rAdvance.innerText =
(advanceCents / 100).toFixed(2) + ' ' + currencySymbol;

rDue.innerText =
periodId ? 'Unavailable — period currency not recorded' : (member.due || 0) + ' ' + currencySymbol;

rBua.innerText =

member.cookBill === 'yes'

? 'Applicable'

: 'Not Applicable';

rMeals.innerText = '--';

rFoodBill.innerText = '--';

rFixedBill.innerText = '--';

rFinalDue.innerText = '--';

invoiceBtn.href =
`invoice.html?member=${encodeURIComponent(member.name || '')}`;

memberReportResult.style.display =
'block';

}

});

}

/* EVENT */

loadReportBtn.addEventListener(
'click',
generateReport
);

/* INIT */

loadMembers();

printMemberBtn.addEventListener(
'click',
()=>window.print()
);