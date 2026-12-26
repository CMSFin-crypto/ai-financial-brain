/**
 * API route: trigger + statusi i workflow-it "nextday-predictions" në GitHub Actions.
 *
 * POST /api/nextday/trigger  → nis ekzekutimin (workflow_dispatch)
 * GET  /api/nextday/trigger  → statusi i ekzekutimit më të fundit (për polling)
 *
 * Kërkon variablin e ambientit GITHUB_TOKEN (fine-grained PAT me "Actions: Read and write")
 * të konfiguruar te Vercel → Settings → Environment Variables. Token-i NUK dërgohet kurrë te klienti.
 */

import https from "node:https";

export const dynamic = "force-dynamic";

const REPO = process.env.NEXTDAY_GITHUB_REPO || "CMSFin-crypto/ai-financial-brain";
const WF_FILE = "nextday.yml";

type Run = {
  id: number;
  status: string;
  conclusion: string | null;
  html_url: string;
  created_at: string;
  updated_at: string;
};

const ghHeaders = (): Record<string, string> => {
  // .trim() mbron nga hapësirat / rreshtat e ri që mund të futen te Vercel Environment Variables
  const token = (process.env.GITHUB_TOKEN || "").trim();
  const h: Record<string, string> = {
    Accept: "application/vnd.github+json",
  };
  if (token) h.Authorization = `Bearer ${token}`;
  return h;
};

// Nisja e workflow-it (POST) bëhet përmes node:https, sepse fetch-POST me body
// në ambientin e Vercel dështon me përjashtim para se kërkesa të niset fare.
function ghDispatch(body: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = https.request(
      `https://api.github.com/repos/${REPO}/actions/workflows/${WF_FILE}/dispatches`,
      {
        method: "POST",
        headers: {
          ...ghHeaders(),
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(body),
        },
      },
      (res) => {
        let raw = "";
        res.on("data", (c: Buffer | string) => (raw += c.toString()));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, body: raw }));
      },
    );
    req.on("error", reject);
    req.end(body);
  });
}

// Nxjerr "message" nga përgjigja e GitHub API (p.sh. arsyet reale të 403/401/404)
// dhe e fsheh token-in nëse ai shfaqet aksidentalisht në tekst.
function ghErrorMessage(raw: string, token: string): string {
  let msg = "";
  try {
    const parsed = JSON.parse(raw) as { message?: unknown };
    if (typeof parsed?.message === "string") msg = parsed.message;
  } catch {
    // përgjigje jo-JSON: përdor një fragment të textit të padhënë
    msg = raw.slice(0, 200);
  }
  if (!msg.trim()) msg = "(pa detaje nga GitHub)";
  return token ? msg.replaceAll(token, "[redacted]") : msg;
}

async function getLatestRun(): Promise<Run | null> {
  const res = await fetch(
    `https://api.github.com/repos/${REPO}/actions/workflows/${WF_FILE}/runs?per_page=1`,
    { headers: ghHeaders(), cache: "no-store" },
  );
  if (!res.ok) return null;
  const data = (await res.json()) as { workflow_runs?: Run[] };
  return data.workflow_runs?.[0] ?? null;
}

export async function GET() {
  try {
    const run = await getLatestRun();
    if (!run) {
      return Response.json({ run: null, has_token: Boolean((process.env.GITHUB_TOKEN || "").trim()) });
    }
    return Response.json({
      run: {
        id: run.id,
        status: run.status,
        conclusion: run.conclusion,
        html_url: run.html_url,
        created_at: run.created_at,
        updated_at: run.updated_at,
      },
      has_token: Boolean((process.env.GITHUB_TOKEN || "").trim()),
    });
  } catch {
    return Response.json({ run: null, has_token: Boolean((process.env.GITHUB_TOKEN || "").trim()) });
  }
}

const IN_FLIGHT = new Set(["in_progress", "queued", "waiting", "pending"]);
const MIN_BETWEEN_RUNS_MS = 15 * 60 * 1000; // min 15 minuta mes ekzekutimeve

export async function POST() {
  const token = (process.env.GITHUB_TOKEN || "").trim();
  if (!token) {
    return Response.json(
      {
        error:
          "GITHUB_TOKEN s'është konfiguruar te Vercel Environment Variables. Shtoje (token fine-grained me lejen 'Actions: Read and write') dhe ri-deploy.",
      },
      { status: 500 },
    );
  }

  try {
    // 1) Mos lejo dy ekzekutime njëkohëse / të tepërta
    const latest = await getLatestRun();
    if (latest && IN_FLIGHT.has(latest.status)) {
      return Response.json(
        { error: "Ekzekutimi është duke u kryer tashmë. Prit pak minuta.", run_url: latest.html_url },
        { status: 409 },
      );
    }
    if (latest && Date.now() - new Date(latest.created_at).getTime() < MIN_BETWEEN_RUNS_MS) {
      return Response.json(
        { error: "Parashikimet u llogaritën së fundmi (para <15 min). Provo pak më vonë.", run_url: latest.html_url },
        { status: 429 },
      );
    }

    // 2) Nis workflow-in
    const { status, body } = await ghDispatch(JSON.stringify({ ref: "main" }));
    const ghDetail = ghErrorMessage(body, token);
    if (status === 204) {
      return Response.json({ ok: true });
    }
    if (status === 401) {
      return Response.json(
        {
          error: `Token-i i GitHub-it nuk pranohet (401). Kontrollo që vlera e GITHUB_TOKEN te Vercel është e plotë dhe e pavaduar, pastaj ri-deploy. GitHub: ${ghDetail}`,
        },
        { status: 401 },
      );
    }
    if (status === 403) {
      return Response.json(
        {
          error: `Token-i s'ka lejen 'Actions: Read and write' ose s'lejohet të nisë këtë workflow (403). GitHub: ${ghDetail}`,
        },
        { status: 403 },
      );
    }
    return Response.json(
      { error: `GitHub API ktheu statusin ${status}. GitHub: ${ghDetail}` },
      { status: 502 },
    );
  } catch (e) {
    const raw = e instanceof Error ? e.message : String(e);
    const detail = token ? raw.replaceAll(token, "[redacted]") : raw;
    return Response.json(
      { error: `Lidhja me GitHub dështoi (${detail}). Provo përsëri.` },
      { status: 502 },
    );
  }
}
