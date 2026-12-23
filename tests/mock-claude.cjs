if (
  process.env.STUDIO_E2E !== "test" ||
  process.env.ANTHROPIC_API_KEY !== "fake-key" ||
  !process.env.DATABASE_URL?.endsWith("/knowee_ai_studio_test")
)
  throw Error("Test environment only");
const realFetch = global.fetch;
let interrupt = true;
global.fetch = async (url, params) => {
  if (String(url).endsWith("/integrations/ai-studio/import") && interrupt) {
    const response = await realFetch(url, params);
    if (!response.ok) return response;
    await response.json();
    interrupt = false;
    throw Error("Simulated loss of acknowledgement");
  }

  if (String(url).startsWith("https://api.crossref.org/works?"))
    return Response.json({
      message: {
        items: [
          {
            title: ["Publikacja testowa"],
            DOI: "10.1234/abc",
            author: [{ family: "Test" }],
          },
        ],
      },
    });
  if (String(url).includes("api.openai.com"))
    throw Error("unexpected provider");
  if (url !== "https://api.anthropic.com/v1/messages")
    return realFetch(url, params);
  const payload = JSON.parse(params.body),
    input = JSON.parse(payload.messages[0].content);
  if (
    payload.model !== "claude-sonnet-5-6" ||
    !payload.system.includes("English") ||
    params.headers["x-api-key"] !== "fake-key" ||
    payload.output_config.format.type !== "json_schema"
  )
    throw Error("Invalid request");
  const fields = payload.output_config.format.schema.properties;
  if (input.brief === "timeout") throw Error("timeout");
  let value;
  if (fields.findings) value = { findings: ["Sprawdź zakres danych."] };
  else if (fields.tags && !fields.blocks)
    value = { tags: ["Migracje ptaków", "Ptasie podróże"] };
  else if (fields.translations)
    value = {
      translations: Object.entries(input.fields).map(([key, text]) => ({
        key,
        text:
          text === "True"
            ? "Prawda"
            : text === "False"
              ? "Fałsz"
              : input.locale + " " + text,
      })),
    };
  else if (fields.ideas)
    value = {
      ideas: [
        {
          title: "How far can a tiger jump?",
          scope: "Jumping",
          related: [0, -2],
        },
        {
          title: "How do cats clear obstacles?",
          scope: "Movement",
          related: [],
        },
      ],
    };
  else if (fields.outline) value = { outline: "Introduction S1", gaps: "" };
  else if (fields.blocks)
    value = {
      title: "An article",
      cover: "Portrait",
      lead: "Sample",
      gaps: "Missing date.",
      blocks: [
        { type: "paragraph", text: "A tiger moves quietly.", refs: [1] },
      ],
    };
  else {
    const item = fields.items.items.properties;
    const refs = input.brief === "invalid" ? [404] : [1];
    value = {
      items: [
        item.front
          ? {
              front: "What moves quietly?",
              back: "A tiger",
              explanation: "",
              refs,
            }
          : item.push
            ? {
                title: "Tiger steps",
                body: "Tigers move quietly.",
                photo: "Tiger",
                push: "How tigers walk",
                refs,
              }
            : {
                title: "Do tigers move quietly?",
                solution: "",
                pattern: "",
                explanation: "They move quietly.",
                refs,
                options: ["True", "False"].map((text, i) => ({
                  text,
                  correct: i === 0,
                  partner: "",
                  group: "",
                })),
              },
      ],
      gaps: "",
    };
  }
  return Response.json({
    stop_reason: "end_turn",
    id: "mock",
    usage: { input_tokens: 1000, output_tokens: 500 },
    content: [{ type: "text", text: JSON.stringify(value) }],
  });
};
