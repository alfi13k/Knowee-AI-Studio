import { z } from "zod";
import type { Article } from "./workshop";
export const types = {
  SINGLE_CHOICE: "Jednokrotny wybór",
  MULTIPLE_CHOICE: "Wielokrotny wybór",
  TRUE_FALSE: "Prawda / fałsz",
  NUMERIC: "Odpowiedź liczbowa",
  ODD_ONE_OUT: "Niepasujący element",
  FILL_BLANK: "Uzupełnij lukę",
  SHORT_ANSWER: "Odpowiedź tekstowa",
  MISSING_DIGITS: "Brakujące cyfry",
  MISSING_LETTERS: "Brakujące litery",
  WORD_SCRAMBLE: "Układanie słowa",
  ORDERING: "Układanie w kolejności",
  MATCHING: "Łączenie w pary",
  CATEGORIZATION: "Grupowanie kafelków",
};
export const levels = {
  EASY: "Łatwe",
  MEDIUM: "Średnie",
  HARD: "Trudne",
  EXPERT: "Eksperckie",
};
const questionShape = {
  type: z
    .enum(Object.keys(types) as (keyof typeof types)[])
    .default("SINGLE_CHOICE"),
  difficulty: z
    .enum(Object.keys(levels) as (keyof typeof levels)[])
    .default("EASY"),

  options: z
    .array(
      z.object({
        id: z.uuid(),
        text: z.string().trim().max(500),
        correct: z.boolean(),

        partner: z.string().trim().max(500).optional(),

        group: z.string().trim().max(120).optional(),
      }),
    )
    .max(40)
    .default([]),
  answer: z.number().nullable().default(null),
  solution: z.string().trim().max(500).default(""),
  pattern: z.string().trim().max(500).default(""),
};
export const sections = {
  facts: "Ciekawostki",
  cards: "Fiszki",
  questions: "Pytania i odpowiedzi",
};
export const section = z.enum(["facts", "cards", "questions"]);
export type Section = z.infer<typeof section>;
export const material = z.object({
  ...questionShape,
  title: z.string().trim().max(500),
  body: z.string().trim().max(4000),
  push: z.string().trim().max(500),
  photo: z.string().trim().max(1000),
  explanation: z.string().trim().max(4000),
  refs: z.array(z.uuid()).max(200),
});
export type Content = z.infer<typeof material>;
export type Revision = {
  revision: number;
  baseVersion: number;
  state: string;
  content: Content;
  action: string;
};
export type Item = Omit<Revision, "action"> & {
  kind: Section;
  id: string;
  versions: Revision[];
};
export type Collection = {
  items: Item[];
  jobs: {
    id: string;
    kind: Section;
    state: string;
    note: string;
    baseVersion: number;
    usedMicros: number | null;
  }[];
  spent: number;
};
export const empty = (): Content =>
  material.parse({
    title: "",
    body: "",
    explanation: "",
    push: "",
    photo: "",
    refs: [],
  });
export const option = () => ({
  id: crypto.randomUUID(),
  text: "",
  correct: false,
  partner: "",
  group: "",
});
export const choices = new Set([
  "SINGLE_CHOICE",
  "MULTIPLE_CHOICE",
  "ODD_ONE_OUT",
  "TRUE_FALSE",
  "ORDERING",
  "MATCHING",
  "CATEGORIZATION",
]);
export const patterned = new Set([
  "MISSING_LETTERS",
  "MISSING_DIGITS",
  "WORD_SCRAMBLE",
]);
export function issue(kind: Section, c: Content, a: Article) {
  if (!c.title.trim()) return "Uzupełnij tytuł lub pytanie.";
  if (
    !c.refs.length ||
    c.refs.some(
      (id) =>
        !a.blocks.some((b) => b.id === id && b.checked && b.type !== "heading"),
    )
  )
    return "Wskaż aktualne, sprawdzone bloki artykułu.";
  if (kind === "facts")
    return !c.body || !c.push ? "Uzupełnij treść i zajawkę PUSH." : "";
  if (kind === "cards") return !c.body ? "Uzupełnij rewers." : "";
  if (!c.explanation) return "Uzupełnij wyjaśnienie.";
  const { type, options: o, solution, title } = c;
  if (choices.has(type)) {
    const unique = (values: string[]) =>
      new Set(values.map((t) => t.toLowerCase())).size === values.length;
    if (
      o.length < 2 ||
      o.some((t) => !t.text) ||
      !unique(o.map((t) => t.text)) ||
      !unique(o.map((t) => t.id))
    )
      return "Wpisz co najmniej dwie różne opcje.";
    if (type === "MATCHING")
      return o.some((t) => !t.partner) || !unique(o.map((t) => t.partner!))
        ? "Uzupełnij unikalne pary."
        : "";
    if (type === "CATEGORIZATION")
      return o.some((t) => !t.group) ||
        new Set(o.map((t) => t.group!.toLowerCase())).size < 2
        ? "Uzupełnij co najmniej dwie grupy."
        : "";
    if (type === "ORDERING") return "";
    if (
      type === "TRUE_FALSE" &&
      o.map((t) => t.text).join("|") !== "True|False"
    )
      return "Wymagane odpowiedzi True i False.";
    const n = o.filter((t) => t.correct).length;
    return (type === "MULTIPLE_CHOICE" ? n < 2 || n === o.length : n !== 1)
      ? "Wskaż poprawne odpowiedzi i zostaw przynajmniej jedną błędną."
      : "";
  }
  if (o.length) return "Ten typ nie ma listy opcji.";
  if (type === "NUMERIC") return c.answer === null ? "Podaj liczbę." : "";
  if (!solution) return "Podaj rozwiązanie.";
  const compact = (t: string) =>
    t.normalize("NFC").toUpperCase().replace(/\s/g, "");
  const p = compact(c.pattern),
    s = compact(solution);
  if (type === "FILL_BLANK" && !/_{2,}/.test(title))
    return "Oznacz lukę przez __.";
  if (
    type === "MISSING_DIGITS" &&
    (!/^[0-9_*]+$/.test(p) ||
      !/^\d+$/.test(solution) ||
      p.replace(/\d/g, "").length !== solution.length)
  )
    return "Wzór np. *66 i tylko brakujące cyfry.";
  if (
    type === "MISSING_LETTERS" &&
    (!/[_*]/.test(p) ||
      !/^\p{L}+$/u.test(s) ||
      p.length !== s.length ||
      [...p].some((l, i) => !["_", "*", s[i]].includes(l)))
  )
    return "Wzór musi odpowiadać pełnemu słowu.";
  if (
    type === "WORD_SCRAMBLE" &&
    (!/^\p{L}{2,}$/u.test(s) ||
      p === s ||
      [...p].sort().join("") !== [...s].sort().join(""))
  )
    return "Podaj przestawione litery rozwiązania.";
  return "";
}
export const clichés = [
  "delve into",
  "in today's world",
  "it is worth noting",
  "a testament to",
  "unlock the secrets",
  "fascinating world",
  "in conclusion",
  "not just",
  "ever-evolving",
  "plays a crucial role",
  "rich tapestry",
  "journey through",
  "dive into",
];
export function styleWarnings(text: string) {
  const s = text.toLowerCase().replace(/’/g, "'");
  return clichés.filter((c) => s.includes(c));
}
