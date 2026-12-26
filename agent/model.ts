import { z } from "zod";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
const proposal = z.object({
  tool: z.enum(["search_restaurants", "get_menu", "view_cart", "clarify"]),
  query: z.string().max(100),
  cuisine: z.string().max(50),
});
const localInstruction =
  "Route food to search_restaurants. Choose cuisine only if explicitly asked, else None. Vague request: clarify. Cart: view_cart. /no_think";
const instruction =
  "Call plan_food_request to select a read-only food tool. Extract only the dish name in query, no constraints, adjectives, quantities or city. For a general meal return empty query. Cuisine is empty or South Indian, North Indian, Biryani, Desserts, Seafood, Street Food, Chinese, Healthy. Use clarify for no food preference. Never buy. /no_think";
export type Usage = {
  model: string;
  input: number | null;
  output: number | null;
};
export const mode = () =>
  process.env.GGUF_PATH ? "local" : process.env.LLM_MODEL ? "hosted" : "rules";
async function loadModel() {
  const path = pathToFileURL(
    resolve(".local/runtime/node_modules/node-llama-cpp/dist/index.js"),
  ).href;
  const { getLlama, LlamaChatSession } = await import(path);
  const llama = await getLlama({ gpu: false, build: "never" });
  const model = await llama.loadModel({
    modelPath: resolve(process.env.GGUF_PATH!),
  });
  const context = await model.createContext({ contextSize: 2048, threads: 4 });
  const sequence = context.getSequence();
  const session = new LlamaChatSession({
    contextSequence: sequence,
    systemPrompt: localInstruction,
  });
  const grammar = await llama.createGrammarForJsonSchema({
    type: "object",
    properties: {
      tool: { enum: proposal.shape.tool.options },
      cuisine: {
        enum: [
          "None",
          "South Indian",
          "North Indian",
          "Biryani",
          "Desserts",
          "Seafood",
          "Street Food",
          "Chinese",
          "Healthy",
        ],
      },
    },
  });
  return async (text: string) => {
    session.resetChatHistory();
    const old = sequence.tokenMeter.getState();
    const reply = await session.prompt(text + " /no_think", {
      grammar,
      maxTokens: 54,
      temperature: 0,
      signal: AbortSignal.timeout(40000),
    });
    const usage = sequence.tokenMeter.diff(old);
    return {
      args: proposal.parse({ query: "", ...JSON.parse(reply) }),
      usage: {
        model: process.env.MODEL_LABEL || "local GGUF",
        input: usage.usedInputTokens as number,
        output: usage.usedOutputTokens as number,
      },
    };
  };
}
let model: ReturnType<typeof loadModel> | undefined;
let queue = Promise.resolve();
export async function plan(
  text: string,
): Promise<{ args: z.infer<typeof proposal>; usage: Usage } | undefined> {
  if (mode() === "rules") return;
  if (mode() === "local") {
    const call = queue.then(async () => {
      model ??= loadModel();
      return (await model)(text);
    });
    queue = call.then(
      () => {},
      () => {},
    );
    return call;
  }
  const endpoint = process.env.LLM_BASE_URL || "https://api.openai.com/v1";
  const r = await fetch(endpoint + "/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + process.env.LLM_API_KEY,
    },
    signal: AbortSignal.timeout(20000),
    body: JSON.stringify({
      model: process.env.LLM_MODEL,
      messages: [
        { role: "system", content: instruction },
        { role: "user", content: text },
      ],
      tools: [
        {
          type: "function",
          function: {
            name: "plan_food_request",
            description: "Propose a safe read-only food lookup",
            parameters: z.toJSONSchema(proposal),
          },
        },
      ],
      tool_choice: {
        type: "function",
        function: { name: "plan_food_request" },
      },
    }),
  });
  if (!r.ok) throw Error("Provider unavailable");
  const body = (await r.json()) as {
    choices: {
      message: {
        tool_calls: { function: { name: string; arguments: string } }[];
      };
    }[];
    usage?: { prompt_tokens: number; completion_tokens: number };
  };
  const call = body.choices[0].message.tool_calls[0].function;
  if (call.name !== "plan_food_request")
    throw Error("Unexpected model response");
  return {
    args: proposal.parse(JSON.parse(call.arguments)),
    usage: {
      model: process.env.LLM_MODEL!,
      input: body.usage?.prompt_tokens ?? null,
      output: body.usage?.completion_tokens ?? null,
    },
  };
}
