"use strict";

let placeJustAdded = false;
let preparingPlan = null;
let draggedStop = null;
let editingPlaceNote = null;

function announceSelection(message = "", error = false) {
  const undo = itinerary.undo;
  status(planStatus, message || (undo ? `${undo.stop.place.name} was removed.` : ""), error);
  undoButton.hidden = !undo;
  planFeedback.hidden = planStatus.hidden && undoButton.hidden;
}

function dayNumber(day) {
  return dayDifference(trip.arrival, day) + 1;
}

// Show up to five visit days around the selected date, skipping gaps.
function renderDayStrip() {
  const total = tripVisitDayCount();
  const current = tripVisitDayIndex(activeDay);
  const count = Math.min(5, total);
  const start = Math.min(Math.max(current - 2, 0), total - count);
  dayStrip.hidden = total === 1;
  dayStrip.replaceChildren();

  for (let index = 0; index < count; index += 1) {
    const day = tripVisitDayAt(start + index);
    const label = `Day ${dayNumber(day)}`;
    const city = trip.destinations?.length > 1 ? `, ${tripDestinations()[tripDestinationIndex(day)].city.name}` : "";
    const chip = button("", () => {
      updateDay(day);
      dayStrip.querySelector('[aria-current="date"]')?.focus();
    });
    chip.className = "day-chip";
    chip.setAttribute("aria-label", `${label}, ${shortDateFormat.format(dayStamp(day))}${city}`);
    if (day === activeDay) chip.setAttribute("aria-current", "date");
    chip.append(element("strong", "", label));
    chip.append(element("span", "", dayStripFormat.format(dayStamp(day))));
    addDropTarget(chip, () => moveStop(draggedStop, day), () => canMoveStopToDay(draggedStop, day));
    dayStrip.append(chip);
  }
}

function togglePickedPlace(place) {
  const picked = pickedPlace(place);
  if (picked) {
    removePickedPlace(picked);
    return;
  }
  tripExtras.places.push(place);
  placeJustAdded = true;
  persistTrip();
  renderDay({ keepMapCamera: Boolean(place.googlePlaceId) });
  byId("place-selection-status").textContent = `${place.name} was added to your places to visit.`;
}

function removePickedPlace(place) {
  tripExtras.places = tripExtras.places.filter(item => item.id !== place.id);
  itinerary.stops = itinerary.stops.filter(stop => stop.place.id !== place.id);
  if (itinerary.undo?.stop.place.id === place.id) itinerary.undo = null;
  placeJustAdded = false;
  persistTrip();
  renderDay();
  byId("place-selection-status").textContent = `${place.name} was removed from your places to visit.`;
}

function placesToPlan() {
  if (!itinerary.ready) return tripExtras.places;
  const assigned = new Set(itinerary.stops.map(stop => stop.place.id));
  return tripExtras.places.filter(place => !assigned.has(place.id));
}

function renderPlanActions() {
  const count = placesToPlan().length;
  const busy = Boolean(preparingPlan);
  const summary = countLabel(count, itinerary.ready ? "new place" : "place");
  byId("plan-action-bar").hidden = !count || busy;
  byId("plan-action-count").textContent = placeJustAdded ? `Added to list · ${summary}` : `${summary} selected`;
  const label = itinerary.ready ? "Plan new places" : "Plan my trip";
  byId("auto-plan").querySelector("span").textContent = label;
  byId("plan-from-shortlist").querySelector("span").textContent = label;
  byId("shortlist-footer").hidden = shortlistDialog.dataset.view !== "shortlist" || !count || busy;
  const add = byId("plan-added-places");
  add.disabled = !count || busy;
  add.textContent = count ? `Add ${count} to itinerary` : "Add to itinerary";
}

function renderShortlist() {
  const list = byId("shortlist");
  const { places } = tripExtras;
  byId("shortlist-count").textContent = countLabel(places.length, "place selected", "places selected");
  byId("shortlist-empty").hidden = Boolean(places.length);
  renderPlanActions();

  list.replaceChildren(...places.slice().reverse().map((place, index) => {
    const row = element("li", "shortlist-row");
    const copy = element("div", "itinerary-stop-info");
    const destination = trip.destinations?.[place.destinationIndex];
    const stayLabel = destination ? destinationLabel(destination, trip.destinations) : "";
    const label = [stayLabel, placeCategory(place)].filter(Boolean).join(" · ");
    copy.append(linkPlaceToMap(row, place), element("p", "place-meta", label));

    const remove = button("", () => {
      removePickedPlace(place);
      const rows = list.children;
      const next = rows[Math.min(index, rows.length - 1)]?.querySelector(".remove-stop");
      (next ?? byId("shortlist-title")).focus({ preventScroll: true });
    });
    remove.className = "button button-quiet icon-button remove-stop";
    remove.title = "Remove from places to visit";
    const placeLabel = stayLabel ? `${place.name} in ${stayLabel}` : place.name;
    remove.setAttribute("aria-label", `Remove ${placeLabel} from places to visit`);
    remove.append(icon("trash"));

    row.append(placePhoto(place, { creditButton: false }), copy, remove);
    return row;
  }));
}

function showTripDialog(view) {
  const labels = {
    shortlist: ["Places to visit", "list"],
    planning: ["Plan my trip", "route"],
    itinerary: ["Itinerary", "route"],
    browse: ["Add more places", "plus"],
  };
  const [label, symbol] = labels[view];
  const title = byId("shortlist-title");
  const browsing = view === "browse";
  // Move the existing explorer into the dialog so it keeps its search and filters.
  if (browsing && exploreSection.parentElement === exploreHome) {
    exploreHome.style.minHeight = `${exploreHome.offsetHeight}px`;
    popupExplore.append(exploreSection);
  } else if (!browsing) {
    restoreExploreSection();
  }
  shortlistDialog.dataset.view = view;
  title.querySelector("span").textContent = label;
  title.querySelector("use").setAttribute("href", `#i-${symbol}`);
  byId("shortlist-count").hidden = view !== "shortlist";
  byId("shortlist-selection").hidden = view !== "shortlist";
  byId("plan-preparing").hidden = view !== "planning";
  byId("day-workspace").hidden = view !== "itinerary";
  byId("itinerary-footer").hidden = view !== "itinerary";
  byId("browse-footer").hidden = !browsing;
  popupExplore.hidden = !browsing;
  if (browsing) setSectionExpanded(exploreSection.querySelector(".section-toggle"), true);
  renderPlanActions();
  if (!shortlistDialog.open) shortlistDialog.showModal();
  byId("trip-dialog-body").scrollTop = 0;
  title.focus({ preventScroll: true });
}

function openShortlist() {
  placeJustAdded = false;
  showTripDialog("shortlist");
}

function openItinerary() {
  showTripDialog(preparingPlan ? "planning" : "itinerary");
}

function restoreExploreSection() {
  if (exploreSection.parentElement !== exploreHome) {
    exploreHome.append(exploreSection);
    exploreHome.style.removeProperty("min-height");
  }
}

// Wait for weather before scheduling the places the user chose.
async function planTrip() {
  if (preparingPlan) return;
  const places = placesToPlan();
  if (!places.length) return;
  const preparation = { itinerary, placeIds: new Set(places.map(place => place.id)) };
  preparingPlan = preparation;
  placeJustAdded = false;
  showTripDialog("planning");

  // The trip or shortlist may have changed while the forecast was loading.
  await weatherRequest?.promise;
  if (preparingPlan !== preparation || itinerary !== preparation.itinerary) return;
  preparingPlan = null;
  const selected = tripExtras.places.filter(place => preparation.placeIds.has(place.id));
  if (selected.length) {
    arrangePlaces(selected);
    return;
  }
  if (shortlistDialog.open && shortlistDialog.dataset.view === "planning") openShortlist();
  renderPlanActions();
}

// Add new stops using only the dates of the destination they belong to.
function arrangePlaces(selected) {
  const assigned = new Set(itinerary.stops.map(stop => stop.place.id));
  const available = selected.filter(place => !assigned.has(place.id));
  if (itinerary.undo && available.some(place => place.id === itinerary.undo.stop.place.id)) itinerary.undo = null;
  const destinations = tripDestinations();
  let hasForecast = false;
  for (const [index, destination] of destinations.entries()) {
    const places = available.filter(place => (place.destinationIndex ?? 0) === index);
    if (places.length && arrangeDestinationPlaces(places, destination, index)) hasForecast = true;
  }
  if (destinations.length > 1) itinerary.stops.sort((first, second) => first.day.localeCompare(second.day));
  const previousDestination = activeDestinationIndex();
  if (!itinerary.ready) activeDay = itinerary.stops.map(stop => stop.day).sort()[0] ?? trip.arrival;
  itinerary.ready = true;
  persistTrip();
  mapTool = "itinerary";
  if (activeDestinationIndex() !== previousDestination) {
    resetMapSelection();
    placeSearchState().page = 0;
    ensureDiscovery();
  }
  renderDayStrip();
  renderDay();
  if (shortlistDialog.open && shortlistDialog.dataset.view === "planning") openItinerary();
  const message = available.length
    ? `${countLabel(available.length, "place")} scheduled${hasForecast ? "." : " without a weather forecast."}`
    : "Your itinerary is ready.";
  announceSelection(message);
}

// Balance the existing workload and weather while assigning a city's new stops.
function arrangeDestinationPlaces(places, destination, destinationIndex) {
  const stopsByDay = new Map();
  for (const stop of itinerary.stops) stopsByDay.set(stop.day, (stopsByDay.get(stop.day) ?? 0) + 1);
  const dayCount = Math.min(destinationDayCount(destination), places.length);
  const candidates = new Set();
  for (let offset = 0; offset < dayCount; offset += 1) {
    candidates.add(shiftedDay(destination.arrival, offset));
  }
  for (const day of weatherDays.keys()) {
    if (day >= destination.arrival && day <= destination.departure && weatherPriority(day)) candidates.add(day);
  }
  const days = [...candidates].sort();
  const priorities = new Set(days.map(weatherPriority).filter(Boolean));
  const ordered = [...places].sort((first, second) =>
    Number(priorities.has(second.environment)) - Number(priorities.has(first.environment)));
  for (const place of ordered) {
    let day = days[0];
    let bestRank = Infinity;
    for (const option of days) {
      const priority = weatherPriority(option);
      let weatherCost = 0;
      if (place.environment && priority !== place.environment) {
        weatherCost = priority ? 4 : 1;
      }
      // Prefer days with fewer stops and weather that suits the place.
      const rank = (stopsByDay.get(option) ?? 0) * 3 + weatherCost;
      if (rank >= bestRank) continue;
      day = option;
      bestRank = rank;
    }
    const stop = { day, place };
    if (place.destinationIndex !== undefined) stop.destinationIndex = destinationIndex;
    itinerary.stops.push(stop);
    stopsByDay.set(day, (stopsByDay.get(day) ?? 0) + 1);
  }
  return priorities.size > 0;
}

function stopIndex(stops, target) {
  return stops.findIndex(stop => stop.day === target.day && stop.place.id === target.place.id);
}

function removeStop(stop, list) {
  const index = stopIndex(itinerary.stops, stop);
  if (index < 0) return;
  const [removed] = itinerary.stops.splice(index, 1);
  const pickedIndex = itinerary.stops.some(item => item.place.id === stop.place.id)
    ? -1 : tripExtras.places.findIndex(place => place.id === stop.place.id);
  if (pickedIndex >= 0) {
    tripExtras.places.splice(pickedIndex, 1);
  }
  itinerary.undo = { index, stop: removed, pickedIndex };
  persistTrip();
  renderDay();
  announceSelection(`${stop.place.name} was removed from Day ${dayNumber(stop.day)}.`);
  focusWorkspaceItem(list.querySelector(".remove-stop") || undoButton);
}

function undoRemoval() {
  if (!itinerary.undo) return;
  const { index, stop, pickedIndex } = itinerary.undo;
  itinerary.undo = null;
  if (stopIndex(itinerary.stops, stop) < 0) itinerary.stops.splice(index, 0, stop);
  if (pickedIndex >= 0 && !pickedPlace(stop.place)) {
    tripExtras.places.splice(pickedIndex, 0, stop.place);
  }
  persistTrip();
  updateDay(stop.day);
  announceSelection(`${stop.place.name} was restored to Day ${dayNumber(stop.day)}.`);
  focusStop(stop);
}

function focusStop(stop) {
  focusWorkspaceItem(byId("plan-days").querySelector(`[data-stop-id="${CSS.escape(stop.place.id)}"] .move-stop`));
}

function canMoveStopToDay(stop, day) {
  return tripDestinationIndex(day) === (stop.destinationIndex ?? 0);
}

// Reorder a stop or move it to another visit day in the same city.
function moveStop(stop, day, target, after = false) {
  if (!stop) return;
  const index = stopIndex(itinerary.stops, stop);
  if (index < 0) return;
  if (day === stop.day && (!target || target.place.id === stop.place.id)) return;
  if (!canMoveStopToDay(stop, day)) {
    announceSelection("Choose a day in the same destination.", true);
    return;
  }
  if (day !== stop.day && stopIndex(itinerary.stops, { day, place: stop.place }) >= 0) {
    announceSelection(`${stop.place.name} is already on Day ${dayNumber(day)}.`, true);
    return;
  }

  // Removing the stop first gives us the target's updated index.
  const [removed] = itinerary.stops.splice(index, 1);
  const moved = { ...removed, day };
  const destination = target ? stopIndex(itinerary.stops, target) : -1;
  if (destination < 0) itinerary.stops.push(moved);
  else itinerary.stops.splice(destination + Number(after), 0, moved);
  if (trip.destinations?.length > 1) itinerary.stops.sort((first, second) => first.day.localeCompare(second.day));
  itinerary.undo = null;
  persistTrip();
  updateDay(day);
  announceSelection(day === stop.day
    ? `${stop.place.name} was reordered.`
    : `${stop.place.name} was moved to Day ${dayNumber(day)}.`);
  focusStop(moved);
}

function chooseMoveDay(stop) {
  const destination = tripDestinations()[stop.destinationIndex ?? 0];
  openCalendar({
    title: `Move ${stop.place.name}`,
    selected: stop.day,
    min: destination.arrival,
    max: destination.departure,
    onSelect: day => moveStop(stop, day),
  });
}

function endDrag() {
  draggedStop = null;
  byId("day-workspace").classList.remove("is-dragging");
  byId("drag-hint").hidden = true;
  for (const node of document.querySelectorAll(".drop-target, .drag-source")) {
    node.classList.remove("drop-target", "drag-source");
  }
}

// Ignore drops on days where this stop cannot be moved.
function addDropTarget(control, onDrop, acceptsDrop = () => true) {
  control.addEventListener("dragover", event => {
    if (!draggedStop || !acceptsDrop()) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    control.classList.add("drop-target");
  });
  control.addEventListener("dragleave", event => {
    if (!event.relatedTarget || !control.contains(event.relatedTarget)) control.classList.remove("drop-target");
  });
  control.addEventListener("drop", event => {
    if (!draggedStop || !acceptsDrop()) return;
    event.preventDefault();
    onDrop(event);
    if (draggedStop) {
      const stop = draggedStop;
      endDrag();
      renderDay();
      focusStop(stop);
    }
  });
}

function stopNoteEditor(place, index) {
  const editor = element("textarea", "stop-note-editor");
  editor.id = `stop-note-${index}`;
  editor.rows = 3;
  editor.maxLength = 1000;
  editor.placeholder = "Write a note for this place";
  editor.setAttribute("aria-label", `Note for ${place.name}`);
  editor.value = tripExtras.placeNotes.get(place.id) ?? "";
  editor.hidden = editingPlaceNote !== place.id;

  const note = button("", () => {
    const expanded = editor.hidden;
    const previous = byId("plan-days").querySelector('.stop-note-toggle[aria-expanded="true"]');
    if (previous && previous !== note) {
      previous.setAttribute("aria-expanded", "false");
      byId(previous.getAttribute("aria-controls")).hidden = true;
    }
    editor.hidden = !expanded;
    editingPlaceNote = expanded ? place.id : null;
    note.setAttribute("aria-expanded", String(expanded));
    if (expanded) editor.focus();
  });
  note.className = "button button-quiet icon-button stop-note-toggle";
  note.setAttribute("aria-controls", editor.id);
  note.setAttribute("aria-expanded", String(!editor.hidden));
  note.append(icon("note"));

  function updateNoteLabel() {
    const hasNote = Boolean(editor.value.trim());
    note.toggleAttribute("data-has-note", hasNote);
    note.title = hasNote ? "Edit place note" : "Add place note";
    note.setAttribute("aria-label", `${hasNote ? "Edit" : "Add"} note for ${place.name}`);
  }
  updateNoteLabel();
  editor.addEventListener("input", () => {
    if (editor.value.trim()) tripExtras.placeNotes.set(place.id, editor.value);
    else tripExtras.placeNotes.delete(place.id);
    persistTrip();
    updateNoteLabel();
  });
  return { note, editor };
}

function renderItinerary(list, stops) {
  list.replaceChildren();
  if (!stops.length) return;
  const dayStops = element("ol", "day-stops");
  for (const [index, stop] of stops.entries()) {
    const { place } = stop;
    const row = element("li", "itinerary-stop");
    row.dataset.stopId = place.id;
    const info = element("div", "itinerary-stop-info");
    info.append(linkPlaceToMap(row, place));
    const price = place.free ? "Free" : "Check venue prices";
    info.append(element("p", "place-meta", `${placeCategory(place)} · ${price}`), placeLinks(place));
    const number = element("span", "itinerary-stop-number", String(index + 1));
    number.setAttribute("aria-hidden", "true");
    row.append(number, info);
    const actions = element("div", "stop-actions");
    const moveOptions = element("div", "stop-move-options");
    moveOptions.id = `stop-move-options-${index}`;
    moveOptions.hidden = true;
    const move = button("", () => {
      moveOptions.hidden = !moveOptions.hidden;
      move.setAttribute("aria-expanded", String(!moveOptions.hidden));
    });
    move.className = "button button-quiet icon-button move-stop";
    move.title = "Show move options";
    move.setAttribute("aria-label", `Move ${place.name}`);
    move.setAttribute("aria-expanded", "false");
    move.setAttribute("aria-controls", moveOptions.id);
    move.setAttribute("aria-keyshortcuts", "Alt+ArrowUp Alt+ArrowDown");
    move.draggable = true;
    move.append(icon("grip"));
    move.addEventListener("keydown", event => {
      if (!event.altKey || !["ArrowUp", "ArrowDown"].includes(event.key)) return;
      event.preventDefault();
      const down = event.key === "ArrowDown";
      const adjacent = stops[index + (down ? 1 : -1)];
      if (adjacent) moveStop(stop, stop.day, adjacent, down);
    });
    move.addEventListener("dragstart", event => {
      draggedStop = stop;
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", place.name);
      event.dataTransfer.setDragImage(row, 20, 20);
      row.classList.add("drag-source");
      byId("day-workspace").classList.add("is-dragging");
      byId("drag-hint").hidden = false;
    });
    move.addEventListener("dragend", () => {
      if (!draggedStop) return;
      endDrag();
      renderDay();
      focusStop(stop);
    });
    addDropTarget(row, event => {
      const bounds = row.getBoundingClientRect();
      moveStop(draggedStop, stop.day, stop, event.clientY >= bounds.top + bounds.height / 2);
    });
    const remove = button("", () => removeStop(stop, list));
    remove.className = "button button-quiet icon-button remove-stop";
    remove.title = "Remove stop";
    remove.setAttribute("aria-label", `Remove ${place.name}`);
    remove.append(icon("close"));
    for (const [label, offset] of [["Move up", -1], ["Move down", 1]]) {
      const adjacent = stops[index + offset];
      const direction = button(label, () => moveStop(stop, stop.day, adjacent, offset > 0));
      direction.className = "button button-outline";
      direction.disabled = !adjacent;
      moveOptions.append(direction);
    }
    if (destinationDayCount(tripDestinations()[stop.destinationIndex ?? 0]) > 1) {
      const date = button("Change day", () => chooseMoveDay(stop));
      date.className = "button button-outline";
      moveOptions.append(date);
    }
    const { note, editor } = stopNoteEditor(place, index);
    actions.append(move, note, remove);
    row.append(actions, moveOptions, editor);
    dayStops.append(row);
  }
  list.append(dayStops);
}

function renderPlan() {
  const selections = itinerary.stops;
  byId("open-itinerary").hidden = !itinerary.ready;
  if (!itinerary.ready) return;
  byId("view-day-map").hidden = !selections.length;
  status(byId("stop-count"), countLabel(selections.length, "stop"));
  const today = selections.filter(stop => stop.day === activeDay);
  byId("plan-empty").hidden = Boolean(today.length);
  byId("plan-summary").hidden = !selections.length;
  renderItinerary(byId("plan-days"), today);
  const unpriced = selections.filter(selection => !selection.place.free).length;
  const budget = trip.currency === budgetCurrency ? trip.budget : null;
  byId("known-total").textContent = selections.length > unpriced ? money(0, budgetCurrency) : "Unavailable";
  byId("budget-summary").hidden = budget === null;
  byId("budget-total").textContent = budget === null ? "" : money(budget, budgetCurrency);
  byId("unpriced-summary").hidden = !unpriced;
  byId("unpriced-total").textContent = countLabel(unpriced, "stop");
}

// Update the itinerary, explorer and map together when the visit day changes.
function updateDay(day, { keepMapScope = false, keepWorkspace = false } = {}) {
  if (!trip || !day) return;
  const destinationIndex = tripDestinationIndex(day);
  if (destinationIndex < 0) return;
  const destinationChanged = destinationIndex !== activeDestinationIndex();
  if (!keepMapScope && day !== activeDay) byId("map-scope").value = "day";
  if (!keepWorkspace) mapTool = "itinerary";
  activeDay = day;
  resetMapSelection();
  endDrag();
  if (destinationChanged) {
    placeSearchState().page = 0;
    ensureDiscovery();
  }
  announceSelection();
  renderDayStrip();
  renderDay();
}

function bindItineraryEditor() {
  dayButton.addEventListener("click", () => openCalendar({
    title: "Select a trip day",
    selected: activeDay,
    min: trip.arrival,
    max: trip.departure,
    start: trip.arrival,
    end: trip.departure,
    isSelectable: date => tripDestinationIndex(date) >= 0,
    onSelect: updateDay,
  }));
  byId("prev-day").addEventListener("click", () => updateDay(adjacentTripDay(activeDay, -1)));
  byId("next-day").addEventListener("click", () => updateDay(adjacentTripDay(activeDay, 1)));

  byId("add-more-places").addEventListener("click", () => showTripDialog("browse"));
  byId("back-to-itinerary").addEventListener("click", openItinerary);
  byId("open-itinerary").addEventListener("click", openItinerary);
  byId("map-back-to-itinerary").addEventListener("click", openItinerary);
  for (const id of ["open-shortlist", "view-shortlist"]) {
    byId(id).addEventListener("click", openShortlist);
  }
  for (const id of ["auto-plan", "plan-from-shortlist", "plan-added-places"]) {
    byId(id).addEventListener("click", planTrip);
  }
  byId("close-shortlist").addEventListener("click", () => shortlistDialog.close());
  shortlistDialog.addEventListener("click", event => {
    if (event.target !== shortlistDialog) return;
    const bounds = shortlistDialog.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right
      || event.clientY < bounds.top || event.clientY > bounds.bottom) shortlistDialog.close();
  });
  shortlistDialog.addEventListener("close", () => {
    if (shortlistDialog.open) return;
    restoreExploreSection();
    if (draggedStop) endDrag();
    if (!resultsView.hidden && document.activeElement === document.body) {
      byId(itinerary.ready ? "open-itinerary" : "open-shortlist").focus({ preventScroll: true });
    }
  });

  undoButton.addEventListener("click", undoRemoval);
}
