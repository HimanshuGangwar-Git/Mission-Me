// Bank statement CSV: reading the file, guessing the columns, and turning each line into a money row.
// Pure. The raw file is never stored, and only the columns the user maps are read.

export type DateFormat = "dd/mm/yyyy" | "dd-mm-yyyy" | "yyyy-mm-dd" | "dd-mmm-yyyy";

export const DATE_FORMAT_LABEL: Record<DateFormat, string> = {
  "dd/mm/yyyy": "31/12/2027",
  "dd-mm-yyyy": "31-12-2027",
  "yyyy-mm-dd": "2027-12-31",
  "dd-mmm-yyyy": "31-Dec-2027",
};

/**
 * signed: a minus sign (or "Dr") means money went out.
 * positive_out: a plus sign means money went out, for statements that list withdrawals as positive.
 */
export type AmountMode = "signed" | "positive_out";

export type ColumnMapping = {
  date: number | null;
  description: number | null;
  /** One column of signed amounts. Use this, or debit and credit, not both. */
  amount: number | null;
  debit: number | null;
  credit: number | null;
  balance: number | null;
  dateFormat: DateFormat;
  amountMode: AmountMode;
};

export type CsvRow = {
  /** Row number in the table: the header is row 1. Blank lines are not counted. */
  line: number;
  /** "YYYY-MM-DD", or null when the date could not be read. */
  date: string | null;
  description: string;
  /** "out" for money leaving the account, "in" for money arriving. Null when there is no amount. */
  direction: "out" | "in" | null;
  amountPaise: number;
  /** The running balance after this line, when the statement has one. */
  balancePaise: number | null;
  /** Why the row cannot be imported, or null. */
  error: string | null;
  /** True when the description looks like a transfer between your own accounts. */
  transferLike: boolean;
};

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

// Words that usually mean a transfer between your own accounts or a card payment.
const TRANSFER_PATTERN = /\b(transfer|tfr|trf|own a\/?c|to self|self transfer|cc payment|credit card payment|card payment)\b/i;

export function isTransferLike(description: string): boolean {
  return TRANSFER_PATTERN.test(description);
}

/** Reads CSV text: quoted fields, doubled quotes, commas or line breaks inside quotes, and a leading byte-order mark. */
export function parseCsv(text: string): string[][] {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src.charAt(i);
    if (inQuotes) {
      if (ch === '"') {
        if (src.charAt(i + 1) === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src.charAt(i + 1) === "\n") i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some((c) => c !== ""));
}

/** Suggests columns from the header names. The user can change every choice. */
export function suggestMapping(headers: string[], sampleDateValues: string[] = []): ColumnMapping {
  const names = headers.map((h) => h.toLowerCase().replace(/\s+/g, " ").trim());
  const find = (pattern: RegExp): number | null => {
    const index = names.findIndex((n) => pattern.test(n));
    return index === -1 ? null : index;
  };
  const date = find(/txn date|transaction date|tran date|posting date/) ?? find(/^date$/) ?? find(/value date/);
  const description = find(/narration|description|particulars|details|remarks/);
  const debit = find(/withdrawal|debit|paid out|money out/);
  const credit = find(/deposit|credit|received|money in/);
  const amount = debit === null && credit === null ? find(/^amount$|^transaction amount$|^amt$/) : null;
  const balance = find(/balance/);
  return {
    date,
    description,
    amount,
    debit,
    credit,
    balance,
    dateFormat: guessDateFormat(sampleDateValues),
    amountMode: "signed",
  };
}

export function guessDateFormat(samples: string[]): DateFormat {
  for (const s of samples.map((x) => x.trim())) {
    if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(s)) return "yyyy-mm-dd";
    if (/[A-Za-z]{3}/.test(s)) return "dd-mmm-yyyy";
    if (/^\d{1,2}-\d{1,2}-\d{2,4}$/.test(s)) return "dd-mm-yyyy";
    if (/^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(s)) return "dd/mm/yyyy";
  }
  return "dd/mm/yyyy";
}

function daysIn(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Reads a date in the chosen format. Returns "YYYY-MM-DD", or null when it is not a real date. */
export function parseDateText(text: string, format: DateFormat): string | null {
  const t = text.trim();
  let year = 0;
  let month = 0;
  let day = 0;
  if (format === "yyyy-mm-dd") {
    const m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (!m) return null;
    year = Number(m[1]);
    month = Number(m[2]);
    day = Number(m[3]);
  } else if (format === "dd-mmm-yyyy") {
    const m = t.match(/^(\d{1,2})[- ]([A-Za-z]{3})[- ](\d{2}|\d{4})$/);
    if (!m) return null;
    month = MONTHS.indexOf((m[2] ?? "").toLowerCase()) + 1;
    day = Number(m[1]);
    year = Number(m[3]);
  } else {
    const separator = format === "dd/mm/yyyy" ? "/" : "-";
    const m = t.split(separator);
    if (m.length !== 3 || !/^\d{1,2}$/.test(m[0] ?? "") || !/^\d{1,2}$/.test(m[1] ?? "") || !/^(\d{2}|\d{4})$/.test(m[2] ?? "")) {
      return null;
    }
    day = Number(m[0]);
    month = Number(m[1]);
    year = Number(m[2]);
  }
  if (year < 100) year += 2000;
  if (month < 1 || month > 12 || day < 1 || day > daysIn(year, month)) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Reads a rupee amount from a statement cell. Handles commas, ₹, brackets and "Dr" or "Cr". */
export function parseAmountText(text: string): { paise: number; negative: boolean } | null {
  let t = text.trim();
  if (t === "") return null;
  let negative = false;
  if (/^\(.*\)$/.test(t)) {
    negative = true;
    t = t.slice(1, -1);
  }
  const drCr = t.match(/\s*(dr|cr)\.?$/i);
  if (drCr) {
    if ((drCr[1] ?? "").toLowerCase() === "dr") negative = true;
    t = t.slice(0, drCr.index ?? t.length);
  }
  t = t.replace(/[₹,\s]/g, "").replace(/^rs\.?/i, "");
  if (t.startsWith("-")) {
    negative = true;
    t = t.slice(1);
  } else if (t.startsWith("+")) {
    t = t.slice(1);
  }
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const [whole = "0", frac = ""] = t.split(".");
  const paise = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  return Number.isSafeInteger(paise) ? { paise, negative } : null;
}

/**
 * Turns the table into rows. The first line is the header and is not a row.
 * Each row either has a date, a description and an amount, or an error that says what is missing.
 */
export function buildRows(table: string[][], mapping: ColumnMapping): CsvRow[] {
  const rows: CsvRow[] = [];
  for (let i = 1; i < table.length; i++) {
    const cells = table[i] ?? [];
    const line = i + 1;
    const cell = (index: number | null): string => (index === null ? "" : (cells[index] ?? "").trim());

    const dateText = cell(mapping.date);
    const date = dateText === "" ? null : parseDateText(dateText, mapping.dateFormat);
    const description = cell(mapping.description);

    let direction: CsvRow["direction"] = null;
    let amountPaise = 0;
    let error: string | null = null;

    if (mapping.amount !== null) {
      const text = cell(mapping.amount);
      const parsed = parseAmountText(text);
      if (parsed === null) {
        error = text === "" ? "No amount" : "Amount not recognised";
      } else {
        amountPaise = parsed.paise;
        const out = mapping.amountMode === "signed" ? parsed.negative : !parsed.negative;
        direction = out ? "out" : "in";
      }
    } else {
      const debitText = cell(mapping.debit);
      const creditText = cell(mapping.credit);
      const debit = debitText === "" ? null : parseAmountText(debitText);
      const credit = creditText === "" ? null : parseAmountText(creditText);
      const debitPaise = debit?.paise ?? 0;
      const creditPaise = credit?.paise ?? 0;
      if ((debitText !== "" && debit === null) || (creditText !== "" && credit === null)) {
        error = "Amount not recognised";
      } else if (debit === null && credit === null) {
        error = "No amount";
      } else if (debitPaise > 0 && creditPaise > 0) {
        error = "Both debit and credit have amounts";
      } else if (creditPaise > 0) {
        direction = "in";
        amountPaise = creditPaise;
      } else {
        // A debit, or a zero. A zero stays a row with no money, and the import skips it.
        direction = "out";
        amountPaise = debitPaise;
      }
    }

    if (date === null && error === null) error = "Date not recognised";
    const balanceText = cell(mapping.balance);
    const balance = balanceText === "" ? null : parseAmountText(balanceText);

    rows.push({
      line,
      date,
      description,
      direction,
      amountPaise,
      balancePaise: balance ? (balance.negative ? -balance.paise : balance.paise) : null,
      error: error ?? (date === null ? "Date not recognised" : null),
      transferLike: isTransferLike(description),
    });
  }
  return rows;
}
