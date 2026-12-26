import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Name, Input, Output } from "../server/contract";
export class Rejected extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
export async function connect(endpoint: string, bearer: string) {
  const client = new Client({ name: "twiggy-genie", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(endpoint), {
    requestInit: { headers: { Authorization: "Bearer " + bearer } },
  });
  try {
    await client.connect(transport, { timeout: 6000 });
  } catch (e) {
    await client.close();
    throw e;
  }
  return {
    list: () => client.listTools(),
    async call<N extends Name>(name: N, args: Input<N>): Promise<Output<N>> {
      const result = await client.callTool(
        { name, arguments: args },
        undefined,
        { timeout: 8000 },
      );
      if (result.isError) {
        const txt = (result.content as { text: string }[])[0].text;
        let err;
        try {
          err = JSON.parse(txt);
        } catch {
          throw new Rejected("INVALID_INPUT", "Check the tool arguments.");
        }
        throw new Rejected(err.code, err.message);
      }
      if (!result.structuredContent) throw Error("Invalid MCP response");
      return result.structuredContent as Output<N>;
    },
    close: () => client.close(),
  };
}
