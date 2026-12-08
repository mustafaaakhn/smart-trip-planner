"use strict";

// Older trips keep their original city and dates at the top level.
function tripDestinations(details = trip) {
  if (!details) return [];
  return details.destinations ?? [{ city: details.city, arrival: details.arrival, departure: details.departure }];
}

// A date can belong to one destination, or to none if it falls in a gap.
function tripDestinationIndex(day, details = trip) {
  return tripDestinations(details).findIndex(({ arrival, departure }) => day >= arrival && day <= departure);
}

function activeDestinationIndex() {
  return tripDestinationIndex(activeDay);
}

function destinationDayCount({ arrival, departure }) {
  return dayDifference(arrival, departure) + 1;
}

function tripVisitDayCount() {
  return tripDestinations().reduce((total, destination) => total + destinationDayCount(destination), 0);
}

// Count from zero through the days assigned to destinations, skipping travel gaps.
function tripVisitDayIndex(day) {
  let index = 0;
  for (const destination of tripDestinations()) {
    if (day < destination.arrival) return -1;
    if (day <= destination.departure) return index + dayDifference(destination.arrival, day);
    index += destinationDayCount(destination);
  }
  return -1;
}

function tripVisitDayAt(index) {
  if (index < 0) return null;
  for (const destination of tripDestinations()) {
    const count = destinationDayCount(destination);
    if (index < count) return shiftedDay(destination.arrival, index);
    index -= count;
  }
  return null;
}

function adjacentTripDay(day, offset) {
  const index = tripVisitDayIndex(day);
  return index < 0 ? null : tripVisitDayAt(index + offset);
}

// The same venue can be chosen independently for two visits to the same city.
function scopeTripPlace(place, destinationIndex) {
  if (tripDestinations().length === 1) return place;
  return { ...place, id: `${destinationIndex}:${place.id}`, destinationIndex };
}

// Add visit dates when the city name alone cannot identify a stay.
function destinationLabel(destination, destinations) {
  const { name } = destination.city;
  const repeats = destinations.some(other => other !== destination && other.city.name === name);
  return repeats ? `${name} · ${tripLabel(destination)}` : name;
}

function tripDestinationLabel(details = trip) {
  const destinations = tripDestinations(details);
  return destinations.length === 1 ? cityLabel(destinations[0].city)
    : destinations.map(({ city }) => city.name).join(" → ");
}
