import { describe, expect, it } from "vitest";
import {
  buildRows,
  guessDateFormat,
  isTransferLike,
  parseAmountText,
  parseCsv,
  parseDateText,
  suggestMapping,
  type ColumnMapping,
} from "@/lib/finance/csv";
import { fingerprintRows, normalizeDescription, planImport } from "@/lib/finance/importPlan";

const HEADER = "Txn Date,Narration,Withdrawal Amt.,Deposit Amt.,Closing Balance";
const WITH_BALANCE: ColumnMapping = {
  date: 0,
  description: 1,
  amount: null,
  debit: 2,
  credit: 3,
  balance: 4,
  dateFormat: "dd/mm/yyyy",
  amountMode: "signed",
};
const NO_BALANCE: ColumnMapping = { ...WITH_BALANCE, balance: null };

// Line 1 is the header. Line 5 is a transfer to your own savings, so it is skipped by default.
const STATEMENT = [
  HEADER,
  "01/01/2027,UPI/SWIGGY/food,250.00,,9750.00",
  "01/01/2027,UPI/SWIGGY/food,250.00,,9500.00",
  "02/01/2027,SALARY JAN,,50000.00,59500.00",
  "03/01/2027,IMPS TRANSFER TO SAVINGS,5000.00,,54500.00",
  "04/01/2027,UPI/CHAI,20.00,,54480.00",
].join("\r\n");

const categoryFor = () => "Food";

function rowsOf(text: string, mapping: ColumnMapping = WITH_BALANCE) {
  return buildRows(parseCsv(text), mapping);
}

function plan(text: string, existing: Set<string>, accountId = "acc-bank", decisions?: Map<number, "import" | "skip">, mapping = WITH_BALANCE) {
  return planImport({ rows: rowsOf(text, mapping), accountId, existing, decisions, categoryFor });
}

describe("reading the CSV file", () => {
  it("handles a byte-order mark, CRLF line endings, quoted commas, doubled quotes and line breaks inside quotes", () => {
    const text = '\uFEFFTxn Date,Narration,Amount\r\n01/01/2027,"UPI, SWIGGY ""food""",250.00\r\n\r\n02/01/2027,"Line one\nLine two",10\r\n';
    expect(parseCsv(text)).toEqual([
      ["Txn Date", "Narration", "Amount"],
      ["01/01/2027", 'UPI, SWIGGY "food"', "250.00"],
      ["02/01/2027", "Line one\nLine two", "10"],
    ]);
  });

  it("keeps a last line that has no line break at the end", () => {
    expect(parseCsv("a,b\n1,2")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });
});

describe("reading dates", () => {
  it("reads each supported format into YYYY-MM-DD", () => {
    expect(parseDateText("05/01/2027", "dd/mm/yyyy")).toBe("2027-01-05");
    expect(parseDateText("5/1/27", "dd/mm/yyyy")).toBe("2027-01-05");
    expect(parseDateText("05-01-2027", "dd-mm-yyyy")).toBe("2027-01-05");
    expect(parseDateText("2027-01-05", "yyyy-mm-dd")).toBe("2027-01-05");
    expect(parseDateText("05-Jan-2027", "dd-mmm-yyyy")).toBe("2027-01-05");
    expect(parseDateText("05 Jan 27", "dd-mmm-yyyy")).toBe("2027-01-05");
  });

  it("rejects dates that do not exist or do not match the format", () => {
    expect(parseDateText("31/02/2027", "dd/mm/yyyy")).toBeNull();
    expect(parseDateText("29/02/2027", "dd/mm/yyyy")).toBeNull();
    expect(parseDateText("29/02/2028", "dd/mm/yyyy")).toBe("2028-02-29");
    expect(parseDateText("13/01/2027", "dd/mm/yyyy")).toBe("2027-01-13");
    expect(parseDateText("01/13/2027", "dd/mm/yyyy")).toBeNull();
    expect(parseDateText("01-01-2027", "dd/mm/yyyy")).toBeNull();
    expect(parseDateText("2027-01-05", "dd/mm/yyyy")).toBeNull();
  });

  it("guesses the format from sample dates", () => {
    expect(guessDateFormat(["2027-01-05"])).toBe("yyyy-mm-dd");
    expect(guessDateFormat(["05-Jan-2027"])).toBe("dd-mmm-yyyy");
    expect(guessDateFormat(["05-01-2027"])).toBe("dd-mm-yyyy");
    expect(guessDateFormat(["05/01/2027"])).toBe("dd/mm/yyyy");
  });
});

describe("reading amounts", () => {
  it("reads Indian grouping, the rupee sign and Rs", () => {
    expect(parseAmountText("1,25,000.00")).toEqual({ paise: 12500000, negative: false });
    expect(parseAmountText("₹ 1,250.5")).toEqual({ paise: 125050, negative: false });
    expect(parseAmountText("Rs. 500")).toEqual({ paise: 50000, negative: false });
  });

  it("reads Dr and brackets as money out, and Cr as money in", () => {
    expect(parseAmountText("250 Dr")).toEqual({ paise: 25000, negative: true });
    expect(parseAmountText("(1,000.00)")).toEqual({ paise: 100000, negative: true });
    expect(parseAmountText("-99")).toEqual({ paise: 9900, negative: true });
    expect(parseAmountText("500 Cr")).toEqual({ paise: 50000, negative: false });
  });

  it("rejects text, empty cells and more than two decimals", () => {
    expect(parseAmountText("abc")).toBeNull();
    expect(parseAmountText("")).toBeNull();
    expect(parseAmountText("1.234")).toBeNull();
  });
});

describe("suggesting columns", () => {
  it("matches the common Indian bank headings", () => {
    expect(suggestMapping(["Txn Date", "Narration", "Chq./Ref.No.", "Withdrawal Amt.", "Deposit Amt.", "Closing Balance"])).toMatchObject({
      date: 0,
      description: 1,
      debit: 3,
      credit: 4,
      balance: 5,
      amount: null,
    });
    expect(
      suggestMapping(["S No.", "Value Date", "Transaction Date", "Cheque Number", "Transaction Remarks", "Withdrawal Amount (INR )", "Deposit Amount (INR )", "Balance (INR )"]),
    ).toMatchObject({ date: 2, description: 4, debit: 5, credit: 6, balance: 7 });
    expect(suggestMapping(["Date", "Description", "Amount", "Balance"])).toMatchObject({ date: 0, description: 1, amount: 2, balance: 3 });
  });

  it("uses one amount column only when there are no debit or credit columns", () => {
    expect(suggestMapping(["Date", "Description", "Debit", "Credit"]).amount).toBeNull();
  });
});

describe("turning lines into rows", () => {
  it("numbers the first data line 2 and reads debit and credit", () => {
    const rows = rowsOf(STATEMENT);
    expect(rows.map((r) => r.line)).toEqual([2, 3, 4, 5, 6]);
    expect(rows[0]).toMatchObject({ date: "2027-01-01", direction: "out", amountPaise: 25000, balancePaise: 975000, error: null });
    expect(rows[2]).toMatchObject({ direction: "in", amountPaise: 5000000, description: "SALARY JAN" });
  });

  it("flags transfer-like descriptions", () => {
    expect(isTransferLike("IMPS TRANSFER TO SAVINGS")).toBe(true);
    expect(isTransferLike("NEFT/own a/c")).toBe(true);
    expect(isTransferLike("CC PAYMENT HDFC")).toBe(true);
    expect(isTransferLike("UPI SWIGGY")).toBe(false);
  });

  it("reports rows that cannot be read, with the reason", () => {
    const text = [HEADER, "01/01/2027,UPI/CHAI,abc,,9980.00", "31/02/2027,UPI/TEA,15.00,,9965.00", "01/01/2027,UPI/X,,,9950.00"].join("\n");
    expect(rowsOf(text).map((r) => r.error)).toEqual(["Amount not recognised", "Date not recognised", "No amount"]);
  });

  it("reports a line that has both a debit and a credit", () => {
    expect(rowsOf([HEADER, "01/01/2027,X,10.00,20.00,100.00"].join("\n"))[0]?.error).toBe("Both debit and credit have amounts");
  });

  it("reads a signed amount column, where a minus sign means money out", () => {
    const mapping: ColumnMapping = { date: 0, description: 1, amount: 2, debit: null, credit: null, balance: null, dateFormat: "dd/mm/yyyy", amountMode: "signed" };
    const rows = rowsOf(["Date,Desc,Amount", "01/01/2027,A,-500", "01/01/2027,B,500", "01/01/2027,C,0"].join("\n"), mapping);
    expect(rows.map((r) => [r.direction, r.amountPaise])).toEqual([
      ["out", 50000],
      ["in", 50000],
      ["in", 0],
    ]);
  });

  it("reads a positive-out amount column, where a plus sign means money out", () => {
    const mapping: ColumnMapping = { date: 0, description: 1, amount: 2, debit: null, credit: null, balance: null, dateFormat: "dd/mm/yyyy", amountMode: "positive_out" };
    const rows = rowsOf(["Date,Desc,Amount", "01/01/2027,A,500"].join("\n"), mapping);
    expect(rows[0]).toMatchObject({ direction: "out", amountPaise: 50000 });
  });
});

describe("importing a statement", () => {
  it("importing the same CSV twice creates no duplicates", () => {
    const first = plan(STATEMENT, new Set());
    expect(first.rows.map((r) => r.line)).toEqual([2, 3, 4, 6]);
    expect(first.skipped).toBe(1);
    expect(first.duplicates).toBe(0);

    const stored = new Set(first.rows.map((r) => r.fingerprint));
    const second = plan(STATEMENT, stored);
    expect(second.rows).toHaveLength(0);
    expect(second.duplicates).toBe(4);
    expect(second.skipped).toBe(1);
  });

  it("keeps two identical purchases on the same day when the statement has no balance column", () => {
    const first = planImport({ rows: rowsOf(STATEMENT, NO_BALANCE), accountId: "acc-bank", existing: new Set(), categoryFor });
    const swiggy = first.rows.filter((r) => r.line === 2 || r.line === 3);
    expect(swiggy).toHaveLength(2);
    expect(swiggy[0]?.fingerprint).not.toBe(swiggy[1]?.fingerprint);

    const stored = new Set(first.rows.map((r) => r.fingerprint));
    const second = planImport({ rows: rowsOf(STATEMENT, NO_BALANCE), accountId: "acc-bank", existing: stored, categoryFor });
    expect(second.rows).toHaveLength(0);
  });

  it("an overlapping statement adds only the lines that are new", () => {
    const firstHalf = [HEADER, "01/01/2027,UPI/CHAI,20.00,,9980.00", "05/01/2027,UPI/TEA,15.00,,9965.00", "10/01/2027,UPI/BOOKS,300.00,,9665.00"].join("\n");
    const secondHalf = [HEADER, "05/01/2027,UPI/TEA,15.00,,9965.00", "10/01/2027,UPI/BOOKS,300.00,,9665.00", "12/01/2027,UPI/BUS,40.00,,9625.00"].join("\n");

    const first = plan(firstHalf, new Set());
    expect(first.rows).toHaveLength(3);

    const second = plan(secondHalf, new Set(first.rows.map((r) => r.fingerprint)));
    expect(second.duplicates).toBe(2);
    expect(second.rows.map((r) => r.description)).toEqual(["UPI/BUS"]);
  });

  it("the same transaction in two different accounts is not a duplicate", () => {
    const bank = plan(STATEMENT, new Set(), "acc-bank");
    const card = plan(STATEMENT, new Set(bank.rows.map((r) => r.fingerprint)), "acc-card");
    expect(card.rows).toHaveLength(bank.rows.length);
    expect(card.duplicates).toBe(0);
  });

  it("the same line in a different case or spacing is still a duplicate", () => {
    const a = [HEADER, "01/01/2027,UPI  SWIGGY  ,250.00,,9750.00"].join("\n");
    const b = [HEADER, "01/01/2027,upi swiggy,250.00,,9750.00"].join("\n");
    const first = plan(a, new Set());
    expect(plan(b, new Set(first.rows.map((r) => r.fingerprint))).rows).toHaveLength(0);
    expect(normalizeDescription("  UPI  SWIGGY  ")).toBe(normalizeDescription("upi swiggy"));
  });

  it("skipping a line does not change any other line's fingerprint, and importing it later adds only that line", () => {
    const all = plan(STATEMENT, new Set());
    const skipSalary = plan(STATEMENT, new Set(), "acc-bank", new Map([[4, "skip"]]));
    const fingerprintByLine = new Map<number, string>(all.rows.map((r) => [r.line, r.fingerprint] as [number, string]));
    for (const r of skipSalary.rows) expect(r.fingerprint).toBe(fingerprintByLine.get(r.line));

    const later = plan(STATEMENT, new Set(skipSalary.rows.map((r) => r.fingerprint)));
    expect(later.rows.map((r) => r.line)).toEqual([4]);
  });

  it("transfer-like lines are skipped by default and imported when you choose", () => {
    const chosen = plan(STATEMENT, new Set(), "acc-bank", new Map([[5, "import"]]));
    const line = chosen.rows.find((r) => r.line === 5);
    expect(line).toMatchObject({ kind: "expense", amountPaise: 500000 });
    expect(chosen.skipped).toBe(0);
  });

  it("lines that cannot be read are listed and never imported", () => {
    const text = [HEADER, "01/01/2027,UPI/CHAI,abc,,9980.00", "31/02/2027,UPI/TEA,15.00,,9965.00", "02/01/2027,UPI/BUS,40.00,,9925.00"].join("\n");
    const result = plan(text, new Set());
    expect(result.errors.map((e) => [e.line, e.error])).toEqual([
      [2, "Amount not recognised"],
      [3, "Date not recognised"],
    ]);
    expect(result.rows.map((r) => r.line)).toEqual([4]);
  });

  it("zero amounts are skipped, not imported", () => {
    const result = plan([HEADER, "01/01/2027,UPI/NOTHING,0.00,,9980.00"].join("\n"), new Set());
    expect(result.rows).toHaveLength(0);
    expect(result.skipped).toBe(1);
    expect(result.errors).toHaveLength(0);
  });

  it("income is stored as income in the Income category, and expenses use the suggested category", () => {
    const result = plan(STATEMENT, new Set());
    expect(result.rows.find((r) => r.description === "SALARY JAN")).toMatchObject({ kind: "income", category: "Income" });
    expect(result.rows.find((r) => r.description === "UPI/CHAI")).toMatchObject({ kind: "expense", category: "Food" });
  });

  it("the fingerprints do not depend on the order of the rows in the file", () => {
    const rows = rowsOf(STATEMENT);
    const forward = new Set(fingerprintRows(rows, "acc-bank").map((f) => f.fingerprint));
    const backward = new Set(fingerprintRows([...rows].reverse(), "acc-bank").map((f) => f.fingerprint));
    expect(backward).toEqual(forward);
  });
});
