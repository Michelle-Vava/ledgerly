/**
 * Fixed-rate loan amortisation, to the cent.
 *
 * The monthly payment is the standard annuity formula, rounded to the cent.
 * Each month's interest is the remaining balance times the monthly rate,
 * rounded to the cent; the rest of the payment reduces the balance. The final
 * payment absorbs the rounding, so the loan ends at exactly zero, which a
 * naive "payment × months" calculation never does.
 */

export interface LoanTerms {
  /** Minor units borrowed. */
  principal: number;
  /** Annual percentage rate in basis points: 7.9% is 790. */
  aprBps: number;
  termMonths: number;
}

export interface LoanMonth {
  /** 1 for the first payment. */
  n: number;
  payment: number;
  interest: number;
  principal: number;
  /** Balance left after this payment. */
  balance: number;
}

export interface Amortisation {
  payment: number;
  months: LoanMonth[];
  totalInterest: number;
  totalPaid: number;
}

export function validateLoan(terms: LoanTerms): string | null {
  if (!Number.isSafeInteger(terms.principal) || terms.principal <= 0) return "Enter how much you'd borrow.";
  if (!Number.isInteger(terms.aprBps) || terms.aprBps < 0 || terms.aprBps > 10_000) return "Use an interest rate between 0% and 100%.";
  if (!Number.isInteger(terms.termMonths) || terms.termMonths < 1 || terms.termMonths > 600) return "Use a term between 1 and 600 months.";
  return null;
}

/** The fixed monthly payment, in minor units, rounded to the nearest unit. */
export function monthlyPayment(terms: LoanTerms): number {
  const r = terms.aprBps / 10_000 / 12;
  if (r === 0) return Math.ceil(terms.principal / terms.termMonths);
  return Math.round((terms.principal * r) / (1 - (1 + r) ** -terms.termMonths));
}

export function amortise(terms: LoanTerms): Amortisation {
  const problem = validateLoan(terms);
  if (problem) throw new RangeError(problem);
  const r = terms.aprBps / 10_000 / 12;
  const payment = monthlyPayment(terms);
  const months: LoanMonth[] = [];
  let balance = terms.principal;
  for (let n = 1; n <= terms.termMonths && balance > 0; n++) {
    const interest = Math.round(balance * r);
    // The last payment (or any that would overshoot) clears exactly what's left.
    const last = n === terms.termMonths || balance + interest <= payment;
    const pay = last ? balance + interest : payment;
    const toPrincipal = pay - interest;
    balance -= toPrincipal;
    months.push({ n, payment: pay, interest, principal: toPrincipal, balance });
  }
  const totalInterest = months.reduce((s, m) => s + m.interest, 0);
  return { payment, months, totalInterest, totalPaid: terms.principal + totalInterest };
}

/** "7.9%" from basis points. */
export function formatRate(bps: number): string {
  return `${(bps / 100).toFixed(bps % 100 === 0 ? 0 : bps % 10 === 0 ? 1 : 2)}%`;
}

/** Reads "7.9" or "7.9%" into basis points, or null. */
export function parseRate(input: string): number | null {
  const m = /^\s*(\d{1,3})(?:[.,](\d{1,2}))?\s*%?\s*$/.exec(input);
  if (!m) return null;
  const bps = Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
  return bps <= 10_000 ? bps : null;
}
