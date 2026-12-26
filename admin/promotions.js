(function(){
  'use strict';
  const $=id=>document.getElementById(id), promo=window.DeadEndPromotion;
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let endpoint='',managementKey='',rows=[],editing='',busy=false;
  const currency=n=>promo.money(n);
  const today=()=>{const parts=new Intl.DateTimeFormat('en-AU',{timeZone:'Australia/Sydney',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());const val=k=>parts.find(p=>p.type===k).value;return val('year')+'-'+val('month')+'-'+val('day');};
  function dateIn(days){const date=new Date(today()+'T12:00:00Z');date.setUTCDate(date.getUTCDate()+days);return date.toISOString().slice(0,10);}
  function setBusy(value){busy=value;['savePromotion','reloadPromotions','newPromotion','unlockButton'].forEach(id=>$(id).disabled=value);}
  async function read(){
    const data=await DeadEndAdminWrite.submit(endpoint,{action:'listPromotions',managementKey});
    if(!Array.isArray(data.promotions))throw Error('The promotions API is unavailable. Update and redeploy Apps Script.');
    rows=data.promotions;render();
  }
  function status(s){$('promoManagerStatus').textContent=s;}
  function render(){
    const totals=rows.reduce((a,p)=>{a.count+=Number(p.stats?.redemptions)||0;a.revenue+=Number(p.stats?.revenue)||0;a.discount+=Number(p.stats?.discount)||0;return a;},{count:0,revenue:0,discount:0});
    $('promoOrders').textContent=totals.count;
    $('promoRevenue').textContent=currency(totals.revenue);
    $('promoSavings').textContent=currency(totals.discount);
    $('promoAverage').textContent=currency(totals.count?totals.revenue/totals.count:0);
    $('promoCount').textContent=rows.length+' codes';
    const sorted=[...rows].sort((a,b)=>Number(b.available)-Number(a.available)||a.code.localeCompare(b.code));
    $('promotionList').innerHTML=sorted.map(p=>{
      const stats=p.stats||{}, state=p.available?'Active':p.active?'Scheduled / ended / limit reached':'Inactive';
      return '<article class="promotion-card"><div class="promo-card-head"><strong>'+esc(p.code)+'</strong><span class="promo-state'+(p.available?' live':'')+'">'+esc(state)+'</span></div><p class="promo-detail">'+esc(promo.describe(p))+'</p><p class="promo-detail">'+esc((p.start||'Any start')+' → '+(p.expires||'No expiry')+' · '+(p.maxRedemptions?p.maxRedemptions+' max uses':'Unlimited uses'))+'</p><div class="promo-card-stats"><div><span>Redemptions</span><b>'+esc(stats.redemptions||0)+'</b></div><div><span>Net sample sales</span><b>'+currency(stats.revenue||0)+'</b></div><div><span>Discounts</span><b>'+currency(stats.discount||0)+'</b></div><div><span>Average sale</span><b>'+currency(stats.average||0)+'</b></div></div><div class="promo-card-actions"><button class="button primary" type="button" data-edit="'+esc(p.code)+'">Edit</button><button class="button" type="button" data-toggle="'+esc(p.code)+'">'+(p.active?'Deactivate':'Activate')+'</button><button class="button subtle" type="button" data-copy="'+esc(p.code)+'">Copy code</button></div></article>';
    }).join('')||'<p class="empty">No promotions created. Create a code to begin.</p>';
    document.querySelectorAll('[data-edit]').forEach(b=>b.onclick=()=>{const p=rows.find(x=>x.code===b.dataset.edit);if(p)edit(p);});
    document.querySelectorAll('[data-toggle]').forEach(b=>b.onclick=async()=>{if(busy)return;const p=rows.find(x=>x.code===b.dataset.toggle);if(!p)return;await save({...p,active:!p.active});});
    document.querySelectorAll('[data-copy]').forEach(b=>b.onclick=async()=>{try{await navigator.clipboard.writeText(b.dataset.copy);status('Code copied.');}catch(_e){prompt('Copy this code:',b.dataset.copy);}});
  }
  function edit(p){
    editing=p?.code||'';
    $('promoEditorTitle').textContent=editing?'Edit '+editing:'Create promotion';
    $('editCode').value=editing;$('editCode').readOnly=!!editing;
    $('editType').value=p?.type||'percent';$('editValue').value=p?.value??10;
    $('editMin').value=p?.minSpend??25;$('editStart').value=p?p.start:today();$('editEnd').value=p?p.expires:dateIn(29);
    $('editMax').value=p?.maxRedemptions??0;$('editDiscounted').checked=!!p?.includeDiscounted;$('editActive').checked=p?.active??true;
    typeChanged();
  }
  function typeChanged(){$('editValue').max=$('editType').value==='percent'?'100':'100000';}
  function fromForm(){return {code:promo.code($('editCode').value),type:$('editType').value,value:Number($('editValue').value),minSpend:Number($('editMin').value),start:$('editStart').value,expires:$('editEnd').value,maxRedemptions:Number($('editMax').value),includeDiscounted:$('editDiscounted').checked,active:$('editActive').checked};}
  async function save(p){
    if(busy)return;
    if(!promo.validCode(p.code)){status('Use 2–24 letters, numbers, hyphens or underscores.');return;}
    if(p.start&&p.expires&&p.start>p.expires){status('Expiry must be on or after the start date.');return;}
    setBusy(true);status('Saving promotion…');
    try{await DeadEndAdminWrite.submit(endpoint,{action:'savePromotion',managementKey,promotion:p});await read();edit(rows.find(x=>x.code===p.code));status(p.code+' saved.');}
    catch(e){status('Could not confirm save: '+e.message+' Refresh before trying again.');}
    finally{setBusy(false);}
  }
  $('promoUnlockForm').onsubmit=async e=>{
    e.preventDefault();if(busy)return;setBusy(true);$('unlockStatus').textContent='Checking access…';
    try{
      if(!endpoint){const res=await fetch('../settings.json',{cache:'no-store'});if(!res.ok)throw Error('Settings could not load.');endpoint=(await res.json()).adminWriteEndpoint;}
      if(!endpoint)throw Error('Apps Script endpoint missing from settings.');
      managementKey=$('managementKey').value.trim();await read();
      $('managementKey').value='';$('promoUnlock').hidden=true;$('promoManager').hidden=false;
      edit(rows.find(x=>x.code==='AFL10')||rows[0]);status('');
    }catch(err){managementKey='';$('unlockStatus').textContent=err.message||'Could not load promotions.';}
    finally{setBusy(false);}
  };
  $('reloadPromotions').onclick=async()=>{if(busy)return;setBusy(true);status('Refreshing…');try{await read();if(editing)edit(rows.find(p=>p.code===editing));status('Live promotions loaded.');}catch(e){status(e.message);}finally{setBusy(false);}};
  $('newPromotion').onclick=()=>edit();
  $('editType').onchange=typeChanged;
  $('promoEditor').onsubmit=e=>{e.preventDefault();const p=fromForm();if(!editing&&rows.some(x=>x.code===p.code)&&!confirm('This code already exists. Update its existing settings?'))return;save(p);};
})();
