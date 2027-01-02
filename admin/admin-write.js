(() => {
  'use strict';
  async function submit(endpoint,payload,options={}){
    const result=await window.DeadEndAdminAuth.request(payload,{timeout:options.timeout||65000,signal:options.signal});
    if(result.ok===false||result.status!=='complete')throw Error(result.error||'Apps Script did not confirm the request.');
    return result;
  }
  window.DeadEndAdminWrite={submit};
})();
