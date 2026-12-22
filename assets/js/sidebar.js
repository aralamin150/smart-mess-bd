(function(){
  const script = document.currentScript;
  const desktopSidebar = script.hasAttribute('data-desktop-sidebar');
  const appRoot = new URL('../../', script.src);
  const mobileLayout = window.matchMedia('(max-width: 991.98px)');
  const items = [
    ['🏠 Dashboard', 'dashboard.html'],
    ['👥 Members', 'pages/members/members.html'],
    ['🍛 Meals', 'pages/meals/meals.html'],
    ['💰 Expenses', 'pages/expenses/expenses.html'],
    ['📄 Bills', 'pages/reports/Bills.html'],
    ['📊 Reports', 'pages/reports/reports.html'],
    ['💳 Deposit', 'pages/deposits/deposit.html'],
    ['🛒 Bazar Duty', 'pages/bazar-duty/bazar-duty.html'],
    ['🍽️ Menu', 'pages/menu/menu.html'],
    ['🔐 Users', 'pages/users/users.html', 'usersMenu'],
    ['⚙️ Settings', 'pages/settings/settings.html', 'settingsMenu'],
    ['🛠️ Admin Dashboard', 'admin-dashboard.html', 'adminDashboardMenu'],
    ['👤 Admin Users', 'admin-users.html', 'adminDashboardMenu'],
    ['🧾 Admin Activity', 'admin-activity.html', 'adminDashboardMenu'],
    ['👨‍💻 Developer', 'developer.html']
  ];
  const role = sessionStorage.getItem('userRole') || localStorage.getItem('userRole');
  if(!desktopSidebar && !role){
    return;
  }

  const header = document.createElement('div');
  header.className = 'mobile-navbar';
  header.innerHTML = `
    <span>Smart Mess BD</span>
    <button type="button" id="menuBtn" aria-controls="sidebar" aria-expanded="false">
      <span aria-hidden="true">☰</span> Menu
    </button>
  `;
  const sidebar = document.createElement('dialog');
  sidebar.id = 'sidebar';
  sidebar.className = 'sidebar';
  sidebar.setAttribute('aria-label', 'Main navigation');
  sidebar.innerHTML = `
    <button type="button" class="sidebar-close btn btn-outline-light" aria-label="Close navigation">×</button>
    <div class="logo-section text-center">
      <img class="mb-3 logo" width="90" alt="">
      <h3>Smart Mess BD</h3>
      <p>Professional Cloud ERP</p>
    </div>
    <nav aria-label="Main">
      <ul class="nav flex-column mt-4"></ul>
    </nav>
  `;
  sidebar.querySelector('img').src = new URL('assets/images/logo.png', appRoot);
  const links = sidebar.querySelector('ul');
  for(const [label, path, adminMenuId] of items){
    const item = document.createElement('li');
    item.className = 'nav-item';
    if(adminMenuId){
      item.id = adminMenuId;
      item.classList.toggle('d-none', role !== 'admin');
    }
    const link = document.createElement('a');
    link.className = 'nav-link';
    link.href = new URL(path, appRoot);
    link.textContent = label;
    if(link.pathname === location.pathname){
      link.classList.add('active');
      link.setAttribute('aria-current', 'page');
    }
    item.append(link);
    links.append(item);
  }
  const bottomNav = document.createElement('nav');
  bottomNav.className = 'mobile-bottom-nav';
  bottomNav.setAttribute('aria-label', 'Quick navigation');
  const bottomItems = [
    ['⌂', 'Home', 'dashboard.html'],
    ['🍛', 'Meals', 'pages/meals/meals.html'],
    ['🛒', 'Bazar', 'pages/bazar-duty/bazar-duty.html'],
    ['৳', 'Deposit', 'pages/deposits/deposit.html']
  ];
  for(const [icon, label, path] of bottomItems){
    const link = document.createElement('a');
    link.className = 'mobile-bottom-link';
    link.href = new URL(path, appRoot);
    const glyph = document.createElement('span');
    glyph.className = 'mobile-bottom-icon';
    glyph.setAttribute('aria-hidden', 'true');
    glyph.textContent = icon;
    const caption = document.createElement('span');
    caption.textContent = label;
    link.append(glyph, caption);
    if(link.pathname === location.pathname){
      link.classList.add('active');
      link.setAttribute('aria-current', 'page');
    }
    bottomNav.append(link);
  }
  const moreButton = document.createElement('button');
  moreButton.type = 'button';
  moreButton.className = 'mobile-bottom-link mobile-bottom-more';
  moreButton.innerHTML = '<span class="mobile-bottom-icon" aria-hidden="true">☰</span><span>More</span>';
  bottomNav.append(moreButton);

  document.body.prepend(header, sidebar);

  document.body.append(bottomNav);

  const menuButton = header.querySelector('button');
  const closeButton = sidebar.querySelector('button');
  function setMenuOpen(open){
    if(open){
      sidebar.showModal();
      closeButton.focus();
    }else{
      sidebar.close();
    }
    menuButton.setAttribute('aria-expanded', String(open));
    document.body.classList.toggle('mobile-menu-open', open);
  }

  function syncLayout(){
    if(mobileLayout.matches){
      if(sidebar.open) sidebar.close();
      sidebar.style.display = "";
      header.hidden = false;
    }else if(desktopSidebar){
      header.hidden = true;
      sidebar.style.display = "block";
      if(!sidebar.open){
        try{ sidebar.show(); }catch(error){ sidebar.setAttribute("open",""); }
      }
    }else{
      header.hidden = false;
      if(sidebar.open) sidebar.close();
    }
    menuButton.setAttribute("aria-expanded", String(mobileLayout.matches && sidebar.open));
    document.body.classList.toggle("mobile-menu-open", mobileLayout.matches && sidebar.open);
  }

  menuButton.addEventListener('click', ()=>setMenuOpen(true));
  moreButton.addEventListener('click', ()=>setMenuOpen(true));
  closeButton.addEventListener('click', ()=>setMenuOpen(false));
  sidebar.addEventListener('cancel', (event)=>{
    event.preventDefault();
    setMenuOpen(false);
  });
  sidebar.addEventListener('click', (event)=>{
    if(!mobileLayout.matches){
      return;
    }
    const { left, right, top, bottom } = sidebar.getBoundingClientRect();
    const outside = event.target === sidebar &&
      (event.clientX < left || event.clientX > right ||
       event.clientY < top || event.clientY > bottom);
    if(outside || event.target.closest('a')){
      setMenuOpen(false);
    }
  });
  mobileLayout.addEventListener('change', syncLayout);
  async function loadDynamicMenuRegistry(){
    try{
      const [{auth,db},{onAuthStateChanged},{doc,getDoc}] = await Promise.all([
        import('../../firebase/firebase-config.js'),
        import('https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js'),
        import('https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js')
      ]);
      onAuthStateChanged(auth, async(user)=>{
        if(!user || !user.emailVerified) return;
        try{
          const snapshot = await getDoc(doc(db,'system','uiRegistry'));
          if(!snapshot.exists()) return;
          const tokenResult = await user.getIdTokenResult();
          const role = tokenResult.claims.globalAdmin === true
            ? 'admin'
            : sessionStorage.getItem('userRole') || localStorage.getItem('userRole') || 'viewer';
          const entries = (Array.isArray(snapshot.data().menus) ? snapshot.data().menus : [])
            .filter(entry=>entry && entry.enabled === true && Array.isArray(entry.roles) && entry.roles.includes(role))
            .sort((a,b)=>(Number(a.order)||0)-(Number(b.order)||0));
          if(!entries.length) return;
          links.replaceChildren();
          const visibleIds = new Set(entries.map(entry=>entry.id));
          const nodes = new Map();
          for(const entry of entries){
            const item = document.createElement('li');
            item.className = 'nav-item';
            item.dataset.menuId = entry.id;
            const link = document.createElement('a');
            link.className = 'nav-link';
            link.href = new URL(entry.path, appRoot);
            link.textContent = (entry.icon ? entry.icon + ' ' : '') + entry.label;
            if(link.pathname === location.pathname){
              link.classList.add('active');
              link.setAttribute('aria-current','page');
            }
            item.append(link);
            nodes.set(entry.id,item);
          }
          for(const entry of entries){
            const item = nodes.get(entry.id);
            if(entry.parentId && visibleIds.has(entry.parentId)){
              const parentItem = nodes.get(entry.parentId);
              let submenu = parentItem.querySelector(':scope > ul');
              if(!submenu){
                submenu = document.createElement('ul');
                submenu.className = 'nav flex-column ms-3';
                parentItem.append(submenu);
                parentItem.classList.add('has-submenu');
              }
              submenu.append(item);
            }else if(!entry.parentId){
              links.append(item);
            }
          }
        }catch(error){ console.warn('Dynamic menu registry could not be loaded.',error); }
      });
    }catch(error){ console.warn('Dynamic menu support is unavailable.',error); }
  }
  loadDynamicMenuRegistry();
  syncLayout();
})();
