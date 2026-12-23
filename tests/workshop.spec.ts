import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { check, valid } from "../packages/contracts/src/workshop";
test("Reguły liczenia i kontroli tabel", () => {
  const b = {
    id: randomUUID(),
    text: "Raz dwa — !",
    sources: [],
    checked: false,
  };
  expect(
    check({
      title: "abc",
      lead: "abc",
      cover: "",
      outline: "",
      sources: [],
      blocks: [
        { ...b, type: "heading" },
        { ...b, type: "paragraph" },
        { ...b, type: "info" },
      ],
    }).count,
  ).toBe(4);
  expect(valid({ ...b, type: "table", text: "x|y\n1|2|3" })).toBeFalsy();
  expect(valid({ ...b, type: "chart", text: "x|2\ny|-1" })).toBeFalsy();
  expect(valid({ ...b, type: "chart", text: "x|2\ny|1,4" })).toBeTruthy();
});
test("Warsztat · dowody, zatwierdzenie i odzyskanie", async ({
  page,
  request,
}) => {
  test.skip(process.env.STUDIO_E2E !== "test");
  test.setTimeout(95000);
  const headers = { "X-Studio": "studio" },
    title = "Test " + randomUUID();
  const { id: categoryId } = await (
    await request.post("http://127.0.0.1:3001/api/v1/editorial/categories", {
      headers: { "X-Knowee": "editor" },
      data: { title: randomUUID() },
    })
  ).json();
  await request.post("/api/v1/catalog/refresh", { headers });
  const { id } = await (
    await request.post("/api/v1/topics", {
      headers,
      data: { title, categoryId, scope: "Zakres", tagIds: [] },
    })
  ).json();
  const url = "/api/v1/topics/" + id + "/article";
  const read = async () => (await request.get(url)).json();
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await page.goto("/topics");
  await page.getByText(title).click();
  await expect(
    page.getByRole("heading", { name: "Publikacje i źródła" }),
  ).toBeVisible();
  if (process.env.MOCK_STUDIO === "1") {
    await page.getByLabel("Szukaj publikacji").fill("Test");
    await click("Szukaj w Crossref");
    await click("Dodaj");
    await expect(page.getByLabel("Adres URL")).toHaveValue(
      "https://doi.org/10.1234/abc",
    );
  } else {
    await click("Dodaj źródło");
    await page.getByLabel("Tytuł publikacji").fill("Test");
    await page.getByLabel("Adres URL").fill("https://example.org");
  }
  await page.getByLabel("Data dostępu").fill("2025-01-02");
  await page.getByLabel("Twierdzenie potwierdzone").fill("Dane testowe");
  await page.getByLabel("Miejsce w publikacji").fill("s. 1");
  await page.getByLabel("Sprawdziłem").check();
  await expect(page.getByText(/Zapisano · v/)).toBeVisible({ timeout: 8000 });
  if (process.env.MOCK_STUDIO === "1") {
    await click("Plan");
    page.on("dialog", (d) => d.accept());
    await click("Generuj plan");
    await expect(page.getByText("Przyjmij jako nowy szkic")).toBeVisible({
      timeout: 10500,
    });
    await click("Przyjmij jako nowy szkic");
    await expect(page.getByLabel("Plan artykułu")).toHaveValue(
      "Introduction S1",
    );
    await click("Artykuł");
    await click("Generuj artykuł");
    await expect(page.getByText("Missing date.", { exact: false })).toBeVisible(
      { timeout: 10500 },
    );
    await click("Przyjmij jako nowy szkic");
    await expect(page.getByLabel("Treść bloku 1")).toHaveValue(
      "A tiger moves quietly.",
    );
  } else {
    page.on("dialog", (d) => d.accept());
    await click("Artykuł");
    await page.getByLabel("Zajawka").fill("Przykład");
    await click("Dodaj blok");
    await page.getByLabel("Treść bloku 1").fill("Treść");
    await page.getByLabel(/S1 ·/).check();
  }
  await page.getByLabel("Treść zgodna").check();
  await click("Kontrola");
  await click("Zatwierdź artykuł");
  await expect.poll(async () => (await read()).current.approved).toBeTruthy();
  const { current } = await read();
  const materials = "/api/v1/topics/" + id + "/materials";
  const getMaterials = async () => await (await request.get(materials)).json();
  if (process.env.MOCK_STUDIO === "1") {
    for (const name of ["Ciekawostki", "Fiszki", "Pytania i odpowiedzi"]) {
      await click(name);
      if (name === "Pytania i odpowiedzi")
        await page.getByLabel("Typ pytania").selectOption("TRUE_FALSE");
      await click("Generuj");
      await expect(page.locator(".matRow")).toHaveCount(1, { timeout: 16000 });
      await page.locator(".matRow").click();
      await page
        .getByLabel("Sprawdziłem treść, odpowiedź", { exact: false })
        .check();
      await click("Zatwierdź materiał");
      await expect(page.locator(".matRow")).toContainText("Zatwierdzono");
    }
    const m = await getMaterials();
    expect(
      m.items.every((i: { revision: number }) => i.revision === 2),
    ).toBeTruthy();
    const r = await request.get("/api/v1/prompts/" + m.jobs[0].id);
    const run = await r.json();
    expect(run.requestBody.model).toBe("claude-sonnet-5-6");
    expect(JSON.stringify(run)).not.toContain("fake-key");
    expect(run.requestBody.system).toContain("English");
    await click("Fiszki");
    await page.getByPlaceholder("np. zachowanie nocą").fill("invalid");
    await click("Generuj");
    await expect(page.getByText("Błąd", { exact: true })).toBeVisible({
      timeout: 15000,
    });
    expect((await getMaterials()).items.length).toBe(3);
  } else {
    await click("Fiszki");
    await click("Dodaj ręcznie");
    await page.getByLabel("Awers").fill("What moves quietly?");
    await page.getByLabel("Rewers").fill("A tiger");
    await page.getByLabel(/B1 ·/).check();
    await page
      .getByLabel("Sprawdziłem treść, odpowiedź", { exact: false })
      .check();
    await click("Zatwierdź materiał");
    await expect(page.locator(".matRow")).toContainText("Zatwierdzono");
  }

  await page.reload();
  await click("Artykuł");
  await page.getByLabel("Treść bloku 1").fill("Zmiana");
  await click("Zapisz szkic");
  await expect.poll(async () => (await read()).current.approved).toBeFalsy();
  const r = await request.post(url, {
    headers,
    data: {
      action: "SAVE",
      version: current.version,
      topicRevision: 1,
      content: current.content,
    },
  });
  expect(r.status()).toBe(409);
  await click("Fiszki");
  await expect(page.locator(".matRow")).toContainText(
    "Do ponownego sprawdzenia",
  );
  await click("Historia");
  await page.getByText(/· Zatwierdzenie ·/).click();
  await click("Przywróć jako szkic");
  await expect(page.getByLabel("Treść bloku 1")).toHaveValue(
    current.content.blocks[0].text,
  );
  expect((await read()).current.approved).toBeFalsy();
  const desk = await read();
  if (process.env.MOCK_STUDIO === "1") {
    const stale = await request.post(url, {
      headers,
      data: {
        version: desk.current.version,
        topicRevision: 1,
        action: "APPLY",
        job: desk.jobs[0].id,
      },
    });
    expect(stale.status()).toBe(409);
    expect((await read()).current.version).toBe(desk.current.version);
  }
  const invalid = { ...desk.current.content, sources: [] };
  expect(
    (
      await request.post(url, {
        headers,
        data: {
          version: desk.current.version,
          topicRevision: 1,
          action: "APPROVE",
          content: invalid,
        },
      })
    ).status(),
  ).toBe(400);
  await click("Źródła i zakres");
  await page.getByLabel("Twierdzenie potwierdzone").fill("Korekta");
  await expect(page.getByLabel("Sprawdziłem")).not.toBeChecked();
  await click("Artykuł");
  await expect(page.getByLabel("Treść zgodna")).not.toBeChecked();
});
