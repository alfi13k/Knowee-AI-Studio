import { useEffect, useRef, useState } from "react";
import {
  path,
  type Catalog,
  type Dashboard,
  type Suggestion,
} from "@kai/contracts";
import { Sparkles, X, Check, RefreshCw } from "lucide-react";
import "./generator.css";
async function call<T>(route: string, data?: unknown): Promise<T> {
  const r = await fetch("/api/v1/" + route, {
    method: data ? "POST" : "GET",
    headers: { "X-Studio": "studio", "Content-Type": "application/json" },
    body: JSON.stringify(data),
    cache: "no-store",
  });
  const result = await r.json().catch(() => null);
  if (!r.ok || !result)
    throw Error(result?.message || "Nie udało się połączyć ze Studio.");
  return result;
}
const usd = (n: number) =>
  new Intl.NumberFormat("pl", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 6,
  }).format(n / 1000000);
const states: Record<string, string> = {
  DONE: "Gotowe",
  FAILED: "Błąd",
  CANCELLED: "Anulowano",
  UNKNOWN: "Sprawdź koszt",
  QUEUED: "W kolejce",
  RUNNING: "Generowanie…",
};
export function Generator({
  categories,
  initial,
  close,
  saved,
}: {
  categories: Catalog["categories"];
  initial: string;
  close: () => void;
  saved: () => void;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  const [data, set] = useState<Dashboard>(),
    [category, choose] = useState(initial),
    [brief, write] = useState(""),
    [count, number] = useState(5),
    [mode, change] = useState("ai"),
    [raw, paste] = useState(""),
    [busy, lock] = useState(false),
    [error, warn] = useState(""),
    [id, pick] = useState(""),
    [confirm, allow] = useState(false);
  const key = useRef({ id: "", body: "" });
  async function refresh() {
    const d = await call<Dashboard>("batches");
    set(d);
    return d;
  }
  useEffect(() => {
    const dialog = modal.current!;
    dialog.showModal();
    void refresh()
      .then((d) => {
        if (!d.enabled) change("manual");
      })
      .catch((e) => warn(e.message));
  }, []);
  const running = data?.batches.some((b) =>
    ["QUEUED", "RUNNING"].includes(b.state),
  );
  useEffect(() => {
    if (!running || busy) return;
    const t = setTimeout(
      () => void refresh().catch((e) => warn(e.message)),
      2000,
    );
    return () => clearTimeout(t);
  }, [data, busy, running]);
  async function act(route: string, body: unknown) {
    lock(true);
    warn("");
    try {
      const result = await call<{ id: string }>(route, body);
      if (route === "batches") {
        pick(result.id);
        allow(false);
        key.current.body = "";
        paste("");
      }
      if (route.startsWith("proposals/")) saved();
      await refresh();
    } catch (e) {
      warn((e as Error).message);
    } finally {
      lock(false);
    }
  }
  function submit() {
    const manual =
      mode === "manual"
        ? raw
            .trim()
            .split(/\r?\n/)
            .filter((s) => s.trim())
            .map((s) => {
              const [title, ...parts] = s.split("|");
              return { title, scope: parts.join("|") };
            })
        : undefined;
    if (
      manual &&
      (manual.length > 20 ||
        manual.some((p) => !p.title.trim() || !p.scope.trim()))
    )
      return warn("Dodaj maksymalnie 20 wierszy w formacie Tytuł | Zakres.");
    const params = {
      categoryId: category,
      brief,
      count,
      manual,
      confirmMicros: manual ? undefined : data?.cap,
    };
    const body = JSON.stringify(params);
    if (key.current.body !== body)
      key.current = { body, id: crypto.randomUUID() };
    void act("batches", { ...params, id: key.current.id });
  }
  const current = data?.batches.find((b) => b.id === id) ?? data?.batches[0];
  return (
    <dialog
      className="gen"
      ref={modal}
      onClose={close}
      aria-label="Generator pomysłów"
    >
      <div className="row">
        <h2>
          <Sparkles /> Generator pomysłów
        </h2>
        <button aria-label="Zamknij generator" onClick={close}>
          <X />
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="columns">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <div className="row">
            <button
              type="button"
              aria-pressed={mode === "ai"}
              onClick={() => change("ai")}
            >
              Generuj z AI
            </button>
            <button
              type="button"
              aria-pressed={mode === "manual"}
              onClick={() => change("manual")}
            >
              Wklej listę
            </button>
          </div>
          <label>
            Kategoria serii
            <select
              value={category}
              required
              onChange={(e) => choose(e.target.value)}
            >
              <option value="">Wybierz kategorię</option>
              {categories
                .filter((c) => c.isActive)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {path(categories, c.id)}
                  </option>
                ))}
            </select>
          </label>
          {mode === "manual" ? (
            <label>
              Propozycje · po jednej w wierszu
              <textarea
                rows={7}
                required
                placeholder="Dlaczego tygrys ma paski? | Rola kamuflażu podczas polowania."
                value={raw}
                onChange={(e) => paste(e.target.value)}
              />
              <small>Tytuł | Zakres · do 20 wierszy</small>
            </label>
          ) : (
            <>
              <label>
                Liczba propozycji
                <input
                  type="number"
                  min={1}
                  max={20}
                  required
                  value={count}
                  onChange={(e) => number(Number(e.target.value))}
                />
              </label>
              <label>
                Wskazówki dla AI
                <textarea
                  rows={3}
                  value={brief}
                  placeholder="Np. zmysły tygrysa, pomiń dietę"
                  maxLength={500}
                  onChange={(e) => write(e.target.value)}
                />
              </label>
              {data && (
                <>
                  <small>
                    {data.model} · dziś (UTC) {usd(data.spent)} z{" "}
                    {usd(data.daily)} z rezerwacjami
                  </small>
                  <p>
                    Do Anthropic trafią ścieżka kategorii, wskazówki i fragmenty
                    tytułów oraz zakresów z CMS i Studio, również szkiców i
                    archiwum.
                  </p>
                  <label className="consent">
                    <input
                      type="checkbox"
                      checked={confirm}
                      onChange={(e) => allow(e.target.checked)}
                    />{" "}
                    Potwierdzam wysyłkę i rezerwację {usd(data.cap)}
                  </label>
                </>
              )}
            </>
          )}
          {data && !data.enabled && (
            <p>
              AI wyłączone. Dodaj ANTHROPIC_API_KEY do .env Studio i uruchom je
              ponownie. Wklejanie działa bez klucza.
            </p>
          )}
          <button
            disabled={
              busy ||
              !data ||
              (mode === "ai" &&
                (!confirm ||
                  !data.enabled ||
                  data.spent + data.cap > data.daily))
            }
            className="action"
          >
            {mode === "ai" ? "Uruchom generowanie" : "Sprawdź propozycje"}
          </button>
        </form>
        <section>
          <div className="row">
            <h3>Historia serii</h3>
            <button
              disabled={busy}
              onClick={() => {
                warn("");
                void refresh().catch((e) => warn(e.message));
              }}
            >
              <RefreshCw /> Odśwież
            </button>
          </div>
          {current && data ? (
            <>
              <select
                aria-label="Historia serii"
                value={current.id}
                onChange={(e) => pick(e.target.value)}
              >
                {data.batches.map((b) => (
                  <option value={b.id} key={b.id}>
                    {new Date(b.createdAt).toLocaleString("pl")} · {b.label} ·{" "}
                    {states[b.state]}
                  </option>
                ))}
              </select>
              <h3>
                {states[current.state]} · {current.proposals.length}/
                {current.requested}
              </h3>
              <small>
                {current.model === "manual" ? "Lista ręczna" : current.model} ·{" "}
                {current.usedMicros === null
                  ? "Rezerwacja " + usd(current.reservedMicros)
                  : "Szacunek " + usd(current.usedMicros)}{" "}
                · {current.brief}
              </small>
              {current.note && <p>{current.note}</p>}
              {["RUNNING", "QUEUED"].includes(current.state) && (
                <button
                  disabled={busy}
                  onClick={() => act("batches/" + current.id + "/cancel", {})}
                >
                  Anuluj zadanie
                </button>
              )}
              {current.proposals.map((p) => (
                <Item key={p.id + p.revision} p={p} busy={busy} act={act} />
              ))}
            </>
          ) : (
            <div className="empty">
              Tu porównasz pomysły z katalogiem i wybierzesz tematy do
              zapisania. Akceptacja zapisuje pomysł wyłącznie w Studio.
            </div>
          )}
        </section>
      </div>
    </dialog>
  );
}
function Item({
  p,
  busy,
  act,
}: {
  p: Suggestion;
  busy: boolean;
  act: (route: string, data: unknown) => void;
}) {
  const [title, set] = useState(p.title),
    [scope, write] = useState(p.scope),
    [reason, explain] = useState("");
  const changed = title !== p.title || scope !== p.scope,
    blocked = p.matches.some(
      (m) =>
        m.exact && (!m.key.startsWith("proposal:") || m.origin === "Odrzucone"),
    );
  const decide = (action: string) =>
    act("proposals/" + p.id, {
      action,
      title,
      scope,
      reason,
      revision: p.revision,
      signature: p.signature,
    });
  if (p.status !== "PENDING")
    return (
      <div className="suggest">
        <strong>{title}</strong>
        {scope}
        <small>
          {p.status === "ACCEPTED" ? "Zapisano w Studio" : "Odrzucono"}
        </small>
        {p.status === "REJECTED" && (
          <button disabled={busy} onClick={() => decide("REOPEN")}>
            Rozpatrz ponownie
          </button>
        )}
      </div>
    );
  return (
    <div className="suggest">
      <b className={p.matches.length ? "review" : ""}>
        {blocked
          ? "Duplikat"
          : p.matches.length
            ? "Do porównania"
            : "Nie wykryto podobieństwa"}
      </b>
      <input
        aria-label="Tytuł propozycji"
        value={title}
        maxLength={240}
        onChange={(e) => set(e.target.value)}
      />
      <textarea
        aria-label="Zakres propozycji"
        value={scope}
        maxLength={1500}
        rows={3}
        onChange={(e) => write(e.target.value)}
      />
      {p.matches.map((m) => (
        <details key={m.key}>
          <summary>
            {m.origin} · {m.title}
          </summary>
          {m.why} — {m.scope || "Brak zakresu"}
          {["cms", "article"].includes(m.key.split(":")[0]) && (
            <a
              href={"http://127.0.0.1:3000/topics/" + m.key.split(":")[1]}
              target="_blank"
              rel="noreferrer"
            >
              Otwórz w CMS
            </a>
          )}
        </details>
      ))}
      {p.matches.length > 0 && !blocked && (
        <input
          placeholder="Co odróżnia ten temat?"
          aria-label="Uzasadnienie"
          value={reason}
          maxLength={500}
          onChange={(e) => explain(e.target.value)}
        />
      )}
      {blocked && (
        <small>
          Zmień tytuł lub zawęź zakres. Odrzucony pomysł możesz ponownie
          otworzyć w historii.
        </small>
      )}
      <div className="row">
        <button disabled={busy || changed} onClick={() => decide("REJECT")}>
          Odrzuć
        </button>
        {changed ? (
          <button
            disabled={busy}
            className="action"
            onClick={() => decide("EDIT")}
          >
            Zapisz i porównaj
          </button>
        ) : (
          <button
            className="action"
            disabled={busy || blocked || (!!p.matches.length && !reason.trim())}
            onClick={() => decide("ACCEPT")}
          >
            <Check />
            {p.matches.length ? "Uznaj za odrębny" : "Akceptuj"}
          </button>
        )}
      </div>
    </div>
  );
}
