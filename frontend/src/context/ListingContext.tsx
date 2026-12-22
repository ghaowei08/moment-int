import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useMatch, useSearchParams } from "react-router-dom";
import { readListings } from "../api/listing.api";
import type { ListingContextValue, ListingLoadResult } from "../interface/listing.interface";

const pageSize = 6;
const ListingContext = createContext<ListingContextValue | null>(null);

function listingPage(value: string | null): number {
  if (!value || !/^\d+$/.test(value)) return 1;
  const page = Number(value);
  return Number.isSafeInteger(page) && page > 0 ? page : 1;
}

function queryForPage(current: URLSearchParams, page: number): URLSearchParams {
  const next = new URLSearchParams(current);
  if (page === 1) next.delete("page");
  else next.set("page", String(page));
  return next;
}

export function ListingProvider({ children }: { children: ReactNode }) {
  const inCatalog = useMatch("/listings") !== null;
  const [searchParams, setSearchParams] = useSearchParams();
  const page = listingPage(searchParams.get("page"));
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<ListingLoadResult | null>(null);
  const requestKey = `${page}:${attempt}`;
  const current = result?.key === requestKey ? result : null;
  const data = current?.data ?? null;

  useEffect(() => {
    if (!inCatalog) return;
    const controller = new AbortController();
    void readListings(page, pageSize, controller.signal).then(
      response => {
        if (!controller.signal.aborted) setResult({ key: requestKey, data: response, error: null });
      },
      (error: unknown) => {
        if (!controller.signal.aborted) {
          const message = error instanceof TypeError
            ? "The catalog could not be reached. Please try again."
            : error instanceof Error ? error.message : "The catalog is temporarily unavailable.";
          setResult({ key: requestKey, data: null, error: message });
        }
      },
    );
    return () => controller.abort();
  }, [inCatalog, page, requestKey]);

  useEffect(() => {
    if (!inCatalog) return;
    const normalized = queryForPage(searchParams, data?.page ?? page);
    if (normalized.toString() !== searchParams.toString()) setSearchParams(normalized, { replace: true });
  }, [data?.page, inCatalog, page, searchParams, setSearchParams]);

  return (
    <ListingContext.Provider value={{
      data,
      error: current?.error ?? null,
      loading: inCatalog && current === null,
      selectPage: next => setSearchParams(queryForPage(searchParams, next)),
      retry: () => setAttempt(previous => previous + 1),
    }}>
      {children}
    </ListingContext.Provider>
  );
}

export function useListings(): ListingContextValue {
  const context = useContext(ListingContext);
  if (!context) throw new Error("useListings requires ListingProvider");
  return context;
}
