import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { Request, Response } from "express";
import { tools, type Name } from "./contract";
import { Fault } from "./database";
import type { commerce } from "./commerce";
export async function serveMCP(
  req: Request,
  res: Response,
  owner: string,
  execute: ReturnType<typeof commerce>["execute"],
) {
  const server = new McpServer({ name: "twiggy", version: "1.0.0" });
  for (const name of Object.keys(tools) as Name[]) {
    const t = tools[name];
    const fn = async (args: unknown) => {
      try {
        const result = await execute(owner, name, args);
        return {
          content: [{ type: "text" as const, text: JSON.stringify(result) }],
          structuredContent: result,
        };
      } catch (e) {
        const error =
          e instanceof Fault
            ? { code: e.code, message: e.message }
            : {
                code: "INTERNAL_ERROR",
                message:
                  "Could not complete this request. Refresh and try again.",
              };
        return {
          isError: true,
          content: [{ type: "text" as const, text: JSON.stringify(error) }],
        };
      }
    };
    server.registerTool(
      name,
      {
        description: t.description,
        inputSchema: t.input,
        outputSchema: t.output,
        annotations: {
          readOnlyHint: [
            "get_menu",
            "search_restaurants",
            "track_order",
            "view_cart",
          ].includes(name),
          openWorldHint: false,
        },
      },
      fn,
    );
  }
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  res.on("close", () => {
    void server.close();
  });
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
}
