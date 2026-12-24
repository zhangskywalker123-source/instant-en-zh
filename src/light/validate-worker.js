self.onmessage=e=>{const {id,texts}=e.data;self.postMessage({id,ok:Array.isArray(texts)&&texts.length<=100&&texts.every(t=>typeof t==='string'&&t.length<=25000)});};
