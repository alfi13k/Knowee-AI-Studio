"use client";
import { useEffect, useState } from "react";
import { call } from "../topics/[id]/parts";
import { ArrowLeft, RefreshCw } from "lucide-react";
import "./style.css";
type Row = {
  id: string;
  task: string;
  category: string;
  categoryId: string;
  topicId: string;
  topic?: { title: string };
  model: string;
  label: string;
  state: string;
  usedMicros: number | null;
  reservedMicros: number;
  createdAt: string;
};
type Data = { rows: Row[]; daily: number; spent: number };
const money = (n: number) =>
  (n / 1e6).toLocaleString("pl", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 6,
  });
const tasks: Record<string, string> = {
  ideas: "Pomysły",
  article: "Artykuł",
  outline: "Plan",
  facts: "Ciekawostki",
  questions: "Pytania",
  cards: "Fiszki",
  translate: "Tłumaczenia",
  review: "Recenzent",
  tags: "Tagi",
};
const states: Record<string, string> = {
  DONE: "Gotowe",
  FAILED: "Błąd",
  CANCELLED: "Anulowano",
  UNKNOWN: "Nieznany koszt",
  QUEUED: "W kolejce",
  RUNNING: "W toku",
  PLANNED: "Oczekuje",
};
const sum = (rows: Row[]) => rows.reduce((n, r) => n + (r.usedMicros ?? 0), 0);
export default function Costs() {
  const [data, set] = useState<Data>(),
    [category, choose] = useState(""),
    [topic, pick] = useState(""),
    [type, filter] = useState(""),
    [month, period] = useState(""),
    [error, warn] = useState("");
  function load() {
    warn("");
    call<Data>("costs")
      .then(set)
      .catch((e) => warn(e.message));
  }
  useEffect(load, []);
  const all = data?.rows ?? [],
    byCat = all.filter((r) => !category || category === r.categoryId),
    rows = byCat.filter(
      (r) =>
        (!topic || topic === r.topicId) &&
        (!month || r.createdAt.startsWith(month)) &&
        (!type || r.task === type),
    );
  const pending = rows.reduce(
    (n, r) => n + (r.usedMicros === null ? r.reservedMicros : 0),
    0,
  );
  return (
    <article className="costs">
      <div className="row">
        <a href="/topics">
          <ArrowLeft />
          Tematy
        </a>
        <button onClick={load}>
          <RefreshCw /> Odśwież
        </button>
      </div>
      <h1>Centrum kosztów</h1>
      <p>
        Szacunki w USD na podstawie użycia tokenów. Rozliczenie sprawdzisz u
        dostawcy. Dzień i miesiąc liczymy w UTC.
      </p>
      {error && <p role="alert">{error}</p>}
      <section className="filters">
        <select
          aria-label="Kategoria"
          value={category}
          onChange={(e) => {
            choose(e.target.value);
            pick("");
          }}
        >
          <option value="">Wszystkie kategorie</option>
          {[...new Map(all.map((r) => [r.categoryId, r.category]))].map(
            ([id, name]) => (
              <option value={id} key={id}>
                {name}
              </option>
            ),
          )}
        </select>
        <select
          aria-label="Temat"
          value={topic}
          onChange={(e) => pick(e.target.value)}
        >
          <option value="">Wszystkie tematy</option>
          {[
            ...new Map(
              byCat
                .filter((r) => r.topicId)
                .map((r) => [r.topicId, r.topic?.title]),
            ),
          ].map(([id, name]) => (
            <option value={id} key={id}>
              {name}
            </option>
          ))}
        </select>
        <select
          aria-label="Rodzaj operacji"
          value={type}
          onChange={(e) => filter(e.target.value)}
        >
          <option value="">Wszystkie operacje</option>
          {Object.entries(tasks).map(([id, name]) => (
            <option value={id} key={id}>
              {name}
            </option>
          ))}
        </select>
        <input
          type="month"
          aria-label="Miesiąc UTC"
          value={month}
          onChange={(e) => period(e.target.value)}
        />
      </section>
      <div className="summary">
        {[
          ["Koszt po filtrach", money(sum(rows))],
          [
            "W tym tłumaczenia",
            money(sum(rows.filter((r) => r.task === "translate"))),
          ],
          ["Nierozliczone rezerwacje", money(pending)],
          [
            "Dzisiaj · całe Studio",
            money(data?.spent ?? 0) + " / " + money(data?.daily ?? 0),
          ],
        ].map(([l, x]) => (
          <section key={l}>
            <small>{l}</small>
            <strong>{x}</strong>
          </section>
        ))}
      </div>
      <section className="panel">
        <h3>Historia zleceń · {rows.length}</h3>
        <table>
          <thead>
            <tr>
              {[
                "Data UTC",
                "Temat i operacja",
                "Kategoria",
                "Model",
                "Stan",
                "Koszt",
              ].map((k) => (
                <th key={k}>{k}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{r.createdAt.slice(0, 16).replace("T", " ")}</td>
                <td>
                  {r.topic ? (
                    <a href={"/topics/" + r.topicId}>{r.topic.title}</a>
                  ) : (
                    r.label
                  )}
                  <small>
                    {tasks[r.task] ?? r.task}{" "}
                    {r.task === "translate" && " · " + r.label}
                  </small>
                </td>
                <td>{r.category}</td>
                <td>{r.model}</td>
                <td>{states[r.state] ?? r.state}</td>
                <td>{r.usedMicros === null ? "—" : money(r.usedMicros)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && "Brak zleceń w tym zakresie."}
      </section>
    </article>
  );
}
