import { ServiceError, placeCategories } from "./providers.mjs";
import { dayMilliseconds, distanceSquared, planDays, scheduleStops, stopsPerDay } from "./schedule.mjs";

// Accept the original single-city fields as well as an ordered list of visits.
export function readPlanDetails(body) {
  const { destinations, people, budget, interests } = body ?? {};
  const route = destinations === undefined
    ? readDestination(body)
    : { destinations: readDestinations(destinations) };
  if (!Number.isSafeInteger(people) || people < 1
    || (budget !== null && (!Number.isFinite(budget) || budget < 0 || !Number.isSafeInteger(Math.round(budget * 100))))
    || !Array.isArray(interests) || interests.length > Object.keys(placeCategories).length
    || interests.some(interest => typeof interest !== "string" || !Object.hasOwn(placeCategories, interest))) {
    throw new ServiceError(400, "Check your trip preferences and try again.");
  }
  return { ...route, people, budget, interests: [...new Set(interests)].sort() };
}

function readDestination(destination, index) {
  const { city, arrival, departure } = destination ?? {};
  const context = index === undefined ? "your itinerary" : `destination ${index + 1}`;
  if (!Number.isFinite(city?.lat) || Math.abs(city.lat) > 90
    || !Number.isFinite(city.lon) || Math.abs(city.lon) > 180) {
    throw new ServiceError(400, `Choose a valid city for ${context}.`);
  }
  if (!validDay(arrival) || !validDay(departure) || departure < arrival) {
    throw new ServiceError(400, `Choose valid travel dates for ${context}.`);
  }
  return { city: { lat: city.lat, lon: city.lon }, arrival, departure };
}

// Both travel dates belong to the visit. Days between visits can stay unplanned.
function readDestinations(destinations) {
  if (!Array.isArray(destinations) || !destinations.length) {
    throw new ServiceError(400, "Add at least one destination to your itinerary.");
  }
  const visits = destinations.map(readDestination);
  if (visits.some(({ arrival }, index) => index > 0 && arrival <= visits[index - 1].departure)) {
    throw new ServiceError(400, "Each destination must start after the previous destination ends.");
  }
  return visits;
}

function validDay(day) {
  if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const stamp = Date.parse(day);
  // A round trip catches dates that JavaScript rolls into the next month.
  return Number.isFinite(stamp) && new Date(stamp).toISOString().slice(0, 10) === day;
}

// A place listed by both providers should appear only once in the visit.
function distinctPlaces(places) {
  const result = [];
  for (const place of places) {
    if (!Number.isFinite(place.lat) || !Number.isFinite(place.lon)) continue;
    const duplicate = result.some(other => {
      if (other.id === place.id) return true;
      if (place.wikidata && other.wikidata) return place.wikidata === other.wikidata;
      // Different providers can give the same nearby place different IDs.
      return place.name.localeCompare(other.name, undefined, { sensitivity: "base" }) === 0
        && distanceSquared(place, other) < .00045 ** 2;
    });
    if (!duplicate) result.push(place);
  }
  return result;
}

function inclusiveDayCount(arrival, departure) {
  return (Date.parse(departure) - Date.parse(arrival)) / dayMilliseconds + 1;
}

// Plan each city with the same trip-wide budget and combine the results.
export async function buildTripPlan(trip, providers) {
  const { destinations, people, budget } = trip;
  const first = destinations?.[0] ?? trip;
  const last = destinations?.at(-1) ?? trip;
  // The trip budget covers the whole calendar span, including any days in transit.
  const tripDays = inclusiveDayCount(first.arrival, last.departure);
  const lowBudget = budget !== null && budget / people / tripDays < 25;
  if (!destinations) return buildDestinationPlan(trip, providers, lowBudget);

  // Work on visits independently. Promise.all keeps their submitted order in the result.
  const plans = await Promise.all(destinations.map(async (destination, index) => {
    try {
      return await buildDestinationPlan(destination, providers, lowBudget);
    } catch (error) {
      if (!(error instanceof ServiceError)) throw error;
      throw new ServiceError(error.status, `Could not plan destination ${index + 1}. ${error.message}`);
    }
  }));
  const stops = plans.flatMap(({ stops }, destinationIndex) => stops.map(stop => ({ ...stop, destinationIndex })));
  const weatherFailures = [];
  for (const [index, plan] of plans.entries()) {
    if (plan.weather === null) weatherFailures.push(index);
  }
  const weather = weatherFailures.length === plans.length ? null
    : plans.flatMap(plan => plan.weather ?? []).sort((firstDay, secondDay) => firstDay.day.localeCompare(secondDay.day));
  return { stops, weather, weatherFailures };
}

// Match places to the forecast and dates for a single visit.
async function buildDestinationPlan({ city, arrival, departure }, { recommend, findMore, getForecast, signal }, lowBudget) {
  const tripDays = inclusiveDayCount(arrival, departure);
  const target = stopsPerDay * tripDays;
  // Fetch the forecast and recommendations together so one service does not hold up the other.
  const [weather, recommended] = await Promise.all([
    getForecast(city)
      .then(days => days.filter(({ day }) => day >= arrival && day <= departure))
      .catch(() => null),
    recommend(city).catch(() => null),
  ]);
  signal.throwIfAborted();
  let places = distinctPlaces(recommended?.places ?? []);
  let extraResults;
  if (places.length < target && findMore) {
    extraResults = await findMore(city).catch(() => null);
    signal.throwIfAborted();
    if (extraResults) places = distinctPlaces([...places, ...extraResults.places]);
  }
  if (!places.length) {
    if (!recommended && !extraResults) {
      throw new ServiceError(503, "Place recommendations are unavailable. Try again or plan it yourself.");
    }
    throw new ServiceError(422, "No matching places were found. Change your interests or choose Plan it myself.");
  }
  const days = planDays(Date.parse(arrival), tripDays, Math.min(target, places.length), weather);
  return { stops: scheduleStops(days, places, lowBudget), weather };
}
