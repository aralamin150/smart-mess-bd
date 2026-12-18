import { db }
from '../../firebase/firebase-config.js';

import {
collection,
getDocs
}
from "../../firebase/tenant-data.js";

async function loadDueReport(){
  const tableBody = document.getElementById('dueTableBody');
  tableBody.innerHTML = '';

  try{
    const memberSnapshot = await getDocs(collection(db, 'members'));
    memberSnapshot.forEach((memberDoc)=>{
      const member = memberDoc.data();
      const invoiceUrl = `invoice.html?member=${encodeURIComponent(member.name || '')}`;
      tableBody.insertAdjacentHTML('beforeend', `
        <tr>
          <td>${escapeHtml(member.name || '')}</td>
          <td>${escapeHtml(member.mobile || '')}</td>
          <td>${escapeHtml(member.room || '')}</td>
          <td>Unavailable</td>
          <td><span class="badge bg-secondary">Unavailable</span></td>
          <td><a href="${invoiceUrl}" class="btn btn-primary btn-sm">Invoice</a></td>
        </tr>
      `);
    });

    document.getElementById('totalDueAmount').innerText = 'Unavailable';
    document.getElementById('totalDueMembers').innerText = 'Unavailable';
    document.getElementById('totalClearMembers').innerText = 'Unavailable';
    document.getElementById('todayDue').innerText = 'Unavailable';
  }catch(error){
    console.error('Unable to load due report:', error);
    tableBody.innerHTML =
      '<tr><td colspan="6">Due report could not be loaded</td></tr>';
    if(typeof window.showToast === 'function'){
      window.showToast(error.message || 'Due report could not be loaded', 'error');
    }
  }
}

loadDueReport();
document
.getElementById('searchInput')
.addEventListener('keyup',()=>{

const value =
document
.getElementById('searchInput')
.value
.toLowerCase();

document
.querySelectorAll('#dueTableBody tr')
.forEach(row=>{

row.style.display =
row.innerText
.toLowerCase()
.includes(value)
? ''
: 'none';

});

});

window.exportDueCSV = function(){

let csv = [];

const rows =
document.querySelectorAll('table tr');

rows.forEach((row)=>{

const cols =
row.querySelectorAll('td, th');

let rowData = [];

cols.forEach((col)=>{

rowData.push(
`"${col.innerText}"`
);

});

csv.push(
rowData.join(',')
);

});

const csvFile =
new Blob(

[csv.join('\n')],

{

type:'text/csv'

}

);

const downloadLink =
document.createElement('a');

downloadLink.download =
'Smart-Mess-Due-Report.csv';

downloadLink.href =
window.URL.createObjectURL(
csvFile
);

downloadLink.style.display =
'none';

document.body.appendChild(
downloadLink
);

downloadLink.click();

};

window.showDueOnly = function(){

document
.querySelectorAll('#dueTableBody tr')
.forEach((row)=>{

const status =
row.cells[4]
.innerText
.trim();

if(status === 'Due'){

row.style.display = '';

}else{

row.style.display = 'none';

}

});

};
window.showAllMembers = function(){

document
.querySelectorAll('#dueTableBody tr')
.forEach((row)=>{

row.style.display = '';

});

};

function escapeHtml(value){
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}