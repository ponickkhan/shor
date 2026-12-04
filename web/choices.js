"use strict";

// Keep the editor's select/change contract while presenting one keyboard-operable
// menu for voices, playback speeds and export layouts.
for (const field of document.querySelectorAll(".choice")) {
  const select = field.querySelector("select");
  const trigger = field.querySelector(".choiceTrigger");
  const value = field.querySelector(".choiceValue");
  const menu = document.createElement("div");
  menu.id = select.id + "Menu";
  menu.className = "choiceMenu";
  menu.popover = "auto";
  menu.setAttribute("role", "menu");
  menu.setAttribute("aria-label", trigger.getAttribute("aria-label"));
  trigger.setAttribute("popovertarget", menu.id);
  trigger.setAttribute("aria-haspopup", "menu");
  trigger.setAttribute("aria-controls", menu.id);
  value.id ||= select.id + "Value";
  trigger.setAttribute("aria-describedby", value.id);
  select.tabIndex = -1;
  select.setAttribute("aria-hidden", "true");
  field.append(menu);

  function sync() {
    trigger.disabled = select.disabled;
    if (!field.classList.contains("voiceChoice")) value.textContent = select.selectedOptions[0]?.text || "";
    if (select.disabled && menu.matches(":popover-open")) menu.hidePopover();
  }
  new MutationObserver(sync).observe(select, {attributes:true, attributeFilter:["disabled"], childList:true});
  select.addEventListener("change", sync);
  sync();

  function place() {
    if (!menu.matches(":popover-open")) return;
    const rect = trigger.getBoundingClientRect(), pad = 8;
    if (field.closest("#inspectorVoice")) menu.style.width = Math.min(rect.width, innerWidth - 2 * pad) + "px";
    else menu.style.removeProperty("width");
    const left = Math.min(rect.left, innerWidth - menu.offsetWidth - pad);
    const below = innerHeight - rect.bottom - pad, above = rect.top - pad;
    const up = below < menu.scrollHeight + 6 && above > below;
    menu.style.maxHeight = Math.max(44, (up ? above : below) - 6) + "px";
    menu.style.left = Math.max(pad, left) + "px";
    menu.style.top = (up ? Math.max(pad, rect.top - menu.offsetHeight - 6) : rect.bottom + 6) + "px";
  }
  function draw() {
    menu.replaceChildren();
    for (const option of select.options) {
      const item = document.createElement("button");
      item.type = "button";
      item.setAttribute("role", "menuitemradio");
      item.setAttribute("aria-checked", String(option.selected));
      item.tabIndex = -1;
      item.disabled = option.disabled;
      item.dataset.value = option.value;
      const name = document.createElement("span");
      name.textContent = option.dataset.name || option.text;
      item.append(name);
      if (option.dataset.detail) {
        const detail = document.createElement("small");
        const isDefault = select.id === "lineVoice" && option.value === document.getElementById("voice").value;
        detail.textContent = isDefault ? option.dataset.detail + " · Script default" : option.dataset.detail;
        item.append(detail);
      }
      menu.append(item);
    }
    if (field.classList.contains("voiceChoice") && !document.getElementById("voiceRoomLink").hidden) {
      const manage = document.createElement("button");
      manage.type="button";manage.tabIndex=-1;manage.setAttribute("role","menuitem");
      manage.className="manageVoices";manage.textContent="Manage voices…";
      menu.append(manage);
    }
  }
  menu.addEventListener("beforetoggle", event => {
    if (event.newState === "open") draw();
  });
  menu.addEventListener("toggle", () => {
    const open = menu.matches(":popover-open");
    trigger.setAttribute("aria-expanded", String(open));
    if (open) {
      place();
      (menu.querySelector('[aria-checked="true"]:enabled') || menu.querySelector(":enabled"))?.focus({preventScroll:true});
      window.addEventListener("resize", place);
      document.addEventListener("scroll", place, true);
    } else {
      window.removeEventListener("resize", place);
      document.removeEventListener("scroll", place, true);
    }
  });
  menu.addEventListener("click", event => {
    const item = event.target.closest("button");
    if (!item || item.disabled || select.disabled) return;
    if (item.classList.contains("manageVoices")) {
      menu.hidePopover();
      location.hash="voices";
      return;
    }
    select.value = item.dataset.value;
    select.dispatchEvent(new Event("change", {bubbles:true}));
    menu.hidePopover();
    trigger.focus({preventScroll:true});
  });
  trigger.addEventListener("keydown", event => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      menu.showPopover();
    }
  });
  let prefix = "", lastKey = 0;
  menu.addEventListener("keydown", event => {
    const items = [...menu.querySelectorAll("button:enabled")];
    const i = items.indexOf(document.activeElement);
    const index = {ArrowDown:(i+1)%items.length, ArrowUp:(i-1+items.length)%items.length, Home:0, End:items.length-1}[event.key];
    if (index !== undefined) {
      event.preventDefault();
      items[index]?.focus();
    } else if (event.key === "Tab") {
      menu.hidePopover();
      trigger.focus();
    } else if (event.key.length === 1 && event.key !== " " && !event.ctrlKey && !event.metaKey) {
      const now = performance.now();
      prefix = (now-lastKey > 700 ? "" : prefix) + event.key.toLocaleLowerCase();
      lastKey = now;
      items.find(item => item.firstChild.textContent.toLocaleLowerCase().startsWith(prefix))?.focus();
    }
  });
}
