"use strict";

let workspaceScrollFrame;
let lastWorkspaceJump;

function setTripTool(tool) {
  tripTool = tool;
  for (const control of tripToolButtons) {
    if (control.dataset.tripTool === tool) control.setAttribute("aria-current", "location");
    else control.removeAttribute("aria-current");
  }
  if (tool === "budget" || tool === "notes" || mapTool === tool) return false;
  mapTool = tool;
  hoveredMapPlace = null;
  return true;
}

function workspaceScrollContainer() {
  return desktopWorkspace.matches ? workspaceFlow : document.scrollingElement;
}

function scrollWorkspaceTo(top, smooth) {
  const scroller = workspaceScrollContainer();
  const target = Math.max(0, Math.min(top, scroller.scrollHeight - scroller.clientHeight));
  const animate = smooth && !reducedMotion.matches && Math.abs(target - scroller.scrollTop) > 1;
  lastWorkspaceJump = { top: target, moving: animate };
  scroller.scrollTo({ top: target, behavior: animate ? "smooth" : "instant" });
}

function scrollToWorkspace(tool, opening = false) {
  if (resultsView.hidden) return;
  if (tool === "places" && (opening || desktopWorkspace.matches)) {
    scrollWorkspaceTo(0, !opening);
    return;
  }
  const sectionTop = workspaceSections.get(tool).getBoundingClientRect().top;
  const offset = desktopWorkspace.matches ? workspaceFlow.getBoundingClientRect().top : 0;
  scrollWorkspaceTo(workspaceScrollContainer().scrollTop + sectionTop - offset, !opening);
}

function scrollToMap() {
  if (!desktopWorkspace.matches) {
    scrollWorkspaceTo(window.scrollY + byId("map-panel").getBoundingClientRect().top, true);
  }
}

function showTripTool(tool, focus = false, immediate = false) {
  const mapChanged = setTripTool(tool);
  if (resultsView.hidden) return;
  setSectionExpanded(workspaceSections.get(tool).querySelector(".section-toggle"), true);
  if (mapChanged) renderMap();
  scrollToWorkspace(tool, immediate);
  if (focus) workspaceSections.get(tool).querySelector("h2").focus({ preventScroll: true });
}

function setSectionExpanded(toggle, expanded) {
  toggle.setAttribute("aria-expanded", String(expanded));
  byId(toggle.getAttribute("aria-controls")).hidden = !expanded;
}

// Update the navigation highlight as the user scrolls past sections.
function syncWorkspaceOnScroll() {
  if (resultsView.hidden || shortlistDialog.open || workspaceScrollFrame) return;
  workspaceScrollFrame = requestAnimationFrame(() => {
    workspaceScrollFrame = null;
    if (resultsView.hidden || shortlistDialog.open) return;
    const scrollTarget = workspaceScrollContainer();
    // Let navigation finish scrolling before picking a section from its position.
    const destination = lastWorkspaceJump
      && Math.min(lastWorkspaceJump.top, scrollTarget.scrollHeight - scrollTarget.clientHeight);
    if (lastWorkspaceJump && Math.abs(scrollTarget.scrollTop - destination) <= 1) {
      lastWorkspaceJump.moving = false;
      return;
    }
    if (lastWorkspaceJump?.moving) return;
    lastWorkspaceJump = null;
    const edge = desktopWorkspace.matches ? workspaceFlow.getBoundingClientRect().top + 30 : 32;
    let tool = "places";
    for (const [name, section] of workspaceSections) {
      if (!section.hidden && section.getBoundingClientRect().top <= edge) tool = name;
    }
    if (scrollTarget.scrollHeight - scrollTarget.clientHeight - scrollTarget.scrollTop <= 4) tool = "notes";
    if (tool !== tripTool && setTripTool(tool)) renderMap();
  });
}

function focusWorkspaceItem(item, reveal = item) {
  if (!item) return;
  reveal.scrollIntoView({ block: "nearest", behavior: "instant" });
  if (!shortlistDialog.contains(item)) lastWorkspaceJump = { top: workspaceScrollContainer().scrollTop, moving: false };
  item.focus({ preventScroll: true });
}

// Refresh the itinerary and map together so both follow the selected day.
function renderDay({ keepMapCamera = false } = {}) {
  if (!trip || draggedStop || resultsView.hidden) return;
  hoveredMapPlace = null;
  renderShortlist();
  renderPlaces();
  const destination = trip.destinations?.[activeDestinationIndex()];
  byId("day-label").textContent = destination ? `Day ${dayNumber(activeDay)} · ${destination.city.name}`
    : `Day ${dayNumber(activeDay)} of ${dayNumber(trip.departure)}`;
  byId("active-day-value").textContent = shortDateFormat.format(dayStamp(activeDay));
  byId("prev-day").disabled = !adjacentTripDay(activeDay, -1);
  byId("next-day").disabled = !adjacentTripDay(activeDay, 1);
  renderWeather();
  renderPlan();
  renderMap(keepMapCamera);
}

function bindTripWorkspace() {
  for (const control of tripToolButtons) {
    control.addEventListener("click", () => showTripTool(control.dataset.tripTool, true));
  }
  for (const control of workspaceNav.querySelectorAll("button")) {
    const resetTooltip = () => control.removeAttribute("data-tooltip-dismissed");
    control.addEventListener("pointerenter", resetTooltip);
    control.addEventListener("focus", resetTooltip);
  }
  document.addEventListener("keydown", event => {
    if (event.key !== "Escape" || resultsView.hidden || shortlistDialog.open) return;
    for (const control of workspaceNav.querySelectorAll("button:is(:hover, :focus-visible)")) {
      control.setAttribute("data-tooltip-dismissed", "");
    }
  });
  for (const toggle of resultsView.querySelectorAll(".section-toggle")) {
    toggle.addEventListener("click", () => setSectionExpanded(toggle, toggle.getAttribute("aria-expanded") !== "true"));
  }
  workspaceFlow.addEventListener("scroll", syncWorkspaceOnScroll, { passive: true });
  window.addEventListener("scroll", syncWorkspaceOnScroll, { passive: true });
  for (const type of ["wheel", "touchstart"]) {
    workspaceFlow.addEventListener(type, () => { lastWorkspaceJump = null; }, { passive: true });
  }
  workspaceFlow.addEventListener("keydown", event => {
    if (!event.defaultPrevented && !event.altKey
      && ["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "].includes(event.key)) {
      lastWorkspaceJump = null;
    }
  });
}
