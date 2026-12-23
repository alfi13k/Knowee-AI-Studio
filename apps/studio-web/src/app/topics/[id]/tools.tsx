import { useEffect, useState } from "react";
import { languages, type Desk, type Panel, type Lang } from "@kai/contracts";
import { Languages, Tags, ClipboardCheck } from "lucide-react";
import { call } from "./parts";
type Job = {
  kind: string;
  state: string;
  note: string;
  label: string;
  bulk?: boolean;
  source: string;
  item: string;
  revision: number;
  locale: string;
  result?: { findings: string[] };
};
type Data = Omit<Panel, "jobs"> & {
  ideas: string[];
  tags: { name: string; id: string }[];
  names: string[];
  jobs: Job[];
};
const pending = (j: Job) => ["RUNNING", "QUEUED", "PLANNED"].includes(j.state);
export function Tools({
  id,
  desk,
  dirty,
  onTags,
}: {
  id: string;
  desk: Desk;
  dirty: boolean;
  onTags: (names: string[]) => void;
}) {
  const path = "topics/" + id + "/",
    [tab, open] = useState(""),
    [p, set] = useState<Data>(),
    [error, warn] = useState(""),
    [parent, pick] = useState(""),
    [langs, select] = useState<Lang[]>([]),
    [busy, lock] = useState(false),
    [entry, item] = useState(""),
    [locale, language] = useState("en");
  const waiting = p?.jobs.some(pending);
  async function load() {
    const next = await call<Data>(path + "tools");
    set(next);
    onTags(next.names);
  }
  useEffect(() => {
    if (!tab) return;
    let alive = true;
    const get = () =>
      call<Data>(path + "tools")
        .then((next) => {
          if (alive) {
            set(next);
            onTags(next.names);
          }
        })
        .catch((e) => {
          if (alive) warn(e.message);
        });
    void get();
    const timer = waiting ? setInterval(get, 2500) : undefined;
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [tab, waiting, path]);
  const u = p?.items.find((i) => i.id === entry) ?? p?.items[0];
  const versions =
    p?.versions.filter((v) => v.item === u?.id && v.source === u.source) ?? [];
  const count =
    tab === "bulk"
      ? langs.reduce(
          (n, l) =>
            n +
            (p?.items.filter(
              (i) =>
                i.fields.title &&
                !p.versions.some((v) => v.locale === l && i.id === v.item),
            ).length ?? 0),
          0,
        )
      : 1;
  const history = p?.jobs.filter(
    (j) =>
      j.kind === "review" &&
      j.source === u?.source &&
      j.item === u?.id &&
      j.locale === locale &&
      j.revision === (versions.find((v) => v.locale === locale)?.revision ?? 0),
  );
  async function run(action: string, name?: string) {
    if (document.querySelector("[data-unsaved=true]"))
      return warn("Najpierw zapisz zmiany.");
    if (
      !confirm(
        name
          ? "Utworzyć tag „" + name + "” w CMS i przypisać go do tematu?"
          : action === "stop"
            ? "Anulować oczekujące tłumaczenia?"
            : "Wysłać zapisane dane do Claude? Liczba wywołań: " +
              count +
              ". Rezerwacja na każde: " +
              desk.cap / 1e6 +
              " USD. Budżet dzienny: " +
              desk.daily / 1e6 +
              " USD.",
      )
    )
      return;
    lock(true);
    warn("");
    try {
      if (name)
        await call(path + "add-tag", { name, parentId: parent || null });
      else
        await call(path + "tools", {
          action,
          item: u?.id,
          locale,
          locales: langs,
          version: desk.current?.version,
          count,
          confirmMicros: desk.cap,
        });
      await load();
    } catch (e) {
      warn((e as Error).message);
    } finally {
      lock(false);
    }
  }
  return (
    <div className="tools6">
      <div className="row">
        {(
          [
            ["tags", "Dobór tagów", Tags],
            ["bulk", "Masowe tłumaczenia", Languages],
            ["review", "Recenzent AI", ClipboardCheck],
          ] as const
        ).map(([key, title, Icon]) => (
          <button
            key={key}
            aria-pressed={tab === key}
            onClick={() => {
              warn("");
              open(key === tab ? "" : key);
            }}
          >
            <Icon size={16} />
            {title}
          </button>
        ))}
        <a href="/costs" target="_blank">
          Centrum kosztów ↗
        </a>
      </div>
      {tab && (
        <section className="sheet">
          {error && <p role="alert">{error}</p>}
          {p && (
            <>
              {tab === "tags" && (
                <>
                  <p>
                    Claude porówna zapisany artykuł z katalogiem. Jednoznaczne
                    dopasowania dodamy razem z nadrzędnymi tagami. Zachowamy
                    ręczne wybory.
                  </p>
                  {p.ideas.length > 0 && (
                    <>
                      <label>
                        Nadrzędny tag w CMS
                        <select
                          value={parent}
                          onChange={(e) => pick(e.target.value)}
                        >
                          <option value="">Najwyższy poziom</option>
                          {p.tags.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <div className="row">
                        {p.ideas.map((name) => (
                          <button
                            disabled={busy || waiting || dirty}
                            key={name}
                            onClick={() => run("create", name)}
                          >
                            ＋ Dodaj do CMS · {name}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                  <p>{p.jobs.find((j) => j.kind === "tags")?.note}</p>
                </>
              )}
              {tab === "bulk" && (
                <>
                  <p>
                    Wybierz języki. Studio przetłumaczy z angielskiego wszystkie
                    zapisane pozycje bez wersji w tych językach. Istniejące
                    szkice i wcześniejsze przekłady pozostaną bez zmian.
                  </p>
                  <div className="row">
                    {(Object.keys(languages) as Lang[])
                      .filter((l) => l !== "en")
                      .map((l) => (
                        <button
                          key={l}
                          aria-pressed={langs.includes(l)}
                          onClick={() =>
                            select(
                              langs.includes(l)
                                ? langs.filter((v) => v !== l)
                                : [...langs, l],
                            )
                          }
                        >
                          {languages[l]}
                        </button>
                      ))}
                  </div>
                  <p>
                    Do przetłumaczenia · {count} pozycji. Po wyczerpaniu
                    dostępnego budżetu seria zatrzyma się. Zapisane szkice
                    wymagają zatwierdzenia.
                  </p>
                  {p.jobs.some((j) => j.state === "PLANNED") && (
                    <button disabled={busy} onClick={() => run("stop")}>
                      Zatrzymaj oczekujące
                    </button>
                  )}
                  <div style={{ maxHeight: 190, overflow: "auto" }}>
                    {p.jobs
                      .filter((j) => j.bulk)
                      .map((j, i) => (
                        <div key={i}>
                          {j.label} ·{" "}
                          {j.note ||
                            (
                              {
                                RUNNING: "W toku",
                                PLANNED: "Oczekuje",
                                QUEUED: "W kolejce",
                              } as Record<string, string>
                            )[j.state] ||
                            j.state}
                        </div>
                      ))}
                  </div>
                </>
              )}
              {tab === "review" && (
                <>
                  <p>
                    Osobne wywołanie Claude porówna treść z notatkami źródłowymi
                    i sprawdzi styl oraz wybrane tłumaczenie. Nie otwiera
                    publikacji. Decyzję podejmuje redaktor.
                  </p>
                  <div className="row">
                    <select
                      aria-label="Materiał do recenzji"
                      value={u?.id}
                      onChange={(e) => {
                        item(e.target.value);
                        language("en");
                      }}
                    >
                      {p.items.map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.title}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Wersja do recenzji"
                      value={locale}
                      onChange={(e) => language(e.target.value)}
                    >
                      <option value="en">Angielski</option>
                      {versions.map((v) => (
                        <option value={v.locale} key={v.locale}>
                          {languages[v.locale]}
                        </option>
                      ))}
                    </select>
                  </div>
                  {history?.slice(0, 3).map((j, i) => (
                    <div key={i}>
                      <strong>
                        {j.label} · {j.note}
                      </strong>
                      {j.result?.findings.map((f, n) => (
                        <p key={n}>{f}</p>
                      ))}
                      {j.result?.findings.length === 0 && (
                        <p>Recenzent nie zgłosił uwag.</p>
                      )}
                    </div>
                  ))}
                </>
              )}
              <div className="row">
                <button
                  className="action"
                  disabled={
                    busy ||
                    waiting ||
                    dirty ||
                    !desk.enabled ||
                    !count ||
                    p.spent + desk.cap > desk.daily
                  }
                  onClick={() => run(tab)}
                >
                  {tab === "tags"
                    ? "Dobierz tagi z AI"
                    : tab === "bulk"
                      ? "Przetłumacz temat"
                      : "Zleć recenzję"}
                </button>
                <small>
                  {dirty
                    ? "Zapisz zmiany"
                    : waiting
                      ? "Trwa realizacja zleceń"
                      : !desk.enabled
                        ? "Brak klucza Claude"
                        : "Dostępny budżet · " +
                          ((desk.daily - p.spent) / 1e6).toFixed(3) +
                          " USD"}
                </small>
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
}
