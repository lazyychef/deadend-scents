(() => {
  'use strict';
  // Shared admin-only environment marker. No API or business logic changes.
  document.documentElement.classList.add('deadend-admin-identity');
  if(!document.title.startsWith('ADMIN | '))document.title='ADMIN | '+document.title;
  const identityStyle=document.createElement('style');
  identityStyle.id='deadend-admin-identity-style';
  identityStyle.textContent=`
    html.deadend-admin-identity{scroll-padding-top:106px}
    .deadend-admin-identity .admin-header,
    .deadend-admin-identity .admin-header.compact{
      background:#192c20!important;color:#fcf3df!important;
      border-bottom:0!important
    }
    .deadend-admin-identity .admin-header h1{color:#fcf3df!important}
    .deadend-admin-identity .admin-header .eyebrow{color:#f6bd36!important}
    .deadend-admin-identity .admin-header .muted{color:#e6dcc6!important}
    .deadend-admin-identity .admin-header .admin-logo{
      border-color:#9c9c7e!important
    }
    .deadend-admin-identity .admin-environment-bar{
      display:flex;align-items:center;justify-content:space-between;
      gap:8px;min-height:34px;padding:0 max(var(--admin-pad,12px),calc((100% - var(--admin-width,1480px))/2));
      background:#efb125;color:#192c20;border-bottom:1px solid #d69914;
      font:800 11px/1.2 Inter,Arial,sans-serif
    }
    .deadend-admin-identity .admin-environment-label{
      display:flex;align-items:center;gap:7px;letter-spacing:.06em;
      white-space:nowrap
    }
    .deadend-admin-identity .admin-environment-label::before{
      content:"";display:block;width:8px;height:8px;flex:none;
      background:#192c20;transform:rotate(45deg)
    }
    .deadend-admin-identity .admin-environment-links{
      display:flex;align-items:center;gap:14px;flex-shrink:0
    }
    .deadend-admin-identity .admin-environment-links a{
      display:inline-flex;align-items:center;min-height:34px;padding:0;
      color:#192c20!important;background:transparent!important;
      font:800 11px/1.2 Inter,Arial,sans-serif;letter-spacing:0;
      text-transform:none;text-decoration:underline;text-underline-offset:3px;
      white-space:nowrap;border:0
    }
    .deadend-admin-identity .admin-environment-links a:hover{
      background:transparent!important;color:#192c20!important;text-decoration-thickness:2px
    }
    .deadend-admin-identity .admin-environment-links a:focus-visible{
      outline:2px solid #192c20;outline-offset:2px
    }
    .deadend-admin-identity .admin-v34-nav .admin-nav-menu{
      max-height:calc(100vh - 120px);max-height:calc(100dvh - 120px)
    }
    @media(max-width:760px){
      html.deadend-admin-identity{scroll-padding-top:100px}
      .deadend-admin-identity .admin-environment-bar{padding:0 10px;gap:5px;font-size:10px}
      .deadend-admin-identity .admin-environment-label{gap:5px;letter-spacing:.025em}
      .deadend-admin-identity .admin-environment-label::before{width:7px;height:7px}
      .deadend-admin-identity .admin-environment-links{gap:9px}
      .deadend-admin-identity .admin-environment-links a{font-size:10px}
      .deadend-admin-identity .admin-v34-nav .admin-nav-menu{
        max-height:calc(100vh - 100px);max-height:calc(100dvh - 100px)
      }
    }
    @media(max-width:320px){
      .deadend-admin-identity .admin-environment-bar{flex-wrap:wrap;gap:0 8px;padding-block:3px}
      .deadend-admin-identity .admin-environment-links{gap:8px}
      html.deadend-admin-identity{scroll-padding-top:116px}
    }
  `;
  document.head.appendChild(identityStyle);
  const page=(location.pathname.split('/').pop()||'index.html').toLowerCase();
  const groups=[
    ['Home', [['index.html','Dashboard','⌂']]],
    ['Orders', [['orders.html','Orders','▣'],['shipping.html','Shipping','✦'],['promotions.html','Promotions','%']]],
    ['Fragrances', [['inventory.html','Inventory','◫'],['add-bottle.html','Add Bottle','＋'],['stocktake.html','Stocktake','⌁']]],
    ['Intelligence', [['daily-pick.html','Daily Pick','🎲'],['intelligence.html','Acquisition','◈'],['buy-scout.html','Buy Scout','⌕'],['inventory-intelligence.html','Stock Intelligence','◎'],['analytics.html','Owner Intelligence','↗']]],
    ['Customers', [['customers.html','Customers','♙']]],
    ['Tools', [['calculator.html','Calculator','∑'],['features.html','Features','★'],['seo.html','SEO','⌕'],['settings.html','Settings','⚙']]]
  ];
  const quick=[
    ['index.html','Dashboard','⌂'],['orders.html','Orders','▣'],['shipping.html','Shipping','✦'],
    ['inventory.html','Inventory','◫'],['add-bottle.html','Add Bottle','＋'],['stocktake.html','Stocktake','⌁'],
    ['daily-pick.html','Daily Pick','🎲'],['intelligence.html','Acquisition','◈'],['buy-scout.html','Buy Scout','⌕']
  ];
  const link=([href,label,icon])=>`<a href="${href}"${page===href?' aria-current="page"':''}><b>${icon}</b><span>${label}</span></a>`;
  const full=groups.map(([group,items])=>`<div class="admin-nav-group"><span class="admin-nav-group-title">${group}</span>${items.map(link).join('')}</div>`).join('');
  const nav=document.createElement('nav');
  nav.className='admin-nav admin-v3-nav admin-v34-nav';
  nav.setAttribute('aria-label','Admin navigation');
  nav.innerHTML=`<div class="admin-nav-inner">
    <div class="admin-nav-brand"><img src="../assets/deadend-logo.png" alt=""><strong>DeadEnd Intelligence</strong></div>
    <div class="admin-nav-quick" aria-label="Quick navigation">${quick.map(link).join('')}</div>
    <button class="admin-nav-toggle" type="button" aria-expanded="false" aria-controls="adminNavMenu"><span>Menu</span><span aria-hidden="true">☰</span></button>
    <div class="admin-nav-menu" id="adminNavMenu">${full}<div class="admin-nav-group admin-nav-external"><span class="admin-nav-group-title">Site</span><a href="../index.html"><b>↗</b><span>Public site</span></a></div></div>
  </div>`;
  const localPreview=['localhost','127.0.0.1','[::1]'].includes(location.hostname);
  const environmentBar=document.createElement('div');
  environmentBar.className='admin-environment-bar';
  environmentBar.innerHTML=localPreview
    ? '<span class="admin-environment-label">ADMIN · LOCAL TEST</span><div class="admin-environment-links"><a href="../">Local shop</a><a href="https://deadendscents.com/" target="_blank" rel="noopener noreferrer">Live site <span aria-hidden="true">↗</span></a><button type="button" id="adminLogout" style="font:inherit;color:inherit;background:none;border:0;text-decoration:underline;cursor:pointer;padding:8px 0">Sign out</button></div>'
    : '<span class="admin-environment-label">ADMIN · LIVE DATABASE</span><div class="admin-environment-links"><a href="../">Live site <span aria-hidden="true">↗</span></a><a href="../preview-v2/">Preview <span aria-hidden="true">↗</span></a><button type="button" id="adminLogout" style="font:inherit;color:inherit;background:none;border:0;text-decoration:underline;cursor:pointer;padding:8px 0">Sign out</button></div>';

  nav.prepend(environmentBar);
  environmentBar.querySelector('#adminLogout').onclick=()=>window.DeadEndAdminAuth.logout();
  const header=document.querySelector('.admin-header');
  if(header)header.insertAdjacentElement('afterend',nav);else document.body.insertAdjacentElement('afterbegin',nav);
  const toggle=nav.querySelector('.admin-nav-toggle');
  const close=()=>{nav.classList.remove('is-open');toggle?.setAttribute('aria-expanded','false');};
  toggle?.addEventListener('click',e=>{e.stopPropagation();const open=nav.classList.toggle('is-open');toggle.setAttribute('aria-expanded',String(open));});
  nav.querySelector('.admin-nav-menu')?.addEventListener('click',e=>{if(e.target.closest('a'))close();});
  document.addEventListener('click',e=>{if(!nav.contains(e.target))close();});
  document.addEventListener('keydown',e=>{if(e.key==='Escape')close();});

  const badge=document.createElement('div');badge.className='admin-data-badge';badge.innerHTML='<span class="data-dot"></span><span class="data-copy">Data ready</span><button type="button" title="Refresh live data">↻</button>';
  document.body.appendChild(badge);
  const copy=badge.querySelector('.data-copy');
  const show=(source,time)=>{const ago=time?Math.max(0,Math.round((Date.now()-time)/60000)):0;if(source==='cache')copy.textContent=`Cached · ${ago<1?'just now':ago+'m ago'}`;else if(source==='live')copy.textContent='Live data · just now';else if(source==='refreshing')copy.textContent='Refreshing…';};
  window.addEventListener('deadend:data-status',e=>show(e.detail?.source,e.detail?.time));
  badge.querySelector('button').addEventListener('click',()=>{window.DeadEndAdminData?.freshFor();location.reload();});
})();
