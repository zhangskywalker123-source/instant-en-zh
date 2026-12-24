/* Only locally packaged JavaScript is considered an installed OPUS runtime. */
(function(root){
  let vendorProbe;
  async function hasOpus(){
    if(!vendorProbe)vendorProbe=(async()=>{
      try{
        const response=await fetch(chrome.runtime.getURL('src/light/vendor/transformers.web.js'));
        if(response.body)await response.body.cancel().catch(()=>{});
        return response.ok;
      }catch{return false;}
    })();
    return vendorProbe;
  }
  function choose(requested,installed){
    if(requested==='chrome')return 'chrome';
    return installed?'opus':'chrome';
  }
  async function resolve(requested){
    if(requested==='chrome')return 'chrome';
    return choose(requested,await hasOpus());
  }
  function label(provider){return provider==='opus'?'OPUS-MT INT8':'Chrome 本地英译中语言包';}
  root.UT_LIGHT_PROVIDER={hasOpus,choose,resolve,label};
})(typeof self!=='undefined'?self:globalThis);
