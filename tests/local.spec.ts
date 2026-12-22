import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { empty, option } from "../packages/contracts/src/materials";
test("Studio EN → PL i ES → pojedynczy szkic CMS", async ({
  page,
  request,
}) => {
  test.skip(process.env.STUDIO_E2E !== "test");
  test.setTimeout(50000);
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
  const title = "Flight " + randomUUID();
  const { id } = await post("topics", {
    title,
    categoryId,
    scope: "Bird migration",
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
  for (const [kind, c] of Object.entries({
    cards: { title: "What flies?", body: "Birds" },
    facts: { title: "Birds", body: "Birds fly.", push: "Flight" },
    questions: {
      title: "Birds fly?",
      type: "TRUE_FALSE",
      explanation: "Wings",
      options: [
        { ...option(), text: "True", correct: true },
        { ...option(), text: "False" },
      ],
    },
  })) {
    await post(url + "materials", {
      action: "APPROVE",
      kind,
      baseVersion: 1,
      checked: true,
      content: { ...empty(), refs: [bid], ...c },
    });
  }
  page.on("dialog", (d) => d.accept());
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click({ timeout: 7000 });
  await page.goto("/topics/" + id);
  await click("Artykuł");
  await page.getByLabel("Dodaj język").selectOption("pl");
  const field = page.getByLabel("Tytuł · Polski");
  await expect(field).toBeVisible();
  if (process.env.MOCK_STUDIO === "1") {
    await click("Tłumacz z angielskiego");
    await expect(page.getByText("Wczytaj propozycję AI")).toBeVisible({
      timeout: 10500,
    });
    await click("Wczytaj propozycję AI");
    await expect(field).toHaveValue("pl " + title);
  } else {
    await page.getByLabel("Zajawka · Polski").fill("Ptaki");
    await page.getByLabel("1 · Akapit · Polski").fill("Ptaki latają.");
  }
  await field.fill("Ptaki " + id);
  await page.getByLabel("Sprawdziłem tłumaczenie").check();
  await click("Zatwierdź tłumaczenie");
  await expect(page.getByText("v1 · Redakcja")).toBeVisible();
  let p = await post(local, { action: "ADD", locale: "es" });
  expect(p.issues.length).toBe(3);
  for (const u of p.items) {
    const locale = u.id === id ? "es" : "pl";
    const fields = Object.fromEntries(
      Object.entries(u.fields).map(([k, v]) => [
        k,
        v === "True" ? "Prawda" : v === "False" ? "Fałsz" : locale + " " + v,
      ]),
    );
    p = await post(local, {
      action: "SAVE",
      locale,
      item: u.id,
      source: u.source,
      revision: 0,
      fields,
      origin: "HUMAN",
      approved: true,
    });
  }
  expect(p.issues).toEqual([]);
  await post(local, { action: "PREPARE", hash: p.hash });
  expect(
    (
      await request.post("/api/v1/" + url + "article", {
        headers,
        data: { action: "SAVE", version: 1, topicRevision: 1, content },
      })
    ).status(),
  ).toBe(409);
  const send = { action: "SEND", hash: p.hash };
  if (process.env.MOCK_STUDIO === "1") {
    const lost = await request.post("/api/v1/" + local, {
      headers,
      data: send,
    });
    expect(lost.status(), await lost.text()).toBe(503);
    const retry = await (await request.get("/api/v1/" + local)).json();
    expect(retry.shipment).toBe("SENDING");
  }
  const done = await post(local, send);
  expect(done.cmsId).toBeTruthy();
  expect((await post(local, send)).cmsId).toBe(done.cmsId);
  const topic = await (
    await request.get(cms + "editorial/topics/" + done.cmsId)
  ).json();
  expect(topic.draft.title).toBe("Ptaki " + id);
  expect(topic.draft.status).toBe("DRAFT");
  const cards = (
    await (await request.get(cms + "studio/flashcards")).json()
  ).filter((v: { topicId: string }) => v.topicId === done.cmsId);
  expect(cards).toHaveLength(1);
  expect(cards[0].translations).toHaveLength(2);
  expect(cards[0].status).toBe("DRAFT");
  expect(
    (
      await request.post(cms + "integrations/ai-studio/import", {
        headers: { Authorization: "Bearer " + process.env.AI_STUDIO_READ_KEY },
        data: {},
      })
    ).status(),
  ).toBe(401);
  await page.reload();
  await click("Eksport");
  await expect(page.getByText("Otwórz temat w CMS")).toHaveAttribute(
    "href",
    "http://127.0.0.1:3000/topics/" + done.cmsId,
  );
});
