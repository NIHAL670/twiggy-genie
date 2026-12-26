import { randomUUID } from "node:crypto";
import { sql, type Store } from "./database";
import { hashPassword } from "./auth";
import type { Profile } from "./contract";
type Demo = { email: string; password: string; profile: Profile };
// Public test logins for reviewers, also listed in the README. They hold only
// simulated orders and are shared, so anyone can change their cart or profile.
export const demoLogins: Demo[] = [
  {
    email: "veg@demo.twiggy.test",
    password: "twiggy-demo-veg",
    profile: {
      city: "Bengaluru",
      diet: "veg",
      allergens: ["peanut"],
      budget: 500,
      memory: false,
    },
  },
  {
    email: "nonveg@demo.twiggy.test",
    password: "twiggy-demo-nonveg",
    profile: {
      city: "Mumbai",
      diet: "nonveg",
      allergens: [],
      budget: 3000,
      memory: false,
    },
  },
];
/** Creates the demo logins once. An existing account is left as it is. */
export async function demoAccounts(db: Store) {
  for (const { email, password, profile } of demoLogins) {
    const [known] = await db.run(sql`SELECT 1 FROM users WHERE email=${email}`);
    if (known) continue;
    const id = randomUUID(),
      hash = await hashPassword(password);
    await db.tx(async (run) => {
      const added = await run(
        sql`INSERT INTO users(id,email,password_hash,profile,temporary) VALUES(${id},${email},${hash},${JSON.stringify(profile)}::jsonb,false) ON CONFLICT DO NOTHING RETURNING id`,
      );
      if (!added.length) return;
      await run(sql`INSERT INTO carts(owner) VALUES(${id})`);
      await run(sql`INSERT INTO conversations(owner) VALUES(${id})`);
    });
  }
}
