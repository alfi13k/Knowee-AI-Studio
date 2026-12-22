import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
test("Niepewny wynik rezerwuje koszt tylko raz", async ({ request }) => {
  test.skip(
    process.env.STUDIO_E2E !== "test" || process.env.MOCK_STUDIO !== "1",
  );
  const headers = { "X-Studio": "studio" };
  const url = "/api/v1/batches";
  const get = async () => (await (await request.get(url)).json()).batches;
  const r = await request.post(
    "http://127.0.0.1:3001/api/v1/editorial/categories",
    { headers: { "X-Knowee": "editor" }, data: { title: randomUUID() } },
  );
  const { id } = await r.json();
  await request.post("/api/v1/catalog/refresh", { headers });
  const data = {
    id: randomUUID(),
    brief: "timeout",
    count: 5,
    categoryId: id,
    confirmMicros: 150000,
  };
  await request.post(url, { headers, data });
  await request.post(url, { headers, data });
  await expect
    .poll(async () => (await get())[0].state, { timeout: 10000 })
    .toBe("UNKNOWN");
  expect(
    (await get()).filter((b: { id: string }) => b.id === data.id),
  ).toHaveLength(1);
});
