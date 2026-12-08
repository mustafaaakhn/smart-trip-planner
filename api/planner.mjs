import { ServiceError, placeCategories } from "./providers.mjs";
import { dayMilliseconds, distanceSquared, planDays, scheduleStops, stopsPerDay } from "./schedule.mjs";

export function readPlanDetails(body) {
  const { city, arrival, departure, people, budget, interests } = body ?? {};
  if (!Number.isFinite(city?.lat) || Math.abs(city.lat) > 90
    || !Number.isFinite(city.lon) || Math.abs(city.lon) > 180) {
    throw new ServiceError(400, "Choose a valid city for your itinerary.");
  }
  if (!validDay(arrival) || !validDay(departure) || departure < arrival) {
    throw new ServiceError(400, "Choose valid travel dates for your itinerary.");
  }
  if (!Number.isSafeInteger(people) || people < 1
    || (budget !== null && (!Number.isFinite(budget) || budget < 0 || !Number.isSafeInteger(Math.round(budget * 100))))
    || !Array.isArray(interests) || interests.length > Object.keys(placeCategories).length
    || interests.some(interest => typeof interest !== "string" || !Object.hasOwn(placeCategories, interest))) {
    throw new ServiceError(400, "Check your trip preferences and try again.");
  }
  return { city: { lat: city.lat, lon: city.lon }, arrival, departure, people, budget,
    interests: [...new Set(interests)].sort() };
}

function validDay(day) {
  if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const stamp = Date.parse(day);
  // A round trip catches dates that JavaScript rolls into the next month.
  return Number.isFinite(stamp) && new Date(stamp).toISOString().slice(0, 10) === day;
}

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

export async function buildTripPlan(trip, { recommend, findMore, getForecast, signal }) {
  const arrivalTime = Date.parse(trip.arrival);
  const tripDays = (Date.parse(trip.departure) - arrivalTime) / dayMilliseconds + 1;
  const target = stopsPerDay * tripDays;
  // Fetch the forecast and recommendations together so one service does not hold up the other.
  const [weather, recommended] = await Promise.all([
    getForecast()
      .then(days => days.filter(({ day }) => day >= trip.arrival && day <= trip.departure))
      .catch(() => null),
    recommend().catch(() => null),
  ]);
  signal.throwIfAborted();
  let places = distinctPlaces(recommended?.places ?? []);
  let extraResults;
  if (places.length < target && findMore) {
    extraResults = await findMore().catch(() => null);
    signal.throwIfAborted();
    if (extraResults) places = distinctPlaces([...places, ...extraResults.places]);
  }
  if (!places.length) {
    if (!recommended && !extraResults) {
      throw new ServiceError(503, "Place recommendations are unavailable. Try again or plan it yourself.");
    }
    throw new ServiceError(422, "No matching places were found. Change your interests or choose Plan it myself.");
  }
  const days = planDays(arrivalTime, tripDays, Math.min(target, places.length), weather);
  const budgetPerPersonPerDay = trip.budget === null ? null : trip.budget / trip.people / tripDays;
  const lowBudget = budgetPerPersonPerDay !== null && budgetPerPersonPerDay < 25;
  return { stops: scheduleStops(days, places, lowBudget), weather };
}
