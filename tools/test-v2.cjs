const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const ctx={console,URL,AbortController,setTimeout,clearTimeout,fetch:async()=>{throw Error('network disabled for tests')}};
vm.createContext(ctx);
function load(path){vm.runInContext(fs.readFileSync(path,'utf8'),ctx,{filename:path});}
load('src/shared/config.js');load('src/background/local-service.js');load('src/light/runtime.js');
const plain=x=>JSON.parse(JSON.stringify(x));
let calls=[];
ctx.fetch=async(url,opts)=>{
 calls.push({url,header:opts.headers.Authorization});
 const u=new URL(url);
 if(u.port==='47831'&&u.pathname==='/v1/models')return {ok:true,json:async()=>({data:[{id:'strata-qwen'}]})};
 if(u.port==='11434'&&u.pathname==='/api/tags')return {ok:true,json:async()=>({models:[{name:'qwen'},{name:'llama3'}]})};
 if(u.port==='11434'&&u.pathname==='/api/ps')return {ok:true,json:async()=>({models:[{name:'llama3'}]})};
 if(u.port==='47832'&&u.pathname==='/v1/models')return {ok:true,json:async()=>({data:[{id:'llama'}]})};
 return {ok:false,status:404};
};
(async()=>{
 const L=ctx.UT_LOCAL,R=ctx.UT_LIGHT_RUNTIME;
 assert.equal(L.baseOf('127.0.0.1:47831/v1/chat/completions'),'http://127.0.0.1:47831');
 assert.equal(L.baseOf('http://127.0.0.1:47831/v1/models'),'http://127.0.0.1:47831');
 assert.throws(()=>L.baseOf('http://user:pass@localhost:1234'));
 const s=await L.probe('http://127.0.0.1:47831/v1');
 assert.equal(s.protocol,'openai');assert.equal(L.selectModel(s,'old-model'),'strata-qwen');
 const o=await L.probe('http://127.0.0.1:11434');
 assert.equal(o.protocol,'ollama');assert.equal(L.selectModel(o,'missing'),'llama3');
 assert.equal(L.selectModel(o,'qwen'),'qwen');
 assert.throws(()=>L.selectModel({models:[{name:'a'},{name:'b'}]},'missing'));
 calls=[];const found=await L.discover('http://127.0.0.1:47831','local-secret');
 assert.deepEqual(plain(found.map(x=>x.base)),['http://127.0.0.1:47831','http://127.0.0.1:47832','http://127.0.0.1:11434']);
 assert(calls.every(x=>!x.header||x.url.startsWith('http://127.0.0.1:47831/')));
 const fake={translate:async t=>'译('+t+')'};
 assert.equal(await R.translateOne('⟦0⟧Hello ⟦1⟧https://example.com ⟦2⟧world',fake,''),'⟦0⟧译(Hello) ⟦1⟧https://example.com ⟦2⟧译(world)');
 assert.equal(await R.translateOne('Fork',fake,'Fork=复刻'),'复刻');
 assert.equal(await R.translateOne('中文',fake,''),'中文');
 assert(R.splitLong('word '.repeat(400)).every(x=>x.length<=350));
 assert.equal(R.splitLong('word '.repeat(400)).join(''),'word '.repeat(400));
 assert.equal(await R.chromeStatus(),'unavailable');
 const manifest=JSON.parse(fs.readFileSync('manifest.json','utf8'));
 assert.equal(manifest.version,'2.0.1');
 for(const c of manifest.content_scripts)for(const f of [...c.js,...c.css])assert(fs.existsSync(f),f);
 for(const f of [manifest.background.service_worker,manifest.action.default_popup,manifest.options_ui.page,...Object.values(manifest.icons)])assert(fs.existsSync(f),f);
 for(const part of ['options','popup']){
   const html=fs.readFileSync('src/'+part+'/'+part+'.html','utf8'),js=fs.readFileSync('src/'+part+'/'+part+'.js','utf8');
   const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(x=>x[1]);
   assert.equal(ids.length,new Set(ids).size,part+' duplicate IDs');
   for(const m of js.matchAll(/\$\('([^']+)'\)/g))assert(ids.includes(m[1]),part+': missing ID '+m[1]);
 }
 console.log('PASS: local protocol detection, auto discovery, credential isolation, model selection, marker/URL protection, chunk coverage, graceful unsupported browser, manifest and UI IDs');
})().catch(e=>{console.error(e);process.exitCode=1});
