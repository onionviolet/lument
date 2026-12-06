// Read-only snapshot for native/browser preservation proofs. Call inside the tested renderer.
export const snapshotScript = `return await new Promise((resolve,reject)=>{
const r=indexedDB.open('lumen-learning-v2');r.onsuccess=()=>{
 const db=r.result,tx=db.transaction(['meta','objects','history','reviews','blobs'],'readonly'),out={};
 for(const name of tx.objectStoreNames){const s=tx.objectStore(name),keys=s.getAllKeys(),vals=s.getAll();vals.onsuccess=()=>out[name]=Object.fromEntries(keys.result.map((k,i)=>[k,vals.result[i]]));}
 tx.onerror=()=>reject(tx.error);tx.oncomplete=async()=>{db.close();try{
 const m=out.meta,records={...out.objects,...out.history,...out.reviews},workspace={schema:1,preferences:m.preferences};if(m.ai!==undefined)workspace.ai=m.ai;
 const kinds={sets:'set',folders:'folder',sources:'source',notes:'note',courses:'course',questionCollections:'collection',questionDrafts:'draft',assessmentRuns:'run',questionAttempts:'qattempt',questionMarks:'qmark',artifacts:'artifact',studyFiles:'study-file',studyFileProposals:'study-file-proposal',drillAttempts:'dattempt',sessions:'session',reviews:'review',evidence:'evidence'};
 for(const[field,prefix]of Object.entries(kinds)){const order=m['order:'+field];if(order)workspace[field]=order.map(id=>records[prefix+':'+id]);}
 const media={};for(const[hash,b]of Object.entries(out.blobs)){const digest=[...new Uint8Array(await crypto.subtle.digest('SHA-256',await b.blob.arrayBuffer()))].map(x=>x.toString(16).padStart(2,'0')).join('');media[hash]={hash:digest,size:b.size,type:b.type};}
 resolve({workspace,media,navigation:localStorage.getItem('lumen.navigation.v1')});
 }catch(e){reject(String(e));}};
};r.onerror=()=>reject(r.error);});`;
