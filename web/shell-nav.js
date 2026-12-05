/* Desktop workspace controls shared by the studio and project editor. */
(() => {
  const nav=document.getElementById("studioNav");
  if (!nav) return;
  const root=document.documentElement, key="shor.navigation.expanded";
  const toggle=document.createElement("button");
  toggle.className="railToggle";toggle.type="button";
  toggle.setAttribute("aria-controls","studioNav");
  toggle.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="4" width="17" height="16" rx="3"/><path d="M9 4v16m4-10 2 2-2 2"/></svg><span>Collapse sidebar</span>';
  function apply(expanded) {
    root.toggleAttribute("data-expanded-rail",expanded);
    const label=expanded?"Collapse sidebar":"Expand sidebar";
    toggle.setAttribute("aria-expanded",String(expanded));
    toggle.setAttribute("aria-label",label);toggle.title=label;
  }
  function restore(){try { apply(localStorage.getItem(key)==="true"); } catch {apply(false);}}
  toggle.onclick=()=>{
    const expanded=!root.hasAttribute("data-expanded-rail");apply(expanded);
    try {localStorage.setItem(key,String(expanded));} catch {}
  };
  restore();
  window.addEventListener("storage",event=>{if(event.key===key || !event.key) restore();});
  window.addEventListener("pageshow",restore);
  const picker=document.createElement("button");
  picker.type="button";picker.className="railPicker";picker.title="Switch project";
  picker.setAttribute("aria-label","Switch project");picker.setAttribute("aria-expanded","false");
  picker.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8 9 4-4 4 4m-8 6 4 4 4-4"/></svg><span>Switch project</span>';
  const panel=document.createElement("div");panel.id="projectSwitcher";panel.popover="auto";
  panel.setAttribute("aria-label","Switch project");
  picker.popoverTargetElement=panel;picker.setAttribute("aria-controls",panel.id);
  const heading=document.createElement("strong");heading.textContent="Recent projects";
  const list=document.createElement("div");
  function destination(name,url) {
    const a=document.createElement("a");a.href=url;a.textContent=name;
    if (typeof goToProjects==="function") a.addEventListener("click",goToProjects);
    return a;
  }
  panel.append(heading,list,destination("All projects","projects.html"));
  panel.addEventListener("toggle",async event=>{
    const open=event.newState==="open";
    picker.setAttribute("aria-expanded",String(open));
    if (!open) return;
    list.textContent="Loading projects…";
    panel.lastElementChild.hidden=true;
    try {
      const db=await ProjectStore.connect();
      let records;
      try { records=(await ProjectStore.list(db)).filter(record=>!record.archived).slice(0,5); }
      finally { db.close(); }
      list.replaceChildren(...records.map(record=>{
        const a=destination(record.title,ProjectStore.url(record.id));
        const mark=document.createElement("i");mark.setAttribute("aria-hidden","true");
        mark.style.setProperty("--project-hue",[...record.id].reduce((n,c)=>(n*31+c.charCodeAt(0))%360,0));
        mark.innerHTML='<svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><rect x="3" y="8" width="2" height="4" rx="1"/><rect x="7" y="4" width="2" height="12" rx="1"/><rect x="11" y="6" width="2" height="8" rx="1"/><rect x="15" y="8" width="2" height="4" rx="1"/></svg>';
        const copy=document.createElement("span"), meta=document.createElement("small");
        copy.textContent=record.title;
        meta.textContent=record.series || (record.lines ? record.lines+" "+(record.lines===1?"line":"lines") : "Draft");
        copy.append(meta);a.replaceChildren(mark,copy);
        if(new URL(location.href).searchParams.get("project")===record.id) a.setAttribute("aria-current","page");
        return a;
      }));
      if (!records.length) list.textContent="No recent projects.";
    } catch {list.textContent="Local projects are unavailable.";}
    finally {panel.lastElementChild.hidden=false;}
  });
  nav.before(picker,toggle);document.body.append(panel);
})();