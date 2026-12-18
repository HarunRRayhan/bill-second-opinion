// Registers Bill Second Opinion's operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
// Every action wraps a BillPage method, so the assistant and the page share one set of
// rules. None of them passes the bill's raw lines to the model: only totals.
import { App } from "./js/app.js";
import { Playbook } from "./js/playbook.js";

/**
 * Describes the site's operations as actions the agents can call.
 */
class SiteActions {
  /**
   * Register every site action with the runtime.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(SiteActions.readStateAction());
    actions.register(SiteActions.compareMonthsAction());
    actions.register(SiteActions.findSavingsAction());
    actions.register(SiteActions.loadSampleAction());
    actions.register(SiteActions.selectMonthAction());
    actions.register(SiteActions.addToPlanAction());
    actions.register(SiteActions.clearPlanIdeaAction());
    actions.register(SiteActions.exportPlanAction());
  }

  /**
   * :param description: What the month means for this action.
   * :return: The schema of an optional month argument.
   */
  static monthSchema(description) {
    return {
      type: "string",
      minLength: 7,
      maxLength: 7,
      description: description,
    };
  }

  /**
   * :param description: What the idea is for this action.
   * :return: The schema of a playbook idea id.
   */
  static ruleSchema(description) {
    return {
      type: "string",
      enum: Playbook.ruleIds(),
      description: description,
    };
  }

  /**
   * :return: The read action for the page state.
   */
  static readStateAction() {
    return {
      name: "get_bill_state",
      description: "Read what the page shows: whether a bill is loaded and which (sample or the visitor's own file), its months with totals, the chosen month, its largest services with their share, the savings plan with rough savings, the last download and the page version. Amounts are USD. Changes nothing. Call it before answering about the bill or the plan, and again in each turn that needs it: the visitor can also use the page.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: SiteActions.readState,
    };
  }

  /**
   * :return: The page state.
   */
  static readState() {
    return App.page.getState();
  }

  /**
   * :return: The read action that compares two months.
   */
  static compareMonthsAction() {
    return {
      name: "compare_months",
      description: "Compare two months of the loaded bill: both totals, the change, and the services and usage types that moved most. Changes nothing. Call it when the visitor asks what changed or why the bill went up or down. Leave both months out to compare the chosen month with the one before it.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          from: SiteActions.monthSchema("The earlier month as YYYY-MM, from website_get_bill_state. Leave out for the month before 'to'."),
          to: SiteActions.monthSchema("The later month as YYYY-MM, from website_get_bill_state. Leave out for the chosen month."),
        },
      },
      execute: SiteActions.compareMonths,
    };
  }

  /**
   * :param args: The validated arguments.
   * :return: The comparison.
   */
  static compareMonths(args) {
    return App.page.compareMonths(args.from || "", args.to || "");
  }

  /**
   * :return: The read action that matches the savings playbook.
   */
  static findSavingsAction() {
    return {
      name: "find_savings",
      description: "Match the site's savings playbook against one month of the loaded bill. Returns each idea that applies, with its id, the services and cost it matched, a rough monthly saving range, why it helps and the steps, largest first. The ranges are rough guides, not quotes: say so. Changes nothing.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          month: SiteActions.monthSchema("The month as YYYY-MM, from website_get_bill_state. Leave out for the chosen month."),
        },
      },
      execute: SiteActions.findSavings,
    };
  }

  /**
   * :param args: The validated arguments.
   * :return: The matched ideas.
   */
  static findSavings(args) {
    return App.page.findSavings(args.month || "");
  }

  /**
   * :return: The write action that loads the sample bill.
   */
  static loadSampleAction() {
    return {
      name: "load_sample_bill",
      description: "Call it only when the visitor asks to try the sample. Loads the site's made-up sample bill (three months) into the page, with an empty plan. It refuses when the visitor's own file is loaded. Returns the new state. The visitor's own file can only be loaded with the page's file picker: you cannot read or load files.",
      effect: "write",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: SiteActions.loadSample,
    };
  }

  /**
   * :return: The new state, or {ok: false, reason}.
   */
  static loadSample() {
    return App.page.loadSampleForAssistant();
  }

  /**
   * :return: The write action that chooses the month.
   */
  static selectMonthAction() {
    return {
      name: "select_month",
      description: "Call it only when the visitor asks to look at another month. Shows that month's summary, ideas and plan savings on the page. Returns the new state with its version, or ok false with a reason.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["month"],
        properties: {
          month: SiteActions.monthSchema("A month as YYYY-MM from website_get_bill_state."),
        },
      },
      execute: SiteActions.selectMonth,
    };
  }

  /**
   * :param args: The validated arguments.
   * :return: The new state, or {ok: false, reason}.
   */
  static selectMonth(args) {
    return App.page.selectMonth(args.month);
  }

  /**
   * :return: The write action that adds an idea to the plan.
   */
  static addToPlanAction() {
    return {
      name: "add_to_plan",
      description: "Call it only when the visitor asks to add an idea to their plan, with a ruleId from website_find_savings for the chosen month. Adds it to the plan on the page, keeping the others. Returns the new state with its version, or ok false with a reason. Downloads nothing.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["ruleId"],
        properties: {
          ruleId: SiteActions.ruleSchema("The idea's ruleId from website_find_savings."),
        },
      },
      execute: SiteActions.addToPlan,
    };
  }

  /**
   * :param args: The validated arguments.
   * :return: The new state, or {ok: false, reason}.
   */
  static addToPlan(args) {
    return App.page.addToPlan(args.ruleId);
  }

  /**
   * :return: The write action that takes an idea out of the plan.
   */
  static clearPlanIdeaAction() {
    return {
      name: "clear_plan_idea",
      description: "Call it only when the visitor asks to take an idea out of their plan, with a ruleId from the plan in website_get_bill_state. Returns the new state with its version, or ok false with a reason.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["ruleId"],
        properties: {
          ruleId: SiteActions.ruleSchema("The ruleId of an idea in the plan."),
        },
      },
      execute: SiteActions.removeFromPlan,
    };
  }

  /**
   * :param args: The validated arguments.
   * :return: The new state, or {ok: false, reason}.
   */
  static removeFromPlan(args) {
    return App.page.removeFromPlan(args.ruleId);
  }

  /**
   * :return: The irreversible action that downloads the plan.
   */
  static exportPlanAction() {
    return {
      name: "export_plan",
      description: "Download the savings plan as it is on the page now to the visitor's computer, as a Markdown checklist. Call it only when the visitor asks to download or save the plan. The browser shows the visitor the plan's ideas and asks them to confirm. The site refuses an empty plan. Returns the file name and how many ideas it holds.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: SiteActions.exportPlan,
    };
  }

  /**
   * :return: {ok, fileName, itemCount} or {ok: false, reason}.
   */
  static exportPlan() {
    return App.page.exportPlan();
  }
}

// The runtime calls the module's registerActions export.
export const registerActions = SiteActions.registerActions;
