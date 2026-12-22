import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { verify } from "../packages/contracts/src";
test("Niekompletne katalogi i cykle są odrzucane", () => {
  const sample = {
    snapshotId: "a",
    instanceId: "test",
    categories: [],
    tags: [],
    locales: ["pl"],
    total: 1,
    topics: [],
  };
  expect(() => verify(sample)).toThrow();
  expect(() =>
    verify({
      ...sample,
      total: 0,
      tags: [{ name: "A", id: "a", parentId: "a" }],
    }),
  ).toThrow();
});
test("CMS → Studio, zapis, duplikaty i archiwizacja", async ({
  page,
  request,
}) => {
  test.skip(
    process.env.STUDIO_E2E !== "test",
    "Wyłącznie na lokalnych bazach testowych",
  );
  const base = "http://127.0.0.1:3001/api/v1/";
  const integration = base + "integrations/ai-studio/";
  const headers = { "X-Knowee": "editor" };
  expect(
    (await request.get(integration + "catalog", { headers })).status(),
  ).toBe(401);
  const category = randomUUID();
  const r = await request.post(base + "editorial/categories", {
    headers,
    data: { title: category },
  });
  expect(r.ok(), await r.text()).toBeTruthy();
  const { id } = await r.json();
  const title = "Tygrys " + randomUUID();
  const auth = { Authorization: "Bearer " + process.env.AI_STUDIO_READ_KEY };
  const snapshot = await (
    await request.get(integration + "catalog", { headers: auth })
  ).json();
  expect(
    (
      await request.get(integration + "topics?snapshotId=invalid", {
        headers: auth,
      })
    ).status(),
  ).toBe(410);
  await page.goto("/topics");
  await page.getByRole("button", { name: "Synchronizuj" }).click();
  await page.getByRole("button", { name: category }).click();
  await page.getByText("Dodaj pomysł").click();
  await page.getByLabel("Tytuł").fill(title);
  await page.getByLabel("Zakres").fill("Polowanie");
  await page.getByText("Zapisz pomysł").click();
  await expect(page.getByText(title)).toBeVisible();
  await page.reload();
  await expect(page.getByText(title)).toBeVisible();
  await page
    .locator(".topicItem")
    .filter({ hasText: title })
    .getByText("Edytuj pomysł")
    .click();
  await page.getByText("Archiwizuj").click();
  await expect(page.getByText("Przywróć")).toHaveCount(0);
  await expect(
    page.locator("button[aria-pressed=true]", { hasText: "Archiwum" }),
  ).toBeVisible();
  const add = (title: string) =>
    request.post("/api/v1/topics", {
      headers: { "X-Studio": "studio" },
      data: { title, scope: "Polowanie", categoryId: id, tagIds: [] },
    });
  expect((await add(title.toUpperCase() + "?")).status()).toBe(409);
  const other = randomUUID();
  expect(
    (await Promise.all([add(other), add(other)])).map((r) => r.status()).sort(),
  ).toEqual([201, 409]);
  expect(
    (
      await (
        await request.get(integration + "catalog", { headers: auth })
      ).json()
    ).snapshotId,
  ).toBe(snapshot.snapshotId);
});
