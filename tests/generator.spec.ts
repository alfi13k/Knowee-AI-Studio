import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
test("Porównania i decyzje w Studio", async ({ page, request }) => {
  test.skip(process.env.STUDIO_E2E !== "test");
  const category = randomUUID();
  const r = await request.post(
    "http://127.0.0.1:3001/api/v1/editorial/categories",
    { headers: { "X-Knowee": "editor" }, data: { title: category } },
  );
  const { id } = await r.json();
  await page.goto("/topics");
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await click("Synchronizuj");
  await click(category);
  await click("Generuj pomysły");
  await click("Wklej listę");
  const raw = page.getByLabel("Propozycje · po jednej", { exact: false });
  const title = "Dzikie koty " + randomUUID();
  await raw.fill(title + " | Skuteczność polowania");
  await click("Sprawdź propozycje");
  await click("Odrzuć");
  await click("Rozpatrz ponownie");
  await click("Akceptuj");
  await expect(page.getByText("Zapisano w Studio")).toBeVisible();
  await raw.fill(title + "? | Skuteczność polowania.");
  await click("Sprawdź propozycje");
  await expect(page.getByText("Duplikat", { exact: true })).toBeVisible();
  await expect(page.getByText("Uznaj za odrębny")).toBeDisabled();
  await page.getByLabel("Zakres propozycji").fill("Cykl dobowy");
  await click("Zapisz i porównaj");
  await page.getByLabel("Uzasadnienie").fill("Inna perspektywa");
  await click("Uznaj za odrębny");
  await expect(page.getByText("Zapisano w Studio")).toBeVisible();
  if (process.env.MOCK_STUDIO === "1") {
    const headers = { "X-Studio": "studio" };
    const url = "/api/v1/batches";
    const data = {
      id: randomUUID(),
      brief: "",
      count: 5,
      categoryId: id,
      confirmMicros: 150000,
    };
    const get = async () => (await (await request.get(url)).json()).batches;
    expect(
      (
        await request.post(url, {
          headers,
          data: { ...data, confirmMicros: 0 },
        })
      ).status(),
    ).toBe(400);
    await click("Generuj z AI");
    await page.getByRole("checkbox", { name: /Potwierdzam/ }).check();
    await click("Uruchom generowanie");
    await expect(page.getByText("Gotowe · 2/5")).toBeVisible({
      timeout: 12000,
    });
    expect((await get())[0].usedMicros).toBe(7000);
    await expect(page.getByText("Do porównania", { exact: true })).toHaveCount(
      2,
    );
    await page.goto("/prompts");
    await expect(page.getByText("claude-sonnet-5-5")).toBeVisible();
    await click("Historia wywołań");
    await page.getByLabel("Wybierz wywołanie").selectOption({ index: 1 });
    await expect(page.locator("pre")).toContainText("natural English");
    await expect(page.locator("pre")).not.toContainText("fake-key");
  }
});
