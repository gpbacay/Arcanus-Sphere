// The two pages of the sandbox a script runs in (run.ts), as text. No imports, so a check can build them in Node.
//
// A hidden frame, sandboxed with no origin and the sealed policy (shared/sealed.ts): no files, storage, cookies or
// network. The frame only makes a worker and hands it a port; the script runs in the worker, so a loop that never ends
// stops the worker, not Arcanus, and removing the frame ends it. Every call the script makes goes over that port to
// Arcanus, which decides whether to run it (api.ts).

/** The frame: makes the worker from the script's text, gives it the port, and reports a script that won't start. */
const RELAY = `addEventListener("message",(e)=>{
if(e.source!==parent||!e.data||e.data.codemode!=="run")return;
const fail=(m)=>parent.postMessage({codemode:"failed",error:String(m)},"*");
try{const w=new Worker(URL.createObjectURL(new Blob([e.data.source],{type:"text/javascript"})));
w.onerror=(ev)=>{ev.preventDefault();fail(ev.message||"The script didn't start.");};
w.postMessage(null,[e.ports[0]]);}catch(err){fail(err&&err.message||err);}
});`;

/**
 * Before the script, in the worker: `arcanus`, a proxy that turns `arcanus.fs.read(path)` into a call to Arcanus
 * ("fs.read") and awaits its answer, and console.* kept as logs. The script is the body of an async function, so it
 * can await and return; what it returns is the result. Results that can't be copied go back as text.
 */
const PRELUDE = `"use strict";
(()=>{const logs=[],waiting=new Map();let port=null,n=0;
const text=(v)=>{if(typeof v==="string")return v;try{return JSON.stringify(v)??String(v)}catch{return String(v)}};
for(const level of ["log","info","debug","warn","error"])console[level]=(...a)=>{if(logs.length<200)logs.push((level==="warn"||level==="error"?level+": ":"")+a.map(text).join(" "));};
const call=(name,args)=>new Promise((ok,fail)=>{const id=++n;waiting.set(id,[ok,fail]);port.postMessage({type:"call",id,name,args});});
const api=(path)=>new Proxy(()=>{},{get:(_,key)=>typeof key!=="string"||key==="then"?undefined:api(path?path+"."+key:key),apply:(_,__,args)=>call(path,args)});
self.arcanus=api("");
const out=(v)=>{try{structuredClone(v);return v}catch{return text(v)}};
self.onmessage=(e)=>{self.onmessage=null;port=e.ports[0];
port.onmessage=({data})=>{const p=waiting.get(data.id);if(!p)return;waiting.delete(data.id);"error"in data?p[1](new Error(data.error)):p[0](data.result);};
__script().then((result)=>port.postMessage({type:"done",result:out(result),logs}),(err)=>port.postMessage({type:"done",error:err&&err.message?err.message:String(err),logs}));};
})();
`;

/** The worker's whole source: the prelude, then the script as an async function's body. */
export const workerSource = (code: string) => `${PRELUDE}async function __script(){\n${code}\n}\n`;

/** The frame's page, under `csp`. */
export const frameDoc = (csp: string) =>
  `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><script>${RELAY}</script>`;
