import { z } from "zod";
import { normalized, type Catalog } from "@kai/contracts";
import type { Prisma } from "@kai/database";
import { instruction } from "./prompts";
import { respond, type Recorder } from "./provider";
export const suggestions = z.array(z.string().trim().min(2).max(80)).max(12);
export async function matchTags(
  tx: Prisma.TransactionClient,
  topicId: string,
  names: string[],
  tagIds: string[],
  text = "",
  include: string[] = [],
) {
  const catalog = (
    await tx.catalog.findUniqueOrThrow({ where: { id: "active" } })
  ).data as Catalog;
  const pool = new Set(tagIds);
  const unique = new Map<string, string[]>();
  for (const t of catalog.tags) {
    const key = normalized(t.name);
    unique.set(key, [...(unique.get(key) ?? []), t.id]);
  }
  const add = (id: string) => {
    let current: string | null = id;
    while (current && !pool.has(current)) {
      pool.add(current);
      current = catalog.tags.find((t) => t.id === current)?.parentId ?? null;
    }
  };
  const body = " " + normalized(text) + " ";
  for (const [key, ids] of unique)
    if (ids.length === 1 && key.length >= 4 && body.includes(" " + key + " "))
      add(ids[0]);
  const remaining: string[] = [];
  const seen = new Set<string>();
  for (const n of names) {
    const key = normalized(n);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const ids = unique.get(key);
    if (ids?.length === 1) add(ids[0]);
    else if (!ids) remaining.push(n);
  }
  for (const id of include) add(id);
  if (pool.size > 100) throw Error("Przekroczono limit tagów");
  await tx.studioTopic.update({
    where: { id: topicId, shipment: "OPEN", deletedAt: null },
    data: { tagIds: [...pool], tagIdeas: remaining },
  });
}
export async function assess(
  kind: "review" | "tags",
  input: unknown,
  signal: AbortSignal,
  record: Recorder,
) {
  const key = kind === "tags" ? "tags" : "findings";
  const schema = {
    type: "object",
    additionalProperties: false,
    required: [key],
    properties: { [key]: { type: "array", items: { type: "string" } } },
  };
  const { raw, usage, usedMicros, status } = await respond(
    {
      instructions: instruction(kind),
      input: JSON.stringify(input),
      max_output_tokens: 5000,
      text: { format: { schema } },
    },
    signal,
    record,
  );
  try {
    if (status === "completed") {
      const list = (
        kind === "tags" ? suggestions : z.array(z.string().max(2500)).max(50)
      ).parse(JSON.parse(raw)[key]);
      return {
        usage,
        usedMicros,
        state: "DONE",
        note: "Gotowe",
        result: { [key]: list },
      };
    }
  } catch {}
  return {
    usage,
    usedMicros,
    state: "FAILED",
    note: "Niepełna odpowiedź Claude.",
  };
}
