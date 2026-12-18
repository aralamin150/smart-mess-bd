/* =========================
   SMART MESS BD UTILITIES
========================= */

/* FORMAT DATE */

export function formatDate(date){

const newDate = new Date(date);

return newDate.toLocaleDateString('en-BD',{

year:'numeric',

month:'short',

day:'numeric'

});

}

/* FORMAT CURRENCY */

export function formatCurrency(amount){

return Number(amount).toLocaleString() + ' ৳';

}

/* GENERATE RANDOM ID */

export function generateID(){

return Math.floor(

100000 + Math.random() * 900000

);

}

/* CHECK EMPTY VALUE */

export function isEmpty(value){

return value === '' ||

value === null ||

value === undefined;

}

/* CONFIRM DELETE */

export function confirmDelete(message){

return confirm(message);

}

/* VALIDATE NUMBER */

export function isNumber(value){

return !isNaN(value);

}

/* GET CURRENT MONTH */

export function currentMonth(){

const months = [

'January',
'February',
'March',
'April',
'May',
'June',
'July',
'August',
'September',
'October',
'November',
'December'

];

const today = new Date();

return months[today.getMonth()];

}

/* GET CURRENT YEAR */

export function currentYear(){

return new Date().getFullYear();

}

/* SHOW CONSOLE BRAND */

console.log(

'Smart Mess BD Utilities Loaded'

);