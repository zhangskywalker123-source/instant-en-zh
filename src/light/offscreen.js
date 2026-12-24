// Worker owns a small validation step; inference sessions live in this offscreen document.
const worker=new Worker('validate-worker.js');
const requests=new Map();let seq=0;
worker.onmessage=e=>{const f=requests.get(e.data.id);if(f){requests.delete(e.data.id);f(e.data);}};
function validate(texts){return new Promise(resolve=>{const id=++seq;requests.set(id,resolve);worker.postMessage({id,texts});});}
let chain=Promise.resolve(),idleTimer=null;
function idle(){
  clearTimeout(idleTimer);
  idleTimer=setTimeout(()=>{chain=chain.then(()=>UT_LIGHT_RUNTIME.release()).catch(()=>{});},120000);
}
chrome.runtime.onMessage.addListener((msg,sender,respond)=>{
  if(msg?.target!=='ut-light-offscreen'||sender.id!==chrome.runtime.id||sender.tab)return;
  if(msg.action==='status'){
    UT_LIGHT_RUNTIME.chromeStatus().catch(()=> 'unavailable').then(status=>respond({ok:true,status,activeProviders:UT_LIGHT_RUNTIME.activeProviders()}));return true;
  }
  clearTimeout(idleTimer);
  const task=chain.then(async()=>{
    if(msg.action==='release'){await UT_LIGHT_RUNTIME.release();return {};}
    if(msg.action!=='translate')throw Error('Unknown light action');
    const checked=await validate(msg.texts);
    if(!checked.ok)throw Error('Invalid batch');
    const translations=await UT_LIGHT_RUNTIME.translate(msg.texts,msg.provider,msg.glossary);
    return {translations};
  });
  chain=task.catch(()=>{});
  task.then(r=>respond({ok:true,...r}),e=>respond({ok:false,error:e.message})).finally(idle);
  return true;
});
