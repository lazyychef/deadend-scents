(() => {
  'use strict';
  const $=id=>document.getElementById(id);
  $('loginForm').onsubmit=async e=>{
    e.preventDefault();const key=$('adminKey').value.trim();
    if(!key)return;
    $('signIn').disabled=true;$('loginStatus').textContent='Checking access…';
    try{await DeadEndAdminAuth.login(key,$('remember').checked);$('adminKey').value='';}
    catch(e){$('adminKey').value='';$('loginStatus').textContent=e.message||'Could not sign in.';$('adminKey').focus();}
    finally{$('signIn').disabled=false;}
  };
})();
