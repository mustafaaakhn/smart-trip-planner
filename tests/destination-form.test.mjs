import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const formScript = readFileSync(new URL("../js/form.js", import.meta.url), "utf8");
const calendarScript = readFileSync(new URL("../js/calendar.js", import.meta.url), "utf8");
const riga = { name: "Riga", lat: 56.95, lon: 24.11 };
const paris = { name: "Paris", lat: 48.86, lon: 2.35 };
const firstStay = { city: riga, arrival: "2027-01-03", departure: "2027-01-05" };

// Run the setup's submit validation against date and city values without a network or browser dependency.
function readDetails(stays) {
  const rows = stays.map(stay => {
    function control(name, value = "") {
      return {
        value,
        getAttribute() { return ""; },
        setAttribute() {},
        focus() { feedback.focused = name; },
      };
    }
    return {
      ...stay,
      input: control(`${stay.city?.name || "Empty"} city`, stay.city?.name),
      arrivalButton: control(`${stay.city?.name} arrival`),
      departureButton: control(`${stay.city?.name} departure`),
    };
  });
  const feedback = {};
  const context = {
    rows,
    basicsStatus: { id: "basics-status" },
    peopleInput: { valueAsNumber: 2 },
    todayDate: () => "2027-01-01",
    status(node, message) { feedback.message = message; },
  };
  const result = runInNewContext(`${formScript}
    destinationRows.push(...rows);
    JSON.stringify(readBasics());
  `, context);
  return { details: JSON.parse(result), feedback };
}

test("the default single-city form keeps its flat request fields", () => {
  assert.deepEqual(readDetails([firstStay]).details, { ...firstStay, people: 2 });
});

test("the form keeps ordered destinations when there is time between stays", () => {
  const nextStay = { city: paris, arrival: "2027-01-07", departure: "2027-01-07" };
  assert.deepEqual(readDetails([firstStay, nextStay]).details, {
    city: riga, arrival: "2027-01-03", departure: "2027-01-07", people: 2,
    destinations: [firstStay, nextStay],
  });
});

test("dates in two city stays cannot overlap on the same day", () => {
  const { details, feedback } = readDetails([
    firstStay,
    { city: paris, arrival: "2027-01-05", departure: "2027-01-07" },
  ]);
  assert.equal(details, null);
  assert.equal(feedback.focused, "Paris arrival");
});

test("the form rejects a later city with departure before arrival", () => {
  const { details, feedback } = readDetails([
    firstStay,
    { city: paris, arrival: "2027-01-08", departure: "2027-01-07" },
  ]);
  assert.equal(details, null);
  assert.equal(feedback.focused, "Paris departure");
});

// Render the calendar with a minimal DOM surface and inspect the controls it builds.
function renderCalendarWithGap() {
  const controls = new Map();
  const calendar = { selected: null, focused: null };
  function node() {
    return {
      dataset: {},
      children: [],
      handlers: {},
      append(child) { this.children.push(child); },
      replaceChildren(fragment) { this.children = fragment.children; },
      addEventListener(event, handler) { this.handlers[event] = handler; },
      querySelector() { return this.children.find(child => child.tabIndex === 0); },
      setAttribute() {},
      showModal() {},
      close() {},
      focus() { calendar.focused = this.dataset.date; },
    };
  }
  const document = {
    getElementById(id) {
      if (!controls.has(id)) controls.set(id, node());
      return controls.get(id);
    },
    createElement: node,
    createDocumentFragment: node,
  };
  runInNewContext(`${calendarScript}
    openCalendar({
      selected: "2027-01-03", min: "2027-01-03", max: "2027-03-05",
      isSelectable: day => day === "2027-01-03" || day >= "2027-03-04",
      onSelect: day => { calendar.selected = day; },
    });
  `, { document, calendar });
  return { calendar, controls, date: day => controls.get("calendar-days").children.find(child => child.dataset.date === day) };
}

test("the date picker disables travel gaps and can navigate past a month with no stay", () => {
  const { calendar, controls, date } = renderCalendarWithGap();
  assert.equal(date("2027-01-04").disabled, true);
  const next = controls.get("calendar-next");
  next.handlers.click();
  assert.equal(date("2027-02-01").disabled, true);
  assert.equal(next.disabled, false);
  next.handlers.click();
  const days = controls.get("calendar-days");
  days.handlers.click({ target: { closest: () => date("2027-03-04") } });
  assert.equal(calendar.selected, "2027-03-04");
});

test("calendar arrow navigation goes from the last day of one stay to the next arrival", () => {
  const { calendar, controls, date } = renderCalendarWithGap();
  controls.get("calendar-days").handlers.keydown({
    target: { closest: () => date("2027-01-03") },
    key: "ArrowRight",
    preventDefault() {},
  });
  assert.equal(calendar.focused, "2027-03-04");
});
