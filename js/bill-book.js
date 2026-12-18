// The site's rules and state: the loaded bill, the chosen month and the savings plan.
// The page and the assistant both go through this class, so they share one set of rules.
import { BillParser } from "./bill-parser.js";
import { Playbook, ServiceNames } from "./playbook.js";
import { SAMPLE_BILL_CSV, SAMPLE_BILL_NAME } from "./sample-bill.js";

/**
 * Keeps one bill in memory, in this browser tab only.
 */
export class BillBook {
  /**
   * How many services and changes a summary lists.
   */
  static TOP = 8;

  /**
   * Longest service or usage type name passed on, so a strange file cannot flood the chat.
   */
  static MAX_NAME = 80;

  /**
   * Start with no bill.
   */
  constructor() {
    this.source = null;
    this.lines = [];
    this.months = [];
    this.selectedMonth = "";
    this.plan = [];
    this.version = 0;
    this.lastExport = null;
  }

  /**
   * Load a bill from CSV text. Replaces any bill and plan already loaded.
   *
   * :param text: The CSV text.
   * :param name: The file's name, shown on the page.
   * :param kind: "file" or "sample".
   * :return: The new state, or {ok: false, reason} when the file cannot be read.
   */
  loadText(text, name, kind) {
    const parsed = BillParser.parse(text);
    if (!parsed.ok) {
      return parsed;
    }
    this.lines = parsed.lines.map(BillBook.cleanLine);
    this.months = [...new Set(this.lines.map(BillBook.lineMonth))].sort();
    this.selectedMonth = this.months[this.months.length - 1];
    this.source = {
      name: String(name || "bill.csv").slice(0, BillBook.MAX_NAME),
      kind: kind === "sample" ? "sample" : "file",
      format: parsed.format,
      lineCount: this.lines.length,
      skippedRows: parsed.skipped,
    };
    this.plan = [];
    this.lastExport = null;
    this.version += 1;
    return this.getState();
  }

  /**
   * Load the made-up sample bill.
   *
   * :return: The new state.
   */
  loadSample() {
    return this.loadText(SAMPLE_BILL_CSV, SAMPLE_BILL_NAME, "sample");
  }

  /**
   * :param line: A parsed cost line.
   * :return: The line with names cut to a safe length.
   */
  static cleanLine(line) {
    return {
      month: line.month,
      service: String(line.service).slice(0, BillBook.MAX_NAME),
      usageType: String(line.usageType).slice(0, BillBook.MAX_NAME),
      cost: line.cost,
    };
  }

  /**
   * :param line: A cost line.
   * :return: Its month.
   */
  static lineMonth(line) {
    return line.month;
  }

  /**
   * :param value: An amount.
   * :return: The amount rounded to cents.
   */
  static round(value) {
    return Math.round(Number((value * 100).toFixed(6))) / 100;
  }

  /**
   * The refusal when no bill is loaded.
   *
   * :return: {ok: false, reason}.
   */
  static noBill() {
    return {ok: false, reason: "No bill is loaded yet. Load a bill export or the sample bill on the page first."};
  }

  /**
   * :param month: A month the visitor named.
   * :return: A refusal when the bill has no such month, or null.
   */
  checkMonth(month) {
    if (!this.months.includes(month)) {
      return {ok: false, reason: `The loaded bill has no month ${month}. Its months are ${this.months.join(", ")}.`, field: "month"};
    }
    return null;
  }

  /**
   * :param month: A month.
   * :return: That month's cost lines.
   */
  monthLines(month) {
    return this.lines.filter(function inMonth(line) {
      return line.month === month;
    });
  }

  /**
   * Total each service for one month.
   *
   * :param month: A month.
   * :return: A map of readable service name to cost.
   */
  serviceTotals(month) {
    const totals = new Map();
    for (const line of this.monthLines(month)) {
      const name = ServiceNames.lookup(line.service).name;
      totals.set(name, (totals.get(name) || 0) + line.cost);
    }
    return totals;
  }

  /**
   * :param month: A month.
   * :return: The month's total cost.
   */
  monthTotal(month) {
    let total = 0;
    for (const line of this.monthLines(month)) {
      total += line.cost;
    }
    return BillBook.round(total);
  }

  /**
   * Read what the page shows: the bill's months and totals, the chosen month's largest
   * services, the plan and the version. Only totals, never the raw lines.
   *
   * :return: The state as plain data.
   */
  getState() {
    const state = {
      loaded: this.source !== null,
      version: this.version,
      source: this.source ? {...this.source} : null,
      months: [],
      selectedMonth: this.selectedMonth,
      selectedMonthTotal: 0,
      topServices: [],
      plan: this.planItems(),
      planRoughMonthlySavingLow: 0,
      planRoughMonthlySavingHigh: 0,
      lastExport: this.lastExport ? {...this.lastExport} : null,
      currency: "USD",
    };
    if (!state.loaded) {
      return state;
    }
    for (const month of this.months) {
      state.months.push({month: month, total: this.monthTotal(month)});
    }
    state.selectedMonthTotal = this.monthTotal(this.selectedMonth);
    const ranked = [...this.serviceTotals(this.selectedMonth)].sort(BillBook.byCostDescending);
    for (const [service, cost] of ranked.slice(0, BillBook.TOP)) {
      state.topServices.push({
        service: service,
        cost: BillBook.round(cost),
        shareOfMonth: state.selectedMonthTotal ? BillBook.round(cost / state.selectedMonthTotal) : 0,
      });
    }
    for (const item of state.plan) {
      state.planRoughMonthlySavingLow += item.roughMonthlySavingLow;
      state.planRoughMonthlySavingHigh += item.roughMonthlySavingHigh;
    }
    state.planRoughMonthlySavingLow = BillBook.round(state.planRoughMonthlySavingLow);
    state.planRoughMonthlySavingHigh = BillBook.round(state.planRoughMonthlySavingHigh);
    return state;
  }

  /**
   * :param a: A [name, cost] pair.
   * :param b: A [name, cost] pair.
   * :return: The sort order, largest cost first.
   */
  static byCostDescending(a, b) {
    return b[1] - a[1];
  }

  /**
   * The plan's ideas with their rough savings for the chosen month.
   *
   * :return: A list of plan items.
   */
  planItems() {
    const savings = this.source ? Playbook.findSavings(this.monthLines(this.selectedMonth)) : [];
    const items = [];
    for (const ruleId of this.plan) {
      const found = savings.find(function byRule(match) {
        return match.ruleId === ruleId;
      });
      items.push({
        ruleId: ruleId,
        title: Playbook.rule(ruleId).title,
        roughMonthlySavingLow: found ? found.roughMonthlySavingLow : 0,
        roughMonthlySavingHigh: found ? found.roughMonthlySavingHigh : 0,
      });
    }
    return items;
  }

  /**
   * Compare two months: the total change and the services that moved most.
   *
   * :param from: The earlier month, or "" for the month before the chosen one.
   * :param to: The later month, or "" for the chosen month.
   * :return: The comparison, or {ok: false, reason}.
   */
  compareMonths(from, to) {
    if (!this.source) {
      return BillBook.noBill();
    }
    const later = to || this.selectedMonth;
    const index = this.months.indexOf(later);
    const earlier = from || (index > 0 ? this.months[index - 1] : "");
    if (!earlier) {
      return {ok: false, reason: `The loaded bill has no month before ${later} to compare with.`, field: "from"};
    }
    const refusal = this.checkMonth(earlier) || this.checkMonth(later);
    if (refusal) {
      return refusal;
    }
    const before = this.serviceTotals(earlier);
    const after = this.serviceTotals(later);
    const names = new Set([...before.keys(), ...after.keys()]);
    const changes = [];
    for (const name of names) {
      const change = (after.get(name) || 0) - (before.get(name) || 0);
      if (Math.abs(change) >= 0.005) {
        changes.push({
          service: name,
          from: BillBook.round(before.get(name) || 0),
          to: BillBook.round(after.get(name) || 0),
          change: BillBook.round(change),
        });
      }
    }
    changes.sort(function byChange(a, b) {
      return Math.abs(b.change) - Math.abs(a.change);
    });
    const fromTotal = this.monthTotal(earlier);
    const toTotal = this.monthTotal(later);
    return {
      ok: true,
      from: earlier,
      to: later,
      fromTotal: fromTotal,
      toTotal: toTotal,
      change: BillBook.round(toTotal - fromTotal),
      changeShare: fromTotal ? BillBook.round((toTotal - fromTotal) / fromTotal) : null,
      biggestChanges: changes.slice(0, BillBook.TOP),
      usageTypeChanges: this.usageTypeChanges(earlier, later),
    };
  }

  /**
   * The usage types that moved most between two months, when the export has them.
   *
   * :param earlier: The earlier month.
   * :param later: The later month.
   * :return: Up to five changes.
   */
  usageTypeChanges(earlier, later) {
    const totals = new Map();
    for (const line of this.lines) {
      if (!line.usageType || (line.month !== earlier && line.month !== later)) {
        continue;
      }
      const key = `${ServiceNames.lookup(line.service).name}|${line.usageType}`;
      const entry = totals.get(key) || {from: 0, to: 0};
      if (line.month === earlier) {
        entry.from += line.cost;
      } else {
        entry.to += line.cost;
      }
      totals.set(key, entry);
    }
    const changes = [];
    for (const [key, entry] of totals) {
      const [service, usageType] = key.split("|");
      changes.push({service: service, usageType: usageType, change: BillBook.round(entry.to - entry.from)});
    }
    changes.sort(function byChange(a, b) {
      return Math.abs(b.change) - Math.abs(a.change);
    });
    return changes.slice(0, 5);
  }

  /**
   * Match the savings playbook against one month.
   *
   * :param month: The month, or "" for the chosen month.
   * :return: {ok, month, ideas, note} or {ok: false, reason}.
   */
  findSavings(month) {
    if (!this.source) {
      return BillBook.noBill();
    }
    const chosen = month || this.selectedMonth;
    const refusal = this.checkMonth(chosen);
    if (refusal) {
      return refusal;
    }
    return {
      ok: true,
      month: chosen,
      monthTotal: this.monthTotal(chosen),
      ideas: Playbook.findSavings(this.monthLines(chosen)),
      inPlan: [...this.plan],
      note: "Savings are rough ranges from a general playbook, not quotes. Check each one against the account before acting.",
    };
  }

  /**
   * Choose the month the page summarises.
   *
   * :param month: A month in the bill.
   * :return: The new state, or {ok: false, reason}.
   */
  selectMonth(month) {
    if (!this.source) {
      return BillBook.noBill();
    }
    const refusal = this.checkMonth(month);
    if (refusal) {
      return refusal;
    }
    if (month !== this.selectedMonth) {
      this.selectedMonth = month;
      this.version += 1;
    }
    return this.getState();
  }

  /**
   * Add a playbook idea to the savings plan.
   *
   * :param ruleId: The idea's id.
   * :return: The new state, or {ok: false, reason}.
   */
  addToPlan(ruleId) {
    if (!this.source) {
      return BillBook.noBill();
    }
    if (!Playbook.rule(ruleId)) {
      return {ok: false, reason: `There is no savings idea ${ruleId}.`, field: "ruleId"};
    }
    const applies = Playbook.findSavings(this.monthLines(this.selectedMonth)).some(function byRule(match) {
      return match.ruleId === ruleId;
    });
    if (!applies) {
      return {ok: false, reason: `"${Playbook.rule(ruleId).title}" matches no costs in ${this.selectedMonth}.`, field: "ruleId"};
    }
    if (!this.plan.includes(ruleId)) {
      this.plan.push(ruleId);
      this.version += 1;
    }
    return this.getState();
  }

  /**
   * Take an idea out of the savings plan.
   *
   * :param ruleId: The idea's id.
   * :return: The new state, or {ok: false, reason}.
   */
  removeFromPlan(ruleId) {
    if (!this.plan.includes(ruleId)) {
      return {ok: false, reason: "That idea is not in the plan.", field: "ruleId"};
    }
    this.plan = this.plan.filter(function other(id) {
      return id !== ruleId;
    });
    this.version += 1;
    return this.getState();
  }

  /**
   * Check a plan export without doing it: the same check exportPlan runs. The export
   * always takes the plan as it is now, which the confirmation dialog shows.
   *
   * :return: {ok: true, fileName, month, items, low, high} or {ok: false, reason}.
   */
  checkExport() {
    if (!this.source) {
      return BillBook.noBill();
    }
    if (!this.plan.length) {
      return {ok: false, reason: "The savings plan is empty. Add at least one idea first."};
    }
    const state = this.getState();
    return {
      ok: true,
      fileName: `savings-plan-${this.selectedMonth}.md`,
      month: this.selectedMonth,
      items: state.plan,
      low: state.planRoughMonthlySavingLow,
      high: state.planRoughMonthlySavingHigh,
    };
  }

  /**
   * Write the plan as Markdown and record the export. The page saves the file.
   *
   * :return: {ok: true, fileName, markdown, itemCount} or {ok: false, reason}.
   */
  exportPlan() {
    const check = this.checkExport();
    if (!check.ok) {
      return check;
    }
    const markdown = this.planMarkdown(check);
    this.lastExport = {fileName: check.fileName, month: check.month, itemCount: check.items.length};
    this.version += 1;
    return {ok: true, fileName: check.fileName, itemCount: check.items.length, markdown: markdown};
  }

  /**
   * Build the plan file.
   *
   * :param check: The result of checkExport.
   * :return: The Markdown text.
   */
  planMarkdown(check) {
    const money = BillBook.money;
    const lines = [
      `# AWS savings plan for ${check.month}`,
      "",
      `Bill: ${this.source.name} (${this.source.format}). Month total: ${money(this.monthTotal(check.month))}.`,
      `Rough monthly saving if every step works: ${money(check.low)} to ${money(check.high)}.`,
      "These are rough ranges from a general playbook, not quotes. Check each step against the account first.",
      "",
    ];
    for (const item of check.items) {
      const rule = Playbook.rule(item.ruleId);
      lines.push(`## ${rule.title}`, "", rule.why, "", `Rough monthly saving: ${money(item.roughMonthlySavingLow)} to ${money(item.roughMonthlySavingHigh)}.`, "");
      for (const step of rule.steps) {
        lines.push(`- [ ] ${step}`);
      }
      lines.push("");
    }
    lines.push("Made with Bill Second Opinion. The bill never left the browser.");
    return `${lines.join("\n")}\n`;
  }

  /**
   * :param value: An amount in USD.
   * :return: The amount as text, such as "$1,234.50".
   */
  static money(value) {
    return `$${value.toLocaleString("en-US", {minimumFractionDigits: 2, maximumFractionDigits: 2})}`;
  }
}
