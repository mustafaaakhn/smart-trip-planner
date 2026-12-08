"use strict";

const byId = id => document.getElementById(id);
const form = byId("trip-form");
const basicsStatus = byId("basics-status");
const preferencesStatus = byId("preferences-status");
const peopleInput = byId("people");
const budgetInput = byId("budget");
const automaticPlanInput = byId("automatic-plan");
const createTripButton = byId("create-trip");
const placeStatus = byId("places-status");
const planStatus = byId("plan-status");
const planFeedback = byId("plan-feedback");
const undoButton = byId("undo-stop");
const dayStrip = byId("day-strip");
const plannerNav = byId("open-planner");
const savedStatus = byId("saved-status");
const dayButton = byId("active-day");
const moreButton = byId("more-places");
const previousPlaces = byId("previous-places");
const placeFilter = byId("place-filter");
const placeSearch = byId("place-search");
const tripToolButtons = [...document.querySelectorAll("[data-trip-tool]")];
const workspaceNav = document.querySelector(".workspace-nav");
const workspaceFlow = document.querySelector(".workspace-flow");
const desktopWorkspace = matchMedia("(width > 58rem)");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const workspaceSections = new Map([
  ["places", byId("explore-workspace")],
  ["budget", byId("budget-panel")],
  ["notes", byId("notes-panel")],
]);
const workspaceStatus = byId("workspace-status");
const tripMap = globalThis.createTripMap(byId("trip-map"), byId("map-feedback"), {
  onSelect: selectMapPlace,
  onHover: hoverMapPlace,
  onDismiss: closeMapPlace,
  onPoiSelect: selectGoogleMapPlace,
});
const changeDialog = byId("change-dialog");
const shortlistDialog = byId("shortlist-dialog");
const exploreHome = byId("explore-workspace");
const exploreSection = exploreHome.querySelector(".explore");
const popupExplore = byId("popup-explore");
const interestInputs = [...form.querySelectorAll("[name=interest]")];
const resultsView = byId("trip-results");
const savedView = byId("saved-trips");
const savedButton = byId("open-saved");

const storageKey = "smart-trip-planner.trips.v1";
const budgetCurrency = "EUR";
const dayMilliseconds = 86_400_000;
const locale = "en-GB";
const countryNames = new Intl.DisplayNames([locale], { type: "region" });
const shortDateFormat = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" });
const dayStripFormat = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" });

let currentStep = "basics";
let currentView = "wizard";
let savedReturnView = "wizard";
let tripTool = "places";
let mapTool = "places";
let tripExtras = createTripExtras();
let tripNeedsSave = false;
let trip = null;
let activeDay = "";
let itinerary = createItinerary();

function element(tag, className = "", text = "") {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  svg.setAttribute("class", "icon");
  svg.setAttribute("aria-hidden", "true");
  use.setAttribute("href", `#i-${name}`);
  svg.append(use);
  return svg;
}

function status(node, message = "", error = false) {
  node.hidden = !message;
  node.textContent = message;
  node.toggleAttribute("data-error", error);
}

function button(label, onClick) {
  const node = element("button", "button button-outline", label);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}

function externalLink(label, url) {
  const node = element("a", "place-link");
  node.setAttribute("aria-label", label);
  node.title = label;
  node.href = url;
  node.target = "_blank";
  node.rel = "noopener noreferrer";
  return node;
}

function dayStamp(day) {
  // UTC keeps date-only calculations consistent across daylight saving changes.
  return Date.parse(`${day}T00:00:00Z`);
}

function dayDifference(from, to) {
  return Math.round((dayStamp(to) - dayStamp(from)) / dayMilliseconds);
}

function shiftedDay(day, amount) {
  return new Date(dayStamp(day) + amount * dayMilliseconds).toISOString().split("T")[0];
}

function countryLabel(city) {
  return /^[A-Z]{2}$/.test(city.country) ? countryNames.of(city.country) : city.country;
}

function cityLocation(city) {
  const region = city.region === city.name ? "" : city.region;
  return [region, countryLabel(city)].filter(Boolean).join(", ");
}

function cityLabel(city) {
  return [city.name, cityLocation(city)].filter(Boolean).join(", ");
}

function tripLabel(details) {
  const arrival = shortDateFormat.format(dayStamp(details.arrival));
  const departure = shortDateFormat.format(dayStamp(details.departure));
  return details.arrival === details.departure ? arrival : `${arrival} – ${departure}`;
}

function countLabel(count, singular, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`;
}

function money(amount, currency) {
  return new Intl.NumberFormat(locale, { style: "currency", currency }).format(amount);
}

// Swap between the setup, trip workspace and history on the same page.
function showView(view) {
  if (view !== "wizard") cancelItineraryRequest();
  if (view !== "results") shortlistDialog.close();
  currentView = view;
  form.hidden = view !== "wizard";
  resultsView.hidden = view !== "results";
  savedView.hidden = view !== "saved";

  if (view === "saved") {
    plannerNav.removeAttribute("aria-current");
    savedButton.setAttribute("aria-current", "page");
    document.title = "Smart Trip Planner";
    byId("saved-title").focus();
    renderSavedTrips();
    return;
  }

  plannerNav.setAttribute("aria-current", "page");
  savedButton.removeAttribute("aria-current");
  if (view === "wizard") {
    document.title = "Smart Trip Planner";
    byId(`${currentStep}-title`).focus();
    return;
  }

  document.title = `${tripHeading()} | Smart Trip Planner`;
  byId("results-title").focus();
  for (const id of ["budget-title", "notes-title"]) setSectionExpanded(byId(id).querySelector(".section-toggle"), false);
  placeSearch.value = placeSearchState().query;
  showTripRecords();
  renderDayStrip();
  announceSelection();
  ensureDiscovery();
  renderDay();
  scrollToWorkspace(tripTool, true);
}

function tripHeading() {
  return `Trip to ${trip.destinations?.length > 1 ? tripDestinationLabel() : trip.city.name}`;
}

function describeResults() {
  byId("results-title").textContent = tripHeading();
  status(byId("results-location"), trip.destinations?.length > 1 ? "" : cityLocation(trip.city));
  byId("results-dates").textContent = tripLabel(trip);
  byId("results-people").textContent = countLabel(trip.people, "traveller");
  renderDestinationSelector();
}

// Keep existing stops only when every destination and its dates still match.
function sameTrip(first, second) {
  const before = tripDestinations(first);
  const after = tripDestinations(second);
  return before.length === after.length && before.every((destination, index) => {
    const other = after[index];
    return destination.city.id === other.city.id && destination.arrival === other.arrival
      && destination.departure === other.departure;
  });
}

function createItinerary() {
  return { stops: [], ready: false, savedId: null, undo: null };
}

function createTripExtras(details = {}) {
  return {
    notes: typeof details.notes === "string" ? details.notes : "",
    places: Array.isArray(details.places) ? details.places : [],
    expenses: Array.isArray(details.expenses) ? details.expenses : [],
    placeNotes: new Map(Object.entries(details.placeNotes ?? {}).filter(([, note]) => typeof note === "string")),
  };
}

function resetTripTools(details) {
  tripExtras = createTripExtras(details);
  tripNeedsSave = false;
  tripTool = "places";
  mapTool = "places";
  placeJustAdded = false;
  preparingPlan = null;
  editingPlaceNote = null;
  setSectionExpanded(exploreSection.querySelector(".section-toggle"), true);
  resetMapSelection();
  byId("map-scope").value = "day";
  byId("place-selection-status").textContent = "";
  showStorageError();
  resetTripRecords();
}

function permitTripChange() {
  if (!tripNeedsSave || persistTrip()) return Promise.resolve(true);
  // If saving still fails, let the user decide whether to discard the changes.
  changeDialog.returnValue = "cancel";
  return new Promise(resolve => {
    changeDialog.addEventListener("close", () => resolve(changeDialog.returnValue === "discard"), { once: true });
    changeDialog.showModal();
  });
}

bindTripSetup();
bindTripRecords();
bindTripWeather();
bindPlaceExplorer();
bindTripWorkspace();
bindMapControls();
bindItineraryEditor();
bindTripHistory();

byId("local-file-notice").hidden = location.protocol !== "file:";
renderSavedTrips();
