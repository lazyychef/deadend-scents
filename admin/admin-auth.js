/* DeadEnd Admin V3.11. All credentials are confined to POST bodies to the configured Apps Script URL. */
(() => {
  'use strict';
  const STORE='deadend-admin-v311:session', originalFetch=window.fetch.bind(window);
  const pages=new Set(['index.html','add-bottle.html','analytics.html','buy-scout.html','calculator.html','customers.html','daily-pick.html','quick-log.html','features.html','intelligence.html','inventory-intelligence.html','inventory.html','orders.html','promotions.html','seo.html','settings.html','shipping.html','stocktake.html']);
  const isLogin=location.pathname.endsWith('/login.html');
  const currentPage=()=>{const name=location.pathname.split('/').pop()||'index.html';return pages.has(name)?name:'index.html';};
  const returnPage=()=>{const name=new URL(location.href).searchParams.get('next')||'index.html';return pages.has(name)?name:'index.html';};
  const tokenValid=t=>typeof t==='string'&&/^[a-f0-9]{64}$/.test(t);
  const secureRandom=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
  const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  let configPromise, session=null, timer=null, ready=Promise.resolve(), leaving=false;
  function cleanupLegacy(){
    try{
      for(const k of Object.keys(sessionStorage))if(k.startsWith('deadend-admin-v3:')||k==='deadend-usage2027:tab-session:v1')sessionStorage.removeItem(k);
      localStorage.removeItem('deadend.orders.cache.v1');
    }catch(_){}
  }
  cleanupLegacy();
  function readSession(){
    try{const r=JSON.parse(sessionStorage.getItem(STORE)||'null');if(r&&tokenValid(r.token)&&Number.isFinite(r.expiresAt)&&r.expiresAt>Date.now()&&r.expiresAt<=Date.now()+12*3600000+300000&&typeof r.endpoint==='string')return r;}catch(_){}
    return null;
  }
  function clearSession(){
    session=null;clearTimeout(timer);
    try{sessionStorage.removeItem(STORE);sessionStorage.removeItem('deadendAddBottlePrefill');}catch(_){}
    cleanupLegacy();window.DeadEndAdminData?.clear();
  }
  function gate(on){
    document.documentElement.classList.toggle('admin-auth-pending',on);
  }
  function goLogin(){
    if(leaving)return;leaving=true;gate(true);clearSession();
    location.replace('login.html?next='+encodeURIComponent(currentPage()));
  }
  function expire(){if(!isLogin)goLogin();else clearSession();}
  function scheduleExpiry(){clearTimeout(timer);if(session)timer=setTimeout(expire,Math.max(0,session.expiresAt-Date.now()));}
  function endpoint(){
    if(!configPromise)configPromise=originalFetch('../settings.json',{cache:'no-store',credentials:'same-origin',referrerPolicy:'no-referrer'}).then(async r=>{
      if(!r.ok)throw Error('Admin settings could not load.');
      const config=await r.json(), url=new URL(config.adminWriteEndpoint);
      if(url.protocol!=='https:'||url.hostname!=='script.google.com'||url.port||url.username||url.password||url.search||url.hash||!/^\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url.pathname))throw Error('Admin endpoint is not a valid Apps Script deployment.');
      return url.href;
    });
    return configPromise;
  }
  async function transport(payload,options={}){
    const ep=await endpoint(), id='adm311_'+secureRandom();
    const ctrl=new AbortController(), signal=ctrl.signal;
    const caller=options.signal;
    const abort=()=>ctrl.abort();if(caller?.aborted)abort();else caller?.addEventListener('abort',abort,{once:true});
    const deadline=Date.now()+(options.timeout||65000), deadlineTimer=setTimeout(abort,Math.max(1,deadline-Date.now()));
    const body=new URLSearchParams({payload:JSON.stringify({...payload,requestId:id})});
    try{
      // Apps Script redirects ContentService; the opaque POST may have succeeded even
      // when the browser cannot read its response. Never resend the POST automatically.
      try{
        await originalFetch(ep,{method:'POST',mode:'no-cors',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',headers:{'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8'},body:body.toString(),signal});
      }catch(e){if(signal.aborted)throw e;}
      let lastError='';
      while(Date.now()<deadline&&!signal.aborted){
        try{
          const url=new URL(ep);url.searchParams.set('action','adminReceipt');url.searchParams.set('requestId',id);url.searchParams.set('t',String(Date.now()));
          const response=await originalFetch(url.href,{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',redirect:'follow',signal});
          if(!response.ok)throw Error('API HTTP '+response.status);
          const data=await response.json();
          if(data.status==='complete'||data.status==='error')return data;
          if(data.status!=='waiting'&&data.status!=='processing')lastError='Unexpected API version.';
        }catch(e){if(signal.aborted)throw e;lastError='Could not read secure response.';}
        await sleep(600);
      }
      throw Error((lastError?lastError+' ':'')+'The server did not confirm this request. Refresh before retrying a save.');
    }finally{clearTimeout(deadlineTimer);caller?.removeEventListener('abort',abort);}
  }
  function checkResult(result){
    if(result.code==='UNAUTHORIZED'){
      if(!isLogin)goLogin();else clearSession();
      throw Error('Your admin session expired. Sign in again.');
    }
    return result;
  }
  async function login(key,remember){
    const ep=await endpoint(), token=secureRandom();
    const data=await transport({action:'adminLogin',key,sessionToken:token,remember:!!remember});
    if(!data.ok||data.version!=='3.11'||!Number.isFinite(data.expiresAt))throw Error(data.error||'The secure backend is not available.');
    session={token,expiresAt:data.expiresAt,endpoint:ep};
    try{sessionStorage.setItem(STORE,JSON.stringify(session));if(!readSession())throw Error('Session could not be saved.');}catch(e){
      try{await transport({action:'adminLogout',sessionToken:token},{timeout:10000});}catch(_){}
      clearSession();throw Error('Allow session storage in your browser to sign in.');
    }
    scheduleExpiry();location.replace(returnPage());
  }
  async function verify(){
    session=readSession();
    if(!session){goLogin();throw Error('Sign in required.');}
    const ep=await endpoint();
    if(session.endpoint!==ep){goLogin();throw Error('Admin endpoint changed. Sign in again.');}
    const response=checkResult(await transport({action:'adminCheck',sessionToken:session.token},{timeout:30000}));
    if(!response.ok||response.version!=='3.11'||!Number.isFinite(response.expiresAt))throw Error('Secure backend did not confirm your session.');
    session.expiresAt=response.expiresAt;
    sessionStorage.setItem(STORE,JSON.stringify(session));
    scheduleExpiry();gate(false);
    document.getElementById('adminAuthNotice')?.remove();
  }
  async function request(payload,opts={}){
    await ready;
    if(!session||session.expiresAt<=Date.now()){goLogin();throw Error('Sign in required.');}
    const data=checkResult(await transport({...payload,sessionToken:session.token},opts));
    if(!session||session.expiresAt<=Date.now())throw Error('Session expired.');
    return data;
  }
  async function logout(){
    const old=session;gate(true);
    // Clear immediately on this device. Try server revocation, even if network fails.
    clearSession();
    if(old){try{
      const data=await transport({action:'adminLogout',sessionToken:old.token},{timeout:12000});
      if(!data.ok&&data.code!=='UNAUTHORIZED')throw Error('Logout not confirmed.');
    }catch(_){alert('Signed out on this device. Server revocation could not be confirmed; the old session will expire automatically.');}}
    goLogin();
  }
  function showFailure(err){
    if(leaving)return;
    function render(){
      const old=document.getElementById('adminAuthNotice');if(old)old.remove();
      const note=document.createElement('div');note.id='adminAuthNotice';note.setAttribute('role','alert');
      Object.assign(note.style,{visibility:'visible',position:'fixed',inset:'0',background:'#f8f1df',color:'#192c20',display:'grid',placeContent:'center',padding:'24px',textAlign:'center',zIndex:'2147483647'});
      const msg=document.createElement('p');msg.textContent='Could not verify admin access. '+err.message;
      const retry=document.createElement('button');retry.textContent='Retry';retry.onclick=()=>location.reload();
      const signout=document.createElement('button');signout.textContent='Sign out';signout.onclick=logout;
      note.append(msg,retry,signout);document.body.append(note);
    }
    if(document.body)render();else document.addEventListener('DOMContentLoaded',render,{once:true});
  }
  window.DeadEndAdminAuth={login,request,logout,endpoint,get ready(){return ready;}};
  if(!isLogin){
    // The static HTML is public; this gate prevents private data flashes and actions.
    const style=document.createElement('style');style.textContent='html.admin-auth-pending body{visibility:hidden!important} html.admin-auth-pending #adminAuthNotice{visibility:visible!important}';
    document.head.append(style);gate(true);
    ready=verify();ready.catch(showFailure);
    window.addEventListener('pagehide',()=>gate(true));
    window.addEventListener('pageshow',e=>{if(e.persisted&&!leaving){gate(true);ready=verify();ready.catch(showFailure);}});
    document.addEventListener('visibilitychange',()=>{if(!document.hidden&&session?.expiresAt<=Date.now())expire();});
  }else{
    // A previous tab may have retained a key in the old tracker implementation.
    if(!readSession())clearSession();
  }
})();
