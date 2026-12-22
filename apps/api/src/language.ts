import { BadRequestException } from "@nestjs/common";
import {
  material,
  cells,
  languages,
  issue,
  valid,
  kinds,
  type Unit,
  type Texts,
  type Content,
  type Article,
} from "@kai/contracts";
import { z } from "zod";
import { respond, type Recorder } from "./provider";
import { instruction } from "./prompts";

export const lang = z.enum(
  Object.keys(languages).filter((l) => l !== "en") as [string, ...string[]],
);
export const texts = z.record(
  z.string().max(120),
  z.string().trim().max(30000),
);
export function unit(
  id: string,
  kind: string,
  source: string,
  approved: boolean,
  a: Article,
  m?: Content,
) {
  const fields: Texts = {},
    labels: Texts = {};
  function field(key: string, label: string, text?: string) {
    if (text?.trim()) {
      fields[key] = text;
      labels[key] = label;
    }
  }
  if (!m) {
    field("title", "Tytuł", a.title);
    field("lead", "Zajawka", a.lead);
    field("cover", "Opis zdjęcia", a.cover);
    a.blocks.forEach((b, i) => {
      const name = i + 1 + " · " + kinds[b.type];
      if (b.type === "table" || b.type === "chart")
        cells(b.text).forEach((row, r) =>
          row.forEach((v, c) => {
            if (!c || b.type === "table")
              field(
                b.id + "." + r + "." + c,
                name + " · " + (r + 1) + " / " + (c + 1),
                v,
              );
          }),
        );
      else field(b.id, name, b.text);
    });
  } else {
    field(
      "title",
      kind === "cards" ? "Awers" : kind === "questions" ? "Pytanie" : "Tytuł",
      m.title,
    );
    field("body", kind === "cards" ? "Rewers" : "Treść", m.body);
    field("push", "Zajawka PUSH", m.push);
    field("photo", "Opis zdjęcia", m.photo);
    field("explanation", "Wyjaśnienie", m.explanation);
    if (!["NUMERIC", "MISSING_DIGITS"].includes(m.type)) {
      field("solution", "Rozwiązanie", m.solution);
      field("pattern", "Wzór", m.pattern);
    }
    m.options.forEach((o, i) => {
      const label = "Odpowiedź " + (i + 1);
      field(o.id, label, o.text);
      field(o.id + ".partner", label + " · para", o.partner);
      field(o.id + ".group", label + " · grupa", o.group);
    });
  }
  return {
    id,
    kind,
    source,
    approved,
    title: fields.title || "Bez tytułu",
    fields,
    labels,
  };
}
export function localize(
  u: Unit,
  f: Texts,
  a: Article,
  m: Content | undefined,
  locale: string,
) {
  if (
    Object.keys(f).length !== Object.keys(u.fields).length ||
    Object.keys(u.fields).some((k) => !Object.hasOwn(f, k) || !f[k].trim())
  )
    throw new BadRequestException("Uzupełnij wszystkie pola tej wersji.");
  if (!m) {
    const blocks = a.blocks.map((b) => {
      const matrix = b.type === "table" || b.type === "chart";
      const rows = matrix
        ? cells(b.text).map((row, r) =>
            row.map((v, c) => f[b.id + "." + r + "." + c] ?? v),
          )
        : undefined;
      const text = rows ? rows.map((row) => row.join("|")).join("\n") : f[b.id];
      if (rows?.flat().some((v) => /[|\n]/.test(v)) || !valid({ ...b, text }))
        throw new BadRequestException("Sprawdź strukturę tabeli lub wykresu.");
      return {
        id: b.id,
        type: b.type,
        text: matrix ? "" : text,
        ...(rows ? { cells: rows } : {}),
      };
    });
    return { title: f.title, body: f.lead, blocks, cover: f.cover || "" };
  }
  const options = m.options.map((o) => ({
    ...o,
    text: f[o.id],
    partner: f[o.id + ".partner"] ?? o.partner,
    group: f[o.id + ".group"] ?? o.group,
  }));
  const t = material.safeParse({
    ...m,
    ...Object.fromEntries(
      ["title", "body", "push", "photo", "explanation", "solution", "pattern"]
        .filter((k) => f[k])
        .map((k) => [k, f[k]]),
    ),
    options,
  });
  if (!t.success) throw new BadRequestException("Przekroczono rozmiar pola.");
  const v = t.data;
  if (
    v.type === "TRUE_FALSE" &&
    (new Set(options.map((o) => o.text.toLowerCase())).size !== 2 ||
      (locale === "pl" &&
        !["Prawda|Fałsz", "Tak|Nie"].includes(
          options.map((o) => o.text).join("|"),
        )))
  )
    throw new BadRequestException("Sprawdź odpowiedzi Prawda / Fałsz.");
  const problem = issue(
    u.kind as "facts" | "questions" | "cards",
    v.type === "TRUE_FALSE" ? { ...v, options: m.options } : v,
    a,
  );
  if (problem) throw new BadRequestException(problem);
  if (
    v.type === "CATEGORIZATION" &&
    options.some((o, i) =>
      options.some(
        (p, j) =>
          (o.group === p.group) !== (m.options[i].group === m.options[j].group),
      ),
    )
  )
    throw new BadRequestException("Nie zmieniaj podziału grup.");
  return {
    title: v.title,
    body: u.kind === "questions" ? v.explanation : v.body,
    teaser: v.push,
    explanation: v.explanation,
    photo: v.photo,
    type: v.type,
    difficulty: v.difficulty,
    answer: v.answer,
    solution: v.solution,
    pattern: v.pattern,
    options,
  };
}
export async function translate(
  input: unknown,
  signal: AbortSignal,
  record: Recorder,
) {
  const data = z
    .object({ fields: texts, locale: lang, kind: z.string(), type: z.string() })
    .parse(input);
  const schema = {
    type: "object",
    additionalProperties: false,
    required: ["translations"],
    properties: {
      translations: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["key", "text"],
          properties: { key: { type: "string" }, text: { type: "string" } },
        },
      },
    },
  };
  const { usage, usedMicros, raw, status } = await respond(
    {
      instructions: instruction("translate"),
      input: JSON.stringify(data),
      max_output_tokens: 8000,
      text: { format: { schema } },
    },
    signal,
    record,
  );
  try {
    const list = z
      .array(
        z.object({
          key: z.string(),
          text: z.string().trim().min(1).max(30000),
        }),
      )
      .parse(JSON.parse(raw).translations);
    const result = Object.fromEntries(list.map((r) => [r.key, r.text]));
    if (
      status === "completed" &&
      list.length === Object.keys(data.fields).length &&
      Object.keys(data.fields).every((k) => Object.hasOwn(result, k))
    )
      return {
        result,
        state: "DONE",
        note: "Gotowa propozycja",
        usage,
        usedMicros,
      };
  } catch {}
  return {
    state: "FAILED",
    note: "Niepełne tłumaczenie. Wcześniejsza wersja pozostaje bez zmian.",
    usage,
    usedMicros,
  };
}
