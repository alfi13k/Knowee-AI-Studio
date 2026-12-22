import { z } from "zod";
export const kinds = {
  heading: "Nagłówek",
  paragraph: "Akapit",
  quote: "Cytat",
  info: "Ramka",
  list: "Lista",
  table: "Tabela",
  chart: "Wykres",
};
const field = z.string().max(1000);
export const publication = z.object({
  id: z.uuid(),
  name: field,
  author: field,
  publisher: field,
  published: field,
  url: z.string().max(2048),
  doi: field,
  access: z.union([z.literal(""), z.iso.date()]),
  location: field,
  claim: z.string().max(4000),
  limitations: field,
  verified: z.boolean(),
});
const block = z.object({
  id: z.uuid(),
  type: z.enum(Object.keys(kinds) as (keyof typeof kinds)[]),
  text: z.string().max(30000),
  sources: z.array(z.uuid()).max(50),
  checked: z.boolean(),
});
export const article = z
  .object({
    title: field,
    lead: z.string().max(4000),
    cover: field,
    outline: z.string().max(8000),
    sources: z.array(publication).max(50),
    blocks: z.array(block).max(200),
  })
  .refine((a) => {
    const ids = new Set(a.sources.map((s) => s.id));
    return (
      ids.size === a.sources.length &&
      new Set(a.blocks.map((b) => b.id)).size === a.blocks.length &&
      a.blocks.every((b) => b.sources.every((id) => ids.has(id)))
    );
  });
export type Article = z.infer<typeof article>;
export type Source = z.infer<typeof publication>;
export type Block = Article["blocks"][number];
export type Version = {
  version: number;
  createdAt: string;
  approved: boolean;
  origin: string;
  action: string;
  topicRevision: number;
  content: Article;
};
export type Task = {
  id: string;
  promptVersion: string;
  baseVersion: number;
  state: string;
  note: string;
  usedMicros: number | null;
  result: null | { content: Article; gaps: string };
};
export type Desk = {
  tagNames: string[];
  topic: {
    shipment: string;
    cmsId: string | null;
    title: string;
    scope: string;
    revision: number;
    archived: boolean;
    lastPath: string;
    categoryId: string;
    tagIds: string[];
  };
  current: Version | null;
  history: Omit<Version, "content">[];
  jobs: Task[];
  enabled: boolean;
  cap: number;
  spent: number;
  daily: number;
};
export const command = z
  .object({ version: z.int().nonnegative(), topicRevision: z.int().positive() })
  .and(
    z.discriminatedUnion("action", [
      z.object({
        action: z.enum(["SAVE", "AUTO", "APPROVE"]),
        content: article,
      }),
      z.object({ action: z.literal("RESTORE"), from: z.int().positive() }),
      z.object({
        action: z.enum(["OUTLINE", "WRITE"]),
        id: z.uuid(),
        confirmMicros: z.int(),
        brief: z.string().max(500),
      }),
      z.object({ action: z.literal("APPLY"), job: z.uuid() }),
    ]),
  );
export function safeLink(url: string) {
  try {
    const u = new URL(url);
    return ["https:", "http:"].includes(u.protocol) &&
      !u.username &&
      !u.password
      ? u.href
      : "";
  } catch {
    return "";
  }
}
export function ready(s: Source) {
  return !!(
    s.verified &&
    s.name.trim() &&
    safeLink(s.url) &&
    s.claim.trim() &&
    s.location.trim() &&
    s.access &&
    s.access <= new Date().toISOString().slice(0, 10)
  );
}
export function cells(text: string) {
  return text
    .trim()
    .split(/\r?\n/)
    .map((line) => line.split("|").map((t) => t.trim()));
}
export function valid(b: Block) {
  if (!["table", "chart"].includes(b.type)) return !!b.text.trim();
  const rows = cells(b.text);
  return (
    rows.length >= 2 &&
    rows.length <= 50 &&
    rows.every(
      (r, i) =>
        r.length >= 2 &&
        r.length <= 10 &&
        r.every((v) => v.length <= 300) &&
        (b.type === "chart"
          ? r.length === 2 &&
            !!r[0] &&
            /^\d+([.,]\d+)?$/.test(r[1]) &&
            Number.isFinite(Number(r[1].replace(",", ".")))
          : r.length === rows[0].length &&
            (i ? r.some(Boolean) : r.every(Boolean))),
    )
  );
}
export function check(a: Article) {
  const issues: string[] = [],
    advice: string[] = [];
  const words = (s: string) =>
    s.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
  const count = a.blocks.reduce(
    (n, b) =>
      n +
      (["paragraph", "list", "info", "quote"].includes(b.type)
        ? words(b.text)
        : 0),
    0,
  );
  if (!a.title.trim()) issues.push("Dodaj tytuł.");
  if (!a.lead.trim()) issues.push("Dodaj zajawkę.");
  if (!a.blocks.some((b) => b.type !== "heading"))
    issues.push("Dodaj treść artykułu.");
  if (!a.sources.some(ready)) issues.push("Sprawdź przynajmniej jedno źródło.");
  a.blocks.forEach((b, i) => {
    if (!valid(b))
      issues.push("Blok " + (i + 1) + " · uzupełnij treść lub popraw format.");
    if (
      b.type !== "heading" &&
      (!b.checked ||
        !b.sources.length ||
        b.sources.some((id) => !a.sources.some((s) => s.id === id && ready(s))))
    )
      issues.push("Blok " + (i + 1) + " · powiąż źródło i sprawdź zgodność.");
  });
  if (!a.cover.trim()) advice.push("Zaproponuj kadr okładki 4:3.");
  if (count < 500 || count > 900)
    advice.push("Typowa długość to 500–900 słów.");
  if (words(a.title) < 5 || words(a.title) > 14)
    advice.push("Tytuł zwykle ma 5–14 słów.");
  if (words(a.lead) < 25 || words(a.lead) > 50)
    advice.push("Zajawka zwykle ma 25–50 słów.");
  if (new Set(a.sources.filter(ready).map((s) => safeLink(s.url))).size < 2)
    advice.push("Jeśli to możliwe, sprawdź drugie niezależne źródło.");
  return { count, minutes: Math.ceil(count / 200), issues, advice };
}
