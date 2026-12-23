"use client";
import { Generator } from "./generator";
import { useEffect, useState, useRef } from "react";
import {
  Layers3,
  ExternalLink,
  Plus,
  RefreshCw,
  Folder,
  Lightbulb,
  Archive,
  Search,
  X,
} from "lucide-react";
import { type Draft, type State, path, normalized } from "@kai/contracts";
async function api<T>(url: string, method = "GET", body?: unknown): Promise<T> {
  const r = await fetch("/api/v1/" + url, {
    method,
    headers: { "X-Studio": "studio", "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const data = await r.json().catch(() => null);
  if (!r.ok || !data)
    throw Error(data?.message || "Nie można połączyć się z API Studio.");
  return data;
}
const labels: Record<string, string> = {
  PREMIUM: "Premium",
  HIDDEN: "Ukryta",
  AUTO: "Auto",
  AUTOMATIC: "Auto",
};
export default function Topics() {
  const [state, set] = useState<State>({
      data: null,
      error: "",
      syncedAt: null,
    }),
    [rows, list] = useState<
      (Draft & {
        cmsId?: string;
        deletedAt?: string;
        articleTitle?: string;
        preview?: string;
        shipment?: string;
        articles?: { approved: boolean; topicRevision: number }[];
      })[]
    >([]),
    [category, choose] = useState(""),
    [q, search] = useState(""),
    [tree, find] = useState(""),
    [mode, view] = useState("active"),
    [error, warn] = useState(""),
    [busy, lock] = useState(false),
    [draft, edit] = useState<Draft>(),
    [children, include] = useState(true),
    [saving, save] = useState(false);
  const [generator, showGenerator] = useState(false);
  const modal = useRef<HTMLDialogElement>(null);
  async function load(refresh = false) {
    lock(true);
    warn("");
    try {
      const [snapshot, ideas] = await Promise.all([
        api<State>(
          refresh ? "catalog/refresh" : "catalog",
          refresh ? "POST" : "GET",
        ),
        api<Draft[]>("topics"),
      ]);
      set(snapshot);
      list(ideas);
    } catch (e) {
      warn((e as Error).message);
    } finally {
      lock(false);
    }
  }
  useEffect(() => {
    choose(localStorage.getItem("category") || "");
    void load();
  }, []);
  function pick(id: string) {
    choose(id);
    localStorage.setItem("category", id);
  }
  const cats = state.data?.categories ?? [],
    tags = state.data?.tags ?? [],
    remote = state.data?.topics ?? [];
  const paths = new Map(cats.map((c) => [c.id, path(cats, c.id)]));
  const selected = paths.get(category);
  const branch = (id: string | null) =>
    !category ||
    category === id ||
    (children &&
      !!id &&
      !!selected &&
      paths.get(id)?.startsWith(selected + " / "));
  const matches = (t: {
    categoryId: string | null;
    title: string;
    scope: string;
    articleTitle?: string;
    preview?: string;
  }) =>
    branch(t.categoryId) &&
    [t.title, t.scope, t.articleTitle, t.preview]
      .join(" ")
      .toLowerCase()
      .includes(q.toLowerCase());
  const ideas = rows.filter(
    (t) =>
      matches(t) &&
      (mode === "trash"
        ? !!t.deletedAt
        : !t.deletedAt && t.archived === (mode === "archive")),
  );
  const cms = remote.filter(matches);
  function treeNodes(parent: string | null, depth = 0): React.ReactNode {
    return cats
      .filter((c) => c.parentId === parent)
      .map((c) => (
        <div key={c.id}>
          <button
            style={{ paddingLeft: 10 + depth * 14 }}
            aria-pressed={category === c.id}
            onClick={() => pick(c.id)}
          >
            <Folder />
            {c.name}
            <small>{!c.isActive ? "Nieaktywna" : labels[c.visibility]}</small>
          </button>
          {treeNodes(c.id, depth + 1)}
        </div>
      ));
  }
  function open(d: Draft) {
    warn("");
    edit(d);
    modal.current?.showModal();
  }
  async function submit(d: Draft) {
    save(true);
    warn("");
    try {
      const saved = await api<Draft>(
        d.id ? "topics/" + d.id : "topics",
        d.id ? "PATCH" : "POST",
        d,
      );
      await load();
      view(saved.archived ? "archive" : "active");
      pick(saved.categoryId);
      search("");
      modal.current?.close();
      edit(undefined);
    } catch (e) {
      warn((e as Error).message);
    } finally {
      save(false);
    }
  }
  const similar = draft && [
    ...remote.filter((t) =>
      [t.title, t.article?.title ?? ""].some(
        (s) => s && normalized(s) === normalized(draft.title),
      ),
    ),
    ...rows.filter(
      (t) =>
        t.id !== draft.id && normalized(t.title) === normalized(draft.title),
    ),
  ];
  return (
    <main>
      <aside>
        <header>
          <b>K</b>
          <div>
            Knowee<small>AI Studio</small>
          </div>
        </header>
        <a href="/costs">Centrum kosztów</a>
        <a href="/prompts">
          <Layers3 /> Prompty i zasady
        </a>
        <h4>Kategorie CMS</h4>
        <input
          placeholder="Szukaj kategorii"
          value={tree}
          onChange={(e) => find(e.target.value)}
        />
        <nav>
          <button aria-pressed={!category} onClick={() => pick("")}>
            <Layers3 />
            Wszystkie tematy
          </button>
          {tree
            ? cats
                .filter((c) =>
                  paths.get(c.id)?.toLowerCase().includes(tree.toLowerCase()),
                )
                .map((c) => (
                  <button
                    key={c.id}
                    aria-pressed={category === c.id}
                    onClick={() => pick(c.id)}
                  >
                    {paths.get(c.id)}
                  </button>
                ))
            : treeNodes(null)}
        </nav>
        <a href="http://127.0.0.1:3000/topics" target="_blank" rel="noreferrer">
          Content Manager <ExternalLink />
        </a>
      </aside>
      <section>
        <header>
          Pracownia <span>/</span> Tematy{" "}
          <small>
            {state.syncedAt
              ? "Katalog z " + new Date(state.syncedAt).toLocaleString("pl")
              : "Brak katalogu"}
          </small>
          <button disabled={busy} onClick={() => load(true)}>
            <RefreshCw />
            {busy ? "Łączenie…" : "Synchronizuj"}
          </button>
        </header>
        <article>
          {state.error && <p role="alert">{state.error}</p>}
          {error && !draft && <p role="alert">{error}</p>}
          <div className="row">
            <div>
              <small>
                {selected ||
                  (category ? "Brak kategorii w CMS" : "Wszystkie kategorie")}
              </small>
              <h1>Tematy</h1>
            </div>
            <button
              className="action"
              disabled={!cats.some((c) => c.isActive)}
              onClick={() =>
                open({
                  title: "",
                  scope: "",
                  categoryId: selected ? category : "",
                  tagIds: [],
                  archived: false,
                })
              }
            >
              <Plus />
              Dodaj pomysł
            </button>
            <button
              disabled={!cats.some((c) => c.isActive)}
              onClick={() => showGenerator(true)}
            >
              Generuj pomysły
            </button>
          </div>
          <div className="tabs">
            <button
              aria-pressed={mode === "active"}
              onClick={() => view("active")}
            >
              <Lightbulb />
              Pomysły ·{" "}
              {
                rows.filter((r) => matches(r) && !r.deletedAt && !r.archived)
                  .length
              }
            </button>
            <button aria-pressed={mode === "cms"} onClick={() => view("cms")}>
              Istniejące w CMS · {cms.length}
            </button>
            <button
              aria-pressed={mode === "archive"}
              onClick={() => view("archive")}
            >
              <Archive />
              Archiwum ·{" "}
              {
                rows.filter((r) => matches(r) && !r.deletedAt && r.archived)
                  .length
              }
            </button>
            <button
              aria-pressed={mode === "trash"}
              onClick={() => view("trash")}
            >
              Kosz · {rows.filter((r) => r.deletedAt && matches(r)).length}
            </button>
          </div>
          <section className="panel">
            <div className="row">
              <label className="query">
                <Search />
                <input
                  placeholder="Szukaj w tytułach i zakresach"
                  value={q}
                  onChange={(e) => search(e.target.value)}
                />
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={children}
                  onChange={(e) => include(e.target.checked)}
                />{" "}
                Z podkategoriami
              </label>
            </div>
            {mode === "cms"
              ? cms.map((t) => (
                  <a
                    className="entry"
                    key={t.id}
                    target="_blank"
                    rel="noreferrer"
                    href={"http://127.0.0.1:3000/topics/" + t.id}
                  >
                    <div>
                      <small>
                        {paths.get(t.categoryId || "") || "Bez kategorii"}
                      </small>
                      <strong>{t.title}</strong>
                      {t.scope}
                    </div>
                    <span>{t.status}</span>
                    <ExternalLink />
                  </a>
                ))
              : ideas.map((t) => (
                  <div key={t.id} className="row topicItem">
                    <a className="entry" href={"/topics/" + t.id}>
                      <div>
                        <small>
                          {paths.get(t.categoryId) ||
                            "Brak kategorii · " + t.lastPath}
                        </small>
                        <strong>{t.title}</strong>
                        <div className="excerpt">{t.preview || t.scope}</div>
                      </div>
                      <span>
                        {t.cmsId
                          ? "✓ Ukończone"
                          : t.archived
                            ? "Archiwum"
                            : t.articles?.[0]?.approved &&
                                t.articles[0].topicRevision === t.revision
                              ? "Zatwierdzony"
                              : t.articles?.length
                                ? "W pracy"
                                : "Pomysł"}
                      </span>
                    </a>
                    {t.cmsId ? (
                      <a href={"http://127.0.0.1:3000/topics/" + t.cmsId}>
                        Otwórz w CMS
                      </a>
                    ) : (
                      <>
                        {!t.deletedAt && (
                          <button
                            disabled={t.shipment !== "OPEN"}
                            onClick={() => open(t)}
                          >
                            Edytuj pomysł
                          </button>
                        )}
                        <button
                          disabled={busy || t.shipment !== "OPEN"}
                          style={{ color: "#a12e46" }}
                          onClick={async () => {
                            if (
                              !t.deletedAt &&
                              !confirm(
                                "Przenieść „" +
                                  t.title +
                                  "” do kosza wraz z materiałami? Możesz je przywrócić.",
                              )
                            )
                              return;
                            try {
                              await api("topics/" + t.id + "/trash", "POST", {
                                restore: !!t.deletedAt,
                                revision: t.revision,
                              });
                              await load();
                            } catch (e) {
                              warn((e as Error).message);
                            }
                          }}
                        >
                          {t.deletedAt ? "Przywróć" : "Usuń"}
                        </button>
                      </>
                    )}
                  </div>
                ))}
            {!(mode === "cms" ? cms : ideas).length && (
              <center>
                <Lightbulb />
                <h3>
                  {!state.data
                    ? "Połącz katalog CMS"
                    : "Brak tematów w tym widoku"}
                </h3>
                {!cats.length
                  ? "Dodaj kategorię w CMS i zsynchronizuj katalog."
                  : "Wybierz inną kategorię lub dodaj własny pomysł."}
              </center>
            )}
          </section>
          {generator && (
            <Generator
              categories={cats}
              initial={category}
              close={() => showGenerator(false)}
              saved={() => load()}
            />
          )}
        </article>
      </section>
      <dialog
        ref={modal}
        onClose={() => {
          edit(undefined);
          warn("");
        }}
      >
        {draft && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submit(draft);
            }}
          >
            <div className="row">
              <h2>{draft.id ? "Edytuj pomysł" : "Nowy pomysł"}</h2>
              <button
                type="button"
                aria-label="Zamknij"
                onClick={() => modal.current?.close()}
              >
                <X />
              </button>
            </div>
            <label>
              Kategoria
              <select
                required
                value={draft.categoryId}
                onChange={(e) => edit({ ...draft, categoryId: e.target.value })}
              >
                <option value="">Wybierz kategorię</option>
                {cats
                  .filter((c) => c.isActive)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {paths.get(c.id)}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Tytuł
              <input
                required
                maxLength={240}
                value={draft.title}
                onChange={(e) => edit({ ...draft, title: e.target.value })}
              />
            </label>
            <label>
              Zakres
              <textarea
                required
                rows={4}
                maxLength={1500}
                placeholder="Jakie pytanie wyjaśni ten temat?"
                value={draft.scope}
                onChange={(e) => edit({ ...draft, scope: e.target.value })}
              />
            </label>
            {similar?.map((t) => (
              <p key={t.id}>
                Podobny tytuł · {t.title} — {t.scope || "sprawdź zakres w CMS"}
              </p>
            ))}
            <details>
              <summary>Tagi · {draft.tagIds.length}</summary>
              {[
                ...tags,
                ...draft.tagIds
                  .filter((id) => !tags.some((t) => t.id === id))
                  .map((id) => ({ id, name: "Usunięty tag", parentId: null })),
              ].map((t) => (
                <label key={t.id}>
                  <input
                    type="checkbox"
                    checked={draft.tagIds.includes(t.id)}
                    onChange={(e) =>
                      edit({
                        ...draft,
                        tagIds: e.target.checked
                          ? [...draft.tagIds, t.id]
                          : draft.tagIds.filter((id) => id !== t.id),
                      })
                    }
                  />
                  {t.name === "Usunięty tag" ? t.name : path(tags, t.id)}
                </label>
              ))}
            </details>
            {error && <p role="alert">{error}</p>}
            <div className="row">
              {draft.id && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() =>
                    submit({ ...draft, archived: !draft.archived })
                  }
                >
                  {draft.archived ? "Przywróć" : "Archiwizuj"}
                </button>
              )}
              <button disabled={saving} className="action">
                Zapisz pomysł
              </button>
            </div>
          </form>
        )}
      </dialog>
    </main>
  );
}
