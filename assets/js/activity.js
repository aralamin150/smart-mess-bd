import { auth, db } from '../../firebase/firebase-config.js';

import {
collection,
addDoc,
serverTimestamp,
getDocs,
query,
orderBy,
currentMessId
}
from "../../firebase/tenant-data.js";

window.saveActivity = async function(action){

try{

const username =
localStorage.getItem('username')
|| 'Unknown';

const role =
localStorage.getItem('userRole')
|| 'Member';

const device =
/Mobi|Android/i.test(navigator.userAgent)
? 'Mobile'
: 'Desktop';

await addDoc(
collection(db,'activities'),
{
action,
username,
role,
device,
time:new Date().toLocaleString('en-GB'),
createdAt:serverTimestamp()
}
);

console.log('Activity Saved');

}catch(error){

console.error(
'Activity Save Error:',
error
);

}

}
export async function loadActivities(){

const activityList =
document.getElementById('activityList');

if(!activityList) return;

const requestUid = auth.currentUser?.uid;
const requestMessId = currentMessId();
if(!requestUid) return;

const snapshot = await getDocs(
query(
collection(db,'activities'),
orderBy('createdAt','desc')
)
);

if(
auth.currentUser?.uid !== requestUid ||
currentMessId() !== requestMessId
){
return;
}

const activities = [];

snapshot.forEach(doc=>{

activities.push(doc.data());

});

let currentPage = 1;
const perPage = 10;

function renderPage(){

const start =
(currentPage - 1) * perPage;

const end =
start + perPage;

const pageData =
activities.slice(start,end);

activityList.innerHTML = '';
if(pageData.length === 0){
    activityList.innerHTML =
    '<div class="menu-item">No Activity Found</div>';
    return;
}
pageData.forEach(item=>{

activityList.innerHTML += `

<div class="menu-item">

<div style="font-weight:700;">
${item.action || ''}
</div>

<div style="font-size:13px;">
👤 ${item.username || ''}
 | 🛡️ ${item.role || ''}
 | 💻 ${item.device || ''}
</div>

<div style="font-size:12px;color:#666;">
🕒 ${item.time || ''}
</div>

</div>

`;

});
const totalPages = Math.max(
1,
Math.ceil(activities.length / perPage)
);

document.getElementById('activityPageInfo').innerText =
`Page ${currentPage} of ${totalPages}`;

document.getElementById('prevActivityBtn').disabled =
(currentPage === 1);

document.getElementById('nextActivityBtn').disabled =
(currentPage === totalPages);

}

document.getElementById(
'prevActivityBtn'
).onclick = ()=>{

if(currentPage > 1){

currentPage--;

renderPage();

}

};

document.getElementById(
'nextActivityBtn'
).onclick = ()=>{

if(currentPage <
Math.ceil(
activities.length / perPage
)){

currentPage++;

renderPage();

}

};

renderPage();

}
window.loadActivities = loadActivities;

