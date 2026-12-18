import { db }
from "../../firebase/firebase-config.js";

import {
doc,
getDoc
}
from "../../firebase/tenant-data.js";

async function loadReportBranding(){

const header =
document.getElementById(
"reportHeader"
);

if(!header) return;

header.innerHTML = `

<div class="text-center mb-4">

<img
id="reportLogo"
width="80">

<h2 id="reportMessName"></h2>

<p id="reportAddress"></p>

<p id="reportContact"></p>

<hr>

</div>

`;

const snap =
await getDoc(
doc(
db,
"settings",
"mess_settings"
)
);

if(!snap.exists()) return;

const s = snap.data();

document.getElementById(
"reportMessName"
).innerText =
s.messName || "";

document.getElementById(
"reportAddress"
).innerText =
s.address || "";

document.getElementById(
"reportContact"
).innerText =

`${s.contactNumber || ""}
 | ${s.email || ""}`;

if(s.logo){

document.getElementById(
"reportLogo"
).src = s.logo;

}

}

loadReportBranding();