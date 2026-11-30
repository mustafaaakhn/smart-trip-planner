import assert from "node:assert/strict";
import test from "node:test";
import { buildTripPlan } from "../api/planner.mjs";

const arrival = "2026-11-30";
const departure = "2026-12-01";

function place(name, environment, lat, free = false) {
  return { id: name, name, environment, lat, lon: 24.1, free };
}

test("the planner balances days and assigns indoor and outdoor stops using the forecast", async () => {
  const places = [
    place("Museum", "indoor", 56.95),
    place("Park", "outdoor", 56.96),
    place("Gallery", "indoor", 56.951),
    place("Garden", "outdoor", 56.961),
    place("Exhibition", "indoor", 56.952),
    place("Promenade", "outdoor", 56.962),
  ];
  const trip = { arrival, departure, people: 1, budget: null };
  const providers = {
    recommend: async () => ({ places }),
    getForecast: async () => [
      { day: "2026-11-29", condition: "cloudy" },
      { day: arrival, condition: "clear" },
      { day: departure, condition: "wet" },
    ],
    signal: new AbortController().signal,
  };

  const plan = await buildTripPlan(trip, providers);
  assert.equal(plan.weather.length, 2);
  assert.deepEqual(plan.stops.filter(stop => stop.day === arrival).map(stop => stop.place.environment), Array(3).fill("outdoor"));
  assert.deepEqual(plan.stops.filter(stop => stop.day === departure).map(stop => stop.place.environment), Array(3).fill("indoor"));
  assert.equal(new Set(plan.stops.map(stop => stop.place.id)).size, 6);
  assert.deepEqual(await buildTripPlan(trip, providers), plan);
});

test("without a forecast, a low budget favours free places and proximity keeps the next stop nearby", async () => {
  const places = [
    place("Landmark", null, 56.95),
    place("Distant museum", "indoor", 56.99),
    place("Free garden", "outdoor", 56.951, true),
    place("Nearby gallery", "indoor", 56.952),
  ];
  const plan = await buildTripPlan({ arrival, departure: arrival, people: 2, budget: 20 }, {
    recommend: async () => ({ places }),
    getForecast: async () => { throw new Error("Forecast unavailable"); },
    signal: new AbortController().signal,
  });

  assert.equal(plan.weather, null);
  assert.deepEqual(plan.stops.map(stop => stop.place.name), ["Free garden", "Landmark", "Nearby gallery"]);
});

test("supplementary places are deduplicated and spread across the travel dates", async () => {
  const museum = place("Museum", "indoor", 56.95);
  const park = place("Park", "outdoor", 56.96);
  const plan = await buildTripPlan({ arrival, departure, people: 1, budget: null }, {
    recommend: async () => ({ places: [museum] }),
    findMore: async () => ({ places: [{ ...museum, id: "another-id" }, park] }),
    getForecast: async () => [],
    signal: new AbortController().signal,
  });

  assert.deepEqual(plan.stops, [{ day: arrival, place: museum }, { day: departure, place: park }]);
});
