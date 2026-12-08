export const dayMilliseconds = 86_400_000;
export const stopsPerDay = 3;

export function distanceSquared(first, second) {
  // A degree of longitude covers less ground farther from the equator.
  const east = (first.lon - second.lon) * Math.cos(first.lat * Math.PI / 180);
  return (first.lat - second.lat) ** 2 + east ** 2;
}

// Give the scheduled dates room for an even share of the available stops.
export function planDays(arrivalTime, tripDays, stopCount, forecast) {
  const scheduledDays = Math.min(tripDays, stopCount);
  const stopsEachDay = Math.floor(stopCount / scheduledDays);
  const extraStops = stopCount % scheduledDays;
  const weatherByDay = new Map(forecast?.map(day => [day.day, day]));
  const days = [];
  for (let index = 0; index < scheduledDays; index += 1) {
    // Spread the stops across the trip when there are more dates than stops.
    const offset = scheduledDays > 1 ? Math.round(index * (tripDays - 1) / (scheduledDays - 1)) : 0;
    const date = new Date(arrivalTime + offset * dayMilliseconds).toISOString().slice(0, 10);
    const capacity = stopsEachDay + (index < extraStops ? 1 : 0);
    days.push({ date, capacity, weather: weatherByDay.get(date) ?? null });
  }
  return days;
}

// Suggest indoor stops in rain, heavy cloud, or extreme temperatures.
function weatherPreference(weather) {
  if (!weather) return null;
  const { condition, high } = weather;
  const extremeTemperature = Number.isFinite(high) && (high >= 34 || high <= 0);
  if (condition === "wet" || condition === "cloudy" || extremeTemperature) return "indoor";
  return ["clear", "partly-cloudy"].includes(condition) ? "outdoor" : null;
}

// Assign places once per visit, then return them in date order.
export function scheduleStops(days, places, lowBudget) {
  const remaining = new Set(places);
  const byDay = new Map(days.map(({ date }) => [date, []]));
  // Give indoor days first choice, then outdoor days, then days without a preference.
  const weatherOrder = { indoor: 0, outdoor: 1 };
  const daysByPreference = days.map(day => ({ ...day, preference: weatherPreference(day.weather) }))
    .sort((first, second) => (weatherOrder[first.preference] ?? 2) - (weatherOrder[second.preference] ?? 2));
  // Give every scheduled day a stop before assigning another to the same day.
  for (let round = 0; round < stopsPerDay; round += 1) {
    for (const { date, capacity, preference } of daysByPreference) {
      if (round >= capacity) continue;
      const scheduled = byDay.get(date);
      const previous = scheduled.at(-1);
      let bestPlace;
      let bestScore = Infinity;
      for (const [index, place] of places.entries()) {
        if (!remaining.has(place)) continue;
        let weatherCost = 0;
        if (preference && place.environment !== preference) weatherCost = place.environment ? 3 : 1.4;
        const distanceCost = previous ? Math.min(Math.sqrt(distanceSquared(previous, place)) * 130, 1) : 0;
        const freeBonus = lowBudget && place.free ? .8 : 0;
        // Earlier recommendations get a lower cost, and free places get a bonus on tight budgets.
        const rankCost = index / places.length;
        const score = weatherCost + distanceCost + rankCost - freeBonus;
        if (score >= bestScore) continue;
        bestScore = score;
        bestPlace = place;
      }
      scheduled.push(bestPlace);
      remaining.delete(bestPlace);
    }
  }
  return days.flatMap(({ date }) => byDay.get(date).map(place => ({ day: date, place })));
}
