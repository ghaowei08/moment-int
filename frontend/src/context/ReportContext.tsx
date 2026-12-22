import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useMatch } from "react-router-dom";
import { readProfitReport, ReportApiError } from "../api/report.api";
import type { ReportContextValue, ReportDateRange, ReportResult } from "../interface/report.interface";
import { useAuth } from "./AuthContext";

const ReportContext = createContext<ReportContextValue | null>(null);

export function ReportProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const enabled = useMatch("/admin/reports") !== null && session !== null;
  const [range, setDateRange] = useState<ReportDateRange>({});
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<ReportResult | null>(null);
  const { from, to } = range;
  const key = `${from}:${to}:${attempt}`;
  const current = enabled && result?.key === key ? result : null;

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    void readProfitReport({ from, to }, controller.signal).then(
      data => { if (!controller.signal.aborted) setResult({ key, data, error: null }); },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        const message = error instanceof ReportApiError ? error.message : "The report could not be loaded.";
        setResult({ key, data: null, error: message });
      },
    );
    return () => controller.abort();
  }, [enabled, from, key, to]);

  function retry() {
    setAttempt(previous => previous + 1);
  }

  function setRange(next: ReportDateRange) {
    setDateRange(next);
    retry();
  }

  return (
    <ReportContext.Provider value={{
      data: current?.data ?? null, error: current?.error ?? null, loading: enabled && !current,
      setRange, retry,
    }}>
      {children}
    </ReportContext.Provider>
  );
}

export function useProfitReport(): ReportContextValue {
  const context = useContext(ReportContext);
  if (!context) throw new Error("useProfitReport requires ReportProvider");
  return context;
}
