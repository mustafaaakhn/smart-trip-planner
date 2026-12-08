"use strict";

let selectedMapPlace = null;
let hoveredMapPlace = null;
let mapPlaceDetails = null;
let mapPoiRequest = null;

// Draw only the selected destination, even when viewing all its days.
function renderMap(keepCamera = false) {
  if (!trip || resultsView.hidden) return;
  const destinationIndex = activeDestinationIndex();
  const destinations = tripDestinations();
  const destination = destinations[destinationIndex];
  if (!destination) return;
  const showItinerary = mapTool === "itinerary" && itinerary.ready;
  byId("map-back-to-itinerary").hidden = !showItinerary;
  byId("map-scope-field").hidden = !showItinerary;
  const allDays = byId("map-scope").value === "trip";
  const showDayRoute = showItinerary && !allDays;
  const stops = showItinerary ? itinerary.stops.filter(stop =>
    (stop.destinationIndex ?? 0) === destinationIndex && (allDays || stop.day === activeDay)) : [];
  const picked = tripExtras.places.filter(place => (place.destinationIndex ?? 0) === destinationIndex);
  const places = showItinerary ? stops.map(stop => stop.place)
    : [...visiblePlaces(), ...picked];
  const uniquePlaces = new Map();
  for (const place of places) {
    const savedPlace = pickedPlace(place) ?? place;
    uniquePlaces.set(savedPlace.id, savedPlace);
  }
  const points = new Map();
  let number = 0;
  for (const place of uniquePlaces.values()) {
    // Keep stop numbers in order even if some stops cannot appear on the map.
    number += 1;
    if (!hasCoordinates(place)) continue;
    const label = showItinerary && allDays ? "" : String(number);
    points.set(place.id, { place, label });
  }
  if (!points.has(selectedMapPlace)) selectedMapPlace = null;
  if (mapPlaceDetails && !points.has(mapPlaceDetails.id) && !mapPlaceDetails.googlePlaceId) mapPlaceDetails = null;
  // The line joins stops in order. The directions link opens a walking route in Google Maps.
  const route = showDayRoute ? [...points.values()].map(item => item.place) : [];
  const summary = points.size ? countLabel(points.size, "place") : "No places on this map yet";
  let scope = "";
  if (showDayRoute) scope = `Day ${dayNumber(activeDay)}`;
  else if (showItinerary) scope = "All days";
  const city = destinations.length > 1 ? destination.city.name : "";
  byId("map-summary").textContent = [scope, city, route.length > 1 ? "Stop order" : summary].filter(Boolean).join(" · ");
  const hasEveryStop = route.length === stops.length;
  setWalkingDirections(byId("map-directions"), showDayRoute && hasEveryStop ? route : []);
  tripMap.show(destination.city, [...points.values()], new Set(picked.map(place => place.id)), route, keepCamera);
  renderMapPlace();
  updateMapHighlight();
}

// Send the current day's stop order to Google Maps for walking directions.
function walkingDirections(places) {
  // Mobile browser Maps URLs support up to three intermediate stops.
  if (places.length < 2 || places.length > 5 || !places.every(hasCoordinates)) return null;
  const coordinates = places.map(place => `${place.lat},${place.lon}`);
  const url = new URL("https://www.google.com/maps/dir/");
  url.search = new URLSearchParams({
    api: "1", origin: coordinates[0], destination: coordinates.at(-1), travelmode: "walking",
  });
  if (coordinates.length > 2) url.searchParams.set("waypoints", coordinates.slice(1, -1).join("|"));
  return url;
}

function setWalkingDirections(link, places) {
  const url = walkingDirections(places);
  link.hidden = !url;
  if (url) link.href = url;
  else link.removeAttribute("href");
}

function updateMapHighlight(reveal = false) {
  const active = hoveredMapPlace ?? selectedMapPlace;
  for (const row of resultsView.querySelectorAll("[data-map-place]")) {
    row.classList.toggle("map-active", row.dataset.mapPlace === active);
    row.querySelector(".place-map-name").setAttribute("aria-pressed", String(row.dataset.mapPlace === selectedMapPlace));
  }
  const details = byId("map-place-details");
  tripMap.setActive(active, {
    reveal, label: Boolean(hoveredMapPlace) && details.hidden,
    bottomPadding: details.hidden ? 44 : details.offsetHeight + 40,
  });
}

function resetMapSelection() {
  selectedMapPlace = null;
  hoveredMapPlace = null;
  mapPlaceDetails = null;
  mapPoiRequest = null;
  byId("map-place-details").hidden = true;
}

// Link a place row to its pin and switch destinations when opening it from the shortlist.
function linkPlaceToMap(row, place) {
  if (!hasCoordinates(place)) return element("strong", "place-name", place.name);
  const mappedPlace = pickedPlace(place) ?? place;
  row.dataset.mapPlace = mappedPlace.id;
  const control = button(place.name, () => {
    if (shortlistDialog.contains(row)) {
      shortlistDialog.close();
      const isItineraryRow = row.closest("#plan-days");
      const showItinerary = isItineraryRow
        || (mapTool === "itinerary" && itinerary.stops.some(stop => stop.place.id === place.id));
      mapTool = showItinerary ? "itinerary" : "places";
      const placeDestination = place.destinationIndex ?? 0;
      if (placeDestination !== activeDestinationIndex()) {
        updateDay(tripDestinations()[placeDestination].arrival, { keepWorkspace: true });
      } else {
        renderMap();
      }
      selectMapPlace(place, false);
    } else {
      openMapPlace(place);
    }
    const panel = byId("map-panel");
    if (panel.getBoundingClientRect().bottom < 120) scrollToMap();
  });
  control.className = "place-name place-map-name";
  control.setAttribute("aria-pressed", "false");
  control.title = "Show on map";
  row.addEventListener("pointerenter", event => {
    if (event.pointerType === "mouse" && !shortlistDialog.open) hoverMapPlace(mappedPlace, true, true);
  });
  row.addEventListener("pointerleave", event => {
    if (event.pointerType === "mouse") hoverMapPlace(mappedPlace, false);
  });
  return control;
}

function selectListPlace(place) {
  if (!hasCoordinates(place)) return;
  hoveredMapPlace = null;
  selectedMapPlace = place.id;
  updateMapHighlight(true);
}

function hoverMapPlace(place, entering, reveal = false) {
  if (entering) hoveredMapPlace = place.id;
  else if (hoveredMapPlace === place.id) hoveredMapPlace = null;
  updateMapHighlight(reveal);
}

function selectMapPlace(place, locate = true) {
  if (mapTool === "itinerary" && itinerary.stops.length) {
    const matching = itinerary.stops.filter(stop => stop.place.id === place.id);
    if (matching.length && !matching.some(stop => stop.day === activeDay)) {
      updateDay(matching[0].day, { keepMapScope: true, keepWorkspace: true });
    }
  }
  openMapPlace(place);
  if (locate && desktopWorkspace.matches && tripTool === mapTool) locateMapPlace(place, false);
  byId("map-place-name").focus({ preventScroll: true });
}

function openMapPlace(place) {
  mapPoiRequest = null;
  mapPlaceDetails = pickedPlace(place) ?? place;
  renderMapPlace();
  selectListPlace(mapPlaceDetails);
}

function closeMapPlace() {
  if (!mapPlaceDetails && !mapPoiRequest) return;
  const wasSelected = Boolean(mapPlaceDetails);
  mapPlaceDetails = null;
  mapPoiRequest = null;
  byId("map-place-details").hidden = true;
  if (wasSelected && mapTool === "itinerary" && byId("map-scope").value === "day") tripMap.fitView();
}

// Look up a Google Maps pin and match it to an existing place when possible.
async function selectGoogleMapPlace(id) {
  const request = { id, destinationIndex: activeDestinationIndex() };
  mapPoiRequest = request;
  mapPlaceDetails = null;
  renderMapPlace();
  try {
    const result = await tripMap.lookupGooglePlace(id);
    // The user may have changed cities or picked a different pin while loading.
    if (mapPoiRequest !== request || request.destinationIndex !== activeDestinationIndex()) return;
    const place = scopeTripPlace(result, request.destinationIndex);
    const localPlace = pickedPlace(place) ?? visiblePlaces().find(item => samePlace(item, place));
    openMapPlace(localPlace ?? place);
    byId("map-place-name").focus({ preventScroll: true });
  } catch {
    if (mapPoiRequest !== request || request.destinationIndex !== activeDestinationIndex()) return;
    request.failed = true;
    renderMapPlace();
  }
}

function distanceFromCity(place, city) {
  const longitude = Math.abs(place.lon - city.lon);
  const east = Math.min(longitude, 360 - longitude) * Math.cos(city.lat * Math.PI / 180);
  return Math.hypot(place.lat - city.lat, east) * 111.2;
}

// Keep native pins within the active destination's 12 km recommendation area.
function canAddMapPlace(place) {
  const destinations = tripDestinations();
  if (!place.googlePlaceId || destinations.length < 2) return true;
  const index = activeDestinationIndex();
  const distance = distanceFromCity(place, destinations[index].city);
  if (!Number.isFinite(distance) || distance > 12) return false;
  return !destinations.some(({ city }, otherIndex) => otherIndex !== index && distanceFromCity(place, city) < distance);
}

function renderMapPlace() {
  const card = byId("map-place-details");
  card.hidden = !mapPlaceDetails && !mapPoiRequest;
  card.querySelector(".map-place-info").hidden = !mapPlaceDetails;
  card.querySelector(".map-place-actions").hidden = !mapPlaceDetails;
  const poiStatus = byId("map-poi-status");
  status(poiStatus);
  if (mapPoiRequest) {
    card.removeAttribute("data-place-id");
    byId("map-place-icon").replaceChildren(icon("pin"));
    byId("map-place-name").textContent = "Google Maps place";
    byId("map-place-category").textContent = "";
    status(poiStatus, mapPoiRequest.failed ? "Place details could not be loaded. " : "Loading place details…");
    if (mapPoiRequest.failed) {
      const link = externalLink("Open in Google Maps", googlePlaceUrl(mapPoiRequest.id, "Google Maps place"));
      link.textContent = "Open in Google Maps";
      poiStatus.append(link);
    }
    return;
  }
  if (!mapPlaceDetails) return;

  const place = mapPlaceDetails;
  const picked = Boolean(pickedPlace(place));
  const stop = itinerary.stops.find(item => item.place.id === place.id && item.day === activeDay)
    ?? itinerary.stops.find(item => item.place.id === place.id);
  const title = byId("map-place-name");
  if (card.dataset.placeId !== place.id || title.textContent !== place.name) {
    card.dataset.placeId = place.id;
    byId("map-place-icon").replaceChildren(placeMarker(place));
    title.textContent = place.name;
    byId("map-place-category").textContent = placeCategory(place);
    status(byId("map-place-address"), place.address);
    status(byId("map-place-hours"), place.hours ? `Hours · ${place.hours}` : "");
    byId("map-place-photo").replaceChildren(placePhoto(place, { fallback: false }));
    byId("map-place-links").replaceChildren(placeLinks(place));
  }
  byId("map-place-price").textContent = priceLabel(place);
  const canAdd = canAddMapPlace(place);
  const add = byId("add-map-place");
  add.hidden = picked || !canAdd;
  const locate = byId("locate-map-place");
  locate.hidden = Boolean(place.googlePlaceId && !picked);
  const dialogView = picked ? (mapTool === "itinerary" && stop ? "itinerary" : "shortlist") : "";
  locate.dataset.dialogView = dialogView;
  locate.textContent = dialogView === "itinerary" ? "Show in itinerary" : (dialogView ? "View list" : "Show in list");
  if (dialogView) {
    locate.setAttribute("aria-haspopup", "dialog");
    locate.setAttribute("aria-controls", "shortlist-dialog");
  } else {
    locate.removeAttribute("aria-haspopup");
    locate.removeAttribute("aria-controls");
  }
  const pickedStatus = byId("map-place-picked");
  let message = "";
  if (picked) {
    message = stop ? `Scheduled for Day ${dayNumber(stop.day)}` : "Added to places to visit";
  } else if (!canAdd) {
    message = "This pin is outside the selected destination.";
  }
  if (pickedStatus.textContent !== message || pickedStatus.hidden !== !message) {
    status(pickedStatus, message);
  }

  const nextLink = byId("map-next-stop");
  const today = itinerary.stops.filter(item => item.day === activeDay);
  const next = today[today.indexOf(stop) + 1];
  setWalkingDirections(nextLink, mapTool === "itinerary" && stop?.day === activeDay && next
    ? [place, next.place] : []);
}

function locateMapPlace(place, explicit = true) {
  const target = mapTool === "itinerary" ? "#plan-days" : "#recommendation-list";
  const rows = resultsView.querySelectorAll(`[data-map-place="${CSS.escape(place.id)}"]`);
  const row = [...rows].find(item => item.closest(target)
    && !item.closest("[hidden]:not(.section-content), dialog:not([open])"));
  const content = row?.closest(".section-content");
  if (explicit && content?.hidden) {
    const toggle = resultsView.querySelector(`[aria-controls="${CSS.escape(content.id)}"]`);
    setSectionExpanded(toggle, true);
  }
  row?.scrollIntoView({ block: "nearest" });
  if (explicit) row?.querySelector(".place-map-name")?.focus({ preventScroll: true });
}

function dismissMapPlace() {
  closeMapPlace();
  byId("trip-map").focus({ preventScroll: true });
}

function bindMapControls() {
  byId("map-scope").addEventListener("change", () => {
    resetMapSelection();
    renderMap();
  });
  byId("view-day-map").addEventListener("click", () => {
    shortlistDialog.close();
    mapTool = "itinerary";
    byId("map-scope").value = "day";
    renderMap();
    scrollToMap();
    byId("trip-map").focus({ preventScroll: true });
  });
  byId("add-map-place").append(icon("plus"), "Add to places to visit");
  byId("add-map-place").addEventListener("click", () => {
    if (!mapPlaceDetails || pickedPlace(mapPlaceDetails) || !canAddMapPlace(mapPlaceDetails)) return;
    togglePickedPlace(mapPlaceDetails);
    byId("map-place-picked").focus({ preventScroll: true });
  });
  byId("close-map-place").addEventListener("click", dismissMapPlace);
  byId("locate-map-place").addEventListener("click", () => {
    if (!mapPlaceDetails) return;
    const { dialogView } = byId("locate-map-place").dataset;
    if (dialogView === "shortlist") openShortlist();
    else {
      if (dialogView === "itinerary") openItinerary();
      locateMapPlace(mapPlaceDetails);
    }
  });
  byId("map-panel").addEventListener("keydown", event => {
    if (event.key !== "Escape" || (!mapPlaceDetails && !mapPoiRequest)) return;
    event.preventDefault();
    dismissMapPlace();
  });
}
