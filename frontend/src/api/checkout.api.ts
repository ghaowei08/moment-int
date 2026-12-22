export interface CheckoutPayment {
  checkoutId: string;
  buyerToken: string;
  paidAmountMyr: string;
  items: { sellerSku: string; quantity: number }[];
}

export interface CheckoutReceipt {
  id: string;
  buyerToken: string;
}

export interface WebsiteOrder {
  id: string;
  paidAmountMyr: string;
  items: {
    sellerSku: string;
    units: {
      id: string;
      unitNo: number;
      procurementState: string;
      qrAccessState: string;
      lpa?: string;
    }[];
  }[];
}

export class CheckoutError extends Error {
  constructor(readonly status: number) {
    const messages: Record<number, string> = {
      400: "A price or plan may have changed. Refresh the catalog and select your plans again.",
      404: "Checkout is currently unavailable.",
    };
    super(messages[status] ?? "Checkout could not be confirmed. Try again.");
  }
}

export async function payWithMock(payment: CheckoutPayment): Promise<CheckoutReceipt> {
  const response = await fetch("/api/orders/website/checkout", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(payment),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new CheckoutError(response.status);
  const { id } = await response.json() as { id: string };
  return { id, buyerToken: payment.buyerToken };
}

export async function readWebsiteOrder(receipt: CheckoutReceipt, signal: AbortSignal): Promise<WebsiteOrder> {
  const response = await fetch(`/api/orders/website/${encodeURIComponent(receipt.id)}`, {
    signal,
    headers: { Accept: "application/json", Authorization: `Bearer ${receipt.buyerToken}` },
  });
  if (!response.ok) throw new Error("Order status is temporarily unavailable.");
  return response.json();
}
