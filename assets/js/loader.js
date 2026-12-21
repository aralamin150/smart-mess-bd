window.addEventListener('load',()=>{
  const loader = document.getElementById('loader');
  if(!loader){
    return;
  }

  // Dashboard content stays hidden until Firebase verifies the signed-in account.
  // Do not remove its only visible loading UI while that check is still pending.
  if(document.body.classList.contains('dashboard-auth-pending')){
    return;
  }

  setTimeout(()=>{
    loader.style.display='none';
  },800);
});
