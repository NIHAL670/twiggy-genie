import { open, sql, type Store } from "../server/database";
import { source } from "./data";
import { pathToFileURL } from "node:url";
import { z } from "zod";
export async function seed(db: Store) {
  const data = await source();
  const rs = z
    .array(
      z
        .object({
          id: z.string().regex(/^R\d{3}$/),
          city: z.string(),
          is_open: z.boolean(),
          lat: z.number(),
          lng: z.number(),
        })
        .passthrough(),
    )
    .length(120)
    .parse(data.restaurants);
  const ds = z
    .array(
      z
        .object({
          id: z.string().regex(/^D\d{4}$/),
          restaurant_id: z.string(),
          price: z.int().positive(),
          veg_type: z.enum(["veg", "egg", "nonveg"]),
          jain_friendly: z.boolean(),
          allergens: z.array(z.string()),
          spice_level: z.int().min(0).max(5),
        })
        .passthrough(),
    )
    .length(3000)
    .parse(data.dishes);
  if (rs.some((r) => ds.filter((d) => d.restaurant_id === r.id).length !== 25))
    throw Error("Invalid menus");
  await db.tx(async (run) => {
    await run(sql`INSERT INTO restaurants SELECT r->>'id',r->>'city',(r->>'is_open')::boolean,r FROM jsonb_array_elements(${JSON.stringify(rs)}::jsonb) r
 ON CONFLICT(id) DO UPDATE SET info=excluded.info,city=excluded.city,is_open=excluded.is_open`);
    await run(sql`INSERT INTO dishes SELECT d->>'id',d->>'restaurant_id',d FROM jsonb_array_elements(${JSON.stringify(ds)}::jsonb) d
 ON CONFLICT(id) DO UPDATE SET info=excluded.info,restaurant_id=excluded.restaurant_id`);
  });
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const db = await open();
  try {
    await db.migrate();
    if (process.argv[2] !== "migrate") await seed(db);
    console.log("Database ready");
  } finally {
    await db.close();
  }
}
