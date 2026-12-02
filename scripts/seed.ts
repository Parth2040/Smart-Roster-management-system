/**
 * Load the demo data: `npm run seed`.
 *
 * Uses Supabase when SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are set (in
 * .env.local or the environment), otherwise the local file store in data/.
 * WARNING: this wipes every table first.
 */
import { seedDemo } from "../lib/db/repo";
import { getStore } from "../lib/db/store";

try {
  process.loadEnvFile(".env.local");
} catch {
  // no .env.local: fine, use the environment or the local file store
}

async function main() {
  const store = getStore();
  console.log(`Seeding demo data into the ${store.kind} store…`);
  const result = await seedDemo(store);
  console.log(`Done: ${result.employees} employees, ${result.brands} brands.`);
  for (const r of result.rosters) console.log(`  Roster ${r.month}: ${r.hard} hard issue(s)`);
}

main().catch((err) => {
  console.error("Seeding failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
