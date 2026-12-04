"use strict";

// A top-layer label stays visible even when its button lives in a scrolling inspector.
(() => {
  const tip = document.getElementById("actionTip");
  const selector = "[data-studio-tip]";
  let anchor, timer;
  function hide() {
    clearTimeout(timer);
    if (tip.matches(":popover-open")) tip.hidePopover();
    anchor = null;
  }
  function show(element, delay) {
    if (anchor === element) return;
    hide();
    if (!element) return;
    anchor = element;
    timer = setTimeout(() => {
      const box = element.getBoundingClientRect();
      const label = element.dataset.studioTip || element.getAttribute("aria-label");
      if (!box.width || !label) return hide();
      tip.textContent = label;
      tip.showPopover();
      const x = box.left + (box.width - tip.offsetWidth) / 2;
      tip.style.left = Math.max(6, Math.min(x, innerWidth - tip.offsetWidth - 6)) + "px";
      const above = box.top - tip.offsetHeight - 7;
      tip.style.top = (above >= 6 ? above : box.bottom + 7) + "px";
    }, delay);
  }
  document.addEventListener("pointerover", e => {
    if (e.pointerType !== "touch") show(e.target.closest(selector), 300);
  });
  document.addEventListener("pointerout", e => {
    if (anchor && !anchor.contains(e.relatedTarget)) hide();
  });
  document.addEventListener("focusin", e => {
    if (e.target.matches(":focus-visible")) show(e.target.closest(selector), 0);
  });
  document.addEventListener("focusout", hide);
  document.addEventListener("pointerdown", hide);
  document.addEventListener("keydown", e => { if (e.key === "Escape") hide(); });
  document.addEventListener("scroll", hide, true);
  window.addEventListener("resize", hide);
})();
