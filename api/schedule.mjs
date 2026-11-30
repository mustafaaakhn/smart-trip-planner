export const dayMilliseconds = 86_400_000;
export const stopsPerDay = 3;

export function distanceSquared(first, second) {
  const east = (first.lon - second.lon) * Math.cos(first.lat * Math.PI / 180);
  return (first.lat - second.lat) ** 2 + east ** 2;
}

export function planDays(arrivalTime, tripDays, stopCount, forecast) {
  const count = Math.min(tripDays, stopCount);
  const weatherByDay = new Map(forecast?.map(day => [day.day, day]));
  const days = [];
  for (let index = 0; index < count; index += 1) {
    const offset = count > 1 ? Math.round(index * (tripDays - 1) / (count - 1)) : 0;
    const date = new Date(arrivalTime + offset * dayMilliseconds).toISOString().slice(0, 10);
    const capacity = Math.floor(stopCount / count) + (index < stopCount % count ? 1 : 0);
    days.push({ date, capacity, weather: weatherByDay.get(date) ?? null });
  }
  return days;
}

function weatherPreference(weather) {
  if (!weather) return null;
  const { condition, high } = weather;
  if (condition === "wet" || condition === "cloudy" || (Number.isFinite(high) && (high >= 34 || high <= 0))) return "indoor";
  return ["clear", "partly-cloudy"].includes(condition) ? "outdoor" : null;
}

export function scheduleStops(days, places, lowBudget) {
  const remaining = new Set(places);
  const byDay = new Map(days.map(({ date }) => [date, []]));
  const priorities = { indoor: 0, outdoor: 1 };
  const ordered = days.map(day => ({ ...day, preference: weatherPreference(day.weather) }))
    .sort((a, b) => (priorities[a.preference] ?? 2) - (priorities[b.preference] ?? 2));
  // Give every scheduled day a stop before assigning another to the same day.
  for (let round = 0; round < stopsPerDay; round += 1) {
    for (const { date, capacity, preference } of ordered) {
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
        const score = weatherCost + distanceCost + index / places.length - freeBonus;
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
