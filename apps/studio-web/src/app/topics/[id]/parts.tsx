import { useState } from "react";
import {
  type Article,
  type Source,
  type Block,
  ready,
  safeLink,
  kinds,
  check,
  valid,
  cells,
} from "@kai/contracts";
import { Plus, ArrowUp, ArrowDown, Trash2, Search } from "lucide-react";
export async function call<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch("/api/v1/" + path, {
    method: body ? "POST" : "GET",
    headers: { "X-Studio": "studio", "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data)
    throw Error(data?.message || "Nie udało się połączyć ze Studio.");
  return data;
}
type Editor = { a: Article; edit: (a: Article) => void };
export function Sources({ a, edit }: Editor) {
  const [query, search] = useState(""),
    [results, show] = useState<Partial<Source>[]>([]),
    [info, tell] = useState(""),
    [busy, lock] = useState(false);
  async function find() {
    lock(true);
    tell("");
    show([]);
    try {
      const rows = await call<Partial<Source>[]>("sources/search", { query });
      show(rows);
      if (!rows.length)
        tell("Brak wyników. Spróbuj angielskich słów kluczowych.");
    } catch (e) {
      tell((e as Error).message);
    } finally {
      lock(false);
    }
  }
  function add(data: Partial<Source> = {}) {
    edit({
      ...a,
      sources: [
        ...a.sources,
        {
          id: crypto.randomUUID(),
          name: "",
          url: "",
          doi: "",
          access: "",
          author: "",
          publisher: "",
          published: "",
          location: "",
          claim: "",
          limitations: "",
          ...data,
          verified: false,
        },
      ],
    });
  }
  function update(s: Source, value: Partial<Source> | null) {
    edit({
      ...a,
      sources: a.sources.flatMap((t) =>
        t !== s ? [t] : value ? [{ ...t, verified: false, ...value }] : [],
      ),
      blocks: a.blocks.map((b) =>
        b.sources.includes(s.id)
          ? {
              ...b,
              checked: false,
              sources: value
                ? b.sources
                : b.sources.filter((id) => id !== s.id),
            }
          : b,
      ),
    });
  }
  return (
    <>
      <section className="sheet">
        <div className="row">
          <h2>Publikacje i źródła</h2>
          <button disabled={a.sources.length >= 50} onClick={() => add()}>
            <Plus /> Dodaj źródło
          </button>
        </div>
        <div className="row">
          <input
            aria-label="Szukaj publikacji"
            maxLength={240}
            placeholder="Tytuł, autor lub fraza naukowa"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <button disabled={busy || query.trim().length < 2} onClick={find}>
            <Search /> {busy ? "Szukam…" : "Szukaj w Crossref"}
          </button>
        </div>
        <small>
          Do Crossref wysyłasz tylko wpisaną frazę. Otwórz publikację i sprawdź
          jej treść przed potwierdzeniem.
        </small>
        {info && <p>{info}</p>}
        {results.map((r, i) => (
          <div className="row result" key={i}>
            <a href={safeLink(r.url!)} target="_blank" rel="noreferrer">
              {r.name} ↗
            </a>
            <button
              disabled={
                a.sources.length >= 50 || a.sources.some((s) => s.doi === r.doi)
              }
              onClick={() => add(r)}
            >
              Dodaj
            </button>
          </div>
        ))}
      </section>
      {a.sources.map((s, i) => (
        <section className="sheet" key={s.id}>
          <div className="row">
            <h3>
              S{i + 1} · {ready(s) ? "Sprawdzono" : "Do sprawdzenia"}
            </h3>
            {safeLink(s.url) && (
              <a href={safeLink(s.url)} target="_blank" rel="noreferrer">
                Otwórz ↗
              </a>
            )}
            <button
              aria-label="Usuń źródło"
              onClick={() => {
                if (confirm("Usunąć źródło i odpiąć je od bloków?"))
                  update(s, null);
              }}
            >
              <Trash2 />
            </button>
          </div>
          <label>
            Tytuł publikacji
            <input
              maxLength={1000}
              value={s.name}
              onChange={(e) => update(s, { name: e.target.value })}
            />
          </label>
          <div className="two">
            {(
              [
                ["url", "Adres URL"],
                ["doi", "DOI"],
                ["author", "Autorzy"],
                ["publisher", "Wydawca"],
                ["published", "Data publikacji"],
                ["access", "Data dostępu"],
              ] as const
            ).map(([field, label]) => (
              <label key={field}>
                {label}
                <input
                  type={field === "access" ? "date" : "text"}
                  maxLength={1000}
                  value={s[field]}
                  onChange={(e) => update(s, { [field]: e.target.value })}
                />
              </label>
            ))}
          </div>
          {s.doi && !s.url && (
            <button
              onClick={() =>
                update(s, { url: "https://doi.org/" + s.doi.trim() })
              }
            >
              Utwórz adres z DOI
            </button>
          )}
          <label>
            Twierdzenie potwierdzone w źródle
            <textarea
              rows={3}
              maxLength={4000}
              value={s.claim}
              onChange={(e) => update(s, { claim: e.target.value })}
            />
          </label>
          <label>
            Miejsce w publikacji
            <input
              placeholder="Strona, rozdział, tabela lub sekcja"
              maxLength={1000}
              value={s.location}
              onChange={(e) => update(s, { location: e.target.value })}
            />
          </label>
          <label>
            Ograniczenia, jednostki i rozbieżności
            <textarea
              maxLength={1000}
              value={s.limitations}
              onChange={(e) => update(s, { limitations: e.target.value })}
            />
          </label>
          <label className="tick">
            <input
              type="checkbox"
              disabled={!ready({ ...s, verified: true })}
              checked={s.verified}
              onChange={(e) => update(s, { verified: e.target.checked })}
            />
            Sprawdziłem treść publikacji
          </label>
          {!ready({ ...s, verified: true }) && (
            <small>
              Uzupełnij tytuł, URL, datę dostępu, twierdzenie i miejsce w
              publikacji.
            </small>
          )}
        </section>
      ))}
    </>
  );
}
export function Blocks({ a, edit }: Editor) {
  const [type, pick] = useState<Block["type"]>("paragraph");
  function change(b: Block, patch: Partial<Block>) {
    edit({
      ...a,
      blocks: a.blocks.map((t) =>
        t === b ? { ...t, checked: false, ...patch } : t,
      ),
    });
  }
  function move(i: number, n: number) {
    const blocks = [...a.blocks];
    blocks.splice(n, 0, ...blocks.splice(i, 1));
    edit({ ...a, blocks });
  }
  return (
    <>
      <section className="sheet">
        <label>
          Tytuł artykułu
          <input
            value={a.title}
            maxLength={1000}
            onChange={(e) => edit({ ...a, title: e.target.value })}
          />
        </label>
        <label>
          Zajawka
          <textarea
            rows={3}
            value={a.lead}
            maxLength={4000}
            onChange={(e) => edit({ ...a, lead: e.target.value })}
          />
        </label>
        <label>
          Opis okładki 4:3
          <input
            value={a.cover}
            maxLength={1000}
            onChange={(e) => edit({ ...a, cover: e.target.value })}
          />
        </label>
      </section>
      {a.blocks.map((b, i) => (
        <section className="sheet" key={b.id}>
          <div className="row">
            <b>B{i + 1}</b>
            <select
              aria-label="Rodzaj bloku"
              value={b.type}
              onChange={(e) =>
                change(b, { type: e.target.value as Block["type"] })
              }
            >
              {Object.entries(kinds).map(([k, v]) => (
                <option value={k} key={k}>
                  {v}
                </option>
              ))}
            </select>
            <button
              aria-label="W górę"
              disabled={!i}
              onClick={() => move(i, i - 1)}
            >
              <ArrowUp />
            </button>
            <button
              aria-label="W dół"
              disabled={i === a.blocks.length - 1}
              onClick={() => move(i, i + 1)}
            >
              <ArrowDown />
            </button>
            <button
              aria-label="Usuń blok"
              onClick={() => {
                if (!b.text || confirm("Usunąć blok?"))
                  edit({ ...a, blocks: a.blocks.filter((t) => t !== b) });
              }}
            >
              <Trash2 />
            </button>
          </div>
          <textarea
            aria-label={"Treść bloku " + (i + 1)}
            rows={b.type === "heading" ? 2 : 5}
            value={b.text}
            maxLength={30000}
            onChange={(e) => change(b, { text: e.target.value })}
          />
          <small>
            {
              (
                {
                  table:
                    "Pierwszy wiersz to nagłówki. Użyj | między kolumnami. Od 2 do 50 wierszy i 2–10 kolumn.",
                  chart:
                    "Wpisz co najmniej dwa wiersze w formacie Etykieta | Liczba nieujemna.",
                  list: "Każda pozycja w oddzielnym wierszu.",
                  quote: "Podaj autora i kontekst cytatu.",
                } as Record<string, string>
              )[b.type]
            }
          </small>
          {b.type !== "heading" && (
            <>
              {!a.sources.length && (
                <small>Dodaj dowody w zakładce Źródła i zakres.</small>
              )}
              {a.sources.map((s, j) => (
                <label className="tick" key={s.id}>
                  <input
                    type="checkbox"
                    checked={b.sources.includes(s.id)}
                    onChange={(e) =>
                      change(b, {
                        sources: e.target.checked
                          ? [...b.sources, s.id]
                          : b.sources.filter((x) => x !== s.id),
                      })
                    }
                  />
                  S{j + 1} · {s.name || "Bez tytułu"}
                  {!ready(s) && " · do sprawdzenia"}
                </label>
              ))}
              <label className="tick">
                <input
                  type="checkbox"
                  checked={b.checked}
                  disabled={
                    !b.sources.length ||
                    b.sources.some(
                      (id) => !a.sources.some((s) => s.id === id && ready(s)),
                    ) ||
                    !valid(b)
                  }
                  onChange={(e) => change(b, { checked: e.target.checked })}
                />
                Treść zgodna ze źródłami
              </label>
            </>
          )}
        </section>
      ))}
      <div className="row sheet">
        <select
          aria-label="Nowy rodzaj bloku"
          value={type}
          onChange={(e) => pick(e.target.value as Block["type"])}
        >
          {Object.entries(kinds).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <button
          disabled={a.blocks.length >= 200}
          onClick={() =>
            edit({
              ...a,
              blocks: [
                ...a.blocks,
                {
                  id: crypto.randomUUID(),
                  type,
                  text: "",
                  sources: [],
                  checked: false,
                },
              ],
            })
          }
        >
          Dodaj blok
        </button>
      </div>
    </>
  );
}
export function Preview({ a }: { a: Article }) {
  const report = check(a);
  return (
    <div className="phone">
      <div className="cover">{a.cover || "Kadr okładki 4:3"}</div>
      <small>{report.minutes} min czytania</small>
      <h2>{a.title}</h2>
      <b>{a.lead}</b>
      {a.blocks.map((b) => {
        const rows = cells(b.text);
        if (b.type === "heading") return <h3 key={b.id}>{b.text}</h3>;
        if (b.type === "list")
          return (
            <ul key={b.id}>
              {b.text.split("\n").map((v, i) => (
                <li key={i}>{v}</li>
              ))}
            </ul>
          );
        if (b.type === "table" && valid(b))
          return (
            <div key={b.id} style={{ overflowX: "auto" }}>
              <table>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={i}>
                      {r.map((v, j) => (
                        <td key={j}>{v}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        if (b.type === "chart" && valid(b)) {
          const values = rows.map((r) => Number(r[1].replace(",", ".")));
          return (
            <div key={b.id}>
              {rows.map(([name, n], i) => (
                <div key={i}>
                  {name} · {n}
                  <div
                    style={{
                      height: 9,
                      borderRadius: 6,
                      background: "#5944da",
                      width:
                        (100 * values[i]) / (Math.max(...values) || 1) + "%",
                    }}
                  />
                </div>
              ))}
            </div>
          );
        }
        return (
          <div className={"fragment " + b.type} key={b.id}>
            {b.text}
          </div>
        );
      })}
    </div>
  );
}
