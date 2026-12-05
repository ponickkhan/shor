"use strict";

const ProjectStore = (() => {
  const lastKey="shor.last-project";
  const valid=id=>id==="current" || /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id || "");
  function last(){
    try {const id=localStorage.getItem(lastKey);if(valid(id))return id;} catch {}
    return "current";
  }
  function remember(id){try{localStorage.setItem(lastKey,id);}catch{}}
  function connect(){
    return new Promise((resolve,reject)=>{
      const req=indexedDB.open("shor-studio-v1",1);
      req.onupgradeneeded=()=>req.result.createObjectStore("projects");
      req.onsuccess=()=>resolve(req.result);
      req.onerror=()=>reject(req.error);
    });
  }
  function describe(id,project,updated){
    const contents = project.chapters?.map(chapter => chapter.content || project) || [project];
    return {id,title:project.title || "Untitled narration",series:project.series || "",
      archived:!!project.archived,script:contents.map(c=>c.draft || "").join("\n").trim(),
      lines:contents.reduce((sum,c)=>sum+c.rows.length,0),
      rendered:contents.reduce((sum,c)=>sum+c.rows.filter(r=>r.clip || r.remote).length,0),
      draft:contents.some(c=>c.draft!==c.applied),updated};
  }
  function write(store,id,project,rev){
    store.put({project,rev},id);
    store.put(describe(id,project,Date.now()),["summary",id]);
  }
  function list(db){
    return new Promise((resolve,reject)=>{
      const tx=db.transaction("projects","readwrite"),store=tx.objectStore("projects");
      // The original single-project editor stored its only document under "current".
      const legacy=store.get(["summary","current"]);
      legacy.onsuccess=()=>{
        if(legacy.result)return;
        const record=store.get("current");
        record.onsuccess=()=>{if(record.result)store.put(describe("current",record.result.project,0),["summary","current"]);};
      };
      tx.oncomplete=()=>{
        const request=db.transaction("projects").objectStore("projects").getAll(IDBKeyRange.bound(["summary"],["summary",[]]));
        request.onsuccess=()=>resolve(request.result.sort((a,b)=>b.updated-a.updated));
        request.onerror=()=>reject(request.error);
      };
      tx.onabort=()=>reject(tx.error);
    });
  }
  function create(db,title,series,script){
    const id=crypto.randomUUID();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction("projects","readwrite");
      write(tx.objectStore("projects"),id,{title,series,draft:script,applied:"",rows:[],voice:null},1);
      tx.oncomplete=()=>resolve(id);
      tx.onabort=()=>reject(tx.error);
    });
  }
  function edit(db,previous,title,series,archived){
    return new Promise((resolve,reject)=>{
      const tx=db.transaction("projects","readwrite"),store=tx.objectStore("projects");
      const req=store.get(previous.id);
      req.onsuccess=()=>{
        if(!req.result){tx.abort();return;}
        const {project,rev}=req.result, current=describe(previous.id,project,0);
        if(current.title!==previous.title || current.series!==previous.series || current.archived!==!!previous.archived){
          tx.abort();return;
        }
        Object.assign(project,{title,series,archived});
        write(store,previous.id,project,rev+1);
      };
      tx.oncomplete=resolve;
      tx.onabort=()=>reject(tx.error || Error("Project details changed in another tab."));
    });
  }
  const url=id=>"editor.html?project="+encodeURIComponent(id);
  return {connect,valid,last,remember,write,list,create,edit,url};
})();
