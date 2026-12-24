/* Device-local setup state; model sessions live in the offscreen extension page. */
(function(root){
 const path='src/light/offscreen.html',readyKey='ut_light_ready_v2';
 let creating=null,closing=null,idleTimer=null,inFlight=0;
 async function exists(){
   if(!chrome.offscreen)return false;
   if(chrome.runtime.getContexts)return (await chrome.runtime.getContexts({contextTypes:['OFFSCREEN_DOCUMENT'],documentUrls:[chrome.runtime.getURL(path)]})).length>0;
   return chrome.offscreen.hasDocument();
 }
 async function ensure(){
   if(!chrome.offscreen)throw Error('当前浏览器不支持离线翻译后台页面');
   if(closing)await closing;
   if(creating)return creating;
   if(await exists())return;
   if(!creating)creating=chrome.offscreen.createDocument({url:path,reasons:['WORKERS'],justification:'Maintain a local translation session and validation worker without blocking web pages.'}).finally(()=>creating=null);
   await creating;
 }
 async function send(action,data={},open=true){
   if(open)await ensure();
   const r=await chrome.runtime.sendMessage({target:'ut-light-offscreen',action,...data});
   if(!r?.ok)throw Error(r?.error||'轻量翻译后台没有响应，请在设置页一键启用。');
   return r;
 }
 function getReady(){
   return new Promise(resolve=>{try{chrome.storage.local.get(readyKey,r=>resolve(chrome.runtime.lastError?null:r?.[readyKey]||null));}catch{resolve(null);}});
 }
 function setReady(provider){
   return new Promise((resolve,reject)=>chrome.storage.local.set({[readyKey]:{provider,at:Date.now()}},()=>chrome.runtime.lastError?reject(Error(chrome.runtime.lastError.message)):resolve()));
 }
 async function release(){
   clearTimeout(idleTimer);
   if(closing)return closing;
   if(inFlight)return {busy:true};
   closing=(async()=>{
     if(creating)await creating;
     if(await exists()){await send('release',{},false);await chrome.offscreen.closeDocument();}
     return {};
   })().finally(()=>closing=null);
   return closing;
 }
 async function translate(texts,requested,glossary){
   clearTimeout(idleTimer);
   const provider=await UT_LIGHT_PROVIDER.resolve(requested);
   inFlight++;
   try{
     const r=await send('translate',{texts,provider,glossary});
     if(!Array.isArray(r.translations)||r.translations.length!==texts.length||r.translations.some(t=>typeof t!=='string'||!t.trim()))throw Error('轻量模型没有返回有效译文');
     // A previously downloaded pack can start without first visiting settings. Record only proven Chinese output.
     if(r.translations.some(t=>/[\u3400-\u9fff]/.test(t))){const previous=await getReady();if(previous?.provider!==provider)await setReady(provider).catch(()=>{});}
     return r.translations;
   }finally{
     inFlight--;
     if(!inFlight)idleTimer=setTimeout(()=>release().catch(()=>{}),120000);
   }
 }
 async function prepare(requested){
   const provider=await UT_LIGHT_PROVIDER.resolve(requested);
   const [sample]=await translate(['Hello, welcome to this page.'],provider,'');
   if(!/[\u3400-\u9fff]/.test(sample))throw Error('试译未返回中文，请重试或检查语言包');
   await setReady(provider);
   return {provider,sample,ready:true,active:true};
 }
 async function status(requested='auto'){
   const provider=await UT_LIGHT_PROVIDER.resolve(requested),record=await getReady();
   let active=false;
   if(await exists()){
     try{const r=await send('status',{},false);active=(r.activeProviders||[]).includes(provider);}catch{}
   }
   return {provider,ready:record?.provider===provider,active};
 }
 root.UT_LIGHT={translate,prepare,release,status,resolveProvider:UT_LIGHT_PROVIDER.resolve};
})(typeof self!=='undefined'?self:globalThis);
