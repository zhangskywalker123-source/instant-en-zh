/* Local model detection: query APIs, never scan arbitrary ports or launch a process. */
(function(root){
  'use strict';
  const presets=[47831,47832,11434,1234,8080,8000,5001,7860,4891,15200];
  const names={47831:'Strata / OpenAI',47832:'Strata / OpenAI',11434:'Ollama',1234:'LM Studio',8080:'llama.cpp / LocalAI',5001:'KoboldCpp',8000:'OpenAI-compatible'};
  function baseOf(value){
    const b=root.UT.normalizeOllamaBase(String(value||'').trim().replace(/\/v1\/models\/?$/i,'/v1'));
    const u=new URL(b);
    if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.search||u.hash) throw Error('Invalid server URL');
    return u.href.replace(/\/$/,'');
  }
  async function json(url,key,timeout=2200,body){
    const ctrl=new AbortController(), timer=setTimeout(()=>ctrl.abort(),timeout);
    try{
      const headers={};if(key)headers.Authorization='Bearer '+key;
      if(body)headers['Content-Type']='application/json';
      const response=await fetch(url,{method:body?'POST':'GET',headers,body:body?JSON.stringify(body):undefined,signal:ctrl.signal,redirect:'error',credentials:'omit',cache:'no-store'});
      if(!response.ok)throw Error('HTTP '+response.status);
      return await response.json();
    }finally{clearTimeout(timer);}
  }
  function mapModels(list){
    return list.map(x=>({name:x.id||x.name||x.model,size:x.size||0})).filter(x=>typeof x.name==='string'&&x.name.length);
  }
  async function probe(value,key=''){
    const base=baseOf(value),port=new URL(base).port;
    // Prefer native Ollama only when /api/tags actually returns the expected schema.
    if(port==='11434'){
      try{
        const tags=await json(base+'/api/tags',key);
        if(!Array.isArray(tags.models))throw Error('not Ollama');
        let loaded=[],loadedKnown=false;try{const ps=await json(base+'/api/ps',key);if(Array.isArray(ps.models)){loadedKnown=true;loaded=mapModels(ps.models).map(x=>x.name);}}catch{}
        let models=mapModels(tags.models).map(m=>({...m,loaded:loaded.includes(m.name)}));
        return {base,protocol:'ollama',name:'Ollama',models,loadedKnown};
      }catch{}
    }
    try{
      const data=await json(base+'/v1/models',key);
      if(!Array.isArray(data.data))throw Error('invalid models response');
      return {base,protocol:'openai',name:names[port]||'OpenAI 兼容服务',models:mapModels(data.data),loadedKnown:false};
    }catch(first){
      const tags=await json(base+'/api/tags',key);
      if(!Array.isArray(tags.models))throw first;
      let loaded=[],loadedKnown=false;try{const ps=await json(base+'/api/ps',key);if(Array.isArray(ps.models)){loadedKnown=true;loaded=mapModels(ps.models).map(x=>x.name);}}catch{}
      return {base,protocol:'ollama',name:'Ollama',models:mapModels(tags.models).map(m=>({...m,loaded:loaded.includes(m.name)})),loadedKnown};
    }
  }
  async function discover(configured,key=''){
    let selected='';try{selected=baseOf(configured)}catch{}
    const urls=[...new Set([selected,...presets.map(p=>'http://127.0.0.1:'+p)].filter(Boolean))];
    const result=await Promise.all(urls.map(url=>probe(url,url===selected?key:'').catch(()=>null)));
    return result.filter(Boolean);
  }
  function selectModel(service,requested){
    const models=service.models;
    if(!models.length)throw Error('服务没有报告可用模型');
    const exact=models.find(m=>m.name===requested);
    if(exact)return exact.name;
    const running=models.find(m=>m.loaded);
    if(running)return running.name;
    if(service.protocol==='ollama'&&service.loadedKnown&&!requested)throw Error('Ollama 暂无已加载模型；请在推理软件中加载，或手动选择模型。');
    if(models.length===1)return models[0].name;
    throw Error('发现多个模型，请在设置中选择：'+models.map(m=>m.name).join('、'));
  }
  root.UT_LOCAL={baseOf,probe,discover,selectModel,json,presets};
})(typeof self!=='undefined'?self:globalThis);
