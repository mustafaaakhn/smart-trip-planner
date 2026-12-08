"use strict";

function amountInCents(input) {
  const amount = input.valueAsNumber;
  if (!input.validity.valid || !Number.isFinite(amount) || amount < 0) return null;
  // Add expenses as whole cents to avoid rounding errors in totals.
  const cents = Math.round(amount * 100);
  return Number.isSafeInteger(cents) ? cents : null;
}

// Update the remaining budget and list the recorded expenses.
function renderBudget() {
  const { expenses } = tripExtras;
  // Older expenses can have other currencies, so keep their totals separate.
  const totals = new Map();
  for (const expense of expenses) {
    const amount = totals.get(expense.currency) || 0;
    totals.set(expense.currency, amount + expense.cents);
  }
  const budget = trip.currency === budgetCurrency ? trip.budget : null;
  const total = totals.get(budgetCurrency) || 0;
  byId("budget-stat").textContent = budget === null ? "Not set" : money(budget, budgetCurrency);
  byId("spent-stat").textContent = money(total / 100, budgetCurrency);
  const remaining = byId("remaining-stat");
  const balance = budget === null ? null : Math.round(budget * 100) - total;
  remaining.textContent = balance === null ? "No budget set" : money(balance / 100, budgetCurrency);
  remaining.classList.toggle("over-budget", balance !== null && balance < 0);
  const legacyBudget = byId("legacy-budget");
  legacyBudget.hidden = trip.currency === budgetCurrency || trip.budget === null;
  legacyBudget.textContent = legacyBudget.hidden ? "" : `Previous budget in ${trip.currency} · ${money(trip.budget, trip.currency)}`;
  const other = [...totals].filter(([currency]) => currency !== budgetCurrency);
  byId("other-spending").textContent = other.length
    ? "Recorded in other currencies: " + other.map(([currency, cents]) => money(cents / 100, currency)).join(" · ")
    : "";
  byId("other-spending").hidden = !other.length;

  const list = byId("expense-list");
  list.replaceChildren();
  byId("expense-empty").hidden = Boolean(expenses.length);
  for (const expense of expenses) {
    const row = element("li", "expense-row");
    const description = element("div");
    description.append(element("strong", "", expense.name), element("p", "muted", expense.category));
    const cost = element("span", "expense-amount", money(expense.cents / 100, expense.currency));
    const remove = button("", () => {
      tripExtras.expenses = tripExtras.expenses.filter(item => item.id !== expense.id);
      persistTrip();
      renderBudget();
      status(byId("expense-status"), "Expense removed.");
      byId("expense-name").focus();
    });
    remove.className = "button button-quiet icon-button remove-stop";
    remove.title = "Remove expense";
    remove.setAttribute("aria-label", `Remove expense ${expense.name}`);
    remove.append(icon("close"));
    row.append(description, cost, remove);
    list.append(row);
  }
}

// Load trip-wide expenses and notes when the workspace opens.
function showTripRecords() {
  byId("trip-budget-amount").value = trip.currency === budgetCurrency ? (trip.budget ?? "") : "";
  byId("trip-notes").value = tripExtras.notes;
  renderBudget();
  status(byId("expense-status"));
}

function resetTripRecords() {
  byId("expense-form").reset();
  status(byId("expense-status"));
}

function bindTripRecords() {
  const budgetForm = byId("budget-limit-form");
  const budgetLimit = byId("trip-budget-amount");
  const expenseForm = byId("expense-form");
  const expenseStatus = byId("expense-status");
  const notesInput = byId("trip-notes");

  budgetForm.addEventListener("submit", event => {
    event.preventDefault();
    const hasAmount = budgetLimit.value !== "" || budgetLimit.validity.badInput;
    const cents = amountInCents(budgetLimit);
    if (hasAmount && cents === null) {
      status(expenseStatus, "Enter a valid trip budget.", true);
      budgetLimit.focus();
      return;
    }
    const budget = hasAmount ? cents / 100 : null;
    if (budget !== trip.budget || trip.currency !== budgetCurrency) {
      trip = { ...trip, budget, currency: budgetCurrency };
      persistTrip();
      renderPlan();
    }
    renderBudget();
    status(expenseStatus, "Trip budget updated.");
  });

  expenseForm.addEventListener("submit", event => {
    event.preventDefault();
    const name = byId("expense-name").value.trim();
    const category = byId("expense-category").value;
    const cents = amountInCents(byId("expense-amount"));
    if (!name || !category || cents === null || cents <= 0) {
      status(expenseStatus, "Enter an expense name and an amount greater than zero.", true);
      return;
    }
    const id = crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
    tripExtras.expenses.unshift({ id, name, category, cents, currency: budgetCurrency });
    persistTrip();
    expenseForm.reset();
    renderBudget();
    status(expenseStatus, "Expense added.");
    byId("expense-name").focus();
  });

  notesInput.addEventListener("input", () => {
    tripExtras.notes = notesInput.value;
    persistTrip();
  });
}
