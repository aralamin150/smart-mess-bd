import {
db
}
from '../../firebase/firebase-config.js';

import {
collection,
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

<option value="${member.name}">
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

const snapshot =
await getDocs(
collection(db,'members')
);

snapshot.forEach((doc)=>{

const member = doc.data();

if(
member.name === selectedMember
){

rName.innerText =
member.name || '';

rMobile.innerText =
member.mobile || '';

rRoom.innerText =
member.room || '';

rRent.innerText =
(member.rent || 0) + ' ৳';

rAdvance.innerText =
(member.advance || 0) + ' ৳';

rDue.innerText =
(member.due || 0) + ' ৳';

rBua.innerText =

member.cookBill === 'yes'

? 'Applicable'

: 'Not Applicable';

rMeals.innerText = '--';

rFoodBill.innerText = '--';

rFixedBill.innerText = '--';

rFinalDue.innerText = '--';

invoiceBtn.href =
`invoice.html?member=${member.name}`;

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