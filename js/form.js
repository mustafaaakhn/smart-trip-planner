"use strict";

let cityOptions = [];
let selectedCity = null;
let highlightedCity = -1;
let cityRequest;
let cityTimer;
let draftStart = "";
let draftEnd = "";
let itineraryRequest;

function distinctCities(cities) {
  const labels = new Set();
  const results = [];
  for (const city of cities) {
    const label = cityLabel(city).normalize().toLocaleLowerCase(locale);
    if (labels.has(label)) continue;
    labels.add(label);
    results.push(city);
  }
  return results;
}

function closeCityList() {
  cityList.hidden = true;
  highlightedCity = -1;
  cityInput.setAttribute("aria-expanded", "false");
  cityInput.removeAttribute("aria-activedescendant");
  for (const option of cityList.children) option.setAttribute("aria-selected", "false");
}

function openCityList() {
  if (!cityOptions.length || document.activeElement !== cityInput) return;
  cityList.hidden = false;
  cityInput.setAttribute("aria-expanded", "true");
}

function setCityOptions(results) {
  closeCityList();
  cityOptions = results;
  const items = results.map((city, index) => {
    const option = element("li", "city-option");
    option.id = `city-result-${index}`;
    option.dataset.index = index;
    option.setAttribute("role", "option");
    option.setAttribute("aria-selected", "false");
    const marker = element("span", "city-marker");
    marker.append(icon("pin"));
    const copy = element("div", "city-option-copy");
    copy.append(element("strong", "", city.name));
    const location = cityLocation(city);
    if (location) copy.append(element("span", "", location));
    option.append(marker, copy);
    return option;
  });
  cityList.replaceChildren(...items);
  openCityList();
}

function selectCity(index) {
  selectedCity = cityOptions[index];
  if (!selectedCity) return;
  cityInput.value = cityLabel(selectedCity);
  cityInput.removeAttribute("aria-invalid");
  status(basicsStatus);
  status(cityStatus);
  setCityOptions([]);
}

function moveCityHighlight(offset) {
  openCityList();
  if (cityList.hidden) return;
  const last = cityOptions.length - 1;
  if (highlightedCity < 0) highlightedCity = offset > 0 ? 0 : last;
  else highlightedCity = Math.max(0, Math.min(last, highlightedCity + offset));
  for (const [index, option] of [...cityList.children].entries()) {
    option.setAttribute("aria-selected", String(index === highlightedCity));
  }
  const option = cityList.children[highlightedCity];
  cityInput.setAttribute("aria-activedescendant", option.id);
  option.scrollIntoView({ block: "nearest" });
}

function stopCityRequest() {
  clearTimeout(cityTimer);
  cityTimer = null;
  cityRequest?.abort();
  cityRequest = null;
  cityInput.removeAttribute("aria-busy");
}

function scheduleCitySearch(immediate = false) {
  // Cancel the previous search and wait for a pause in typing before sending another one.
  stopCityRequest();
  setCityOptions([]);
  status(cityStatus);
  const query = cityInput.value.trim();
  if (selectedCity || query.length < 2) return;
  if (immediate) findCities(query);
  else cityTimer = setTimeout(() => findCities(query), 350);
}

async function findCities(query) {
  cityTimer = null;
  const request = new AbortController();
  cityRequest = request;
  cityInput.setAttribute("aria-busy", "true");
  status(cityStatus, "Searching for cities…");
  try {
    const results = distinctCities(await searchCities(query, request.signal));
    if (cityRequest !== request) return;
    setCityOptions(results);
    status(cityStatus, results.length ? `${countLabel(results.length, "city", "cities")} found.` : "No cities found. Try a different name or include a country code.");
  } catch (error) {
    if (cityRequest !== request) return;
    status(cityStatus, apiErrorMessage(error), true);
  } finally {
    if (cityRequest === request) {
      cityRequest = null;
      cityInput.removeAttribute("aria-busy");
    }
  }
}

function fieldError(field, message, feedback = basicsStatus) {
  status(feedback, message, true);
  field.setAttribute("aria-invalid", "true");
  const descriptions = (field.getAttribute("aria-describedby") || "").split(" ").filter(Boolean);
  field.setAttribute("aria-describedby", [...new Set([...descriptions, feedback.id])].join(" "));
  field.focus();
  return null;
}

function refreshDateLabels() {
  const hasDates = Boolean(draftStart || draftEnd);
  const placeholder = hasDates ? "Select a date" : "Select dates";
  byId("departure-date-label").textContent = hasDates ? "Departure date" : "Travel dates";
  byId("return-date-field").hidden = !hasDates;

  byId("departure-date-value").textContent = draftStart
    ? shortDateFormat.format(dayStamp(draftStart)) : placeholder;
  departureDateButton.classList.toggle("date-filled", Boolean(draftStart));

  byId("return-date-value").textContent = draftEnd
    ? shortDateFormat.format(dayStamp(draftEnd)) : placeholder;
  returnDateButton.classList.toggle("date-filled", Boolean(draftEnd));
}

function selectTripDates(start, end) {
  if (start < todayDate()) {
    fieldError(departureDateButton, "Choose a departure date from today onward.");
    return;
  }
  draftStart = start;
  draftEnd = end;
  departureDateButton.removeAttribute("aria-invalid");
  returnDateButton.removeAttribute("aria-invalid");
  status(basicsStatus);
  refreshDateLabels();
}

function readBasics() {
  if (!cityInput.value.trim()) return fieldError(cityInput, "Enter the name of the city you want to visit.");
  if (!selectedCity) return fieldError(cityInput, "Choose a city from the suggestions.");
  if (!draftStart) return fieldError(departureDateButton, "Choose your travel dates.");
  if (draftStart < todayDate()) return fieldError(departureDateButton, "Choose a departure date from today onward.");
  if (!draftEnd) return fieldError(returnDateButton, "Choose a return date.");
  if (draftEnd < draftStart) return fieldError(returnDateButton, "The return date cannot be before the departure date.");
  if (!Number.isSafeInteger(peopleInput.valueAsNumber) || peopleInput.valueAsNumber < 1) {
    return fieldError(peopleInput, "Enter a whole number of travellers, at least 1.");
  }
  return { city: selectedCity, arrival: draftStart, departure: draftEnd, people: peopleInput.valueAsNumber };
}

function readPreferences() {
  if (budgetInput.validity.badInput
    || (budgetInput.value && (!budgetInput.validity.valid
      || !Number.isSafeInteger(Math.round(budgetInput.valueAsNumber * 100))))) {
    return fieldError(budgetInput, "Enter a budget of zero or more with up to two decimal places.", preferencesStatus);
  }
  const interests = [];
  for (const input of interestInputs) {
    if (input.checked) interests.push(input.value);
  }
  return {
    budget: budgetInput.value ? budgetInput.valueAsNumber : null,
    currency: budgetCurrency,
    interests,
    planningMethod: automaticPlanInput.checked ? "automatic" : "manual",
  };
}

function updateCreateTripButton() {
  createTripButton.disabled = Boolean(itineraryRequest);
  if (itineraryRequest) {
    createTripButton.textContent = "Generating itinerary…";
    return;
  }
  if (!automaticPlanInput.checked) {
    createTripButton.textContent = "Explore places";
    return;
  }
  const keepPlan = itinerary.stops.length && selectedCity
    && sameTrip(trip, { city: selectedCity, arrival: draftStart, departure: draftEnd });
  createTripButton.textContent = keepPlan ? "Save trip details" : "Generate itinerary";
}

function cancelItineraryRequest() {
  if (!itineraryRequest) return;
  itineraryRequest.abort();
  itineraryRequest = null;
  updateCreateTripButton();
  status(preferencesStatus);
}

function showStep(step, focus = true) {
  const preferences = step === "preferences";
  currentStep = step;
  byId("trip-basics").hidden = preferences;
  byId("trip-preferences").hidden = !preferences;

  if (preferences) {
    byId("step-basics").removeAttribute("aria-current");
    byId("step-preferences").setAttribute("aria-current", "step");
    updateCreateTripButton();
  } else {
    byId("step-basics").setAttribute("aria-current", "step");
    byId("step-preferences").removeAttribute("aria-current");
    cancelItineraryRequest();
  }

  const heading = byId(preferences ? "preferences-title" : "basics-title");
  form.setAttribute("aria-labelledby", heading.id);
  if (focus) heading.focus();
}

function clearTripFormFeedback() {
  for (const input of form.querySelectorAll("[aria-invalid]")) input.removeAttribute("aria-invalid");
  status(cityStatus);
  status(basicsStatus);
  status(preferencesStatus);
}

function fillForm(details) {
  stopCityRequest();
  selectedCity = details.city;
  cityInput.value = cityLabel(details.city);
  setCityOptions([]);
  draftStart = details.arrival;
  draftEnd = details.departure;
  refreshDateLabels();
  peopleInput.value = details.people;
  budgetInput.value = details.currency === budgetCurrency ? (details.budget ?? "") : "";
  for (const input of interestInputs) input.checked = details.interests.includes(input.value);
  byId(["automatic", "ai"].includes(details.planningMethod) ? "automatic-plan" : "manual-plan").checked = true;
  clearTripFormFeedback();
}

function openDepartureCalendar() {
  const end = draftEnd >= todayDate() ? draftEnd : "";
  openCalendar({
    title: end ? "Select a departure date" : "Select travel dates",
    selected: draftStart,
    start: draftStart,
    end,
    fromToday: true,
    onSelectRange: selectTripDates,
  });
}

function bindTripSetup() {
  cityInput.addEventListener("input", event => {
    selectedCity = null;
    if (event.isComposing) {
      stopCityRequest();
      setCityOptions([]);
      return;
    }
    scheduleCitySearch();
  });
  cityInput.addEventListener("compositionend", () => scheduleCitySearch());
  cityInput.addEventListener("focus", openCityList);
  cityInput.addEventListener("blur", closeCityList);
  cityInput.addEventListener("keydown", event => {
    if (event.isComposing) return;
    if ((event.key === "ArrowDown" || event.key === "ArrowUp") && cityOptions.length) {
      event.preventDefault();
      moveCityHighlight(event.key === "ArrowDown" ? 1 : -1);
    } else if (event.key === "Escape" && (!cityList.hidden || cityRequest || cityTimer)) {
      event.preventDefault();
      stopCityRequest();
      closeCityList();
      status(cityStatus);
    } else if (event.key === "Enter" && !selectedCity) {
      event.preventDefault();
      if (!cityList.hidden) selectCity(Math.max(0, highlightedCity));
      else if (!cityRequest) scheduleCitySearch(true);
    }
  });
  cityList.addEventListener("mousedown", event => event.preventDefault());
  cityList.addEventListener("click", event => {
    const option = event.target.closest("[data-index]");
    if (option) selectCity(Number(option.dataset.index));
  });

  departureDateButton.addEventListener("click", openDepartureCalendar);
  returnDateButton.addEventListener("click", () => {
    if (draftStart < todayDate()) {
      openDepartureCalendar();
      return;
    }
    openCalendar({
      title: "Select a return date",
      selected: draftEnd,
      initial: draftStart,
      min: draftStart,
      start: draftStart,
      end: draftEnd,
      fromToday: true,
      onSelect: date => selectTripDates(draftStart, date),
    });
  });

  form.addEventListener("input", event => {
    cancelItineraryRequest();
    if (event.target.name === "planning-method") updateCreateTripButton();
    event.target.removeAttribute("aria-invalid");
    status(currentStep === "basics" ? basicsStatus : preferencesStatus);
  });

  byId("back-trip").addEventListener("click", () => showStep("basics"));
  byId("edit-trip").addEventListener("click", () => {
    fillForm(trip);
    byId("cancel-edit").hidden = false;
    showStep("basics", false);
    showView("wizard");
  });
  byId("cancel-edit").addEventListener("click", () => {
    fillForm(trip);
    showView("results");
  });

  byId("new-trip").addEventListener("click", () => {
    stopCityRequest();
    selectedCity = null;
    setCityOptions([]);
    form.reset();
    draftStart = "";
    draftEnd = "";
    refreshDateLabels();
    clearTripFormFeedback();
    byId("cancel-edit").hidden = !trip;
    showStep("basics", false);
    showView("wizard");
  });

  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (itineraryRequest) return;
    if (currentStep === "basics") {
      const basics = readBasics();
      if (!basics) return;
      byId("trip-recap").textContent = `${cityLabel(basics.city)} · ${tripLabel(basics)} · ${countLabel(basics.people, "traveller")}`;
      showStep("preferences");
      return;
    }

    const preferences = readPreferences();
    if (!preferences) return;
    const basics = readBasics();
    if (!basics) {
      showStep("basics");
      readBasics();
      return;
    }
    const details = { ...basics, ...preferences };
    const isSameTrip = sameTrip(trip, details);
    if (!isSameTrip && !(await permitTripChange())) return;
    let plan;
    // Keep an existing plan when the city and travel dates stay the same.
    const shouldGeneratePlan = details.planningMethod === "automatic" && (!isSameTrip || !itinerary.stops.length);
    if (shouldGeneratePlan) {
      const controller = new AbortController();
      itineraryRequest = controller;
      updateCreateTripButton();
      status(preferencesStatus, "Finding places and checking the forecast…");
      try {
        plan = await generateItinerary(details, controller.signal);
      } catch (error) {
        if (itineraryRequest === controller) status(preferencesStatus, apiErrorMessage(error), true);
      }
      if (itineraryRequest !== controller) return;
      itineraryRequest = null;
      updateCreateTripButton();
      if (!plan) {
        createTripButton.focus();
        return;
      }
      status(preferencesStatus);
    }
    if (!isSameTrip) {
      itinerary = createItinerary();
      resetTripTools();
      activeDay = details.arrival;
    } else if (trip.currency !== budgetCurrency && details.budget === null) {
      details.budget = trip.budget;
      details.currency = trip.currency;
    }
    const filterChanged = !isSameTrip || trip.interests.join() !== details.interests.join();
    if (!isSameTrip || plan) resetWeather();
    trip = details;
    if (plan) {
      preparingPlan = null;
      weatherError = plan.weather === null;
      weatherDays = new Map(plan.weather?.map(day => [day.day, day]));
      const stops = plan.stops.map(stop => {
        const picked = pickedPlace(stop.place);
        if (picked) return { ...stop, place: picked };
        tripExtras.places.push(stop.place);
        return stop;
      });
      Object.assign(itinerary, { stops, ready: true, undo: null });
      activeDay = trip.arrival;
    }
    describeResults();
    if (filterChanged) resetPlaces();
    setTripTool(tripTool);
    if (plan) mapTool = "itinerary";
    showView("results");
    persistTrip();
    if (plan) openItinerary();
    else if (!isSameTrip) loadWeather();
  });
}
