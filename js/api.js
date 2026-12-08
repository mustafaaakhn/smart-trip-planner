"use strict";

const interestLabels = { nature: "Nature", museum: "Museums", culture: "History and culture" };
class TripApiError extends Error {}

async function callApi(path, params, signal, { timeout = 15_000, ...options } = {}) {
  if (location.protocol === "file:") {
    throw new TripApiError("Run npm start and open the local app to use live search.");
  }

  const url = params ? `${path}?${new URLSearchParams(params)}` : path;
  const deadline = AbortSignal.timeout(timeout);
  let response;
  try {
    // A new search can cancel the request before the deadline.
    const requestSignal = signal ? AbortSignal.any([signal, deadline]) : deadline;
    response = await fetch(url, { ...options, signal: requestSignal });
  } catch (error) {
    if (signal?.aborted) throw error;
    if (error.name === "TimeoutError") {
      throw new TripApiError("The server took too long to respond. Try again.");
    }
    throw new TripApiError("Could not reach the trip planner server. Check your connection and try again.");
  }

  let data;
  try {
    data = await response.json();
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new TripApiError("Could not read the server response. Try again.");
  }
  if (!response.ok) {
    throw new TripApiError(typeof data?.error === "string" ? data.error : "Could not complete the search. Try again.");
  }
  return data;
}

function searchCities(query, signal) {
  return callApi("/api/cities", { q: query }, signal);
}

function getWeather(city, signal) {
  return callApi("/api/weather", { lat: city.lat, lon: city.lon }, signal);
}

// Use the original request for a single city and send each range for a longer trip.
function generateItinerary({ city, arrival, departure, people, budget, interests, destinations }, signal) {
  const location = ({ lat, lon }) => ({ lat, lon });
  const dates = destinations?.length > 1
    ? { destinations: destinations.map(entry => ({ ...entry, city: location(entry.city) })) }
    : { city: location(city), arrival, departure };
  return callApi("/api/itinerary", null, signal, {
    timeout: 30_000,
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...dates, people, budget, interests }),
  });
}

function searchPlaces(city, interests, offset, signal, name = "") {
  return callApi("/api/places", {
    lat: city.lat, lon: city.lon, interests: interests.join(","), offset, name,
  }, signal);
}

function getPlacePhoto(params) {
  return callApi("/api/place-photo", params);
}

function apiErrorMessage(error) {
  return error instanceof TripApiError ? error.message : "Something went wrong. Try again.";
}
