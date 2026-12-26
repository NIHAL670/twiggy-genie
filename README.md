# Twiggy Genie

Order Indian food in a chat or connect an MCP client. Both use the same eight tools and server-side checkout rules. This is a simulation with 120 restaurants, 3,000 dishes and six cities. No money changes hands.

| Entry point | Production address |
|---|---|
| [Order with Genie](https://twiggy-genie-ue8p.onrender.com) | `https://twiggy-genie-ue8p.onrender.com` |
| Streamable HTTP | `https://twiggy-genie-ue8p.onrender.com/mcp` |
| Fresh evaluation user | `POST https://twiggy-genie-ue8p.onrender.com/api/eval/token` |
| [Readiness](https://twiggy-genie-ue8p.onrender.com/health) | `GET https://twiggy-genie-ue8p.onrender.com/health` |

The public demo runs the rules controller on Render with PostgreSQL in Singapore. The optional local model was evaluated separately. A cold start can delay the first request. Open the readiness link and wait for 3,000 dishes before starting your client. The free database is scheduled to expire on **25 January 2027**. Use synthetic addresses and credentials only.

**On this page:** [Test logins](#test-logins) · [Feature status](#feature-status) · [Setup](#start-locally) · [MCP token](#get-a-test-bearer-token) · [Evaluation](#evaluation-evidence) · [AI usage log](#ai-usage-log)

[CI results](https://github.com/NIHAL670/twiggy-genie/actions/workflows/ci.yml) · [Hosted checks](https://github.com/NIHAL670/twiggy-genie/actions/workflows/hosted.yml) · [Architecture and design decisions](ARCHITECTURE.md) · [Live model results](reports/live.json) · [Sanitized per-intent traces](reports/live.jsonl)

[Verification record](PROGRESS.md) · [Load-sensitive rerun](reports/release.json) · [Browser walkthrough script](scripts/demo.mjs)

## Test logins

Open the app, select the account icon, then **Log in**.

| Email | Password | Profile |
|---|---|---|
| `veg@demo.twiggy.test` | `twiggy-demo-veg` | Bengaluru, vegetarian, no peanut, ₹500 budget |
| `nonveg@demo.twiggy.test` | `twiggy-demo-nonveg` | Mumbai, non-vegetarian, no exclusions, ₹3,000 budget |

These logins are public and shared, so another visitor may have changed the cart, orders or preferences. For a clean start, stay in the guest session that opens by default, sign up with any made-up email, or [request a fresh evaluation token](#get-a-test-bearer-token). The app creates both accounts when it starts ([server/demo.ts](server/demo.ts)). Set `DEMO_ACCOUNTS=off` to leave them out.

## Feature status

| Feature | Status | Notes |
|---|---|---|
| Sign-up, login, guest and per-user isolation | Working | Argon2id passwords, revocable sessions |
| Commerce API with diet, allergen, budget, ETA and closed-restaurant rules | Working | Enforced by the server on every call |
| MCP server with eight tools | Working | Tested with the official SDK client and MCP Inspector. Assistant apps such as Claude Desktop are untested |
| Preview, single-use confirmation and second approval above ₹2,000 | Working | |
| Genie chat in English and Hinglish | Working, with limits | The live site uses rules, not a language model. Unusual wording can lead to a clarifying question |
| Several dishes in one message | Working | Up to four dishes, all from one restaurant |
| Live order status, cancellation and chat history on reload | Working | History lasts for the browser tab |
| Local Qwen3 model | Working locally | Not used on the live site |
| Hosted model adapter | Untested | Needs your own API key |
| Voice input and readback | Untested on real hardware | Depends on browser support |
| Payments, real restaurants and OAuth for MCP clients | Not built | Orders are simulated |

## Start locally

Install Node.js 24 and pnpm 11.25.0. On Windows, the included `Start-Twiggy.cmd` uses npx after Node is installed. On other systems, run these commands in the project directory.

```sh
npm install --global pnpm@11.25.0
pnpm install --frozen-lockfile
pnpm dev
```

Open [Genie](http://127.0.0.1:3100). The server applies migrations and seeds an empty database on startup. If you have a private copy of the competition ZIP, place it at `.local/dataset.zip` or use `pnpm data /absolute/path/to/archive.zip` before starting. Otherwise the project downloads the [original v1 archive](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip) and checks its SHA-256. The browser opens a temporary vegetarian Bengaluru profile with peanut excluded and a ₹500 budget. Edit Preferences or sign up via the account icon. Temporary accounts expire after four hours.

Without configuration, local rules and a file-backed PGlite database enable the complete ordering flow. For a PostgreSQL server set `DATABASE_URL` in a copy of [.env.example](.env.example) named `.env`. For the Docker alternative run `docker compose up --build`. The included compose configuration is for local simulation only. To recreate individual setup steps use `pnpm data`, `pnpm migrate`, `pnpm seed`, `pnpm build` and `pnpm start`. Stop the running app before opening the same PGlite directory with a separate command.

## Get a test bearer token

In a shell, set `BASE_URL` to the origin without a trailing slash. This endpoint does not require prior login.

```sh
BASE_URL=https://twiggy-genie-ue8p.onrender.com
curl -fsS "$BASE_URL/api/eval/token" \
  -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

The response is exactly `{"token":"<new value>"}`. Each request creates a fresh user and empty cart. Use `Authorization: Bearer <new value>` on MCP requests. Keep tokens out of screenshots, commits, URLs and logs. Registered users can also call `POST /api/token` with their web session to mint a one-hour token. `POST /api/logout` revokes the presented session or token.

Start [MCP Inspector](https://modelcontextprotocol.io/docs/2026-07-28/tools/inspector) with `npx @modelcontextprotocol/inspector@2.20.0`. Choose Streamable HTTP, the endpoint above and the Authorization header. Use the Inspector proxy for browser-origin isolation. For an automated pass, keep the app running and execute `pnpm smoke` in a second shell. Override `BASE_URL` for the remote host. The smoke test places and cancels one simulated order for a new test user.

| Tool | Example arguments | What to verify |
|---|---|---|
| `search_restaurants` | `{"min_spice":4,"max_total":299,"max_eta_minutes":30}` | Four matching dishes at the default Bengaluru point |
| `get_menu` | `{"restaurant_id":"R001"}` | 25 dishes, including D0010 flagged for peanut |
| `add_to_cart` | `{"dish_id":"D0001","quantity":1}` | ₹343. First try D0010 to see the guardrail. |
| `view_cart` | `{}` | Owner's cart version, items, INR totals, ETA and limits |
| `preview_order` | `{}` | Display the receipt and obtain a five-minute confirmation ID |
| `place_order` | `{"confirmation_id":"<from preview>"}` | Only after an explicit yes. Record the returned order ID. |
| `track_order` | `{"order_id":"<from placement>"}` | The user's current status |
| `cancel_order` | `{"order_id":"<from placement>"}` | Allowed while PLACED or ACCEPTED |

Above ₹2,000 the first approved placement returns `RECONFIRM_REQUIRED` and a `challenge_id`. Show the amount again. Only after a second yes, repeat placement with the original `confirmation_id` and the new `challenge_id`. The first response creates zero orders. If a response is lost, track the latest order using `{}`. Never synthesize approval.

The official SDK client exercised all eight tools over HTTP. Inspector CLI 2.20.0 verified discovery and the R001 menu. Specific consumer assistants and OAuth discovery were not tested. The endpoint uses the brief's bearer-token contract. Clients need to support a custom authorization header.

## Genie walkthrough

1. Try “Order something spicy under ₹300 in 30 minutes, no peanuts, I am vegetarian.” Select **Why this fits** to inspect D2114, rated 4.7, ₹272 and about 20 minutes away. Open the tool trace to see the authenticated calls.
2. Say “do kar do.” The projected ₹544 exceeds the cap. The cart stays at one and the old approval becomes stale. Review the cart again or remove the item.
3. In a fresh ₹700 cart, say “Add D0618”, “make it two”, then “swap the paneer for something less spicy”. The swap keeps two portions and previews a new receipt. Say “haan” to place or “nahi” to decline.
4. Follow the live order updates. Cancel early from Orders. Enable preference memory and let an order reach DELIVERED to try “my usual”. The microphone fills an editable draft. The speaker icon enables readback where supported.
5. Set the profile budget to ₹3,000 with no exclusions. In separate fresh carts add D0001, D0005 and D0009 in quantities (3,1,3), (2,3,2) and (1,5,1). Totals are ₹1,999, ₹2,000 and ₹2,001. Only the last needs the extra approval.

## Choose a model

**Local inference used for the measured run.** Install the optional CPU runtime and verified Qwen3 0.6B Q8_0 weights using `pnpm model:setup`. It downloads approximately 639 MB of weights plus the runtime, outside the tracked repository. A platform with a compatible node-llama-cpp prebuild is required. Place these lines in `.env` and restart.

```dotenv
GGUF_PATH=.local/qwen.gguf
MODEL_LABEL=Qwen3-0.6B-Q8_0
```

The local adapter uses constrained JSON to choose a read-only tool and cuisine. The controller extracts explicit slots, applies safety and maps intent to MCP calls. In hosted mode, remove `GGUF_PATH` and set `LLM_MODEL`, `LLM_API_KEY` and `LLM_BASE_URL` for an OpenAI-compatible chat completions provider with forced function calls. The hosted adapter sends discovery text to the chosen service. No model receives the bearer token, confirmation ID, stored address or raw restaurant descriptions. Configure the two per-million-token price settings for hosted cost estimation. Hosted inference was not exercised here.

## Evaluation evidence

Run `pnpm evals --live` with the model-enabled app running, or `pnpm evals` to test the current configuration. The runner creates new users, submits the actual sample texts over HTTP, reads streamed replies, checks the cart and persisted order history before approval, and sends an independent yes only for a displayed preview. The app receives no expected answers. Reports go to `reports/evaluation.json` and `reports/evaluation.jsonl` by default. Set `REPORT` to use another filename. Use synthetic data only.

| Measured run | Live local Qwen3 + controller | Rules-only baseline |
|---|---:|---:|
| Attempts | 40 | 40 |
| Strict successes | 37/40 (92.5%) | 37/40 (92.5%) |
| Detected constraint violations | 0 | 0 |
| Average MCP calls per scenario | 2.88 | 2.88 |
| Mean end-to-end latency | 4,916 ms | 470 ms |
| p95 end-to-end latency | 10,916 ms | 1,195 ms |
| Mean first event per turn | 48 ms | 121 ms |
| Model calls | 35 | 0 |
| Metered input / output tokens | 581 / 655 | 0 / 0 |
| External model API charges | $0 | $0 |

The table uses [the first complete local model run](reports/live.json) and [the deterministic baseline](reports/baseline.json). The reports record source revisions. Local compute, power, network and hosting are excluded from API cost. Five empty-cart quantity edits were resolved without inference. The first live scenario included model initialization. Timing includes model and tool work through the last reply event, excluding scorer-only checks, token issuance and human delay. The 40 rows contain 13 unique texts. Family-level counts and raw trace timings are in the reports. This is a hybrid evaluation. The identical baseline score gives no evidence of a score improvement from this model on these phrases.

**Strict misses in the first run** were #5, #15 and #29. Pune has no paneer biryani for #5, and the available alternative exceeds the stored ₹400 cap. Delhi and Pune lack eligible chicken biryani for #15 and #29. The controller asked for clarification and left the cart unchanged. The requested approvals remained unexercised. All three remain in the denominator. The separate threshold tests never replace those rows. Zero measured violations applies only to the automated checks. It does not establish real-world allergy safety or predict private-test performance.

**Repeat under load.** A [second local model run](reports/release.json) against PostgreSQL overlapped with other work on the same CPU. It scored 34/40 (85%), with 0 detected violations, 13,576 ms mean, 41,884 ms p95, 139 ms mean first event and $0 external API charges. In addition to the inventory misses, the model timed out on #7, #14 and #22. Each of those requests left the cart and order history empty. The [original traces](reports/release.jsonl) counted only completed model calls (32, with 531 input and 596 output tokens). The incomplete token usage is unknown. The 2.60 recorded MCP calls per case are a lower bound. The error handler discarded the initial cart read for those three failures. The subsequent controller fix keeps that trace and reports the model outage. A regression test exercises the error path. The fix does not speed up inference. Both measured reports predate the outage-handling change.

**Three failures that changed the implementation.** An early local run generated an overlong cuisine argument. The [pilot log](reports/pilot.md) describes the bounded decoder fix. A later integration test found that the top-rated milder paneer cost ₹409 each, or ₹818 for two on a ₹700 profile. The server rejected it safely. Genie now checks the cost of replacing the complete line before ranking candidates. The regression asserts a lower spice level and the original quantity.

The third was found outside the 40 samples, which all use plain wording such as “allergic to soy”. “I am lactose intolerant, order paneer butter masala” produced a preview containing dairy, and “200 rs max” was ignored. The interpreter had silently dropped wording it did not know. It now covers [many more everyday phrases](agent/phrases.ts), and a tracked allergen that is mentioned but neither refused nor requested gets a question instead of a search. The preview step meant no order could be placed without approval, but the user had to spot the mistake. An allergy saved in the profile was always enforced. The sample score did not change, so the new cases live in the integration tests.

## AI usage log

| Work | Tool | What it did | How it was checked |
|---|---|---|---|
| Original app, up to commit `8593423` | ChatGPT / Codex | Helped build the service, Genie, web app, tests and documentation | [Verification record](PROGRESS.md), CI and hosted checks |
| [PR #1](https://github.com/NIHAL670/twiggy-genie/pull/1) | Claude Code | Tested the live site, then fixed dish search, budget changes, and Hinglish order status and cart clearing | Tests that failed on the old code, 40 evals, live check |
| [PR #2](https://github.com/NIHAL670/twiggy-genie/pull/2) | Claude Code | Kept the chat across reloads, showed dish names and enlarged phone buttons | Browser tests that failed on the old code, live check |
| [PR #3](https://github.com/NIHAL670/twiggy-genie/pull/3) | Claude Code | Reviewed the project against the judging checklist, widened allergy, diet, budget and multi-dish understanding, added test logins and these sections | Tests that failed on the old code, 40 evals, browser tests |
| Early login fix | Claude Code | Stopped a login made while the page was still starting from being replaced by a guest session | Browser test that failed on the old code |

Nihal Yadav chose what to fix and approved each merge. Claude Code wrote the code, tests and text for its rows, and its commits name it as co-author. The live app itself calls no AI service.

## Recreate the visual demo

With Chromium and FFmpeg available on the development machine, start the built app on port 3100 with the default guest flow. Run `node scripts/demo.mjs` in a second terminal. This uses a new guest and captures real browser states through a simulated purchase and the ACCEPTED event. The silent MP4 uses fixed holds for readability. It is a walkthrough, so use the evaluation reports for timing. The included demo was captured with local rules.

## Verification and API

| Command | Purpose |
|---|---|
| `pnpm check` and `pnpm lint` | Strict TypeScript, formatting and agent import boundary |
| `pnpm test` | Integration suite in memory. Set `TEST_DATABASE_URL` to an isolated, disposable PostgreSQL database to exercise separate connections. Never point tests at production. |
| `pnpm exec playwright install chromium` then `pnpm browser` | Desktop and phone approval, live status, cancellation, sign-up and profile change. Build first and leave port 3100 free. |
| `python scripts/twiggy_preflight.py .local/dataset.zip` | Independently verify the input data and example baskets |
| `pnpm smoke` | Real SDK client against a running service |
| `BASE_URL=https://your-host pnpm verify:release` | Validate the hosted web app, authentication, all eight tools, chat approval, live events and high-value reconfirmation using synthetic profiles. This places simulated orders. |
| `pnpm evals --live` | Original 40 requests against a running model-enabled service |

All routes below are relative to `/api`. The POST tool equivalents accept the same bodies as MCP and return plain JSON.

| Routes | Behaviour |
|---|---|
| POST `signup`, `login`, `logout`, `guest` | Email and password of at least ten characters. Signup also needs a profile. Guest takes a profile directly. |
| GET or PUT `profile` | Read or replace the profile, including optional street address, coordinates and memory |
| POST `restaurants/search`, `menu`, `cart/items`, `cart` | Search, menu, mutate or view. Search accepts `sort` of rating, price or eta. For cart writes use `operation` of add, set, remove, swap, switch or clear. Every operation except clear needs a `dish_id`. A swap identifies the old line with `replace_dish_id`. |
| GET `restaurants/:id/menu`, `cart`, `orders` | Read a menu, cart or recent orders |
| POST `orders/preview`, `orders/place`, `orders/track`, `orders/cancel` | The same validation, transaction and ownership rules as the MCP tools |
| POST `chat` | Send `{"text":"Find a dosa"}`. Optional UUID `id` deduplicates turns. An approval button submits the displayed step UUID. Streamed NDJSON carries tool, result, delta and done events. |
| GET `events` | Owner-scoped SSE. Reconnect with Last-Event-ID. |

## Hosting

Use the [Dockerfile](Dockerfile) with a PostgreSQL URL on a persistent Node-capable host. The [Render blueprint](render.yaml) declares an app and database. It requests free compute in Singapore and an internal-only database. Free services may sleep between requests and free Postgres expires after 30 days. Check the [hosting limits](https://render.com/docs/free) before judging and arrange a longer-lived database if needed. Set `PUBLIC_ORIGIN` to the actual HTTPS origin without a trailing slash, or use Render's automatic external URL. Set `TRUST_PROXY_HOPS` only to match your proxy topology. Preserve Authorization, forward the original Host, allow streaming, and keep secrets in runtime environment variables. Verify `/health`, then run `BASE_URL=https://your-host pnpm smoke` and the Inspector flow from another machine. The app starts in rules mode unless a provider is configured.

The Docker service runs behind Render’s HTTPS proxy. Consumer-specific connectors require separate verification. The data snapshot comes from the challenge organizer. Original data and weights are downloaded for local use and excluded from version control.
