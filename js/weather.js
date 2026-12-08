"use strict";

const weatherKinds = {
  wet: { title: "Precipitation expected", icon: "rain", priority: "indoor" },
  cloudy: { title: "Overcast", icon: "cloud", priority: "indoor" },
  clear: { title: "Sunny", icon: "sun", priority: "outdoor" },
  "partly-cloudy": { title: "Partly cloudy", icon: "cloud", priority: "outdoor" },
  mixed: { title: "Mixed conditions", icon: "cloud" },
};
let weatherRequest;
let weatherError = false;
let weatherDays = new Map();

function resetWeather() {
  weatherRequest?.controller.abort();
  weatherRequest = null;
  weatherError = false;
  weatherDays = new Map();
}

function loadWeather() {
  if (!trip) return;
  if (weatherRequest) return weatherRequest.promise;
  const request = { controller: new AbortController() };
  weatherRequest = request;
  weatherError = false;
  renderForecastState();
  // Only the current trip's request can update the forecast.
  request.promise = getWeather(trip.city, request.controller.signal)
    .then(days => {
      if (weatherRequest === request) weatherDays = new Map(days.map(day => [day.day, day]));
    })
    .catch(() => {
      if (weatherRequest === request) weatherError = true;
    })
    .finally(() => {
      if (weatherRequest === request) {
        weatherRequest = null;
        renderForecastState();
      }
    });
  return request.promise;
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
  byId("retry-weather").hidden = !weatherError;
  let title = info?.title || "No forecast for this day";
  let detail = "Forecasts are available up to five days ahead.";
  if (weatherRequest) {
    title = "Loading the weather forecast…";
    detail = "";
  } else if (weatherError) {
    title = "Could not load the forecast";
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
