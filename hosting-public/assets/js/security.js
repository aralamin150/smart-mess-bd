const userRole =

localStorage.getItem('userRole');

/* NOT LOGIN */

if(!userRole){

window.location.href=new URL('../../login.html', document.currentScript.src).href;

}

/* MEMBER BLOCK */

const currentPage =

window.location.pathname;

/* MEMBER */

if(userRole === 'member'){

if(

currentPage.includes('members') ||

currentPage.includes('expenses') ||

currentPage.includes('users') ||

currentPage.includes('settings')

){

alert(

'Access Denied'

);

window.location.href='../../dashboard.html';

}

}

/* MANAGER */

if(userRole === 'manager'){

if(

currentPage.includes('users')

){

alert(

'Only Admin Access'

);

window.location.href='../../dashboard.html';

}

}
