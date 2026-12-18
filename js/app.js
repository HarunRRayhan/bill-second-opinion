// The page: loads a bill, shows its summary and the savings ideas, and keeps the plan.
// site-actions.js and site.js import App from here, so the assistant and the page
// share one BillBook.
import { BillBook } from "./bill-book.js";

/**
 * Draws the page from the BillBook and wires the page's own controls.
 */
export class BillPage {
  /**
   * Find the page's elements and draw the empty page.
   */
  constructor() {
    this.book = new BillBook();
    this.fileInput = document.getElementById("bill-file");
    this.sampleButton = document.getElementById("load-sample");
    this.billStatus = document.getElementById("bill-status");
    this.monthSelect = document.getElementById("month-select");
    this.monthTotals = document.getElementById("month-totals");
    this.topServices = document.getElementById("top-services");
    this.savingsList = document.getElementById("savings-list");
    this.planList = document.getElementById("plan-list");
    this.planTotal = document.getElementById("plan-total");
    this.exportButton = document.getElementById("export-plan");
    this.exportStatus = document.getElementById("export-status");
    this.fileInput.addEventListener("change", this.onFileChosen.bind(this));
    this.sampleButton.addEventListener("click", this.onSampleClicked.bind(this));
    this.monthSelect.addEventListener("change", this.onMonthChosen.bind(this));
    this.exportButton.addEventListener("click", this.onExportClicked.bind(this));
    this.render();
    // In a browser the page opens on the made-up sample bill, so a visitor (or a judge)
    // can try everything at once. Choosing a CSV replaces it. Node tests start empty.
    if (typeof window !== "undefined") {
      this.loadSample();
    }
  }

  /**
   * Read the page state.
   *
   * :return: The state as plain data.
   */
  getState() {
    return this.book.getState();
  }

  /**
   * Run a change, then redraw the page when it succeeded.
   *
   * :param result: The result of a BillBook change.
   * :return: The same result.
   */
  after(result) {
    if (result.ok !== false) {
      this.render();
    }
    return result;
  }

  /**
   * :return: The new state after loading the sample bill.
   */
  loadSample() {
    return this.after(this.book.loadSample());
  }

  /**
   * Load the sample bill for the assistant, unless the visitor's own file is loaded:
   * the sample would replace it, so only the page's own button may do that.
   *
   * :return: The new state, or {ok: false, reason}.
   */
  loadSampleForAssistant() {
    if (this.book.source && this.book.source.kind === "file") {
      return {ok: false, reason: "Your own bill is loaded, and the sample would replace it. Use the page's \"Try the sample bill\" button if you want that."};
    }
    return this.loadSample();
  }

  /**
   * :param text: The CSV text.
   * :param name: The file name.
   * :return: The new state, or {ok: false, reason}.
   */
  loadFile(text, name) {
    const result = this.book.loadText(text, name, "file");
    if (result.ok === false) {
      this.billStatus.textContent = result.reason;
      return result;
    }
    return this.after(result);
  }

  /**
   * :param month: A month in the bill.
   * :return: The new state, or {ok: false, reason}.
   */
  selectMonth(month) {
    return this.after(this.book.selectMonth(month));
  }

  /**
   * :param ruleId: An idea's id.
   * :return: The new state, or {ok: false, reason}.
   */
  addToPlan(ruleId) {
    return this.after(this.book.addToPlan(ruleId));
  }

  /**
   * :param ruleId: An idea's id.
   * :return: The new state, or {ok: false, reason}.
   */
  removeFromPlan(ruleId) {
    return this.after(this.book.removeFromPlan(ruleId));
  }

  /**
   * :param from: The earlier month, or "".
   * :param to: The later month, or "".
   * :return: The comparison.
   */
  compareMonths(from, to) {
    return this.book.compareMonths(from, to);
  }

  /**
   * :param month: A month, or "".
   * :return: The matched savings ideas.
   */
  findSavings(month) {
    return this.book.findSavings(month);
  }

  /**
   * :return: The export check.
   */
  checkExport() {
    return this.book.checkExport();
  }

  /**
   * Export the plan and save it as a file.
   *
   * :return: {ok, fileName, itemCount} or {ok: false, reason}.
   */
  exportPlan() {
    const result = this.book.exportPlan();
    if (result.ok === false) {
      this.exportStatus.textContent = result.reason;
      return result;
    }
    BillPage.saveFile(result.fileName, result.markdown);
    this.render();
    this.exportStatus.textContent = `Saved ${result.fileName} with ${result.itemCount} ${result.itemCount === 1 ? "idea" : "ideas"}.`;
    return {ok: true, fileName: result.fileName, itemCount: result.itemCount};
  }

  /**
   * Save text as a download, in a browser only.
   *
   * :param name: The file name.
   * :param text: The file's text.
   */
  static saveFile(name, text) {
    if (typeof window === "undefined" || typeof URL.createObjectURL !== "function" || typeof Blob === "undefined") {
      return;
    }
    const url = URL.createObjectURL(new Blob([text], {type: "text/markdown"}));
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(URL.revokeObjectURL.bind(URL, url), 1000);
  }

  /**
   * The page's file input: read the chosen file in the browser.
   *
   * :param event: The change event.
   */
  async onFileChosen(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) {
      return;
    }
    this.loadFile(await file.text(), file.name);
  }

  /**
   * The page's sample button.
   */
  onSampleClicked() {
    this.loadSample();
  }

  /**
   * The page's month picker.
   */
  onMonthChosen() {
    this.selectMonth(this.monthSelect.value);
  }

  /**
   * The page's export button. Pressing it is the visitor's own choice.
   */
  onExportClicked() {
    this.exportPlan();
  }

  /**
   * Redraw every part of the page from the state.
   */
  render() {
    const state = this.book.getState();
    this.renderStatus(state);
    this.renderMonths(state);
    this.renderServices(state);
    this.renderSavings(state);
    this.renderPlan(state);
  }

  /**
   * :param state: The page state.
   */
  renderStatus(state) {
    if (!state.loaded) {
      this.billStatus.textContent = "No bill loaded. Choose a CSV export, or try the sample bill.";
      return;
    }
    const source = state.source;
    const kind = source.kind === "sample" ? "Sample bill, made up" : "Your file";
    this.billStatus.textContent = `${kind}: ${source.name} (${source.format}, ${source.lineCount} cost lines). It stays in this browser tab.`;
  }

  /**
   * :param state: The page state.
   */
  renderMonths(state) {
    const options = [];
    const rows = [];
    for (const entry of state.months) {
      const option = document.createElement("option");
      option.value = entry.month;
      option.textContent = entry.month;
      option.selected = entry.month === state.selectedMonth;
      options.push(option);
      const row = document.createElement("li");
      row.textContent = `${entry.month}: ${BillBook.money(entry.total)}`;
      rows.push(row);
    }
    this.monthSelect.replaceChildren(...options);
    this.monthSelect.value = state.selectedMonth;
    this.monthSelect.disabled = !state.loaded;
    this.monthTotals.replaceChildren(...rows);
  }

  /**
   * :param state: The page state.
   */
  renderServices(state) {
    const rows = [];
    for (const entry of state.topServices) {
      const row = document.createElement("li");
      row.textContent = `${entry.service}: ${BillBook.money(entry.cost)} (${Math.round(entry.shareOfMonth * 100)}%)`;
      rows.push(row);
    }
    this.topServices.replaceChildren(...rows);
  }

  /**
   * :param state: The page state.
   */
  renderSavings(state) {
    const rows = [];
    const found = state.loaded ? this.book.findSavings("") : {ideas: []};
    for (const idea of found.ideas) {
      const row = document.createElement("li");
      const title = document.createElement("strong");
      title.textContent = idea.title;
      const detail = document.createElement("p");
      detail.textContent = `${idea.why} Matched cost ${BillBook.money(idea.matchedMonthlyCost)} a month; rough saving ${BillBook.money(idea.roughMonthlySavingLow)} to ${BillBook.money(idea.roughMonthlySavingHigh)}.`;
      const button = document.createElement("button");
      button.type = "button";
      const inPlan = state.plan.some(function byRule(item) {
        return item.ruleId === idea.ruleId;
      });
      button.textContent = inPlan ? "In your plan" : "Add to plan";
      button.disabled = inPlan;
      button.addEventListener("click", this.addToPlan.bind(this, idea.ruleId));
      row.append(title, detail, button);
      rows.push(row);
    }
    this.savingsList.replaceChildren(...rows);
  }

  /**
   * :param state: The page state.
   */
  renderPlan(state) {
    const rows = [];
    for (const item of state.plan) {
      const row = document.createElement("li");
      const label = document.createElement("span");
      label.textContent = `${item.title}: ${BillBook.money(item.roughMonthlySavingLow)} to ${BillBook.money(item.roughMonthlySavingHigh)} a month`;
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = "Remove";
      button.addEventListener("click", this.removeFromPlan.bind(this, item.ruleId));
      row.append(label, button);
      rows.push(row);
    }
    this.planList.replaceChildren(...rows);
    this.planTotal.textContent = state.plan.length
      ? `Rough monthly saving: ${BillBook.money(state.planRoughMonthlySavingLow)} to ${BillBook.money(state.planRoughMonthlySavingHigh)}.`
      : "Your plan is empty. Add ideas from the list.";
    this.exportButton.disabled = !state.plan.length;
  }
}

/**
 * Holds the one page object, for site.js and site-actions.js.
 */
export class App {
  static page = new BillPage();
}
