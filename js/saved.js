"use strict";

function readSavedTrips() {
  const value = JSON.parse(localStorage.getItem(storageKey) || "[]");
  if (!Array.isArray(value)) throw new Error("Invalid trip storage");
  return value;
}

// Keep the Google Place ID and its destination so details can be loaded again.
function placeForStorage(place) {
  if (!place.googlePlaceId) return place;
  const { id, googlePlaceId, destinationIndex } = place;
  return { id, googlePlaceId, destinationIndex };
}

function restorePlace(place) {
  return place.googlePlaceId ? { ...place, name: "Google Maps place", matches: [] } : place;
}

// Fill in Google place details after the saved trip is already visible.
async function restoreGooglePlaces(currentItinerary) {
  const googlePlaces = tripExtras.places.filter(place => place.googlePlaceId);
  await Promise.allSettled(googlePlaces.map(async entry => {
    const result = await tripMap.lookupGooglePlace(entry.googlePlaceId);
    if (currentItinerary !== itinerary) return;
    const place = scopeTripPlace(result, entry.destinationIndex ?? 0);
    tripExtras.places = tripExtras.places.map(item => item.id === entry.id ? place : item);
    for (const stop of itinerary.stops) if (stop.place.id === entry.id) stop.place = place;
    renderDay();
  }));
}

function showStorageError(message = "") {
  status(workspaceStatus, message, Boolean(message));
  status(byId("popup-storage-status"), message, Boolean(message));
}

// Keep the latest version of the trip at the top of browser history.
function persistTrip() {
  if (!trip) return false;
  try {
    const saved = readSavedTrips();
    const id = itinerary.savedId ?? (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`);
    const selections = itinerary.stops.map(stop => ({ ...stop, place: placeForStorage(stop.place) }));
    const details = {
      ...tripExtras,
      places: tripExtras.places.map(placeForStorage),
      // JSON can store the notes as an object, so turn the Map into one first.
      placeNotes: Object.fromEntries(tripExtras.placeNotes),
    };
    const entry = { id, trip, selections, itineraryReady: itinerary.ready, details, savedAt: Date.now() };
    localStorage.setItem(storageKey, JSON.stringify([entry, ...saved.filter(item => item.id !== id)]));
    itinerary.savedId = id;
  } catch {
    tripNeedsSave = true;
    showStorageError("Could not save this trip. Check your browser’s site storage settings.");
    return false;
  }
  tripNeedsSave = false;
  showStorageError();
  if (currentView === "saved") renderSavedTrips();
  return true;
}

// Restore the saved stops and rebuild the shortlist used by the map and editor.
async function openTrip(entry) {
  if (entry.id === itinerary.savedId) {
    showView("results");
    if (itinerary.ready) openItinerary();
    return;
  }
  if (!(await permitTripChange())) return;
  let saved;
  try {
    saved = readSavedTrips().find(item => item.id === entry.id);
  } catch {
    status(savedStatus, "Could not load the saved trip.", true);
    return;
  }
  if (!saved) {
    renderSavedTrips();
    status(savedStatus, "This saved trip is no longer available.", true);
    return;
  }
  resetPlaces();
  resetWeather();
  trip = saved.trip;
  activeDay = saved.selections.map(stop => stop.day).sort()[0] ?? trip.arrival;
  itinerary = {
    ...createItinerary(), stops: saved.selections.map(stop => ({ ...stop, place: restorePlace(stop.place) })),
    ready: saved.itineraryReady ?? Boolean(saved.selections.length), savedId: saved.id,
  };
  // Older saves can have places in the itinerary without a separate shortlist entry.
  const savedPlaces = (saved.details?.places ?? []).map(restorePlace);
  const plannedPlaces = itinerary.stops.map(stop => stop.place);
  const places = new Map([...savedPlaces, ...plannedPlaces].map(place => [place.id, place]));
  resetTripTools({ ...saved.details, places: [...places.values()] });
  setTripTool("places");
  fillForm(trip);
  describeResults();
  showView("results");
  if (itinerary.ready) openItinerary();
  loadWeather();
  void restoreGooglePlaces(itinerary);
}

function deleteTrip(entry) {
  if (!window.confirm(`Delete the saved trip to ${tripDestinationLabel(entry.trip)}?`)) return;
  try {
    const remaining = readSavedTrips().filter(item => item.id !== entry.id);
    localStorage.setItem(storageKey, JSON.stringify(remaining));
    if (itinerary.savedId === entry.id) {
      itinerary.savedId = null;
      tripNeedsSave = false;
      preparingPlan = null;
      showStorageError();
      renderDay();
    }
    renderSavedTrips();
    status(savedStatus, "Saved trip deleted.");
  } catch {
    status(savedStatus, "Could not delete the trip. Check your browser’s site storage settings.", true);
  }
}

function renderSavedTrips() {
  const list = byId("saved-list");
  list.replaceChildren();
  status(savedStatus);
  try {
    const saved = readSavedTrips();
    byId("saved-empty").hidden = Boolean(saved.length);
    for (const entry of saved) {
      const destinations = tripDestinationLabel(entry.trip);
      const row = element("article", "saved-trip");
      const open = button("", () => openTrip(entry));
      open.className = "saved-trip-open";
      open.setAttribute("aria-label", `Open trip to ${destinations}, ${tripLabel(entry.trip)}`);
      const marker = element("span", "choice-icon");
      marker.append(icon("pin"));
      const description = element("span", "saved-trip-copy");
      description.append(element("strong", "", destinations));
      description.append(element("span", "saved-trip-dates", tripLabel(entry.trip)));
      const picked = entry.details?.places?.length || 0;
      const summary = !entry.selections.length && picked ? countLabel(picked, "selected place") : countLabel(entry.selections.length, "stop");
      description.append(element("span", "saved-trip-meta", summary));
      open.append(marker, description, icon("chevron-right"));
      const remove = button("", () => deleteTrip(entry));
      remove.className = "button button-quiet icon-button saved-delete";
      remove.title = "Delete trip";
      remove.setAttribute("aria-label", `Delete trip to ${destinations}`);
      remove.append(icon("close"));
      row.append(open, remove);
      list.append(row);
    }
  } catch {
    byId("saved-empty").hidden = true;
    status(savedStatus, "Could not load saved trips.", true);
  }
}

function bindTripHistory() {
  savedButton.addEventListener("click", () => {
    if (currentView === "saved") return;
    savedReturnView = currentView;
    showView("saved");
  });
  plannerNav.addEventListener("click", () => {
    if (currentView === "saved") showView(savedReturnView);
    else if (currentView === "results") byId("edit-trip").click();
  });

  window.addEventListener("storage", event => {
    if (event.key === storageKey || event.key === null) renderSavedTrips();
  });
}
