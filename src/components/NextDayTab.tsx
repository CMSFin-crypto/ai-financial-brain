"use client";

import { AlertCircle, ExternalLink, Info, Loader2, Play, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

type Pred = {
  rank: number;
  ticker: string;
  probability: number;
  today_return: number;
  volume_rel: number;
  rsi: number;
  is_top_pick: boolean;
};

type Payload = {
  as_of: string;
  generated_at: number;
  target: string;
  top_k: number;
  predictions: Pred[];
  disclaimer: string;
};

type RunInfo = {
  id: number;
  status: string;
  conclusion: string | null;
  html_url: string;
  created_at: string;
  updated_at: string;
};

const pct = (x: number, digits = 1) => `${(x * 100).toFixed(digits)}%`;
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

export default function NextDayTab() {
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [phase, setPhase] = useState<"idle" | "triggering" | "running">("idle");
  const [triggerError, setTriggerError] = useState<string | null>(null);
  const [runUrl, setRunUrl] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [loadedAt, setLoadedAt] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const r = await fetch("/nextday.json", { cache: "no-store" });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const d = (await r.json()) as Payload;
      setData(d);
      setError(null);
      setLoadedAt(new Date().toLocaleTimeString("sq-AL"));
    } catch (e) {
      setError(String((e as Error).message || e));
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Pollimi i gjendjes së ekzekutimit në GitHub Actions
  useEffect(() => {
    if (phase !== "running") return;
    const started = Date.now();
    const tick = setInterval(
      () => setElapsed(Math.floor((Date.now() - started) / 1000)),
      1000,
    );
    const poll = setInterval(async () => {
      const secs = Math.floor((Date.now() - started) / 1000);
      try {
        const r = await fetch("/api/nextday/trigger", { cache: "no-store" });
        const d = (await r.json()) as { run: RunInfo | null };
        const run = d.run;
        if (run && run.status === "completed") {
          if (run.conclusion === "success") {
            await loadData();
            setTriggerError(null);
          } else {
            setTriggerError(
              `Ekzekutimi dështoi (${run.conclusion}). Shiko detajet te GitHub Actions.`,
            );
          }
          setPhase("idle");
          clearInterval(tick);
          clearInterval(poll);
        } else if (secs > 900) {
          setTriggerError(
            "Ekzekutimi po zgjat më shumë se zakonisht. Kontrollo te GitHub Actions.",
          );
          setPhase("idle");
          clearInterval(tick);
          clearInterval(poll);
        }
      } catch {
        // gabim i përkohshëm rrjeti — vazhdo polling-un
      }
    }, 15000);
    return () => {
      clearInterval(tick);
      clearInterval(poll);
    };
  }, [phase, loadData]);

  const triggerRun = async () => {
    setTriggerError(null);
    setPhase("triggering");
    try {
      const r = await fetch("/api/nextday/trigger", { method: "POST" });
      const d = (await r.json().catch(() => ({}))) as { error?: string; run_url?: string };
      if (!r.ok) {
        setPhase("idle");
        setTriggerError(String(d.error || `Gabim HTTP ${r.status}`));
        if (d.run_url) setRunUrl(d.run_url);
        return;
      }
      setPhase("running");
    } catch (e) {
      setPhase("idle");
      setTriggerError(String((e as Error).message || e));
    }
  };

  if (error) {
    return (
      <div className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        <p>
          Nuk u ngarkuan parashikimet ({error}). Kliko &laquo;Llogarit tani&raquo; më poshtë ose
          ekzekuto workflow-n &laquo;nextday-predictions&raquo; në GitHub Actions.
        </p>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex items-center gap-2 p-4 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
        Duke ngarkuar...
      </div>
    );
  }

  const rows = showAll ? data.predictions : data.predictions.slice(0, data.top_k);

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-bold tracking-tight sm:text-xl">
          Parashikimi për ditën tjetër
        </h2>
        <p className="mt-1 text-xs text-muted-foreground sm:text-sm">
          Të dhëna deri më {data.as_of} &middot; Objektiva: {data.target}
        </p>
      </div>

      {/* Butonat: llogarit tani + rifresko */}
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-muted/30 p-3">
        <Button onClick={triggerRun} disabled={phase !== "idle"} className="gap-2">
          {phase === "idle" ? (
            <Play className="h-4 w-4" aria-hidden />
          ) : (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          )}
          {phase === "triggering"
            ? "Duke nisur modelin..."
            : phase === "running"
              ? "Modeli po punon..."
              : "Llogarit tani për ditën tjetër"}
        </Button>
        <Button
          variant="outline"
          size="default"
          onClick={() => loadData()}
          disabled={phase === "running"}
          className="gap-2"
        >
          <RefreshCw className="h-4 w-4" aria-hidden />
          Rifresko të dhënat
        </Button>
        {phase === "running" && (
          <span className="inline-flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            Zakonisht 3–8 minuta &middot; {mmss(elapsed)}
            {runUrl && (
              <a
                href={runUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-medium text-violet-600 hover:underline dark:text-violet-400"
              >
                Shiko ekzekutimin <ExternalLink className="h-3 w-3" aria-hidden />
              </a>
            )}
          </span>
        )}
        {phase === "idle" && loadedAt && (
          <span className="text-xs text-muted-foreground">E ngarkuar më {loadedAt}</span>
        )}
      </div>

      {triggerError && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden />
          <span>{triggerError}</span>
          {runUrl && (
            <a
              href={runUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-medium underline"
            >
              Shiko <ExternalLink className="h-3 w-3" aria-hidden />
            </a>
          )}
        </div>
      )}

      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full min-w-[480px] border-collapse text-sm">
          <thead>
            <tr className="border-b border-border bg-muted/50 text-left text-xs uppercase tracking-wider text-muted-foreground">
              <th className="px-3 py-2.5 font-medium">#</th>
              <th className="px-3 py-2.5 font-medium">Simboli</th>
              <th className="px-3 py-2.5 text-right font-medium">Prob.</th>
              <th className="px-3 py-2.5 text-right font-medium">Sot</th>
              <th className="px-3 py-2.5 text-right font-medium">Vol&times;</th>
              <th className="px-3 py-2.5 text-right font-medium">RSI</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr
                key={p.ticker}
                className={`border-t border-border/60 transition-colors hover:bg-muted/40 ${
                  p.is_top_pick ? "bg-emerald-500/10" : ""
                }`}
              >
                <td className="px-3 py-2.5 tabular-nums text-muted-foreground">
                  {p.rank}
                </td>
                <td className="px-3 py-2.5 font-semibold">
                  <span className="inline-flex items-center gap-2">
                    {p.ticker}
                    {p.is_top_pick && (
                      <Badge className="bg-emerald-600 px-1.5 py-0 text-[10px] text-white hover:bg-emerald-600">
                        TOP
                      </Badge>
                    )}
                  </span>
                </td>
                <td className="px-3 py-2.5 text-right font-medium tabular-nums">
                  {pct(p.probability)}
                </td>
                <td
                  className={`px-3 py-2.5 text-right tabular-nums ${
                    p.today_return >= 0
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-red-600 dark:text-red-400"
                  }`}
                >
                  {p.today_return >= 0 ? "+" : ""}
                  {pct(p.today_return, 2)}
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">
                  {p.volume_rel.toFixed(1)}
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">
                  {p.rsi.toFixed(0)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button variant="outline" size="sm" onClick={() => setShowAll((s) => !s)}>
          {showAll ? `Shfaq vetëm top ${data.top_k}` : "Shfaq të gjitha"}
        </Button>
        <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
          <span
            className="inline-block h-2.5 w-2.5 rounded-sm bg-emerald-500/40"
            aria-hidden
          />
          Zgjedhjet kryesore (top {data.top_k})
        </span>
      </div>

      <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
        {data.disclaimer}
      </p>
    </div>
  );
}
