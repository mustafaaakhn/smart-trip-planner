import assert from "node:assert/strict";
import test from "node:test";
import { createAttractionLookup } from "../api/attractions.mjs";
import { autocompleteCities, searchPlaces } from "../api/providers.mjs";

function landmark(id, name, priority, latitude, longitude, description = "") {
  return { id: `wikidata-q${id}`, name, priority, latitude, longitude, description };
}

test("recommendations keep the tourism catalog’s rank and share one download across cities and filters", async () => {
  let downloads = 0;
  const recommend = createAttractionLookup(async url => {
    assert.equal(url, "https://checktheview.com/data");
    downloads += 1;
    return Response.json({ landmarks: [
      landmark(1, "Garden of Mirrors", 9, 40, 25, "botanical garden in the old town"),
      landmark(2, "Clock Tower", 2, 40.03, 25),
      landmark(2, "Tower duplicate", 19, 40.03, 25),
      landmark(3, "Paintings Collection", 6, 40, 25, "art museum in the gardens"),
      landmark(4, "Mountain Temple", 1, 35, 135),
      landmark(5, "Airport", 1, 40, 25, "international airport in the region"),
      landmark(6, "Remote Lookout", 1, 40.3, 25),
      { ...landmark(7, "Unranked report", 1, 40, 25), id: "user-submission" },
    ] });
  });
  const [first, second, museums] = await Promise.all([
    recommend({ lat: 40, lon: 25 }, []),
    recommend({ lat: 35, lon: 135 }, []),
    recommend({ lat: 40, lon: 25 }, ["museum"]),
  ]);
  assert.deepEqual(first.places.map(place => place.name), ["Clock Tower", "Paintings Collection", "Garden of Mirrors"]);
  assert.deepEqual(second.places.map(place => place.name), ["Mountain Temple"]);
  assert.deepEqual(museums.places.map(place => place.name), ["Paintings Collection"]);
  assert.deepEqual(await recommend({ lat: 0, lon: 0 }, []), { places: [], nextOffset: null });
  assert.equal(downloads, 1);
});

test("an unavailable tourism catalog can be retried without substituting map results", async () => {
  let requests = 0;
  const recommend = createAttractionLookup(async () => {
    requests += 1;
    return requests === 1 ? new Response(null, { status: 429 })
      : Response.json({ landmarks: [landmark(1, "Castle", 1, 40, 25)] });
  });
  const city = { lat: 40, lon: 25 };
  await assert.rejects(recommend(city, []), { status: 429 });
  assert.deepEqual((await recommend(city, [])).places.map(place => place.name), ["Castle"]);
});

test("explicit place-name search still finds a smaller museum on request", async () => {
  const city = { lat: 40, lon: 25 };
  const name = "Press Museum";
  const fetchUpstream = async url => {
    assert.equal(url.hostname, "api.geoapify.com");
    assert.equal(url.searchParams.get("name"), name);
    return Response.json({ features: [{ properties: {
      name, place_id: "provider-place", lat: 40, lon: 25, categories: ["entertainment.museum"],
    } }] });
  };
  const results = await searchPlaces(city, [], 0, "test", new AbortController().signal, fetchUpstream, name);
  assert.deepEqual(results.places.map(place => place.name), [name]);
});

test("place websites use the first valid HTTP or HTTPS address", async () => {
  const features = [
    { website: "https://museum.example", contact: { website: "https://unused.example" } },
    { website: "not a URL", contact: { website: "http://gallery.example" } },
    { website: "mailto:info@example.org", datasource: { raw: { website: "https://archive.example" } } },
    { website: "/tickets", contact: { website: "ftp://files.example" } },
  ].map((properties, index) => ({ properties: {
    name: `Museum ${index}`, place_id: `test-${index}`, lat: 40, lon: 25, categories: ["entertainment.museum"],
    ...properties,
  } }));

  const { places } = await searchPlaces({ lat: 40, lon: 25 }, ["museum"], 0, "test",
    new AbortController().signal, async () => Response.json({ features }));

  assert.deepEqual(places.map(place => place.website), [
    "https://museum.example/", "http://gallery.example/", "https://archive.example/", "",
  ]);
});

test("city autocomplete suggests Istanbul from an incomplete name and honours the country code", async () => {
  const results = await autocompleteCities("İstanbu, TR", "test", new AbortController().signal, async url => {
    assert.equal(url.pathname, "/v1/geocode/autocomplete");
    assert.equal(url.searchParams.get("text"), "İstanbu");
    assert.equal(url.searchParams.get("type"), "locality");
    assert.equal(url.searchParams.get("filter"), "countrycode:tr");
    return Response.json({ features: [
      { properties: { name: "İstanbullu Mahallesi", result_type: "suburb", lat: 41, lon: 29 } },
      { properties: { name: "Istanbul", result_type: "city", country_code: "tr", lat: 41, lon: 29 } },
      { properties: { name: "İstanbul", result_type: "city", country_code: "tr", lat: 40.999, lon: 29 } },
      { properties: { name: "İstanbuldere", result_type: "city", country_code: "tr", lat: 40.67, lon: 30.24 } },
    ] });
  });
  assert.deepEqual(results.map(({ name, country }) => [name, country]), [["Istanbul", "TR"]]);
});

test("keeps the leading city when a different city exactly matches the prefix", async () => {
  const cases = [
    ["istan", ["Istanbul", "Istán", "Istanbuldere"]],
    ["nago", ["Nagoya", "Nago", "Nagorino"]],
  ];
  for (const [query, names] of cases) {
    const features = names.map((name, index) => ({
      properties: { name, result_type: "city", lat: 40 + index, lon: 25 },
    }));
    const results = await autocompleteCities(query, "test", new AbortController().signal,
      async () => Response.json({ features }));
    assert.deepEqual(results.map(({ name }) => name), names.slice(0, 2));
  }
});

test("keeps a strong translated suggestion when other city names start with the query", async () => {
  const features = [
    { name: "Munich", result_type: "city", country_code: "de", lat: 48.13, lon: 11.58, rank: { confidence: 1 } },
    { name: "Müncheberg", result_type: "city", country_code: "de", lat: 52.5, lon: 14.13 },
    { name: "Munich", result_type: "county", country_code: "de", lat: 48.15, lon: 11.68 },
  ].map(properties => ({ properties }));
  const results = await autocompleteCities("Münch", "test", new AbortController().signal,
    async () => Response.json({ features }));
  assert.deepEqual(results.map(({ name }) => name), ["Munich", "Müncheberg"]);
  assert.equal(Object.hasOwn(results[0], "confidence"), false);
});

test("disambiguates different cities with the same exact name by their region", async () => {
  const features = [
    { name: "Paris", result_type: "city", country_code: "fr", state: "Île-de-France", lat: 48.85, lon: 2.35 },
    { name: "Paris", result_type: "city", country_code: "us", state: "Texas", lat: 33.66, lon: -95.55 },
    { name: "Parisville", result_type: "city", country_code: "us", state: "Michigan", lat: 43.8, lon: -82.7 },
  ].map(properties => ({ properties }));
  const results = await autocompleteCities("Paris", "test", new AbortController().signal,
    async () => Response.json({ features }));
  assert.deepEqual(results.map(({ region }) => region), ["Île-de-France", "Texas"]);
});

test("matches metropolitan names and combines local administrative variants", async () => {
  const features = [
    { name: "Greater London", result_type: "city", country_code: "gb", state: "England", lat: 51.5, lon: -0.12 },
    { name: "City of London", result_type: "city", country_code: "gb", state: "England", lat: 51.51, lon: -0.09 },
    { name: "London", result_type: "city", country_code: "ca", state: "Ontario", lat: 42.98, lon: -81.23 },
  ].map(properties => ({ properties }));
  const results = await autocompleteCities("London", "test", new AbortController().signal,
    async () => Response.json({ features }));
  assert.deepEqual(results.map(({ name, country }) => [name, country]), [["Greater London", "GB"], ["London", "CA"]]);
});

test("place autocomplete returns nearby name completions within the active category", async () => {
  const results = await searchPlaces({ lat: 41, lon: 29 }, ["museum"], 0, "test", new AbortController().signal, async url => {
    if (url.pathname === "/v2/places") return Response.json({ features: [] });
    assert.equal(url.pathname, "/v1/geocode/autocomplete");
    assert.equal(url.searchParams.get("text"), "Galata");
    assert.match(url.searchParams.get("filter"), /^circle:29,41,/);
    return Response.json({ features: [
      { properties: { place_id: "tower", name: "Galata Tower", result_type: "amenity", lat: 41, lon: 29 } },
      { properties: { place_id: "museum", name: "Galata Mevlevi Museum", result_type: "amenity", category: "entertainment.museum", lat: 41, lon: 29 } },
      { properties: { place_id: "unrelated", name: "Unrelated Museum", result_type: "amenity", category: "entertainment.museum", lat: 41, lon: 29 } },
    ] });
  }, "Galata");
  assert.deepEqual(results.places.map(place => place.name), ["Galata Mevlevi Museum"]);
  assert.equal(results.nextOffset, null);
});
