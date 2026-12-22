import { useEffect, useState, type ReactNode } from "react";
import {
  languages,
  type Panel,
  type Texts,
  type Lang,
  type Desk,
} from "@kai/contracts";
import { Languages, Sparkles, ArrowUpRight } from "lucide-react";
import { call } from "./parts";
import "./languages.css";
const pending = (s: string) => ["RUNNING", "QUEUED"].includes(s);
export function Versions({
  id,
  desk,
  tab,
  dirty,
  children,
}: {
  id: string;
  desk: Desk;
  tab: number;
  dirty: boolean;
  children: ReactNode;
}) {
  const path = "topics/" + id + "/local";
  const [p, set] = useState<Panel>(),
    [error, warn] = useState(""),
    [busy, lock] = useState(false),
    [lang, choose] = useState<Lang>("en"),
    [item, pick] = useState(""),
    [edits, edit] = useState<Texts>(),
    [ai, origin] = useState(false),
    [verified, check] = useState(false);
  const enabled = [2, 5, 6, 7, 8].includes(tab);
  const waiting = p?.jobs.some((j) => pending(j.state));
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const load = () =>
      call<Panel>(path)
        .then((r) => {
          if (alive) set(r);
        })
        .catch((e) => {
          if (alive) warn(e.message);
        });
    if (!p || (waiting && !busy)) void load();
    const t = waiting && !busy ? setInterval(load, 2000) : undefined;
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [path, enabled, waiting, busy, !!p]);
  useEffect(() => {
    if (!edits) return;
    const guard = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [edits]);
  if (!enabled) return children;
  const kind =
    tab === 2 ? "articles" : ["facts", "cards", "questions"][tab - 5];
  const units = p?.items.filter((i) => i.kind === kind) ?? [];
  const u = units.find((i) => i.id === item) ?? units[0];
  const previous = p?.versions.find(
    (v) => v.item === u?.id && v.locale === lang,
  );
  const stale = previous && previous.source !== u?.source;
  const current = edits ?? previous?.fields ?? {};
  const job = p?.jobs.find(
    (j) =>
      j.input.item === u?.id &&
      j.input.locale === lang &&
      j.input.source === u?.source &&
      j.input.revision === (previous?.revision ?? 0),
  );
  const readonly = p?.shipment !== "OPEN" || desk.topic.archived;
  function reset() {
    edit(undefined);
    check(false);
    origin(false);
    warn("");
  }
  function canLeave() {
    return (
      !document.querySelector("[data-unsaved=true]") ||
      confirm("Porzucić niezapisane zmiany?")
    );
  }
  async function run(action: string, extra: object = {}) {
    lock(true);
    warn("");
    try {
      const next = await call<Panel>(path, {
        action,
        item: u?.id,
        locale: lang,
        source: u?.source,
        revision: previous?.revision ?? 0,
        hash: p?.hash,
        ...extra,
      });
      set(next);
      if (action === "SAVE") reset();
      if (["PREPARE", "CANCEL", "SEND"].includes(action)) {
        location.hash = "export";
        location.reload();
      }
    } catch (e) {
      warn((e as Error).message);
      if (tab === 8)
        await call<Panel>(path)
          .then(set)
          .catch(() => {});
    } finally {
      lock(false);
    }
  }
  async function switchTo(l: Lang) {
    if (busy || !canLeave()) return;
    if (l === "en") {
      reset();
      choose(l);
      return;
    }
    lock(true);
    try {
      const next = await call<Panel>(
        path,
        p?.locales.includes(l) ? undefined : { action: "ADD", locale: l },
      );
      set(next);
      reset();
      choose(l);
    } catch (e) {
      warn((e as Error).message);
    } finally {
      lock(false);
    }
  }
  const message = error && <p role="alert">{error}</p>;
  if (tab === 8)
    return (
      <section className="delivery">
        {message}
        {p && (
          <>
            <h2>{p.cmsId ? "✓ Ukończone" : "Eksport do Content Managera"}</h2>
            {p.cmsId ? (
              <>
                <p>
                  CMS przyjął szkic{" "}
                  {new Date(p.acceptedAt!).toLocaleString("pl")}.
                </p>
                <a href={"http://127.0.0.1:3000/topics/" + p.cmsId}>
                  Otwórz temat w CMS <ArrowUpRight />
                </a>
              </>
            ) : (
              <>
                <p>
                  W CMS powstanie jeden szkic. Polski będzie językiem
                  podstawowym, a angielski pozostanie dostępny w tłumaczeniach.
                  Nazwą tematu będzie tytuł artykułu w danym języku.
                </p>
                <strong>
                  {desk.topic.lastPath} · {p.items.length} pozycji ·{" "}
                  {p.included.length} wersji
                </strong>
                <p>
                  Źródła trafiają do CMS jako linki. Opisy zdjęć zostają w
                  pakiecie importu. Wybierz zdjęcia w CMS. Archiwum pozostaje w
                  Studio.
                </p>
                {p.issues.map((s, i) => (
                  <div className="attention" key={i}>
                    {s}
                  </div>
                ))}
                {!!p.excluded.length && (
                  <details open>
                    <summary>
                      Pominięte wersje językowe ({p.excluded.length})
                    </summary>
                    {p.excluded.map((s, i) => (
                      <p key={i}>{s}</p>
                    ))}
                  </details>
                )}
                <details open>
                  <summary>Wersje do wysłania</summary>
                  {p.included.map((s, i) => (
                    <div key={i}>{s}</div>
                  ))}
                </details>
                <div className="row">
                  {p.shipment === "OPEN" ? (
                    <button
                      className="action"
                      disabled={busy || dirty || !!p.issues.length}
                      onClick={() => run("PREPARE")}
                    >
                      Zatwierdź pakiet
                    </button>
                  ) : (
                    <>
                      {p.shipment === "READY" && (
                        <button disabled={busy} onClick={() => run("CANCEL")}>
                          Cofnij zatwierdzenie
                        </button>
                      )}
                      <button
                        className="action"
                        disabled={busy}
                        onClick={() => run("SEND")}
                      >
                        {p.shipment === "SENDING"
                          ? "Ponów eksport"
                          : "Eksportuj do CMS"}
                      </button>
                    </>
                  )}
                </div>
                {dirty && <p>Zapisz najpierw angielski artykuł.</p>}
              </>
            )}
            {p.exportId && <small>Identyfikator eksportu · {p.exportId}</small>}
          </>
        )}
      </section>
    );
  return (
    <>
      {message}
      <div className="languageBar">
        <Languages size={18} />
        {(["en", ...(p?.locales ?? [])] as Lang[]).map((l) => (
          <button
            key={l}
            disabled={busy || dirty}
            aria-pressed={lang === l}
            onClick={() => switchTo(l)}
          >
            {languages[l]}
            {l === "en" ? " · baza" : ""}
          </button>
        ))}
        <select
          aria-label="Dodaj język"
          value=""
          disabled={busy || dirty || readonly}
          onChange={(e) => void switchTo(e.target.value as Lang)}
        >
          <option value="" disabled>
            ＋ Dodaj język
          </option>
          {Object.entries(languages)
            .filter(([l]) => l !== "en" && !p?.locales.includes(l as Lang))
            .map(([l, name]) => (
              <option key={l} value={l}>
                {name}
              </option>
            ))}
        </select>
      </div>
      {lang === "en" ? (
        children
      ) : (
        <section className="delivery" data-unsaved={!!edits}>
          {!u ? (
            <p>Najpierw zapisz oryginał w języku angielskim.</p>
          ) : (
            <>
              <div className="row">
                <select
                  aria-label="Wybierz materiał"
                  value={u.id}
                  onChange={(e) => {
                    if (canLeave()) {
                      reset();
                      pick(e.target.value);
                    }
                  }}
                >
                  {units.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.title}
                    </option>
                  ))}
                </select>
                <strong>
                  {stale
                    ? "Zmieniono oryginał"
                    : edits
                      ? "Niezapisane zmiany"
                      : previous?.approved
                        ? "Zatwierdzono"
                        : previous
                          ? "Szkic"
                          : "Brak przekładu"}
                </strong>
                {previous && (
                  <small>
                    v{previous.revision} ·{" "}
                    {previous.origin === "AI" ? "AI" : "Redakcja"}
                  </small>
                )}
              </div>
              <div className="row">
                <button
                  disabled={
                    busy ||
                    readonly ||
                    waiting ||
                    !desk.enabled ||
                    p!.spent + desk.cap > desk.daily
                  }
                  onClick={() => {
                    if (
                      confirm(
                        "Wysłać angielskie pola tej pozycji do Claude? Rezerwacja " +
                          desk.cap / 1e6 +
                          " USD.",
                      )
                    )
                      run("GENERATE", {
                        id: crypto.randomUUID(),
                        confirmMicros: desk.cap,
                      });
                  }}
                >
                  <Sparkles size={16} />
                  Tłumacz z angielskiego
                </button>
                <small>
                  {!desk.enabled
                    ? "Brak klucza Claude"
                    : waiting
                      ? "Trwa tłumaczenie…"
                      : "Budżet dzienny · " +
                        ((p?.spent ?? 0) / 1e6).toFixed(3) +
                        " / " +
                        desk.daily / 1e6 +
                        " USD"}
                </small>
                {job?.note}
                {job?.result && (
                  <button
                    disabled={readonly || busy}
                    onClick={() => {
                      if (canLeave()) {
                        edit(job.result!);
                        origin(true);
                        check(false);
                      }
                    }}
                  >
                    Wczytaj propozycję AI
                  </button>
                )}
              </div>
              <div className="localPair">
                <b>Angielski · oryginał</b>
                <b>{languages[lang]}</b>
              </div>
              {Object.entries(u.fields).map(([k, s]) => (
                <div key={k} className="localPair">
                  <div>
                    <small>{u.labels[k]}</small>
                    <div style={{ whiteSpace: "pre-wrap" }}>{s}</div>
                  </div>
                  <textarea
                    aria-label={u.labels[k] + " · " + languages[lang]}
                    lang={lang}
                    dir="auto"
                    rows={Math.min(16, Math.max(3, Math.ceil(s.length / 55)))}
                    value={current[k] ?? ""}
                    disabled={readonly || busy}
                    onChange={(e) => {
                      edit({ ...current, [k]: e.target.value });
                      origin(false);
                      check(false);
                    }}
                  />
                </div>
              ))}
              {!readonly && (
                <>
                  <label className="confirmation">
                    <input
                      type="checkbox"
                      checked={verified}
                      onChange={(e) => check(e.target.checked)}
                    />
                    Sprawdziłem tłumaczenie z angielskim oryginałem
                  </label>
                  <div className="row">
                    {[false, true].map((ok) => (
                      <button
                        key={String(ok)}
                        className={ok ? "action" : ""}
                        disabled={busy || (ok && !verified) || (!ok && !edits)}
                        onClick={() =>
                          run("SAVE", {
                            approved: ok,
                            origin: edits
                              ? ai
                                ? "AI"
                                : "HUMAN"
                              : (previous?.origin ?? "HUMAN"),
                            fields: Object.fromEntries(
                              Object.keys(u.fields).map((k) => [
                                k,
                                current[k] ?? "",
                              ]),
                            ),
                          })
                        }
                      >
                        {ok ? "Zatwierdź tłumaczenie" : "Zapisz tłumaczenie"}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </>
          )}
        </section>
      )}
    </>
  );
}
