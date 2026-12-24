const assert=require('node:assert/strict'), fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const events=()=>({addListener(){}});
const storage={get(_key,cb){cb({})},set(_data,cb){cb?.()}};
const chrome={runtime:{id:'abcdefghijklmnopabcdefghijklmnop',onMessage:events(),onInstalled:events(),onStartup:events(),getURL:f=>'chrome-extension://test/'+f},storage:{sync:storage,local:storage,onChanged:events()},contextMenus:{removeAll:cb=>cb(),create(){},onClicked:events()},commands:{onCommand:events()},declarativeNetRequest:{updateDynamicRules(_r,cb){cb()}}};
const calls=[];
const ctx={chrome,console,URL,AbortController,setTimeout,clearTimeout,TextEncoder,crypto:require('node:crypto').webcrypto,fetch:async(url,opts)=>{
 calls.push({url,method:opts.method,body:opts.body,auth:opts.headers.Authorization});
 const u=new URL(url);
 if(u.hostname==='127.0.0.1'&&u.port==='47831'){
  if(u.pathname==='/v1/models')return {ok:true,json:async()=>({data:[{id:'mock-strata'}]})};
  if(u.pathname==='/v1/chat/completions')return {ok:true,json:async()=>({choices:[{message:{content:'你好'}}]})};
 }
 if(u.hostname==='api.example.com')return {ok:true,json:async()=>({choices:[{message:{content:'云端译文'}}]})};
 return {ok:false,status:404,text:async()=>''};
}};
ctx.self=ctx; vm.createContext(ctx);
ctx.importScripts=(...files)=>files.forEach(f=>vm.runInContext(fs.readFileSync(path.resolve('src/background',f),'utf8'),ctx,{filename:f}));
vm.runInContext(fs.readFileSync('src/background/service-worker.js','utf8'),ctx,{filename:'service-worker.js'});
(async()=>{
 ctx.UT_LIGHT={translate:async()=>['离线译文']};
 const base={...ctx.UT.DEFAULTS,localBaseUrl:'http://127.0.0.1:47831/v1',localModel:'mock-strata',cloudBaseUrl:'https://api.example.com/v1',cloudApiKey:'cloud-key'};
 assert.equal((await ctx.runEngine(['Hello'],{...base,engine:'local'},''))[0],'你好');
 const post=calls.find(x=>x.url.endsWith('/v1/chat/completions'));
 assert.equal(JSON.parse(post.body).model,'mock-strata');assert.equal(post.auth,undefined);
 assert.equal((await ctx.runEngine(['Hello'],{...base,engine:'cloud'},''))[0],'云端译文');
 const before=calls.length;
 assert.equal((await ctx.runEngine(['Hello'],{...base,engine:'light'},''))[0],'离线译文');
 assert.equal(calls.length,before);
 ctx.UT_LIGHT.translate=async()=>{throw Error('offline unavailable')};
 await assert.rejects(ctx.runEngine(['Hello'],{...base,engine:'light',lightFallback:'none',fallbackToCloud:true},''),/offline unavailable/);
 assert.equal(calls.length,before);
 const fallback=await ctx.runEngine(['Hello'],{...base,engine:'light',lightFallback:'local'},'');
 assert.equal(fallback[0],'你好');assert(fallback.usedFallback);
 console.log('PASS: background startup, local and cloud chat routing, offline preference and explicit fallback');
})().catch(e=>{console.error(e);process.exitCode=1});

