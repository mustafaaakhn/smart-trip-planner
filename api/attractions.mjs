import { photoItemId } from "./photos.mjs";
import { ServiceError } from "./providers.mjs";

const catalogUrl = "https://checktheview.com/data";
const catalogLifetime = 12 * 60 * 60_000;
const failedRefreshDelay = 60_000;
const radiusKm = 12;
const recommendationLimit = 24;

// Use the name and the short type description to match trip interests.
function attractionCategory(name, description) {
  const type = description.split(/\s+(?:in|near|at|of)\s+|[,.]/i, 1)[0];
  const label = `${name} ${type}`;
  if (/\b(?:museum|art gallery|museo|museu|musée|museu[mn])\b/i.test(label)) return "museum";
  if (/\b(?:theme|amusement|water|sculpture) park\b/i.test(label)) return "culture";
  return /\b(?:parks?|gardens?|nature reserves?|mountains?|waterfalls?|caves?|beaches?|lakes?)\b/i.test(label)
    ? "nature" : "culture";
}

// Keep ranked landmarks with valid coordinates and a Wikidata reference.
function normalizeAttraction(record) {
  const wikidata = typeof record?.id === "string" ? photoItemId(record.id.match(/^wikidata-(q\d+)$/i)?.[1]?.toUpperCase()) : "";
  const name = typeof record?.name === "string" ? record.name.trim() : "";
  const { latitude: lat, longitude: lon, priority } = record ?? {};
  if (!wikidata || !name || !Number.isSafeInteger(priority) || priority < 1
    || !Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lon) || Math.abs(lon) > 180) return null;

  const description = typeof record.description === "string" ? record.description : "";
  if (/^(?:(?:a|an|the) )?(?:international |commercial |regional )?(?:airport|railway station|bus station|hotel|hostel)\b/i.test(description.trim())) return null;
  const category = attractionCategory(name, description);
  return { priority, place: {
    id: `wikidata:${wikidata}`, name, lat, lon, wikidata,
    matches: [category], environment: category === "museum" ? "indoor" : category === "nature" ? "outdoor" : null,
  } };
}

// Screen the catalog by great-circle distance from the city center.
function isNearby({ lat, lon }, city) {
  const radians = Math.PI / 180;
  const north = Math.sin((lat - city.lat) * radians / 2);
  const east = Math.sin((lon - city.lon) * radians / 2);
  const arc = north ** 2 + Math.cos(lat * radians) * Math.cos(city.lat * radians) * east ** 2;
  return 12_742 * Math.asin(Math.sqrt(Math.min(arc, 1))) <= radiusKm;
}

async function fetchCatalog(fetchUpstream) {
  const signal = AbortSignal.timeout(10_000);
  try {
    const response = await fetchUpstream(catalogUrl, {
      headers: { Accept: "application/json", "User-Agent": "SmartTripPlanner/1.0" },
      signal, redirect: "error",
    });
    if (response.status === 429) throw new ServiceError(429, "The tourist attraction catalog is busy. Try again in a moment.");
    if (!response.ok) throw new Error("Catalog request failed");
    const data = await response.json();
    if (!Array.isArray(data?.landmarks) || !data.landmarks.length) throw new Error("Missing landmark records");
    const places = data.landmarks.map(normalizeAttraction).filter(Boolean)
      .sort((a, b) => a.priority - b.priority).map(entry => entry.place);
    if (!places.length) throw new Error("Missing ranked attractions");
    return places;
  } catch (error) {
    if (error instanceof ServiceError) throw error;
    if (signal.aborted) throw new ServiceError(504, "The tourist attraction catalog took too long. Try again.");
    throw new ServiceError(502, "Could not load the tourist attraction catalog. Try again.");
  }
}

// Share the catalog cache while filtering recommendations for each city.
export function createAttractionLookup(fetchUpstream) {
  let catalog;
  let pending;
  let refreshAfter = 0;

  async function getCatalog() {
    if (catalog && Date.now() < refreshAfter) return catalog;
    // City and category searches share the same catalog download.
    pending ??= fetchCatalog(fetchUpstream).then(places => {
      catalog = places;
      refreshAfter = Date.now() + catalogLifetime;
      return catalog;
    }).catch(error => {
      if (!catalog) throw error;
      // Keep using the last catalog if a refresh fails.
      refreshAfter = Date.now() + failedRefreshDelay;
      return catalog;
    }).finally(() => { pending = null; });
    return pending;
  }

  return async function recommendAttractions(city, interests) {
    const places = [];
    const seen = new Set();
    for (const place of await getCatalog()) {
      if ((interests.length && !interests.includes(place.matches[0])) || seen.has(place.id) || !isNearby(place, city)) continue;
      places.push(place);
      seen.add(place.id);
      if (places.length === recommendationLimit) break;
    }
    return { places, nextOffset: null };
  };
}
