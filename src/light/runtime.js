/* Runs only inside trusted extension pages; web page text never goes to a remote model. */
(function(root){
 'use strict';
 const languages={sourceLanguage:'en',targetLanguage:'zh'};
 const sessions=new Map(),readyProviders=new Set();
 async function chromeStatus(){
   if(!('Translator' in root))return 'unavailable';
   return root.Translator.availability(languages);
 }
 async function make(provider,progress){
   if(provider==='opus'){
     let lib;
     try{lib=await import(chrome.runtime.getURL('src/light/vendor/transformers.min.js'));}
     catch{throw Error('OPUS-MT 运行库未安装；请使用 Chrome 轻量翻译或安装 OPUS-MT 组件。');}
     lib.env.allowLocalModels=true;
     lib.env.localModelPath=chrome.runtime.getURL('models/');
     const {ut_opus_source_v1:source='mirror'}=await chrome.storage.local.get('ut_opus_source_v1');
     lib.env.allowRemoteModels=source!=='offline';
     lib.env.remoteHost=source==='official'?'https://huggingface.co/':'https://hf-mirror.com/';
     lib.env.remotePathTemplate='{model}/resolve/{revision}/{file}';
     lib.env.useBrowserCache=true;
     lib.env.backends.onnx.wasm.wasmPaths=chrome.runtime.getURL('src/light/vendor/');
     lib.env.backends.onnx.wasm.numThreads=1;
     const pipe=await lib.pipeline('translation','onnx-community/opus-mt-en-zh',{device:'wasm',dtype:'q8',revision:'4dc37afc6deb160f4c9048260d48019ee497658e',progress_callback:x=>{if(progress&&Number.isFinite(x.progress))progress(x.progress/100,x.file);}});
     return {translate:async text=>{const output=await pipe(text,{max_new_tokens:512});return output[0].translation_text;},destroy:()=>pipe.dispose()};
   }
   if(!('Translator' in root))throw Error('当前浏览器不支持 Chrome 本地翻译 API，请使用 Chrome 138+ 或本地大模型。');
   return root.Translator.create({...languages,monitor(m){m.addEventListener('downloadprogress',e=>{if(progress)progress(e.loaded);});}});
 }
 async function get(provider,progress){
   if(!sessions.has(provider)){
     const task=make(provider,progress).catch(e=>{sessions.delete(provider);readyProviders.delete(provider);throw e;});
     sessions.set(provider,task);
   }
   return sessions.get(provider);
 }
 async function release(){
   for(const session of sessions.values()){try{const x=await session;await x.destroy?.();}catch{}}
   sessions.clear();readyProviders.clear();
 }
 // Preserve URLs, e-mails, inline code and DOM-node markers outside model inputs.
 const protectedRE=/(⟦\s*\d+\s*⟧|https?:\/\/[^\s<>"']+|[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}|`[^`\n]+`)/g;
 function splitLong(str,max=350){
   if(str.length<=max)return [str];
   const result=[];let rest=str;
   while(rest.length>max){let end=rest.lastIndexOf(' ',max);if(end<max/2)end=max;result.push(rest.slice(0,end));rest=rest.slice(end);}
   if(rest)result.push(rest);return result;
 }
 function termsFrom(glossary){
   const terms=new Map();
   for(const raw of String(glossary||'').split('；')){
     const i=raw.indexOf('=');if(i>0)terms.set(raw.slice(0,i).trim().toLowerCase(),raw.slice(i+1).trim());
   }
   return terms;
 }
 async function translateOne(input,session,glossary){
   const parts=String(input).split(protectedRE),terms=termsFrom(glossary);
   const out=[];
   for(let i=0;i<parts.length;i++){
     const part=parts[i];
     if(i%2||!/[A-Za-z]/.test(part)){out.push(part);continue;}
     const exact=terms.get(part.trim().toLowerCase());
     if(exact){out.push(part.replace(part.trim(),exact));continue;}
     // Keep whitespace at fragment boundaries; independently translate chunks to avoid truncation.
     const leading=part.match(/^\s*/)[0],trailing=part.match(/\s*$/)[0];
     let result='';
     for(const chunk of splitLong(part.trim())){
       if(!chunk.trim())continue;
       const v=await session.translate(chunk.trim());
       if(typeof v!=='string'||!v.trim())throw Error('轻量模型未返回有效译文');
       result+=v.trim();
     }
     out.push(leading+result+trailing);
   }
   return out.join('');
 }
 async function translate(texts,provider,glossary,progress){
   const session=await get(provider,progress),out=[];
   try{
     for(const t of texts)out.push(await translateOne(t,session,glossary));
     if(out.some((t,i)=>/[\u3400-\u9fff]/.test(t)&&t!==texts[i]))readyProviders.add(provider);
   }catch(e){readyProviders.delete(provider);throw e;}
   return out;
 }
 root.UT_LIGHT_RUNTIME={get,release,translate,translateOne,splitLong,chromeStatus,activeProviders:()=>Array.from(readyProviders)};
})(typeof self!=='undefined'?self:globalThis);
