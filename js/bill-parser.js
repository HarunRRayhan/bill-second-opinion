// Reads an AWS bill export in the browser and turns it into plain cost lines.
// Nothing here sends data anywhere: the page keeps the lines, and only totals reach
// the assistant.

/**
 * Parses CSV text and recognises the AWS export formats the site supports.
 */
export class BillParser {
  /**
   * The formats the site reads, for messages and the page's help text.
   */
  static FORMATS = [
    "Cost and Usage Report 2.0 (line_item_* columns)",
    "Legacy Cost and Usage Report (lineItem/* columns)",
    "Cost Explorer CSV download (one column per service)",
    "Simple table with Month, Service, UsageType and Cost columns",
  ];

  /**
   * Most lines kept from one file, so a huge report cannot freeze the page.
   */
  static MAX_ROWS = 500000;

  /**
   * Split CSV text into rows of cells. Handles quoted cells, doubled quotes and CRLF.
   *
   * :param text: The CSV text.
   * :return: A list of rows, each a list of strings.
   */
  static splitCsv(text) {
    const rows = [];
    let row = [];
    let cell = "";
    let quoted = false;
    const source = text.replace(/^\uFEFF/, "");
    for (let index = 0; index < source.length; index += 1) {
      const char = source[index];
      if (quoted) {
        if (char === "\"" && source[index + 1] === "\"") {
          cell += "\"";
          index += 1;
        } else if (char === "\"") {
          quoted = false;
        } else {
          cell += char;
        }
      } else if (char === "\"") {
        quoted = true;
      } else if (char === ",") {
        row.push(cell);
        cell = "";
      } else if (char === "\n" || char === "\r") {
        if (char === "\r" && source[index + 1] === "\n") {
          index += 1;
        }
        row.push(cell);
        rows.push(row);
        row = [];
        cell = "";
      } else {
        cell += char;
      }
    }
    if (cell !== "" || row.length) {
      row.push(cell);
      rows.push(row);
    }
    return rows.filter(BillParser.hasContent);
  }

  /**
   * Tell whether a row has any non-blank cell.
   *
   * :param row: A list of cells.
   * :return: True when some cell has text.
   */
  static hasContent(row) {
    return row.some(BillParser.notBlank);
  }

  /**
   * :param cell: A cell.
   * :return: True when the cell has text.
   */
  static notBlank(cell) {
    return String(cell).trim() !== "";
  }

  /**
   * Turn a number cell into a number, accepting "$1,234.50" and "(12.00)".
   *
   * :param cell: The cell text.
   * :return: The number, or NaN.
   */
  static toNumber(cell) {
    let text = String(cell).trim();
    let sign = 1;
    if (/^\(.*\)$/.test(text)) {
      sign = -1;
      text = text.slice(1, -1);
    }
    text = text.replace(/[$,\s]/g, "");
    if (text === "") {
      return NaN;
    }
    return sign * Number(text);
  }

  /**
   * Turn a date cell into a month, "YYYY-MM".
   *
   * :param cell: A date such as 2026-10-01, 2026-10-01T00:00:00Z or 2026-10.
   * :return: The month, or "" when the cell is not a date.
   */
  static toMonth(cell) {
    const match = /^(\d{4})-(\d{2})/.exec(String(cell).trim());
    return match ? `${match[1]}-${match[2]}` : "";
  }

  /**
   * Parse a bill export.
   *
   * :param text: The CSV text of the file.
   * :return: {ok: true, format, lines, skipped} or {ok: false, reason}.
   */
  static parse(text) {
    if (typeof text !== "string" || text.trim() === "") {
      return {ok: false, reason: "The file is empty."};
    }
    const rows = BillParser.splitCsv(text);
    if (rows.length < 2) {
      return {ok: false, reason: "The file has no cost rows under its header."};
    }
    if (rows.length > BillParser.MAX_ROWS) {
      return {ok: false, reason: `The file has more than ${BillParser.MAX_ROWS} rows. Export one to three months, or a monthly summary.`};
    }
    const header = rows[0].map(BillParser.cleanHeader);
    const body = rows.slice(1);
    const readers = [BillParser.readCur2, BillParser.readCurLegacy, BillParser.readSimple, BillParser.readCostExplorer];
    for (const reader of readers) {
      const result = reader(header, body);
      if (result) {
        if (!result.lines.length) {
          return {ok: false, reason: `This looks like a ${result.format} file, but no row had a month and a cost.`};
        }
        return {ok: true, ...result};
      }
    }
    return {ok: false, reason: `This file is not a format the site reads. It reads: ${BillParser.FORMATS.join("; ")}.`};
  }

  /**
   * :param cell: A header cell.
   * :return: The header trimmed, with no quotes or byte-order mark.
   */
  static cleanHeader(cell) {
    return String(cell).replace(/^\uFEFF/, "").trim();
  }

  /**
   * Read rows by named columns into cost lines.
   *
   * :param body: The rows under the header.
   * :param columns: Column indexes: month, service, usageType, cost and optional fallbacks.
   * :param format: The format's name.
   * :return: {format, lines, skipped}.
   */
  static readColumns(body, columns, format) {
    const lines = [];
    let skipped = 0;
    for (const row of body) {
      const month = BillParser.toMonth(row[columns.month] ?? "");
      const cost = BillParser.toNumber(row[columns.cost] ?? "");
      let service = String(row[columns.service] ?? "").trim();
      if (!service && columns.serviceFallback !== undefined) {
        service = String(row[columns.serviceFallback] ?? "").trim();
      }
      if (!month || Number.isNaN(cost)) {
        skipped += 1;
        continue;
      }
      lines.push({
        month: month,
        service: service || "Other",
        usageType: columns.usageType === undefined ? "" : String(row[columns.usageType] ?? "").trim(),
        cost: cost,
      });
    }
    return {format: format, lines: lines, skipped: skipped};
  }

  /**
   * Read a Cost and Usage Report 2.0 export.
   *
   * :param header: The header cells.
   * :param body: The rows under the header.
   * :return: The result, or null when the header does not match.
   */
  static readCur2(header, body) {
    const month = header.indexOf("line_item_usage_start_date");
    const cost = header.indexOf("line_item_unblended_cost");
    const product = header.indexOf("line_item_product_code");
    if (month < 0 || cost < 0 || product < 0) {
      return null;
    }
    return BillParser.readColumns(body, {
      month: month,
      cost: cost,
      service: product,
      usageType: BillParser.optional(header.indexOf("line_item_usage_type")),
    }, "Cost and Usage Report 2.0");
  }

  /**
   * Read a legacy Cost and Usage Report export.
   *
   * :param header: The header cells.
   * :param body: The rows under the header.
   * :return: The result, or null when the header does not match.
   */
  static readCurLegacy(header, body) {
    const month = header.indexOf("lineItem/UsageStartDate");
    const cost = header.indexOf("lineItem/UnblendedCost");
    const product = header.indexOf("lineItem/ProductCode");
    if (month < 0 || cost < 0 || product < 0) {
      return null;
    }
    return BillParser.readColumns(body, {
      month: month,
      cost: cost,
      service: product,
      usageType: BillParser.optional(header.indexOf("lineItem/UsageType")),
    }, "legacy Cost and Usage Report");
  }

  /**
   * Read a simple long table: Month, Service, UsageType (optional), Cost.
   *
   * :param header: The header cells.
   * :param body: The rows under the header.
   * :return: The result, or null when the header does not match.
   */
  static readSimple(header, body) {
    const lower = header.map(BillParser.lower);
    const month = lower.indexOf("month");
    const service = lower.indexOf("service");
    const cost = lower.findIndex(BillParser.isCostHeader);
    if (month < 0 || service < 0 || cost < 0) {
      return null;
    }
    return BillParser.readColumns(body, {
      month: month,
      cost: cost,
      service: service,
      usageType: BillParser.optional(lower.findIndex(BillParser.isUsageTypeHeader)),
    }, "simple monthly table");
  }

  /**
   * Read a Cost Explorer CSV download: a first column of dates, then one column per
   * service whose header ends in "($)", and rows such as "Service total" to skip.
   *
   * :param header: The header cells.
   * :param body: The rows under the header.
   * :return: The result, or null when the header does not match.
   */
  static readCostExplorer(header, body) {
    const serviceColumns = [];
    for (let index = 1; index < header.length; index += 1) {
      const name = header[index];
      if (/\(\$\)$/.test(name) && !/^total costs/i.test(name)) {
        serviceColumns.push({index: index, service: name.replace(/\s*\(\$\)$/, "").trim()});
      }
    }
    if (!serviceColumns.length) {
      return null;
    }
    const lines = [];
    let skipped = 0;
    for (const row of body) {
      const month = BillParser.toMonth(row[0] ?? "");
      if (!month) {
        skipped += 1;
        continue;
      }
      for (const column of serviceColumns) {
        const cost = BillParser.toNumber(row[column.index] ?? "");
        if (!Number.isNaN(cost) && cost !== 0) {
          lines.push({month: month, service: column.service, usageType: "", cost: cost});
        }
      }
    }
    return {format: "Cost Explorer CSV download", lines: lines, skipped: skipped};
  }

  /**
   * :param index: A column index, or -1.
   * :return: The index, or undefined when the column is missing.
   */
  static optional(index) {
    return index < 0 ? undefined : index;
  }

  /**
   * :param cell: A header cell.
   * :return: The cell in lower case.
   */
  static lower(cell) {
    return cell.toLowerCase();
  }

  /**
   * :param cell: A lower-case header cell.
   * :return: True for a cost column such as "cost" or "cost (usd)".
   */
  static isCostHeader(cell) {
    return cell === "cost" || cell.startsWith("cost ") || cell === "amount" || cell === "unblendedcost";
  }

  /**
   * :param cell: A lower-case header cell.
   * :return: True for a usage type column.
   */
  static isUsageTypeHeader(cell) {
    return cell === "usagetype" || cell === "usage type" || cell === "usage_type";
  }
}
