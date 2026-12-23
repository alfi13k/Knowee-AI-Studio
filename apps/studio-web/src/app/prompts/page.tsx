"use client";
import { useEffect, useState } from "react";
import { BookOpen, History, Copy, ArrowLeft } from "lucide-react";
import { call } from "../topics/[id]/parts";
import "./style.css";
type Registry = {
  model: string;
  entries: { version: string; label: string; text: string; data: string }[];
  runs: {
    id: string;
    createdAt: string;
    label: string;
    promptVersion: string;
    model: string;
    state: string;
    usedMicros: number | null;
  }[];
};
export default function Prompts() {
  const [data, set] = useState<Registry>(),
    [choice, select] = useState(0),
    [details, show] = useState(""),
    [error, warn] = useState(""),
    [copied, mark] = useState(false);
  useEffect(() => {
    call<Registry>("prompts")
      .then(set)
      .catch((e) => warn(e.message));
  }, []);
  const entry = data?.entries[choice];
  return (
    <main className="prompts">
      <aside>
        <header>
          <b>K</b>
          <div>
            Knowee<small>AI Studio</small>
          </div>
        </header>
        <a href="/topics">
          <ArrowLeft /> Tematy
        </a>
        <h4>Instrukcje · EN</h4>
        <nav>
          {data?.entries.map((e, i) => (
            <button
              aria-pressed={i === choice}
              key={e.version}
              onClick={() => {
                mark(false);
                select(i);
              }}
            >
              <BookOpen />
              {e.label}
            </button>
          ))}
          <button aria-pressed={choice === -1} onClick={() => select(-1)}>
            <History />
            Historia wywołań
          </button>
        </nav>
      </aside>
      <section>
        <header>
          Prompty i zasady<small>{data?.model}</small>
        </header>
        <article>
          {error && <p role="alert">{error}</p>}
          {entry && (
            <>
              <h1>{entry.label}</h1>
              <small>
                Instrukcja systemowa · {entry.version} · tylko do odczytu
              </small>
              <section className="panel">
                <div className="row">
                  <strong>Tekst wysyłany do Claude</strong>
                  <button
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(entry.text);
                        mark(true);
                      } catch {
                        warn("Zaznacz tekst i skopiuj ręcznie.");
                      }
                    }}
                  >
                    <Copy />
                    {copied ? "Skopiowano" : "Kopiuj"}
                  </button>
                </div>
                <pre>{entry.text}</pre>
              </section>
              <section className="panel">
                <strong>Dane dołączane do instrukcji</strong>
                {entry.data}
                <h3>Co sprawdza Studio</h3>
                {entry.version.startsWith("translate-")
                  ? "Wymagany jest jeden wynik dla każdego pola. Sprawdź znaczenie i zgodność odpowiedzi przed zatwierdzeniem."
                  : entry.version.startsWith("tags-")
                    ? "Nazwy porównujemy z katalogiem CMS. Dodanie nowego tagu wymaga potwierdzenia."
                    : entry.version.startsWith("review-")
                      ? "Model porównuje materiał ze sprawdzonymi notatkami. Redaktor samodzielnie ocenia zgłoszone uwagi."
                      : entry.version.startsWith("ideas-")
                        ? "Porównuje tytuły i zakresy. Pomysł wymaga sprawdzenia przed użyciem."
                        : "Sprawdza format odpowiedzi. Każdy blok treści artykułu poza nagłówkiem wymaga poprawnych numerów źródeł. Materiały muszą wskazywać sprawdzone bloki. Zgodność faktów i poprawność języka potwierdza redaktor."}
                <p>
                  Poprawne odwołanie nie gwarantuje prawdziwości zdania. Sprawdź
                  dowód, liczby i kontekst.
                </p>
              </section>
            </>
          )}
          {choice === -1 && (
            <>
              <h1>Historia wywołań</h1>
              <small>
                Ostatnie 100 zleceń Claude. Pełne dane wejściowe mogą zawierać
                prywatne szkice i notatki.
              </small>
              <section className="panel">
                <select
                  aria-label="Wybierz wywołanie"
                  defaultValue=""
                  onChange={async (e) => {
                    const id = e.target.value;
                    show("");
                    try {
                      const r = await call<{
                        requestBody: null | {
                          system: string;
                          messages: { content: string }[];
                        };
                        usage: unknown;
                      }>("prompts/" + id);
                      show(
                        r.requestBody
                          ? [
                              r.requestBody.system,
                              "Dane wejściowe",
                              JSON.stringify(
                                JSON.parse(r.requestBody.messages[0].content),
                                null,
                                2,
                              ),
                              "Pełny zapis",
                              JSON.stringify(r, null, 2),
                            ].join("\n\n")
                          : "Brak zarejestrowanego żądania.",
                      );
                    } catch (e) {
                      warn((e as Error).message);
                    }
                  }}
                >
                  <option value="" disabled>
                    Wybierz wywołanie
                  </option>
                  {data?.runs.map((r) => (
                    <option key={r.id} value={r.id}>
                      {new Date(r.createdAt).toLocaleString("pl")} ·{" "}
                      {r.promptVersion} · {r.label} · {r.state}
                    </option>
                  ))}
                </select>
                <pre>{details}</pre>
                {!data?.runs.length && "Brak zleceń Claude."}
              </section>
            </>
          )}
        </article>
      </section>
    </main>
  );
}
