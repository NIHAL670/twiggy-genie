# Verification record

The product uses one TypeScript service, a separate MCP client inside Genie, PostgreSQL for transactions and React for the web experience. This record covers local runs on Linux with Node.js 24.24.0, pnpm 11.25.0 and the organizer's v1 snapshot. No real restaurant or payment was involved.

## Acceptance evidence

| Area | Demonstrated behaviour | Where to reproduce |
|---|---|---|
| M1 · identity | Registration, wrong-password rejection, session revocation, scoped assistant token, fresh eval users and cross-user isolation | [Auth](server/auth.ts) and [integration tests](tests/integration.test.ts) |
| M2 · commerce | Repeatable import of 120 restaurants and 3,000 dishes, six cities, ETA constraints on the same dish, closed kitchens, cancellation and delivery catch-up | [Policy](server/policy.ts), [commerce](server/commerce.ts) and the clock-driven tests |
| M3 · MCP | Real SDK handshake, eight typed tools, one-use previews, rejection after expiry, changed prices, profile changes and concurrent checkout attempts | [Smoke client](scripts/smoke.ts) and SDK tests. Inspector CLI listed tools and read R001 |
| M4 · Genie | Preview before approval, blocked over-budget edit, milder swap, ambiguous requests and disconnection from MCP | [Controller](agent/genie.ts), [browser tests](tests/web.spec.ts) |
| M5 · safeguards | Diet and allergy tests, hostile descriptions, strict and inclusive caps, ₹1,999 / ₹2,000 / ₹2,001 and duplicate messages | [Integration tests](tests/integration.test.ts), [checkout design](ARCHITECTURE.md) |
| M6 · evaluation | Real model and rules baseline against the 40 sample rows. Results include the three unmet checkout assertions. | [Scorer](scripts/evals.ts), [model run](reports/live.json), [traces](reports/live.jsonl) |
| G1–G3 | Live tool events, streamed responses, opt-in delivered-order memory, authenticated order updates in chat | [Chat](server/chat.ts), [SSE](server/app.ts) and [UI](web/main.tsx) |
| Bonus | Hinglish quantity edits and approvals, editable browser dictation, optional readback | Hinglish exercised automatically. Voice requires a compatible browser and manual microphone testing |

The final integration run passed 20/20 on PGlite and 20/20 on a disposable PostgreSQL server. All three Playwright tests passed in the browser run. See the README for both complete model runs and their separate limitations.

## Commands exercised

The clean checkout used the prepopulated package cache. The public download path also accepts a local copy of the original ZIP. Set `TEST_DATABASE_URL` only for an isolated test database. The browser run here used Chromium with `BROWSER_PATH`. The MCP client, Inspector and evaluations ran in separate processes against a running app.

```sh
pnpm install --offline --frozen-lockfile
pnpm data /path/to/twiggy_source.zip
pnpm seed
pnpm seed
pnpm build
pnpm check
pnpm lint
pnpm test
TEST_DATABASE_URL=postgres://twiggy@127.0.0.1:55438/postgres pnpm test
pnpm browser
pnpm start
# Other terminal
pnpm smoke
pnpm evals
# Restart the server with the local model configured before this command
pnpm evals --live
```

Use the Inspector instructions in [README](README.md) for a fresh token and transport setup. The CLI methods used were `tools/list` and `tools/call --tool-name get_menu --tool-arg restaurant_id=R001`. Run the included demo script only against a local simulator. It makes a temporary guest and places one simulated order.

## Defects found during verification

- The initial decoder occasionally produced an invalid argument. Restricting the cuisine output to the known set fixed the [pilot failure](reports/pilot.md).
- A milder swap could pass the single-dish price check yet exceed the profile budget for two. The swap now prices the entire replacement before ranking.
- A cheaper follow-up previously lost the minimum spice level. The same search constraints are now reused. The opening regression requires a clarification when two qualifying portions cannot fit.
- CPU contention in a subsequent model run caused timeouts. The controller now returns a retry message with the trace accumulated before the provider failure. The outage test checks the cart and order history. This improves error handling. Model throughput still depends on the host.

## Release checks

The original five commits passed a Gitleaks 8.24.3 full-history scan. The release check passed against the local service in production mode using PostgreSQL. It checks the built website, all eight tools, a ₹272 chat checkout with a separate approval, SSE acceptance and a ₹2,058 checkout with a second confirmation.


## Public release

The public [repository](https://github.com/NIHAL670/twiggy-genie) was created on 26 December 2026 at 17:07 IST. The anonymous clone matched all five original commits and the release commit. A second Gitleaks 8.24.3 scan of that clone found no leaks. [GitHub Actions](https://github.com/NIHAL670/twiggy-genie/actions/runs/51942213378) passed the browser, database, SDK and rules-based sample checks.

The [Render service](https://twiggy-genie-ue8p.onrender.com) uses the existing Dockerfile and internal PostgreSQL 18. The first deployment uses commit `8be7325`. Use the [manual hosted workflow](https://github.com/NIHAL670/twiggy-genie/actions/workflows/hosted.yml) to repeat the checks from a GitHub runner. The workflow places simulated orders with fresh identities. No real merchant or payment is involved.

The hosted model adapter, end-user assistant integrations, Windows launchers and actual voice hardware have not been verified here. The repository does not depend on a shared test token.

The [first hosted sample run](https://github.com/NIHAL670/twiggy-genie/actions/runs/51943120530) recorded 36/40 with no detected violations. Row 3 returned a transport or evaluation error during a deployment. Rows 5, 15 and 29 had the same inventory limitations as the local runs. The hosted workflow now waits for the requested commit in the health response and checks that commit again after the browser tests. It never retries individual sample orders to improve the score.

The external MCP Inspector CLI listed all eight tools and retrieved the R001 menu using a new evaluation token. The token was revoked after the check.
