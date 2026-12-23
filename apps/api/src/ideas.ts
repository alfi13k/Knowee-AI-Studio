import { createHash, randomUUID } from "node:crypto";
import {
  normalized,
  idea,
  type Idea,
  type Candidate,
  type Catalog,
} from "@kai/contracts";
import type { Prisma } from "@kai/database";
import { z } from "zod";
import { model, instruction } from "./prompts";
import { respond, type Recorder } from "./provider";
export const hash = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
export async function corpus(
  tx: Prisma.TransactionClient,
  data: Catalog,
): Promise<Candidate[]> {
  const all: Candidate[] = [];
  const studio = await tx.studioTopic.findMany({ where: { deletedAt: null } });
  const linked = new Set(studio.map((t) => t.cmsId));
  for (const t of data.topics) {
    if (linked.has(t.id)) continue;
    all.push({
      key: "cms:" + t.id,
      categoryId: t.categoryId,
      title: t.title,
      scope: t.scope,
      origin: "CMS",
    });
    if (t.article && t.article.title !== t.title)
      all.push({
        key: "article:" + t.id,
        categoryId: t.categoryId,
        title: t.article.title,
        scope: t.scope,
        origin: "Artykuł CMS",
      });
  }
  for (const t of studio)
    all.push({
      key: "studio:" + t.id,
      title: t.title,
      scope: t.scope,
      origin: t.archived ? "Archiwum" : "Studio",
      categoryId: t.categoryId,
    });
  for (const p of await tx.proposal.findMany({
    where: { status: { not: "ACCEPTED" } },
    include: { batch: { select: { categoryId: true } } },
    orderBy: { createdAt: "desc" },
  }))
    all.push({
      key: "proposal:" + p.id,
      title: p.title,
      scope: p.scope,
      origin: p.status === "REJECTED" ? "Odrzucone" : "Propozycja",
      categoryId: p.batch.categoryId,
    });
  return all;
}
function words(s: string) {
  return new Set(
    normalized(s)
      .split(" ")
      .filter(
        (w) =>
          w.length > 2 &&
          !["czy", "jak", "dlaczego", "się", "dla", "jest", "które"].includes(
            w,
          ),
      )
      .map((w) => w.replace(/^pręg.*$/, "pask").slice(0, 5)),
  );
}
function similarity(a: Set<string>, b: Set<string>) {
  let common = 0;
  for (const x of a) if (b.has(x)) common++;
  return (2 * common) / Math.max(1, a.size + b.size);
}
export function compare(
  p: Idea & { id: string; semantic: unknown },
  all: Candidate[],
) {
  const refs = new Set(z.array(z.string()).parse(p.semantic)),
    title = normalized(p.title),
    scope = normalized(p.scope),
    a = words(title),
    b = words(scope);
  const matches = all
    .flatMap((t) => {
      if (t.key === "proposal:" + p.id) return [];
      const same = normalized(t.title) === title,
        exact = same && normalized(t.scope) === scope;
      const why = exact
        ? "Identyczny tytuł i zakres"
        : same
          ? "Ten sam tytuł"
          : refs.has(hash(t)) || refs.has(t.key)
            ? "Podobne znaczenie według AI"
            : similarity(a, words(t.title)) >= 0.62 ||
                similarity(b, words(t.scope)) >= 0.65
              ? "Podobne słownictwo"
              : "";
      return why ? [{ ...t, why, exact }] : [];
    })
    .sort(
      (x, y) => Number(y.exact) - Number(x.exact) || x.key.localeCompare(y.key),
    );
  return { matches, signature: hash([p.title, p.scope, matches]) };
}
const output = z.object({
  ideas: z
    .array(
      z.object({
        title: z.string(),
        scope: z.string(),
        related: z.array(z.int()),
      }),
    )
    .max(20),
});
export async function generate(
  job: { label: string; categoryId: string; brief: string; requested: number },
  pool: Candidate[],
  signal: AbortSignal,
  record: Recorder,
) {
  const refs = pool.sort(
    (a, b) =>
      Number(b.categoryId === job.categoryId) -
      Number(a.categoryId === job.categoryId),
  );
  const context: string[][] = [];
  let bytes = 0;
  for (const t of refs) {
    const pair = [t.title, t.scope.slice(0, 240)];
    bytes += Buffer.byteLength(JSON.stringify(pair)) + 2;
    if (bytes > 21000) break;
    context.push(pair);
  }
  const request = {
    model,
    store: false,
    max_output_tokens: 8000,
    instructions: instruction("ideas"),
    input: JSON.stringify({
      category: job.label,
      brief: job.brief,
      count: job.requested,
      catalog: context,
    }),
    text: {
      format: {
        type: "json_schema",
        name: "knowee_ideas",
        strict: true,
        schema: {
          type: "object",
          additionalProperties: false,
          required: ["ideas"],
          properties: {
            ideas: {
              type: "array",
              items: {
                type: "object",
                additionalProperties: false,
                required: ["title", "scope", "related"],
                properties: {
                  title: { type: "string" },
                  scope: { type: "string" },
                  related: { type: "array", items: { type: "integer" } },
                },
              },
            },
          },
        },
      },
    },
  };
  const {
    raw,
    usage: cost,
    usedMicros,
    status,
  } = await respond(request, signal, record);
  const usage = { ...cost, compared: context.length, total: pool.length };
  const proposals: {
    id: string;
    title: string;
    scope: string;
    semantic: string[];
  }[] = [];
  if (raw && status === "completed") {
    let value: unknown;
    try {
      value = JSON.parse(raw);
    } catch {
      value = null;
    }
    const entries =
      output.safeParse(value).data?.ideas.slice(0, job.requested) ?? [];
    const ids = entries.map(() => randomUUID());
    for (const [index, v] of entries.entries()) {
      const valid = idea.safeParse(v);
      const siblings = entries.flatMap((other, i) =>
        i !== index &&
        (v.related.includes(-i - 1) || other.related.includes(-index - 1))
          ? ["proposal:" + ids[i]]
          : [],
      );
      if (valid.success)
        proposals.push({
          id: ids[index],
          ...valid.data,
          semantic: [
            ...siblings,
            ...v.related
              .filter((i) => i >= 0 && i < context.length)
              .map((i) => hash(refs[i])),
          ],
        });
    }
  }
  return {
    usage,
    usedMicros,
    proposals,
    note:
      (proposals.length < job.requested
        ? "Uzyskano mniej prawidłowych propozycji. Brak automatycznej dopłaty. "
        : "") +
      "Porównanie AI obejmowało " +
      context.length +
      " z " +
      pool.length +
      " wpisów.",
  };
}
