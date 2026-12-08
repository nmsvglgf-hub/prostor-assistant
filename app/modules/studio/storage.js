const db = () => new Promise((ok,no) => {
  const req=indexedDB.open('prostor-studio3',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('projects');
  req.onsuccess=()=>ok(req.result);req.onerror=()=>no(req.error);
});
export async function loadProject() {
  const d=await db();
  try { return await new Promise((ok,no)=>{const r=d.transaction('projects').objectStore('projects').get('current');r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);}); } finally {d.close();}
}
export async function saveProject(state) {
  const d=await db();
  try { await new Promise((ok,no)=>{const t=d.transaction('projects','readwrite');t.objectStore('projects').put(state,'current');t.oncomplete=ok;t.onerror=()=>no(t.error);t.onabort=()=>no(t.error);}); } finally {d.close();}
}
