if (
  process.env.STUDIO_E2E !== "test" ||
  process.env.OPENAI_API_KEY !== "fake-key" ||
  !process.env.DATABASE_URL?.endsWith("/knowee_ai_studio_test")
)
  throw Error("Test environment only");
const realFetch = global.fetch;
global.fetch = async (url, params) => {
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
  if (url !== "https://api.openai.com/v1/responses")
    return realFetch(url, params);
  const payload = JSON.parse(params.body),
    input = JSON.parse(payload.input);
  if (
    input.sources?.length &&
    payload.text.format.strict &&
    payload.store === false
  ) {
    const value =
      payload.text.format.name === "knowee_outline"
        ? { outline: "Wprowadzenie S1", gaps: "" }
        : {
            title: "Tytuł AI",
            cover: "Portret",
            lead: "Przykład",
            gaps: "Brakuje daty.",
            blocks: [
              { type: "paragraph", text: "Akapit wygenerowany.", refs: [1] },
            ],
          };
    return Response.json({
      status: "completed",
      id: "mock",
      usage: { input_tokens: 1000, output_tokens: 500 },
      output: [
        { content: [{ type: "output_text", text: JSON.stringify(value) }] },
      ],
    });
  }
  if (
    payload.store !== false ||
    !payload.text.format.strict ||
    !input.catalog.length
  )
    throw Error();
  if (input.brief === "timeout") throw Error("timeout");
  const ideas = [
    {
      title: "Jak daleko skacze tygrys?",
      scope: "Biomechanika skoku",
      related: [0, -2],
    },
    {
      title: "Jak kot pokonuje przeszkody?",
      scope: "Zdolności motoryczne",
      related: [],
    },
  ];
  return Response.json({
    status: "completed",
    id: "mock",
    usage: { input_tokens: 1000, output_tokens: 500 },
    output: [
      { content: [{ type: "output_text", text: JSON.stringify({ ideas }) }] },
    ],
  });
};
