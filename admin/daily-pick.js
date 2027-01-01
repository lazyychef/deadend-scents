(function(){
'use strict';
const $=id=>document.getElementById(id), state={settings:null,catalogue:[],wears:[],weather:null,current:null,lastIds:[],trackerKey:null,trackerBusy:false,trackerDate:null,trackerReady:false};
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num=v=>Number(String(v??'').replace(/[^0-9.-]/g,''))||0;
const norm=v=>String(v||'').trim().toLowerCase();
const split=v=>String(v||'').split(/[,/|;]+/).map(x=>norm(x)).filter(Boolean);
const endpoint=action=>state.settings.adminWriteEndpoint+(state.settings.adminWriteEndpoint.includes('?')?'&':'?')+'action='+encodeURIComponent(action)+'&t='+Date.now();
async function get(action){const r=await fetch(endpoint(action),{cache:'no-store'});if(!r.ok)throw new Error(action+' failed');const j=await r.json();if(j.ok===false)throw new Error(j.error||action+' failed');return j;}
function sydneyDate(date=new Date()){const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Australia/Sydney',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date);const p=Object.fromEntries(parts.map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day;}
function dayNumber(date){return Date.parse(String(date).slice(0,10)+'T00:00:00Z')/86400000;}
function seasonFor(date=new Date()){const m=Number(sydneyDate(date).slice(5,7));return m===12||m<=2?'Summer':m<=5?'Autumn':m<=8?'Winter':'Spring';}
function available(i){const stock=norm(i.Stock),ml=num(i['Current mL']);return !/out of stock|sold out|archiv/.test(stock)&&(ml>0||!String(i['Current mL']??'').trim());}
function ageDays(v){if(!v)return 9999;const d=new Date(v);return Number.isNaN(d)?9999:Math.floor((Date.now()-d.getTime())/86400000);}
function lastWearMap(){const m=new Map();state.wears.forEach(w=>{const id=norm(w.Fragrance);const d=w.Date;if(id&&(!m.has(id)||d>m.get(id)))m.set(id,d)});return m;}
function daysSince(date){return date?Math.max(0,dayNumber(sydneyDate())-dayNumber(date)):9999;}
function dayOccasion(type){const t=norm(type);if(t.includes('office'))return ['daily','versatile','office'];if(t.includes('home'))return ['daily','versatile'];if(t.includes('date'))return ['date','night'];if(t.includes('going'))return ['date','night','versatile'];if(t.includes('sport'))return ['daily','summer','fresh'];return ['daily','versatile'];}
function moodStyles(mood){const m=norm(mood);if(m.includes('fresh'))return ['fresh aquatic','fresh citrus'];if(m.includes('warm'))return ['vanilla','gourmand','tobacco','woody','spicy'];if(m.includes('dark'))return ['dark / night','leather','tobacco','spicy'];if(m.includes('sweet'))return ['vanilla','gourmand','fruity'];return [];}
function weatherStyles(temp,condition){const c=norm(condition);if(temp>=27)return ['fresh aquatic','fresh citrus','fruity','floral'];if(temp<=14)return ['vanilla','gourmand','tobacco','woody','spicy','dark / night','leather'];if(c.includes('rain')||c.includes('cloud'))return ['woody','spicy','vanilla','fresh aquatic'];return ['fresh citrus','fresh aquatic','woody','fruity','floral'];}
function score(i){let s=15,reasons=[];const season=seasonFor(),seasons=split(i.Season),style=norm(i['Scent Style']),occasion=split(i.Occasion),temp=num($('temperature').value),cond=$('condition').value,type=$('dayType').value,mood=$('mood').value;
 if(seasons.includes(norm(season))||seasons.includes('all year')){s+=34;reasons.push(`${season} fit`);}else if(seasons.length){s-=12;}
 const occ=dayOccasion(type);if(occasion.some(x=>occ.some(o=>x.includes(o)))){s+=22;reasons.push(type==='Work from home'?'easy daily wear':type.toLowerCase()+' friendly');}
 const ws=weatherStyles(temp,cond);if(ws.includes(style)){s+=18;reasons.push(`${i['Scent Style']} suits ${temp?Math.round(temp)+'°C ':''}${cond||'today'}`);}
 const ms=moodStyles(mood);if(ms.length&&ms.includes(style)){s+=15;reasons.push('matches your mood');}
 const lw=lastWearMap().get(norm(i.Fragrance));const days=daysSince(lw);if(state.trackerReady){if(days>45){s+=12;reasons.push('hasn’t been worn recently');}else if(days<7)s-=18;const worn=state.wears.filter(w=>norm(w.Fragrance)===norm(i.Fragrance)).length;s-=Math.min(12,worn*2);}
 if(state.lastIds.includes(String(i.ID)))s-=20;const ml=num(i['Current mL']);if(ml>0&&ml<12)s-=4;
 return {item:i,score:s,reasons:reasons.slice(0,3),days};}
function weightedPick(pool){const min=Math.min(...pool.map(x=>x.score)),weighted=pool.map(x=>({...x,w:Math.max(1,x.score-min+8)}));let total=weighted.reduce((a,x)=>a+x.w,0),r=Math.random()*total;for(const x of weighted){r-=x.w;if(r<=0)return x;}return weighted[0];}
function pick(){let ranked=state.catalogue.filter(available).map(score).sort((a,b)=>b.score-a.score);if(!ranked.length){$('dailyStatus').textContent='No available fragrances matched.';return;}const shortlist=ranked.slice(0,Math.min(14,ranked.length));const chosen=weightedPick(shortlist),alts=ranked.filter(x=>x.item.ID!==chosen.item.ID).slice(0,6);state.current=chosen;state.lastIds=[String(chosen.item.ID),...state.lastIds].slice(0,5);renderPick(chosen,alts);}
function renderPick(p,alts){const i=p.item;$('pickPanel').hidden=false;$('mainPick').innerHTML=`<article class="daily-hero-pick">${i.Image?`<img src="${esc(i.Image)}" alt="">`:''}<div><span class="daily-style">${esc(i['Scent Style']||'Today’s fragrance')}</span><h2>${esc(i.House)} · ${esc(i.Fragrance)}</h2><p>${esc(i.Description||'')}</p><div class="daily-reasons">${p.reasons.map(r=>`<span>✓ ${esc(r)}</span>`).join('')}</div><small>${esc(i.Season||'All year')} · ${esc(i.Occasion||'Versatile')}</small></div></article>`;
 $('alternatives').innerHTML=alts.slice(0,3).map(x=>`<button type="button" class="daily-alt" data-id="${esc(x.item.ID)}"><strong>${esc(x.item.House)} · ${esc(x.item.Fragrance)}</strong><span>${esc(x.item['Scent Style']||'')} · ${esc(x.reasons[0]||'Good fit today')}</span></button>`).join('');$('pickPanel').scrollIntoView({behavior:'smooth',block:'start'});}
async function weather(){try{const j=await get('dailyPickWeather');if(j.weather){state.weather=j.weather;$('temperature').value=Math.round(j.weather.tempC);$('condition').value=[...$('condition').options].find(o=>norm(j.weather.condition).includes(norm(o.value))||norm(o.value).includes(norm(j.weather.condition)))?.value||'';$('weatherCard').innerHTML=`<strong>${esc(j.weather.location)} · ${Math.round(j.weather.tempC)}°C</strong><span>${esc(j.weather.condition)} · feels like ${Math.round(j.weather.feelsC)}°C · ${esc(seasonFor())}</span><small>WeatherAPI.com · updated ${esc(j.weather.updated||'now')}</small>`;return;}}catch(e){}$('weatherCard').innerHTML=`<strong>${esc(seasonFor())} · Manual weather mode</strong><span>Enter today's temperature and conditions below. Add the free WeatherAPI key later for automatic Sydney weather.</span>`;}
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function trackerRequestId(){if(!window.crypto?.randomUUID)throw new Error('Secure connection required. Open the HTTPS admin page.');return 'usage27_'+crypto.randomUUID().replaceAll('-','')+crypto.randomUUID().replaceAll('-','');}
async function trackerRequest(action,extra={}){
  if(!state.trackerKey)throw new Error('Connect your tracker first.');
  const target=new URL(state.settings.adminWriteEndpoint);
  if(target.protocol!=='https:'||target.hostname!=='script.google.com'||!/^\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(target.pathname))throw new Error('Unexpected tracker endpoint. Check admin settings.');
  const requestId=trackerRequestId(), body=new URLSearchParams();
  body.set('payload',JSON.stringify({action,trackerKey:state.trackerKey,requestId,...extra}));
  await fetch(state.settings.adminWriteEndpoint,{method:'POST',mode:'no-cors',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',headers:{'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8'},body:body.toString()});
  const until=Date.now()+45000;
  while(Date.now()<until){await sleep(600);const url=endpoint('writeStatus')+'&requestId='+encodeURIComponent(requestId);
    const response=await fetch(url,{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer'});
    if(!response.ok)throw new Error('Tracker status check failed.');
    const data=await response.json();
    if(data.status==='complete')return data;
    if(data.status==='error')throw new Error(data.error||'Tracker request failed.');
  }
  throw new Error('Tracker did not confirm the request. Refresh before trying again.');
}
function setTrackerUi(connected,message){
  state.trackerReady=connected;
  $('trackerStatus').textContent=message;
  $('trackerConnectFields').hidden=connected;
  $('trackerConnect').hidden=connected;
  $('trackerDisconnect').hidden=!connected;
  $('trackerRefresh').hidden=!connected;
  $('wearButton').disabled=!connected||state.trackerBusy;
  if(!connected){$('trackerSheetLink').hidden=true;$('trackerSheetLink').removeAttribute('href');}
}
function applyHistory(data){
  if(!Array.isArray(data.items)||typeof data.today!=='string')throw new Error('Unexpected tracker response.');
  state.trackerDate=data.today;
  state.wears=data.items.map(([date,name])=>{
    const matches=state.catalogue.filter(i=>norm(i.Fragrance)===norm(name));
    const item=matches.length===1?matches[0]:{};
    return {Date:date,'Fragrance ID':item.ID||'',House:item.House||'',Fragrance:name};
  }).sort((a,b)=>b.Date.localeCompare(a.Date));
  const link=$('trackerSheetLink');
  if(typeof data.sheetUrl==='string'&&/^https:\/\/docs\.google\.com\/spreadsheets\/d\/[A-Za-z0-9_-]+\/edit$/.test(data.sheetUrl)){link.href=data.sheetUrl;link.hidden=false;}else{link.hidden=true;link.removeAttribute('href');}
  setTrackerUi(true,'Connected · '+data.today+' · '+state.wears.length+' wears logged in 2027');
  renderWearIntel();
  const today=state.wears.find(w=>w.Date===data.today);
  if(today)$('trackerStatus').textContent+=' · Today: '+today.Fragrance;
}
async function connectTracker(){
  if(state.trackerBusy)return;
  const key=$('trackerKey').value.trim();
  if(key.length<24){$('trackerStatus').textContent='Enter your private tracker key (at least 24 characters).';return;}
  if(!state.settings?.adminWriteEndpoint){$('trackerStatus').textContent='Wait for the catalogue to load first.';return;}
  state.trackerBusy=true;state.trackerKey=key;$('trackerConnect').disabled=true;
  $('trackerStatus').textContent='Connecting to Fragrance Usage 2027…';
  try{const data=await trackerRequest('usage2027History');applyHistory(data);$('trackerKey').value='';}
  catch(e){state.trackerKey=null;setTrackerUi(false,'Could not connect: '+e.message);}
  finally{state.trackerBusy=false;$('trackerConnect').disabled=false;$('wearButton').disabled=!state.trackerReady;}
}
function disconnectTracker(){
  state.trackerKey=null;state.trackerDate=null;state.wears=[];
  setTrackerUi(false,'Disconnected. Connect to load and log rotation history.');renderWearIntel();
}
async function refreshTracker(){
  if(state.trackerBusy||!state.trackerKey)return;
  state.trackerBusy=true;$('trackerRefresh').disabled=true;$('trackerDisconnect').disabled=true;$('wearButton').disabled=true;
  try{applyHistory(await trackerRequest('usage2027History'));}
  catch(e){disconnectTracker();$('trackerStatus').textContent='Refresh failed: '+e.message+' · Reconnect to retry.';}
  finally{state.trackerBusy=false;$('trackerRefresh').disabled=false;$('trackerDisconnect').disabled=false;$('wearButton').disabled=!state.trackerReady;}
}
async function wear(){
  if(!state.current||!state.trackerReady||state.trackerBusy)return;
  if(state.trackerDate!==sydneyDate()){await refreshTracker();$('dailyStatus').textContent='Date changed. Check the new day, then log again.';return;}
  const i=state.current.item;
  state.trackerBusy=true;$('wearButton').disabled=true;$('trackerDisconnect').disabled=true;$('trackerRefresh').disabled=true;
  try{
    const payload={date:state.trackerDate,fragrance:String(i.Fragrance||'')};
    let data=await trackerRequest('usage2027Log',payload);
    if(data.conflict){
      if(!window.confirm('Today is already logged as '+data.existing+'. Replace it with '+i.Fragrance+'?')){$('dailyStatus').textContent='Existing scent kept.';return;}
      data=await trackerRequest('usage2027Log',{...payload,replaceExisting:data.existing});
      if(data.conflict)throw new Error('Today’s entry changed. Refresh and try again.');
    }
    applyHistory(data);
    $('dailyStatus').textContent='Logged in Fragrance Usage 2027: '+i.House+' · '+i.Fragrance+' ('+data.today+').';
  }catch(e){$('dailyStatus').textContent='Could not confirm log: '+e.message+' · Refresh rotation before retrying.';}
  finally{state.trackerBusy=false;$('wearButton').disabled=!state.trackerReady;$('trackerDisconnect').disabled=false;$('trackerRefresh').disabled=false;}
}
function renderWearIntel(){const wears=state.wears,month=wears.filter(w=>w.Date.slice(0,7)===sydneyDate().slice(0,7));const counts={};wears.forEach(w=>{const n=[w.House,w.Fragrance].filter(Boolean).join(' · ');counts[n]=(counts[n]||0)+1});const top=Object.entries(counts).sort((a,b)=>b[1]-a[1])[0];const last=lastWearMap(),neg=state.catalogue.filter(available).map(i=>({i,days:daysSince(last.get(norm(i.Fragrance)))})).sort((a,b)=>b.days-a.days);$('wearCount').textContent=state.trackerReady?wears.length:'—';$('wearMonth').textContent=state.trackerReady?month.length:'—';$('mostWorn').textContent=top?top[0].split(' · ').pop():'—';$('neglectedCount').textContent=state.trackerReady?neg.filter(x=>x.days>90).length:'—';$('recentWears').innerHTML=wears.slice(0,8).map(w=>`<div class="mini-row"><div><strong>${esc(w.House)} · ${esc(w.Fragrance)}</strong><span>Fragrance Usage 2027</span></div><em>${esc(w.Date.split('-').reverse().join('/'))}</em></div>`).join('')||'<div class="empty">No wears logged yet.</div>';$('neglected').innerHTML=state.trackerReady?neg.slice(0,6).map(x=>`<button class="mini-row neglected-pick" data-id="${esc(x.i.ID)}"><div><strong>${esc(x.i.House)} · ${esc(x.i.Fragrance)}</strong><span>${x.days>9000?'Never logged':x.days+' days since last wear'} · ${esc(x.i['Scent Style']||'')}</span></div><em>Pick</em></button>`).join(''):'<div class="empty">Connect your tracker to see neglected fragrances.</div>'; }
async function load(){state.settings=await fetch('../settings.json',{cache:'no-store'}).then(r=>r.json());const cat=await get('catalogue');state.catalogue=cat.items||[];for(const i of state.catalogue.filter(available).sort((a,b)=>String(a.House+' '+a.Fragrance).localeCompare(String(b.House+' '+b.Fragrance)))){const o=document.createElement('option');o.value=String(i.ID);o.textContent=i.House+' · '+i.Fragrance;$('manualScent').appendChild(o);}await weather();renderWearIntel();$('dailyStatus').textContent=`Ready · ${state.catalogue.filter(available).length} available fragrances · ${seasonFor()} in Sydney`;}
$('trackerConnect').onclick=connectTracker;$('trackerDisconnect').onclick=disconnectTracker;$('trackerRefresh').onclick=refreshTracker;$('manualScent').onchange=()=>{const item=state.catalogue.find(i=>String(i.ID)===$('manualScent').value);if(!item)return;state.current=score(item);renderPick(state.current,[]);};$('pickButton').onclick=pick;$('surpriseButton').onclick=()=>{$('mood').value='Something different';$('dayType').value='Surprise me';pick();};$('rerollButton').onclick=pick;$('wearButton').onclick=wear;$('refreshWeather').onclick=weather;$('alternatives').onclick=e=>{const b=e.target.closest('[data-id]');if(!b)return;const item=state.catalogue.find(i=>String(i.ID)===b.dataset.id);if(!item)return;const x=score(item);state.current=x;renderPick(x,[]);};$('neglected').onclick=e=>{const b=e.target.closest('[data-id]');if(!b)return;const item=state.catalogue.find(i=>String(i.ID)===b.dataset.id);if(!item)return;const x=score(item);state.current=x;renderPick(x,[]);};
load().catch(e=>$('dailyStatus').textContent='Could not load Daily Pick: '+(e.message||e));
})();
