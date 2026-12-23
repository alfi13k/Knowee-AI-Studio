import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { empty, option } from "../packages/contracts/src/materials";
test("Redakcja, kosz, tagi, tłumaczenia i koszty", async ({
  page,
  request,
}) => {
  test.skip(process.env.STUDIO_E2E !== "test");
  test.setTimeout(120000);
  const cms = "http://127.0.0.1:3001/api/v1/";
  const headers = { "X-Studio": "studio" };
  async function post(path: string, data: object) {
    const r = await request.post("/api/v1/" + path, { data, headers });
    expect(r.ok(), await r.text()).toBeTruthy();
    return r.json();
  }
  const categoryId = (
    await (
      await request.post(cms + "editorial/categories", {
        headers: { "X-Knowee": "editor" },
        data: { title: randomUUID() },
      })
    ).json()
  ).id;
  await post("catalog/refresh", {});
  const title = "Tropical " + randomUUID();
  const { id } = await post("topics", {
    title,
    categoryId,
    scope: "Forest canopy",
    tagIds: [],
  });
  const url = "topics/" + id + "/",
    local = url + "local";
  const sid = randomUUID(),
    bid = randomUUID();
  const content = {
    title,
    lead: "Birds",
    cover: "",
    outline: "",
    sources: [
      {
        id: sid,
        name: "Study",
        author: "",
        publisher: "",
        published: "",
        url: "https://example.org/study",
        doi: "",
        access: "2020-01-02",
        location: "p.1",
        claim: "Birds fly",
        limitations: "",
        verified: true,
      },
    ],
    blocks: [
      {
        id: bid,
        type: "paragraph",
        text: "Birds fly.",
        checked: true,
        sources: [sid],
      },
    ],
  };
  await post(url + "article", {
    action: "APPROVE",
    topicRevision: 1,
    version: 0,
    content,
  });
  const get = async (route: string) =>
    (await request.get("/api/v1/" + route)).json();
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click({ timeout: 8000 });
  page.on("dialog", (d) => d.accept());
  await page.goto("/topics");
  const row = page.locator(".topicItem").filter({ hasText: title });
  await expect(row).toContainText("Birds fly.");
  await row.getByText("Usuń", { exact: true }).click();
  await expect(row).toHaveCount(0);
  await page.getByText(/^Kosz · 1/).click();
  await row.getByText("Przywróć", { exact: true }).click();
  await expect(row).toHaveCount(0);
  await page.goto("/topics/" + id);
  await expect(page.locator(".tabs button")).toHaveText([
    "Źródła i zakres",
    "Plan",
    "Artykuł",
    "Ciekawostki",
    "Fiszki",
    "Pytania i odpowiedzi",
    "Kontrola",
    "Historia",
    "Eksport",
  ]);
  if (process.env.MOCK_STUDIO !== "1") return;
  const tag = await request.post(cms + "editorial/tags", {
    headers: { "X-Knowee": "editor" },
    data: { title: "Migracje ptaków" },
  });
  expect(tag.ok()).toBeTruthy();
  await post("catalog/refresh", {});
  await click("Dobór tagów");
  await click("Dobierz tagi z AI");
  await expect(page.locator(".labels")).toContainText("Migracje ptaków", {
    timeout: 15000,
  });
  await click("＋ Dodaj do CMS · Ptasie podróże");
  await expect(page.locator(".labels")).toContainText("Ptasie podróże");
  await click("Masowe tłumaczenia");
  await click("Polski");
  await click("Hiszpański");
  await click("Przetłumacz temat");
  await expect
    .poll(async () => (await get(local)).versions.length, { timeout: 24000 })
    .toBe(2);
  expect(
    (await get(local)).versions.every(
      (v: { origin: string; approved: boolean }) =>
        v.origin === "AI" && !v.approved,
    ),
  ).toBeTruthy();
  await click("Recenzent AI");
  await page
    .getByLabel("Wersja do recenzji")
    .selectOption("es", { timeout: 10000 });
  await click("Zleć recenzję");
  await expect(page.getByText("Sprawdź zakres danych.")).toBeVisible({
    timeout: 13000,
  });
  const send = () =>
    post(url + "materials", {
      action: "GENERATE",
      id: randomUUID(),
      baseVersion: 1,
      kind: "facts",
      count: 25,
      confirmMicros: 150000,
      brief: "",
      type: "SINGLE_CHOICE",
      difficulty: "EASY",
    });
  for (let i = 0; i < 2; i++) {
    await send();
    await expect
      .poll(
        async () =>
          (await get(url + "materials")).jobs.filter(
            (x: { state: string }) => x.state === "DONE",
          ).length,
        { timeout: 15000 },
      )
      .toBe(i + 1);
  }
  expect((await get(url + "materials")).items).toHaveLength(1);
  await page.goto("/costs");
  await page.getByLabel("Temat", { exact: true }).selectOption(id);
  await expect(page.locator("tbody tr")).toHaveCount(6);
  await page.getByLabel("Rodzaj operacji").selectOption("translate");
  await expect(page.locator("tbody tr")).toHaveCount(2);
});
