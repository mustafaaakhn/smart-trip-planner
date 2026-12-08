import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createContext, runInContext } from "node:vm";

const riga = { id: "riga", name: "Riga", lat: 56.95, lon: 24.11 };
const tallinn = { id: "tallinn", name: "Tallinn", lat: 59.44, lon: 24.75 };
const first = { city: riga, arrival: "2027-03-26", departure: "2027-03-27" };
const second = { city: tallinn, arrival: "2027-03-29", departure: "2027-03-30" };
const multi = { ...first, departure: second.departure, destinations: [first, second] };
const file = name => readFileSync(new URL(`../js/${name}.js`, import.meta.url), "utf8");
const ignore = () => {};
const json = value => JSON.parse(JSON.stringify(value));

function client(trip, overrides = {}) {
  const context = createContext({
    trip,
    dayDifference: (start, end) => (Date.parse(end) - Date.parse(start)) / 86_400_000,
    shiftedDay: (day, offset) => new Date(Date.parse(day) + offset * 86_400_000).toISOString().slice(0, 10),
    cityLabel: city => city.name,
    ...overrides,
  });
  runInContext(file("trip-destinations"), context);
  return context;
}

test("day navigation skips gaps and identifies the destination for each date", () => {
  const context = client(multi);
  assert.equal(context.tripDestinationIndex("2027-03-27"), 0);
  assert.equal(context.tripDestinationIndex("2027-03-28"), -1);
  assert.equal(context.tripDestinationIndex("2027-03-29"), 1);
  assert.equal(context.tripVisitDayCount(), 4);
  assert.equal(context.tripVisitDayAt(2), "2027-03-29");
  assert.equal(context.tripVisitDayIndex("2027-03-29"), 2);
  assert.equal(context.adjacentTripDay("2027-03-27", 1), "2027-03-29");
  assert.equal(context.adjacentTripDay("2027-03-29", -1), "2027-03-27");
  assert.equal(context.adjacentTripDay("2027-03-30", 1), null);
});

test("the same place can be picked separately for two visits to a city", () => {
  const repeat = { ...multi, destinations: [first, { ...second, city: riga }] };
  const context = client(repeat);
  const place = { id: "museum", name: "Museum", wikidata: "Q123" };
  const firstPlace = context.scopeTripPlace(place, 0);
  const secondPlace = context.scopeTripPlace(place, 1);
  assert.notEqual(firstPlace.id, secondPlace.id);
  assert.equal(secondPlace.destinationIndex, 1);
  context.tripExtras = { places: [firstPlace] };
  runInContext(file("places"), context);
  assert.equal(context.pickedPlace(secondPlace), undefined);
  assert.equal(client(first).scopeTripPlace(place, 0), place);
});

test("saved trips reopen with correct destinations, notes and expenses", async () => {
  for (const trip of [first, multi]) {
    let stored = "[]";
    let restored;
    const park = { id: "park", name: "Park", lat: 56.95, lon: 24.11, matches: ["nature"] };
    const museum = { id: "museum", name: "Museum", lat: 59.44, lon: 24.75, matches: ["museum"] };
    const context = client(trip, {
      storageKey: "trips",
      localStorage: { getItem: () => stored, setItem: (key, value) => { stored = value; } },
      itinerary: { savedId: "trip-1", ready: true, stops: [{ day: first.arrival, place: park }] },
      tripExtras: { places: [park], placeNotes: new Map([["park", "Bring water"]]), notes: "Tickets", expenses: [{ cents: 1200, currency: "EUR", name: "Train" }] },
      tripNeedsSave: true,
      currentView: "results",
      activeDay: first.arrival,
      permitTripChange: async () => true,
      status: ignore, byId: () => ({}), workspaceStatus: {}, resetPlaces: ignore, resetWeather: ignore,
      createItinerary: () => ({ stops: [], ready: false, savedId: null }),
      resetTripTools: extras => { restored = json(extras); },
      setTripTool: ignore, fillForm: ignore, describeResults: ignore, showView: ignore, openItinerary: ignore, loadWeather: ignore,
    });
    if (trip === multi) {
      const scoped = context.scopeTripPlace(museum, 1);
      context.itinerary.stops.push({ day: second.arrival, place: scoped, destinationIndex: 1 });
      context.tripExtras.places.push(scoped);
    }
    runInContext(file("saved"), context);
    assert.equal(context.persistTrip(), true);
    const [entry] = JSON.parse(stored);
    const originalStops = json(context.itinerary.stops);
    if (trip === first) delete entry.details.places;
    stored = JSON.stringify([entry]);
    context.itinerary.savedId = null;
    await context.openTrip(entry);
    assert.deepEqual(json(context.trip), trip);
    assert.deepEqual(json(context.itinerary.stops), originalStops);
    assert.equal(restored.places.length, trip === multi ? 2 : 1);
    assert.equal(restored.placeNotes.park, "Bring water");
    assert.equal(restored.notes, "Tickets");
    assert.deepEqual(restored.expenses, [{ cents: 1200, currency: "EUR", name: "Train" }]);
  }
});

test("all-days maps show only the selected destination and daily routes stay in that city", () => {
  const nodes = new Map();
  const byId = id => {
    if (!nodes.has(id)) nodes.set(id, { removeAttribute: key => delete nodes.get(id)[key] });
    return nodes.get(id);
  };
  let drawn;
  const context = client(multi, {
    activeDay: second.arrival, mapTool: "itinerary", resultsView: { hidden: false },
    byId, URL, URLSearchParams, dayNumber: () => 4, countLabel: count => `${count} places`,
    visiblePlaces: () => [],
    pickedPlace: () => null,
    hasCoordinates: place => Number.isFinite(place.lat) && Number.isFinite(place.lon),
    tripExtras: { places: [] },
    tripMap: { show: (city, points, picked, route) => { drawn = { city, points, route }; } },
  });
  const park = context.scopeTripPlace({ id: "park", name: "Park", lat: 56.95, lon: 24.11 }, 0);
  const museum = context.scopeTripPlace({ id: "museum", name: "Museum", lat: 59.44, lon: 24.75 }, 1);
  const tower = context.scopeTripPlace({ id: "tower", name: "Tower", lat: 59.45, lon: 24.75 }, 1);
  context.itinerary = { ready: true, stops: [
    { day: first.arrival, place: park, destinationIndex: 0 },
    { day: second.arrival, place: museum, destinationIndex: 1 },
    { day: second.arrival, place: tower, destinationIndex: 1 },
  ] };
  runInContext(file("map-ui"), context);
  context.renderMapPlace = ignore;
  context.updateMapHighlight = ignore;
  byId("map-scope").value = "trip";
  context.renderMap();
  assert.equal(drawn.city.name, "Tallinn");
  assert.deepEqual(json(drawn.points).map(point => point.place.name), ["Museum", "Tower"]);
  assert.equal(drawn.route.length, 0);
  assert.equal(byId("map-directions").hidden, true);
  byId("map-scope").value = "day";
  context.renderMap();
  assert.deepEqual(json(drawn.route).map(place => place.name), ["Museum", "Tower"]);
  assert.equal(byId("map-directions").href.searchParams.get("origin"), "59.44,24.75");
});

test("a Google pin lookup cannot become a place in a different destination", async () => {
  let resolvePin;
  const pending = new Promise(resolve => { resolvePin = resolve; });
  let opened;
  const context = client(multi, {
    activeDay: first.arrival,
    tripMap: { lookupGooglePlace: () => pending },
    visiblePlaces: () => [],
    pickedPlace: () => null,
    byId: () => ({ focus: ignore }),
  });
  runInContext(file("map-ui"), context);
  context.renderMapPlace = ignore;
  context.openMapPlace = place => { opened = place; };
  const lookup = context.selectGoogleMapPlace("museum");
  context.activeDay = second.arrival;
  resolvePin({ id: "google:museum", googlePlaceId: "museum", name: "Riga Museum" });
  await lookup;
  assert.equal(opened, undefined);
});

test("Google pins beyond the current city stay out of multi-city itineraries", () => {
  const localPin = { lat: 56.96, lon: 24.11, googlePlaceId: "riga-pin" };
  const otherCityPin = { lat: 59.44, lon: 24.75, googlePlaceId: "tallinn-pin" };
  const outsidePin = { lat: 48.8566, lon: 2.3522, googlePlaceId: "paris-pin" };
  const context = client(multi, { activeDay: first.arrival });
  runInContext(file("map-ui"), context);
  assert.equal(context.canAddMapPlace(localPin), true);
  assert.equal(context.canAddMapPlace(otherCityPin), false);
  assert.equal(context.canAddMapPlace(outsidePin), false);
  context.activeDay = second.arrival;
  assert.equal(context.canAddMapPlace(otherCityPin), true);
  const repeat = client({ ...multi, destinations: [first, { ...second, city: riga }] }, { activeDay: second.arrival });
  runInContext(file("map-ui"), repeat);
  assert.equal(repeat.canAddMapPlace(localPin), true);
  const legacy = client(first, { activeDay: first.arrival });
  runInContext(file("map-ui"), legacy);
  assert.equal(legacy.canAddMapPlace(otherCityPin), true);
});

test("automatic weather offers a retry only for the destination whose forecast failed", () => {
  const nodes = new Map();
  const byId = id => {
    if (!nodes.has(id)) nodes.set(id, { replaceChildren: ignore, dataset: {} });
    return nodes.get(id);
  };
  const context = client(multi, { activeDay: first.arrival, byId, icon: ignore, status: ignore });
  runInContext(file("weather"), context);
  context.applyPlanWeather({ weather: [{ day: first.arrival, condition: "clear" }], weatherFailures: [1] });
  context.renderWeather();
  assert.equal(byId("retry-weather").hidden, true);
  context.activeDay = second.arrival;
  context.renderWeather();
  assert.equal(byId("retry-weather").hidden, false);
  assert.equal(byId("weather-title").textContent, "Could not load the forecast");
});
