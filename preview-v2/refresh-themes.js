(()=>{
  'use strict';
  const select=document.getElementById('designChoice');
  if(!select)return;
  const valid=['boutique','compact','editorial'];
  const params=new URLSearchParams(location.search);
  const initial=params.get('design')||localStorage.getItem('deadend-preview-design')||'boutique';
  function apply(v){
    if(!valid.includes(v))v='boutique';
    document.body.dataset.design=v;
    select.value=v;
    localStorage.setItem('deadend-preview-design',v);
    const u=new URL(location.href);u.searchParams.set('design',v);history.replaceState(null,'',u);
  }
  select.addEventListener('change',()=>apply(select.value));
  apply(initial);
})();
