"use strict";

const weatherKinds = {
  wet: { title: "Precipitation expected", icon: "rain", priority: "indoor" },
  cloudy: { title: "Overcast", icon: "cloud", priority: "indoor" },
  clear: { title: "Sunny", icon: "sun", priority: "outdoor" },
  "partly-cloudy": { title: "Partly cloudy", icon: "cloud", priority: "outdoor" },
  mixed: { title: "Mixed conditions", icon: "cloud" },
};
let weatherRequest;
let weatherErrors = new Set();
let weatherDays = new Map();

function resetWeather() {
  weatherRequest?.controller.abort();
  weatherRequest = null;
  weatherErrors = new Set();
  weatherDays = new Map();
}

// Load each destination's forecast and keep only the dates spent there.
function loadWeather() {
  if (!trip) return;
  if (weatherRequest) return weatherRequest.promise;
  const request = { controller: new AbortController() };
  weatherRequest = request;
  weatherErrors = new Set();
  renderForecastState();
  // Only the current trip's request can update the forecast.
  const forecasts = tripDestinations().map(({ city, arrival, departure }) =>
    getWeather(city, request.controller.signal)
      .then(days => days.filter(({ day }) => day >= arrival && day <= departure))
      .catch(() => null));
  request.promise = Promise.all(forecasts)
    .then(results => {
      if (weatherRequest !== request) return;
      weatherDays = new Map();
      for (const [index, days] of results.entries()) {
        if (days === null) weatherErrors.add(index);
        else for (const day of days) weatherDays.set(day.day, day);
      }
    })
    .finally(() => {
      if (weatherRequest === request) {
        weatherRequest = null;
        renderForecastState();
      }
    });
  return request.promise;
}

// Use the forecasts that came back with an automatically generated itinerary.
function applyPlanWeather(plan) {
  weatherDays = new Map(plan.weather?.map(day => [day.day, day]));
  const failures = plan.weatherFailures ?? (plan.weather === null ? [0] : []);
  weatherErrors = new Set(failures);
}

function weatherPriority(day) {
  return weatherKinds[weatherDays.get(day)?.condition]?.priority;
}

function renderWeather() {
  const forecast = weatherDays.get(activeDay);
  const info = weatherKinds[forecast?.condition];
  const weatherIcon = byId("weather-icon");
  weatherIcon.replaceChildren(icon(info?.icon || "cloud"));
  weatherIcon.dataset.condition = forecast?.condition || "";
  const weatherError = weatherErrors.has(activeDestinationIndex());
  byId("retry-weather").hidden = !weatherError;
  let title = info?.title || "No forecast for this day";
  let detail = "Forecasts are available up to five days ahead.";
  if (weatherRequest) {
    title = "Loading the weather forecast…";
    detail = "";
  } else if (weatherError) {
    title = "Could not load the forecast";
    detail = "";
  } else if (forecast && info) {
    if (forecast.condition === "wet" && forecast.precipitation !== null && forecast.precipitation < 45) {
      title = "Chance of precipitation";
    }
    const temperature = forecast.low === null ? "" : (forecast.low === forecast.high
      ? `${forecast.high} °C` : `${forecast.low}–${forecast.high} °C`);
    const rain = forecast.precipitation > 0 ? `Up to ${forecast.precipitation}% chance of precipitation` : "";
    const priority = { indoor: "Better for indoor visits", outdoor: "Better for outdoor visits" }[info.priority];
    detail = [temperature, rain, priority].filter(Boolean).join(" · ");
  }
  byId("weather-title").textContent = title;
  status(byId("weather-detail"), detail);
}

function renderForecastState() {
  renderPlanActions();
  renderWeather();
}

function bindTripWeather() {
  byId("retry-weather").addEventListener("click", loadWeather);
}
