"use client";
import { Tools } from "./tools";
import { Versions } from "./languages";
import { Materials } from "./materials";
import { styleWarnings, type Section } from "@kai/contracts";
import { use, useEffect, useState, useRef } from "react";
import {
  type Article,
  type Desk,
  type Version,
  ready,
  check,
} from "@kai/contracts";
import { Sources, Blocks, Preview, call } from "./parts";
import { ArrowLeft, Check, Sparkles } from "lucide-react";
import "./desk.css";
const money = (n: number) =>
  (n / 1e6).toLocaleString("pl", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 6,
  });
const states: Record<string, string> = {
  RUNNING: "Generuję…",
  QUEUED: "W kolejce",
  DONE: "Gotowe",
  FAILED: "Błąd",
  CANCELLED: "Anulowano",
  UNKNOWN: "Sprawdź koszt",
};
export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params),
    route = "topics/" + id + "/article";
  const [desk, set] = useState<Desk>(),
    [a, draft] = useState<Article>(),
    [tab, show] = useState(0),
    [dirty, mark] = useState(false),
    [busy, lock] = useState(false),
    [error, warn] = useState(""),
    [old, compare] = useState<Version>(),
    [brief, write] = useState(""),
    [view, mode] = useState("phone"),
    [jobId, pick] = useState("");
  const stamp = useRef(0),
    saving = useRef(false),
    attempt = useRef({ key: "", id: "" });
  useEffect(() => {
    if (location.hash === "#export") show(8);
    call<Desk>(route)
      .then((d) => {
        set(d);
        draft(
          d.current?.content ?? {
            title: d.topic.title,
            lead: "",
            outline: "",
            cover: "",
            blocks: [],
            sources: [],
          },
        );
      })
      .catch((e) => warn(e.message));
  }, [route]);
  const running = desk?.jobs.some((j) =>
    ["RUNNING", "QUEUED"].includes(j.state),
  );
  useEffect(() => {
    if (!running || busy) return;
    const timer = setTimeout(
      () =>
        void call<Desk>(route)
          .then((d) =>
            set((prev) => prev && { ...prev, jobs: d.jobs, spent: d.spent }),
          )
          .catch((e) => warn(e.message)),
      2400,
    );
    return () => clearTimeout(timer);
  }, [desk, busy, running, route]);
  useEffect(() => {
    if (!dirty) return;
    function stop(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = true;
    }
    window.addEventListener("beforeunload", stop);
    const t =
      !busy && !error ? setTimeout(() => void run("AUTO"), 1800) : undefined;
    return () => {
      clearTimeout(t);
      window.removeEventListener("beforeunload", stop);
    };
  }, [dirty, a, busy, error]);
  async function run(action: string, extra: Record<string, unknown> = {}) {
    if (!desk || !a || saving.current) return;
    const generation = action === "WRITE" || action === "OUTLINE";
    if (
      generation &&
      !confirm(
        "Przekazać do Anthropic tytuł, zakres, plan, wskazówki i sprawdzone notatki ze źródeł? Rezerwacja " +
          money(desk.cap) +
          ".",
      )
    )
      return;
    const changing = action === "APPLY" || action === "RESTORE";
    if (
      changing &&
      !confirm(
        "Zapisać wybrany materiał jako nowy szkic? Poprzednia wersja pozostanie w historii.",
      )
    )
      return;
    saving.current = true;
    lock(true);
    warn("");
    const seq = stamp.current;
    try {
      const version = desk.current?.version ?? 0;
      const key = JSON.stringify([version, action, brief]);
      if (attempt.current.key !== key)
        attempt.current = { key, id: crypto.randomUUID() };
      const result = await call<{ version?: number; id?: string }>(
        action === "CANCEL" ? "batches/" + extra.job + "/cancel" : route,
        {
          action,
          version,
          topicRevision: desk.topic.revision,
          ...(generation
            ? { id: attempt.current.id, brief, confirmMicros: desk.cap }
            : changing
              ? extra
              : { content: a }),
        },
      );
      const next = await call<Desk>(route);
      if (
        next.topic.revision !== desk.topic.revision ||
        (next.current?.version ?? 0) !== (result.version ?? version)
      )
        throw Error(
          "Zmieniono temat lub artykuł w innym oknie. Skopiuj poprawki i odśwież stronę.",
        );
      set(next);
      if (generation) {
        attempt.current.key = "";
        pick(result.id!);
      }
      if (result.version && seq === stamp.current) {
        mark(false);
        if (changing) {
          draft(next.current!.content);
          compare(undefined);
          show(
            action === "APPLY" && next.current?.action === "Plan AI" ? 1 : 2,
          );
        }
      }
    } catch (e) {
      warn((e as Error).message);
    } finally {
      saving.current = false;
      lock(false);
    }
  }
  if (!desk || !a)
    return (
      <section className="sheet">
        <a href="/topics">← Tematy</a>
        {error || "Ładowanie warsztatu…"}
      </section>
    );
  function edit(next: Article) {
    stamp.current++;
    draft(next);
    mark(true);
  }
  const { topic, current, jobs } = desk,
    report = check(a);
  const approved =
    current?.approved && current.topicRevision === topic.revision && !dirty;
  const warnings = styleWarnings(
    [a.title, a.lead, ...a.blocks.map((b) => b.text)].join(" "),
  );
  const job = jobs.find((j) => j.id === jobId) ?? jobs[0];
  const canGenerate =
    desk.enabled &&
    !busy &&
    !dirty &&
    !running &&
    current?.topicRevision === topic.revision &&
    a.sources.some(ready) &&
    desk.spent + desk.cap <= desk.daily;
  const tools = (
    <section className="sheet">
      <h3>
        <Sparkles /> {tab === 1 ? "Zaproponuj plan" : "Przygotuj szkic AI"}
      </h3>
      {desk.enabled ? (
        <>
          <label>
            Wskazówki dla AI
            <textarea
              value={brief}
              maxLength={500}
              onChange={(e) => write(e.target.value)}
            />
          </label>
          <small>
            Rezerwacja {money(desk.cap)} · wykorzystano z rezerwacjami{" "}
            {money(desk.spent)} z {money(desk.daily)} dziennie.
          </small>
          {!canGenerate && (
            <small>
              Potrzebujesz zapisanej wersji, sprawdzonego źródła, wolnego limitu
              i zakończenia poprzedniego zadania.
            </small>
          )}
          <button
            disabled={!canGenerate}
            onClick={() => run(tab === 1 ? "OUTLINE" : "WRITE")}
          >
            {tab === 1 ? "Generuj plan" : "Generuj artykuł"}
          </button>
        </>
      ) : (
        <small>
          Możesz pisać ręcznie. Generowanie wymaga ANTHROPIC_API_KEY w .env
          Studio.
        </small>
      )}
      {job && (
        <>
          <select
            aria-label="Wyniki AI"
            value={job.id}
            onChange={(e) => pick(e.target.value)}
          >
            {jobs.map((j, i) => (
              <option key={j.id} value={j.id}>
                #{jobs.length - i} ·{" "}
                {j.promptVersion.startsWith("outline") ? "Plan" : "Artykuł"} z v
                {j.baseVersion} · {states[j.state]}
              </option>
            ))}
          </select>
          <small>
            {job.note} {job.usedMicros !== null && money(job.usedMicros)}
          </small>
          {["RUNNING", "QUEUED"].includes(job.state) && (
            <button
              disabled={busy}
              onClick={() => run("CANCEL", { job: job.id })}
            >
              Anuluj zadanie
            </button>
          )}
          {job.result && (
            <details open>
              <summary>Porównaj propozycję</summary>
              {job.result.gaps && <p>Do weryfikacji · {job.result.gaps}</p>}
              {job.promptVersion.startsWith("outline") ? (
                <div className="fragment">{job.result.content.outline}</div>
              ) : (
                <Preview a={job.result.content} />
              )}
              {job.baseVersion === current?.version ? (
                <button
                  disabled={dirty || busy}
                  onClick={() => run("APPLY", { job: job.id })}
                >
                  Przyjmij jako nowy szkic
                </button>
              ) : (
                <small>
                  Starsza wersja. Możesz skopiować wybrane fragmenty.
                </small>
              )}
            </details>
          )}
        </>
      )}
    </section>
  );
  return (
    <div className="desk">
      <header>
        <a
          href="/topics"
          onClick={(e) => {
            if (
              (dirty || document.querySelector("[data-unsaved=true]")) &&
              !confirm("Wyjść bez zapisywania ostatnich zmian?")
            )
              e.preventDefault();
          }}
        >
          <ArrowLeft />
          Tematy
        </a>
        <small>{topic.lastPath}</small>
        <span>
          {busy
            ? "Zapisywanie…"
            : dirty
              ? "Niezapisane zmiany"
              : approved
                ? "Zatwierdzony"
                : current
                  ? "Zapisano · v" + current.version
                  : "Nowy szkic"}
        </span>
        <button
          className="action"
          disabled={
            busy ||
            topic.archived ||
            topic.shipment !== "OPEN" ||
            (!!current && !dirty && current.topicRevision === topic.revision)
          }
          onClick={() => run("SAVE")}
        >
          Zapisz szkic
        </button>
      </header>
      <article>
        <h1>{topic.title}</h1>
        {topic.shipment !== "OPEN" && (
          <button onClick={() => show(8)}>
            {topic.cmsId
              ? "✓ Ukończone · Otwórz potwierdzenie"
              : "Pakiet zablokowany · Przejdź do eksportu"}
          </button>
        )}
        <a
          style={{ float: "right" }}
          href="/prompts"
          target="_blank"
          rel="noreferrer"
        >
          Claude Sonnet 5.6 · EN · Prompty ↗
        </a>
        <div>{topic.scope}</div>
        <div className="labels">
          {desk.tagNames.map((name, i) => (
            <span key={i}>{name}</span>
          ))}
        </div>
        {topic.archived && (
          <p>Temat w archiwum. Przywróć go na liście, aby edytować.</p>
        )}
        {current && current.topicRevision !== topic.revision && (
          <p>
            Zmieniły się dane tematu. Sprawdź aktualność treści i zapisz nową
            wersję.
          </p>
        )}
        {current && topic.shipment === "OPEN" && !topic.archived && (
          <Tools
            key={id + current.version + ":" + tab}
            id={id}
            desk={desk}
            dirty={dirty || busy}
            onTags={(names) =>
              set((old) => (old ? { ...old, tagNames: names } : old))
            }
          />
        )}
        <div className="tabs">
          {(
            [
              [0, "Źródła i zakres"],
              [1, "Plan"],
              [2, "Artykuł"],
              [5, "Ciekawostki"],
              [6, "Fiszki"],
              [7, "Pytania i odpowiedzi"],
              [3, "Kontrola"],
              [4, "Historia"],
              [8, "Eksport"],
            ] as const
          ).map(([i, label]) => (
            <button
              key={i}
              aria-pressed={tab === i}
              onClick={() => {
                if (
                  tab === i ||
                  !document.querySelector("[data-unsaved=true]") ||
                  window.confirm("Porzucić niezapisany materiał?")
                )
                  show(i);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        {error && <p role="alert">{error}</p>}
        <Versions id={id} desk={desk} tab={tab} dirty={dirty || busy} key={tab}>
          {tab >= 5 ? (
            <Materials
              key={tab}
              topicId={id}
              desk={desk}
              approved={!!approved}
              kind={["facts", "cards", "questions"][tab - 5] as Section}
            />
          ) : (
            <div className="spread">
              <fieldset disabled={topic.archived || topic.shipment !== "OPEN"}>
                {tab === 0 && <Sources a={a} edit={edit} />}
                {tab === 1 && (
                  <section className="sheet">
                    <label>
                      Plan artykułu
                      <textarea
                        rows={10}
                        value={a.outline}
                        maxLength={8000}
                        placeholder="Każda sekcja w osobnym wierszu"
                        onChange={(e) =>
                          edit({ ...a, outline: e.target.value })
                        }
                      />
                    </label>
                  </section>
                )}
                {(tab === 1 || tab === 2) && tools}
                {tab === 2 && <Blocks a={a} edit={edit} />}
                {tab === 3 && (
                  <section className="sheet">
                    <h2>Kontrola redakcyjna</h2>
                    <h3>Wymagania</h3>
                    {report.issues.length
                      ? report.issues.map((t) => <p key={t}>{t}</p>)
                      : "Wszystkie wymagane pola są kompletne."}
                    <h3>Zalecenia</h3>
                    {warnings.length > 0 && (
                      <p>Sprawdź utarte zwroty · {warnings.join(", ")}</p>
                    )}
                    {report.advice.map((t) => (
                      <div key={t}>· {t}</div>
                    ))}
                    <small>
                      Reguła Studio 1 · 200 słów/min. Licznik obejmuje akapity,
                      ramki, listy i cytaty.
                    </small>
                    <small>
                      Sprawdź samodzielnie tytuł, zajawkę oraz zgodność faktów.
                      Zatwierdzenie dotyczy tylko Studio.
                    </small>
                    <button
                      className="action"
                      disabled={approved || busy || !!report.issues.length}
                      onClick={() => run("APPROVE")}
                    >
                      <Check />
                      {approved ? "Zatwierdzony" : "Zatwierdź artykuł"}
                    </button>
                  </section>
                )}
                {tab === 4 && (
                  <section className="sheet">
                    <h2>Historia wersji</h2>
                    {!desk.history.length && "Brak zapisanych wersji."}
                    {desk.history.map((h) => (
                      <button
                        key={h.version}
                        aria-pressed={old?.version === h.version}
                        onClick={() =>
                          call<Version>(route + "/" + h.version)
                            .then(compare)
                            .catch((e) => warn(e.message))
                        }
                      >
                        v{h.version} ·{" "}
                        {(
                          {
                            AUTO: "Autozapis",
                            SAVE: "Zapis",
                            APPROVE: "Zatwierdzenie",
                          } as Record<string, string>
                        )[h.action] ?? h.action}{" "}
                        · {h.origin} ·{" "}
                        {new Date(h.createdAt).toLocaleString("pl")}
                      </button>
                    ))}
                    {old && (
                      <>
                        <h3>Wersja {old.version} · obok aktualna treść</h3>
                        <button
                          disabled={
                            busy || dirty || old.version === current?.version
                          }
                          onClick={() => run("RESTORE", { from: old.version })}
                        >
                          Przywróć jako szkic
                        </button>
                        <small>
                          {check(old.content).count} słów ·{" "}
                          {old.content.sources.length} źródeł
                        </small>
                        <div className="fragment">{old.content.outline}</div>
                        <Preview a={old.content} />
                        {old.content.sources.map((s) => (
                          <details key={s.id}>
                            <summary>{s.name}</summary>
                            {s.claim} · {s.location} · {s.url}
                          </details>
                        ))}
                      </>
                    )}
                  </section>
                )}
              </fieldset>
              <section className="reader">
                <div className="row">
                  <b>
                    {report.count} słów · {report.minutes} min
                  </b>
                  <small>
                    Sprawdzone źródła · {a.sources.filter(ready).length}/
                    {a.sources.length}
                  </small>
                </div>
                <div className="row">
                  {["Podgląd", "Dowody"].map((v, i) => (
                    <button
                      key={v}
                      aria-pressed={(view === "phone") === (i === 0)}
                      onClick={() => mode(i ? "proof" : "phone")}
                    >
                      {v}
                    </button>
                  ))}
                </div>
                {view === "phone" ? (
                  <Preview a={a} />
                ) : (
                  <section className="sheet">
                    {!a.sources.length &&
                      "Dodaj źródło, aby porównać tekst z dowodami."}
                    {a.sources.map((s, i) => (
                      <div key={s.id}>
                        <h3>
                          S{i + 1} · {s.name}
                        </h3>
                        {s.claim}
                        <small>
                          {s.location} · {s.limitations}
                        </small>
                        {a.blocks.map(
                          (b, j) =>
                            b.sources.includes(s.id) && (
                              <div key={b.id}>
                                B{j + 1} · {b.text}
                              </div>
                            ),
                        )}
                      </div>
                    ))}
                  </section>
                )}
              </section>
            </div>
          )}
        </Versions>
      </article>
    </div>
  );
}
