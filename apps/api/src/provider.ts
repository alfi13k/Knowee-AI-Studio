import { z } from "zod";
import { model } from "./prompts";
export type Recorder = (request: object) => Promise<void>;
export async function respond(
  request: {
    instructions: string;
    input: string;
    max_output_tokens: number;
    text: { format: { schema: object } };
  },
  signal: AbortSignal,
  record: Recorder,
) {
  const payload = {
    model,
    max_tokens: request.max_output_tokens,
    system: request.instructions,
    messages: [{ role: "user", content: request.input }],
    output_config: {
      format: { type: "json_schema", schema: request.text.format.schema },
    },
  };
  const body = JSON.stringify(payload);
  if (Buffer.byteLength(body) > 33000) throw Error("oversize");
  await record(payload);
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": process.env.ANTHROPIC_API_KEY!,
      "anthropic-version": "2023-06-01",
      "Content-Type": "application/json",
    },
    body,
    redirect: "error",
    signal,
  });
  if (!res.ok) throw Error(String(res.status));
  const response = z
    .object({
      id: z.string(),
      stop_reason: z.string(),
      usage: z.object({
        input_tokens: z.int().nonnegative(),
        output_tokens: z.int().nonnegative(),
      }),
      content: z.array(
        z.object({ type: z.string(), text: z.string().optional() }),
      ),
    })
    .parse(await res.json());
  const usage = { id: response.id, ...response.usage };
  return {
    usage,
    usedMicros: usage.input_tokens * 2 + usage.output_tokens * 10,
    status: response.stop_reason === "end_turn" ? "completed" : "incomplete",
    raw: response.content
      .filter((c) => c.type === "text")
      .map((c) => c.text)
      .join(""),
  };
}
