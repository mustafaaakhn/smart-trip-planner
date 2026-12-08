import { photoFileName, photoItemId } from "./photos.mjs";
import parseWebUrl from "../js/web-url.js";

export const placeCategories = {
  nature: ["leisure.park", "natural.protected_area", "natural.mountain", "natural.water.geyser", "national_park", "tourism.attraction.viewpoint"],
  museum: ["entertainment.museum"],
  culture: ["heritage", "tourism.sights", "tourism.attraction", "entertainment.culture"],
};

const placesPageSize = 40;
const placesRadius = 10_000;

export class ServiceError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Turn upstream failures into messages the trip server can return.
async function request(url, provider, signal, fetchUpstream) {
  const timeout = AbortSignal.timeout(12_000);
  try {
    const response = await fetchUpstream(url, { signal: AbortSignal.any([signal, timeout]), redirect: "error" });
    if (response.status === 429) {
      throw new ServiceError(429, `${provider} reached its request limit. Try again in a moment.`);
    }
    if (!response.ok) {
      throw new ServiceError(502, `${provider} could not respond. Try again in a moment.`);
    }
    return await response.json();
  } catch (error) {
    if (signal.aborted || error instanceof ServiceError) throw error;
    if (timeout.aborted) {
      throw new ServiceError(504, `${provider} took too long to respond. Try again.`);
    }
    throw new ServiceError(502, `Could not reach ${provider} or read its response. Try again.`);
  }
}

export async function searchCities(query, key, signal, fetchUpstream) {
  const url = new URL("https://api.openweathermap.org/geo/1.0/direct");
  url.search = new URLSearchParams({ q: query, limit: 5, appid: key });
  const payload = await request(url, "OpenWeather", signal, fetchUpstream);
  if (!Array.isArray(payload)) throw new ServiceError(502, "Could not read city results from OpenWeather.");

  return relevantCities(query, payload.map(item => cityResult(item, item?.local_names?.en || item?.name, item?.country)));
}

// Allow a country suffix, such as "Riga, LV", to narrow the lookup.
export async function autocompleteCities(query, key, signal, fetchUpstream) {
  const countryQuery = query.match(/^(.+),\s*([a-z]{2})$/i);
  const params = {
    text: countryQuery ? countryQuery[1].trim() : query, lang: "en", limit: 12, bias: "countrycode:none", apiKey: key,
  };
  if (countryQuery) params.filter = `countrycode:${countryQuery[2].toLowerCase()}`;

  async function findCandidates(type) {
    const features = await geocode("autocomplete", { ...params, type }, signal, fetchUpstream);
    return features.map(feature => {
      const item = feature?.properties;
      if (item?.result_type !== "city") return null;
      return cityResult(item, item.name || item.city, item.country_code?.toUpperCase());
    }).filter(Boolean);
  }

  const localityMatches = await findCandidates("locality");
  const candidates = localityMatches.length ? localityMatches : await findCandidates("city");
  return relevantCities(query, candidates);
}

function cityResult(item, name, country) {
  if (typeof name !== "string" || !name.trim() || !Number.isFinite(item.lat) || !Number.isFinite(item.lon)
    || Math.abs(item.lat) > 90 || Math.abs(item.lon) > 180) return null;
  const { lat, lon } = item;
  const city = { id: `${lat},${lon}`, name: name.trim(), country: country || "", region: item.state || "", lat, lon };
  return { city, confidence: item.rank?.confidence };
}

// Keep useful name completions and disambiguate names shared by different regions.
function relevantCities(query, cities) {
  const prefix = searchText(query.split(",", 1)[0]);
  const candidates = cities.filter(Boolean).map(({ city, confidence }) => {
    const name = searchText(city.name);
    const shortName = name.replace(/^(?:greater |city of )/, "");
    return { city, confidence, shortName, names: [name, shortName] };
  });
  const matches = candidates.filter(({ names }) => names.some(name => name.startsWith(prefix)));
  const exact = matches.filter(({ names }) => names.includes(prefix));
  const completions = matches.filter(({ names }) => names.some(name => name.startsWith(prefix) && name.length <= prefix.length + 2));
  let selected = matches.length ? matches : candidates;
  if (exact.length) selected = exact;
  else if (prefix.length >= 4 && completions.length) selected = completions;

  // The provider's first result may match a translated version of the query.
  const [leading] = candidates;
  const ranked = leading && (matches.includes(leading) || leading.confidence >= .8)
    ? [leading, ...selected] : selected;
  const unique = new Map();
  for (const { city, shortName } of ranked) {
    const key = JSON.stringify([shortName, searchText(city.region), city.country]);
    if (!unique.has(key)) unique.set(key, city);
  }
  return [...unique.values()].slice(0, 5);
}

// Collect a daily forecast the planner can match against the travel dates.
export async function forecastWeather({ lat, lon }, key, signal, fetchUpstream) {
  const url = new URL("https://api.openweathermap.org/data/2.5/forecast");
  url.search = new URLSearchParams({ lat, lon, units: "metric", appid: key });
  const payload = await request(url, "OpenWeather", signal, fetchUpstream);
  const timezone = payload?.city?.timezone;
  if (!Number.isInteger(timezone) || !Array.isArray(payload?.list)) {
    throw new ServiceError(502, "Could not read the OpenWeather forecast.");
  }

  const days = new Map();
  for (const entry of payload.list) {
    if (!Number.isFinite(entry?.dt)) continue;
    // Group daytime forecasts by the destination's date using its UTC offset.
    const local = new Date((entry.dt + timezone) * 1000);
    const hour = local.getUTCHours();
    if (!Number.isFinite(hour) || hour < 9 || hour >= 21) continue;
    const day = local.toISOString().slice(0, 10);
    if (!days.has(day)) days.set(day, []);
    days.get(day).push(entry);
  }

  return [...days.entries()].sort(([first], [second]) => first.localeCompare(second))
    .map(([day, entries]) => ({ day, ...summarizeWeather(entries) }));
}

function summarizeWeather(entries) {
  const codes = entries.flatMap(entry => (Array.isArray(entry.weather) ? entry.weather : []))
    .map(condition => condition?.id).filter(Number.isInteger);
  const probabilities = entries.map(entry => entry.pop).filter(value => Number.isFinite(value) && value >= 0 && value <= 1);
  const precipitation = probabilities.length ? Math.max(...probabilities) : null;
  const temperatures = entries.map(entry => entry.main?.temp).filter(Number.isFinite);
  let condition = "mixed";
  if (precipitation >= .45 || codes.some(code => code >= 200 && code < 700)) {
    condition = "wet";
  } else if (codes.filter(code => code === 803 || code === 804).length > codes.length / 2) {
    condition = "cloudy";
  } else if (codes.filter(code => code >= 800 && code <= 802).length > codes.length / 2) {
    condition = codes.every(code => code === 800) ? "clear" : "partly-cloudy";
  }
  return {
    condition,
    low: temperatures.length ? Math.round(Math.min(...temperatures)) : null,
    high: temperatures.length ? Math.round(Math.max(...temperatures)) : null,
    precipitation: precipitation === null ? null : Math.round(precipitation * 100),
  };
}

export async function searchPlaces(city, selectedInterests, offset, key, signal, fetchUpstream, name) {
  const activeInterests = selectedInterests.length ? selectedInterests : Object.keys(placeCategories);
  const location = `${city.lon},${city.lat}`;
  const categories = activeInterests.flatMap(interest => placeCategories[interest]);
  const features = await fetchPlaces(categories, location, placesPageSize, offset, key, signal, fetchUpstream, name);
  const places = features.map(normalizePlace)
    .filter(place => place?.touristScore && place.matches.some(match => activeInterests.includes(match)))
    .sort((first, second) => second.touristScore - first.touristScore);
  // Advance by the provider's page size even if local filters removed some results.
  const nextOffset = features.length === placesPageSize ? offset + placesPageSize : null;
  if (name && !places.length && nextOffset === null && offset === 0) {
    return { places: await findNamedLocations(name, location, selectedInterests, key, signal, fetchUpstream), nextOffset };
  }
  return { places, nextOffset };
}

async function fetchPlaces(categories, location, limit, offset, key, signal, fetchUpstream, name) {
  const url = new URL("https://api.geoapify.com/v2/places");
  url.search = new URLSearchParams({
    categories: categories.join(","),
    conditions: "named,access",
    filter: `circle:${location},${placesRadius}`,
    bias: `proximity:${location}`,
    limit,
    offset,
    lang: "en",
    apiKey: key,
  });
  if (name) url.searchParams.set("name", name);

  const payload = await request(url, "Geoapify", signal, fetchUpstream);
  if (!Array.isArray(payload?.features)) throw new ServiceError(502, "Could not read place results from Geoapify.");
  return payload.features;
}

async function findNamedLocations(name, location, interests, key, signal, fetchUpstream) {
  const params = {
    text: name,
    lang: "en",
    type: "amenity",
    limit: 5,
    filter: `circle:${location},${placesRadius}`,
    bias: `proximity:${location}`,
    apiKey: key,
  };
  if (!interests.length) {
    const exact = await geocode("search", params, signal, fetchUpstream);
    const matches = namedPlaces(exact.filter(feature => feature?.properties?.rank?.match_type === "full_match"
      && feature.properties.rank.confidence >= .8), interests);
    if (matches.length) return matches;
  }
  const prefix = searchText(name);
  if (!prefix) return [];
  const suggestions = await geocode("autocomplete", { ...params, limit: 10 }, signal, fetchUpstream);
  return namedPlaces(suggestions.filter(feature => typeof feature?.properties?.name === "string"
    && ` ${searchText(feature.properties.name)}`.includes(` ${prefix}`)), interests);
}

async function geocode(endpoint, params, signal, fetchUpstream) {
  const url = new URL(`https://api.geoapify.com/v1/geocode/${endpoint}`);
  url.search = new URLSearchParams(params);
  const payload = await request(url, "Geoapify", signal, fetchUpstream);
  if (!Array.isArray(payload?.features)) throw new ServiceError(502, "Could not read search results from Geoapify.");
  return payload.features;
}

function searchText(name) {
  return name.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replaceAll("ı", "i")
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function namedPlaces(features, interests) {
  const places = features.filter(feature => feature?.properties?.result_type === "amenity")
    .map(normalizePlace)
    .filter(place => place && place.lat !== null && place.lon !== null
      && (place.touristScore || (!place.matches.length && isNamedLandmark(place.name))))
    .map(place => place.matches.length ? place : { ...place, matches: ["culture"] })
    .filter(place => !interests.length || place.matches.some(match => interests.includes(match)));
  return [...new Map(places.map(place => [place.id, place])).values()];
}

function isNamedLandmark(name) {
  return /\b(?:tower|cathedral|basilica|castle|palace|fortress|monument|botanical garden|national park)\b/i.test(name);
}

function touristScore(categories, raw, namedReference, bbox) {
  const inCategory = key => categories.some(category => category === key || category.startsWith(`${key}.`));
  const historic = Boolean(raw?.historic && !["no", "memorial"].includes(raw.historic))
    || Boolean(raw?.heritage && raw.heritage !== "no");
  const tourism = inCategory("tourism") || ["attraction", "viewpoint", "theme_park"].includes(raw?.tourism);
  if (raw?.memorial === "plaque" && !namedReference && !historic) return 0;
  if (inCategory("leisure.park")) {
    const [west, south, east, north] = Array.isArray(bbox) ? bbox : [];
    // Use the area of the bounding box as a rough size for the park.
    let widePark = false;
    if ([west, south, east, north].every(Number.isFinite)) {
      const areaInSquareMeters = (east - west) * (north - south) * 111_200 ** 2 * Math.cos(south * Math.PI / 180);
      widePark = areaInSquareMeters >= 50_000;
    }
    const specialPark = inCategory("leisure.park.nature_reserve") || raw?.["garden:type"] === "botanical"
      || /(?:botanical|arboretum|historic)/i.test(raw?.name ?? "");
    return specialPark || historic || tourism || widePark || raw?.wikipedia ? 60 + 20 * Number(namedReference) : 0;
  }
  if (inCategory("national_park") || inCategory("natural.protected_area") || inCategory("heritage.unesco")) return 95;
  if (inCategory("entertainment.museum")) return 90 + 5 * Number(namedReference);
  if (historic || inCategory("tourism.sights") || inCategory("heritage")) return 65 + 20 * Number(namedReference);
  if (tourism || inCategory("natural") || inCategory("entertainment.culture")) return 60 + 15 * Number(namedReference);
  return 0;
}

// Flatten Geoapify features into fields shared with the itinerary and map.
function normalizePlace(feature) {
  const properties = feature?.properties;
  if (!properties?.place_id || typeof properties.name !== "string" || !properties.name.trim()) return null;
  const categories = Array.isArray(properties.categories)
    ? properties.categories.filter(category => typeof category === "string")
    : (typeof properties.category === "string" ? [properties.category] : []);
  const conditions = Array.isArray(properties.conditions) ? properties.conditions : [];
  const matches = Object.keys(placeCategories).filter(interest => placeCategories[interest].some(
    category => categories.some(value => value === category || value.startsWith(`${category}.`)),
  ));
  const raw = properties.datasource?.raw;
  const website = parseWebUrl(properties.website)
    ?? parseWebUrl(properties.contact?.website)
    ?? parseWebUrl(raw?.website);
  const address = properties.formatted || [properties.address_line2, properties.city].filter(Boolean).join(", ");
  const free = raw?.fee === "no" || [...categories, ...conditions].includes("no_fee.no");
  const hours = properties.opening_hours || raw?.opening_hours;
  const imageFile = photoFileName(raw?.wikimedia_commons?.startsWith?.("File:") ? raw.wikimedia_commons : "");
  const wikidata = photoItemId(raw?.wikidata || properties.wikidata);
  const namedReference = Boolean(wikidata || raw?.wikipedia);
  const [pointLon, pointLat] = feature.geometry?.type === "Point" && Array.isArray(feature.geometry.coordinates)
    ? feature.geometry.coordinates : [];
  const lat = Number.isFinite(properties.lat) ? properties.lat : pointLat;
  const lon = Number.isFinite(properties.lon) ? properties.lon : pointLon;

  return {
    id: properties.place_id,
    name: properties.name.trim(),
    address,
    matches,
    lat: Number.isFinite(lat) && Math.abs(lat) <= 90 ? lat : null,
    lon: Number.isFinite(lon) && Math.abs(lon) <= 180 ? lon : null,
    environment: placeEnvironment(raw, categories),
    free,
    website: website?.href ?? "",
    hours: typeof hours === "string" ? hours : "",
    imageFile,
    wikidata,
    touristScore: touristScore(categories, raw, namedReference, feature.bbox ?? properties.bbox),
  };
}

function placeEnvironment(raw, categories) {
  if (raw?.outdoor === "yes" || raw?.indoor === "no" || raw?.museum === "open_air") return "outdoor";
  if (raw?.indoor === "yes" || raw?.outdoor === "no") return "indoor";
  if (categories.some(category => placeCategories.nature.some(
    group => category === group || category.startsWith(`${group}.`),
  ))) return "outdoor";
  if (categories.some(category => ["entertainment.museum", "entertainment.culture.gallery", "entertainment.culture.theatre"]
    .some(group => category === group || category.startsWith(`${group}.`)))) return "indoor";
  return null;
}
