(function(){
'use strict';
const $=id=>document.getElementById(id), state={settings:null,catalogue:[],wears:[],weather:null,current:null,lastIds:[],trackerKey:null,trackerBusy:false,trackerDate:null,trackerReady:false,searchResults:[],catalogueReady:false,sessionRetained:false};
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num=v=>Number(String(v??'').replace(/[^0-9.-]/g,''))||0;
const norm=v=>String(v||'').trim().toLowerCase();
const searchNorm=v=>norm(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
const SESSION_KEY='deadend-usage2027:tab-session:v1', SESSION_MS=12*60*60*1000;
function sessionRecord(){
  try{
    const raw=window.sessionStorage.getItem(SESSION_KEY);
    if(!raw)return null;
    const record=JSON.parse(raw);
    if(!record||typeof record.key!=='string'||record.key.length<24||record.key.length>512
       ||!Number.isFinite(record.expiresAt)||record.expiresAt<=Date.now()
       ||record.expiresAt>Date.now()+SESSION_MS
       ||record.endpoint!==state.settings?.adminWriteEndpoint){
      window.sessionStorage.removeItem(SESSION_KEY);return null;
    }
    return record;
  }catch(e){try{window.sessionStorage.removeItem(SESSION_KEY);}catch(_){}return null;}
}
function retainSession(key){
  try{
    window.sessionStorage.setItem(SESSION_KEY,JSON.stringify({key,endpoint:state.settings.adminWriteEndpoint,expiresAt:Date.now()+SESSION_MS}));
    return !!sessionRecord();
  }catch(e){return false;}
}
function forgetSession(){
  try{window.sessionStorage.removeItem(SESSION_KEY);}catch(e){}
  state.sessionRetained=false;$('trackerRemember').checked=false;
}
function updateRetryButtons(connected){
  const saved=!connected&&!!sessionRecord();
  $('trackerRetry').hidden=!saved;$('trackerForget').hidden=!saved;
}
function setPickStatus(message){$('pickStatus').textContent=message;$('pickStatus').hidden=!message;}
function searchScore(item,query,tokens){
  const name=searchNorm(item.Fragrance),house=searchNorm(item.House),label=house+' '+name;
  if(!tokens.every(token=>label.includes(token)))return -1;
  if(name===query)return 100;
  if(name.startsWith(query))return 80;
  if(name.includes(query))return 60;
  if(house===query)return 50;
  if(house.startsWith(query))return 40;
  if(label.includes(query))return 30;
  return 10;
}
function renderSearch(){
  const input=$('scentSearch'),query=searchNorm(input.value),pool=state.catalogue.filter(available);
  $('clearScentSearch').disabled=!input.value;
  if(!state.catalogueReady){$('scentResultsMeta').textContent='Loading your catalogue…';$('scentResults').innerHTML='';return;}
  let matches=[],total=0;
  if(query){
    const tokens=query.split(' ');
    const ranked=pool.map(i=>({item:i,score:searchScore(i,query,tokens)})).filter(x=>x.score>=0)
      .sort((a,b)=>b.score-a.score||String(a.item.Fragrance).localeCompare(String(b.item.Fragrance))||String(a.item.House).localeCompare(String(b.item.House)));
    total=ranked.length;matches=ranked.slice(0,15).map(x=>x.item);
    $('scentResultsMeta').textContent=total===0?'No matching available fragrances. Try another name or house.':total>matches.length?'Showing '+matches.length+' of '+total+' matches. Keep typing to refine.':total+' matching fragrance'+(total===1?'':'s');
  }else{
    const seen=new Set();
    if(state.trackerReady){
      for(const wear of state.wears){
        const found=pool.filter(i=>String(i.ID)===String(wear['Fragrance ID'])||norm(i.Fragrance)===norm(wear.Fragrance));
        if(found.length!==1||seen.has(String(found[0].ID)))continue;
        seen.add(String(found[0].ID));matches.push(found[0]);if(matches.length===6)break;
      }
    }
    $('scentResultsMeta').textContent=matches.length?'Recently worn · Select a scent or type to search the full catalogue.':'Search '+pool.length+' available fragrances. Type part of a name or house.';
  }
  state.searchResults=matches;
  $('scentResults').innerHTML=matches.map(i=>`<button type="button" class="scent-result" data-id="${esc(i.ID)}"><div><strong>${esc(i.Fragrance)}</strong><span>${esc(i.House)}</span></div><em>Select →</em></button>`).join('');
}
function chooseScent(id){
  const item=state.catalogue.find(i=>String(i.ID)===String(id)&&available(i));
  if(!item)return;state.current=score(item);renderPick(state.current,[]);
}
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
 $('alternativesTitle').hidden=!alts.length;setPickStatus(state.trackerReady?'':'Connect your tracker above to log this fragrance.');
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
  updateRetryButtons(connected);
  if(state.current)setPickStatus(connected?'':'Connect your tracker above to log this fragrance.');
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
  renderWearIntel();renderSearch();
  if(state.sessionRetained)$('trackerStatus').textContent+=' · Remembered in this tab';
  const today=state.wears.find(w=>w.Date===data.today);
  if(today)$('trackerStatus').textContent+=' · Today: '+today.Fragrance;
}
async function connectTracker({restoring=false}={}){
  if(state.trackerBusy)return;
  if(!state.settings?.adminWriteEndpoint){$('trackerStatus').textContent='Wait for the catalogue to load first.';return;}
  const saved=restoring?sessionRecord():null;
  const key=restoring?saved?.key:$('trackerKey').value.trim();
  if(!key||key.length<24||key.length>512){$('trackerStatus').textContent='Enter your private tracker key (at least 24 characters).';updateRetryButtons(false);return;}
  const remember=restoring||$('trackerRemember').checked;
  state.trackerBusy=true;state.trackerKey=key;$('trackerConnect').disabled=true;$('trackerKey').disabled=true;$('trackerRetry').disabled=true;$('trackerForget').disabled=true;
  $('trackerStatus').textContent=restoring?'Reconnecting to Fragrance Usage 2027…':'Connecting to Fragrance Usage 2027…';
  try{
    const data=await trackerRequest('usage2027History');
    if(remember)state.sessionRetained=restoring?!!sessionRecord():retainSession(key);
    else forgetSession();
    applyHistory(data);$('trackerKey').value='';
    if(remember&&!state.sessionRetained)$('trackerStatus').textContent+=' · This browser could not retain the tab connection.';
  }catch(e){
    state.trackerKey=null;state.sessionRetained=false;
    if(/invalid or unconfigured tracker access key/i.test(e.message))forgetSession();
    setTrackerUi(false,'Could not connect: '+e.message);
  }finally{
    state.trackerBusy=false;$('trackerConnect').disabled=false;$('trackerKey').disabled=false;$('trackerRetry').disabled=false;$('trackerForget').disabled=false;$('wearButton').disabled=!state.trackerReady;
  }
}
function disconnectTracker({forget=true}={}){
  if(forget)forgetSession();
  state.trackerKey=null;state.trackerDate=null;state.wears=[];state.sessionRetained=false;$('trackerKey').value='';
  setTrackerUi(false,forget?'Disconnected. Saved tab connection cleared.':'Disconnected. Retry the saved connection or enter your key.');renderWearIntel();renderSearch();
}
async function refreshTracker(){
  if(state.trackerBusy||!state.trackerKey)return;
  if(state.sessionRetained&&!sessionRecord()){disconnectTracker();$('trackerStatus').textContent='Tab connection expired. Reconnect to continue.';return;}
  state.trackerBusy=true;$('trackerRefresh').disabled=true;$('trackerDisconnect').disabled=true;$('wearButton').disabled=true;
  try{applyHistory(await trackerRequest('usage2027History'));}
  catch(e){disconnectTracker({forget:/invalid or unconfigured tracker access key/i.test(e.message)});$('trackerStatus').textContent='Refresh failed: '+e.message+' · Reconnect to retry.';}
  finally{state.trackerBusy=false;$('trackerRefresh').disabled=false;$('trackerDisconnect').disabled=false;$('wearButton').disabled=!state.trackerReady;}
}
async function wear(){
  if(!state.current||!state.trackerReady||state.trackerBusy)return;
  if(state.sessionRetained&&!sessionRecord()){disconnectTracker();setPickStatus('Tab connection expired. Reconnect to log your fragrance.');return;}
  if(state.trackerDate!==sydneyDate()){await refreshTracker();setPickStatus('Date changed. Check the new day, then log again.');return;}
  const i=state.current.item;
  state.trackerBusy=true;$('wearButton').disabled=true;$('trackerDisconnect').disabled=true;$('trackerRefresh').disabled=true;
  try{
    const payload={date:state.trackerDate,fragrance:String(i.Fragrance||'')};
    let data=await trackerRequest('usage2027Log',payload);
    if(data.conflict){
      if(!window.confirm('Today is already logged as '+data.existing+'. Replace it with '+i.Fragrance+'?')){setPickStatus('Existing scent kept.');return;}
      data=await trackerRequest('usage2027Log',{...payload,replaceExisting:data.existing});
      if(data.conflict)throw new Error('Today’s entry changed. Refresh and try again.');
    }
    applyHistory(data);
    setPickStatus('Logged in Fragrance Usage 2027: '+i.House+' · '+i.Fragrance+' ('+data.today+').');
  }catch(e){setPickStatus('Could not confirm log: '+e.message+' · Refresh rotation before retrying.');}
  finally{state.trackerBusy=false;$('wearButton').disabled=!state.trackerReady;$('trackerDisconnect').disabled=false;$('trackerRefresh').disabled=false;}
}
function renderWearIntel(){const wears=state.wears,month=wears.filter(w=>w.Date.slice(0,7)===sydneyDate().slice(0,7));const counts={};wears.forEach(w=>{const n=[w.House,w.Fragrance].filter(Boolean).join(' · ');counts[n]=(counts[n]||0)+1});const top=Object.entries(counts).sort((a,b)=>b[1]-a[1])[0];const last=lastWearMap(),neg=state.catalogue.filter(available).map(i=>({i,days:daysSince(last.get(norm(i.Fragrance)))})).sort((a,b)=>b.days-a.days);$('wearCount').textContent=state.trackerReady?wears.length:'—';$('wearMonth').textContent=state.trackerReady?month.length:'—';$('mostWorn').textContent=top?top[0].split(' · ').pop():'—';$('neglectedCount').textContent=state.trackerReady?neg.filter(x=>x.days>90).length:'—';$('recentWears').innerHTML=wears.slice(0,8).map(w=>`<div class="mini-row"><div><strong>${esc(w.House)} · ${esc(w.Fragrance)}</strong><span>Fragrance Usage 2027</span></div><em>${esc(w.Date.split('-').reverse().join('/'))}</em></div>`).join('')||'<div class="empty">No wears logged yet.</div>';$('neglected').innerHTML=state.trackerReady?neg.slice(0,6).map(x=>`<button class="mini-row neglected-pick" data-id="${esc(x.i.ID)}"><div><strong>${esc(x.i.House)} · ${esc(x.i.Fragrance)}</strong><span>${x.days>9000?'Never logged':x.days+' days since last wear'} · ${esc(x.i['Scent Style']||'')}</span></div><em>Pick</em></button>`).join(''):'<div class="empty">Connect your tracker to see neglected fragrances.</div>'; }
async function load(){
  const res=await fetch('../settings.json',{cache:'no-store'});
  if(!res.ok)throw new Error('Settings could not load ('+res.status+'). Refresh and try again.');
  state.settings=await res.json();
  const cat=await get('catalogue');state.catalogue=cat.items||[];state.catalogueReady=true;
  renderWearIntel();renderSearch();
  $('dailyStatus').textContent=`Ready · ${state.catalogue.filter(available).length} available fragrances · ${seasonFor()} in Sydney`;
  $('trackerConnect').disabled=false;$('trackerKey').disabled=false;
  await Promise.all([weather(),sessionRecord()?connectTracker({restoring:true}):Promise.resolve()]);
}
$('trackerConnectFields').onsubmit=e=>{e.preventDefault();connectTracker();};
$('trackerDisconnect').onclick=()=>disconnectTracker();
$('trackerForget').onclick=()=>disconnectTracker();
$('trackerRetry').onclick=()=>connectTracker({restoring:true});
$('trackerRefresh').onclick=refreshTracker;
$('scentSearch').oninput=renderSearch;
$('clearScentSearch').onclick=()=>{$('scentSearch').value='';renderSearch();$('scentSearch').focus();};
$('scentSearch').onkeydown=e=>{
  if(e.key==='Escape'&&$('scentSearch').value){e.preventDefault();$('clearScentSearch').onclick();}
  if(e.key==='Enter'&&state.searchResults.length===1){e.preventDefault();chooseScent(state.searchResults[0].ID);}
};
$('scentResults').onclick=e=>{const b=e.target.closest('[data-id]');if(b)chooseScent(b.dataset.id);};
$('pickButton').onclick=pick;
$('surpriseButton').onclick=()=>{$('mood').value='Something different';$('dayType').value='Surprise me';pick();};
$('rerollButton').onclick=pick;
$('wearButton').onclick=wear;
$('refreshWeather').onclick=weather;
$('alternatives').onclick=e=>{const b=e.target.closest('[data-id]');if(b)chooseScent(b.dataset.id);};
$('neglected').onclick=e=>{const b=e.target.closest('[data-id]');if(b)chooseScent(b.dataset.id);};
load().catch(e=>{$('dailyStatus').textContent='Could not load Daily Pick: '+(e.message||e);$('scentResultsMeta').textContent='Could not load the catalogue. Refresh and try again.';});
})();
