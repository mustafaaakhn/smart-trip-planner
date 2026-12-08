import assert from "node:assert/strict";
import { ServerResponse } from "node:http";
import { Readable } from "node:stream";
import test from "node:test";
import { buildTripPlan, readPlanDetails } from "../api/planner.mjs";
import { createTripServer } from "../server.mjs";

const arrival = "2026-11-30";
const departure = "2026-12-01";
const firstCity = { lat: 56.95, lon: 24.1 };
const secondCity = { lat: 48.21, lon: 16.37 };
const nextArrival = "2026-12-04";
const destinations = [
  { city: firstCity, arrival, departure },
  { city: secondCity, arrival: nextArrival, departure: nextArrival },
];
const preferences = { people: 2, budget: null, interests: [] };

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

test("validates ordered destination dates and keeps gaps between visits", () => {
  const trip = readPlanDetails({ destinations, ...preferences, interests: ["museum", "museum", "culture"] });
  assert.deepEqual(trip, { destinations, ...preferences, interests: ["culture", "museum"] });
  assert.deepEqual(readPlanDetails({ ...destinations[0], ...preferences }), { ...destinations[0], ...preferences });

  const invalidDestinations = [
    null,
    [],
    { ...destinations[0] },
    [destinations[0], { ...destinations[1], arrival: departure }],
    [destinations[1], destinations[0]],
    [{ ...destinations[0], departure: "2026-11-29" }],
    [destinations[0], { ...destinations[1], arrival: "2026-11-31" }],
    [destinations[0], { ...destinations[1], city: { lat: 48.21, lon: -181 } }],
  ];
  for (const invalid of invalidDestinations) {
    assert.throws(() => readPlanDetails({ destinations: invalid, ...preferences }), { status: 400 });
  }
});

test("plans each destination using its own forecast and suggestions", async () => {
  const firstPlaces = [place("Museum", "indoor", 56.95), place("Park", "outdoor", 56.96)];
  const secondPlaces = [
    { ...place("Palace", "indoor", 48.21), lon: 16.37 },
    { ...place("Garden", "outdoor", 48.22), lon: 16.37 },
  ];
  const calls = { recommend: [], findMore: [], weather: [] };
  const firstForecast = [{ day: arrival, condition: "clear" }, { day: departure, condition: "wet" }];
  const plan = await buildTripPlan({ destinations, ...preferences }, {
    recommend: async city => {
      calls.recommend.push(city);
      return { places: (city === firstCity ? firstPlaces : secondPlaces).slice(0, 1) };
    },
    findMore: async city => {
      calls.findMore.push(city);
      return { places: (city === firstCity ? firstPlaces : secondPlaces).slice(1) };
    },
    getForecast: async city => {
      calls.weather.push(city);
      return city === firstCity
        ? [{ day: nextArrival, condition: "wet" }, firstForecast[1], firstForecast[0]]
        : [{ day: arrival, condition: "wet" }, { day: nextArrival, condition: "clear" }];
    },
    signal: new AbortController().signal,
  });

  for (const cities of Object.values(calls)) assert.deepEqual(cities, [firstCity, secondCity]);
  assert.deepEqual(plan.weather, [...firstForecast, { day: nextArrival, condition: "clear" }]);
  assert.deepEqual(plan.stops.map(({ day, place, destinationIndex }) => [day, place.name, destinationIndex]), [
    [arrival, "Park", 0], [departure, "Museum", 0],
    [nextArrival, "Garden", 1], [nextArrival, "Palace", 1],
  ]);
});

test("uses the overall per-person budget across the calendar span, including gaps", async () => {
  const plan = await buildTripPlan({ destinations, ...preferences, budget: 180 }, {
    recommend: async city => ({ places: [
      { ...city, id: "landmark", name: "Landmark" },
      { ...city, id: "garden", name: "Free garden", free: true },
    ] }),
    getForecast: async () => { throw new Error("Forecast unavailable"); },
    signal: new AbortController().signal,
  });

  assert.equal(plan.weather, null);
  for (const destinationIndex of [0, 1]) {
    assert.equal(plan.stops.find(stop => stop.destinationIndex === destinationIndex).place.name, "Free garden");
  }
});

test("retains available weather and identifies a destination whose forecast failed", async () => {
  const weather = [{ day: arrival, condition: "cloudy" }];
  const plan = await buildTripPlan({ destinations, ...preferences }, {
    recommend: async city => ({ places: [{ ...city, id: "landmark", name: "Landmark" }] }),
    getForecast: async city => {
      if (city === secondCity) throw new Error("Forecast unavailable");
      return weather;
    },
    signal: new AbortController().signal,
  });

  assert.deepEqual(plan.weather, weather);
  assert.deepEqual(plan.weatherFailures, [1]);
  assert.deepEqual(plan.stops.map(stop => stop.destinationIndex), [0, 1]);
});

test("identifies which destination has no matching places", async () => {
  await assert.rejects(buildTripPlan({ destinations, ...preferences }, {
    recommend: async city => ({
      places: city === firstCity ? [place("Museum", "indoor", 56.95)] : [],
    }),
    getForecast: async () => [],
    signal: new AbortController().signal,
  }), { status: 422, message: /destination 2/i });
});

test("POST /api/itinerary reads multi-city requests and still returns legacy single-city stops", async () => {
  const providerRequests = [];
  const server = createTripServer({
    openWeatherKey: null,
    geoapifyKey: null,
    googleMapsBrowserKey: null,
    googleMapsMapId: null,
    fetchUpstream: async input => {
      const url = new URL(input);
      providerRequests.push(url.hostname);
      assert.equal(url.hostname, "checktheview.com");
      return Response.json({ landmarks: [firstCity, secondCity].map(({ lat, lon }, index) => ({
        id: `wikidata-q${index + 1}`, name: `Museum ${index + 1}`, description: "museum",
        priority: index + 1, latitude: lat, longitude: lon,
      })) });
    },
  });
  // Exercise the HTTP handler without opening a network connection.
  const [handleRequest] = server.listeners("request");
  async function sendPlan(method, body) {
    const request = Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), {
      method, url: "/api/itinerary", headers: { "content-type": "application/json" },
    });
    const response = new ServerResponse(request);
    let json;
    response.end = value => { json = JSON.parse(value); };
    await handleRequest(request, response);
    return { status: response.statusCode, allow: response.getHeader("Allow"), json };
  }

  const getResponse = await sendPlan("GET");
  assert.equal(getResponse.status, 405);
  assert.equal(getResponse.allow, "POST");

  const invalid = await sendPlan("POST", { destinations: [...destinations].reverse(), ...preferences });
  assert.equal(invalid.status, 400);
  assert.deepEqual(providerRequests, []);

  const multiResponse = await sendPlan("POST", { destinations, ...preferences, interests: ["museum"] });
  const multiPlan = multiResponse.json;
  assert.equal(multiResponse.status, 200, multiPlan.error);
  assert.equal(multiPlan.weather, null);
  assert.deepEqual(multiPlan.weatherFailures, [0, 1]);
  assert.deepEqual(multiPlan.stops.map(({ day, place, destinationIndex }) => [day, place.name, destinationIndex]), [
    [arrival, "Museum 1", 0], [nextArrival, "Museum 2", 1],
  ]);

  const singleResponse = await sendPlan("POST", { ...destinations[0], ...preferences });
  const singlePlan = singleResponse.json;
  assert.equal(singleResponse.status, 200, singlePlan.error);
  assert.deepEqual(singlePlan.stops, [{ day: arrival, place: multiPlan.stops[0].place }]);
  assert.equal(singlePlan.weatherFailures, undefined);
  assert.deepEqual(providerRequests, ["checktheview.com"]);
});
