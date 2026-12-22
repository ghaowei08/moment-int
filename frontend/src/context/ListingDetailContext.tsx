import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useLocation, useMatch, useSearchParams } from "react-router-dom";
import { ListingApiError, readListingDetail } from "../api/listing.api";
import type {
  ListingDetailContextValue, ListingDetailResult, ListingDetailSelection,
} from "../interface/listing-detail.interface";

const ListingDetailContext = createContext<ListingDetailContextValue | null>(null);

export function ListingDetailProvider({ children }: { children: ReactNode }) {
  const listingId = useMatch("/listings/:listingId")?.params.listingId;
  const { key: locationKey } = useLocation();
  const [searchParams] = useSearchParams();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<ListingDetailResult | null>(null);
  const [selection, setSelection] = useState<(ListingDetailSelection & { locationKey: string }) | null>(null);
  const requestKey = `${listingId}:${attempt}`;
  const current = result?.requestKey === requestKey ? result : null;
  const data = current?.data ?? null;

  useEffect(() => {
    if (!listingId) return;
    const controller = new AbortController();
    void readListingDetail(listingId, controller.signal).then(
      data => {
        if (!controller.signal.aborted) setResult({ requestKey, data, error: null, notFound: false });
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        const notFound = error instanceof ListingApiError && error.status === 404;
        const message = error instanceof ListingApiError
          ? error.message : "The plan could not be loaded. Please try again.";
        setResult({ requestKey, data: null, error: message, notFound });
      },
    );
    return () => controller.abort();
  }, [listingId, requestKey]);

  const active = selection?.locationKey === locationKey ? selection : {
    allowanceKey: searchParams.get("allowance"),
    days: searchParams.has("days") ? Number(searchParams.get("days")) : null,
  };
  const selectedAllowance = data?.allowanceOptions.some(option => option.key === active?.allowanceKey)
    ? active?.allowanceKey ?? null : null;
  const variations = data?.variations ?? [];
  const days = [...new Set(variations.map(variation => variation.days))].sort((a, b) => a - b);
  const availableDays = new Set(variations.filter(variation =>
    !selectedAllowance || variation.allowanceKey === selectedAllowance).map(variation => variation.days));
  const selectedDays = active?.days != null && availableDays.has(active.days) ? active.days : null;
  const selectedVariation = variations.find(variation =>
    variation.allowanceKey === selectedAllowance && variation.days === selectedDays) ?? null;

  function selectAllowance(allowanceKey: string) {
    if (!data?.allowanceOptions.some(option => option.key === allowanceKey)) return;
    const keepDays = variations.some(variation => variation.allowanceKey === allowanceKey && variation.days === selectedDays);
    setSelection({ locationKey, listingId: data.id, allowanceKey, days: keepDays ? selectedDays : null });
  }

  function selectDays(days: number) {
    if (!data || !availableDays.has(days)) return;
    setSelection({ locationKey, listingId: data.id, allowanceKey: selectedAllowance, days });
  }

  return (
    <ListingDetailContext.Provider value={{
      data, error: current?.error ?? null, notFound: current?.notFound ?? false,
      loading: Boolean(listingId && current === null), days, availableDays,
      selectedAllowance, selectedDays, selectedVariation, selectAllowance, selectDays,
      retry: () => setAttempt(previous => previous + 1),
    }}>
      {children}
    </ListingDetailContext.Provider>
  );
}

export function useListingDetail(): ListingDetailContextValue {
  const context = useContext(ListingDetailContext);
  if (!context) throw new Error("useListingDetail requires ListingDetailProvider");
  return context;
}
