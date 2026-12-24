const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=p=>fs.readFileSync(p,'utf8');
const flush=()=>new Promise(r=>setImmediate(r));
function load(ctx,p){vm.runInContext(source(p),ctx,{filename:p});}
async function testBackground(){
 const saved={},actions=[];let open=false,active=false,created=0,invalid=false;
 const chrome={runtime:{getURL:p=>'chrome-extension://test/'+p,getContexts:async()=>open?[{}]:[],sendMessage:async msg=>{
   actions.push(msg);
   if(msg.action==='status')return {ok:true,activeProviders:active?['chrome']:[]};
   if(msg.action==='release'){active=false;return {ok:true};}
   if(msg.action==='translate'){active=true;return {ok:true,translations:msg.texts.map(()=>invalid?'Hello':'你好，欢迎')};}
 }},offscreen:{createDocument:async()=>{open=true;created++},closeDocument:async()=>{open=false;active=false}},storage:{local:{get(k,cb){cb({[k]:saved[k]})},set(obj,cb){Object.assign(saved,obj);cb()}}}};
 const ctx={chrome,console,setTimeout:()=>1,clearTimeout:()=>{},fetch:async()=>({ok:false})};ctx.self=ctx;vm.createContext(ctx);
 load(ctx,'src/shared/light-provider.js');load(ctx,'src/background/light-client.js');
 assert.equal(await ctx.UT_LIGHT_PROVIDER.resolve('opus'),'chrome');
 assert.equal(ctx.UT_LIGHT_PROVIDER.choose('auto',true),'opus');
 assert.equal(ctx.UT_LIGHT_PROVIDER.choose('chrome',true),'chrome');
 assert.equal((await ctx.UT_LIGHT.status('auto')).ready,false);assert.equal(created,0);
 const ready=await ctx.UT_LIGHT.prepare('opus');
 assert.equal(ready.provider,'chrome');assert.equal(ready.ready,true);assert.equal(ready.active,true);assert.equal(created,1);
 assert.equal((await ctx.UT_LIGHT.status('auto')).active,true);
 await ctx.UT_LIGHT.release();assert.equal(open,false);
 const idle=await ctx.UT_LIGHT.status('auto');assert.equal(idle.ready,true);assert.equal(idle.active,false);
 assert.equal((await ctx.UT_LIGHT.translate(['hello'],'auto',''))[0],'你好，欢迎');assert.equal(created,2);
 assert(actions.filter(m=>m.action==='translate').every(m=>m.provider==='chrome'));
 invalid=true;await assert.rejects(ctx.UT_LIGHT.prepare('auto'),/试译未返回中文/);
 console.log('PASS: auto provider selection, unavailable OPUS migration, verified backend startup, local setup record, idle release, automatic restart, failed trial rejection');
}
async function testOptions(){
 const html=source('src/options/options.html'),els={},trace=[];
 function el(id=''){return {id,value:'',checked:false,hidden:false,disabled:false,dataset:{},events:{},children:[],classList:{toggle(){}},addEventListener(n,f){(this.events[n]??=[]).push(f)},appendChild(x){this.children.push(x)},append(x){this.children.push(x)},replaceChildren(...x){this.children=x},removeAttribute(n){delete this[n]}}}
 for(const [,id] of html.matchAll(/\bid="([^"]+)"/g))els[id]=el(id);
 els.engineLight.value='light';els.engineLocal.value='local';els.engineCloud.value='cloud';els.modeReplace.value='replace';els.modeBilingual.value='bilingual';
 const engines=[els.engineLight,els.engineLocal,els.engineCloud],modes=[els.modeReplace,els.modeBilingual];
 const document={getElementById:id=>els[id],createElement:()=>el(),createTextNode:t=>t,querySelector:q=>q.includes('name="engine"')?engines.find(x=>x.checked):modes.find(x=>x.checked),querySelectorAll:q=>q.includes('name="engine"')?engines:Object.values(els)};
 let configured;
 const chrome={storage:{sync:{get(k,cb){cb({[k]:{engine:'light',lightProvider:'opus'}})},set(data,cb){trace.push('save');configured=Object.values(data)[0];cb()}}},runtime:{sendMessage(msg,cb){
   if(msg.type==='ut:lightStatus'){cb({ok:true,provider:'chrome',ready:false,active:false});return;}
   if(msg.type==='ut:lightPrepare'){trace.push('background');cb({ok:true,provider:'chrome',ready:true,active:true,sample:'你好，欢迎'});return;}
   cb({ok:true,count:0});
 }},tabs:{create(){}}};
 const ctx={chrome,document,console,setTimeout:()=>1,clearTimeout:()=>{},Option:function(){},fetch:async()=>({ok:false})};ctx.self=ctx;vm.createContext(ctx);
 load(ctx,'src/shared/config.js');load(ctx,'src/shared/light-provider.js');
 ctx.UT_LIGHT_RUNTIME={chromeStatus:async()=>'downloadable',translate:async(t,p,g,progress)=>{trace.push('download:'+p);progress(.5);return ['你好，欢迎'];},release:async()=>{trace.push('release');}};
 load(ctx,'src/options/options.js');await flush();await flush();
 assert.equal(els.opusOption.hidden,true);assert.equal(els.lightProvider.value,'auto');assert.equal(els.btnLightSetup.disabled,false);
 assert.equal(els.localCard.hidden,true);assert.equal(els.cloudCard.hidden,true);
 const click=els.btnLightSetup.events.click[0];await click();
 assert(trace.indexOf('download:chrome')<trace.indexOf('background'));
 assert(trace.indexOf('background')<trace.indexOf('save'));
 assert.equal(configured.engine,'light');assert.equal(configured.lightProvider,'auto');assert.equal(configured.enabled,true);
 assert.equal(els.lightState.textContent,'已启动');assert.equal(els.btnLightSetup.disabled,false);assert.equal(els.lightProgress.hidden,true);
 // Failure must not claim startup success or persist setup.
 trace.length=0;ctx.UT_LIGHT_RUNTIME.translate=async()=>{throw Error('download error')};
 await click();assert.equal(els.lightState.textContent,'启用失败');assert(!trace.includes('save'));assert(!trace.includes('background'));
 console.log('PASS: one-click settings flow, hidden unavailable backend, progress, real background verification before save, retry on failure');
}
(async()=>{await testBackground();await testOptions()})().catch(e=>{console.error(e);process.exitCode=1});
