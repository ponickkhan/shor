"use strict";

const $ = id => document.getElementById(id);
let db, projects = [], editing = null, importToken = 0;
let initialSeries = new URL(location.href).searchParams.get("series");
const requestedVoice = new URL(location.href).searchParams.get("voice");
if (requestedVoice) {
  const notice = $("voiceSelection");
  notice.hidden = false;
  notice.textContent = "Choose a project or create one to use this voice.";
  fetch("/api/voices").then(response => response.json()).then(({voices}) => {
    const selected = voices.find(voice => voice.id === requestedVoice);
    if (selected) notice.textContent = "Choose a project or create one to use " + selected.name + ".";
  }).catch(() => {});
}
function editorUrl(id) {
  return ProjectStore.url(id) + (requestedVoice ? "&voice=" + encodeURIComponent(requestedVoice) : "");
}
const shortDate = new Intl.DateTimeFormat(undefined,{month:"short",day:"numeric"});
const fullDate = new Intl.DateTimeFormat(undefined,{dateStyle:"long"});
const byTitle = new Intl.Collator(undefined,{numeric:true,sensitivity:"base"});
const fold = value => value.normalize("NFC").toLocaleLowerCase();
const mac = /Mac|iPhone|iPad/.test(navigator.platform);
$("searchKey").textContent = mac ? "⌘ K" : "Ctrl K";

function trackStatus(project) {
  if (project.draft || !project.lines) return "Draft";
  if (project.rendered === project.lines) return "Audio ready";
  return project.rendered ? project.rendered + " of " + project.lines + " ready" : "Awaiting audio";
}

function projectRow(project) {
  const link = document.createElement("a");
  link.className = "project";
  link.href = editorUrl(project.id);
  const main = document.createElement("div");
  main.className = "project-main";
  const icon = document.createElement("span");
  icon.className = "document-icon";
  icon.ariaHidden = "true";
  icon.append($("documentIcon").content.cloneNode(true));
  const copy = document.createElement("div");
  copy.className = "copy";
  const title = document.createElement("strong");
  title.dir = "auto";
  title.textContent = project.title;
  const excerpt = document.createElement("span");
  excerpt.className = "excerpt";
  excerpt.dir = "auto";
  excerpt.textContent = [project.series,project.script.trim().split(/\r?\n/,1)[0]].filter(Boolean).join(" · ") || "Blank script";
  copy.append(title,excerpt);
  main.append(icon,copy);
  const status = document.createElement("span");
  status.className = "status";
  const meter = document.createElement("i");
  meter.className = "projectMeter";
  meter.setAttribute("aria-hidden","true");
  meter.style.setProperty("--ready", (project.lines && !project.draft ? 100 * project.rendered / project.lines : 0) + "%");
  status.append(meter, trackStatus(project));
  status.dataset.ready = String(status.textContent === "Audio ready");
  const time = document.createElement("time");
  if (project.updated) {
    const date = new Date(project.updated);
    time.dateTime = date.toISOString();
    time.textContent = date.getFullYear() === new Date().getFullYear() ? shortDate.format(date) : fullDate.format(date);
    time.title = fullDate.format(date);
  } else time.textContent = "—";
  link.append(main,status,time);
  const details = document.createElement("button");
  details.className = "icon-button details";
  details.append($("detailsIcon").content.cloneNode(true));
  details.setAttribute("aria-label","Edit details for " + project.title);
  details.title = "Project details";
  details.onclick = () => compose(project);
  const row = document.createElement("div");
  row.className = "project-row";
  row.dataset.id = project.id;
  row.append(link,details);
  return row;
}

function paint() {
  if (!projectsLoaded) return;
  const query = fold($("search").value.trim());
  const series = $("seriesFilter").value;
  const archived = $("collectionArchived").checked;
  const items = projects.filter(project =>
    !!project.archived === archived &&
    (!series || project.series === series) &&
    fold([project.title,project.series,project.script].join(" ")).includes(query)
  );
  if ($("sort").value === "title") items.sort((a,b) => byTitle.compare(a.title,b.title));
  $("count").textContent = items.length + (items.length === 1 ? " project" : " projects");
  $("empty").hidden = Boolean(items.length);
  $("resetFilters").hidden = !(query || series || archived);
  $("emptyMessage").textContent = query || series ? "No projects match these filters." :
    archived ? "The archive is empty." : "Start with a new project or import a script.";
  document.querySelector(".list-head").hidden = !items.length;
  $("list").replaceChildren(...items.map(projectRow));
}

const library = document.querySelector(".projectTable");
const skeleton = library.querySelector(".projectSkeleton");
const placeholderRow = skeleton.firstElementChild;
skeleton.append(placeholderRow.cloneNode(true), placeholderRow.cloneNode(true));
let refreshVersion = 0, projectsLoaded = false;

async function refresh() {
  const version = ++refreshVersion;
  library.setAttribute("aria-busy","true");
  try {
    db ||= await ProjectStore.connect();
    const next = await ProjectStore.list(db);
    if (version !== refreshVersion) return;
    projects = next;
    projectsLoaded = true;
    const archivedCount = projects.filter(project => project.archived).length;
    $("countActive").textContent = projects.length - archivedCount;
    $("countArchived").textContent = archivedCount;
    const names = [...new Set(projects.map(project => project.series).filter(Boolean))].sort(byTitle.compare);
    const previous = initialSeries ?? $("seriesFilter").value;
    initialSeries = null;
    $("seriesFilter").replaceChildren(new Option("All series",""),...names.map(name => new Option(name,name)));
    $("seriesFilter").value = names.includes(previous) ? previous : "";
    $("seriesFilterLabel").hidden = $("seriesFilter").hidden = !names.length;
    $("seriesNames").replaceChildren(...names.map(name => new Option(name,name)));
    $("newProject").disabled = $("importProject").disabled = false;
    paint();
    if (location.hash === "#new") {
      history.replaceState(null,"",location.pathname+location.search);
      compose(null);
    }
  } catch {
    if (version === refreshVersion) {
      $("count").textContent = "Could not open local project storage.";
      document.querySelector(".list-head").hidden = !$("list").childElementCount;
    }
  } finally {
    if (version === refreshVersion) {
      skeleton.remove();
      library.setAttribute("aria-busy","false");
    }
  }
}

function compose(record) {
  editing = record;
  importToken++;
  $("create").reset();
  delete $("scriptField").dataset.drop;
  $("formError").textContent = "";
  $("newHeading").textContent = record ? "Project details" : "New project";
  $("submit").textContent = record ? "Save changes" : "Create project";
  $("scriptField").hidden = Boolean(record);
  $("archiveField").hidden = !record;
  if (record) {
    $("name").value = record.title;
    $("series").value = record.series;
    $("archived").checked = !!record.archived;
  } else if ($("seriesFilter").value) {
    $("series").value = $("seriesFilter").value;
  }
  $("composer").showModal();
  $("name").focus();
}

async function readScript(file) {
  if (!$("composer").open) compose(null);
  const token = ++importToken;
  try {
    if (!/\.txt$/i.test(file.name)) throw Error("Choose a .txt file.");
    if (file.size > 400000) throw Error("Use a script of up to 100,000 characters.");
    const decoder = new TextDecoder("utf-8",{fatal:true});
    let script;
    try { script = decoder.decode(await file.arrayBuffer()); }
    catch { throw Error("Save the script as UTF-8 and try again."); }
    if (script.length > 100000 || script.includes("\0")) throw Error("Use a UTF-8 text file of up to 100,000 characters.");
    if (token !== importToken || !$("composer").open) return;
    $("script").value = script;
    if (!$("name").value) $("name").value = file.name.replace(/\.txt$/i,"").slice(0,90);
    $("formError").textContent = "";
    $("name").focus();
  } catch (error) {
    if (token === importToken && $("composer").open) $("formError").textContent = error.message;
  }
}

$("newProject").onclick = () => compose(null);
$("close").onclick = $("cancel").onclick = () => $("composer").close();
$("import").onclick = $("importProject").onclick = () => $("file").click();
$("file").onchange = () => {
  const file = $("file").files[0];
  $("file").value = "";
  if (file) readScript(file);
};
const drop = $("scriptField");
drop.ondragover = event => {
  if (!event.dataTransfer.types.includes("Files")) return;
  event.preventDefault();
  drop.dataset.drop = "true";
};
drop.ondragleave = event => {if (!drop.contains(event.relatedTarget)) delete drop.dataset.drop;};
drop.ondrop = event => {
  if (!event.dataTransfer.files.length) return;
  event.preventDefault();
  delete drop.dataset.drop;
  if (event.dataTransfer.files.length === 1) readScript(event.dataTransfer.files[0]);
  else $("formError").textContent = "Drop one script at a time.";
};
$("create").onsubmit = async event => {
  event.preventDefault();
  if ($("submit").disabled) return;
  const title = $("name").value.trim();
  if (!title) {
    $("formError").textContent = "Enter a project name.";
    $("name").focus();
    return;
  }
  $("submit").disabled = true;
  const series = $("series").value.trim();
  try {
    if (editing) {
      await ProjectStore.edit(db,editing,title,series,$("archived").checked);
      $("composer").close();
      await refresh();
      const row = $("list").querySelector(`[data-id="${CSS.escape(editing.id)}"]`);
      (row?.querySelector(".details") || document.querySelector("#collection input:checked")).focus();
    } else {
      const id = await ProjectStore.create(db,title,series,$("script").value);
      location.assign(editorUrl(id));
    }
  } catch (error) {
    $("formError").textContent = error.message || "Could not save this project. Try again.";
  } finally {
    $("submit").disabled = false;
  }
};
$("resetFilters").onclick = () => {
  $("search").value = $("seriesFilter").value = "";
  $("collectionActive").checked = true;
  paint();
  $("search").focus();
};
$("collection").onchange = $("seriesFilter").onchange = $("sort").onchange = paint;
$("search").oninput = paint;
document.addEventListener("keydown",event => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k" && !$("composer").open) {
    event.preventDefault();
    $("search").focus();
    $("search").select();
  }
});
window.addEventListener("pageshow",event => {
  if (event.persisted) $("composer").close();
  refresh();
});
