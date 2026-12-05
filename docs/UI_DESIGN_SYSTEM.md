# Sentinel AI — UI Design System & Frontend Audit (`docs/UI_DESIGN_SYSTEM.md`)

## 1. Frontend Design Audit (Pre-Phase 08)

### Audited Components & Endpoint Mapping
- `App.tsx`: Top header + horizontal workspace tabs; owns WebSocket `/ws/stream` & `/api/state` polling; dispatches `/api/chaos/*`, `/api/mode`, `/api/eval/run`.
- `LiveLabPanel.tsx`: Monolithic 500-line panel combining auth, service cards, order form, mode controls, incident investigation, policy checks, and logs (`/api/live-lab/*`).
- `IncidentTimeMachine.tsx`: Read-only replay (`/api/live-lab/replay/incidents*`).
- `TrustCenterPanel.tsx`: Policy registry & SHA-256 audit check (`/api/live-lab/trust-center`, `/api/audit/verify`).
- `CustomerStorefront.tsx`: Synthetic storefront (`/api/customer/*`).
- `EvalAndAuditTab.tsx` / `TopologyGraph.tsx` / `MetricsChart.tsx` / `IncidentPanel.tsx`: Simulation Sandbox & evaluation views.

### Issues Identified
1. **Navigation & Hierarchy:** Horizontal tab strip lacked grouping between Operations, Governance, and Demonstration; no dedicated Overview workspace.
2. **Information Density & Scrolling:** `LiveLabPanel.tsx` stacked controls, service cards, incident details, policy badges, and logs into one tall scroll.
3. **Token & Surface Inconsistency:** Mixed `slate-900/70`, `indigo-950/20`, `emerald-950/20` tinted cards and glowing animations (`animate-pulse` on badges).
4. **Customer Experience Theme:** `CloudStore` shared the dark NOC theme instead of feeling like a distinct customer-facing cloud storefront.
5. **Evaluation Clarity:** `EvalAndAuditTab` did not separate the 5-case simulation eval, 15-case deterministic baseline, 3-case Gemini smoke eval, and Phase 06/07 trials.
6. **Data Integrity:** `LiveLabPanel` still referenced `liveLab.last_verification` globally instead of binding strictly to the selected/active incident's `verification_result`.

---

## 2. Sentinel Visual Identity & Color Tokens

- **Brand:** `SENTINEL AI` — *Autonomous Resilience Engine* · Workspace: `Mission Control` · Tagline: *Don't just detect failures. Heal them.*
- **Surfaces:**
  - Main background: `#0B1018`
  - Secondary background: `#101722`
  - Elevated surface: `#141D2B`
  - Border: `#273444`
- **Text:**
  - Primary: `#F0F6FC`
  - Secondary: `#94A3B8`
- **Semantic Accents:**
  - Signature Teal: `#2DD4BF`
  - Healthy: `#46C98A`
  - Warning: `#E5AA57`
  - Incident: `#F07178`
  - AI Accent (sparingly): `#9D8DF1` (muted violet)
- **Typography:** `Inter`, system-ui sans-serif for UI; `JetBrains Mono`, ui-monospace for timestamps, IDs, latencies, and evidence.
- **Anti-Patterns Avoided:** No neon gradients, no glowing card borders, no `animate-pulse` on status pills, no fake live indicators, no arbitrary AI confidence percentages.

---

## 3. Workspace Architecture

- **OPERATIONS:** `Overview`, `Live Operations`, `Incident Time Machine`
- **GOVERNANCE:** `Recovery Trust Center`, `Evaluation & Benchmarks`
- **DEMONSTRATION:** `CloudStore Customer Experience` (polished light theme, also standalone at `/?view=customer`), `Simulation Sandbox` (explicitly labeled `SIMULATION SANDBOX — SYNTHETIC TELEMETRY`), plus **Demonstration Theater** split-screen mode.

---

## 4. Production Bundle Metrics

| Metric | Before Phase 08 (`731b9ac`) | After Phase 08 |
| :--- | :--- | :--- |
| CSS Bundle | `45.15 kB` (`gzip: 7.78 kB`) | `42.06 kB` (`gzip: 8.29 kB`) |
| JS Bundle | `311.07 kB` (`gzip: 89.58 kB`) | `335.53 kB` (`gzip: 94.78 kB`) |
| TypeScript Check | Pass | Pass (`tsc && vite build` in 1.19s) |

---

## 5. Phase 08B Visual Polish & Labeling Refinements

- **Application Shell (`App.tsx`):** Displays `SENTINEL AI` / `Autonomous Resilience Engine` / `Don't just detect failures. Heal them.`, removes duplicate top-bar Emergency Stop button, and labels `LIVE LAB:` mode distinctly from Simulation Sandbox.
- **Human-Readable Durations (`utils/benchmarks.ts`):** Formats durations `>= 1000 ms` in seconds (`11.20 s`, `11.72 s`) while preserving exact raw milliseconds (`11724.34 ms`) in expandable technical details.
- **Live Operations & Overview (`LiveLabPanel.tsx`, `OverviewWorkspace.tsx`, `LiveTopologyInteractive.tsx`, `RecoveryLifecycleTimeline.tsx`):** Reuses interactive live topology on Overview; clearly separates current infrastructure condition from historical incident observations; adds connected 7-stage horizontal recovery timeline; uses human-readable timing labels (`Failure detection`, `Gemini investigation`, `Safety evaluation`, `Restart execution`, `Independent verification`, `Total verified recovery`); distinguishes inferred checkout readiness from measured transaction availability and replaces `30w` with explicit sample counts.
- **Incident Time Machine (`IncidentTimeMachine.tsx`):** Primary view presents structured, human-readable event details and event titles (`Investigation completed`), keeping raw JSON in a collapsible toggle.
- **Recovery Trust Center (`TrustCenterPanel.tsx`):** Presents 4 distinct stages (`AI Recommendation`, `Independent Policy Authorization`, `Allowlisted Recovery Execution`, `Independent Recovery Verification`) with tamper-evident audit integrity as a supporting governance capability across all stages, human-readable guardrail labels with units, and human-readable action names.
- **CloudStore & Simulation (`CustomerStorefront.tsx`, `TopologyGraph.tsx`, `IncidentPanel.tsx`):** Distinct product icons, clearer service-unavailable messaging, visible vs cumulative order counts, `6 synthetic microservices` and `Simulated Service Dependency Map`.
