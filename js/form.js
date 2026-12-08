"use strict";

const destinationRows = [];
let destinationSerial = 0;
let itineraryRequest;

// Providers can return multiple entries for the same display name.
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

// Each city field keeps its own suggestions, keyboard highlight and pending search.
function bindCitySearch(row, list, feedback) {
  const { input } = row;
  let options = [];
  let highlighted = -1;
  let request;
  let timer;

  function closeList() {
    list.hidden = true;
    highlighted = -1;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
    for (const option of list.children) option.setAttribute("aria-selected", "false");
  }

  function openList() {
    if (!options.length || document.activeElement !== input) return;
    list.hidden = false;
    input.setAttribute("aria-expanded", "true");
  }

  function setOptions(results) {
    closeList();
    options = results;
    const items = results.map((city, index) => {
      const option = element("li", "city-option");
      option.id = `${input.id}-result-${index}`;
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
    list.replaceChildren(...items);
    openList();
  }

  function select(index) {
    if (!options[index]) return;
    row.city = options[index];
    input.value = cityLabel(row.city);
    input.removeAttribute("aria-invalid");
    status(basicsStatus);
    status(feedback);
    setOptions([]);
  }

  function moveHighlight(offset) {
    openList();
    if (list.hidden) return;
    const last = options.length - 1;
    if (highlighted < 0) highlighted = offset > 0 ? 0 : last;
    else highlighted = Math.max(0, Math.min(last, highlighted + offset));
    for (const [index, option] of [...list.children].entries()) {
      option.setAttribute("aria-selected", String(index === highlighted));
    }
    const option = list.children[highlighted];
    input.setAttribute("aria-activedescendant", option.id);
    option.scrollIntoView({ block: "nearest" });
  }

  function cancelRequest() {
    clearTimeout(timer);
    timer = null;
    request?.abort();
    request = null;
    input.removeAttribute("aria-busy");
  }

  // Wait for a pause in typing and ignore responses for an older search.
  function scheduleSearch(immediate = false) {
    cancelRequest();
    setOptions([]);
    status(feedback);
    const query = input.value.trim();
    if (row.city || query.length < 2) return;
    if (immediate) findCities(query);
    else timer = setTimeout(() => findCities(query), 350);
  }

  async function findCities(query) {
    timer = null;
    const controller = new AbortController();
    request = controller;
    input.setAttribute("aria-busy", "true");
    status(feedback, "Searching for cities…");
    try {
      const results = distinctCities(await searchCities(query, controller.signal));
      if (request !== controller) return;
      setOptions(results);
      status(feedback, results.length ? `${countLabel(results.length, "city", "cities")} found.` : "No cities found. Try a different name or include a country code.");
    } catch (error) {
      if (request !== controller) return;
      status(feedback, apiErrorMessage(error), true);
    } finally {
      if (request === controller) {
        request = null;
        input.removeAttribute("aria-busy");
      }
    }
  }

  input.addEventListener("input", event => {
    row.city = null;
    if (event.isComposing) {
      cancelRequest();
      setOptions([]);
      return;
    }
    scheduleSearch();
  });
  input.addEventListener("compositionend", () => scheduleSearch());
  input.addEventListener("focus", openList);
  input.addEventListener("blur", closeList);
  input.addEventListener("keydown", event => {
    if (event.isComposing) return;
    if ((event.key === "ArrowDown" || event.key === "ArrowUp") && options.length) {
      event.preventDefault();
      moveHighlight(event.key === "ArrowDown" ? 1 : -1);
    } else if (event.key === "Escape" && (!list.hidden || request || timer)) {
      event.preventDefault();
      cancelRequest();
      closeList();
      status(feedback);
    } else if (event.key === "Enter" && !row.city) {
      event.preventDefault();
      if (!list.hidden) select(Math.max(0, highlighted));
      else if (!request) scheduleSearch(true);
    }
  });
  list.addEventListener("mousedown", event => event.preventDefault());
  list.addEventListener("click", event => {
    const option = event.target.closest("[data-index]");
    if (option) select(Number(option.dataset.index));
  });
  return cancelRequest;
}

function fieldError(field, message, feedback = basicsStatus) {
  status(feedback, message, true);
  field.setAttribute("aria-invalid", "true");
  const descriptions = (field.getAttribute("aria-describedby") || "").split(" ").filter(Boolean);
  field.setAttribute("aria-describedby", [...new Set([...descriptions, feedback.id])].join(" "));
  field.focus();
  return null;
}

// Give the label and selected value unique IDs so both announce with the button.
function bindDateField(row, attribute, suffix) {
  const field = row.querySelector(`[data-${attribute}]`);
  const label = field.querySelector(".field-label");
  const button = field.querySelector("button");
  const value = button.querySelector("span");
  button.id = `${attribute}-date${suffix}`;
  label.id = `${button.id}-label`;
  value.id = `${button.id}-value`;
  button.setAttribute("aria-labelledby", `${label.id} ${value.id}`);
  return button;
}

// Keep one range button on a new single-city trip. Show both dates when there is a stay to edit.
function refreshDateLabels(row) {
  const compact = destinationRows.length === 1 && !row.arrival && !row.departure;
  row.box.querySelector("[data-arrival] .field-label").textContent = compact ? "Travel dates" : "Arrival date";
  row.box.querySelector("[data-departure]").hidden = compact;
  for (const [button, date] of [[row.arrivalButton, row.arrival], [row.departureButton, row.departure]]) {
    button.querySelector("span").textContent = date
      ? shortDateFormat.format(dayStamp(date)) : compact ? "Select dates" : "Select a date";
    button.classList.toggle("date-filled", Boolean(date));
  }
}

// Re-label the remaining rows after removal while keeping their input and list IDs stable.
function refreshDestinationRows() {
  for (const [index, row] of destinationRows.entries()) {
    const heading = `City ${index + 1}`;
    row.legend.textContent = heading;
    row.legend.hidden = destinationRows.length === 1;
    row.remove.hidden = index === 0;
    row.remove.setAttribute("aria-label", `Remove ${heading.toLowerCase()}`);
    refreshDateLabels(row);
  }
}

// Keep city selections and date ranges attached to their own controls.
function appendDestination({ city = null, arrival = "", departure = "" } = {}) {
  const box = byId("destination-template").content.firstElementChild.cloneNode(true);
  const number = ++destinationSerial;
  const suffix = number === 1 ? "" : `-${number}`;
  const input = box.querySelector("input");
  const list = box.querySelector(".city-options");
  const feedback = box.querySelector(".field-status");
  input.id = `city${suffix}`;
  list.id = `city-options${suffix}`;
  feedback.id = `city-status${suffix}`;
  box.querySelector("[data-city-label]").htmlFor = input.id;
  input.setAttribute("aria-controls", list.id);
  input.setAttribute("aria-describedby", feedback.id);
  if (city) input.value = cityLabel(city);

  const row = {
    box, input, city, arrival, departure,
    legend: box.querySelector("legend"),
    remove: box.querySelector(".remove-city"),
    arrivalButton: bindDateField(box, "arrival", suffix),
    departureButton: bindDateField(box, "departure", suffix),
  };
  row.cancelSearch = bindCitySearch(row, list, feedback);
  row.arrivalButton.addEventListener("click", () => openArrivalCalendar(row));
  row.departureButton.addEventListener("click", () => openDepartureCalendar(row));
  row.remove.addEventListener("click", () => {
    const index = destinationRows.indexOf(row);
    row.cancelSearch();
    destinationRows.splice(index, 1);
    box.remove();
    refreshDestinationRows();
    status(basicsStatus);
    (destinationRows[index]?.input || byId("add-city")).focus();
  });
  destinationRows.push(row);
  byId("trip-destinations").append(box);
  return row;
}

// A stay occupies its departure day, so the next city starts at least one day later.
function earliestArrival(row) {
  const previous = destinationRows[destinationRows.indexOf(row) - 1]?.departure;
  return previous ? shiftedDate(previous, 1) : todayDate();
}

function selectTripDates(row, arrival, departure) {
  row.arrival = arrival;
  row.departure = departure;
  for (const { arrivalButton, departureButton } of destinationRows) {
    arrivalButton.removeAttribute("aria-invalid");
    departureButton.removeAttribute("aria-invalid");
  }
  status(basicsStatus);
  refreshDateLabels(row);
}

function openArrivalCalendar(row) {
  const dates = {
    selected: row.arrival,
    min: earliestArrival(row),
    start: row.arrival,
    end: row.departure,
    fromToday: true,
  };
  if (destinationRows.length === 1) {
    const end = row.departure >= todayDate() ? row.departure : "";
    openCalendar({
      ...dates,
      end,
      title: end ? "Select an arrival date" : "Select travel dates",
      onSelectRange: (arrival, departure) => selectTripDates(row, arrival, departure),
    });
    return;
  }
  openCalendar({
    ...dates,
    title: "Select an arrival date",
    onSelect: arrival => selectTripDates(row, arrival, row.departure >= arrival ? row.departure : ""),
  });
}

function openDepartureCalendar(row) {
  if (!row.arrival || row.arrival < todayDate() || row.arrival < earliestArrival(row)) {
    openArrivalCalendar(row);
    return;
  }
  openCalendar({
    title: "Select a departure date",
    selected: row.departure,
    initial: row.arrival,
    min: row.arrival,
    start: row.arrival,
    end: row.departure,
    fromToday: true,
    onSelect: departure => selectTripDates(row, row.arrival, departure),
  });
}

// Keep the flat request for one city and include the ordered stays for multi-city trips.
function readDestinationDraft() {
  const destinations = destinationRows.map(({ city, arrival, departure }) => ({ city, arrival, departure }));
  const details = { ...destinations[0], departure: destinations.at(-1).departure };
  if (destinations.length > 1) details.destinations = destinations;
  return details;
}

// Validate in travel order and focus the first field that needs attention.
function readBasics() {
  let previousDeparture = "";
  const today = todayDate();
  for (const { city, input, arrival, departure, arrivalButton, departureButton } of destinationRows) {
    if (!input.value.trim()) return fieldError(input, "Enter the name of the city you want to visit.");
    if (!city) return fieldError(input, "Choose a city from the suggestions.");
    if (!arrival) return fieldError(arrivalButton, destinationRows.length === 1 ? "Choose your travel dates." : "Choose an arrival date.");
    if (arrival < today) return fieldError(arrivalButton, "Choose an arrival date from today onward.");
    if (arrival <= previousDeparture) return fieldError(arrivalButton, "Choose an arrival date after the previous city's departure.");
    if (!departure) return fieldError(departureButton, "Choose a departure date.");
    if (departure < arrival) return fieldError(departureButton, "The departure date must be on or after arrival.");
    previousDeparture = departure;
  }
  if (!Number.isSafeInteger(peopleInput.valueAsNumber) || peopleInput.valueAsNumber < 1) {
    return fieldError(peopleInput, "Enter a whole number of travellers, at least 1.");
  }
  return { ...readDestinationDraft(), people: peopleInput.valueAsNumber };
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
  const keepPlan = itinerary.stops.length && sameTrip(trip, readDestinationDraft());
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
  status(basicsStatus);
  status(preferencesStatus);
}

// Rebuild the editor from a saved trip or create one blank destination for a new trip.
function resetDestinations(stays = [{}]) {
  for (const row of destinationRows) row.cancelSearch();
  destinationRows.length = 0;
  destinationSerial = 0;
  byId("trip-destinations").replaceChildren();
  for (const stay of stays) appendDestination(stay);
  refreshDestinationRows();
}

function fillForm(details) {
  resetDestinations(tripDestinations(details));
  peopleInput.value = details.people;
  budgetInput.value = details.currency === budgetCurrency ? (details.budget ?? "") : "";
  for (const input of interestInputs) input.checked = details.interests.includes(input.value);
  byId(["automatic", "ai"].includes(details.planningMethod) ? "automatic-plan" : "manual-plan").checked = true;
  clearTripFormFeedback();
}

function bindTripSetup() {
  resetDestinations();
  byId("add-city").addEventListener("click", () => {
    const previous = destinationRows.at(-1).departure;
    // Prefill the next day when the previous stay already has dates.
    const arrival = previous >= todayDate() && previous < lastCalendarDate ? shiftedDate(previous, 1) : "";
    const row = appendDestination({ arrival });
    refreshDestinationRows();
    status(basicsStatus);
    row.input.focus();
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
    form.reset();
    resetDestinations();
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
      byId("trip-recap").textContent = `${tripDestinationLabel(basics)} · ${tripLabel(basics)} · ${countLabel(basics.people, "traveller")}`;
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
    // Keep an existing plan if the destinations and travel dates stay the same.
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
      applyPlanWeather(plan);
      // Save and schedule the same place record, including its destination in a multi-city trip.
      const stops = plan.stops.map(stop => {
        const destinationIndex = stop.destinationIndex ?? 0;
        const place = scopeTripPlace(stop.place, destinationIndex);
        const picked = pickedPlace(place);
        if (!picked) tripExtras.places.push(place);
        return { ...stop, ...(details.destinations ? { destinationIndex } : {}), place: picked || place };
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
