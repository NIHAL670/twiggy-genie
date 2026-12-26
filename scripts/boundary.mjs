import { readdirSync, readFileSync } from "node:fs";
import assert from "node:assert/strict";
for (const file of readdirSync("agent")) {
  const code = readFileSync("agent/" + file, "utf8");
  for (const line of code.split("\n")) {
    if (line.includes("../server/"))
      assert.ok(
        line.includes("contract"),
        file + " may only import contract types from server",
      );
  }
  assert.doesNotMatch(
    code,
    /drizzle-orm|from ['"]pg['"]|\/api\/(cart|orders|menu|restaurants)|intents\.json|\/scripts\//,
  );
}
console.log("Genie import boundary passed");
