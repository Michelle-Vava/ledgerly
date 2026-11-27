import { formatAmount, type CurrencyCode } from "@/lib/money";

interface MoneyProps {
  amount: number;
  currency: CurrencyCode;
  /** Colour negative amounts red. Off for balances where negative is normal. */
  colorize?: boolean;
  className?: string;
}

/** An amount in minor units, right-aligned digits that line up in columns. */
export function Money({ amount, currency, colorize = true, className = "" }: MoneyProps) {
  const tone =
    colorize && amount < 0
      ? "text-red-700 dark:text-red-400"
      : colorize && amount > 0
        ? "text-emerald-700 dark:text-emerald-400"
        : "";
  return (
    <span className={`tabular-nums whitespace-nowrap ${tone} ${className}`}>
      {formatAmount(amount, currency)}
    </span>
  );
}
