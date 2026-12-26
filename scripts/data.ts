import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { unzipSync, strFromU8 } from "fflate";
import { pathToFileURL } from "node:url";
const digest =
  "c05d33d4d9099778d618b759b38c6c995690047e83b50cb12ba56ad35ce5c68f";
const url =
  "https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip";
export async function source(
  path = process.env.DATASET_ZIP || ".local/dataset.zip",
) {
  let bytes: Uint8Array;
  if (existsSync(path)) bytes = readFileSync(path);
  else {
    if (path !== ".local/dataset.zip") throw Error("Missing DATASET_ZIP");
    const res = await fetch(url, { signal: AbortSignal.timeout(45000) });
    if (!res.ok) throw Error("Dataset download failed. Set DATASET_ZIP.");
    bytes = new Uint8Array(await res.arrayBuffer());
  }
  if (createHash("sha256").update(bytes).digest("hex") !== digest)
    throw Error("Dataset digest mismatch");
  mkdirSync(".local", { recursive: true });
  if (!existsSync(".local/dataset.zip"))
    writeFileSync(".local/dataset.zip", bytes);
  const files = unzipSync(bytes, { filter: (f) => f.name.endsWith(".json") });
  const read = (name: string) =>
    JSON.parse(strFromU8(files["twiggy_genie_v1/" + name + ".json"]));
  return {
    restaurants: read("restaurants"),
    dishes: read("dishes"),
    intents: () => read("intents"),
  };
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  await source(process.argv[2]);
  console.log("Twiggy v1 checksum verified");
}
