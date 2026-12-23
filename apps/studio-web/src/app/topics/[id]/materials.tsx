import { useState, useEffect, useRef } from "react";
import {
  type Section,
  type Desk,
  type Item,
  type Collection,
  type Content,
  levels,
  types,
  choices,
  patterned,
  sections,
  issue,
  empty,
  option,
  styleWarnings,
} from "@kai/contracts";
import { Plus, Sparkles, Trash2, ArrowUp } from "lucide-react";
import { call } from "./parts";
import "./materials.css";
const money = (n: number) =>
  new Intl.NumberFormat("pl", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 6,
  }).format(n / 1e6);
const messages: Record<string, string> = {
  RUNNING: "Generuję…",
  QUEUED: "W kolejce",
  FAILED: "Błąd",
  UNKNOWN: "Sprawdź koszt",
  CANCELLED: "Anulowano",
  DONE: "Gotowe",
};
export function Materials({
  topicId,
  desk,
  approved,
  kind,
}: {
  topicId: string;
  desk: Desk;
  approved: boolean;
  kind: Section;
}) {
  const url = "topics/" + topicId + "/materials";
  const [data, set] = useState<Collection>(),
    [busy, lock] = useState(false),
    [error, warn] = useState(""),
    [archive, filter] = useState(false),
    [selected, pick] = useState(""),
    [c, edit] = useState<Content>(),
    [dirty, mark] = useState(false),
    [checked, verify] = useState(false);
  const [count, num] = useState(25),
    [type, choose] = useState<Content["type"]>("SINGLE_CHOICE"),
    [difficulty, level] = useState<Content["difficulty"]>("EASY"),
    [brief, write] = useState("");
  const base = desk.current?.content,
    version = desk.current?.version;
  const key = useRef({ id: "", params: "" });
  const [revision, remember] = useState<number>();
  const jobs = data?.jobs.filter((j) => j.kind === kind) ?? [];
  const running = data?.jobs.find((j) =>
    ["QUEUED", "RUNNING"].includes(j.state),
  );
  useEffect(() => {
    if ((data && !running) || busy) return;
    const t = setTimeout(
      () =>
        void call<Collection>(url)
          .then(set)
          .catch((e) => warn(e.message)),
      data ? 2500 : 0,
    );
    return () => clearTimeout(t);
  }, [data, busy, url]);
  useEffect(() => {
    if (!dirty) return;
    function stop(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = true;
    }
    window.addEventListener("beforeunload", stop);
    return () => window.removeEventListener("beforeunload", stop);
  }, [dirty]);
  function leave() {
    return !dirty || confirm("Porzucić niezapisany materiał?");
  }
  function open(item?: Item) {
    if (!leave()) return;
    edit(
      item?.content ?? {
        ...empty(),
        ...(kind === "questions" ? initial(type) : {}),
        difficulty,
      },
    );
    remember(item?.revision);
    pick(item?.id ?? "");
    verify(false);
    mark(false);
    warn("");
  }
  function change(patch: Partial<Content>) {
    edit((old) => old && { ...old, ...patch });
    mark(true);
    verify(false);
  }
  const rows =
    data?.items.filter(
      (t) => t.kind === kind && (t.state === "ARCHIVED") === archive,
    ) ?? [];
  const active = rows.find((m) => m.id === selected);
  const pending = jobs.find((j) => j.id === running?.id);
  async function run(action: string) {
    if (busy || !version) return;
    if (
      action === "GENERATE" &&
      !confirm(
        "Przekazać do Anthropic zatwierdzone bloki, dowody, wcześniejsze tytuły i wskazówki? Rezerwacja " +
          money(desk.cap),
      )
    )
      return;
    if (action === "ARCHIVE" && !confirm("Przenieść do archiwum?")) return;
    lock(true);
    warn("");
    try {
      const params = {
        kind,
        action,
        baseVersion: version,
        brief,
        type,
        difficulty,
        count,
      };
      if (key.current.params !== JSON.stringify(params))
        key.current = {
          params: JSON.stringify(params),
          id: crypto.randomUUID(),
        };
      if (action === "CANCEL" && pending)
        await call("batches/" + pending.id + "/cancel", {});
      else
        await call(
          url,
          action === "GENERATE"
            ? { ...params, id: key.current.id, confirmMicros: desk.cap }
            : {
                kind,
                action,
                baseVersion: version,
                content: c,
                id: selected || undefined,
                revision,
                checked,
              },
        );
      key.current.params = "";
      if (!["GENERATE", "CANCEL"].includes(action)) {
        mark(false);
        edit(undefined);
        pick("");
        if (action === "RESTORE") filter(false);
      }
      set(await call<Collection>(url));
    } catch (e) {
      warn((e as Error).message);
    } finally {
      lock(false);
    }
  }
  const problem = base && c ? issue(kind, c, base) : "";
  const style = c
    ? styleWarnings([c.title, c.body, c.push, c.explanation].join(" "))
    : [];
  const controls = (
    t: Content["type"],
    d: Content["difficulty"],
    setT: (t: Content["type"]) => void,
    setD: (d: Content["difficulty"]) => void,
  ) => (
    <div className="two">
      <label>
        Typ pytania
        <select value={t} onChange={(e) => setT(e.target.value as typeof t)}>
          {Object.entries(types).map(([k, l]) => (
            <option value={k} key={k}>
              {l}
            </option>
          ))}
        </select>
      </label>
      <label>
        Trudność
        <select value={d} onChange={(e) => setD(e.target.value as typeof d)}>
          {Object.entries(levels).map(([k, l]) => (
            <option value={k} key={k}>
              {l}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
  return (
    <div className="mat" data-unsaved={dirty}>
      {!approved && (
        <p>
          Zatwierdź bieżący artykuł w zakładce Kontrola, aby tworzyć i
          zatwierdzać materiały. Poprzednie wersje pozostają dostępne.
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="spread">
        <div>
          {!archive && (
            <section className="sheet">
              <div className="row">
                <h2>{sections[kind]}</h2>
                <button
                  disabled={desk.topic.shipment !== "OPEN" || !approved || busy}
                  onClick={() => open()}
                >
                  <Plus /> Dodaj ręcznie
                </button>
              </div>
              {kind === "questions" &&
                controls(type, difficulty, choose, level)}
              <small>
                Studio szuka nowych informacji. Może zwrócić mniej pozycji, niż
                podasz.
              </small>
              <div className="setup">
                <label>
                  Maksymalnie
                  <input
                    type="number"
                    min={1}
                    max={25}
                    value={count}
                    onChange={(e) => num(Number(e.target.value))}
                  />
                </label>
                <label>
                  Wskazówki
                  <input
                    maxLength={500}
                    placeholder="np. zachowanie nocą"
                    value={brief}
                    onChange={(e) => write(e.target.value)}
                  />
                </label>
              </div>
              <div className="row">
                <small>
                  {desk.enabled
                    ? "Rezerwacja " +
                      money(desk.cap) +
                      " · dziś " +
                      money(data?.spent ?? 0) +
                      " / " +
                      money(desk.daily)
                    : "Dodaj ANTHROPIC_API_KEY w .env Studio."}
                </small>
                <button
                  className="action"
                  disabled={
                    !data ||
                    desk.topic.shipment !== "OPEN" ||
                    !approved ||
                    busy ||
                    !!running ||
                    !desk.enabled ||
                    data.spent + desk.cap > desk.daily ||
                    !Number.isInteger(count) ||
                    count < 1 ||
                    count > 25
                  }
                  onClick={() => run("GENERATE")}
                >
                  <Sparkles /> Generuj
                </button>
              </div>
              {jobs.slice(0, 1).map((j) => (
                <div key={j.id}>
                  <b>{messages[j.state]}</b> · {j.note}{" "}
                  {j.usedMicros !== null && money(j.usedMicros)}
                  {pending && (
                    <button disabled={busy} onClick={() => run("CANCEL")}>
                      Anuluj zadanie
                    </button>
                  )}
                </div>
              ))}
              {running && !pending && (
                <small>Trwa generowanie w innej sekcji.</small>
              )}
            </section>
          )}
          <section className="sheet">
            <div className="row">
              <h3>
                {archive ? "Archiwum" : "Materiały"} · {rows.length}
              </h3>
              <button
                onClick={() => {
                  if (leave()) {
                    filter(!archive);
                    edit(undefined);
                    mark(false);
                    pick("");
                  }
                }}
              >
                {archive ? "Wróć do listy" : "Archiwum"}
              </button>
            </div>
            {rows.map((m, i) => (
              <button
                key={m.id}
                disabled={busy}
                className="matRow"
                aria-pressed={selected === m.id}
                onClick={() => open(m)}
              >
                <small>
                  {i + 1} ·{" "}
                  {m.baseVersion !== version || !approved
                    ? "Do ponownego sprawdzenia"
                    : m.state === "APPROVED"
                      ? "Zatwierdzono"
                      : archive
                        ? "Archiwum"
                        : "Szkic"}{" "}
                  · artykuł v{m.baseVersion}
                </small>
                {m.content.title}
              </button>
            ))}
            {!rows.length && <small>Brak pozycji w tym widoku.</small>}
          </section>
        </div>
        {!c ? (
          <section className="sheet">
            <h3>Podgląd i weryfikacja</h3>Wybierz pozycję lub dodaj własną.
            Każdy materiał ma osobną historię i powiązania z tekstem.
          </section>
        ) : (
          <section className="sheet">
            <fieldset
              disabled={
                desk.topic.shipment !== "OPEN" || !approved || archive || busy
              }
            >
              <h3>{active ? "Edycja" : "Nowa pozycja"} · EN</h3>
              {kind === "questions" &&
                controls(
                  c.type,
                  c.difficulty,
                  (t) => change(initial(t)),
                  (difficulty) => change({ difficulty }),
                )}
              <label>
                {kind === "facts"
                  ? "Tytuł ciekawostki"
                  : kind === "cards"
                    ? "Awers"
                    : "Pytanie"}
                <textarea
                  maxLength={500}
                  value={c.title}
                  onChange={(e) => change({ title: e.target.value })}
                />
              </label>
              {kind === "questions" ? (
                <Answers c={c} change={change} />
              ) : (
                <label>
                  {kind === "cards" ? "Rewers" : "Treść ciekawostki"}
                  <textarea
                    rows={4}
                    maxLength={4000}
                    value={c.body}
                    onChange={(e) => change({ body: e.target.value })}
                  />
                </label>
              )}
              {kind === "facts" ? (
                <>
                  <label>
                    Zajawka PUSH
                    <input
                      maxLength={500}
                      value={c.push}
                      onChange={(e) => change({ push: e.target.value })}
                    />
                  </label>
                  <small>{c.push.length} znaków · zalecane 60–120</small>
                  <label>
                    Kadr 9:16
                    <input
                      maxLength={1000}
                      value={c.photo}
                      onChange={(e) => change({ photo: e.target.value })}
                    />
                  </label>
                </>
              ) : (
                <label>
                  Wyjaśnienie{kind === "cards" && " (opcjonalne)"}
                  <textarea
                    maxLength={4000}
                    value={c.explanation}
                    onChange={(e) => change({ explanation: e.target.value })}
                  />
                </label>
              )}
              {style.length > 0 && <p>Sprawdź styl · {style.join(", ")}</p>}
              <h3>Dowody w artykule v{version}</h3>
              {base?.blocks.map(
                (b, i) =>
                  b.type !== "heading" && (
                    <div className="proof" key={b.id}>
                      <label className="tick">
                        <input
                          type="checkbox"
                          checked={c.refs.includes(b.id)}
                          onChange={(e) =>
                            change({
                              refs: e.target.checked
                                ? [...c.refs, b.id]
                                : c.refs.filter((id) => id !== b.id),
                            })
                          }
                        />
                        B{i + 1} · {b.text}
                      </label>
                      {b.sources.map((id) => {
                        const s = base.sources.find((t) => t.id === id);
                        return (
                          <small key={id}>
                            {s?.name} · {s?.location} · {s?.claim}{" "}
                            {s?.limitations}
                          </small>
                        );
                      })}
                    </div>
                  ),
              )}
              {c.refs.some(
                (id) =>
                  !base?.blocks.some(
                    (b) => b.id === id && b.type !== "heading",
                  ),
              ) && (
                <button onClick={() => change({ refs: [] })}>
                  Wyczyść nieaktualne powiązania
                </button>
              )}
              {problem && <p>{problem}</p>}
              <label className="tick">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) => verify(e.target.checked)}
                />
                Sprawdziłem treść, odpowiedź i zgodność z dowodami
              </label>
              <div className="row">
                <button disabled={!c.title.trim()} onClick={() => run("SAVE")}>
                  Zapisz szkic
                </button>
                <button
                  className="action"
                  disabled={!!problem || !checked}
                  onClick={() => run("APPROVE")}
                >
                  Zatwierdź materiał
                </button>
              </div>
            </fieldset>
            {active && (
              <>
                <details>
                  <summary>Historia · {active.versions.length}</summary>
                  {active.versions.map((v) => (
                    <button
                      key={v.revision}
                      disabled={
                        desk.topic.shipment !== "OPEN" ||
                        busy ||
                        archive ||
                        !approved
                      }
                      onClick={() => {
                        if (leave()) change(v.content);
                      }}
                    >
                      Wczytaj v{v.revision} · {v.content.title}
                    </button>
                  ))}
                </details>
                <button
                  disabled={
                    desk.topic.shipment !== "OPEN" || !approved || busy || dirty
                  }
                  onClick={() => run(archive ? "RESTORE" : "ARCHIVE")}
                >
                  {archive ? "Przywróć" : "Archiwizuj"}
                </button>
              </>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
function initial(type: Content["type"]): Partial<Content> {
  return {
    type,
    pattern: "",
    answer: null,
    solution: "",
    options: choices.has(type)
      ? [option(), option()].map((o, i) => ({
          ...o,
          text: type === "TRUE_FALSE" ? ["True", "False"][i] : "",
        }))
      : [],
  };
}
function Answers({
  c,
  change,
}: {
  c: Content;
  change: (p: Partial<Content>) => void;
}) {
  const { type, options } = c;
  if (!choices.has(type))
    return (
      <>
        {patterned.has(type) && (
          <label>
            Wzór lub układ liter
            <input
              value={c.pattern}
              maxLength={500}
              onChange={(e) => change({ pattern: e.target.value })}
            />
          </label>
        )}
        {type === "NUMERIC" ? (
          <label>
            Poprawna liczba
            <input
              type="number"
              step="any"
              value={c.answer ?? ""}
              onChange={(e) =>
                change({
                  answer: e.target.value === "" ? null : Number(e.target.value),
                })
              }
            />
          </label>
        ) : (
          <label>
            {type === "MISSING_DIGITS" ? "Brakujące cyfry" : "Rozwiązanie"}
            <input
              maxLength={500}
              value={c.solution}
              onChange={(e) => change({ solution: e.target.value })}
            />
          </label>
        )}
      </>
    );
  const update = (i: number, patch: Partial<Content["options"][number]>) =>
    change({
      options: options.map((o, j) =>
        i === j
          ? { ...o, ...patch }
          : patch.correct && type !== "MULTIPLE_CHOICE"
            ? { ...o, correct: false }
            : o,
      ),
    });
  return (
    <>
      <small>
        {type === "ORDERING"
          ? "Ustaw poprawną kolejność"
          : type === "MATCHING"
            ? "Wpisz pary"
            : type === "CATEGORIZATION"
              ? "Wpisz elementy i ich grupy"
              : "Zaznacz poprawne odpowiedzi"}
      </small>
      {options.map((o, i) => (
        <div key={o.id} className="row">
          {!["ORDERING", "MATCHING", "CATEGORIZATION"].includes(type) && (
            <input
              aria-label={"Poprawna " + (i + 1)}
              type={type === "MULTIPLE_CHOICE" ? "checkbox" : "radio"}
              checked={o.correct}
              onChange={(e) => update(i, { correct: e.target.checked })}
            />
          )}
          <input
            aria-label={"Opcja " + (i + 1)}
            maxLength={500}
            readOnly={type === "TRUE_FALSE"}
            value={o.text}
            onChange={(e) => update(i, { text: e.target.value })}
          />
          {type === "MATCHING" && (
            <input
              aria-label="Para"
              placeholder="Para"
              maxLength={500}
              value={o.partner ?? ""}
              onChange={(e) => update(i, { partner: e.target.value })}
            />
          )}
          {type === "CATEGORIZATION" && (
            <input
              aria-label="Grupa"
              placeholder="Grupa"
              maxLength={120}
              value={o.group ?? ""}
              onChange={(e) => update(i, { group: e.target.value })}
            />
          )}
          {type === "ORDERING" && i > 0 && (
            <button
              aria-label="Przesuń wyżej"
              onClick={() => {
                const next = [...options];
                next.splice(i - 1, 0, ...next.splice(i, 1));
                change({ options: next });
              }}
            >
              <ArrowUp />
            </button>
          )}
          {type !== "TRUE_FALSE" && (
            <button
              aria-label="Usuń opcję"
              onClick={() =>
                change({ options: options.filter((t) => t.id !== o.id) })
              }
            >
              <Trash2 />
            </button>
          )}
        </div>
      ))}
      {type !== "TRUE_FALSE" && options.length < 40 && (
        <button onClick={() => change({ options: [...options, option()] })}>
          Dodaj odpowiedź
        </button>
      )}
    </>
  );
}
