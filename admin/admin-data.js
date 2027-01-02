(() => {
  'use strict';
  const auth=window.DeadEndAdminAuth, originalFetch=window.fetch.bind(window);
  let lastLive=0;
  const event=(source)=>window.dispatchEvent(new CustomEvent('deadend:data-status',{detail:{source,time:Date.now()}}));
  window.fetch=async function(input,opts={}){
    let url;
    try{url=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url,location.href);}catch(_){return originalFetch(input,opts);}
    // Every Apps Script request from the admin uses the trusted configured endpoint.
    // Do not fall back to the legacy unauthenticated routes, including stale sheet URLs.
    if(url.hostname==='script.google.com' && url.pathname.startsWith('/macros/s/')){
      const method=String(opts.method||input?.method||'GET').toUpperCase();
      if(method!=='GET')throw Error('Use the secured admin write service.');
      const params=Object.fromEntries(url.searchParams);const action=params.action;
      delete params.action;delete params.t;delete params.cacheBust;
      if(!action)throw Error('Missing admin API action.');
      const data=await auth.request({action:'adminRead',readAction:action,params},{signal:opts.signal});
      if(action==='settings'&&data.ok&&data.settings)data.settings.adminWriteEndpoint=await auth.endpoint();
      if(data.ok){lastLive=Date.now();event('live');}
      return new Response(JSON.stringify(data),{status:200,headers:{'Content-Type':'application/json'}});
    }
    return originalFetch(input,opts);
  };
  window.DeadEndAdminData={clear(){lastLive=0;event('refreshing');},freshFor(){this.clear();},cacheAge(){return lastLive?Date.now()-lastLive:null;}};
})();
