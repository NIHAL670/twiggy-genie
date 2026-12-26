import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  MapPin,
  ChevronDown,
  History,
  UserRound,
  ShoppingBag,
  Mic,
  Sparkles,
  Flame,
  Leaf,
  Clock3,
  Plus,
  Minus,
  Trash2,
  ShieldCheck,
  SlidersHorizontal,
  ChevronRight,
  Check,
  Volume2,
  VolumeX,
  X,
  ReceiptText,
  ArrowUp,
  CheckCircle2,
} from "lucide-react";
import "@fontsource-variable/dm-sans";
import "@fontsource-variable/fraunces";
import "./styles.css";
import type { Profile, Dish, Cart, Order } from "../server/contract";
import type { Reply } from "../agent/genie";
type Account = { email: string | null; profile: Profile; chat_key: string };
type Message = { q: string; r: Reply };
type Modal = "profile" | "orders" | "login" | "signup" | "cart" | "";
const starter: Profile = {
  city: "Bengaluru",
  diet: "veg",
  allergens: ["peanut"],
  budget: 500,
  memory: false,
};
const diets = {
  veg: "Vegetarian",
  jain: "Jain",
  eggetarian: "Eggetarian",
  nonveg: "Non-veg",
};
const allergens = [
  "peanut",
  "dairy",
  "soy",
  "gluten",
  "tree_nut",
  "egg",
  "shellfish",
];
const towns = ["Bengaluru", "Chennai", "Delhi", "Hyderabad", "Mumbai", "Pune"];
const prompts = [
  {
    icon: Flame,
    title: "Something spicy",
    sub: "Under ₹300, in 30 min",
    message: "Order something spicy under ₹300 that arrives in 30 minutes",
  },
  {
    icon: Leaf,
    title: "Keep it light",
    sub: "A mild, healthy meal",
    message: "Find a light, healthy meal",
  },
  {
    icon: Clock3,
    title: "Quick bites",
    sub: "Ready in 25 min or less",
    message: "Find a snack within 25 minutes",
  },
  {
    icon: Sparkles,
    title: "Sweet cravings",
    sub: "Desserts under ₹200",
    message: "Suggest a dessert under ₹200",
  },
];
// The transcript stays in this tab and is only restored for the same owner, so
// a reload keeps it while a new guest or another account starts empty.
const chatStore = "twiggy-chat";
function savedChat(owner: string): Message[] {
  try {
    const saved = JSON.parse(sessionStorage.getItem(chatStore) || "null");
    return saved?.owner === owner && Array.isArray(saved.messages)
      ? saved.messages
      : [];
  } catch {
    return [];
  }
}
function saveChat(owner: string, messages: Message[]) {
  try {
    sessionStorage.setItem(
      chatStore,
      JSON.stringify({ owner, messages: messages.slice(-50) }),
    );
  } catch {
    // Storage can be full or disabled. The chat still works without it.
  }
}
async function api<T>(
  path: string,
  body?: unknown,
  method = "POST",
): Promise<T> {
  const r = await fetch(
    "/api/" + path,
    body
      ? {
          method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {},
  );
  const data = await r.json();
  if (!r.ok) throw Error(data.message || "Could not load your account.");
  return data;
}
function Fit({ dish, profile }: { dish: Dish; profile: Profile }) {
  return (
    <details className="fit">
      <summary>
        <ShieldCheck size={16} /> Why this fits <ChevronDown size={14} />
      </summary>
      <p>
        {dish.jain_friendly ? "Jain-friendly · " : ""}
        {dish.veg_type} · Spice {dish.spice_level}/5 · ★ {dish.rating}
      </p>
      <p>
        {dish.prep_minutes} min prep + {dish.travel_minutes} min travel
      </p>
      <p>
        Listed allergens — {dish.allergens.join(", ") || "none"}.{" "}
        {profile.allergens.length > 0
          ? "Checked against " + profile.allergens.join(", ") + "."
          : ""}{" "}
        Kitchen cross-contact is unknown.
      </p>
    </details>
  );
}
function App() {
  const [account, setAccount] = useState<Account>(),
    [cart, setCart] = useState<Cart>(),
    [modal, setModal] = useState<Modal>(""),
    [err, setErr] = useState(""),
    [busy, setBusy] = useState(false),
    [draft, setDraft] = useState(""),
    [voice, setVoice] = useState(false),
    [listening, setListening] = useState(false);
  const [editor, setEditor] = useState(starter),
    [orders, setOrders] = useState<Order[]>([]),
    [messages, setMessages] = useState<Message[]>([]),
    [stream, setStream] = useState({ q: "", answer: "", activity: "" });
  const [events, setEvents] = useState<Record<string, string>>({});
  const bottom = useRef<HTMLDivElement>(null),
    input = useRef<HTMLTextAreaElement>(null),
    panel = useRef<HTMLDialogElement>(null),
    started = useRef<Promise<void>>(undefined);
  const p = account?.profile ?? starter,
    count = cart?.items.reduce((n, i) => n + i.quantity, 0) || 0;
  async function load(guest = false) {
    try {
      let user: Account;
      try {
        user = await api<Account>("profile");
      } catch (e) {
        if (!guest) throw e;
        await api("guest", starter);
        user = await api("profile");
      }
      setAccount(user);
      if (guest) setMessages(savedChat(user.chat_key));
      setCart(await api("cart"));
    } catch (e) {
      setErr((e as Error).message);
    }
  }
  useEffect(() => {
    started.current = load(true);
  }, []);
  useEffect(() => {
    if (!account) return;
    const source = new EventSource("/api/events");
    source.onmessage = (e) => {
      const event = JSON.parse(e.data);
      setEvents((prev) => ({ ...prev, [event.order_id]: event.status }));
    };
    return () => source.close();
  }, [account]);
  useEffect(() => {
    if (account) saveChat(account.chat_key, messages);
  }, [account, messages]);
  useEffect(() => {
    if (messages.length || busy)
      bottom.current?.scrollIntoView({ block: "end" });
  }, [busy, messages, stream.answer]);
  useEffect(() => {
    if (modal) panel.current?.showModal();
    else panel.current?.close();
  }, [modal]);
  function open(m: Modal) {
    setErr("");
    setEditor(p);
    if (m === "orders") setOrders([]);
    setModal(m);
    if (m === "orders")
      void api<{ orders: Order[] }>("orders")
        .then((r) => setOrders(r.orders))
        .catch((e) => setErr(e.message));
  }
  // Buttons send exact IDs to Genie. The label is what the person reads.
  async function send(q: string, step?: string, label = q) {
    if (!q.trim() || busy || !account) return;
    setDraft("");
    setBusy(true);
    setModal("");
    setErr("");
    setStream({ q: label, answer: "", activity: "Checking your cart" });
    const id = crypto.randomUUID();
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: q, step, id }),
      });
      if (!response.ok) throw Error("I couldn’t connect. Please retry.");
      const reader = response
        .body!.pipeThrough(new TextDecoderStream())
        .getReader();
      let buf = "",
        done = false;
      while (true) {
        const part = await reader.read();
        if (part.done) break;
        const lines = (buf + part.value).split("\n");
        buf = lines.pop()!;
        for (const line of lines) {
          if (!line) continue;
          const e = JSON.parse(line);
          if (e.type === "tool")
            setStream((x) => ({ ...x, activity: e.name.replaceAll("_", " ") }));
          if (e.type === "planning")
            setStream((x) => ({ ...x, activity: "Finding a match" }));
          if (e.type === "delta")
            setStream((x) => ({ ...x, answer: x.answer + e.text }));
          if (e.type === "done") {
            const r = e.result as Reply;
            setMessages((prev) => [...prev, { q: label, r }]);
            setStream({ q: "", answer: "", activity: "" });
            done = true;
            if (r.cart) setCart(r.cart);
            else setCart(await api("cart"));
            if (voice && "speechSynthesis" in window)
              window.speechSynthesis.speak(
                new SpeechSynthesisUtterance(r.text),
              );
          }
        }
      }
      if (!done)
        throw Error("Response interrupted. Review your cart and orders.");
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const listen = () => {
    const w = window as unknown as {
      SpeechRecognition?: new () => Recognition;
      webkitSpeechRecognition?: new () => Recognition;
    };
    type Recognition = {
      lang: string;
      onresult: (e: { results: { transcript: string }[][] }) => void;
      onend: () => void;
      onerror: () => void;
      start: () => void;
    };
    const R = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!R) {
      setErr(
        "Voice input is unavailable in this browser. Type your request below.",
      );
      return;
    }
    const mic = new R();
    mic.lang = "en-IN";
    mic.onresult = (e) => {
      setDraft(e.results[0][0].transcript);
      input.current?.focus();
    };
    mic.onend = () => setListening(false);
    mic.onerror = () => {
      setListening(false);
      setErr(
        "Voice input needs microphone permission and a supported browser.",
      );
    };
    setListening(true);
    mic.start();
  };
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    // The first visit creates a guest session. If it finished after a login,
    // its cookie would replace the account's and sign the person out.
    await started.current;
    setErr("");
    try {
      if (modal === "profile") {
        const updated = {
          ...editor,
          address: String(form.get("address") || "").trim() || undefined,
          budget: Number(form.get("budget")) || null,
          lat: form.get("lat") ? Number(form.get("lat")) : undefined,
          lng: form.get("lng") ? Number(form.get("lng")) : undefined,
        };
        await api("profile", updated, "PUT");
      } else
        await api(modal, {
          email: form.get("email"),
          password: form.get("password"),
          ...(modal === "signup" ? { profile: p } : {}),
        });
      setMessages([]);
      setEvents({});
      setOrders([]);
      await load();
      setModal("");
    } catch (e) {
      setErr((e as Error).message);
    }
  }
  const setQuantity = (item: Dish, n: number) =>
    send(
      "Set quantity " + item.id + " " + n,
      undefined,
      "Change " + item.name + " to " + n,
    );
  const last = messages.at(-1)?.r;
  // A restored chat can hold a preview that has already expired.
  const live = (a: Reply["approval"]) =>
    a && Date.parse(a.expires) > Date.now() ? a : undefined;
  const approval = live(last?.approval);
  const cartPanel = (
    <div className="basket">
      <div className="carthead">
        <ShoppingBag size={22} />
        <h2>Your cart</h2>
        <span>{count}</span>
      </div>
      {count === 0 ? (
        <div className="empty">
          <img src="/bag.svg" alt="" />
          <strong>Your bag is empty</strong>
          <p>Tell Genie what you’re craving and your picks will appear here.</p>
        </div>
      ) : (
        <>
          <div className="lines">
            <strong>{cart!.items[0].restaurant_name}</strong>
            {cart!.items.map((item) => (
              <div className="item" key={item.id}>
                <div className="itemtitle">
                  <span>{item.name}</span>
                  <b>₹{item.line_total}</b>
                </div>
                <div className="row">
                  <div className="counter">
                    <button
                      disabled={busy}
                      aria-label="Decrease quantity"
                      onClick={() =>
                        item.quantity === 1
                          ? send(
                              "Remove " + item.id,
                              undefined,
                              "Remove " + item.name,
                            )
                          : setQuantity(item, item.quantity - 1)
                      }
                    >
                      {item.quantity === 1 ? (
                        <Trash2 size={14} />
                      ) : (
                        <Minus size={15} />
                      )}
                    </button>
                    {item.quantity}
                    <button
                      disabled={busy}
                      aria-label="Increase quantity"
                      onClick={() => setQuantity(item, item.quantity + 1)}
                    >
                      <Plus size={15} />
                    </button>
                  </div>
                  <small>{item.eta_minutes} min</small>
                </div>
                {item.eligible ? (
                  <Fit dish={item} profile={p} />
                ) : (
                  <p role="alert">Review your current profile restrictions.</p>
                )}
              </div>
            ))}
          </div>
          <div className="price">
            <div className="row">
              <span>Delivery</span>
              <span>Free</span>
            </div>
            <div className="row">
              <b>Total</b>
              <b>₹{cart!.total}</b>
            </div>
            <p>
              {cart!.destination} · {cart!.eta_minutes} min
            </p>
            <button
              className="primary"
              disabled={busy || !!cart?.blockers.length}
              onClick={() =>
                approval ? send("Yes", approval.step) : send("Review cart")
              }
            >
              {approval
                ? (approval.second ? "Confirm again" : "Place order") +
                  " · ₹" +
                  cart!.total
                : "Review cart"}
            </button>
          </div>
        </>
      )}
      <div className="guard">
        <ShieldCheck size={19} />
        <span>You’ll always confirm before we place your order.</span>
      </div>
    </div>
  );
  return (
    <>
      <header>
        <div className="nav">
          <div className="brand">
            <img src="/logo.svg" alt="" />
            twiggy
          </div>
          <button className="location" onClick={() => open("profile")}>
            <MapPin size={18} />
            <b>{p.city}</b>
            <ChevronDown size={15} />
          </button>
          <div className="spacer" />
          <button
            className="navlink"
            aria-label="Orders"
            onClick={() => open("orders")}
          >
            <History size={19} />
            <span>Orders</span>
          </button>
          <button
            aria-label="Account"
            className="avatar"
            onClick={() => open(account?.email ? "profile" : "login")}
          >
            {account?.email ? (
              account.email[0].toUpperCase()
            ) : (
              <UserRound size={19} />
            )}
          </button>
          <button
            className="mobcart"
            aria-label="Open cart"
            onClick={() => open("cart")}
          >
            <ShoppingBag size={19} />
            {count}
          </button>
        </div>
      </header>
      <main>
        <section className="conversation">
          <div className="bar">
            <span className="genie">
              <Sparkles size={18} /> Genie
            </span>
            <button
              aria-label={voice ? "Turn readback off" : "Turn readback on"}
              title="Read replies aloud"
              className="audio"
              onClick={() => {
                setVoice(!voice);
                if (voice) window.speechSynthesis?.cancel();
              }}
            >
              {voice ? <Volume2 size={17} /> : <VolumeX size={17} />}
            </button>
            <div className="spacer" />
            <button onClick={() => open("profile")} className="prefs">
              <SlidersHorizontal size={16} />
              Preferences
            </button>
          </div>
          <div className="scroll">
            {!messages.length && !busy ? (
              <div className="welcome">
                <div className="hero">
                  <div className="heroText">
                    <h1>
                      What are you
                      <br />
                      <em>craving?</em>
                    </h1>
                    <p>
                      Tell me your mood, budget or diet. I’ll find your next
                      meal.
                    </p>
                  </div>
                  <img
                    src="/lunch.svg"
                    alt="A South Indian meal with chutney"
                  />
                </div>
                <div className="prefrow">
                  <button onClick={() => open("profile")}>
                    <Leaf size={14} />
                    {diets[p.diet]}
                  </button>
                  {p.allergens.length > 0 && (
                    <button onClick={() => open("profile")}>
                      <ShieldCheck size={15} />
                      No {p.allergens[0].replace("_", " ")}
                      {p.allergens.length > 1
                        ? " +" + (p.allergens.length - 1)
                        : ""}
                    </button>
                  )}
                  {!!p.budget && (
                    <button onClick={() => open("profile")}>
                      ₹{p.budget} budget
                    </button>
                  )}
                </div>
                <div className="picktitle">Try asking Genie</div>
                <div className="picks">
                  {prompts.map(({ icon: Icon, title, sub, message }, i) => (
                    <button
                      key={title}
                      disabled={!account || busy}
                      onClick={() => send(message)}
                    >
                      <span className={"tile t" + i}>
                        <Icon size={22} />
                      </span>
                      <span>
                        <b>{title}</b>
                        <small>{sub}</small>
                      </span>
                      <ChevronRight className="chev" size={16} />
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="thread">
                {messages.map(({ q, r }, i) => {
                  const current = i === messages.length - 1 && !busy;
                  return (
                    <div key={i} className="exchange">
                      <div className="user">{q}</div>
                      <div className="sender">
                        <Sparkles size={17} /> Genie
                      </div>
                      <div className="copy">{r.text}</div>
                      {r.trace.length > 0 && (
                        <details className="trace">
                          <summary>
                            <CheckCircle2 size={14} />
                            {r.trace.length} tool{" "}
                            {r.trace.length === 1 ? "call" : "calls"} ·{" "}
                            {r.mode === "rules"
                              ? "Local rules"
                              : r.mode === "local"
                                ? "Local model"
                                : "Hosted model"}
                            <ChevronDown size={14} />
                          </summary>
                          {r.trace.map((x, j) => (
                            <div className="row" key={j}>
                              <code>{x.name}</code>
                              <small>
                                {x.ok ? "Done" : "Blocked"} · {x.ms} ms
                              </small>
                            </div>
                          ))}
                        </details>
                      )}
                      {r.choices?.map((d) => (
                        <div className="option" key={d.id}>
                          <div className="row">
                            <div>
                              <b>{d.name}</b>
                              <small>
                                {d.restaurant_name} · ★ {d.rating} ·{" "}
                                {d.eta_minutes} min
                              </small>
                            </div>
                            <b>₹{d.price}</b>
                          </div>
                          <div className="row">
                            <Fit dish={d} profile={p} />
                            {current && (
                              <button
                                className="outline"
                                onClick={() =>
                                  send(
                                    "Add " + d.id,
                                    undefined,
                                    "Add " + d.name,
                                  )
                                }
                              >
                                Add <Plus size={15} />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                      {r.approval && r.cart && (
                        <div className="receipt">
                          <strong>
                            <ReceiptText size={18} />
                            Order preview
                          </strong>
                          {r.cart.items.map((x) => (
                            <div key={x.id}>
                              <div className="row">
                                <span>
                                  {x.quantity} × {x.name}
                                </span>
                                <b>₹{x.line_total}</b>
                              </div>
                              <Fit dish={x} profile={p} />
                            </div>
                          ))}
                          <div className="row">
                            <span>Delivery · ₹0</span>
                            <b>Total ₹{r.cart.total}</b>
                          </div>
                          {current && live(r.approval) && (
                            <>
                              <div className="actions">
                                <button
                                  className="primary"
                                  onClick={() => send("Yes", r.approval!.step)}
                                >
                                  {r.approval.second
                                    ? "Confirm again"
                                    : "Yes, place order"}{" "}
                                  · ₹{r.cart.total}
                                </button>
                                <button
                                  className="outline"
                                  onClick={() => send("No")}
                                >
                                  No thanks
                                </button>
                              </div>
                              <small>
                                Valid until{" "}
                                {new Date(
                                  r.approval.expires,
                                ).toLocaleTimeString()}
                              </small>
                            </>
                          )}
                        </div>
                      )}
                      {r.order && (
                        <div className="tracking">
                          <Check size={17} />{" "}
                          {(
                            events[r.order.order_id] || r.order.status
                          ).replaceAll("_", " ")}{" "}
                          · #{r.order.order_id.slice(0, 8)}
                        </div>
                      )}
                      {current && r.text.includes("switch restaurant") && (
                        <button
                          className="outline"
                          onClick={() => send("Switch restaurant")}
                        >
                          Replace cart
                        </button>
                      )}
                    </div>
                  );
                })}
                {busy && stream.q && (
                  <>
                    <div className="user">{stream.q}</div>
                    <div className="sender">
                      <Sparkles size={18} /> Genie
                    </div>
                    <p aria-live="polite">
                      {stream.answer || stream.activity + "…"}
                    </p>
                  </>
                )}
                <div ref={bottom} />
              </div>
            )}
          </div>
          <div className="foot">
            {err && !modal && <div role="alert">{err}</div>}
            <form
              className="compose"
              onSubmit={(e) => {
                e.preventDefault();
                void send(draft);
              }}
            >
              <textarea
                aria-label="Message Genie"
                value={draft}
                ref={input}
                maxLength={600}
                rows={1}
                placeholder={listening ? "Listening…" : "What would you like?"}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void send(draft);
                  }
                }}
              />
              <button
                className={listening ? "listening" : ""}
                type="button"
                aria-label="Voice input"
                onClick={listen}
              >
                <Mic size={20} />
              </button>
              <button
                className="send"
                disabled={!account || !draft.trim() || busy}
                aria-label="Send"
              >
                <ArrowUp size={22} />
              </button>
            </form>
            <div className="note">
              English or Hinglish · Simulated delivery · No real payments
            </div>
          </div>
        </section>
        <aside>{cartPanel}</aside>
      </main>
      <dialog ref={panel} onCancel={() => setModal("")}>
        <button
          className="close"
          aria-label="Close"
          onClick={() => setModal("")}
        >
          <X size={20} />
        </button>
        {modal === "cart" ? (
          cartPanel
        ) : modal === "orders" ? (
          <>
            <h2>Recent orders</h2>
            {!orders.length && <p>No orders yet.</p>}
            {orders.map((o) => (
              <div className="option" key={o.order_id}>
                <strong>
                  {o.receipt.items
                    .map((x) => x.quantity + " × " + x.name)
                    .join(", ")}
                </strong>
                <p>
                  ₹{o.receipt.total} ·{" "}
                  {(events[o.order_id] || o.status).replaceAll("_", " ")}
                </p>
                {["PLACED", "ACCEPTED"].includes(
                  events[o.order_id] || o.status,
                ) && (
                  <button
                    className="outline"
                    onClick={() =>
                      send(
                        "Cancel order " + o.order_id,
                        undefined,
                        "Cancel my order",
                      )
                    }
                  >
                    Cancel order
                  </button>
                )}
              </div>
            ))}
            {p.memory && (
              <button className="primary" onClick={() => send("My usual")}>
                Find my usual
              </button>
            )}
          </>
        ) : (
          <form key={modal} onSubmit={submit}>
            <h2>
              {modal === "profile"
                ? "Your preferences"
                : modal === "signup"
                  ? "Create an account"
                  : "Welcome back"}
            </h2>
            {modal === "profile" ? (
              <>
                <label>
                  Delivery city
                  <select
                    value={editor.city}
                    onChange={(e) =>
                      setEditor({
                        ...editor,
                        city: e.target.value as Profile["city"],
                        lat: undefined,
                        lng: undefined,
                        address: undefined,
                      })
                    }
                  >
                    {towns.map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </label>
                {editor.city !== p.city && (
                  <small>Changing city will clear your cart.</small>
                )}
                <div key={editor.city}>
                  <label>
                    Address
                    <input
                      name="address"
                      defaultValue={editor.address}
                      placeholder="City centre (simulated)"
                    />
                  </label>
                  <details>
                    <summary>Delivery coordinates</summary>
                    <small>
                      Without coordinates, ETA uses the city centre.
                    </small>
                    <div className="row">
                      <input
                        name="lat"
                        aria-label="Latitude"
                        type="number"
                        step="any"
                        defaultValue={editor.lat}
                        placeholder="Latitude"
                      />
                      <input
                        name="lng"
                        aria-label="Longitude"
                        type="number"
                        step="any"
                        defaultValue={editor.lng}
                        placeholder="Longitude"
                      />
                    </div>
                  </details>
                </div>
                <label>
                  Diet
                  <select
                    value={editor.diet}
                    onChange={(e) =>
                      setEditor({
                        ...editor,
                        diet: e.target.value as Profile["diet"],
                      })
                    }
                  >
                    {Object.entries(diets).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
                <label>Allergens to exclude</label>
                <div className="allergens">
                  {allergens.map((a) => (
                    <button
                      type="button"
                      key={a}
                      aria-pressed={editor.allergens.includes(a)}
                      onClick={() =>
                        setEditor({
                          ...editor,
                          allergens: editor.allergens.includes(a)
                            ? editor.allergens.filter((x) => x !== a)
                            : [...editor.allergens, a],
                        })
                      }
                    >
                      {a.replace("_", " ")}
                    </button>
                  ))}
                </div>
                <label>
                  Budget in ₹
                  <input
                    name="budget"
                    type="number"
                    min="1"
                    defaultValue={editor.budget ?? ""}
                    placeholder="No maximum"
                  />
                </label>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={editor.memory}
                    onChange={(e) =>
                      setEditor({ ...editor, memory: e.target.checked })
                    }
                  />
                  Use delivered orders for “my usual”
                </label>
              </>
            ) : (
              <>
                <label>
                  Email
                  <input
                    type="email"
                    name="email"
                    autoComplete="email"
                    required
                  />
                </label>
                <label>
                  Password
                  <input
                    type="password"
                    name="password"
                    minLength={10}
                    required
                    placeholder="10 or more characters"
                  />
                </label>
              </>
            )}
            {err && <p role="alert">{err}</p>}
            <button className="primary" disabled={busy}>
              {modal === "profile"
                ? "Save preferences"
                : modal === "login"
                  ? "Log in"
                  : "Sign up"}
            </button>
            {modal === "profile" && account?.email ? (
              <button
                type="button"
                className="link"
                onClick={async () => {
                  await api("logout", {});
                  location.reload();
                }}
              >
                Log out · {account.email}
              </button>
            ) : (
              <button
                type="button"
                className="link"
                onClick={() => open(modal === "login" ? "signup" : "login")}
              >
                {modal === "login" ? "Create an account" : "Log in"}
              </button>
            )}
          </form>
        )}
      </dialog>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
