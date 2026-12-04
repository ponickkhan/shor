"use strict";

const projectRail = (() => {
  const byId = id => document.getElementById(id);
  const rail = byId("projectRail");
  const desktop = matchMedia("(min-width: 1051px)");

  function close() {
    if (rail.matches(":popover-open")) rail.hidePopover();
  }
  const titleHeading = byId("title").closest("h1");
  titleHeading.classList.add("episodeTitle");
  const projectPath = document.querySelector(".projectPath");
  const docTitle = document.querySelector(".docTitle");
  function placeHeader() {
    if (desktop.matches) {
      byId("editorHistory").after(titleHeading);
      byId("editorHistory").after(projectPath);
    } else {
      docTitle.prepend(projectPath);
      docTitle.append(titleHeading);
    }
  }
  desktop.addEventListener("change", placeHeader);
  placeHeader();
  byId("closeRail").onclick = close;
  byId("railPending").onclick = () => {
    close();
    byId("cueSearch").value = "";
    cues.showPending(true);
    byId("lineFinder").showPopover();
    byId("cueSearch").focus();
  };

  function progress(done, total) {
    rail.style.setProperty("--completion", (total ? done / total * 100 : 0) + "%");
  }
  function status(total, done) {
    const draft = dirty();
    byId("railKind").textContent = project.series ? "Series" : "Project";
    byId("railName").textContent = project.series || project.title || "Untitled narration";
    byId("railPending").disabled = busy || draft || done === total;
    byId("railPendingCount").textContent = draft ? "—" : String(total - done);
    byId("ready").textContent = draft ? "Unapplied script edits" : done + " of " + total + " lines ready";
    progress(draft ? 0 : done, total);
  }
  return {status, progress};
})();
