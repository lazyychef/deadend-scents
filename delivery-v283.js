/* Shared delivery rules: public checkout + admin. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports) module.exports=api;
  else root.DeadEndDelivery=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  const methods=Object.freeze({
    pickup:{label:'Pickup',price:0},
    untracked:{label:'Untracked postage',key:'untrackedPostage',price:5},
    express:{label:'Tracked express',key:'expressPostage',price:10},
    other:{label:'Other / not recorded'}
  });
  function normalize(value){
    const s=String(value??'').toLowerCase().trim().replace(/[-_]/g,' ').replace(/\s+/g,' ');
    if(/^(pickup|pick up|local pickup|collection|collect|pickup \(peakhurst\))$/.test(s))return 'pickup';
    if(/^(untracked|untracked (post|postage|shipping)|regular untracked|standard untracked)$/.test(s))return 'untracked';
    if(/^(express|tracked express|express (post|postage|shipping)|express tracked)$/.test(s))return 'express';
    if(/^(other|other \/ not recorded|not recorded|legacy)$/.test(s))return 'other';
    return '';
  }
  function amount(value){
    if(value===undefined||value===null||String(value).trim()==='')return null;
    const val=String(value).trim().replace(/^\$\s*/,'');
    if(!/^\d+(?:\.\d+)?$/.test(val))return null;
    const n=Number(val);
    return Number.isFinite(n)&&n>=0?Math.round(n*100)/100:null;
  }
  function price(method,settings={}){
    const m=methods[normalize(method)];
    if(!m||m.price===undefined)return 0;
    return m.key?(amount(settings[m.key])??m.price):0;
  }
  function label(method){return (methods[normalize(method)]||methods.other).label;}
  function recorded(order){
    const explicit=normalize(order&&order['Delivery Method']);
    if(explicit)return explicit;
    if(amount(order?.Postage)===0&&/\b(collection|collected)\b/i.test(String(order?.['Order Status']||'')))return 'pickup';
    // Historical postage amounts alone cannot identify a service.
    return 'other';
  }
  function isPickup(order){
    const method=recorded(order);
    return method==='pickup'||(method==='other'&&amount(order?.Postage)===0&&!String(order?.['Tracking Number']||'').trim());
  }
  function parseMessage(text,settings={}){
    const lines=String(text||'').split(/\r?\n/).map(x=>x.trim());
    let method='',quoted=null;
    // Structured checkout lines take precedence over unrelated sample names and address text.
    for(const line of lines){
      const m=line.match(/^Delivery method\s*:\s*(.+)$/i);
      if(m&&normalize(m[1]))method=normalize(m[1]);
      const p=line.match(/^Postage\s*:\s*\$?\s*(\d+(?:\.\d+)?)\s*$/i);
      if(p)quoted=amount(p[1]);
    }
    if(method&&method!=='other')return {method,postage:method==='pickup'?0:(quoted??price(method,settings))};
    // A clear pickup request appended to an old express-only website message takes precedence.
    if(lines.some(l=>/^(?:(?:can|could|may) i |i(?:'d| would) like to |i (?:will|can) )?(?:pick\s*up|collect)(?:\b|[?])/i.test(l)&&!/^collection\s*:/i.test(l)))return {method:'pickup',postage:0};
    for(const line of lines){
      const m=line.match(/^(express(?:\s+(?:post|postage|shipping))?|tracked express|untracked(?:\s+(?:post|postage|shipping))?|pickup|pick up|collection)\s*[:–—-]\s*\$?\s*(\d+(?:\.\d+)?)\s*$/i);
      if(m&&normalize(m[1])){const id=normalize(m[1]);return {method:id,postage:id==='pickup'?0:amount(m[2])};}
    }
    for(const line of lines){
      const m=line.match(/^(express(?:\s+(?:post|postage|shipping))?|tracked express|untracked(?:\s+(?:post|postage|shipping))?|pickup|pick up|collection)(?:\s+please)?[.!?]?$/i);
      if(m&&normalize(m[1])){const id=normalize(m[1]);return {method:id,postage:price(id,settings)};}
    }
    return quoted===null?null:{method:'other',postage:quoted};
  }
  return Object.freeze({methods,normalize,amount,price,label,recorded,isPickup,parseMessage});
});
