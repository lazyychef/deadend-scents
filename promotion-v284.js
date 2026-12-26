/* Shared promotion rules for the public cart and admin order entry. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.DeadEndPromotion=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  function code(value){return String(value??'').trim().toUpperCase();}
  function validCode(value){return /^[A-Z0-9][A-Z0-9_-]{1,23}$/.test(code(value));}
  function cents(value){const n=Number(value);return Number.isFinite(n)&&n>=0?Math.round(n*100):0;}
  function money(value){return '$'+(cents(value)/100).toFixed(2);}
  function describe(p){
    const discount=p.type==='percent'?Number(p.value)+'%':money(p.value);
    return discount+' off eligible samples'+(Number(p.minSpend)>0?' · Minimum '+money(p.minSpend)+' eligible spend':'')+' · Excludes postage and discovery packs'+(p.includeDiscounted?'':' and already discounted samples')+'.';
  }
  function calculate(p,items){
    const eligibleCents=(items||[]).reduce((sum,item)=>{
      if(item.type==='pack'||item.excluded||(!p?.includeDiscounted&&item.discounted))return sum;
      return sum+cents(item.price)*Math.max(0,Math.floor(Number(item.quantity??1)||0));
    },0);
    const eligible=eligibleCents/100;
    if(!p)return {eligible,discount:0,applied:false,message:''};
    if(!eligibleCents)return {eligible,discount:0,applied:false,message:'Add eligible samples to use '+p.code+'.'};
    if(eligibleCents<cents(p.minSpend))return {eligible,discount:0,applied:false,message:'Add '+money((cents(p.minSpend)-eligibleCents)/100)+' more in eligible samples to use '+p.code+'.'};
    const discountCents=Math.min(eligibleCents,p.type==='percent'?Math.round(eligibleCents*Number(p.value)/100):cents(p.value));
    return {eligible,discount:discountCents/100,applied:discountCents>0,message:discountCents>0?p.code+' applied — save '+money(discountCents/100)+'.':'No discount applies.'};
  }
  async function lookup(endpoint,rawCode,timeout=12000){
    const normalized=code(rawCode);
    if(!validCode(normalized))throw Error('Enter a valid promotion code.');
    if(!endpoint)throw Error('Promotion service is not configured.');
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeout);
    try{
      const url=endpoint+(endpoint.includes('?')?'&':'?')+'action=promotion&code='+encodeURIComponent(normalized)+'&t='+Date.now();
      const res=await fetch(url,{cache:'no-store',signal:controller.signal,redirect:'follow'});
      if(!res.ok)throw Error('Promotion service is unavailable. Try again.');
      const data=await res.json(),p=data.promotion;
      if(!data.ok||!p||code(p.code)!==normalized||!['percent','fixed'].includes(p.type)||!Number.isFinite(Number(p.value))||Number(p.value)<=0||Number(p.value)>(p.type==='percent'?100:100000)||!Number.isFinite(Number(p.minSpend))||Number(p.minSpend)<0)
        throw Error(data.error||'This code is not available. Check the code and try again.');
      return {code:normalized,type:p.type,value:Number(p.value),minSpend:Number(p.minSpend),includeDiscounted:p.includeDiscounted===true,expires:p.expires||''};
    }catch(e){if(e.name==='AbortError')throw Error('Promotion check timed out. Try again.');throw e;}
    finally{clearTimeout(timer);}
  }
  function messageCode(text){
    const match=String(text||'').match(/(?:^|\n)\s*(?:Promo(?:tion)?|Discount) code\s*:\s*([A-Z0-9_-]+)\s*(?:\r?\n|$)/i);
    if(!match||!validCode(match[1]))return null;
    const amount=String(text||'').match(/(?:^|\n)\s*Promo(?:tion)? discount\s*:\s*-?\$\s*(\d+(?:\.\d{1,2})?)\s*(?:\r?\n|$)/i);
    return {code:code(match[1]),discount:amount?Number(amount[1]):null};
  }
  return Object.freeze({code,validCode,cents,money,describe,calculate,lookup,messageCode});
});
