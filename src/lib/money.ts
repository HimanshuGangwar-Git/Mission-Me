// Money is stored as whole paise (integers). Never use floats for stored values.

/** Formats paise as Indian rupees with Indian digit grouping: 12500000 -> "₹1,25,000". */
export function formatINR(paise: number, options: { showPaise?: boolean } = {}): string {
  if (!Number.isInteger(paise)) throw new Error("Money must be whole paise");
  const negative = paise < 0;
  const abs = Math.abs(paise);
  const rupees = Math.floor(abs / 100);
  const remainder = abs % 100;
  const showPaise = options.showPaise ?? remainder !== 0;

  const digits = String(rupees);
  let grouped: string;
  if (digits.length <= 3) {
    grouped = digits;
  } else {
    const last3 = digits.slice(-3);
    const rest = digits.slice(0, -3);
    grouped = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ",") + "," + last3;
  }
  const body = showPaise ? `${grouped}.${String(remainder).padStart(2, "0")}` : grouped;
  return `${negative ? "−" : ""}₹${body}`;
}

/**
 * Parses a user-typed rupee amount ("250", "1250.5", "₹1,250") into paise.
 * Returns null when the text is not a valid positive amount with at most 2 decimals.
 */
export function parseRupeesToPaise(text: string): number | null {
  const cleaned = text.replace(/[₹,\s]/g, "").replace(/^rs\.?/i, "");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole, frac = ""] = cleaned.split(".");
  const paise = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  return Number.isSafeInteger(paise) ? paise : null;
}
