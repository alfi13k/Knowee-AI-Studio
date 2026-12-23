import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  empty,
  issue,
  material,
  section,
  normalized,
  type Content,
  type Article,
} from "@kai/contracts";
import { instruction } from "./prompts";
import { respond, type Recorder } from "./provider";

const object = (properties: Record<string, unknown>) => ({
  type: "object",
  additionalProperties: false,
  properties,
  required: Object.keys(properties),
});
const str = { type: "string" };
const fields = {
  facts: { title: str, body: str, push: str, photo: str },
  cards: { front: str, back: str, explanation: str },
  questions: {
    title: str,
    explanation: str,
    solution: str,
    pattern: str,
    options: {
      type: "array",
      items: object({
        text: str,
        partner: str,
        group: str,
        correct: { type: "boolean" },
      }),
    },
  },
};
export const settings = z.object({
  type: material.shape.type,
  difficulty: material.shape.difficulty,
  count: z.int().min(1).max(25),
});
export async function derive(
  job: { kind: string | null; input: unknown },
  base: Article,
  signal: AbortSignal,
  record: Recorder,
) {
  const kind = section.parse(job.kind),
    params = settings.parse(job.input);
  const schema = object({
    items: {
      type: "array",
      items: object({
        ...fields[kind],
        refs: { type: "array", items: { type: "integer" } },
      }),
    },
    gaps: str,
  });
  const { status, raw, usage, usedMicros } = await respond(
    {
      instructions: instruction(kind),
      input: JSON.stringify(job.input),
      text: { format: { schema } },
      max_output_tokens: 10500,
    },
    signal,
    record,
  );
  const items: Content[] = [];
  let gaps = "";
  if (status === "completed" && raw) {
    try {
      const out = z
        .object({ items: z.array(z.unknown()).max(25), gaps: z.string() })
        .parse(JSON.parse(raw));
      gaps = out.gaps.slice(0, 1200);
      for (const row of out.items.slice(0, params.count)) {
        const parsed = z
          .object({
            refs: z.array(z.int().positive()).min(1),
            title: z.string().optional(),
            front: z.string().optional(),
            back: z.string().optional(),
            body: z.string().optional(),
            push: z.string().optional(),
            photo: z.string().optional(),
            explanation: z.string().optional(),
            solution: z.string().optional(),
            pattern: z.string().optional(),
            options: z
              .array(
                z.object({
                  text: z.string(),
                  partner: z.string(),
                  group: z.string(),
                  correct: z.boolean(),
                }),
              )
              .optional(),
          })
          .safeParse(row);
        if (!parsed.success) continue;
        const t = parsed.data;
        const c = material.safeParse({
          ...empty(),
          title: t.front ?? t.title,
          body: t.back ?? t.body ?? "",
          push: t.push ?? "",
          photo: t.photo ?? "",
          explanation: t.explanation ?? "",
          refs: [...new Set(t.refs.map((i) => base.blocks[i - 1]?.id))],
          type: params.type,
          difficulty: params.difficulty,
          pattern: t.pattern ?? "",
          solution: t.solution ?? "",
          answer:
            params.type === "NUMERIC" && t.solution?.trim()
              ? Number(t.solution)
              : null,
          options: t.options?.map((o) => ({ ...o, id: randomUUID() })) ?? [],
        });
        if (
          c.success &&
          !issue(kind, c.data, base) &&
          !items.some((i) => normalized(i.title) === normalized(c.data.title))
        )
          items.push(c.data);
      }
    } catch {
      gaps = "Nie udało się odczytać wyniku.";
    }
  }
  return {
    items,
    usage,
    usedMicros,
    state: items.length ? "DONE" : "FAILED",
    note:
      items.length +
      " / " +
      params.count +
      " · " +
      (items.length < params.count
        ? "Mniej propozycji lub brak prawidłowych danych. "
        : "") +
      gaps,
  };
}
