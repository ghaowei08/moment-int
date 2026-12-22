const myr = new Intl.NumberFormat("en-MY", { style: "currency", currency: "MYR", currencyDisplay: "narrowSymbol" });

export function formatMyr(amount: string): string {
  return myr.format(Number(amount));
}
