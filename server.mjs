import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ServiceError, autocompleteCities, forecastWeather, placeCategories, searchCities, searchPlaces } from "./api/providers.mjs";
import { findPlacePhoto, photoFileName, photoItemId } from "./api/photos.mjs";
import { createAttractionLookup } from "./api/attractions.mjs";
import { buildTripPlan, readPlanDetails } from "./api/planner.mjs";

// Only serve the public files listed here.
const staticFiles = new Map([
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/index.html", ["index.html", "text/html; charset=utf-8"]],
  ["/favicon.svg", ["favicon.svg", "image/svg+xml"]],
  ["/css/style.css", ["css/style.css", "text/css; charset=utf-8"]],
  ["/js/app.js", ["js/app.js", "text/javascript; charset=utf-8"]],
  ["/js/calendar.js", ["js/calendar.js", "text/javascript; charset=utf-8"]],
  ["/js/trip-destinations.js", ["js/trip-destinations.js", "text/javascript; charset=utf-8"]],
  ["/js/web-url.js", ["js/web-url.js", "text/javascript; charset=utf-8"]],
  ["/js/api.js", ["js/api.js", "text/javascript; charset=utf-8"]],
  ["/js/map.js", ["js/map.js", "text/javascript; charset=utf-8"]],
  ["/js/budget-notes.js", ["js/budget-notes.js", "text/javascript; charset=utf-8"]],
  ["/js/form.js", ["js/form.js", "text/javascript; charset=utf-8"]],
  ["/js/weather.js", ["js/weather.js", "text/javascript; charset=utf-8"]],
  ["/js/places.js", ["js/places.js", "text/javascript; charset=utf-8"]],
  ["/js/workspace.js", ["js/workspace.js", "text/javascript; charset=utf-8"]],
  ["/js/map-ui.js", ["js/map-ui.js", "text/javascript; charset=utf-8"]],
  ["/js/plan.js", ["js/plan.js", "text/javascript; charset=utf-8"]],
  ["/js/saved.js", ["js/saved.js", "text/javascript; charset=utf-8"]],
  ["/vendor/leaflet.js", ["node_modules/leaflet/dist/leaflet.js", "text/javascript; charset=utf-8"]],
  ["/vendor/leaflet.css", ["node_modules/leaflet/dist/leaflet.css", "text/css; charset=utf-8"]],
  ["/vendor/leaflet-license.txt", ["node_modules/leaflet/LICENSE", "text/plain; charset=utf-8"]],
]);

const cacheDuration = 3 * 60_000;
const cacheLimit = 100;
const quotaWindow = 60_000;
const quotaLimit = 45;

function sendJson(response, status, value) {
  response.setHeader("Cache-Control", "no-store");
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(value));
}

function readCitySearch(params) {
  const query = params.get("q")?.trim();
  if (!query || query.length < 2 || query.length > 120) {
    throw new ServiceError(400, "Enter a city name between 2 and 120 characters.");
  }
  return query;
}

function readCoordinate(params, name, limit) {
  const raw = params.get(name)?.trim();
  const coordinate = Number(raw);
  if (!raw || !Number.isFinite(coordinate) || Math.abs(coordinate) > limit) {
    throw new ServiceError(400, "The city coordinates are invalid.");
  }
  return coordinate;
}

function readLocation(params) {
  return { lat: readCoordinate(params, "lat", 90), lon: readCoordinate(params, "lon", 180) };
}

function readPlaceSearch(params) {
  const location = readLocation(params);
  const rawInterests = params.get("interests");
  const interests = rawInterests ? [...new Set(rawInterests.split(","))].sort() : [];
  if (interests.some(interest => !Object.hasOwn(placeCategories, interest))) {
    throw new ServiceError(400, "Invalid interest category.");
  }
  const rawOffset = params.get("offset") ?? "0";
  const name = params.get("name")?.trim() ?? "";
  const offset = Number(rawOffset);
  if (!/^\d+$/.test(rawOffset) || !Number.isSafeInteger(offset)) {
    throw new ServiceError(400, "Invalid results page.");
  }
  if (name.length > 120) throw new ServiceError(400, "Enter a place name of 120 characters or fewer.");
  return { ...location, interests, offset, name };
}

// Limit the streamed JSON before handing trip details to the planner.
async function readPlanRequest(request) {
  const type = request.headers["content-type"]?.split(";", 1)[0].trim().toLowerCase();
  if (type !== "application/json") throw new ServiceError(415, "Send the trip preferences as JSON.");
  const chunks = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > 4096) {
      request.resume();
      throw new ServiceError(413, "The trip preferences are too large.");
    }
    chunks.push(chunk);
  }
  try {
    return readPlanDetails(JSON.parse(Buffer.concat(chunks).toString("utf8")));
  } catch (error) {
    if (error instanceof ServiceError) throw error;
    throw new ServiceError(400, "Could not read the trip preferences.");
  }
}

// Keep recent provider responses and enforce a per-provider request limit.
function createProviderLookup(key, unavailableMessage) {
  const cache = new Map();
  let windowStart = Date.now();
  let requests = 0;

  return async function lookup(query, fetchResults) {
    if (!key) throw new ServiceError(503, unavailableMessage);

    const now = Date.now();
    const previous = cache.get(query);
    if (previous && previous.expires > now) return previous.value;
    if (previous) cache.delete(query);

    // Cached results do not count toward the provider request limit.
    if (now - windowStart >= quotaWindow) {
      requests = 0;
      windowStart = now;
    }
    if (requests >= quotaLimit) {
      throw new ServiceError(429, "The search limit was reached. Try again in a minute.");
    }
    requests += 1;

    const value = await fetchResults(key);
    if (cache.size >= cacheLimit) cache.delete(cache.keys().next().value);
    cache.set(query, { value, expires: Date.now() + cacheDuration });
    return value;
  };
}

export function createTripServer({
  openWeatherKey = process.env.OPENWEATHER_API_KEY?.trim(),
  geoapifyKey = process.env.GEOAPIFY_API_KEY?.trim(),
  googleMapsBrowserKey = process.env.GOOGLE_MAPS_BROWSER_KEY?.trim(),
  googleMapsMapId = process.env.GOOGLE_MAPS_MAP_ID?.trim(),
  fetchUpstream = fetch,
} = {}) {
  const lookupOpenWeather = createProviderLookup(openWeatherKey, "OpenWeather is currently unavailable.");
  const lookupGeoapify = createProviderLookup(geoapifyKey, "Geoapify search is currently unavailable.");
  const lookupPhotos = createProviderLookup(true, "Place photography is currently unavailable.");
  const recommendAttractions = createAttractionLookup(fetchUpstream);
  const photoSources = "https://upload.wikimedia.org https://thumb.wikimedia.org https://*.staticflickr.com";
  const getForecast = (location, signal) => lookupOpenWeather(`weather:${location.lat},${location.lon}`,
    key => forecastWeather(location, key, signal, fetchUpstream));

  return createServer(async (request, response) => {
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Content-Security-Policy", `default-src 'self'; img-src 'self' data: https://tile.openstreetmap.org ${photoSources}; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`);
    const controller = new AbortController();
    // Stop upstream work if the browser disconnects before the response is sent.
    response.once("close", () => {
      if (!response.writableEnded) controller.abort();
    });

    try {
      const url = new URL(request.url, "http://localhost");
      const isApi = url.pathname.startsWith("/api/");
      let methods = isApi ? ["GET"] : ["GET", "HEAD"];
      if (url.pathname === "/api/itinerary") methods = ["POST"];
      if (!methods.includes(request.method)) {
        response.setHeader("Allow", methods.join(", "));
        return sendJson(response, 405, { error: "Request method not supported." });
      }

      if (url.pathname === "/healthz") return sendJson(response, 200, { ok: true });

      if (url.pathname === "/api/map-config") {
        const google = googleMapsBrowserKey ? { key: googleMapsBrowserKey, mapId: googleMapsMapId || "DEMO_MAP_ID" } : null;
        return sendJson(response, 200, { google });
      }

      if (url.pathname === "/api/place-photo") {
        const { searchParams } = url;
        const item = photoItemId(searchParams.get("item"));
        const file = photoFileName(searchParams.get("file"));
        const name = (searchParams.get("name") ?? "").trim();
        const city = (searchParams.get("city") ?? "").trim();
        const source = searchParams.get("source") ?? "";
        const location = name ? readLocation(searchParams) : {};
        if (name.length > 120 || city.length > 120 || (!item && !file && !name)
          || (source && (source !== "flickr" || !name || !city))) {
          throw new ServiceError(400, "Enter a valid place for a photo lookup.");
        }
        const options = { item, file, name, city, source, ...location };
        let photo;
        try {
          photo = await lookupPhotos(JSON.stringify(options), () => findPlacePhoto(options, controller.signal, fetchUpstream));
        } catch {
          if (!controller.signal.aborted) return sendJson(response, 503, { error: "The place photo is currently unavailable." });
        }
        if (!controller.signal.aborted) return sendJson(response, 200, { photo });
        return;
      }

      if (url.pathname === "/api/cities") {
        const query = readCitySearch(url.searchParams);
        let cities = [];
        if (geoapifyKey) {
          try {
            cities = await lookupGeoapify(`cities:${query}`, key => autocompleteCities(query, key, controller.signal, fetchUpstream));
          } catch (error) {
            if (controller.signal.aborted) return;
            if (!openWeatherKey || !(error instanceof ServiceError)) throw error;
          }
        }
        // Fall back to OpenWeather if Geoapify cannot supply any cities.
        if (!cities.length && (openWeatherKey || !geoapifyKey)) {
          cities = await lookupOpenWeather(`cities:${query}`, key => searchCities(query, key, controller.signal, fetchUpstream));
        }
        if (!controller.signal.aborted) sendJson(response, 200, cities);
        return;
      }

      if (url.pathname === "/api/weather") {
        const location = readLocation(url.searchParams);
        const days = await getForecast(location, controller.signal);
        if (!controller.signal.aborted) sendJson(response, 200, days);
        return;
      }

      if (url.pathname === "/api/itinerary") {
        const trip = await readPlanRequest(request);
        const { interests } = trip;
        const { signal } = controller;
        // The planner supplies the city for each destination's lookups.
        const plan = await buildTripPlan(trip, {
          signal,
          getForecast: city => getForecast(city, signal),
          recommend: city => recommendAttractions(city, interests),
          findMore: geoapifyKey ? city => lookupGeoapify(JSON.stringify([city.lat, city.lon, interests, 0, ""]),
            key => searchPlaces(city, interests, 0, key, signal, fetchUpstream)) : undefined,
        });
        if (!signal.aborted) sendJson(response, 200, plan);
        return;
      }

      if (url.pathname === "/api/places") {
        const { lat, lon, interests, offset, name } = readPlaceSearch(url.searchParams);
        const city = { lat, lon };
        // Name searches use Geoapify. The ranked catalog fits in one API response.
        let results;
        if (name) {
          results = await lookupGeoapify(JSON.stringify([lat, lon, interests, offset, name]),
            key => searchPlaces(city, interests, offset, key, controller.signal, fetchUpstream, name));
        } else if (offset === 0) {
          results = await recommendAttractions(city, interests);
        } else {
          results = { places: [], nextOffset: null };
        }
        if (!controller.signal.aborted) sendJson(response, 200, results);
        return;
      }

      const asset = staticFiles.get(url.pathname);
      if (!asset) return sendJson(response, 404, { error: "Page not found." });

      const [filename, mimeType] = asset;
      const data = await readFile(new URL(filename, import.meta.url));
      if (filename === "index.html" && googleMapsBrowserKey) {
        // Google Maps needs extra origins and a fresh nonce for the page's scripts and styles.
        const nonce = randomBytes(18).toString("base64");
        const googleResources = "https://*.googleapis.com https://*.gstatic.com https://*.google.com";
        response.setHeader("Content-Security-Policy", [
          "default-src 'self'",
          `script-src 'nonce-${nonce}' 'strict-dynamic' 'unsafe-eval' 'self' https://maps.googleapis.com https://maps.gstatic.com`,
          `style-src 'self' 'nonce-${nonce}' https://fonts.googleapis.com`,
          `img-src 'self' data: https://tile.openstreetmap.org ${photoSources} ${googleResources} https://*.googleusercontent.com`,
          `connect-src 'self' ${googleResources} data: blob:`,
          "font-src 'self' https://fonts.gstatic.com",
          "frame-src https://*.google.com",
          "worker-src blob:",
          "object-src 'none'",
          "base-uri 'none'",
          "frame-ancestors 'none'",
          "form-action 'self'",
        ].join("; "));
        const html = data.toString("utf8")
          .replace("<!-- Google Maps style nonce -->", `<style nonce="${nonce}"></style>`)
          .replaceAll("<script defer ", `<script nonce="${nonce}" defer `);
        response.writeHead(200, { "Content-Type": mimeType, "Cache-Control": "no-store" });
        response.end(request.method === "HEAD" ? undefined : html);
        return;
      }
      response.writeHead(200, { "Content-Type": mimeType, "Cache-Control": "no-cache" });
      response.end(request.method === "HEAD" ? undefined : data);
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof ServiceError) return sendJson(response, error.status, { error: error.message });
      console.error("Could not process the trip request.");
      sendJson(response, 500, { error: "Could not complete the trip request. Try again." });
    }
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const host = process.env.RENDER === "true" ? "0.0.0.0" : "127.0.0.1";
  const port = Number(process.env.PORT || 3000);
  for (const name of ["OPENWEATHER_API_KEY", "GEOAPIFY_API_KEY"]) {
    if (!process.env[name]?.trim()) console.warn(`Missing environment variable ${name}.`);
  }
  createTripServer().listen(port, host, () => {
    console.log(`Smart Trip Planner is running at http://${host}:${port}.`);
  });
}
