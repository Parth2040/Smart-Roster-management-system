import path from "node:path";
import { MemoryStore } from "./memory-store";
import { SupabaseStore } from "./supabase-store";
import type { Store } from "./types";

const globalForStore = globalThis as unknown as { __rosterStore?: Store };

export function supabaseConfigured(): boolean {
  return Boolean(supabaseUrl() && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

function supabaseUrl(): string | undefined {
  return process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
}

/**
 * Pick the storage backend:
 * - Supabase when SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are set;
 * - otherwise a local JSON file (data/local-db.json) for development;
 * - otherwise (e.g. a serverless deploy without a database) an in-memory demo store.
 */
export function getStore(): Store {
  if (globalForStore.__rosterStore) return globalForStore.__rosterStore;
  let store: Store;
  if (supabaseConfigured()) store = new SupabaseStore(supabaseUrl()!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
  else if (!process.env.VERCEL) store = new MemoryStore(path.join(process.cwd(), "data", "local-db.json"));
  else store = new MemoryStore(null);
  globalForStore.__rosterStore = store;
  return store;
}
