"use strict";

const placesPerPage = 3;
const categoryIcons = { nature: "leaf", museum: "museum", culture: "landmark" };
let placeFeeds = new Map();
let placeDiscovery;
let placeSearchTimer;
const photoRequests = new Map();

function resetPlaces() {
  clearTimeout(placeSearchTimer);
  for (const feed of placeFeeds.values()) feed.request?.abort();
  placeFeeds = new Map();
  placeDiscovery = null;
}

// Each destination keeps its own cached pages, filters and search results.
function feedFor(destinationIndex, interests, query = "") {
  const key = JSON.stringify([destinationIndex, [...interests].sort(), query]);
  if (!placeFeeds.has(key)) {
    const { city } = tripDestinations()[destinationIndex];
    placeFeeds.set(key, { destinationIndex, city, interests, query, places: [], nextOffset: 0, error: "" });
  }
  return placeFeeds.get(key);
}

function placeSearchState() {
  placeDiscovery ??= { filter: trip.interests.length ? "preferred" : "all", query: "", page: 0 };
  return placeDiscovery;
}

function searchFeed(view = placeSearchState()) {
  let interests = [];
  if (view.filter === "preferred") interests = trip.interests;
  else if (view.filter !== "all") interests = [view.filter];
  return feedFor(activeDestinationIndex(), interests, view.query);
}

function mixCategories(page) {
  const byCategory = new Map();
  for (const place of page) {
    const category = place.matches[0];
    if (!byCategory.has(category)) byCategory.set(category, []);
    byCategory.get(category).push(place);
  }
  const result = [];
  // Take one place from each category per round, keeping their order within each category.
  for (let index = 0; result.length < page.length; index += 1) {
    for (const places of byCategory.values()) {
      if (places[index]) result.push(places[index]);
    }
  }
  return result;
}

// Fetch one page and skip places that already appeared in this feed.
function loadPlaces(feed) {
  if (feed.request) return feed.pending;
  if (feed.nextOffset === null) return Promise.resolve(false);

  const request = new AbortController();
  feed.request = request;
  feed.error = "";
  feed.pending = (async () => {
    try {
      const page = await searchPlaces(feed.city, feed.interests, feed.nextOffset, request.signal, feed.query);
      if (request.signal.aborted) return false;
      const identity = place => place.wikidata || place.id;
      const seen = new Set(feed.places.map(identity));
      const newPlaces = [];
      for (const result of page.places) {
        const place = scopeTripPlace(result, feed.destinationIndex);
        const id = identity(place);
        if (seen.has(id)) continue;
        seen.add(id);
        newPlaces.push(place);
      }
      if (newPlaces.length) {
        // Keep the catalog's ranking and mix categories only in name search results.
        feed.places.push(...(feed.query ? mixCategories(newPlaces) : newPlaces));
        refreshSavedPlaceDetails(newPlaces);
      }
      feed.nextOffset = page.nextOffset;
      return true;
    } catch (error) {
      if (!request.signal.aborted) feed.error = apiErrorMessage(error);
      return false;
    } finally {
      feed.request = null;
      feed.pending = null;
      if (!request.signal.aborted) renderDiscovery();
    }
  })();
  renderDiscovery();
  return feed.pending;
}

function refreshSavedPlaceDetails(places) {
  // Fresh results fill in missing coordinates and photo IDs on older saved places.
  const locations = new Map(places.map(place => [place.id, place]));
  function withProviderDetails(place) {
    const location = locations.get(place.id);
    if (!location) return place;
    const { lat, lon, imageFile, wikidata } = location;
    if (!hasCoordinates(place)) return { ...place, lat, lon, imageFile, wikidata };
    if ((!place.imageFile && imageFile) || (!place.wikidata && wikidata)) {
      return { ...place, imageFile: place.imageFile || imageFile, wikidata: place.wikidata || wikidata };
    }
    return place;
  }
  for (const stop of itinerary.stops) stop.place = withProviderDetails(stop.place);
  tripExtras.places = tripExtras.places.map(withProviderDetails);
}

function ensureDiscovery() {
  if (placeSearchState().query.length === 1) return;
  const feed = searchFeed();
  if (!feed.places.length && feed.nextOffset === 0 && !feed.error) loadPlaces(feed);
}

function visiblePlaces(view = placeSearchState(), feed = searchFeed(view)) {
  return feed.places.slice(view.page * placesPerPage, (view.page + 1) * placesPerPage);
}

function showPlaceMessage(title, description = "") {
  const state = byId("recommendation-state");
  state.hidden = !title;
  state.querySelector("strong").textContent = title;
  const detail = state.querySelector("p");
  detail.textContent = description;
  detail.hidden = !description;
}

// Show the city control only when there is a choice to make.
function renderDestinationSelector() {
  const destinations = tripDestinations();
  byId("explore-destination-field").hidden = destinations.length < 2;
  const options = destinations.map((destination, index) => {
    const option = element("option", "", destinationLabel(destination, destinations));
    option.value = index;
    return option;
  });
  byId("explore-destination").replaceChildren(...options);
}

// Keep the cards and paging controls in sync with the current city and search.
function renderPlaces() {
  const list = byId("recommendation-list");
  const oldScroll = list.scrollLeft;
  list.replaceChildren();

  const view = placeSearchState();
  const feed = searchFeed(view);
  const visible = visiblePlaces(view, feed);
  byId("explore-destination").value = activeDestinationIndex();
  byId("preferred-filter").hidden = !trip.interests.length;
  for (const option of placeFilter.querySelectorAll("input")) option.checked = option.value === view.filter;
  byId("recommendation-heading").textContent = view.query ? "Search results" : "Recommended places";
  if (view.query.length === 1) showPlaceMessage("Enter at least two letters to search.");
  else if (visible.length) showPlaceMessage("");
  else if (feed.request) showPlaceMessage("Searching for places…");
  else if (feed.error) showPlaceMessage("Could not load places.");
  else if (feed.nextOffset === null) {
    showPlaceMessage(view.query ? "No places match your search." : "No places found in this category.",
      view.query ? "Try another name or category." : "Try another category.");
  }
  else if (feed.nextOffset > 0) showPlaceMessage("No places found on this page.", "Check the next page for more results.");
  else showPlaceMessage("");

  status(placeStatus, feed.error || (feed.request && visible.length ? "Loading more places…" : ""), Boolean(feed.error));
  byId("retry-places").hidden = !feed.error;

  for (const place of visible) list.append(recommendationCard(place));
  const resetScroll = list.dataset.page !== String(view.page) || list.dataset.query !== view.query
    || list.dataset.filter !== view.filter;
  list.scrollLeft = resetScroll ? 0 : oldScroll;
  list.dataset.page = view.page;
  list.dataset.query = view.query;
  list.dataset.filter = view.filter;

  const loadedPages = Math.ceil(feed.places.length / placesPerPage);
  const hasNext = view.page + 1 < loadedPages || feed.nextOffset !== null;
  byId("place-pages").hidden = !view.page && (!hasNext || (!visible.length && feed.nextOffset === 0));
  previousPlaces.disabled = view.page === 0;
  moreButton.disabled = !hasNext || Boolean(feed.request) || Boolean(feed.error);
  byId("place-page").textContent = visible.length
    ? `${view.page * placesPerPage + 1}–${view.page * placesPerPage + visible.length}${feed.nextOffset === null ? ` of ${feed.places.length}` : ""}`
    : `Page ${view.page + 1}`;
}

function hasCoordinates(place) {
  return Number.isFinite(place.lat) && Math.abs(place.lat) <= 90
    && Number.isFinite(place.lon) && Math.abs(place.lon) <= 180;
}

// Match provider IDs or nearby names within the same visit.
function samePlace(first, second) {
  if ((first.destinationIndex ?? 0) !== (second.destinationIndex ?? 0)) return false;
  if (first.id === second.id) return true;
  if (first.wikidata && second.wikidata) return first.wikidata === second.wikidata;
  return hasCoordinates(first) && hasCoordinates(second)
    && first.name.localeCompare(second.name, undefined, { sensitivity: "base" }) === 0
    && Math.hypot(first.lat - second.lat, (first.lon - second.lon) * Math.cos(first.lat * Math.PI / 180)) < .00045;
}

function pickedPlace(place) {
  return tripExtras.places.find(item => samePlace(item, place));
}

function googlePlaceUrl(id, query) {
  const mapUrl = new URL("https://www.google.com/maps/search/");
  mapUrl.search = new URLSearchParams({ api: "1", query });
  if (id) mapUrl.searchParams.set("query_place_id", id);
  return mapUrl;
}

function placeLinks(place) {
  const section = element("div", "place-links");
  const { city } = tripDestinations()[place.destinationIndex ?? 0];
  const query = hasCoordinates(place) ? `${place.lat},${place.lon}` : [place.name, place.address || city.name].join(", ");
  const mapUrl = googlePlaceUrl(place.googlePlaceId, query);
  const mapLink = externalLink("Google Maps", mapUrl);
  mapLink.append(icon("pin"));
  section.append(mapLink);
  const website = parseWebUrl(place.website);
  if (website) {
    const siteLink = externalLink("Official website", website);
    siteLink.append(icon("external"));
    section.append(siteLink);
  }
  return section;
}

function placeMarker(place) {
  const category = place.matches.find(match => Object.hasOwn(categoryIcons, match));
  const marker = element("span", category ? "place-marker category-marker" : "place-marker");
  marker.append(icon(category ? categoryIcons[category] : "pin"));
  return marker;
}

function placeCategory(place) {
  if (place.googlePlaceId) return [place.category, "Google Maps"].filter(Boolean).join(" · ");
  return place.matches.map(interest => interestLabels[interest]).filter(Boolean).join(", ") || "Place to visit";
}

function priceLabel(place) {
  if (!place.free) return "Check venue prices";
  const zero = money(0, budgetCurrency);
  return trip.people === 1 ? `Free · ${zero}` : `${zero} per person · ${zero} total`;
}

function placePhotoRequest(place) {
  if (place.googlePlaceId) return null;
  const params = {};
  if (place.imageFile) params.file = place.imageFile;
  if (place.wikidata) params.item = place.wikidata;
  if (hasCoordinates(place) && place.name.length <= 120) {
    Object.assign(params, { name: place.name, lat: place.lat, lon: place.lon });
    const { city } = tripDestinations()[place.destinationIndex ?? 0];
    if (city.name.length <= 120) params.city = city.name;
  }
  if (!Object.keys(params).length) return null;

  const key = JSON.stringify(params);
  // Cards, the shortlist and the map can all share the same photo request.
  if (!photoRequests.has(key)) {
    if (photoRequests.size >= 100) photoRequests.delete(photoRequests.keys().next().value);
    const entry = { params, photo: null };
    entry.pending = fetchPlacePhoto(params);
    photoRequests.set(key, entry);
  }
  return photoRequests.get(key);
}

function fetchPlacePhoto(params) {
  return getPlacePhoto(params).then(result => result.photo).catch(() => null);
}

function retryPlacePhoto(entry) {
  if (!entry.fallbackPending) {
    entry.pending = entry.fallbackPending = fetchPlacePhoto({ ...entry.params, source: "flickr" });
  }
  return entry.fallbackPending;
}

function placePhoto(place, { fallback = true, creditButton = true } = {}) {
  const figure = element("figure", "place-photo");
  const stage = element("div", "place-photo-stage");
  const marker = placeMarker(place);
  marker.setAttribute("aria-hidden", "true");
  stage.append(marker);
  figure.append(stage);
  figure.hidden = !fallback;
  const entry = placePhotoRequest(place);
  if (!entry) return figure;
  function showPhoto(photo) {
    if (!photo) return;
    const image = element("img");
    image.alt = "";
    image.decoding = "async";
    const creditText = [photo.author, photo.license].filter(Boolean).join(" · ");
    const source = externalLink(creditText, new URL(photo.source));
    source.title = creditText;
    let credit;
    if (creditButton) {
      credit = element("details", "place-photo-credit");
      const control = element("summary");
      control.setAttribute("aria-label", "Photo credit");
      control.title = "Photo credit";
      control.append(icon("info"));
      source.className = "photo-credit-content";
      source.textContent = creditText;
      credit.append(control, source);
    } else {
      source.className = "photo-source-thumbnail";
      source.setAttribute("aria-label", `Photo credit and source: ${creditText}`);
      source.append(image);
    }
    const showImage = () => {
      entry.photo = photo;
      stage.replaceChildren(creditButton ? image : source);
      if (credit) figure.append(credit);
      figure.hidden = false;
    };
    if (entry.photo?.image === photo.image) showImage();
    else image.addEventListener("load", showImage, { once: true });
    image.addEventListener("error", async () => {
      if (entry.photo?.image === photo.image) entry.photo = null;
      stage.replaceChildren(marker);
      credit?.remove();
      figure.hidden = !fallback;
      if (photo.provider !== "wikimedia" || !entry.params.name || !entry.params.city) {
        entry.pending = Promise.resolve(null);
        return;
      }
      const replacement = await retryPlacePhoto(entry);
      if (figure.isConnected) showPhoto(replacement);
    }, { once: true });
    image.src = photo.image;
  }
  if (entry.photo) showPhoto(entry.photo);
  else entry.pending.then(photo => {
    if (figure.isConnected) showPhoto(photo);
  });
  return figure;
}

function recommendationCard(place) {
  const card = element("article", "place-card");
  const detail = element("div", "place-card-detail");
  detail.append(element("p", "place-category", placeCategory(place)));
  const name = element("h3");
  name.append(linkPlaceToMap(card, place));
  detail.append(name);
  if (!hasCoordinates(place)) detail.append(element("p", "place-meta", priceLabel(place)), placeLinks(place));

  const selected = Boolean(pickedPlace(place));
  const add = button("", () => {
    selectListPlace(place);
    togglePickedPlace(place);
    byId("recommendation-list").querySelector(`[data-place-id="${CSS.escape(place.id)}"]`)?.focus({ preventScroll: true });
  });
  add.classList.add("add-place", "icon-button");
  add.dataset.placeId = place.id;
  add.setAttribute("aria-label", `Add ${place.name} to places to visit`);
  add.setAttribute("aria-pressed", String(selected));
  add.title = selected ? "Remove from places to visit" : "Add to places to visit";
  add.append(icon(selected ? "check" : "plus"));
  card.append(placePhoto(place), detail, add);
  return card;
}

function renderDiscovery() {
  if (resultsView.hidden) return;
  renderPlaces();
  renderMap();
}

function updatePlaceSearch() {
  clearTimeout(placeSearchTimer);
  if (!trip || resultsView.hidden) return;
  const view = placeSearchState();
  const query = placeSearch.value.trim();
  const filter = placeFilter.querySelector("input:checked").value;
  if (query === view.query && filter === view.filter) return;
  const previous = searchFeed(view);
  if (previous.query) previous.request?.abort();
  view.query = query;
  view.filter = filter;
  view.page = 0;
  ensureDiscovery();
  renderDiscovery();
}

function schedulePlaceSearch() {
  clearTimeout(placeSearchTimer);
  if (placeSearch.value.trim()) placeSearchTimer = setTimeout(updatePlaceSearch, 320);
  else updatePlaceSearch();
}

function bindPlaceExplorer() {
  byId("retry-places").addEventListener("click", () => loadPlaces(searchFeed()));
  byId("explore-destination").addEventListener("change", event => {
    const destination = tripDestinations()[Number(event.target.value)];
    if (!destination) return;
    mapTool = "places";
    updateDay(destination.arrival, { keepWorkspace: true });
  });

  placeSearch.addEventListener("input", event => {
    if (!event.isComposing) schedulePlaceSearch();
  });
  placeSearch.addEventListener("compositionend", schedulePlaceSearch);
  placeSearch.addEventListener("keydown", event => {
    if (event.key === "Enter" && !event.isComposing) updatePlaceSearch();
  });
  placeFilter.addEventListener("change", updatePlaceSearch);
  previousPlaces.addEventListener("click", () => {
    placeSearchState().page -= 1;
    renderDiscovery();
  });
  moreButton.addEventListener("click", async () => {
    const view = placeSearchState();
    const filter = view.filter;
    const query = view.query;
    const destinationIndex = activeDestinationIndex();
    const feed = searchFeed(view);
    const page = view.page + 1;
    const previousCount = feed.places.length;
    if (page * placesPerPage >= previousCount && !(await loadPlaces(feed))) return;
    if (activeDestinationIndex() !== destinationIndex || placeSearchState() !== view
      || view.filter !== filter || view.query !== query || view.page !== page - 1) return;
    if (page * placesPerPage < feed.places.length) view.page = page;
    renderDiscovery();
  });
}
