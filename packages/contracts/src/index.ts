import { z } from "zod";
const node = z.object({
  id: z.uuid(),
  parentId: z.uuid().nullable(),
  name: z.string().trim().min(1),
});
const category = node.extend({
  visibility: z.string(),
  visibilityThreshold: z.number(),
  isActive: z.boolean(),
});
const remote = z.object({
  id: z.uuid(),
  title: z.string().trim().min(1),
  scope: z.string(),
  categoryId: z.uuid().nullable(),
  tagIds: z.array(z.uuid()),
  status: z.string(),
  article: z
    .object({ id: z.uuid(), title: z.string(), lead: z.string().nullable() })
    .nullable(),
});
export const catalog = z.object({
  snapshotId: z.string().regex(/^[a-f0-9]{64}$/),
  instanceId: z.string().min(1),
  total: z.int().nonnegative(),
  categories: z.array(category),
  tags: z.array(node),
  locales: z.array(z.string()),
});
export const page = z.object({
  snapshotId: z.string(),
  items: z.array(remote).max(200),
  nextCursor: z.string().nullable(),
});
export const form = z.object({
  categoryId: z.uuid(),
  title: z.string().trim().min(1).max(240),
  scope: z.string().trim().min(1).max(1500),
  tagIds: z.array(z.uuid()).max(100),
  archived: z.boolean().default(false),
  revision: z.int().positive().optional(),
});
export type Catalog = z.infer<typeof catalog> & {
  topics: z.infer<typeof remote>[];
};
export type Draft = z.infer<typeof form> & { id?: string; lastPath?: string };
export type State = {
  data: Catalog | null;
  syncedAt: string | null;
  error: string;
};
export function normalized(s: string) {
  return s
    .normalize("NFC")
    .toLocaleLowerCase("pl")
    .replace(/[\p{P}\s]+/gu, " ")
    .trim();
}
export function path(nodes: z.infer<typeof node>[], id: string | null) {
  const map = new Map(nodes.map((n) => [n.id, n])),
    seen = new Set<string>(),
    names = [];
  while (id) {
    const n = map.get(id);
    if (!n || seen.has(id)) throw Error("Niepełne drzewo CMS");
    seen.add(id);
    names.unshift(n.name);
    id = n.parentId;
  }
  return names.join(" / ");
}
export function verify(data: Catalog) {
  const ids = (nodes: { id: string }[]) => {
    const set = new Set(nodes.map((n) => n.id));
    if (set.size !== nodes.length) throw Error("Powtórzone ID");
    return set;
  };
  for (const tree of [data.categories, data.tags])
    for (const id of ids(tree)) path(tree, id);
  const cats = ids(data.categories),
    tags = ids(data.tags);
  if (
    ids(data.topics).size !== data.total ||
    data.topics.some(
      (t) =>
        (t.categoryId && !cats.has(t.categoryId)) ||
        t.tagIds.some((id) => !tags.has(id)),
    )
  )
    throw Error("Niepełna lista");
  return data;
}

export const idea = z
  .object({ title: form.shape.title, scope: form.shape.scope })
  .refine((t) => !!normalized(t.title) && !!normalized(t.scope));
export const series = z.object({
  id: z.uuid(),
  categoryId: z.uuid(),
  brief: z.string().trim().max(500),
  count: z.int().min(1).max(20),
  manual: z.array(idea).min(1).max(20).optional(),
  confirmMicros: z.int().optional(),
});
export const decision = idea.and(
  z.object({
    revision: z.int().positive(),
    action: z.enum(["EDIT", "REJECT", "ACCEPT", "REOPEN"]),
    reason: z.string().trim().max(500),
    signature: z.string(),
  }),
);
export type Idea = z.infer<typeof idea>;
export type Candidate = Idea & {
  key: string;
  origin: string;
  categoryId: string | null;
};
export type Match = Candidate & { why: string; exact: boolean };
export type Suggestion = Idea & {
  id: string;
  revision: number;
  status: string;
  topicId: string | null;
  matches: Match[];
  signature: string;
};
export type Batch = {
  id: string;
  label: string;
  categoryId: string;
  brief: string;
  requested: number;
  state: string;
  note: string;
  model: string;
  createdAt: string;
  reservedMicros: number;
  usedMicros: number | null;
  proposals: Suggestion[];
};
export type Dashboard = {
  enabled: boolean;
  model: string;
  cap: number;
  daily: number;
  spent: number;
  batches: Batch[];
};
export * from "./workshop";
export * from "./materials";
export * from "./local";
