(async function(){
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  window.addEventListener('load', () => { if (!location.hash) window.scrollTo({ top: 0, left: 0, behavior: 'auto' }); });

  const MASTER_SHEET_ID = '1GSW1Bytauoi53o4orbojoZl9K-ixL4Y4Mj6NyehzCrc';
  const DEFAULT_CSV = `https://docs.google.com/spreadsheets/d/${MASTER_SHEET_ID}/gviz/tq?tqx=out:csv&sheet=Catalogue`;
  const DEFAULT_PACKS_CSV = `https://docs.google.com/spreadsheets/d/${MASTER_SHEET_ID}/gviz/tq?tqx=out:csv&sheet=Discovery%20Packs`;
  const $ = (id) => document.getElementById(id);
  const grid = $('catalogueGrid');
  const search = $('search');
  const categoryFilter = $('categoryFilter');
  const occasionFilter = $('occasionFilter');
  const collectionFilter = $('collectionFilter');
  const sortBy = $('sortBy');
  const resultCount = $('resultCount');
  const statCount = $('stat-count');
  const featuredGrid = $('featuredGrid');
  const floatingCart = $('floatingCart');
  const floatingCartCount = $('floatingCartCount');
  const floatingCartTotal = $('floatingCartTotal');
  const cart = [];
  let data = [];
  let packs = [];
  let settings = {};
  const delivery = window.DeadEndDelivery;
  let deliveryMethod = "express";
  const promotions=window.DeadEndPromotion;
  let activePromo=null,promoRequest=0,promoFailure="";
  let catalogueSource = 'live';
  let quickSpecialFilter = 'all';
  let landingSelection = true;
  const LANDING_CARD_LIMIT = 8;

  // Public-site performance guard: never let a slow Google/Apps Script request
  // hold the entire storefront in a loading state indefinitely.
  async function fetchWithTimeout(url, options = {}, timeoutMs = 4500){
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, Object.assign({}, options, { signal: controller.signal }));
    } finally {
      clearTimeout(timer);
    }
  }

  async function getJson(file, fallback){
    try { const res = await fetch(file, { cache: 'no-store' }); if(!res.ok) throw new Error(res.status); return await res.json(); }
    catch(error){ console.error('Could not load ' + file, error); return fallback; }
  }

  async function getText(file){
    const res = await fetch(file, { cache: 'no-store' });
    if(!res.ok) throw new Error(file + ' returned ' + res.status);
    const text = await res.text();
    if(!text || !text.trim()) throw new Error(file + ' is empty');
    return text;
  }

  async function getCsv(url){
    const errors = [];

    // Preferred live source: the same Apps Script catalogue endpoint used by Admin.
    // If unavailable, continue to published Google Sheets, then local fallback/cache.
    const appsScriptEndpoint = settings.adminWriteEndpoint || '';
    if(appsScriptEndpoint){
      try {
        const liveUrl = appsScriptEndpoint + (appsScriptEndpoint.includes('?') ? '&' : '?') + 'action=catalogue&cacheBust=' + Date.now();
        const liveRes = await fetchWithTimeout(liveUrl, { cache:'no-store', redirect:'follow' }, 4000);
        if(!liveRes.ok) throw new Error('Apps Script returned ' + liveRes.status);
        const liveJson = await liveRes.json();
        const liveItems = liveJson && Array.isArray(liveJson.items) ? liveJson.items : [];
        if(!liveItems.length) throw new Error('Apps Script catalogue returned no items');
        const text = objectsToCsv(liveItems);
        catalogueSource = 'live';
        saveCatalogueCache(text);
        return text;
      } catch(appsScriptError){
        errors.push('Apps Script: ' + (appsScriptError.message || String(appsScriptError)));
        console.warn('Apps Script catalogue read failed, trying published Google Sheet', appsScriptError);
      }
    }
    const noCacheUrl = url + (url.includes('?') ? '&' : '?') + 'cacheBust=' + Date.now();
    try {
      const res = await fetchWithTimeout(noCacheUrl, { cache: 'no-store', redirect: 'follow' }, 4000);
      if(!res.ok) throw new Error('Google Sheet returned ' + res.status);
      const text = await res.text();
      if (text && text.trim()) { catalogueSource = 'live'; saveCatalogueCache(text); return text; }
      throw new Error('Google Sheet returned an empty CSV');
    } catch (fetchError) {
      errors.push(fetchError.message || String(fetchError));
      console.warn('CSV fetch failed, trying Google Sheets JSONP fallback', fetchError);
    }

    try {
      const text = await getCsvViaGviz(url);
      catalogueSource = 'jsonp';
      saveCatalogueCache(text);
      return text;
    } catch (jsonpError) {
      errors.push(jsonpError.message || String(jsonpError));
      console.warn('Google Sheets JSONP fallback failed, trying local backup', jsonpError);
    }

    try {
      const text = await getLocalCatalogueBackup();
      catalogueSource = text.source;
      return text.csv;
    } catch (backupError) {
      errors.push(backupError.message || String(backupError));
      throw new Error('Catalogue could not load from live Google Sheets, JSONP, local backup, or browser cache. ' + errors.join(' | '));
    }
  }


  async function getSheetCsvOnly(url){
    const noCacheUrl = url + (url.includes('?') ? '&' : '?') + 'cacheBust=' + Date.now();
    try {
      const res = await fetchWithTimeout(noCacheUrl, { cache: 'no-store', redirect: 'follow' }, 4000);
      if(!res.ok) throw new Error('Google Sheet returned ' + res.status);
      const text = await res.text();
      if(text && text.trim()) return text;
      throw new Error('Google Sheet returned an empty CSV');
    } catch(fetchError) {
      console.warn('Sheet CSV fetch failed, trying JSONP', fetchError);
    }
    return await getCsvViaGviz(url);
  }

  async function getLocalCatalogueBackup(){
    // Prefer the last successful live catalogue in this browser over the packaged
    // snapshot. This avoids bringing back stale stock/archive states after a network hiccup.
    try {
      const cached = localStorage.getItem('deadend_catalogue_csv_cache_v1');
      if(cached && cached.trim()) return { source: 'browser-cache', csv: cached };
    } catch(e) {}
    const backupFile = settings.catalogueFallbackFile || 'catalogue-fallback.json';
    try {
      const raw = await getText(backupFile);
      const trimmed = raw.trim();
      if(trimmed.startsWith('[') || trimmed.startsWith('{')){
        const parsed = JSON.parse(trimmed);
        const items = Array.isArray(parsed) ? parsed : (Array.isArray(parsed.items) ? parsed.items : []);
        if(!items.length) throw new Error(backupFile + ' has no catalogue items');
        return { source: 'backup-file', csv: items.some(item=>item && typeof item==='object' && ('Fragrance' in item || 'House' in item)) ? objectsToCsv(items) : fragrancesToCsv(items) };
      }
      return { source: 'backup-file', csv: raw };
    } catch(fileError){
      console.warn('Local catalogue backup file failed', fileError);
    }
    throw new Error('No usable local catalogue backup found');
  }

  function saveCatalogueCache(csv){
    try { localStorage.setItem('deadend_catalogue_csv_cache_v1', csv); } catch(e) {}
  }

  function objectsToCsv(items){
    if(!Array.isArray(items) || !items.length) return '';
    const headers=[];
    const seen=new Set();
    items.forEach(item=>Object.keys(item || {}).forEach(key=>{
      if(!seen.has(key)){ seen.add(key); headers.push(key); }
    }));
    const rows=[headers.map(csvEscape).join(',')];
    items.forEach(item=>{
      rows.push(headers.map(h=>csvEscape(item && item[h] != null ? item[h] : '')).join(','));
    });
    return rows.join('\n');
  }

  function fragrancesToCsv(items){
    const headers=['ID','House','Fragrance','Collection','Scent Style','Gender','Main Accords','Emojis','Inspiration House','Inspired By','3mL','5mL','10mL','Fragrantica','Added Date','Featured','Featured Start','Featured Note','Staff Pick','Season','Occasion','Stock','Status','Concentration','Image'];
    const rows=[headers];
    items.forEach(item=>{
      rows.push(headers.map(h=>{
        const key = cleanHeader(h);
        const val = item[key] ?? item[h] ?? item[camelKey(h)] ?? (h==='Image'?item.imageUrl:undefined) ?? '';
        return csvEscape(val);
      }));
    });
    return rows.map(r=>r.join(',')).join('\n');
  }

  function camelKey(label){
    return String(label || '').replace(/[^a-zA-Z0-9]+(.)/g,(_,c)=>c.toUpperCase()).replace(/^[A-Z]/,c=>c.toLowerCase());
  }

  function getCsvViaGviz(url){
    return new Promise((resolve, reject) => {
      const publishedMatch = url.match(/\/d\/e\/([^/]+)\//);
      const editMatch = url.match(/\/d\/([^/]+)\//);
      const sheetId = publishedMatch ? publishedMatch[1] : (editMatch ? editMatch[1] : '');
      const gidMatch = url.match(/[?&]gid=([^&]+)/);
      const sheetMatch = url.match(/[?&]sheet=([^&]+)/);
      const sheetName = sheetMatch ? decodeURIComponent(sheetMatch[1].replace(/\+/g,' ')) : '';
      if (!sheetId || (!gidMatch && !sheetName)) return reject(new Error('Could not read Google Sheet ID, gid, or sheet name from settings.json'));
      const gid = gidMatch ? gidMatch[1] : '';
      const callbackName = '__deadendSheetCallback_' + Date.now();
      const script = document.createElement('script');
      const timeout = setTimeout(() => {
        cleanup();
        reject(new Error('Google Sheets JSONP fallback timed out'));
      }, 12000);
      function cleanup(){
        clearTimeout(timeout);
        if (script.parentNode) script.parentNode.removeChild(script);
        try { delete window[callbackName]; } catch(e) { window[callbackName] = undefined; }
      }
      window[callbackName] = (response) => {
        try {
          const table = response && response.table;
          if (!table || !Array.isArray(table.cols) || !Array.isArray(table.rows)) throw new Error('Invalid Google Sheets table response');
          const rows = [];
          rows.push(table.cols.map(col => col.label || col.id || '').join(','));
          table.rows.forEach(row => {
            const cells = (row.c || []).map(cell => csvEscape(cell ? (cell.f || cell.v || '') : ''));
            rows.push(cells.join(','));
          });
          cleanup();
          resolve(rows.join('\n'));
        } catch (error) {
          cleanup();
          reject(error);
        }
      };
      script.onerror = () => { cleanup(); reject(new Error('Google Sheets JSONP script could not load')); };
      const base = publishedMatch ? `https://docs.google.com/spreadsheets/d/e/${encodeURIComponent(sheetId)}/gviz/tq` : `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}/gviz/tq`;
      const params = gid ? `gid=${encodeURIComponent(gid)}` : `sheet=${encodeURIComponent(sheetName)}`;
      script.src = `${base}?${params}&tqx=responseHandler:${callbackName}`;
      document.head.appendChild(script);
    });
  }

  function csvEscape(value){
    const text = String(value ?? '');
    if (/[",\n\r]/.test(text)) return '"' + text.replace(/"/g, '""') + '"';
    return text;
  }

  function parseCsv(text){
    const rows=[]; let row=[]; let cell=''; let quoted=false;
    for(let i=0;i<text.length;i++){
      const ch=text[i], next=text[i+1];
      if(ch==='"' && quoted && next==='"'){ cell+='"'; i++; continue; }
      if(ch==='"'){ quoted=!quoted; continue; }
      if(ch===',' && !quoted){ row.push(cell); cell=''; continue; }
      if((ch==='\n'||ch==='\r') && !quoted){ if(ch==='\r'&&next==='\n') i++; row.push(cell); rows.push(row); row=[]; cell=''; continue; }
      cell+=ch;
    }
    if(cell || row.length){ row.push(cell); rows.push(row); }
    return rows.filter(r => r.some(c => String(c || '').trim() !== ''));
  }

  const cleanHeader = h => String(h || '').trim().toLowerCase().replace(/[^a-z0-9]/g,'');
  function get(row, keys){
    for(const key of keys){ const val=row[cleanHeader(key)]; if(val !== undefined && String(val).trim() !== '') return String(val).trim(); }
    return '';
  }
  function moneyText(value){
    const v=String(value || '').trim(); if(!v) return ''; if(/^n\/?a$/i.test(v)) return 'N/A'; if(v.includes('$')) return v;
    const num=v.match(/\d+(?:\.\d{1,2})?/); return num ? '$' + num[0].replace(/\.00$/,'') : v;
  }
  function truthy(value){ return ['true','yes','y','1','x'].includes(String(value || '').trim().toLowerCase()); }
  function toIsoDate(value){
    const raw=String(value || '').trim(); if(!raw) return ''; if(/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
    const parts=raw.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/);
    if(parts){ const d=parts[1].padStart(2,'0'), m=parts[2].padStart(2,'0'), y=parts[3].length===2?'20'+parts[3]:parts[3]; return `${y}-${m}-${d}`; }
    const date=new Date(raw); return Number.isNaN(date.getTime()) ? raw : date.toISOString().slice(0,10);
  }

  function normaliseCollection(value, house){
    const raw = String(value || '').trim();
    if (raw) {
      const l=raw.toLowerCase();
      if(l.includes('designer')) return 'Designer';
      if(l.includes('niche')) return 'Niche';
      if(l.includes('middle')) return 'Middle Eastern';
      if(l.includes('inspired') || l.includes('dupe') || l.includes('clone')) return 'Inspired';
      return raw;
    }
    const h = String(house || '').toLowerCase();
    const inspired = ['jalu','bujairami','maison alhambra','french avenue','fragrance world','flavia','palermo','riiffs','riffs','paris corner'];
    const middleEastern = ['lattafa','ahmed al maghrabi','ahmed al maghribi','rayhaan','swiss arabian','afnan','armaf','assaf','ibraheem alqurashi','junaid','rasasi'];
    const niche = ['xerjoff','mancera','mfk','maison francis kurkdjian','parfums de marly','amouage','roja','goldfield','penhaligon'];
    const designer = ['hugo boss','azzaro','issey miyake','giorgio armani','armani','paco rabanne','rabanne','ralph lauren','viktor&rolf','valentino','carolina herrera'];
    if (inspired.some(x => h.includes(x))) return 'Inspired';
    if (middleEastern.some(x => h.includes(x))) return 'Middle Eastern';
    if (niche.some(x => h.includes(x))) return 'Niche';
    if (designer.some(x => h.includes(x))) return 'Designer';
    return 'Inspired';
  }

  function shouldShowInspiration(f){
    const c = String(f.collection || '').toLowerCase();
    const insp = String(f.inspiration || '').trim();
    const clean = insp.toLowerCase();
    const hasRealInspiration = !!insp && clean !== 'original' && clean !== 'unique' && !clean.includes('original creation');
    if (!hasRealInspiration) return false;
    if (c.includes('designer') || c.includes('niche')) return false;
    if (c.includes('middle')) return true;
    return c.includes('inspired') || c.includes('dupe') || c.includes('clone');
  }

  function collectionClass(collection){
    const c = String(collection || '').toLowerCase();
    if (c.includes('designer')) return 'designer';
    if (c.includes('niche')) return 'niche';
    if (c.includes('middle')) return 'middle';
    if (c.includes('inspired') || c.includes('dupe') || c.includes('clone')) return 'inspired';
    return 'other';
  }

  function csvToFragrances(csvText){
    const rows=parseCsv(csvText); if(!rows.length) return [];
    const headers=rows[0].map(cleanHeader);
    return rows.slice(1).map(cols => {
      const row={}; headers.forEach((h,i)=>row[h]=cols[i]||'');
      const name=get(row,['Fragrance','Name','Fragrance Name']);
      const house=get(row,['House','Fragrance House']);
      const inspirationHouse=get(row,['Inspiration House','Inspired House']);
      const inspirationName=get(row,['Inspiration','Inspired By']);
      const inspiration=[inspirationHouse,inspirationName].filter(Boolean).join(' - ') || inspirationName || 'Original';
      const gender=get(row,['Gender']);
      const collection=normaliseCollection(get(row,['Collection','Category']), house);
      const category=get(row,['Scent Style','ScentStyle','Profile']) || 'Other';
      const occasion=get(row,['Occasion']) || get(row,['Season']) || 'Anytime';
      const concentration=get(row,['Concentration']);
      const desc=get(row,['Description','Notes']);
      // Gender is used for filtering only; don't repeat "Women's scent" on the card.
      // Concentration gets its own compact slot and only displays when it is an Extrait.
      const notes=[desc].filter(Boolean).join(' ');
      const concentrationLabel=/extrait/i.test(String(concentration || '')) ? 'Extrait' : '';
      return {
        id:get(row,['ID','Id','SKU','Code']),
        name, house, inspiration, inspirationHouse, collection, category, gender, notes, concentrationLabel,
        accords:get(row,['Main Accords','Accords','Main accords','Scent Notes','Notes']) || category,
        emojis:get(row,['Emojis','Emoji']) || '✨',
        imageUrl:get(row,['Image','Image URL','Bottle Image URL','Bottle Image','BottleImageURL','Photo','Photo URL']),
        p3:moneyText(get(row,['3mL','3 ml','3'])),
        p5:moneyText(get(row,['5mL','5 ml','5'])),
        p10:moneyText(get(row,['10mL','10 ml','10'])),
        fragranticaUrl:get(row,['Fragrantica','Fragrantica URL','Fragrantica Link']),
        addedDate:toIsoDate(get(row,['Added Date','Date Added','Added'])),
        featured:truthy(get(row,['Featured'])),
        featuredStart:toIsoDate(get(row,['Featured Start','Feature Start','Featured Date','Feature Date','Fragrance of the Week Start'])),
        featuredNote:get(row,['Featured Note','Feature Note','Promo Note']),
        staffPick:truthy(get(row,['Staff Pick','StaffPick','Nick Pick'])),
        favourite:truthy(get(row,['Favourite','Favorite'])),
        timesFeatured:Number(get(row,['Times Featured','TimesFeatured']) || 0),
        lastPromotionDate:toIsoDate(get(row,['Last Promotion Date','LastPromotionDate'])),
        season:get(row,['Season']),
        occasion,
        stock:get(row,['Stock']),
        status:get(row,['Status']) || 'In stock',
        seoSlug:get(row,['SEO Slug','Slug']),
        seoTitle:get(row,['SEO Title','Meta Title']),
        seoDescription:get(row,['SEO Description','Meta Description']),
        seoIntro:get(row,['SEO Intro','SEO Introduction']),
        seoKeywords:get(row,['SEO Keywords']),
        seoFaq:get(row,['SEO FAQ','FAQ']),
        seoSimilar:get(row,['SEO Similar Fragrances','Similar Fragrances']),
        seoInternalLinks:get(row,['SEO Internal Links','Internal Links']),
        seoScore:get(row,['SEO Score'])
      };
    }).filter(f => f.name && isPublicVisible(f));
  }


  function sheetCsvUrl(sheetName){
    const id = settings.masterSheetId || MASTER_SHEET_ID;
    if(!id) return '';
    return `https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(sheetName)}`;
  }

  function getPackCsvUrl(){
    return settings.discoveryPacksCsvUrl || settings.packsCsvUrl || sheetCsvUrl('Discovery Packs') || DEFAULT_PACKS_CSV;
  }

  async function loadDiscoveryPacks(){
    try {
      const csv = await getSheetCsvOnly(getPackCsvUrl());
      const parsed = csvToPacks(csv);
      if(parsed.length) return parsed;
      throw new Error('Discovery Packs sheet returned no active packs');
    } catch(error) {
      console.warn('Discovery Packs sheet failed, using packs.json backup', error);
      const fallback = await getJson('packs.json', []);
      return Array.isArray(fallback) ? fallback : [];
    }
  }

  function csvToPacks(csvText){
    const rows=parseCsv(csvText); if(!rows.length) return [];
    const headers=rows[0].map(cleanHeader);
    const objects=rows.slice(1).map(cols=>{ const row={}; headers.forEach((h,i)=>row[h]=cols[i]||''); return row; });
    const groups = new Map();
    objects.forEach((row, idx)=>{
      const active = get(row,['Active','Visible','Show','Enabled']);
      const status = get(row,['Status']);
      if(active && ['no','false','0','hide','hidden','archive','archived','off'].includes(active.toLowerCase())) return;
      if(status && ['inactive','hidden','hide','archive','archived','off','no'].includes(status.toLowerCase())) return;
      const id = get(row,['Pack ID','PackID','ID','Pack Code']) || slugify(get(row,['Pack Name','Name','Title']) || ('pack-' + idx));
      if(!id) return;
      const key = id.toLowerCase();
      if(!groups.has(key)){
        groups.set(key, {
          id,
          title:get(row,['Pack Name','Name','Title']) || id,
          name:get(row,['Pack Name','Name','Title']) || id,
          emoji:get(row,['Emoji','Emojis']) || '🧪',
          emojis:get(row,['Emoji','Emojis']) || '🧪',
          tagline:get(row,['Tagline','Short Description','Subtitle']) || 'Curated discovery pack',
          description:get(row,['Description','Desc','Notes']) || '',
          discount:Number(get(row,['Discount','Discount %','Discount Percent']) || settings.packDiscountPercent || 15),
          sizeMl:Number(String(get(row,['Size mL','Size','Sample Size','mL']) || '3').replace(/[^0-9.]/g,'')) || 3,
          count:Number(get(row,['Count','Samples','Number of Samples']) || 0),
          items:[],
          itemNames:[],
          fallbackItems:[],
          fallbackNames:[]
        });
      }
      const pack = groups.get(key);
      const order = Number(get(row,['Order','Sort','Position']) || idx + 1);
      addPackTokens(pack.items, get(row,['Fragrance ID','FragranceID','Item ID','ItemID','Catalogue ID','CatalogueID','IDs','Items','Fragrance IDs']));
      addPackTokens(pack.itemNames, get(row,['Fragrance','Fragrance Name','Item','Items by Name','Names','Fragrances']));
      addPackTokens(pack.fallbackItems, get(row,['Fallback ID','FallbackID','Fallback IDs','Fallback Items']));
      addPackTokens(pack.fallbackNames, get(row,['Fallback','Fallback Name','Fallback Names']));
      pack._order = Math.min(pack._order ?? order, order);
    });
    return [...groups.values()]
      .map(pack=>{
        pack.items = uniqueTokens(pack.items);
        pack.itemNames = uniqueTokens(pack.itemNames);
        pack.fallbackItems = uniqueTokens(pack.fallbackItems);
        pack.fallbackNames = uniqueTokens(pack.fallbackNames);
        if(!pack.count) pack.count = pack.items.length || pack.itemNames.length || 3;
        return pack;
      })
      .filter(pack => pack.items.length || pack.itemNames.length)
      .sort((a,b)=>(a._order||999)-(b._order||999));
  }

  function addPackTokens(target, value){
    String(value || '')
      .split(/[\n;,|]+/)
      .map(v=>v.trim())
      .filter(Boolean)
      .forEach(v=>target.push(v));
  }

  function uniqueTokens(values){
    const seen=new Set();
    return values.filter(v=>{ const key=String(v).trim().toLowerCase(); if(!key || seen.has(key)) return false; seen.add(key); return true; });
  }

  function slugify(value){ return String(value || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,''); }
  function fragranceUrl(f){
    const siteUrl = String(settings.siteUrl || 'https://deadendscents.com').replace(/\/$/, '');
    const slug = f.seoSlug || slugify(`${f.house || ''} ${f.name || ''}`);
    return siteUrl + '/fragrances/' + slug + '/';
  }



  function castSettingValue(key, value){
    const numericKeys = new Set(['untrackedPostage','expressPostage','newArrivalDays','weeklyDiscountPercent','weeklyDiscountDays','packDiscountPercent']);
    if(key==='untrackedPostage'||key==='expressPostage') return delivery.amount(value);
    if(numericKeys.has(key)){
      const n = Number(String(value || '').replace(/[^0-9.]/g,''));
      return Number.isFinite(n) ? n : value;
    }
    return value;
  }

  function settingKey(label){
    const k = cleanHeader(label);
    const map = {
      businessname:'businessName',
      tagline:'tagline',
      facebookmessengerurl:'facebookMessengerUrl',
      messengerurl:'facebookMessengerUrl',
      messenger:'facebookMessengerUrl',
      whatsappurl:'whatsAppUrl',
      whatsapp:'whatsAppUrl',
      instagramurl:'instagramUrl',
      instagram:'instagramUrl',
      untrackedpostage:'untrackedPostage',
      expresspostage:'expressPostage',
      postage:'expressPostage',
      shippingcost:'expressPostage',
      defaultpostage:'expressPostage',
      shippingline:'shippingLine',
      shippingtext:'shippingLine',
      newbadgedays:'newArrivalDays',
      newarrivaldays:'newArrivalDays',
      weeklydiscount:'weeklyDiscountPercent',
      weeklydiscountpercent:'weeklyDiscountPercent',
      weeklydiscountpct:'weeklyDiscountPercent',
      weeklydiscountdays:'weeklyDiscountDays',
      packdiscount:'packDiscountPercent',
      packdiscountpercent:'packDiscountPercent',
      packdiscountpct:'packDiscountPercent',
      siteurl:'siteUrl',
      websiteurl:'siteUrl',
      googleanalyticsid:'googleAnalyticsId',
      ga4measurementid:'googleAnalyticsId',
      microsoftclarityid:'microsoftClarityId',
      clarityid:'microsoftClarityId',
      adminwriteendpoint:'adminWriteEndpoint',
      cataloguecsvurl:'catalogueCsvUrl',
      discoverypackscsvurl:'discoveryPacksCsvUrl',
      packscsvurl:'discoveryPacksCsvUrl',
      settingscsvurl:'settingsCsvUrl',
      fallbackcataloguefile:'catalogueFallbackFile',
      cataloguefallbackfile:'catalogueFallbackFile',
      mastersheetid:'masterSheetId'
    };
    return map[k] || (/^[a-z][a-z0-9]*$/i.test(String(label || '').trim()) ? String(label).trim() : '');
  }

  function csvToSettings(csvText){
    const rows = parseCsv(csvText); if(!rows.length) return {};
    const headers = rows[0].map(cleanHeader);
    const out = {};
    rows.slice(1).forEach(cols => {
      const row = {}; headers.forEach((h,i)=>row[h]=cols[i]||'');
      const label = get(row, ['Setting','Key','Name','Field']);
      const value = get(row, ['Value','Setting Value','Data']);
      if(!label || value === '') return;
      const key = settingKey(label);
      if(key) out[key] = castSettingValue(key, value);
    });
    return out;
  }

  async function loadLiveSettings(baseSettings){
    const endpoint = baseSettings.adminWriteEndpoint || baseSettings.settingsJsonEndpoint || '';
    if(endpoint){
      try {
        const url = endpoint + (endpoint.includes('?') ? '&' : '?') + 'action=settings&cacheBust=' + Date.now();
        const res = await fetchWithTimeout(url, { cache:'no-store', redirect:'follow' }, 2500);
        if(res.ok){
          const json = await res.json();
          const live = json && json.settings ? json.settings : json;
          if(live && typeof live === 'object' && Object.keys(live).length) return Object.assign({}, baseSettings, live);
        }
      } catch(error){
        console.warn('Settings Apps Script read failed, trying Settings CSV', error);
      }
    }
    const url = baseSettings.settingsCsvUrl || baseSettings.sheetSettingsCsvUrl || sheetCsvUrl('Settings');
    if(!url) return baseSettings;
    try {
      const csv = await getSheetCsvOnly(url);
      const live = csvToSettings(csv);
      if(Object.keys(live).length) return Object.assign({}, baseSettings, live);
    } catch(error) {
      console.warn('Settings sheet could not load, using settings.json fallback', error);
    }
    return baseSettings;
  }

  async function init(){
    // V2.6.3 cache-first boot: load the tiny local settings file, then paint the
    // storefront from browser cache / packaged fallback immediately. Live settings
    // and catalogue data refresh silently after the first paint.
    settings = await getJson('settings.json', {});
    settings = settings || {};
    updateDeliveryPrices(); updateCart();
    if(!settings.masterSheetId) settings.masterSheetId = MASTER_SHEET_ID;

    try {
      const local = await getLocalCatalogueBackup();
      catalogueSource = local.source;
      data = csvToFragrances(local.csv);
    } catch(error){
      console.warn('Fast local catalogue boot failed; falling back to live source', error);
      try {
        data = csvToFragrances(await getCsv(settings.catalogueCsvUrl || sheetCsvUrl('Catalogue') || DEFAULT_CSV));
      } catch(liveError){
        console.error(liveError);
        if(grid) grid.innerHTML='<div class="empty">Catalogue could not load.<br><small>' + escapeHtml(liveError.message || liveError) + '</small></div>';
        return;
      }
    }

    if(!data.length){
      if(grid) grid.innerHTML='<div class="empty">Catalogue is empty. Check the Catalogue tab headers.</div>';
      return;
    }

    renderStorefront(true);

    // Discovery Packs remain non-critical and never block FOTW/catalogue rendering.
    loadDiscoveryPacks().then(loadedPacks => {
      packs = loadedPacks;
      renderPacks();
    }).catch(error => {
      console.warn('Discovery Packs background load failed', error);
      packs = [];
      renderPacks();
    });

    // Refresh live settings/catalogue in the background. If fresher data arrives,
    // update the page without returning the customer to a loading state.
    (async()=>{
      try {
        const settingsBefore = JSON.stringify({
          weeklyDiscountPercent: settings.weeklyDiscountPercent ?? settings.weeklyDiscount ?? null,
          weeklyDiscountDays: settings.weeklyDiscountDays ?? settings.featuredDiscountDays ?? null,
          newArrivalDays: settings.newArrivalDays ?? null,
          expressPostage: settings.expressPostage ?? null,
          untrackedPostage: settings.untrackedPostage ?? null
        });
        const liveSettings = await loadLiveSettings(settings);
        if(liveSettings && typeof liveSettings === 'object') settings = liveSettings;
        if(!settings.masterSheetId) settings.masterSheetId = MASTER_SHEET_ID;
        const settingsAfter = JSON.stringify({
          weeklyDiscountPercent: settings.weeklyDiscountPercent ?? settings.weeklyDiscount ?? null,
          weeklyDiscountDays: settings.weeklyDiscountDays ?? settings.featuredDiscountDays ?? null,
          newArrivalDays: settings.newArrivalDays ?? null,
          expressPostage: settings.expressPostage ?? null,
          untrackedPostage: settings.untrackedPostage ?? null
        });
        const settingsChanged = settingsBefore !== settingsAfter;
        updateDeliveryPrices(); updateCart();

        const liveCsv = await getCsv(settings.catalogueCsvUrl || sheetCsvUrl('Catalogue') || DEFAULT_CSV);
        const fresh = csvToFragrances(liveCsv);
        if(fresh.length){
          const before = catalogueSignature(data);
          const after = catalogueSignature(fresh);
          data = fresh;
          // Re-render when catalogue OR live merchandising settings change.
          // This keeps cache-first loading fast while ensuring FOTW uses the
          // Google Sheet/Admin discount as soon as live settings arrive.
          if(before !== after || settingsChanged) renderStorefront(false);
          trackEvent('catalogue_refreshed', { fragrance_count: data.length, source: catalogueSource });
          setClarityTag('fragrance_count', data.length);
        } else if(settingsChanged) {
          renderStorefront(false);
        }
      } catch(error){
        console.warn('Background catalogue refresh failed; keeping instant local catalogue', error);
      }
    })();
  }

  function catalogueSignature(items){
    // Detect changes to bottle images, prices and merchandising as well as stock.
    return JSON.stringify(items || []);
  }

  function renderStorefront(firstBoot){
    showCatalogueSourceNotice();
    if(statCount) statCount.textContent=data.filter(isPublicVisible).length;
    updateDeliveryPrices();

    // Preserve active filters during a silent background catalogue refresh.
    const selectedCategory = categoryFilter ? categoryFilter.value : 'all';
    const selectedCollection = collectionFilter ? collectionFilter.value : 'all';
    const selectedOccasion = occasionFilter ? occasionFilter.value : 'all';
    resetOptions(categoryFilter,'All scent styles',[...new Set([...uniqueValues('category'),'Vanilla'])].sort((a,b)=>a.localeCompare(b)));
    resetOptions(collectionFilter,'All types',uniqueValues('collection'));
    resetOptions(occasionFilter,'All occasions',uniqueMultiValues('occasion'));
    if(categoryFilter && [...categoryFilter.options].some(o=>o.value===selectedCategory)) categoryFilter.value=selectedCategory;
    if(collectionFilter && [...collectionFilter.options].some(o=>o.value===selectedCollection)) collectionFilter.value=selectedCollection;
    if(occasionFilter && [...occasionFilter.options].some(o=>o.value===selectedOccasion)) occasionFilter.value=selectedOccasion;

    if(firstBoot){
      setupContactLinks(); setupAnalytics(); applySearchQueryFromUrl(); updateCart();
      trackEvent('catalogue_loaded', { fragrance_count: data.length, source: catalogueSource });
      setClarityTag('fragrance_count', data.length);
    }
    injectSeoSchema(); renderFeatured(); renderExploreHub(); render(); renderScentFinder();
  }

  // V2.7: all recommendations use the same live catalogue and existing cart.
  const finderQuestions = [
    { title:'What scent profile do you enjoy?', choices:[['Fresh & citrus','fresh citrus aquatic bergamot lemon grapefruit'],['Sweet & vanilla','sweet vanilla gourmand caramel'],['Woody & earthy','woody cedar sandalwood vetiver oud'],['Spicy & warm','spicy amber tobacco cinnamon saffron'],['Floral & soft','floral rose jasmine musk']] },
    { title:'When will you wear it?', choices:[['Everyday / office','daily office everyday work'],['Going out / date night','date evening night special'],['Warm weather','summer spring hot'],['Cool weather','winter autumn cold']] },
    { title:'What are you looking for?', choices:[['Something easy to wear','fresh clean versatile light'],['Something bold','strong intense rich oud spicy'],['Something sweet','sweet vanilla gourmand'],['Surprise me','']] }
  ];
  let finderAnswers=[], finderStep=0, finderOpen=false, finderPage=0;
  function finderWords(s){return String(s||'').toLowerCase().replace(/[^a-z0-9 ]/g,' ').split(/\s+/).filter(w=>w.length>2);}
  function finderScore(f){
    const style=(f.category||'')+' '+(f.notes||'')+' '+(f.accords||'');
    const occasion=(f.occasion||'')+' '+(f.season||'');
    const all=style+' '+occasion+' '+(f.name||'');
    return finderAnswers.reduce((sum,ans,i)=>{
      const target=i===0?style:i===1?occasion:all;
      const terms=finderWords(ans[1]);
      return sum+terms.reduce((n,w)=>n+(finderWords(target).includes(w)?(i===0?5:i===1?4:2):0),0);
    },0);
  }
  function finderTrack(name,params){trackEvent(name,Object.assign({feature:'scent_finder'},params||{}));}
  function renderScentFinder(){
    const choices=$('finderChoices'), question=$('finderQuestion'), results=$('finderResults'), quiz=$('finderQuiz');
    if(!choices||!data.length)return;
    if(finderStep>=finderQuestions.length){
      quiz.hidden=true; results.hidden=false;
      const ranked=data.filter(isPublicVisible).filter(f=>[f.p3,f.p5,f.p10].some(p=>parseMoney(p)>0)).map(f=>({f,score:finderScore(f)})).sort((a,b)=>b.score-a.score||String(a.f.name).localeCompare(String(b.f.name)));
      // Keep two strongest matches; rotate three other relevant scents.
      const anchors=ranked.slice(0,2);
      const relevant=ranked.slice(2).filter(item=>item.score>0);
      const pool=relevant.length?relevant:ranked.slice(2);
      const startAt=pool.length?(finderPage*3)%pool.length:0;
      const ordered=pool.slice(startAt).concat(pool.slice(0,startAt));
      const rotating=[],houseCounts=new Map();
      anchors.forEach(({f})=>{const h=String(f.house||'').toLowerCase();houseCounts.set(h,(houseCounts.get(h)||0)+1);});
      while(rotating.length<3 && ordered.length){
        let pick=ordered.findIndex(({f})=>!(houseCounts.get(String(f.house||'').toLowerCase())||0));
        if(pick<0)pick=ordered.findIndex(({f})=>(houseCounts.get(String(f.house||'').toLowerCase())||0)<2);
        if(pick<0)pick=0;
        const item=ordered.splice(pick,1)[0];rotating.push(item);
        const h=String(item.f.house||'').toLowerCase();houseCounts.set(h,(houseCounts.get(h)||0)+1);
      }
      const matches=anchors.concat(rotating).slice(0,5);
      const canShowMore=pool.length>3;
      results.innerHTML='<div class="finder-result-head"><div><p class="eyebrow">YOUR MATCHES</p><h3>Made for your preferences</h3><p>Explore these scents or add a sample straight to your cart.</p></div><button type="button" class="finder-secondary" id="finderTryAgain">Retake quiz</button></div><div class="finder-result-grid">'+matches.map(({f},i)=>{
        const prices=[['3mL',f.p3],['5mL',f.p5],['10mL',f.p10]].filter(x=>parseMoney(x[1])>0);
        const image=/^https?:\/\//i.test(String(f.imageUrl||''))?'<img referrerpolicy="no-referrer" src="'+escapeAttr(f.imageUrl)+'" alt="'+escapeAttr(f.house+' '+f.name)+'" loading="lazy">':'<div class="finder-placeholder">DeadEnd Scents</div>';
        return '<article class="finder-match">'+image+'<div class="finder-match-copy"><span class="finder-rank">MATCH '+(i+1)+'</span><p class="finder-house">'+escapeHtml(f.house)+'</p><h4>'+escapeHtml(f.name)+'</h4><p class="finder-reason">Why it matches: '+escapeHtml(String(f.accords||f.notes||f.category||'Matches your preferences').split(/[,;|]/).slice(0,3).join(', ').trim())+'</p><p class="finder-notes">'+escapeHtml(f.notes||f.category||'')+'</p><div class="finder-prices">'+prices.map(([size,price])=>'<button type="button" class="finder-add" data-id="'+escapeAttr(f.id)+'" data-size="'+size+'" aria-label="Add '+escapeAttr(size+' '+f.name)+' to cart">'+size+' · '+escapeHtml(discountedPriceText(price,f))+' <b>+</b></button>').join('')+'</div></div></article>';
      }).join('')+'</div>'+(canShowMore?'<div class="finder-more-wrap"><button type="button" class="finder-more" id="finderShowMore">Show 3 more matches <span aria-hidden="true">→</span></button><p>Keep your top two matches and see three more options.</p></div>':'');
      if(canShowMore)$('finderShowMore').addEventListener('click',()=>{finderPage++;finderTrack('scent_finder_show_more',{page:finderPage+1});renderScentFinder();});
      $('finderTryAgain').addEventListener('click',()=>{finderAnswers=[];finderStep=0;finderPage=0;finderTrack('scent_finder_restart');renderScentFinder();});
      results.querySelectorAll('.finder-add').forEach(btn=>btn.addEventListener('click',()=>{
        const f=data.find(x=>String(x.id)===btn.dataset.id);if(!f)return;
        const price=discountedPriceText(({ '3mL':f.p3,'5mL':f.p5,'10mL':f.p10 })[btn.dataset.size],f);
        addToCart({type:'sample',name:f.name,house:f.house,size:btn.dataset.size,price,discounted:parseMoney(price)<parseMoney(({ '3mL':f.p3,'5mL':f.p5,'10mL':f.p10 })[btn.dataset.size])});
        finderTrack('scent_finder_add_to_cart',{fragrance_name:f.name,sample_size:btn.dataset.size,value:parseMoney(price),currency:'AUD'});
        trackEvent('add_to_cart',{fragrance_name:f.name,house:f.house,sample_size:btn.dataset.size,value:parseMoney(price),currency:'AUD',source:'scent_finder'});
        btn.textContent='Added ✓';setTimeout(()=>{btn.textContent=btn.dataset.size+' · '+price+' +';},1200);
      }));
      return;
    }
    quiz.hidden=false;results.hidden=true;
    const q=finderQuestions[finderStep];$('finderStep').textContent=finderStep+1;question.textContent=q.title;
    choices.innerHTML='';q.choices.forEach(([label,terms])=>{
      const btn=document.createElement('button');btn.type='button';btn.className='finder-choice';btn.textContent=label;
      btn.addEventListener('click',()=>{if(!finderOpen){finderOpen=true;finderTrack('scent_finder_start');}finderAnswers[finderStep]=[label,terms];finderPage=0;finderTrack('scent_finder_answer',{question_number:finderStep+1,answer:label});finderStep++;if(finderStep===3)finderTrack('scent_finder_complete',{recommendation_count:5});renderScentFinder();});choices.appendChild(btn);
    });
    $('finderBack').hidden=finderStep===0;
  }
  // V2.7.2: keep the homepage compact until a visitor opts into the quiz.
  const finderToggle=$('finderToggle'), finderContent=$('finderContent');
  function setFinderExpanded(expanded){
    if(!finderToggle||!finderContent)return;
    finderContent.hidden=!expanded;
    finderToggle.setAttribute('aria-expanded',String(expanded));
    finderToggle.innerHTML=expanded?'Hide Quiz <span aria-hidden="true">↑</span>':'Start Scent Finder <span aria-hidden="true">→</span>';
    $('scentFinder')?.classList.toggle('finder-expanded',expanded);
    if(expanded && !finderContent.dataset.initialized){finderContent.dataset.initialized='1';renderScentFinder();}
  }
  if(finderToggle)finderToggle.addEventListener('click',()=>setFinderExpanded(finderContent.hidden));
  if(location.hash==='#scentFinder')setFinderExpanded(true);
  document.querySelectorAll('a[href="#scentFinder"]').forEach(a=>a.addEventListener('click',()=>setFinderExpanded(true)));
  if($('finderBack'))$('finderBack').addEventListener('click',()=>{finderStep=Math.max(0,finderStep-1);renderScentFinder();});
  if($('finderReset'))$('finderReset').addEventListener('click',()=>{finderStep=0;finderAnswers=[];finderPage=0;finderOpen=false;renderScentFinder();});

  function uniqueValues(key){ return [...new Set(data.map(x=>x[key]).filter(Boolean))].sort(); }
  function uniqueMultiValues(key){ const values=new Set(); data.forEach(x=>String(x[key]||'').split(',').map(v=>v.trim()).filter(Boolean).forEach(v=>values.add(v))); return [...values].sort(); }
  function resetOptions(select, allLabel, values){ if(!select) return; select.innerHTML=`<option value="all">${allLabel}</option>`; values.forEach(v=>{ const opt=document.createElement('option'); opt.value=v; opt.textContent=v; select.appendChild(opt); }); }
  function showCatalogueSourceNotice(){ /* V2 intentionally renders its full local snapshot first; no customer-facing error banner. */ }
  function fieldContains(value, selected){ if(selected==='all') return true; return String(value||'').split(',').map(v=>v.trim()).includes(selected) || String(value||'')===selected; }
  function isPublicVisible(f){
    const stock = String((f && f.stock) || '').trim().toLowerCase();
    const status = String((f && f.status) || '').trim().toLowerCase();
    const blocked = (value) => !value || !(
      value === 'archive' || value === 'archived' || value.startsWith('archive') ||
      value === 'hidden' || value === 'hide' || value === 'inactive' || value === 'off'
    );
    return blocked(stock) && blocked(status);
  }
  function match(f){
    const q=search.value.trim().toLowerCase();
    const combined=[f.name,f.house,f.inspiration,f.collection,f.category,f.occasion,f.season,f.notes,f.emojis,f.gender].join(' ').toLowerCase();
    const specialOk = quickSpecialFilter === 'all'
      || (quickSpecialFilter === 'women' && String(f.gender || '').toLowerCase().includes('women'))
      || (quickSpecialFilter === 'new' && isNewArrival(f))
      || (quickSpecialFilter === 'staff' && !!f.staffPick)
      || (quickSpecialFilter === 'best');
    return specialOk && fieldContains(f.category,categoryFilter.value) && fieldContains(f.collection,collectionFilter.value) && fieldContains(f.occasion,occasionFilter.value) && (!q || combined.includes(q));
  }
  function isNewArrival(f){
    const raw=f.addedDate; if(!raw) return false; const added=new Date(raw); if(Number.isNaN(added.getTime())) return false;
    const days=Number(settings.newArrivalDays || 45); return (Date.now()-added.getTime()) <= days*24*60*60*1000;
  }
  function inspirationHouse(f){ if(f.inspirationHouse) return f.inspirationHouse; const insp=String(f.inspiration||'').trim(); if(!insp || insp.toLowerCase()==='original' || insp.toLowerCase().includes('original creation') || insp.toLowerCase()==='unique') return ''; return insp.split(' - ')[0].trim(); }
  function parseMoney(value){ const text=String(value||'').trim(); const matches=[...text.matchAll(/\$\s*(\d+(?:\.\d{1,2})?)/g)]; if(matches.length) return Number(matches[matches.length-1][1]); const plain=text.match(/^(\d+(?:\.\d{1,2})?)$/); return plain?Number(plain[1]):0; }

  function money(value){
    const rounded = Math.round(Number(value || 0) * 100) / 100;
    return '$' + (Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2));
  }
  function weeklyDiscountPercent(){
    const n = Number(settings.weeklyDiscountPercent || settings.weeklyDiscount || 20);
    return Number.isFinite(n) && n > 0 ? n : 20;
  }
  function weeklyDiscountDays(){
    const n = Number(settings.weeklyDiscountDays || settings.featuredDiscountDays || 7);
    return Number.isFinite(n) && n > 0 ? n : 7;
  }
  function featuredStart(f){
    const raw = f.featuredStart || f.featureStart || f.featuredDate || f.addedDate;
    const date = raw ? new Date(raw) : null;
    return date && !Number.isNaN(date.getTime()) ? date : null;
  }
  function isFeaturedDiscountActive(f){
    if (!f || !f.featured) return false;
    const start = featuredStart(f);
    if (!start) return true;
    const now = new Date();
    const diff = now.getTime() - start.getTime();
    return diff >= 0 && diff < weeklyDiscountDays() * 24 * 60 * 60 * 1000;
  }
  function discountEndsText(f){
    const start = featuredStart(f);
    if (!start) return weeklyDiscountPercent() + '% off this featured fragrance';
    const end = new Date(start.getTime() + weeklyDiscountDays() * 24 * 60 * 60 * 1000);
    const left = end.getTime() - Date.now();
    if (left <= 0) return 'Weekly discount ended';
    const days = Math.floor(left / (24 * 60 * 60 * 1000));
    const hours = Math.floor((left % (24 * 60 * 60 * 1000)) / (60 * 60 * 1000));
    return days > 0 ? `Ends in ${days}d ${hours}h` : `Ends in ${hours}h`;
  }
  function discountedPriceText(price, f){
    const original = parseMoney(price);
    if (!original || !isFeaturedDiscountActive(f)) return String(price || '').trim();
    return money(Math.floor(original * (1 - (weeklyDiscountPercent() / 100))));
  }
  function firstAvailablePrice(f){ return [f.p3,f.p5,f.p10].map(parseMoney).find(n=>n>0)||0; }
  function newDateValue(f){ const date=f.addedDate?new Date(f.addedDate):null; return date&&!Number.isNaN(date.getTime())?date.getTime():0; }
  function popularityScore(f){
    let score=0;
    if(f.staffPick) score+=40;
    if(f.favourite) score+=25;
    if(f.featured) score+=20;
    score+=Math.min(30, Number(f.timesFeatured||0)*4);
    if(isNewArrival(f)) score+=5;
    const stock=String(f.stock||'').toLowerCase();
    if(stock.includes('out')) score-=100;
    return score;
  }
  function sortFragrances(items){
    const mode=sortBy?sortBy.value:'newest'; const sorted=[...items];
    const byText=getter=>sorted.sort((a,b)=>String(getter(a)||'').localeCompare(String(getter(b)||''),undefined,{sensitivity:'base'}) || String(a.name||'').localeCompare(String(b.name||''),undefined,{sensitivity:'base'}));
    if(mode==='house') return byText(x=>x.house); if(mode==='inspirationHouse') return byText(inspirationHouse); if(mode==='priceLow') return sorted.sort((a,b)=>firstAvailablePrice(a)-firstAvailablePrice(b) || a.name.localeCompare(b.name)); if(mode==='priceHigh') return sorted.sort((a,b)=>firstAvailablePrice(b)-firstAvailablePrice(a) || a.name.localeCompare(b.name)); if(mode==='newest') return sorted.sort((a,b)=>newDateValue(b)-newDateValue(a) || a.name.localeCompare(b.name)); return byText(x=>x.name);
  }

  function renderFeatured(){
    if(!featuredGrid) return;
    const f = data.find(x => x.featured) || data.find(x => x.staffPick) || data.find(isNewArrival) || data[0];
    if(!f){ featuredGrid.innerHTML = '<div class="empty">No featured fragrance available.</div>'; return; }
    const active = isFeaturedDiscountActive(f);
    const discountPct = weeklyDiscountPercent();
    const inspirationLine = shouldShowInspiration(f) ? `<p class="featured-inspo">Inspired by <strong>${escapeHtml(f.inspiration)}</strong></p>` : `<p class="featured-inspo">${escapeHtml(f.collection || 'Featured fragrance')}</p>`;
    const note = f.featuredNote || f.notes || 'This week’s highlighted fragrance.';
    const imageUrl = String(f.imageUrl || '').trim();
    const hasImage = /^https?:\/\//i.test(imageUrl);
    const featureVisual = hasImage
      ? `<div class="featured-bottle-wrap"><img referrerpolicy="no-referrer" src="${escapeAttr(imageUrl)}" alt="${escapeAttr((f.house ? f.house + ' ' : '') + f.name)} bottle" loading="lazy" onerror="this.closest('.featured-bottle-wrap').outerHTML='<div class=&quot;featured-mark&quot;>${escapeAttr(f.emojis || '✨')}</div>';"></div>`
      : `<div class="featured-mark">${escapeHtml(f.emojis || '✨')}</div>`;
    featuredGrid.innerHTML = `
      <article class="featured-card weekly-card ${hasImage ? 'has-bottle-image' : ''} ${active ? 'discount-active' : ''}">
        ${active ? `<div class="weekly-ribbon">${escapeHtml(discountPct)}% OFF</div>` : ''}
        <div class="featured-main ${hasImage ? 'with-image' : ''}">
          ${featureVisual}
          <div>
            <div class="featured-label">Fragrance of the Week</div>
            <h3>${escapeHtml(f.name)}</h3>
            <p class="featured-house">${escapeHtml(f.house || '')}</p>
            <div class="collection-pill ${collectionClass(f.collection)}">${escapeHtml(f.collection || 'Type')}</div> ${f.concentrationLabel ? `<span class="top-concentration">${escapeHtml(f.concentrationLabel)}</span>` : ''}
            ${inspirationLine}
            <p class="featured-desc">${escapeHtml(note)}</p>
          </div>
        </div>
        <div class="weekly-offer">
          <div class="offer-kicker">${active ? `${escapeHtml(discountPct)}% off this week` : 'Featured pick'}</div>
          <div class="offer-main">${active ? 'Auto-discount applied' : 'Normal pricing'}</div>
          <div class="offer-ends">${escapeHtml(discountEndsText(f))}</div>
          <div class="featured-actions">
            ${priceButton(f,'3mL',f.p3)}${priceButton(f,'5mL',f.p5)}${priceButton(f,'10mL',f.p10)}
          </div>
        </div>
      </article>`;
    attachCardListeners();
    if (f) trackEvent('featured_fragrance_view', { fragrance_name: f.name, house: f.house, type: f.collection || '' });
  }

  function emojiMarkup(value){
    const chars = Array.from(String(value || '✨').trim()).filter(ch => ch.trim());
    const chosen = chars.slice(0,3);
    while(chosen.length < 3) chosen.push('');
    return chosen.map(ch => ch ? `<span>${escapeHtml(ch)}</span>` : '').join('');
  }
  function collectionMatches(optionValue, target){
    const o=String(optionValue||'').toLowerCase(); const t=String(target||'').toLowerCase();
    if(t==='all') return o==='all';
    if(t==='designer') return o.includes('designer');
    if(t==='niche') return o.includes('niche');
    if(t==='middle eastern') return o.includes('middle');
    if(t==='inspired') return o.includes('inspired') || o.includes('dupe') || o.includes('clone');
    return o===t;
  }
  function setCollectionFilter(target){
    if(!collectionFilter) return;
    quickSpecialFilter = 'all';
    landingSelection = false;
    const options=[...collectionFilter.options];
    const found=options.find(opt=>collectionMatches(opt.value,target));
    collectionFilter.value = found ? found.value : 'all';
    document.querySelectorAll('.collection-buttons button').forEach(btn=>btn.classList.toggle('active', !!btn.dataset.collection && String(btn.dataset.collection||'all').toLowerCase()===String(target||'all').toLowerCase()));
    render();
    trackEvent('quick_collection_filter', { filter_value: target });
  }

  function setSpecialFilter(target){
    quickSpecialFilter = target || 'all';
    landingSelection = false;
    if(collectionFilter) collectionFilter.value = 'all';
    document.querySelectorAll('.collection-buttons button').forEach(btn=>btn.classList.toggle('active', !!btn.dataset.special && String(btn.dataset.special).toLowerCase()===String(quickSpecialFilter).toLowerCase()));
    render();
    trackEvent('quick_special_filter', { filter_value: quickSpecialFilter });
  }

  function render(){
    let filtered=sortFragrances(data.filter(isPublicVisible).filter(match));
    if(quickSpecialFilter==='best') filtered=[...filtered].sort((a,b)=>popularityScore(b)-popularityScore(a) || String(a.name||'').localeCompare(String(b.name||''))).slice(0,18);
    const searchActive = !!String(search && search.value || '').trim();
    const filterActive = quickSpecialFilter !== 'all' || (collectionFilter && collectionFilter.value !== 'all') || (categoryFilter && categoryFilter.value !== 'all') || (occasionFilter && occasionFilter.value !== 'all');
    if(landingSelection && !searchActive && !filterActive){
      const preferred = filtered.filter(f => isNewArrival(f) || f.staffPick);
      filtered = (preferred.length ? preferred : filtered).slice(0, LANDING_CARD_LIMIT);
    }
    if(resultCount) resultCount.textContent=filtered.length; grid.innerHTML='';
    const title=$('catalogueTitle'), eyebrow=$('catalogueEyebrow'), viewAll=$('viewAllFragrances');
    if(title) title.textContent = landingSelection && !searchActive && !filterActive ? 'New & staff picks' : 'Fragrance samples';
    if(eyebrow) eyebrow.textContent = landingSelection && !searchActive && !filterActive ? 'Selected for you' : 'Catalogue';
    if(viewAll) viewAll.textContent = landingSelection && !searchActive && !filterActive ? 'View all' : 'Show picks';
    if(!filtered.length){ grid.innerHTML='<div class="empty">No fragrances match that search. Try “fresh”, “vanilla”, “date” or “summer”.</div>'; return; }
    const frag=document.createDocumentFragment();
    filtered.forEach(f=>{
      const card=document.createElement('article');
      const imageUrl=String(f.imageUrl || '').trim();
      const hasImage=/^https?:\/\//i.test(imageUrl);
      const detailLength = String(f.inspiration || '').length + String(f.notes || f.accords || f.category || '').length + String(f.name || '').length;
      const densityClass = detailLength > 150 ? ' detail-long' : (detailLength > 95 ? ' detail-medium' : ' detail-short');
      card.className='card sketch-card category-' + collectionClass(f.collection) + (isNewArrival(f)?' new-card':'') + (hasImage ? ' has-image' : '') + densityClass;
      card.innerHTML=`
        <div class="card-top">
          <span class="collection-pill ${collectionClass(f.collection)}">${escapeHtml(String(f.collection || 'type').toLowerCase())}</span>
          <span class="top-concentration">${f.concentrationLabel ? escapeHtml(f.concentrationLabel) : ''}</span>
          <span class="badge-row">${isNewArrival(f)?'<span class="new-badge">new</span>':''}</span>
        </div>
        <div class="sketch-buy-row">
          <div class="sketch-image">${hasImage?`<img referrerpolicy="no-referrer" src="${escapeAttr(imageUrl)}" alt="${escapeAttr((f.house ? f.house + ' ' : '') + f.name)} bottle" loading="lazy" decoding="async">`:''}</div>
          <div class="sketch-price-stack">${priceButton(f,'3mL',f.p3)}${priceButton(f,'5mL',f.p5)}${priceButton(f,'10mL',f.p10)}</div>
        </div>
        <div class="sketch-info">
          <p class="house">${escapeHtml(f.house || '')}</p>
          <h3>${escapeHtml(f.name)}</h3>
          <div class="inspo-slot">${shouldShowInspiration(f) ? `<p class="inspo"><span>inspired by</span> ${escapeHtml(f.inspiration)}</p>` : ''}</div>
          <p class="accords">${escapeHtml(f.notes || f.accords || f.category || '')}</p>
        </div>
        <div class="card-links">${f.fragranticaUrl?`<a class="mini-link" href="${escapeAttr(f.fragranticaUrl)}" target="_blank" rel="noopener">fragrantica</a>`:'<span></span>'}</div>`;
      frag.appendChild(card);
    });
    grid.appendChild(frag); attachCardListeners();
  }
  function priceButton(f,size,price){
    const clean=String(price||'').trim();
    const disabled=!clean || clean.toUpperCase()==='N/A';
    if(disabled) return `<div class="price-unavailable"><strong>N/A</strong><span>${size}</span></div>`;
    const discounted = discountedPriceText(clean, f);
    const active = discounted !== clean;
    const priceMarkup = active ? `<strong><s>${escapeHtml(clean)}</s> ${escapeHtml(discounted)}</strong>` : `<strong>${escapeHtml(clean)}</strong>`;
    return `<button class="price-add ${active?'weekly-discount':''}" type="button" aria-label="Add ${escapeAttr(size)} of ${escapeAttr(f.name)} to cart for ${escapeAttr(discounted)}" title="Add ${escapeAttr(size)} to cart" data-name="${escapeAttr(f.name)}" data-house="${escapeAttr(f.house||'')}" data-size="${size}" data-price="${escapeAttr(discounted)}" data-original-price="${escapeAttr(clean)}">${priceMarkup}<span class="size-plus-line"><span class="size-text">${size}</span><b class="button-plus-inline" aria-hidden="true">+</b></span></button>`;
  }
  function attachCardListeners(){
    document.querySelectorAll('[data-copy]').forEach(btn=>{ if(btn.dataset.bound) return; btn.dataset.bound='1'; btn.addEventListener('click',async()=>{ try{ await navigator.clipboard.writeText(btn.dataset.copy); btn.textContent='Copied'; setTimeout(()=>btn.textContent='Copy name',1200); }catch(e){} }); });
    document.querySelectorAll('.mini-link').forEach(link=>{ if(link.dataset.bound) return; link.dataset.bound='1'; link.addEventListener('click',()=>trackEvent('external_fragrantica_click', { link_text: link.textContent || 'Fragrantica' })); });
    document.querySelectorAll('.price-add').forEach(btn=>{ if(btn.dataset.bound) return; btn.dataset.bound='1'; btn.addEventListener('click',()=>{ addToCart({type:'sample',name:btn.dataset.name,house:btn.dataset.house,size:btn.dataset.size,price:btn.dataset.price,discounted:parseMoney(btn.dataset.price)<parseMoney(btn.dataset.originalPrice)}); trackEvent('add_to_cart', { fragrance_name: btn.dataset.name, house: btn.dataset.house, sample_size: btn.dataset.size, value: parseMoney(btn.dataset.price), currency: 'AUD' }); btn.classList.add('added'); const label=btn.querySelector('small'); const old=label ? label.textContent : ''; if(label) label.textContent='added'; setTimeout(()=>{btn.classList.remove('added'); if(label) label.textContent=old;},900); }); });
  }
  function findFragranceByToken(token){
    const raw = String(token || '').trim();
    if(!raw) return null;
    const key = raw.toLowerCase();
    return data.find(f => String(f.id||'').toLowerCase() === key) || data.find(f => String(f.name||'').toLowerCase() === key) || data.find(f => String(f.name||'').toLowerCase().includes(key));
  }
  function packPrice(pack, items){
    const size = String(pack.sizeMl || 3) + 'mL';
    const field = size === '5mL' ? 'p5' : size === '10mL' ? 'p10' : 'p3';
    const value = items.reduce((sum,f)=>sum + parseMoney(f[field]),0);
    const discount = Number(pack.discount || 0);
    const final = Math.round(value * (100 - discount) / 100);
    return { size, value, final, save: Math.max(0, value - final), field };
  }
  function resolvePackItems(pack){
    const primary = Array.isArray(pack.items) ? pack.items : [];
    const fallbacks = Array.isArray(pack.fallbackItems) ? pack.fallbackItems : [];
    const names = Array.isArray(pack.itemNames) ? pack.itemNames : [];
    const fallbackNames = Array.isArray(pack.fallbackNames) ? pack.fallbackNames : [];
    const tokens = [...primary, ...names, ...fallbacks, ...fallbackNames];
    const found = [];
    tokens.forEach(token => {
      const item = findFragranceByToken(token);
      if(item && !found.some(f => f.name === item.name)) found.push(item);
    });
    const desired = Number(pack.count || (primary.length || names.length || 3));
    return found.slice(0, desired || found.length);
  }
  function renderExploreHub(){
    const holder=$('explorePackTiles');
    if(!holder) return;
    holder.innerHTML='';
    const featuredPacks=(packs || []).slice(0,4);
    featuredPacks.forEach((pack,index)=>{
      const items=resolvePackItems(pack);
      const tile=document.createElement('button');
      tile.type='button';
      tile.className='explore-pack-tile';
      tile.dataset.packTarget=String(pack.id || slugify(pack.title || pack.name || ('pack-'+index)));
      tile.innerHTML=`<span class="explore-pack-vial" aria-hidden="true"><svg viewBox="0 0 24 32"><path d="M8 2h8M9 2v5l-3 3v17c0 2 1 3 3 3h6c2 0 3-1 3-3V10l-3-3V2"/><path d="M7 13h10M8 22h8"/></svg></span><strong>${escapeHtml(pack.title || pack.name || 'Discovery Pack')}</strong>`;
      holder.appendChild(tile);
    });
    holder.querySelectorAll('[data-pack-target]').forEach(btn=>btn.addEventListener('click',()=>{
      const selector='#packsGrid [data-pack-id="'+CSS.escape(btn.dataset.packTarget)+'"]';
      const target=document.querySelector(selector);
      (target || $('packs'))?.scrollIntoView({behavior:'smooth',block:'center'});
      trackEvent('explore_pack_click',{pack_id:btn.dataset.packTarget});
    }));
  }

  function applyExploreSearch(term, eventName){
    landingSelection=false;
    quickSpecialFilter='all';
    if(collectionFilter) collectionFilter.value='all';
    if(categoryFilter) categoryFilter.value='all';
    if(occasionFilter) occasionFilter.value='all';
    document.querySelectorAll('.collection-buttons button').forEach(btn=>btn.classList.remove('active'));
    if(search) search.value=term || '';
    render();
    $('catalogue')?.scrollIntoView({behavior:'smooth',block:'start'});
    trackEvent(eventName || 'explore_filter',{filter_value:term || 'all'});
  }

  function renderPacks(){
    const packGrids=[...document.querySelectorAll('.packs-grid')]; if(!packGrids.length || !packs.length) return;
    packGrids.forEach(packsGrid=>{
      packsGrid.innerHTML='';
      packs.forEach(pack=>{
        const items = resolvePackItems(pack);
        if(!items.length) return;
        const pricing = packPrice(pack, items);
        const div=document.createElement('article'); div.className='pack-card'; div.dataset.packId=String(pack.id || slugify(pack.title || pack.name || 'discovery-pack'));
        const title = pack.title || pack.name || 'Discovery Pack';
        const itemLines=items.map(i=>`<li><strong>${escapeHtml(i.name)}</strong><span>${escapeHtml(i.house || '')}${i.category ? ' · ' + escapeHtml(i.category) : ''}</span></li>`).join('');
        div.innerHTML=`<div class="pack-tag">${escapeHtml(pack.tagline || 'Curated discovery pack')}</div><h3>${escapeHtml(title)}</h3><p>${escapeHtml(pack.description || pack.desc || '')}</p><ul>${itemLines}</ul><div class="pack-price"><strong>${money(pricing.final)}</strong><span>Normally ${money(pricing.value)} · Save ${money(pricing.save)}<br>${items.length} x ${escapeHtml(pricing.size)}</span></div><button class="button primary pack-add" type="button" data-pack="${escapeAttr(title)}" data-price="${escapeAttr(money(pricing.final))}">Add pack</button>`;
        packsGrid.appendChild(div);
      });
    });
    document.querySelectorAll('.pack-add').forEach(btn=>{ if(btn.dataset.bound) return; btn.dataset.bound='1'; btn.addEventListener('click',()=>{ addToCart({type:'pack',name:btn.dataset.pack,size:'Pack',price:btn.dataset.price,house:'Curated discovery pack'}); trackEvent('discovery_pack_add', { pack_name: btn.dataset.pack, value: parseMoney(btn.dataset.price), currency: 'AUD' }); btn.textContent='Added to cart'; setTimeout(()=>btn.textContent='Add pack',1000); }); });
  }
  function addToCart(item){ cart.push(item); updateCart(); }
  function updateDeliveryPrices(){
    document.querySelectorAll('[data-delivery-price]').forEach(el=>el.textContent=formatMoney(delivery.price(el.dataset.deliveryPrice,settings)));
    if($('heroPostage')) $('heroPostage').textContent=formatMoney(delivery.price('untracked',settings))+' / '+formatMoney(delivery.price('express',settings));
  }
  function promoResult(){
    return promotions.calculate(activePromo,cart.map(item=>({type:item.type,price:parseMoney(item.price),discounted:item.discounted===true})));
  }
  function renderPromo(result){
    if(!$('promoCode'))return;
    $('promoDiscountLabel').hidden=$('promoDiscountTotal').hidden=!result.applied;
    if(result.applied){$('promoDiscountLabel').textContent=activePromo.code+' discount';$('promoDiscountTotal').textContent='−'+formatMoney(result.discount);}
    $('promoTerms').hidden=!activePromo;
    $('promoTerms').textContent=activePromo?promotions.describe(activePromo)+(activePromo.expires?' Valid through '+activePromo.expires+' (Sydney time).':''):' ';
    $('promoStatus').textContent=promoFailure||(activePromo?result.message:'');
    $('promoStatus').classList.toggle('success',result.applied&&!promoFailure);
    $('removePromo').hidden=!activePromo&&!$('promoCode').value.trim();
  }
  function removePromotion(clearInput=true){
    promoRequest++;activePromo=null;promoFailure='';$('applyPromo').disabled=false;
    if(clearInput)$('promoCode').value='';
    updateCart();
  }
  async function applyPromotion(){
    const id=++promoRequest, code=promotions.code($('promoCode').value);
    activePromo=null;promoFailure='Checking code…';$('applyPromo').disabled=true;updateCart();
    try{
      const rule=await promotions.lookup(settings.adminWriteEndpoint||settings.settingsJsonEndpoint,code);
      if(id!==promoRequest)return;
      activePromo=rule;promoFailure='';$('promoCode').value=rule.code;
      trackEvent('promotion_applied',{promotion_code:rule.code});
    }catch(e){if(id!==promoRequest)return;promoFailure=e.message||'Unable to check the code.';}
    finally{if(id===promoRequest){$('applyPromo').disabled=false;updateCart();}}
  }
  function buildOrderMessage(){
    const postage=delivery.price(deliveryMethod,settings);
    const selection=delivery.label(deliveryMethod);
    const contact=deliveryMethod==='pickup'?'Pickup name / preferred collection time:':'Delivery name/address:';
    const lines=cart.map((item,idx)=>`${idx+1}. ${item.name}${item.house?' - '+item.house:''} — ${item.size} (${item.price})${item.discounted?' [Discounted sample]':''}`);
    const samples=cart.reduce((sum,item)=>sum+parseMoney(item.price),0);
    const promo=promoResult();
    const total=cart.length?Math.max(0,samples+postage-promo.discount):0;
    return `Hi DeadEnd Scents, I’d like to order these samples:\n\n${lines.length?lines.join('\n'):'No samples added yet.'}\n\nSamples total: ${formatMoney(samples)}${promo.applied?`\nPromo code: ${activePromo.code}\nPromo discount: -${formatMoney(promo.discount)}`:''}\nDelivery method: ${selection}\nPostage: ${formatMoney(cart.length?postage:0)}\nEstimated total: ${formatMoney(total)}\n\nPack selections (if using a flexible pack):\n\n${contact}`;
  }
  function updateCart(){
    const cartItems=$('cartItems'), orderText=$('orderText'), cartTotal=$('cartTotal'), sendWhatsappCart=$('sendWhatsappCart'), sendMessengerCart=$('sendMessengerCart'); const postage=delivery.price(deliveryMethod,settings); const samples=cart.reduce((sum,item)=>sum+parseMoney(item.price),0); const promo=promoResult(); const total=cart.length?Math.max(0,samples+postage-promo.discount):0; renderPromo(promo); cartTotal.textContent=formatMoney(total); $('sampleSubtotal').textContent=formatMoney(samples); $('deliveryChargeLabel').textContent=delivery.label(deliveryMethod); $('deliveryCharge').textContent=formatMoney(cart.length?postage:0); if(floatingCartCount) floatingCartCount.textContent=String(cart.length); if($('headerCartCount')) $('headerCartCount').textContent=String(cart.length); if(floatingCartTotal) floatingCartTotal.textContent=formatMoney(total); if(floatingCart) floatingCart.classList.toggle('has-items', cart.length>0);
    if(!cart.length){ cartItems.className='cart-items empty-cart'; cartItems.innerHTML='No samples added yet.'; }
    else { cartItems.className='cart-items'; cartItems.innerHTML=cart.map((item,idx)=>`<div class="cart-line"><div><strong>${escapeHtml(item.name)}</strong><span>${escapeHtml(item.size)} · ${escapeHtml(item.price)}${item.house?` · ${escapeHtml(item.house)}`:''}</span></div><button type="button" class="remove-item" data-index="${idx}" aria-label="Remove ${escapeAttr(item.name)}">×</button></div>`).join(''); document.querySelectorAll('.remove-item').forEach(btn=>btn.addEventListener('click',()=>{ const removed=cart[Number(btn.dataset.index)]; cart.splice(Number(btn.dataset.index),1); trackEvent('remove_from_cart', { item_name: removed ? removed.name : '', sample_size: removed ? removed.size : '' }); updateCart(); })); }
    const message=buildOrderMessage(); orderText.value=message; if(sendWhatsappCart){ const base=(settings.whatsAppUrl||'https://wa.me/61434432948').split('?')[0]; sendWhatsappCart.href=`${base}?text=${encodeURIComponent(message)}`; } if(sendMessengerCart){ sendMessengerCart.href=(settings.facebookMessengerUrl||'https://m.me/nickstreet09/'); sendMessengerCart.dataset.orderMessage=message; }
  }
  function formatMoney(value){ return money(value); }
  function escapeHtml(value){ return String(value).replace(/[&<>'"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c])); }
  function escapeAttr(value){ return escapeHtml(value).replace(/`/g,'&#96;'); }
  function injectSeoSchema(){
    try {
      if(!data || !data.length) return;
      const siteUrl = String(settings.siteUrl || 'https://deadendscents.com').replace(/\/$/, '');
      const itemList = data.slice(0, 100).map((f, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        url: fragranceUrl(f),
        name: `${f.house ? f.house + ' ' : ''}${f.name}`.trim()
      }));
      const products = data.slice(0, 80).map((f) => {
        const offers = [];
        [['3mL', f.p3 || f.price3], ['5mL', f.p5 || f.price5], ['10mL', f.p10 || f.price10]].forEach(([size, price]) => {
          const value = parseMoney(price);
          if(value){
            offers.push({
              '@type': 'Offer',
              priceCurrency: 'AUD',
              price: String(value),
              availability: String(f.status || '').toLowerCase().includes('sold') ? 'https://schema.org/OutOfStock' : 'https://schema.org/InStock',
              itemCondition: 'https://schema.org/NewCondition',
              url: fragranceUrl(f),
              eligibleQuantity: { '@type': 'QuantitativeValue', value: Number(size.replace(/[^0-9.]/g,'')), unitCode: 'MLT' }
            });
          }
        });
        const descriptionParts = [];
        if(f.seoDescription) descriptionParts.push(f.seoDescription);
        else if(f.notes) descriptionParts.push(f.notes);
        if(f.inspiration && f.showInspiration) descriptionParts.push(`Inspired by ${f.inspiration}.`);
        if(f.category) descriptionParts.push(`${f.category} fragrance sample.`);
        if(f.season) descriptionParts.push(`Best for ${f.season}.`);
        return {
          '@type': 'Product',
          name: `${f.house ? f.house + ' ' : ''}${f.name}`.trim(),
          alternateName: f.seoTitle || undefined,
          brand: f.house ? { '@type': 'Brand', name: f.house } : undefined,
          category: f.collection || f.category || 'Fragrance samples',
          description: f.seoDescription || descriptionParts.join(' '),
          image: f.imageUrl || undefined,
          url: fragranceUrl(f),
          offers: offers.length ? offers : undefined
        };
      }).map(obj => Object.fromEntries(Object.entries(obj).filter(([,v]) => v !== undefined && !(Array.isArray(v) && !v.length))));
      const schema = {
        '@context': 'https://schema.org',
        '@graph': [
          { '@type': 'ItemList', '@id': siteUrl + '/#catalogue-list', name: 'DeadEnd Scents fragrance samples catalogue', itemListElement: itemList },
          ...products
        ]
      };
      let script = document.getElementById('catalogueProductSchema');
      if(!script){ script = document.createElement('script'); script.type = 'application/ld+json'; script.id = 'catalogueProductSchema'; document.head.appendChild(script); }
      script.textContent = JSON.stringify(schema);
    } catch(error){ console.warn('SEO schema injection failed', error); }
  }

  function applySearchQueryFromUrl(){
    try {
      const params = new URLSearchParams(window.location.search);
      const q = params.get('q');
      if(q && search) search.value = q;
    } catch(e) {}
  }

  function setupContactLinks(){
    ['messengerLink','heroMessengerLink','navMessengerLink'].forEach(id=>{ const el=$(id); if(el&&settings.facebookMessengerUrl) el.href=settings.facebookMessengerUrl; if(el&&!el.dataset.trackBound){ el.dataset.trackBound='1'; el.addEventListener('click',()=>trackEvent('messenger_click',{ placement:id })); } });
    ['whatsappLink','heroWhatsappLink','navWhatsappLink','sendWhatsappCart'].forEach(id=>{ const el=$(id); if(el&&settings.whatsAppUrl&&id!=='sendWhatsappCart') el.href=settings.whatsAppUrl; if(el&&!el.dataset.trackBound){ el.dataset.trackBound='1'; el.addEventListener('click',()=>trackEvent('whatsapp_click',{ placement:id, cart_items: cart.length, cart_value: cart.reduce((sum,item)=>sum+parseMoney(item.price),0), currency:'AUD' })); } });
    ['instagramLink','heroInstagramLink','navInstagramLink'].forEach(id=>{ const el=$(id); if(el&&settings.instagramUrl) el.href=settings.instagramUrl; if(el&&!el.dataset.trackBound){ el.dataset.trackBound='1'; el.addEventListener('click',()=>trackEvent('instagram_click',{ placement:id })); } });
  }
  function setupAnalytics(){
    if(settings.googleAnalyticsId){
      const ga=document.createElement('script');
      ga.async=true;
      ga.src=`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(settings.googleAnalyticsId)}`;
      document.head.appendChild(ga);
      window.dataLayer=window.dataLayer||[];
      function gtag(){dataLayer.push(arguments);}
      window.gtag=gtag;
      gtag('js',new Date());
      gtag('config',settings.googleAnalyticsId,{ page_title: document.title, page_location: location.href });
    }
    if(settings.microsoftClarityId){
      (function(c,l,a,r,i,t,y){ c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)}; t=l.createElement(r);t.async=1;t.src='https://www.clarity.ms/tag/'+i; y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y); })(window,document,'clarity','script',settings.microsoftClarityId);
    }
  }

  function saveLocalEvent(name, params={}){
    try {
      const key = 'deadend_admin_events';
      const existing = JSON.parse(localStorage.getItem(key) || '[]');
      existing.push({ name, params, timestamp: new Date().toISOString(), page: location.pathname + location.hash });
      const trimmed = existing.slice(-1000);
      localStorage.setItem(key, JSON.stringify(trimmed));
    } catch(e){}
  }

  function trackEvent(name, params={}){
    const cleanParams = Object.assign({ event_category: 'DeadEnd Scents' }, params);
    saveLocalEvent(name, cleanParams);
    try { if(window.gtag) window.gtag('event', name, cleanParams); } catch(e){}
    try { if(window.clarity) window.clarity('event', name); } catch(e){}
  }

  function setClarityTag(key, value){
    try { if(window.clarity && value) window.clarity('set', key, String(value)); } catch(e){}
  }

  function debounce(fn, wait=700){
    let timer;
    return function(...args){ clearTimeout(timer); timer=setTimeout(()=>fn.apply(this,args), wait); };
  }
  const trackedSearch = debounce(()=>{ const q=search ? search.value.trim() : ''; if(q) trackEvent('site_search', { search_term: q }); }, 900);

  const viewAllFragrances=$('viewAllFragrances');
  if(viewAllFragrances) viewAllFragrances.addEventListener('click',()=>{ landingSelection=!landingSelection; quickSpecialFilter='all'; if(search) search.value=''; if(collectionFilter) collectionFilter.value='all'; if(categoryFilter) categoryFilter.value='all'; if(occasionFilter) occasionFilter.value='all'; document.querySelectorAll('.collection-buttons button').forEach(b=>b.classList.toggle('active',b.dataset.collection==='all')); render(); $('catalogue')?.scrollIntoView({behavior:'smooth',block:'start'}); });
  document.querySelectorAll('[data-explore]').forEach(btn=>btn.addEventListener('click',()=>{
    const target=btn.dataset.explore; landingSelection=false;
    if(target==='packs'){ $('packs')?.scrollIntoView({behavior:'smooth',block:'start'}); return; }
    if(target==='all'){ applyExploreSearch('','explore_view_all'); return; }
    if(target==='seasons'){ applyExploreSearch(currentSeasonKeyword(),'explore_current_season'); return; }
    if(target==='styles'){ $('search')?.scrollIntoView({behavior:'smooth',block:'center'}); return; }
  }));
  document.querySelectorAll('[data-season]').forEach(btn=>btn.addEventListener('click',()=>{
    const value=String(btn.dataset.season || '').toLowerCase();
    applyExploreSearch(value==='everyday' ? 'daily' : value,'explore_season');
  }));
  document.querySelectorAll('[data-style]').forEach(btn=>btn.addEventListener('click',()=>applyExploreSearch(btn.dataset.style || '','explore_style')));
  document.querySelectorAll('.explore-hub [data-special]').forEach(btn=>btn.addEventListener('click',()=>{
    setSpecialFilter(btn.dataset.special || 'all');
    $('catalogue')?.scrollIntoView({behavior:'smooth',block:'start'});
  }));
  document.querySelectorAll('[data-trending]').forEach(btn=>btn.addEventListener('click',()=>{
    const target=btn.dataset.trending;
    if(target==='best'){
      setSpecialFilter('best');
      $('catalogue')?.scrollIntoView({behavior:'smooth',block:'start'});
      trackEvent('explore_best_sellers');
      return;
    }
    if(target==='gift'){
      $('packs')?.scrollIntoView({behavior:'smooth',block:'start'});
      document.querySelectorAll('.pack-card').forEach(card=>card.classList.add('pack-highlight'));
      setTimeout(()=>document.querySelectorAll('.pack-card').forEach(card=>card.classList.remove('pack-highlight')),1600);
      trackEvent('explore_gift_ideas');
      return;
    }
  }));
  function currentSeasonKeyword(){ const m=new Date().getMonth()+1; return [12,1,2].includes(m)?'summer':[3,4,5].includes(m)?'autumn':[6,7,8].includes(m)?'winter':'spring'; }
  if(search) search.addEventListener('focus',()=>{ /* 16px CSS prevents iOS auto zoom */ });

  if(search) search.addEventListener('input',()=>{ landingSelection=false; render(); trackedSearch(); });
  if(categoryFilter) categoryFilter.addEventListener('input',()=>{ render(); trackEvent('filter_scent_style', { filter_value: categoryFilter.value }); });
  if(collectionFilter) collectionFilter.addEventListener('input',()=>{ quickSpecialFilter='all'; document.querySelectorAll('.collection-buttons button').forEach(btn=>btn.classList.remove('active')); render(); trackEvent('filter_type', { filter_value: collectionFilter.value }); });
  if(occasionFilter) occasionFilter.addEventListener('input',()=>{ render(); trackEvent('filter_occasion', { filter_value: occasionFilter.value }); });
  if(sortBy) sortBy.addEventListener('input',()=>{ render(); trackEvent('sort_catalogue', { sort_value: sortBy.value }); });
  document.querySelectorAll('.collection-buttons button').forEach(btn=>btn.addEventListener('click',()=>{
    if(btn.dataset.special) setSpecialFilter(btn.dataset.special);
    else setCollectionFilter(btn.dataset.collection || 'all');
  }));
  const messengerCheckout=$('sendMessengerCart'); if(messengerCheckout) messengerCheckout.addEventListener('click',()=>{if(cart.length) trackEvent('messenger_order_click',{cart_items:cart.length,cart_value:cart.reduce((n,item)=>n+parseMoney(item.price),0),currency:'AUD'});});
  const copyOrderBtn=$('copyOrder'); if(copyOrderBtn) copyOrderBtn.addEventListener('click',async()=>{ try{ await navigator.clipboard.writeText($('orderText').value); copyOrderBtn.textContent='Copied'; trackEvent('copy_order_message', { cart_items: cart.length }); setTimeout(()=>copyOrderBtn.textContent='Copy order',1400); }catch(e){ $('orderText').select(); document.execCommand('copy'); } });
  const clearCart=$('clearCart'); if(clearCart) clearCart.addEventListener('click',()=>{ trackEvent('clear_cart', { cart_items: cart.length }); cart.length=0; removePromotion(); });
  if(floatingCart) floatingCart.addEventListener('click',()=>{ trackEvent('floating_cart_click', { cart_items: cart.length }); const order=$('order'); if(order) order.scrollIntoView({behavior:'smooth',block:'start'}); });

  const hamburger=document.querySelector('.hamburger');
  const mobileMenu=document.getElementById('mobileMenu');
  if(hamburger && mobileMenu){
    hamburger.addEventListener('click',()=>{
      const open=mobileMenu.classList.toggle('open');
      hamburger.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    mobileMenu.querySelectorAll('a').forEach(link=>link.addEventListener('click',()=>{
      mobileMenu.classList.remove('open');
      hamburger.setAttribute('aria-expanded','false');
    }));
  }

  $('promoCode').addEventListener('input',()=>{if(activePromo||promoFailure||$('applyPromo').disabled)removePromotion(false);else renderPromo(promoResult());});
  $('promoCode').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();applyPromotion();}});
  $('applyPromo').addEventListener('click',applyPromotion);
  $('removePromo').addEventListener('click',()=>removePromotion());
  $('deliveryOptions').addEventListener('change',e=>{ if(e.target.name!=='deliveryMethod')return; deliveryMethod=delivery.normalize(e.target.value)||'express'; updateCart(); trackEvent('delivery_method_selected',{delivery_method:deliveryMethod,postage:delivery.price(deliveryMethod,settings)}); });
  init();
})();
