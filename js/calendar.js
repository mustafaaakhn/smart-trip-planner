"use strict";

const calendarDialog = document.getElementById("calendar-dialog");
const calendarTitle = document.getElementById("calendar-title");
const calendarHint = document.getElementById("calendar-hint");
const calendarMonth = document.getElementById("calendar-month");
const calendarDays = document.getElementById("calendar-days");
const previousMonth = document.getElementById("calendar-prev");
const nextMonth = document.getElementById("calendar-next");
const calendarClose = document.getElementById("calendar-close");
const calendarMonthFormat = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const calendarDateFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "full", timeZone: "UTC" });
const firstCalendarDate = "0001-01-01";
const lastCalendarDate = "9999-12-31";
let calendarOptions;
let calendarFocus;
let pendingArrival;

function dateKey(date) {
  return date.toISOString().split("T")[0];
}

function fromKey(value) {
  return new Date(`${value}T00:00:00Z`);
}

function todayDate() {
  const now = new Date();
  const year = String(now.getFullYear()).padStart(4, "0");
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function shiftedDate(value, count) {
  const date = fromKey(value);
  date.setUTCDate(date.getUTCDate() + count);
  if (date.getUTCFullYear() < 1) return firstCalendarDate;
  if (date.getUTCFullYear() > 9999) return lastCalendarDate;
  return dateKey(date);
}

function shiftedMonth(value, count) {
  const date = fromKey(value);
  const day = date.getUTCDate();
  // Move from the first of the month so dates like January 31 do not skip February.
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + count);
  if (date.getUTCFullYear() < 1) return firstCalendarDate;
  if (date.getUTCFullYear() > 9999) return lastCalendarDate;
  const lastDay = new Date(date);
  lastDay.setUTCMonth(lastDay.getUTCMonth() + 1, 0);
  date.setUTCDate(Math.min(day, lastDay.getUTCDate()));
  return dateKey(date);
}

function minimumDay(today = todayDate()) {
  const first = pendingArrival || calendarOptions.min;
  return calendarOptions.fromToday && today > first ? today : first;
}

// Some trips have days between cities that can be viewed but cannot be selected.
function selectableDay(day, min = minimumDay()) {
  return day >= min && day <= calendarOptions.max
    && (!calendarOptions.isSelectable || calendarOptions.isSelectable(day));
}

function focusDay() {
  const fallback = !nextMonth.disabled ? nextMonth : !previousMonth.disabled ? previousMonth : calendarClose;
  (calendarDays.querySelector('button[tabindex="0"]') || fallback).focus();
}

function renderCalendar() {
  const today = todayDate();
  if (pendingArrival && pendingArrival < today) pendingArrival = "";
  const min = minimumDay(today);
  if (calendarFocus < min) calendarFocus = min;
  else if (calendarFocus > calendarOptions.max) calendarFocus = calendarOptions.max;
  const month = calendarFocus.slice(0, 7);
  const first = fromKey(`${month}-01`);
  const last = new Date(first);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  const heading = pendingArrival ? "Select a departure date" : calendarOptions.title;
  if (calendarTitle.textContent !== heading) calendarTitle.textContent = heading;
  let guidance = "";
  if (pendingArrival) guidance = `Arriving ${shortDateFormat.format(fromKey(pendingArrival))}`;
  else if (calendarOptions.onSelectRange && !calendarOptions.end) guidance = "Choose arrival, then departure.";
  if (calendarHint.textContent !== guidance) calendarHint.textContent = guidance;
  calendarHint.hidden = !guidance;
  calendarMonth.textContent = calendarMonthFormat.format(first);
  previousMonth.disabled = month <= min.slice(0, 7);
  nextMonth.disabled = month >= calendarOptions.max.slice(0, 7);

  const cells = document.createDocumentFragment();
  const offset = (first.getUTCDay() + 6) % 7;
  for (let index = 0; index < offset; index += 1) cells.append(document.createElement("span"));

  let beforeFocus;
  let afterFocus;
  for (let number = 1; number <= last.getUTCDate(); number += 1) {
    const day = `${month}-${String(number).padStart(2, "0")}`;
    const dayButton = document.createElement("button");
    dayButton.type = "button";
    dayButton.className = "calendar-day";
    dayButton.textContent = number;
    dayButton.dataset.date = day;
    dayButton.disabled = !selectableDay(day, min);
    dayButton.tabIndex = -1;
    dayButton.setAttribute("aria-label", calendarDateFormat.format(fromKey(day)));
    dayButton.setAttribute("aria-pressed", String(day === (pendingArrival || calendarOptions.selected)));
    if (day === today) dayButton.setAttribute("aria-current", "date");
    if (!dayButton.disabled) {
      if (day < calendarFocus) beforeFocus = dayButton;
      else afterFocus ||= dayButton;
      if (!pendingArrival && calendarOptions.start && calendarOptions.end && day >= calendarOptions.start && day <= calendarOptions.end) {
        dayButton.classList.add("calendar-range");
      }
    }
    cells.append(dayButton);
  }
  // Keep the month in view even if every day is unavailable.
  const focused = afterFocus || beforeFocus;
  if (focused) {
    focused.tabIndex = 0;
    calendarFocus = focused.dataset.date;
  }
  calendarDays.replaceChildren(cells);
}

function moveMonth(count) {
  const control = count < 0 ? previousMonth : nextMonth;
  calendarFocus = shiftedMonth(calendarFocus, count);
  renderCalendar();
  if (control.disabled) focusDay();
}

function openCalendar(options) {
  calendarOptions = { ...options, min: options.min || firstCalendarDate, max: options.max || lastCalendarDate };
  pendingArrival = "";
  calendarFocus = options.selected || options.initial || todayDate();
  renderCalendar();
  calendarDialog.showModal();
  focusDay();
}

previousMonth.addEventListener("click", () => moveMonth(-1));
nextMonth.addEventListener("click", () => moveMonth(1));
calendarClose.addEventListener("click", () => calendarDialog.close());
calendarDialog.addEventListener("click", event => {
  if (event.target !== calendarDialog) return;
  const bounds = calendarDialog.getBoundingClientRect();
  if (event.clientX < bounds.left || event.clientX > bounds.right
    || event.clientY < bounds.top || event.clientY > bounds.bottom) calendarDialog.close();
});

calendarDays.addEventListener("click", event => {
  const day = event.target.closest("button[data-date]");
  if (!day || day.disabled) return;
  const date = day.dataset.date;
  const today = todayDate();
  if (pendingArrival && pendingArrival < today) pendingArrival = "";
  if (!selectableDay(date, minimumDay(today))) {
    renderCalendar();
    focusDay();
    return;
  }
  if (calendarOptions.onSelectRange && !pendingArrival && (!calendarOptions.end || date > calendarOptions.end)) {
    pendingArrival = date;
    calendarFocus = date;
    renderCalendar();
    focusDay();
    return;
  }
  calendarDialog.close();
  if (calendarOptions.onSelectRange) {
    calendarOptions.onSelectRange(pendingArrival || date, pendingArrival ? date : calendarOptions.end);
  } else {
    calendarOptions.onSelect(date);
  }
});

const arrowOffsets = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

// Arrow keys skip gaps so focus never lands on a disabled date.
function shiftCalendarFocus(day, offset) {
  const direction = Math.sign(offset);
  const edge = direction < 0 ? minimumDay() : calendarOptions.max;
  let target = shiftedDate(day, offset);
  if (direction < 0 ? target < edge : target > edge) target = edge;
  while (target !== edge && !selectableDay(target)) target = shiftedDate(target, direction);
  return selectableDay(target) ? target : day;
}

calendarDays.addEventListener("keydown", event => {
  const day = event.target.closest("button[data-date]")?.dataset.date;
  if (!day) return;

  let target;
  if (Object.hasOwn(arrowOffsets, event.key)) {
    target = shiftCalendarFocus(day, arrowOffsets[event.key]);
  } else if (event.key === "Home" || event.key === "End") {
    const weekday = (fromKey(day).getUTCDay() + 6) % 7;
    target = shiftedDate(day, event.key === "Home" ? -weekday : 6 - weekday);
  } else if (event.key === "PageUp" || event.key === "PageDown") {
    const step = event.shiftKey ? 12 : 1;
    target = shiftedMonth(day, event.key === "PageUp" ? -step : step);
  } else {
    return;
  }
  event.preventDefault();
  calendarFocus = target;
  renderCalendar();
  focusDay();
});
