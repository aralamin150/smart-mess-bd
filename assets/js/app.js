/* =========================
   SMART MESS BD MAIN APP
========================= */

/* PAGE LOADER */

window.addEventListener('load',()=>{

const loader = document.getElementById('loader');

if(loader){

setTimeout(()=>{

loader.classList.add('hide-loader');

},800);

}

});

/* DARK MODE */

const darkBtn = document.getElementById('darkModeBtn');

if(darkBtn){

darkBtn.addEventListener('click',()=>{

document.body.classList.toggle('dark-mode');

if(document.body.classList.contains('dark-mode')){

localStorage.setItem('theme','dark');

}else{

localStorage.setItem('theme','light');

}

});

}

/* LOAD SAVED THEME */

window.addEventListener('DOMContentLoaded',()=>{

const theme = localStorage.getItem('theme');

if(theme === 'dark'){

document.body.classList.add('dark-mode');

}

});

/* MOBILE SIDEBAR */

const menuBtn = document.getElementById('menuBtn');

const sidebar = document.getElementById('sidebar');

if(menuBtn){

menuBtn.addEventListener('click',()=>{

sidebar.classList.toggle('active');

});

}

/* TOAST NOTIFICATION */

window.showToast = function(

message,
type='success'

){

const toast = document.createElement('div');

toast.className = `toast-box ${type}`;

toast.innerHTML = message;

document.body.appendChild(toast);

setTimeout(()=>{

toast.classList.add('show');

},100);

setTimeout(()=>{

toast.remove();

},3000);

}

/* FORMAT CURRENCY */

window.formatCurrency = function(amount){

return Number(amount).toLocaleString() + ' ৳';

}

/* LOGOUT */

window.logout = function(){

localStorage.clear();

window.location.href='login.html';

}

/* CURRENT YEAR */

const currentYear = new Date().getFullYear();

console.log(

'Smart Mess BD Running - ' + currentYear

);