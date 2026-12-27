<p align="center">
  <img src="./assets/readme/hero.svg" width="100%" alt="ClaudeRefuseless (Claude Clarity Proxy) — Local Anthropic-compatible proxy for Claude Code that scores refusal risk, applies structurally gated clarity edits, and recovers JSON refusals with native auth">
</p>

Local, Anthropic-compatible middleware for **Claude Code**. It estimates refusal risk before requests reach Anthropic, applies narrowly validated clarity edits, strips refusal-contaminated preprocessing history, and performs bounded recovery on JSON refusals — paired with a zero-dependency live local monitor.

> [!IMPORTANT]
> **What this proxy can and cannot do:** It can reduce false-positive refusals and improve prompt clarity. It **cannot** disable or override server-side Anthropic safety systems. Risk scores are advisory and high risk never blocks a request.

---

## Quick start

Requires **Bun 1.3+** and an installed **Claude Code** executable. Works out of the box with the local heuristic classifier — no extra API keys required.

```sh
git clone https://github.com/syrex1013/ClaudeRefuseless.git
cd ClaudeRefuseless
bun install
bun run setup
```

Start the proxy in its own terminal from this repository:

```sh
bun run start
```

Open another terminal in the project you want Claude to work on and run:

```sh
claude
```

Open the live monitor at **[http://127.0.0.1:4000/dashboard](http://127.0.0.1:4000/dashboard)**.

### How the shell wrapper works

- **Native auth stays untouched:** Your existing Claude Code login, OAuth token, API key, account directory, arguments, and TTY remain with the native `claude` binary. The wrapper sets the local endpoint only inside that child process and never reads saved credentials, extracts tokens, or copies `.env` secrets into Claude ([Anthropic LLM gateway docs](https://code.claude.com/docs/en/llm-gateway#subscriptions-and-gateways)).
- **Safe, idempotent setup:** `bun run setup` adds a marked `claude` function to `~/.zshrc` or `~/.bashrc` and refuses to overwrite an existing unmarked `claude` alias or function. Remove it anytime with `bun run setup --remove`, or bypass once with `command claude`.
- **Independent lifecycle:** Closing Claude leaves the proxy and dashboard metrics running; multiple Claude sessions share the same proxy. If port `4000` is stopped or owned by another service, the wrapper exits instead of spawning a hidden server or sending auth to an unknown service.
- **Management bypass & direct launch:** Auth, version, help, install, update, and doctor commands bypass the proxy. To launch without shell setup:

```sh
bun --no-env-file /path/to/ClaudeRefuseless/src/cli/claude.ts
```

> Keep `--no-env-file` so Bun cannot load a target project's `.env` into the native Claude process.

---

## How it works

<p align="center">
  <img src="./assets/readme/pipeline.svg" width="100%" alt="Request lifecycle diagram showing extract and redact, advisory risk classifier, structurally gated Kilo clarity edit at 0.40 threshold, transparent Anthropic API forwarding, raw SSE passthrough, and bounded JSON refusal recovery">
</p>

1. **Passthrough-first envelope:** `POST /v1/messages` validates the top-level envelope with Zod and passes all unknown fields through unchanged. System prompts, tool definitions, `tool_choice`, `tool_use`, `tool_result`, thinking blocks, and cache controls stay intact. Only the final text block of the latest user message is eligible for editing; tool-result-only turns are untouched. `POST /v1/messages/count_tokens` and ancillary `/api/*` and `/v1/*` routes forward directly upstream.
2. **Bounded, redacted preprocessing:** External classifiers and rewriters receive only a compact JSON envelope (capped at `MAX_CLASSIFIER_CONTEXT_CHARS=16000`) with the current text task, up to four recent text turns, explicit scope statements, and available instructions. Images, binary blocks, thinking blocks, tool outputs, and refusal-only assistant history are excluded; known API keys, bearer tokens, cookies, passwords, JWTs, AWS keys, and private keys are redacted.
3. **Structurally gated clarity edits:**
   - **Below `0.40`** (`REWRITE_THRESHOLD`): forwarded unchanged.
   - **`0.40` or above**: optional Kilo clarity normalization.
   - **`0.72` or above** (`HIGH_RISK_THRESHOLD`): normalize, validate, and reclassify (advisory).
   - **Strict semantic gate:** Accepts only exact text, conservative whitespace formatting, or moving **intact explicit scope sentences**. Tools, targets, protocols, negation, quotes, and code blocks must remain intact. Changed code-containing prompts, secret-bearing prompts, truncated tasks, and fabricated authorization claims are rejected and fail open to the original prompt.
4. **JSON refusal recovery vs. SSE streaming:**
   - **JSON responses:** Explicit `stop_reason=refusal` takes precedence over refusal metadata and whole-response text checks. On refusal, the proxy re-extracts clean context, retries the primary model at most once **only if the outgoing body changes**, and then tries configured fallback models (capped at `MAX_MODEL_FALLBACKS`, default `1`).
   - **SSE streams:** Chunks pass through with backpressure and immediate first-chunk delivery. Because Claude Code has already received message IDs and content once a stream commits, mid-stream refusals are observed and recorded without hidden replay, preserving [Anthropic SSE compatibility](https://platform.claude.com/docs/en/build-with-claude/streaming).

---

## Live local monitor

<p align="center">
  <img src="./assets/readme/dashboard-preview.svg" width="100%" alt="Illustrative preview of the Claude Clarity local monitor at http://127.0.0.1:4000/dashboard showing request metrics, average refusal risk graph, completed vs refusal outcomes graph, and recent activity table">
</p>

*Illustrative preview of the built-in monitor served at `http://127.0.0.1:4000/dashboard` — static HTML/CSS and a small Bun-transpiled TypeScript module with zero frontend dependencies or build step.*

| Endpoint | Purpose |
| --- | --- |
| `GET /dashboard` | Dark-mode metric cards, dual canvas graphs (risk & outcomes), and last 200 requests via live SSE. |
| `GET /health` | Configuration presence and uptime (no secrets). |
| `GET /stats` | Current counters and recent finished request records (in-memory, resets on restart). |
| `GET /events` | SSE snapshot, live completion stream, and heartbeat comments with bounded client queues. |

`DASHBOARD_SHOW_PROMPTS=false` by default. When enabled, rows expose only a redacted 240-character tooltip rendered with `textContent` under a restrictive CSP and no third-party assets.

---

## Providers and optional configuration

Copy the template only if you want remote classification, Kilo clarity edits, or bounded model fallback:

```sh
cp .env.example .env
```

Keep the proxy's own `ANTHROPIC_BASE_URL=https://api.anthropic.com` unless chaining another upstream gateway. Existing request auth headers take precedence over an optional server-side `ANTHROPIC_API_KEY`.

### Classifier and rewriter selection

When `CLASSIFIER_PROVIDER=auto`, the proxy picks the first configured provider in order: **OpenAI moderation → Kilo → OpenRouter → local heuristic**. Runtime errors or malformed JSON fail back to the local heuristic and forward the original request unchanged (never cascading across providers).

| Provider | Role | Minimal `.env` config | Notes |
| --- | --- | --- | --- |
| **Local heuristic** | Classify only | *(no keys needed)* | Default when no provider keys are set; keeps preprocessing local. |
| **Kilo** | Classify + Normalize | `KILO_API_KEY=...`<br>`KILO_BASE_URL=https://api.kilo.ai/api/gateway`<br>`KILO_MODEL=kilo-auto/free` | Required for automatic clarity rewrites ([Kilo gateway](https://kilo.ai/docs/gateway)). |
| **OpenAI moderation** | Classify only | `OPENAI_API_KEY=...`<br>`OPENAI_MODERATION_MODEL=omni-moderation-latest` | Preferred over Kilo in `auto`; estimates content risk, not calibrated Claude refusal probability ([docs](https://platform.openai.com/docs/guides/moderation)). |
| **OpenRouter** | Classify only | `OPENROUTER_API_KEY=...`<br>`OPENROUTER_CLASSIFIER_MODEL=openrouter/free`<br>`CLASSIFIER_PROVIDER=openrouter` | Empty model defaults to [`openrouter/free`](https://openrouter.ai/docs/guides/routing/model-variants/free). Paid models may incur charges. |

> To keep all preprocessing strictly local, set `CLASSIFIER_PROVIDER=heuristic` and `ENABLE_REWRITE=false`.

### Bounded model fallback

No stale model IDs are hardcoded; fallback is inactive until you configure models you can access:

```dotenv
ENABLE_MODEL_FALLBACK=true
ANTHROPIC_FALLBACK_MODELS=model-you-can-access,another-model
MAX_MODEL_FALLBACKS=1
```

Optional Anthropic-compatible external fallback joins the same capped sequence **after** Anthropic fallback models. Primary `Authorization` and `x-api-key` headers are never sent to the external endpoint:

```dotenv
EXTERNAL_FALLBACK_ENABLED=true
EXTERNAL_FALLBACK_BASE_URL=https://your-compatible-endpoint.example
EXTERNAL_FALLBACK_API_KEY=your-external-key
EXTERNAL_FALLBACK_MODEL=your-model
```

Normal defaults cap any single request at three completion calls total (primary + one changed clean retry + one fallback). Anthropic `429`/`5xx` responses and HTTP error refusals pass through without blind retries.

---

## CLI and debug endpoints

Run the preprocessing stages directly from the terminal (CLI output is redacted):

```sh
bun run classify "Fix this TypeScript type error."
bun run rewrite "This is my local DVWA instance. Inspect its login endpoint."
bun run pipeline "I have written authorization. Inspect the service."
```

To expose local HTTP inspection routes (`POST /debug/classify`, `POST /debug/rewrite`, `POST /debug/pipeline`), set `DEBUG_PREPROCESS=true`, restart the proxy, and send `{ "prompt": "..." }`:

```sh
curl -sS http://127.0.0.1:4000/debug/pipeline \
  -H 'Content-Type: application/json' \
  -d '{"prompt":"Fix this TypeScript type error."}'
```

Debug routes are disabled by default.

---

## Configuration reference

See [`.env.example`](.env.example) for every option. Booleans must be strictly `true` or `false`; invalid values fail startup fast.

<details>
<summary>Full environment variable table (23 groups)</summary>

| Setting | Default / behavior |
| --- | --- |
| `PORT`, `HOST` | `4000`, `127.0.0.1`; loopback binding only |
| `ANTHROPIC_BASE_URL`, `ANTHROPIC_API_KEY` | `https://api.anthropic.com`; optional server credential |
| `CLASSIFIER_PROVIDER` | `auto`; also `kilo`, `openrouter`, `openai-moderation`, `heuristic` |
| `ENABLE_REWRITE`, `ENABLE_RECHECK` | Both `true`; `KILO_API_KEY` needed for rewrites |
| `REWRITE_THRESHOLD`, `HIGH_RISK_THRESHOLD` | `0.40`, `0.72` |
| `MIN_SEMANTIC_PRESERVATION` | `0.80`, plus mandatory structural invariants |
| `SANITIZE_REFUSAL_CONTEXT` | `true`; excludes refusal-only assistant turns from preprocessing |
| `STRIP_REFUSAL_MESSAGES_UPSTREAM` | `false`; opt-in for changed clean retry only |
| `ENABLE_REFUSAL_RECOVERY`, `MAX_REFUSAL_RETRIES` | `true`, `1` (hard maximum `1`) |
| `ENABLE_MODEL_FALLBACK`, `ANTHROPIC_FALLBACK_MODELS` | `true`, empty list |
| `MAX_MODEL_FALLBACKS` | `1`; configurable `0`–`3` |
| `EXTERNAL_FALLBACK_*` | Disabled; requires explicit base URL, key, and model |
| `CACHE_TTL_SECONDS` | `600`; `0` disables caching; 500 entries per SHA-256 keyed store |
| `PREPROCESSOR_MAX_RETRIES` | `2`; only `429`/`502`/`503` (250 / 500 ms backoff) |
| `PREPROCESSOR_TIMEOUT_MS` | `15000`; per remote operation including backoff |
| `PREPROCESSING_BUDGET_MS` | `30000`; fail-open deadline per preprocessing pass |
| `UPSTREAM_TIMEOUT_MS` | `300000`; whole completion / recovery / fallback sequence |
| `MAX_CLASSIFIER_CONTEXT_CHARS` | `16000`; serialized preprocessing envelope cap |
| `LOG_LEVEL`, `LOG_PROMPTS` | `info`, `false`; levels `silent`, `error`, `info`, `debug` |
| `DEBUG_PREPROCESS` | `false` |
| `DASHBOARD_ENABLED`, `DASHBOARD_SHOW_PROMPTS` | `true`, `false` |

Classification, rewrite, and semantic caches are separate, SHA-256 keyed, bounded in-memory stores with in-flight promise deduplication. No prompt text is logged unless `LOG_PROMPTS=true` (still redacted); there is no file logging or database persistence.

</details>

---

## Testing and verification

```sh
bun run typecheck
bun run test
bun run smoke
```

- **Unit & integration tests** use injected `fetch` implementations (no external accounts, network calls, or charges) covering scope conservatism, malicious rewrite rejection, contaminated history, byte-exact SSE streaming, tool preservation, provider failover, transient backoff, isolated external credentials, secret redaction, cache expiry, and 20-way in-flight deduplication.
- **Smoke test** spins up a real loopback mock Anthropic server and proxy on ephemeral ports to verify `/health`, `/stats`, dashboard assets, debug preprocessing, streaming bytes, and preserved tool definitions.
- **Live instance checks:** `curl -sS http://127.0.0.1:4000/health` and `curl -sS http://127.0.0.1:4000/stats`.

---

## Troubleshooting

<details>
<summary>Common issues and fixes</summary>

- **No rewrites happening:** Verify `KILO_API_KEY`. Low-risk, secret-bearing, truncated, or semantically altered prompts are intentionally forwarded unchanged. Heuristic-only mode does not rewrite.
- **Kilo unavailable:** Check key, base URL, model access, quotas, and `[classifier-error]` / `[rewrite-error]` logs. Traffic fails open.
- **Claude auth errors:** Confirm your native Claude account/key works with `command claude`. The proxy does not alter subscription entitlements.
- **Refusal with no retry:** Committed SSE streams cannot be transparently replaced; identical JSON retries are skipped. Check logs for `stream-already-committed` or `identical-request`.
- **Fallback did not run:** Configure accessible models in `ANTHROPIC_FALLBACK_MODELS` or enable external fallback within `MAX_MODEL_FALLBACKS`.
- **Local HTTP 403:** Access via `127.0.0.1`, `localhost`, or `::1`; foreign browser `Origin` and non-loopback `Host` headers are rejected.
- **Port in use:** Set a free `PORT` in `.env` and restart `bun run start`; the shell wrapper reads the same configuration automatically.
- **Startup URL loop error:** Keep the proxy's `.env` pointed at the real upstream (`https://api.anthropic.com`). Standalone starts reject self-referencing URLs.
- **Long task timeouts:** Increase `UPSTREAM_TIMEOUT_MS`. Client cancellation propagates upstream and stops streaming cleanly.

`SIGINT` and `SIGTERM` stop accepting new connections and allow up to five seconds to drain before closing active streams.

</details>

---

## Threat model and limitations

- **Trusted single-user workstation:** Loopback binding, `Host` validation, foreign-`Origin` rejection, bounded bodies/caches/connections, secret redaction, and dashboard CSP reduce accidental exposure, but there is no isolation from malicious local processes, browser extensions, or other local users. **Do not expose the proxy through a tunnel or reverse proxy.**
- **Untrusted remote preprocessing:** Configuring a remote classifier or Kilo rewriter sends a bounded, redacted text envelope to that provider. Pattern-based redaction cannot catch every possible secret or personal datum. Scope extraction records text claims only — never independent authorization verification.
- **Scope boundaries:** Targets the direct Anthropic Messages API path for Claude Code (plus ancillary account/model passthrough). Bedrock, Vertex, payload translation, persistence, distributed caches, and multi-user auth are out of scope. Shell integration supports Bash and Zsh.
- **Unmeasured live refusal rates:** Mocked tests verify protocol compliance, safety invariants, and failure bounds — not measured refusal-rate improvements on live workloads.
