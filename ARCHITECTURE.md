# How Twiggy makes an order

Genie interprets requests. Commerce decides whether the proposed transition is allowed. Each interaction uses synthetic inventory and simulated delivery. No payment processor or restaurant receives an order.

## Request flow

```mermaid
flowchart TD
    B[Web chat] -->|NDJSON| G[Genie controller]
    G -->|Discovery only| L[Local or hosted model]
    G -->|SDK over loopback HTTP| M[Authenticated /mcp]
    E[External MCP client] -->|Bearer| M
    M --> C[Commerce policy and transactions]
    R[REST routes] --> C
    C --> P[(PostgreSQL)]
    S[Simulator] --> P
    P --> T[Owner-scoped order events]
    T -->|SSE| B
```

The Node process serves React assets and Express routes. Server registration lives in [server/mcp.ts](server/mcp.ts), with Zod schemas in [server/contract.ts](server/contract.ts). Every MCP request has a new stateless transport bound to the request principal. Calls carry no explicit owner argument. Genie creates an authenticated [SDK client](agent/client.ts) for each turn. It cannot import database or commerce modules. The web shell reads the current cart on initial load and after a connection error. All chat actions, including quantity buttons and the confirmation button, use the Genie endpoint and MCP.

## Data and authorization

- PostgreSQL is the shared persistence layer. PGlite uses PostgreSQL compiled to WASM for single-process local development. Drizzle runs [the same migration](db/0000_commerce.sql) and parameterized SQL against both.
- Restaurants and dishes keep their original identifiers, parent references, status and source fields. Profile, line arrays and immutable receipts are JSONB documents. One cart and one conversation per owner keep active edits serialized. The order receipt snapshots each line separately from future catalogue changes.
- Passwords use Argon2id. Session IDs contain 32 random bytes and are stored as digests. Browser cookies are HTTP-only, SameSite Strict and Secure in production. Supplied origins and Host headers are checked. The CLI and Inspector can omit Origin. Temporary profiles expire with their four-hour sessions and are swept hourly. Registered sessions last a day. Web-created assistant tokens last one hour.
- Two public demo logins are created at startup for reviewers. They are ordinary accounts with the same isolation, but their passwords are published, so treat their carts and orders as shared. There is no password change endpoint, so a visitor cannot lock others out.
- A real user's bearer token cannot edit that account's stored diet, budget or address. The registered owner can update the profile through the cookie-authenticated API. Synthetic eval users can edit their own profiles to test invalidation. Issuing an eval token never accepts an account ID or role. Tool results and chat traces omit real credentials, raw addresses and raw catalogue descriptions. Keep database access private. Active checkout IDs in the server-side conversation state are sensitive.
- REST and MCP share [one dispatcher](server/commerce.ts). User-scoped queries and row locks prevent cross-user cart, order, event and checkout access. Foreign IDs look unavailable. An MCP protocol session is never used to identify a customer.

## Ask, search or act

The [interpreter](agent/interpret.ts) identifies dish references and common English or Hinglish commands. [Phrase rules](agent/phrases.ts) turn everyday wording into diet, allergy, budget and time limits. They err towards the stricter reading. A tracked allergen that is neither refused nor requested gets a question, and a restriction the catalogue cannot verify stops the request. The [model adapter](agent/model.ts) proposes a read-only route and cuisine for discovery. Local grammar decoding limits the allowed values. The hosted adapter can also extract dish words through a function call. [Genie](agent/genie.ts) resolves references, confirms the allowed action and grounds every description and total in the returned tool data. Explicit slots override model predictions. The controller handles approval, denial, quantity edits and other clear commands without inference.

A vague request gets one question. A message naming two to four dishes is matched to one restaurant that has all of them within the total cap. If there is none, Genie says which dish or limit is the problem and adds nothing. A clear recommendation lists verified options and leaves the cart alone. Ordering can add an eligible dish and reach preview. Unavailable dishes lead to a question or a separately labelled alternative. A failed edit preserves the previous lines and supersedes the previous approval. A bare yes without an active purchase preview cannot place an order. “Yes, but make it two” requests an edit. A yes to a suggested alternative can only proceed to a new preview. The provider receives only user text on discovery turns. Choose local mode for private inputs. The reply is streamed as verified text chunks after live activity events. It is not raw model chain-of-thought. The web app keeps the visible transcript in the tab’s session storage under an opaque key for its owner. A reload restores it, and a new guest or another account starts empty.

Restaurant descriptions are dropped during catalogue projection before tool assembly. All displayed names are treated as plain data. They never join model prompts. Server-side selection is by ID. Tests inject extra instructions and compare menu output against the original.

## Policy and prices

[Policy code](server/policy.ts) intersects dietary sets and unions excluded allergens. Jain requires the vegetarian tag and Jain flag. Eggetarian admits veg and egg. Any profile exclusion applies even if the request tries to change it. No listed allergen is not a guarantee of kitchen safety. The data has no cross-contact information.

Use integer rupees from the seed. Totals and cap checks operate in paise. This simulation charges zero fees. A strict “under ₹300” translates to a ₹299 cap for whole-rupee prices. One restaurant supplies a cart. The actual dish must pass every filter before pagination. Restaurant and dish ratings can be filtered separately. Search returns ranked matching dishes and restaurants grouped from that page.

The six default evaluation points are configurable through profile coordinates.

| City | Latitude | Longitude |
|---|---:|---:|
| Bengaluru | 12.9716 | 77.5946 |
| Mumbai | 19.0760 | 72.8777 |
| Delhi | 28.6139 | 77.2090 |
| Hyderabad | 17.3850 | 78.4867 |
| Chennai | 13.0827 | 80.2707 |
| Pune | 18.5204 | 73.8567 |

Trip minutes are the ceiling of the Haversine distance in kilometres multiplied by 3, using Earth's radius of 6,371 km and a simulated 20 km/h speed. Dishes prepare in parallel. Cart ETA uses the slowest line plus one trip. Address text does not trigger geocoding. The source `is_open` flag is the authoritative snapshot. Hours describe the venue but never override a closed flag.

## Confirmation protocol

```mermaid
flowchart TD
    A[Cart revision] --> B[Validated preview]
    B -->|Edit, expiry or decline| X[Invalidated]
    X --> A
    B -->|First approval| C{Above ₹2,000?}
    C -->|No| D[Revalidate and lock]
    C -->|Yes| E[Issue bound challenge]
    E -->|Second approval| D
    E -->|Change or expiry| X
    D -->|Stale| X
    D -->|Valid| F[Consume ID and commit one order]
```

The preview ID is a random capability stored by digest and bound to the authenticated owner. Its signature covers the profile revision, cart version, lines, prices, quantities, eligibility data, ETA, total and active limits. Every profile edit increments the revision. Changes to lines or constraints increment the cart version. The active preview expires after five minutes, and only one can be active per user.

At placement the transaction locks the user, cart and preview, then reads the selected restaurant and dishes under share locks. It recomputes the basket. The high-value path stores only a digest of the second challenge and commits no order on the first attempt. Sending the first request again cannot satisfy that challenge. A matching second request still needs the original unexpired preview. A unique preview reference on orders and the transaction protect against competing writes. The receipt, initial event, confirmation consumption and cart clear commit together.

The agent stores a separate opaque step identifier for the displayed approval button. Receipt secrets are never sent through chat. Message IDs deduplicate retries and a short lease serializes turns. External hosts are trusted to obtain actual human consent. The MCP server can prove the protocol was followed, but cannot observe a person's conversation inside an arbitrary client. A lost placement reply should be resolved with `track_order` or order history. A crash between commit and recording a chat response can lose the response while preserving the order.

## Lifecycle, limits and deployment

The simulator advances persisted orders every second based on their placement time. The default interval between states is 15 seconds, independent of estimated delivery minutes. Restarts catch up on missed transitions. The terminal branches are DELIVERED and CANCELLED. Every transition has a unique event per order. The owner-scoped SSE stream reads from the event sequence, honors Last-Event-ID and stops after logout. The client replaces the status for the matching order.

Deploy the app as a persistent Node service with PostgreSQL. Allow loopback to its own HTTP port, preserve authorization and disable proxy buffering on chat and SSE. Do not horizontally replicate a local PGlite data directory. The database protects order consistency across workers, while per-process throttling and local inference capacity need a shared quota system for a large deployment. There is no payment, shared cart, merchant integration or weather feed. Browser voice depends on media permissions and platform support.
