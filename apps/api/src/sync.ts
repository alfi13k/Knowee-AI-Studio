import { catalog, page, verify, type Catalog } from "@kai/contracts";
export async function download(
  previous?: { snapshotId: string; instanceId: string } | null,
): Promise<Catalog | null> {
  const key = process.env.AI_STUDIO_READ_KEY;
  if (!key || key.length < 32) throw Error();
  const get = (route: string, headers: Record<string, string> = {}) =>
    fetch("http://127.0.0.1:3001/api/v1/integrations/ai-studio/" + route, {
      headers: { Authorization: "Bearer " + key, ...headers },
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
  const response = await get("capabilities");
  if (!response.ok) throw Error();
  const info = await response.json();
  if (
    info.version !== 1 ||
    (previous && previous.instanceId !== info.instanceId)
  )
    throw Error();
  const tree = await get(
    "catalog",
    previous ? { "If-None-Match": '"' + previous.snapshotId + '"' } : {},
  );
  if (tree.status === 304 && previous) return null;
  if (!tree.ok) throw Error();
  const data = catalog.parse(await tree.json());
  if (info.instanceId !== data.instanceId) throw Error();
  const topics: Catalog["topics"] = [];
  let cursor: string | null = "0";
  do {
    const r = await get(
      "topics?snapshotId=" + data.snapshotId + "&limit=200&cursor=" + cursor,
    );
    if (!r.ok) throw Error();
    const p = page.parse(await r.json());
    topics.push(...p.items);
    cursor = p.nextCursor;
    if (
      p.snapshotId !== data.snapshotId ||
      topics.length > data.total ||
      (cursor !== null && (!p.items.length || cursor !== String(topics.length)))
    )
      throw Error();
  } while (cursor !== null);
  return verify({ ...data, topics });
}
