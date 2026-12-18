import { db }
from "../../firebase/firebase-config.js";

import {
collection,
getDocs,
query,
where
}
from "../../firebase/tenant-data.js";


// ======================
// URL PARAMETER
// ======================

const params =
new URLSearchParams(
window.location.search
);

const receiptNo =
params.get("receipt");


// ======================
// ELEMENTS
// ======================

const receiptNoEl =
document.getElementById("receiptNo");

const trxNoEl =
document.getElementById("trxNo");

const receiptDateEl =
document.getElementById("receiptDate");

const receiptTimeEl =
document.getElementById("receiptTime");

const memberEl =
document.getElementById("member");

const methodEl =
document.getElementById("method");

const trxidEl =
document.getElementById("trxid");

const amountEl =
document.getElementById("amount");

const previousDueEl =
document.getElementById("previousDue");

const advanceEl =
document.getElementById("advance");

const currentDueEl =
document.getElementById("currentDue");

const qrBox =
document.getElementById("qrcode");

const receiptStatusEl =
document.getElementById("receiptStatus");

document.body.dataset.reportReady = "false";

function markReceiptUnavailable(){
[
receiptNoEl,
trxNoEl,
receiptDateEl,
receiptTimeEl,
memberEl,
methodEl,
trxidEl,
amountEl,
previousDueEl,
advanceEl,
currentDueEl,
receiptStatusEl
].forEach((element)=>{
if(element){
element.textContent = "—";
}
});
if(qrBox){
qrBox.replaceChildren();
}
}

// ======================
// LOAD RECEIPT
// ======================

async function loadReceipt(){

if(!receiptNo){

markReceiptUnavailable();
alert("Receipt Not Found");
return;

}

try{

const q = query(

collection(
db,
"deposits"
),

where(
"receiptNo",
"==",
receiptNo
)

);

const snapshot =
await getDocs(q);

if(snapshot.empty){

markReceiptUnavailable();
alert("Receipt Data Not Found");
return;

}

snapshot.forEach(

(doc)=>{

const data =
doc.data();

receiptNoEl.innerText =
data.receiptNo || "-";

trxNoEl.innerText =
data.trxId || "-";

receiptDateEl.innerText =
data.date || "-";

receiptTimeEl.innerText =
new Date().toLocaleTimeString();

memberEl.innerText =
data.member || "-";

methodEl.innerText =
data.method || "-";

trxidEl.innerText =
data.trxId || "-";

receiptStatusEl.innerText =
data.status || "PAID";

amountEl.innerText =
(data.amount || 0)
+ " ৳";

previousDueEl.innerText =
(data.previousDue || 0)
+ " ৳";

advanceEl.innerText =
(data.advance || 0)
+ " ৳";

currentDueEl.innerText =
(data.currentDue || 0)
+ " ৳";


// ======================
// QR CODE
// ======================

if(
qrBox &&
typeof QRCode !==
"undefined"
){

qrBox.innerHTML = "";

new QRCode(

qrBox,

{

text:

"Receipt : "
+

(data.receiptNo || "-")

+

"\nTRX : "

+

(data.trxId || "-")

+

"\nMember : "

+

(data.member || "-")

+

"\nAmount : "

+

(data.amount || 0)

+

"\nStatus : " +
(data.status || "PAID"),

width:80,

height:80

}

);

}

}

);

document.body.dataset.reportReady = "true";
window.dispatchEvent(new Event("reportDataReady"));
maybeAutoPrint();

}catch(error){

console.error(error);
markReceiptUnavailable();

alert(`Receipt Load Failed: ${error.message}`);

}

}


// ======================
// AUTO PRINT
// ======================

const autoPrint =
params.get(
"print"
);

function maybeAutoPrint(){
if(
autoPrint === "true" &&
document.body.dataset.reportReady === "true"
){
window.setTimeout(()=>window.print(), 800);
}
}


// ======================
// INIT
// ======================

loadReceipt();

console.log(
"Receipt System Ready v5.3"
);