'use client';

// ═══════════════════════════════════════════════════════════════════
// REV v1 — "Confirmed Short-Term Reversal" — TAB I VEÇANTË
// ═══════════════════════════════════════════════════════════════════
// FAMILJE E RE (REV_*) — krejtësisht e ndarë nga IBKR (CTC v2), CAMS
// dhe Social Arb. S'importon asgjë nga ata; metrikat s'përzihen.
// API-të e veta: /api/rev-scan · /api/rev-validate
// ═══════════════════════════════════════════════════════════════════

import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import {
  TrendingDown, RefreshCw, Loader2, CheckCircle2, XCircle, AlertTriangle,
  Info, Shield, Target, BarChart3, Clock, Ban, FlaskConical, Gauge,
  ArrowRight, Activity, Layers, Eye, ArrowUpRight, ArrowDownRight,
} from 'lucide-react';
import { useState, useRef, useEffect, useCallback } from 'react';
import { TermPop } from './metric-pop';

// ── Tipet (pasqyrë e API response) ──

interface RevCandidate {
  symbol: string;
  companyName: string;
  sector: string;
  status: string;
  price: number;
  ret3Pct: number;
  rsi2: number;
  spyRet3Pct: number;
  sectorRet3Pct?: number;
  idioSpreadPct: number;
  dollarVol20: number;
  liquidityPctile: number;
  atr: number;
  atrPct: number;
  stop: number;
  target: number;
  riskPerShare: number;
  position: { shares: number; riskDollars: number; notional: number };
  signalDate: string;
  spark?: number[];
  sparkDates?: string[];
  confirmation?: { greenCandle: boolean; higherLow: boolean; volumeDeclining: boolean; newLow: boolean; confirmed: boolean };
  gate8k?: { blocked: boolean; lastFilingDate?: string; items?: string };
  edgarGate?: { eligible: boolean; reason?: string; detail: string };
  slot: 'OPEN_OK' | 'SEKTOR_PLOT' | 'MAX_POZICIONE' | 'VETEM_WATCH';
  reasons: string[];
  warnings: string[];
}

interface RevScanData {
  scannedAt: string;
  durationSec: number;
  hypothesis: {
    version: number;
    name: string;
    frozen: Record<string, string | number | boolean>;
    noteSeparation: string;
  };
  regime: { spyLastMovePct: number; spyCrash: boolean; spyRet3Pct: number; note: string };
  universe: { total: number; withData: number; inZone: number; midcapSharePct?: number };
  counts: { hyrjeTani: number; pritKonfirmim: number; bllokuar8k: number; bllokuarSektor?: number; exkluduarEdgar?: number; bllokuarSpyCrash: number; invaliduarLowIRi: number; konfirmimPlotfullyem: number; paSinjal: number };
  hyrjeTani: RevCandidate[];
  pritKonfirmim: RevCandidate[];
  bllokuar: RevCandidate[];
  error?: string;
}

interface RevValidateData {
  validatedAt: string;
  durationSec: number;
  params: { universe: number; years: number };
  expectedProfile: { winRateRange: [number, number]; profitFactorRange: [number, number]; profitFactorSuspiciousAbove: number; annualCostDragPctRange: [number, number]; avgRPerTradeRange: [number, number] };
  backtest: {
    dataCoverage: { from: string; to: string };
    funnel: { symbolsRequested: number; symbolsWithData: number; excludedByEdgar?: number; tradingDays: number; signalsExamined: number; blockedBy8k: number; blockedBySectorRelative?: number; blockedBySpyCrash: number; blockedByNewLow: number; blockedByConfirmFail: number; blockedByCooldown: number; tradesTaken: number };
    tradesSample: Array<{ symbol: string; sector: string; signalDate: string; entryDate: string; exitDate: string; entry: number; stop: number; target: number; exitPrice: number; exitReason: string; rNet: number; madeNewLowAfterEntry: boolean }>;
  };
  is: { trades: number; profitFactor: number; winRate: number; maxDrawdownPct: number; totalR: number };
  oos: { trades: number; profitFactor: number; winRate: number; maxDrawdownPct: number; totalR: number };
  walkForward: Array<{ label: string; trades: number; netProfit: number; winRate: number }>;
  knifeRate: number;
  symbolConcentrationPct: number;
  costSensitivity: Record<string, number>;
  gates: Array<{ gateName: string; passed: boolean; detail: string }>;
  verdict: 'PASS' | 'REJECT';
  verdictNote: string;
  universeComposition?: { zoneTotal: number; midcapCount: number; midcapSharePct: number; ok: boolean; note: string };
  edgar?: { checked: number; eligible: number; foreign: number; noTimeline: number };
  profileCheck: { winRateInRange: boolean; profitFactorInRange: boolean; suspiciouslyHighPf: boolean; note: string };
  error?: string;
}

const fmtPct = (v: number, d = 1) => `${v >= 0 ? '' : ''}${v.toFixed(d)}%`;
const fmtMoney = (v: number) => `$${v.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;

// ── Grafiku i çmimit 60-ditor — sparkline SVG me ENTRY/STOP/TARGET + hover ──

function RevMiniChart({ c }: { c: RevCandidate }) {
  const spark = c.spark ?? [];
  const dates = c.sparkDates ?? [];
  const [hover, setHover] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  if (spark.length < 10) return null;

  const W = 600, H = 150;
  const PADT = 12, PADB = 18, PADL = 6, PADR = 58;

  // Y-domain: çmimet + nivelet e tregtisë (entry/stop/target)
  const levels = [c.price, c.stop, c.target].filter((v) => typeof v === 'number' && v > 0);
  let lo = Math.min(...spark, ...levels);
  let hi = Math.max(...spark, ...levels);
  const pad = (hi - lo) * 0.06 || hi * 0.02;
  lo -= pad; hi += pad;

  const n = spark.length;
  const x = (i: number) => PADL + (i / (n - 1)) * (W - PADL - PADR);
  const y = (v: number) => PADT + (1 - (v - lo) / (hi - lo)) * (H - PADT - PADB);

  const line = spark.map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const area = `${line} L${x(n - 1).toFixed(1)},${(H - PADB).toFixed(1)} L${x(0).toFixed(1)},${(H - PADB).toFixed(1)} Z`;

  const changePct = ((spark[n - 1] - spark[0]) / spark[0]) * 100;
  const up = changePct >= 0;
  const lineColor = up ? '#34d399' : '#f87171';
  const gradId = `rev-spark-${c.symbol.replace(/[^A-Za-z0-9]/g, '-')}`;

  const refLines = [
    { v: c.price, color: '#60a5fa', label: 'ENTRY' },
    { v: c.stop, color: '#f87171', label: 'STOP' },
    { v: c.target, color: '#34d399', label: 'TARGET' },
  ].filter((r) => typeof r.v === 'number' && r.v > 0 && r.v >= lo && r.v <= hi);

  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return;
    const px = ((e.clientX - rect.left) / rect.width) * W;
    const idx = Math.round(((px - PADL) / (W - PADL - PADR)) * (n - 1));
    setHover(Math.max(0, Math.min(n - 1, idx)));
  };

  const fmtDate = (d?: string) => (d ? new Date(d).toLocaleDateString('sq-AL', { day: 'numeric', month: 'short' }) : '');
  const hoverDelta = hover != null ? ((spark[hover] - spark[0]) / spark[0]) * 100 : 0;
  const fmtPrice = (v: number) => `$${v >= 1000 ? v.toFixed(0) : v.toFixed(2)}`;

  return (
    <div className="rounded-lg border border-border/40 bg-muted/5 overflow-hidden relative">
      <div className="flex items-center justify-between px-2.5 pt-1.5">
        <span className="text-[9.5px] uppercase tracking-wider text-muted-foreground font-medium">Çmimi · 60 ditë</span>
        <span className={`text-[10.5px] font-bold ${up ? 'text-emerald-400' : 'text-red-400'}`}>
          {up ? <ArrowUpRight className="w-3 h-3 inline -mt-0.5" /> : <ArrowDownRight className="w-3 h-3 inline -mt-0.5" />}
          {up ? '+' : ''}{changePct.toFixed(1)}%
        </span>
      </div>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        className="w-full block cursor-crosshair select-none"
        onMouseMove={onMove}
        onMouseLeave={() => setHover(null)}
        role="img"
        aria-label={`Grafiku i çmimit 60-ditor për ${c.symbol}`}
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={lineColor} stopOpacity={0.28} />
            <stop offset="100%" stopColor={lineColor} stopOpacity={0.02} />
          </linearGradient>
        </defs>

        {[0.25, 0.5, 0.75].map((f) => (
          <line key={f} x1={PADL} x2={W - PADR + 4} y1={PADT + f * (H - PADT - PADB)} y2={PADT + f * (H - PADT - PADB)} stroke="currentColor" className="text-border/40" strokeWidth={0.6} strokeDasharray="2 4" />
        ))}

        {refLines.map((r) => (
          <g key={r.label}>
            <line x1={PADL} x2={W - PADR + 4} y1={y(r.v)} y2={y(r.v)} stroke={r.color} strokeWidth={1} strokeDasharray="4 3" opacity={0.75} />
            <text x={W - PADR + 8} y={y(r.v) + 3} fontSize={9.5} fill={r.color} fontWeight={700}>{r.label}</text>
            <text x={W - PADR + 8} y={y(r.v) + 12.5} fontSize={8.5} fill={r.color} opacity={0.8}>{fmtPrice(r.v)}</text>
          </g>
        ))}

        <path d={area} fill={`url(#${gradId})`} />
        <path d={line} fill="none" stroke={lineColor} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />

        <circle cx={x(n - 1)} cy={y(spark[n - 1])} r={3} fill={lineColor} stroke="currentColor" className="text-background" strokeWidth={1.2} />

        <text x={PADL} y={H - 5} fontSize={8.5} fill="currentColor" className="text-muted-foreground/60">{fmtDate(dates[0])}</text>
        <text x={x(n - 1)} y={H - 5} fontSize={8.5} fill="currentColor" className="text-muted-foreground/60" textAnchor="end">{fmtDate(dates[n - 1])}</text>

        {hover != null && (
          <>
            <line x1={x(hover)} x2={x(hover)} y1={PADT} y2={H - PADB} stroke="rgb(148 163 184)" strokeWidth={0.9} strokeDasharray="3 3" opacity={0.55} />
            <circle cx={x(hover)} cy={y(spark[hover])} r={3.5} fill={lineColor} stroke="currentColor" className="text-background" strokeWidth={1.5} />
          </>
        )}
      </svg>

      {hover != null && (
        <div
          className="absolute top-1 pointer-events-none z-10 -translate-x-1/2 rounded-md border border-border/60 bg-popover/95 px-2 py-1 text-[10.5px] shadow-lg whitespace-nowrap"
          style={{ left: `${Math.min(88, Math.max(12, (x(hover) / W) * 100))}%` }}
        >
          <span className="font-bold text-foreground">{fmtPrice(spark[hover])}</span>
          <span className="text-muted-foreground"> · {fmtDate(dates[hover])}</span>
          <span className={`ml-1 font-semibold ${hoverDelta >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>{hoverDelta >= 0 ? '+' : ''}{hoverDelta.toFixed(1)}%</span>
        </div>
      )}
    </div>
  );
}

// ── Kartela e kandidatit ──────────────────────────────────────────────

function CandidateCard({ c, kind }: { c: RevCandidate; kind: 'hyrje' | 'prit' | 'bllokuar' }) {
  const border =
    kind === 'hyrje' ? 'border-emerald-500/40 bg-emerald-500/5' : kind === 'prit' ? 'border-amber-500/40 bg-amber-500/5' : 'border-red-500/30 bg-red-500/5';
  const statusLabel =
    c.status === 'HYRJE_TANI' ? 'HYRJE E KONFIRMUAR' :
    c.status === 'PRIT_KONFIRMIM' ? 'PRIT KONFIRMIMIN NESËR' :
    c.status === 'BLLOKUAR_8K' ? 'BLLOKUAR — 8-K MATERIAL' :
    c.status === 'BLLOKUAR_SEKTOR' ? 'BLLOKUAR — SHOCK SEKTORIAL' :
    c.status === 'EXKLUDUAR_EDGAR' ? 'EXKLUDUAR — EDGAR FAIL-CLOSED' :
    c.status === 'BLLOKUAR_SPY_CRASH' ? 'BLLOKUAR — SPY CRASH' :
    c.status === 'INVALIDUAR_LOW_I_RI' ? 'INVALIDUAR — LOW I RI' :
    'KONFIRMIMI DËSHTOI';
  const slotBadge =
    c.slot === 'OPEN_OK' ? <TermPop term="slot_ok" iconClass="w-2.5 h-2.5"><Badge className="bg-emerald-600 text-white text-[9px]">SLOT OK</Badge></TermPop> :
    c.slot === 'SEKTOR_PLOT' ? <TermPop term="sektori_plot" iconClass="w-2.5 h-2.5"><Badge className="bg-amber-600 text-white text-[9px]">SEKTORI PLOT</Badge></TermPop> :
    c.slot === 'MAX_POZICIONE' ? <TermPop term="max_pozicione" iconClass="w-2.5 h-2.5"><Badge className="bg-red-600 text-white text-[9px]">MAX 3 POZICIONE</Badge></TermPop> : null;

  return (
    <div className={`rounded-lg border p-3 ${border}`}>
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <span className="font-bold text-sm">{c.symbol}</span>
          <span className="text-[10px] text-muted-foreground hidden sm:inline">{c.companyName}</span>
          <Badge variant="outline" className="text-[9px]">{c.sector}</Badge>
          {slotBadge}
        </div>
        <div className="flex items-center gap-1.5">
          <TermPop term="ret3d" iconClass="w-2.5 h-2.5">
            <span className={`text-xs font-semibold ${c.ret3Pct <= -8 ? 'text-red-400' : 'text-amber-400'}`}>
              ret3d {fmtPct(c.ret3Pct)}
            </span>
          </TermPop>
          <TermPop term="rsi2" iconClass="w-2.5 h-2.5">
            <span className="text-xs text-muted-foreground">RSI2 {c.rsi2.toFixed(0)}</span>
          </TermPop>
        </div>
      </div>

      <div className="mt-2 grid grid-cols-3 sm:grid-cols-6 gap-1.5 text-center">
        <div className="rounded bg-muted/10 p-1">
          <TermPop term="cmimi" iconClass="w-2.5 h-2.5"><p className="text-[9px] text-muted-foreground">Çmimi</p></TermPop>
          <p className="text-xs font-bold">${c.price.toFixed(2)}</p>
        </div>
        <div className="rounded bg-muted/10 p-1">
          <TermPop term="idio_vs_spy" iconClass="w-2.5 h-2.5"><p className="text-[9px] text-muted-foreground">Idio vs SPY</p></TermPop>
          <p className={`text-xs font-bold ${c.idioSpreadPct < 0 ? 'text-emerald-400' : 'text-red-400'}`}>{fmtPct(c.idioSpreadPct)}</p>
        </div>
        <div className="rounded bg-muted/10 p-1">
          <TermPop term="stop_rev" iconClass="w-2.5 h-2.5"><p className="text-[9px] text-muted-foreground">Stop (1.3×ATR)</p></TermPop>
          <p className="text-xs font-bold text-red-400">${c.stop.toFixed(2)}</p>
        </div>
        <div className="rounded bg-muted/10 p-1">
          <TermPop term="target_rev" iconClass="w-2.5 h-2.5"><p className="text-[9px] text-muted-foreground">Target (1.2R)</p></TermPop>
          <p className="text-xs font-bold text-emerald-400">${c.target.toFixed(2)}</p>
        </div>
        <div className="rounded bg-muted/10 p-1">
          <TermPop term="atr_pct" iconClass="w-2.5 h-2.5"><p className="text-[9px] text-muted-foreground">ATR%</p></TermPop>
          <p className="text-xs font-bold">{c.atrPct.toFixed(1)}%</p>
        </div>
        <div className="rounded bg-muted/10 p-1">
          <TermPop term="likuid_pct" iconClass="w-2.5 h-2.5"><p className="text-[9px] text-muted-foreground">Likuid. pct</p></TermPop>
          <p className="text-xs font-bold">{c.liquidityPctile}</p>
        </div>
      </div>

      {/* Grafiku 60-ditor i çmimit me nivelet e tregtisë */}
      <div className="mt-2">
        <RevMiniChart c={c} />
      </div>

      {c.confirmation && (
        <div className="mt-2 flex flex-wrap gap-1.5 text-[10px]">
          <TermPop term="green_candle" iconClass="w-2.5 h-2.5">
            <span className={`px-1.5 py-0.5 rounded ${c.confirmation.greenCandle ? 'bg-emerald-500/15 text-emerald-400' : 'bg-muted/10 text-muted-foreground'}`}>
              {c.confirmation.greenCandle ? '✓' : '✗'} Green candle
            </span>
          </TermPop>
          <TermPop term="higher_low" iconClass="w-2.5 h-2.5">
            <span className={`px-1.5 py-0.5 rounded ${c.confirmation.higherLow ? 'bg-emerald-500/15 text-emerald-400' : 'bg-muted/10 text-muted-foreground'}`}>
              {c.confirmation.higherLow ? '✓' : '✗'} Higher low
            </span>
          </TermPop>
          <TermPop term="volum_renie" iconClass="w-2.5 h-2.5">
            <span className={`px-1.5 py-0.5 rounded ${c.confirmation.volumeDeclining ? 'bg-emerald-500/15 text-emerald-400' : 'bg-amber-500/15 text-amber-400'}`}>
              {c.confirmation.volumeDeclining ? '✓' : '✗'} Volum në rënie
            </span>
          </TermPop>
          {c.confirmation.newLow && (
            <TermPop term="low_i_ri" iconClass="w-2.5 h-2.5">
              <span className="px-1.5 py-0.5 rounded bg-red-500/15 text-red-400">✗ LOW I RI — invalide</span>
            </TermPop>
          )}
        </div>
      )}

      <ul className="mt-2 space-y-0.5">
        {c.reasons.map((r, i) => (
          <li key={i} className="text-[10px] text-muted-foreground flex items-start gap-1">
            <ArrowRight className="w-2.5 h-2.5 mt-0.5 flex-shrink-0 text-cyan-500" />{r}
          </li>
        ))}
        {c.warnings.map((w, i) => (
          <li key={`w${i}`} className="text-[10px] text-amber-400/90 flex items-start gap-1">
            <AlertTriangle className="w-2.5 h-2.5 mt-0.5 flex-shrink-0" />{w}
          </li>
        ))}
        {c.gate8k?.blocked && (
          <li className="text-[10px] text-red-400 flex items-start gap-1">
            <Ban className="w-2.5 h-2.5 mt-0.5 flex-shrink-0" />
            <TermPop term="gate_8k" iconClass="w-2.5 h-2.5">
              8-K material më {c.gate8k.lastFilingDate}{c.gate8k.items ? ` (items: ${c.gate8k.items})` : ''} — lajmi real, jo overreaction
            </TermPop>
          </li>
        )}
        {c.edgarGate && !c.edgarGate.eligible && (
          <li className="text-[10px] text-red-400 flex items-start gap-1">
            <Ban className="w-2.5 h-2.5 mt-0.5 flex-shrink-0" />
            <TermPop term="edgar_gate" iconClass="w-2.5 h-2.5">
              {c.edgarGate.detail}
            </TermPop>
          </li>
        )}
      </ul>

      {kind === 'hyrje' && (
        <div className="mt-2 flex items-center gap-2 text-[10px] text-muted-foreground">
          <Layers className="w-3 h-3 flex-shrink-0" />
          <TermPop term="sizing_rev" iconClass="w-2.5 h-2.5">
            Sizing (0.5% risk / $25K assum.): {c.position.shares} aksione · rrezik {fmtMoney(c.position.riskDollars)} · notional {fmtMoney(c.position.notional)}
          </TermPop>
        </div>
      )}
      <div className="mt-1 text-[9px] text-muted-foreground/60">{statusLabel} · sinjal më {c.signalDate}</div>
    </div>
  );
}

// ── Komponenti kryesor ────────────────────────────────────────────────

export function REVStrategy() {
  const [scanning, setScanning] = useState(false);
  const [scan, setScan] = useState<RevScanData | null>(null);
  const [scanErr, setScanErr] = useState('');

  const [validating, setValidating] = useState(false);
  const [validation, setValidation] = useState<RevValidateData | null>(null);
  const [valErr, setValErr] = useState('');
  const [valUniverse, setValUniverse] = useState(200);
  const [valYears, setValYears] = useState(3);

  const runScan = useCallback(async () => {
    setScanning(true);
    setScanErr('');
    try {
      const res = await fetch('/api/rev-scan', { cache: 'no-store' });
      const data = (await res.json()) as RevScanData;
      if (data.error) setScanErr(data.error);
      else setScan(data);
    } catch {
      setScanErr('Skanimi dështoi — provo përsëri');
    } finally {
      setScanning(false);
    }
  }, []);

  // Auto-skan sapo hapet faqja/tab-i (njësoj si te CTC & IBKR) —
  // butoni «Skano tani» mbetet vetëm si «Rifresko».
  useEffect(() => { runScan(); }, [runScan]);

  const runValidation = async () => {
    setValidating(true);
    setValErr('');
    setValidation(null);
    try {
      const res = await fetch(`/api/rev-validate?universe=${valUniverse}&years=${valYears}&force=1`, { cache: 'no-store' });
      const data = (await res.json()) as RevValidateData;
      if (data.error) setValErr(data.error);
      else setValidation(data);
    } catch {
      setValErr('Validimi dështoi — provo përsëri (ose zvogëlo universin)');
    } finally {
      setValidating(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* ── Header — vetëm emri ── */}
      <Card className="border-cyan-500/30 bg-cyan-500/5">
        <CardContent className="pt-4">
          <div className="flex items-center gap-2 flex-wrap">
            <TrendingDown className="w-5 h-5 text-cyan-400" />
            <h2 className="text-lg font-bold">REV — Confirmed Short-Term Reversal</h2>
            <Badge className="bg-cyan-600 text-white text-[10px]">versioni 1.2</Badge>
          </div>
        </CardContent>
      </Card>

      {/* ── Skanimi live ── */}
      <Card>
        <CardContent className="pt-4">
          <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-cyan-400" />
              <h3 className="text-sm font-semibold">Skanimi Live — sinjale REV për sot</h3>
            </div>
            <button
              onClick={runScan}
              disabled={scanning}
              className="inline-flex items-center gap-1.5 rounded-md bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white text-xs font-semibold px-3 py-1.5 transition-colors"
            >
              {scanning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
              {scanning ? 'Po skanon… (deri ~2 min)' : 'Skano tani'}
            </button>
          </div>

          {scanErr && (
            <div className="rounded-md border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-400 flex items-center gap-2">
              <XCircle className="w-4 h-4" />{scanErr}
            </div>
          )}

          {scanning && (
            <div className="space-y-2">
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-28 w-full" />
              <Skeleton className="h-28 w-full" />
            </div>
          )}

          {scan && !scanning && (
            <div className="space-y-3">
              {/* Regjimi */}
              <div className={`rounded-md border p-2.5 text-xs flex items-start gap-2 ${scan.regime.spyCrash ? 'border-red-500/50 bg-red-500/10 text-red-300' : 'border-emerald-500/30 bg-emerald-500/5 text-emerald-300'}`}>
                <Gauge className="w-4 h-4 mt-0.5 flex-shrink-0" />
                <div>
                  <TermPop term="spy_regjim" iconClass="w-2.5 h-2.5">
                    <span className="font-semibold">SPY {fmtPct(scan.regime.spyLastMovePct, 2)} (3d: {fmtPct(scan.regime.spyRet3Pct)})</span>
                  </TermPop>
                  {' — '}{scan.regime.note}
                </div>
              </div>

              {/* Funnel */}
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 text-center">
                {[
                  { l: 'Univers', v: scan.universe.total },
                  { l: 'Me të dhëna', v: scan.universe.withData },
                  { l: 'Zona 20-80p', v: scan.universe.inZone },
                  { l: 'Hyrje tani', v: scan.counts.hyrjeTani },
                  { l: 'Prit konfirmim', v: scan.counts.pritKonfirmim },
                  { l: 'Bllokuar', v: scan.counts.bllokuar8k + scan.counts.bllokuarSpyCrash + (scan.counts.bllokuarSektor ?? 0) + (scan.counts.exkluduarEdgar ?? 0) },
                ].map((s) => (
                  <div key={s.l} className="rounded-md bg-muted/10 p-1.5">
                    <p className="text-[9px] text-muted-foreground">{s.l}</p>
                    <p className="text-sm font-bold">{s.v}</p>
                  </div>
                ))}
              </div>
              {typeof scan.universe.midcapSharePct === 'number' && (
                <p className="text-[10px] text-muted-foreground">
                  Përbërja e zonës: <span className={scan.universe.midcapSharePct >= 40 ? 'text-emerald-400' : 'text-amber-400'}>{scan.universe.midcapSharePct.toFixed(0)}% mid-cap</span> (amendimi 1.1 — kufiri ≥40%; shock sektorial bllokuar: {scan.counts.bllokuarSektor ?? 0} · EDGAR fail-closed: {scan.counts.exkluduarEdgar ?? 0})
                </p>
              )}

              {/* Hyrje të konfirmuara */}
              <div>
                <p className="text-xs font-semibold mb-1.5 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> Hyrje të konfirmuara ({scan.hyrjeTani.length})
                </p>
                {scan.hyrjeTani.length === 0 ? (
                  <p className="text-[11px] text-muted-foreground bg-muted/5 rounded p-2">
                    Pa hyrje të konfirmuara sot — konform disiplinës: pa konfirmim, pa hyrje (kjo është veti, jo mangësi).
                  </p>
                ) : (
                  <div className="space-y-2">
                    {scan.hyrjeTani.map((c) => <CandidateCard key={c.symbol} c={c} kind="hyrje" />)}
                  </div>
                )}
              </div>

              {/* Prit konfirmim */}
              {scan.pritKonfirmim.length > 0 && (
                <div>
                  <p className="text-xs font-semibold mb-1.5 flex items-center gap-1.5">
                    <Eye className="w-3.5 h-3.5 text-amber-400" /> Prit konfirmimin nesër ({scan.pritKonfirmim.length})
                  </p>
                  <div className="space-y-2">
                    {scan.pritKonfirmim.map((c) => <CandidateCard key={c.symbol} c={c} kind="prit" />)}
                  </div>
                </div>
              )}

              {/* Bllokuar / invaliduar */}
              {scan.bllokuar.length > 0 && (
                <div>
                  <p className="text-xs font-semibold mb-1.5 flex items-center gap-1.5">
                    <Ban className="w-3.5 h-3.5 text-red-400" /> Bllokuar / invaliduar ({scan.bllokuar.length})
                  </p>
                  <div className="space-y-2">
                    {scan.bllokuar.slice(0, 8).map((c) => <CandidateCard key={c.symbol + c.signalDate} c={c} kind="bllokuar" />)}
                  </div>
                </div>
              )}

              <p className="text-[9px] text-muted-foreground/60 flex items-center gap-1">
                <Info className="w-2.5 h-2.5" />
                Skanimi më {new Date(scan.scannedAt).toLocaleString('sq-AL')} · {scan.durationSec}s · {scan.hypothesis.noteSeparation}
              </p>
            </div>
          )}

          {!scan && !scanning && !scanErr && (
            <p className="text-[11px] text-muted-foreground bg-muted/5 rounded p-3">
              Shtyp <span className="font-semibold text-cyan-400">Skano tani</span> për të skanuar universin 400-emërat me
              filtra REV: zona e mesme e likuiditetit, rënie 3-ditore ≤ -8% ose RSI(2) &lt; 10, idiosinkratike vs SPY, pa 8-K
              material, pa crash SPY, pastaj konfirmim green candle / higher low me volum në rënie.
            </p>
          )}
        </CardContent>
      </Card>

      {/* ── Validation Lab REV ── */}
      <Card>
        <CardContent className="pt-4">
          <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
            <div className="flex items-center gap-2">
              <FlaskConical className="w-4 h-4 text-cyan-400" />
              <h3 className="text-sm font-semibold">Validimi REV — IS / OOS / Walk-Forward + Falling-Knife</h3>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <select
                value={valUniverse}
                onChange={(e) => setValUniverse(Number(e.target.value))}
                className="rounded-md bg-muted/20 border border-border text-xs px-2 py-1.5"
              >
                <option value={100}>Univers 100</option>
                <option value={200}>Univers 200</option>
                <option value={300}>Univers 300</option>
                <option value={400}>Univers 400</option>
              </select>
              <select
                value={valYears}
                onChange={(e) => setValYears(Number(e.target.value))}
                className="rounded-md bg-muted/20 border border-border text-xs px-2 py-1.5"
              >
                <option value={2}>2 vitet</option>
                <option value={3}>3 vitet</option>
                <option value={5}>5 vitet</option>
              </select>
              <button
                onClick={runValidation}
                disabled={validating}
                className="inline-flex items-center gap-1.5 rounded-md bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white text-xs font-semibold px-3 py-1.5 transition-colors"
              >
                {validating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <BarChart3 className="w-3.5 h-3.5" />}
                {validating ? 'Po validon… (deri ~5 min)' : 'Ekzekuto validimin'}
              </button>
            </div>
          </div>

          <p className="text-[10px] text-muted-foreground mb-2 flex items-start gap-1">
            <Shield className="w-3 h-3 mt-0.5 flex-shrink-0 text-cyan-500" />
            Kujtesë e disiplinës: parametrat e ngrirë — nëse verdikti del REJECT, MOS i shtrëngo pragjet derisa PASS.
            Krahaso kundrejt profilit REV (WR 60-70%), JO kundrejt profilit të CTC (35-45%).
          </p>

          {valErr && (
            <div className="rounded-md border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-400 flex items-center gap-2">
              <XCircle className="w-4 h-4" />{valErr}
            </div>
          )}

          {validating && (
            <div className="space-y-2">
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-40 w-full" />
            </div>
          )}

          {validation && !validating && (
            <div className="space-y-3">
              {/* Verdikti */}
              <div className={`rounded-lg border p-4 text-center ${validation.verdict === 'PASS' ? 'border-emerald-500/50 bg-emerald-500/10' : 'border-red-500/50 bg-red-500/10'}`}>
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Verdikti i hipotezës REV v1</p>
                <p className={`text-3xl font-black mt-1 ${validation.verdict === 'PASS' ? 'text-emerald-400' : 'text-red-400'}`}>
                  {validation.verdict}
                </p>
                <p className="text-xs text-muted-foreground mt-2 max-w-xl mx-auto">{validation.verdictNote}</p>
                <p className="text-[9px] text-muted-foreground/60 mt-1">
                  {validation.params.universe} emra · {validation.params.years} vjet · mbulimi {validation.backtest.dataCoverage.from} → {validation.backtest.dataCoverage.to} · {validation.durationSec}s
                </p>
              </div>

              {/* Metrikat IS/OOS */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                {[
                  { l: 'IS tregti', v: String(validation.is.trades), c: '' },
                  { l: 'IS PF', v: validation.is.profitFactor.toFixed(2), c: validation.is.profitFactor >= 1.3 ? 'text-emerald-400' : 'text-amber-400' },
                  { l: 'IS WR', v: `${(validation.is.winRate * 100).toFixed(0)}%`, c: '' },
                  { l: 'IS totalR', v: validation.is.totalR.toFixed(1), c: validation.is.totalR > 0 ? 'text-emerald-400' : 'text-red-400' },
                  { l: 'OOS tregti', v: String(validation.oos.trades), c: '' },
                  { l: 'OOS PF', v: validation.oos.profitFactor.toFixed(2), c: validation.oos.profitFactor >= 1.15 ? 'text-emerald-400' : 'text-amber-400' },
                  { l: 'OOS WR', v: `${(validation.oos.winRate * 100).toFixed(0)}%`, c: '' },
                  { l: 'OOS DD', v: `${validation.oos.maxDrawdownPct.toFixed(1)}%`, c: validation.oos.maxDrawdownPct <= 20 ? 'text-emerald-400' : 'text-red-400' },
                ].map((m) => (
                  <div key={m.l} className="rounded-md bg-muted/10 p-2">
                    <p className="text-[9px] text-muted-foreground">{m.l}</p>
                    <p className={`text-sm font-bold ${m.c}`}>{m.v}</p>
                  </div>
                ))}
              </div>

              {/* Kontrolli i profilit */}
              <div className="rounded-md border border-cyan-500/30 bg-cyan-500/5 p-2.5 text-[11px]">
                <p className="font-semibold text-cyan-300 flex items-center gap-1.5">
                  <Target className="w-3.5 h-3.5" /> Profili i pritshëm REV (60-70% WR)
                </p>
                <p className="text-muted-foreground mt-1">{validation.profileCheck.note}</p>
                {validation.profileCheck.suspiciouslyHighPf && (
                  <p className="text-amber-400 mt-1 flex items-center gap-1">
                    <AlertTriangle className="w-3 h-3" /> PF mbi {validation.expectedProfile.profitFactorSuspiciousAbove} = dyshim bias/bug — kontrollo para çdo konkluzioni.
                  </p>
                )}
              </div>

              {/* Gates */}
              <div>
                <p className="text-xs font-semibold mb-1.5">Portat e validimit (REV_GATES — të ngrira)</p>
                <div className="space-y-1">
                  {validation.gates.map((gt) => (
                    <div key={gt.gateName} className={`flex items-center gap-2 rounded px-2.5 py-1.5 text-xs ${gt.passed ? 'bg-emerald-500/8' : 'bg-red-500/8'}`}>
                      {gt.passed ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 flex-shrink-0" /> : <XCircle className="w-3.5 h-3.5 text-red-400 flex-shrink-0" />}
                      <span className="font-medium flex-shrink-0">{gt.gateName}:</span>
                      <span className="text-muted-foreground">{gt.detail}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Walk-forward */}
              <div>
                <p className="text-xs font-semibold mb-1.5 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-cyan-400" /> Dritaret Walk-Forward
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 text-center">
                  {validation.walkForward.map((w) => (
                    <div key={w.label} className={`rounded-md p-1.5 ${w.netProfit > 0 ? 'bg-emerald-500/10' : 'bg-red-500/10'}`}>
                      <p className="text-[9px] text-muted-foreground">{w.label.split(' (')[0]}</p>
                      <p className={`text-xs font-bold ${w.netProfit > 0 ? 'text-emerald-400' : 'text-red-400'}`}>{w.netProfit.toFixed(1)}R</p>
                      <p className="text-[9px] text-muted-foreground">{w.trades} tregti · {(w.winRate * 100).toFixed(0)}% WR</p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Funnel + falling knife */}
              <div className="grid sm:grid-cols-2 gap-2">
                <div className="rounded-md bg-muted/10 p-2.5 text-[11px] space-y-0.5">
                  <p className="font-semibold">Funnel-i i backtest-it</p>
                  <p className="text-muted-foreground">Simbole me të dhëna: {validation.backtest.funnel.symbolsWithData}/{validation.backtest.funnel.symbolsRequested} · ditë tregtimi: {validation.backtest.funnel.tradingDays}</p>
                  <p className="text-muted-foreground">Sinjale të shqyrtuara: {validation.backtest.funnel.signalsExamined} · tregti: {validation.backtest.funnel.tradesTaken}</p>
                  <p className="text-muted-foreground">Bllokime: 8-K {validation.backtest.funnel.blockedBy8k} · SPY crash {validation.backtest.funnel.blockedBySpyCrash} · sektor {validation.backtest.funnel.blockedBySectorRelative ?? 0} · low i ri {validation.backtest.funnel.blockedByNewLow} · konfirmim dështoi {validation.backtest.funnel.blockedByConfirmFail} · cooldown {validation.backtest.funnel.blockedByCooldown}</p>
                  {typeof validation.backtest.funnel.excludedByEdgar === 'number' && (
                    <p className="text-muted-foreground">EDGAR fail-closed (amendimi 1.1): {validation.backtest.funnel.excludedByEdgar} simbole ekskluduar{validation.edgar ? ` · foreign filers: ${validation.edgar.foreign} · pa timeline: ${validation.edgar.noTimeline}` : ''}</p>
                  )}
                  {validation.universeComposition && (
                    <p className={validation.universeComposition.ok ? 'text-emerald-400' : 'text-amber-400'}>
                      Shtresa mid-cap në zonë: {validation.universeComposition.midcapSharePct.toFixed(1)}% ({validation.universeComposition.midcapCount}/{validation.universeComposition.zoneTotal}) — {validation.universeComposition.note}
                    </p>
                  )}
                </div>
                <div className="rounded-md bg-muted/10 p-2.5 text-[11px] space-y-0.5">
                  <p className="font-semibold">Gate specifik REV</p>
                  <p className={validation.knifeRate <= 0.4 ? 'text-emerald-400' : 'text-red-400'}>
                    Falling-knife rate: <span className="font-bold">{(validation.knifeRate * 100).toFixed(0)}%</span> (kufiri 40%)
                  </p>
                  <p className="text-muted-foreground">Koncentrim top-3 simbole: {validation.symbolConcentrationPct.toFixed(1)}% (kufiri 60%)</p>
                  <p className="text-muted-foreground">PF me +10bp/krah: {validation.costSensitivity['10']?.toFixed(2) ?? '—'} (kufiri 1.05)</p>
                  {validation.knifeRate > 0.4 && (
                    <p className="text-amber-400">Gjetje SPECIFIKE: rishiko logjikën e konfirmimit (Sec. 3), jo target/stop.</p>
                  )}
                </div>
              </div>

              {/* Tregtitë e fundit */}
              {validation.backtest.tradesSample.length > 0 && (
                <div>
                  <p className="text-xs font-semibold mb-1.5">Tregtitë më të fundit (kampion)</p>
                  <div className="overflow-x-auto">
                    <table className="w-full text-[10px]">
                      <thead>
                        <tr className="text-left text-muted-foreground border-b border-border/50">
                          <th className="py-1 pr-2 font-medium">Simboli</th>
                          <th className="py-1 pr-2 font-medium">Hyrja</th>
                          <th className="py-1 pr-2 font-medium">Dalja</th>
                          <th className="py-1 pr-2 font-medium">Entry</th>
                          <th className="py-1 pr-2 font-medium">Stop</th>
                          <th className="py-1 pr-2 font-medium">Target</th>
                          <th className="py-1 pr-2 font-medium">Exit</th>
                          <th className="py-1 pr-2 font-medium">Arsyeja</th>
                          <th className="py-1 pr-2 font-medium">R neto</th>
                          <th className="py-1 font-medium">Knife</th>
                        </tr>
                      </thead>
                      <tbody>
                        {validation.backtest.tradesSample.slice(0, 15).map((t, i) => (
                          <tr key={t.symbol + t.entryDate + i} className="border-b border-border/20">
                            <td className="py-1 pr-2 font-semibold">{t.symbol}</td>
                            <td className="py-1 pr-2 text-muted-foreground">{t.entryDate}</td>
                            <td className="py-1 pr-2 text-muted-foreground">{t.exitDate}</td>
                            <td className="py-1 pr-2">${t.entry.toFixed(2)}</td>
                            <td className="py-1 pr-2 text-red-400/80">${t.stop.toFixed(2)}</td>
                            <td className="py-1 pr-2 text-emerald-400/80">${t.target.toFixed(2)}</td>
                            <td className="py-1 pr-2">${t.exitPrice.toFixed(2)}</td>
                            <td className="py-1 pr-2 text-muted-foreground">{t.exitReason}</td>
                            <td className={`py-1 pr-2 font-bold ${t.rNet > 0 ? 'text-emerald-400' : 'text-red-400'}`}>{t.rNet.toFixed(2)}</td>
                            <td className="py-1">{t.madeNewLowAfterEntry ? <span className="text-amber-400">po</span> : <span className="text-muted-foreground">jo</span>}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <p className="text-[9px] text-muted-foreground/60">
                Validuar më {new Date(validation.validatedAt).toLocaleString('sq-AL')} · Kosto/vit e pritur 3-6% · R mesatar i pritur 0.03-0.12 (shumë fitore të vogla)
              </p>
            </div>
          )}

          {!validation && !validating && !valErr && (
            <p className="text-[11px] text-muted-foreground bg-muted/5 rounded p-3">
              Ekzekuto validimin për backtest historik me portat e ngrira: IS/OOS (70/30), 5 dritare walk-forward,
              ndjeshmëria e kostos (+10bp), koncentrimi top-3, dhe gate-i specifik REV —{' '}
              <span className="font-semibold">falling-knife rate ≤ 40%</span>.
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
