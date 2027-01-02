(() => {
'use strict';
const $=id=>document.getElementById(id), auth=window.DeadEndAdminAuth;
const state={catalogue:[],wears:[],today:'',endpoint:'',mode:'recent',limit:12,shown:[],selected:null,conflict:null,ready:false,busy:false,needsRefresh:false,epoch:0};
const raw=v=>String(v??'').trim();
const exact=v=>raw(v).toLowerCase();
const searchNorm=v=>exact(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
const truthy=v=>['true','yes','y','1','x'].includes(exact(v));
const isoDate=v=>/^2027-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
const displayDate=(date,long=false)=>new Intl.DateTimeFormat('en-AU',{timeZone:'UTC',...(long?{weekday:'long',day:'numeric',month:'long',year:'numeric'}:{weekday:'short',day:'numeric',month:'short'})}).format(new Date(date+'T00:00:00Z'));
function sydneyDate(){const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Australia/Sydney',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());const p=Object.fromEntries(parts.map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day;}
function dateOffset(iso,n){const d=new Date(iso+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);}
function element(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;}
function notice(message='',kind='info'){$('notice').textContent=message;$('notice').dataset.kind=kind;$('notice').hidden=!message;}
function byName(name){const match=state.catalogue.filter(i=>exact(i.name)===exact(name));return match.length===1?match[0]:{id:'history:'+exact(name),name,house:'',favourite:false,historyOnly:true,ambiguous:match.length>1};}
function todayWear(){return state.wears.find(w=>w.date===state.today)||null;}
function parseCatalogue(items){
 if(!Array.isArray(items))throw Error('The secure catalogue returned an invalid response.');
 const seen=new Set(),out=[];
 for(const i of items){
  const id=raw(i.ID),name=raw(i.Fragrance);if(!id||!name||seen.has(id))continue;
  seen.add(id);
  out.push({id,name,house:raw(i.House),favourite:truthy(i.Favourite??i.Favorite),stock:raw(i.Stock),currentMl:raw(i['Current mL'])});
 }
 return out.sort((a,b)=>a.name.localeCompare(b.name)||a.house.localeCompare(b.house));
}
function applyHistory(response){
 if(!response||response.ok!==true||!isoDate(response.today)||!Array.isArray(response.items))throw Error('The tracker returned an unexpected response.');
 state.today=response.today;const seen=new Set();
 state.wears=response.items.filter(r=>Array.isArray(r)&&isoDate(r[0])&&r[0]<=response.today&&raw(r[1])).sort((a,b)=>b[0].localeCompare(a[0])).filter(r=>{if(seen.has(r[0]))return false;seen.add(r[0]);return true;}).map(r=>({date:r[0],name:raw(r[1])}));
 const link=$('editSheet');
 const valid=typeof response.sheetUrl==='string'&&/^https:\/\/docs\.google\.com\/spreadsheets\/d\/[A-Za-z0-9_-]+\/edit$/.test(response.sheetUrl);
 link.hidden=!valid;if(valid)link.href=response.sheetUrl;else link.removeAttribute('href');
}
function renderToday(){
 const entry=todayWear();$('todayDate').textContent=state.today?displayDate(state.today,true):'Sydney date';
 const heading=$('todayHeading'),detail=$('todayDetail'),panel=$('todayPanel');
 panel.classList.toggle('is-logged',!!entry&&state.ready);
 if(!state.ready){heading.textContent=state.busy?'Loading tracker…':'Tracker unavailable';detail.textContent=state.busy?'':'Refresh to reconnect before logging.';return;}
 heading.textContent=entry?entry.name:'Not logged yet';
 const info=entry?byName(entry.name):null;
 detail.textContent=entry?[info.house,'Logged in your 2027 tracker'].filter(Boolean).join(' · '):'Choose the fragrance you’re wearing today.';
 $('changeToday').hidden=!entry;
}
function renderStats(){
 const wears=state.wears, counts=new Map();
 for(const w of wears){const key=exact(w.name),existing=counts.get(key);counts.set(key,{name:existing?.name||w.name,count:(existing?.count||0)+1});}
 const top=[...counts.values()].sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name))[0];
 $('weeklyWears').textContent=state.ready?wears.filter(w=>w.date>=dateOffset(state.today,-6)&&w.date<=state.today).length:'—';
 $('yearWears').textContent=state.ready?wears.length:'—';
 $('topScent').textContent=state.ready&&top?top.name:'—';
 const history=$('history');history.replaceChildren();
 for(const w of wears.slice(0,7)){
  const row=element('div','ql-history-entry'),name=element('strong','',w.name),date=element('time','',displayDate(w.date));date.dateTime=w.date;row.append(name,date);history.append(row);
 }
 if(!wears.length)history.append(element('p','ql-muted',state.ready?'No fragrances logged yet.':'History unavailable.'));
}
function recent(){
 const seen=new Set(),rows=[];
 for(const w of state.wears){const key=exact(w.name);if(seen.has(key))continue;seen.add(key);rows.push(byName(w.name));}
 return rows;
}
function searchScore(i,q,tokens){
 const name=searchNorm(i.name),house=searchNorm(i.house),full=house+' '+name;
 if(!tokens.every(t=>full.includes(t)))return -1;
 if(name===q)return 100;if(name.startsWith(q))return 80;if(name.includes(q))return 60;if(house===q)return 50;if(house.startsWith(q))return 40;if(full.includes(q))return 30;return 10;
}
function renderResults(){
 const q=searchNorm($('scentSearch').value);
 $('clearSearch').hidden=!$('scentSearch').value;
 for(const b of $('tabs').querySelectorAll('button')){b.setAttribute('aria-pressed',String(!q&&state.mode===b.dataset.filter));}
 let rows=[];
 if(!state.ready){$('resultsMeta').textContent=state.busy?'Connecting to your catalogue…':'Refresh the tracker to search your catalogue.';$('results').replaceChildren();$('showMore').hidden=true;state.shown=[];return;}
 if(q){
  const extra=recent().filter(i=>i.historyOnly&&!i.ambiguous);
  rows=[...state.catalogue,...extra].map(item=>({item,score:searchScore(item,q,q.split(' '))})).filter(x=>x.score>=0).sort((a,b)=>b.score-a.score||a.item.name.localeCompare(b.item.name)||a.item.house.localeCompare(b.item.house)).map(x=>x.item);
 }else if(state.mode==='recent')rows=recent();
 else if(state.mode==='favourites')rows=state.catalogue.filter(i=>i.favourite);
 else rows=state.catalogue;
 state.shown=rows.slice(0,state.limit);
 $('resultsMeta').textContent=q?(rows.length?rows.length+' match'+(rows.length===1?'':'es'):'No matching fragrances. Try another name or house.'):state.mode==='recent'?(rows.length?'Recently worn · tap to select':'Nothing logged yet. Try Favourites or All scents.'):state.mode==='favourites'?(rows.length?rows.length+' favourites in your catalogue':'No favourites marked in your catalogue yet.'):rows.length+' fragrances in your catalogue';
 const container=$('results');container.replaceChildren();
 for(const i of state.shown){
  const button=element('button','ql-result');button.type='button';button.dataset.id=i.id;button.disabled=state.busy;button.setAttribute('aria-pressed',String(state.selected?.id===i.id));
  const content=element('div','');content.append(element('span','ql-result-name',i.name));
  if(i.house||i.ambiguous||i.historyOnly)content.append(element('span','ql-result-house',i.house||(i.ambiguous?'Shared fragrance name':'From wear history')));
  const trailing=element('span','ql-result-trailing');if(i.favourite){const star=element('span','','★');star.setAttribute('aria-label','Favourite');trailing.append(star);}
  trailing.append(element('b','',state.selected?.id===i.id?'✓':'›'));button.append(content,trailing);container.append(button);
 }
 $('showMore').hidden=rows.length<=state.shown.length;$('showMore').textContent='Show more ('+Math.max(0,rows.length-state.shown.length)+')';
}
function renderDock(){
 const active=!!state.selected;
 $('selectionDock').hidden=!active;document.body.classList.toggle('has-selection',active);
 if(!active)return;
 const i=state.selected, entry=todayWear(), same=entry&&exact(entry.name)===exact(i.name);
 $('selectedName').textContent=i.name;$('selectedHouse').textContent=i.house||(i.ambiguous?'Tracker stores the fragrance name only.':'');
 $('selectedLabel').textContent=state.conflict?'CONFIRM REPLACEMENT':'SELECTED FRAGRANCE';
 $('conflictBox').hidden=!state.conflict;
 $('conflictBox').textContent=state.conflict?'Today is already logged as '+state.conflict+'. Replace it with '+i.name+'?':'';
 $('logButton').textContent=state.busy?'Saving…':state.needsRefresh?'Refresh before logging':state.conflict?'Replace today’s scent':same?'Already logged':entry?'Change today’s scent':'Log today’s fragrance';
 $('logButton').disabled=!state.ready||state.busy||state.needsRefresh||same;
 $('cancelSelection').disabled=state.busy;
}
function controls(){
 const enabled=state.ready&&!state.busy;
 $('scentSearch').disabled=!enabled;$('surprise').disabled=!enabled||!state.catalogue.length;$('refresh').disabled=state.busy;
 $('changeToday').disabled=!enabled;$('clearSearch').disabled=state.busy;$('showMore').disabled=state.busy;
 for(const b of $('tabs').querySelectorAll('button'))b.disabled=!enabled;
 renderDock();
}
function renderAll(){renderToday();renderStats();renderResults();controls();}
function clearSelection(){state.selected=null;state.conflict=null;renderDock();renderResults();}
function choose(i){if(!state.ready||state.busy||!i)return;state.selected=i;state.conflict=null;if(!state.needsRefresh)notice();$('scentSearch').blur();renderResults();renderDock();}
async function load(){
 if(state.busy)return;
 const epoch=++state.epoch;state.ready=false;state.busy=true;state.needsRefresh=false;state.selected=null;state.conflict=null;state.today='';state.wears=[];state.catalogue=[];$('changeToday').hidden=true;$('editSheet').hidden=true;notice();renderAll();
 try{
  await auth.ready;state.endpoint=await auth.endpoint();
  const [cat,hist]=await Promise.all([auth.request({action:'adminRead',readAction:'catalogue'}),window.DeadEndAdminWrite.submit(state.endpoint,{action:'usage2027History'})]);
  if(epoch!==state.epoch)return;
  if(cat.ok!==true)throw Error(cat.error||'Secure catalogue unavailable.');
  state.catalogue=parseCatalogue(cat.items);applyHistory(hist);
  state.ready=true;if(!recent().length)state.mode=state.catalogue.some(i=>i.favourite)?'favourites':'all';
 }catch(e){notice('Could not connect: '+(e.message||'Unknown error')+'. Tap Refresh to try again.','error');}
 finally{if(epoch===state.epoch){state.busy=false;renderAll();}}
}
async function log(){
 if(!state.ready||state.busy||state.needsRefresh||!state.selected)return;
 if(state.today!==sydneyDate()){await load();notice('The Sydney date has changed. Choose your fragrance for the new day.');return;}
 const item=state.selected, date=state.today,existing=todayWear();
 if(existing&&exact(existing.name)===exact(item.name))return;
 // A known existing entry is confirmed before any write. A newly discovered
 // concurrent change uses the server's compare-and-replace conflict response.
 if(existing&&!state.conflict){state.conflict=existing.name;renderDock();return;}
 const payload={action:'usage2027Log',date,fragrance:item.name};
 if(state.conflict)payload.replaceExisting=state.conflict;
 state.busy=true;controls();renderResults();notice();
 try{
  const data=await window.DeadEndAdminWrite.submit(state.endpoint,payload);
  if(data.conflict){
   if(!raw(data.existing))throw Error('The existing entry could not be verified.');
   state.conflict=raw(data.existing);notice('The entry has changed. Review the replacement below.');return;
  }
  applyHistory(data);
  const confirmed=state.wears.find(w=>w.date===date&&exact(w.name)===exact(item.name));
  if(!confirmed)throw Error('The tracker did not confirm the selected fragrance.');
  state.selected=null;state.conflict=null;$('scentSearch').value='';state.mode='recent';state.limit=12;
  notice('Logged: '+confirmed.name+' · '+displayDate(date),'success');
  window.scrollTo({top:0,behavior:'smooth'});
 }catch(e){
  // Never automatically retry a write after a lost receipt.
  state.needsRefresh=true;notice('Could not confirm the log: '+(e.message||'Unknown error')+'. Tap Refresh before trying again.','error');
 }finally{state.busy=false;renderAll();}
}
$('refresh').onclick=load;
$('signOut').onclick=()=>auth.logout();
$('changeToday').onclick=()=>{if(!state.ready||state.busy)return;clearSelection();$('scentSearch').focus();};
$('scentSearch').oninput=()=>{state.limit=12;renderResults();};
$('scentSearch').onkeydown=e=>{if(e.key==='Enter'&&state.shown.length===1){e.preventDefault();choose(state.shown[0]);}else if(e.key==='Escape')$('clearSearch').click();};
$('clearSearch').onclick=()=>{$('scentSearch').value='';state.limit=12;renderResults();$('scentSearch').focus();};
$('tabs').onclick=e=>{const b=e.target.closest('[data-filter]');if(!b||b.disabled||!['recent','favourites','all'].includes(b.dataset.filter))return;state.mode=b.dataset.filter;$('scentSearch').value='';state.limit=12;renderResults();};
$('results').onclick=e=>{const b=e.target.closest('[data-id]');if(b&&!b.disabled)choose(state.shown.find(i=>i.id===b.dataset.id));};
$('showMore').onclick=()=>{state.limit+=12;renderResults();};
$('cancelSelection').onclick=()=>{if(!state.busy)clearSelection();};
$('logButton').onclick=log;
$('surprise').onclick=()=>{
 if(!state.ready||state.busy)return;
 const available=state.catalogue.filter(i=>!/(out of stock|sold out|archiv|hidden|inactive)/i.test(i.stock)&&(!i.currentMl||Number(i.currentMl.replace(/[^0-9.-]/g,''))>0));
 const week=new Set(state.wears.filter(w=>w.date>=dateOffset(state.today,-6)).map(w=>exact(w.name)));
 const fresh=available.filter(i=>!week.has(exact(i.name))),pool=fresh.length?fresh:available;
 if(!pool.length){notice('No available fragrances to randomly select. Search the full catalogue instead.');return;}
 choose(pool[Math.floor(Math.random()*pool.length)]);
};
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&state.ready&&!state.busy&&state.today!==sydneyDate())load();});
load();
})();
