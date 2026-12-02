import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { PRIMARY_KEYS, type Filter, type Store, type Table, type Tables } from "./types";

const PAGE = 1000; // PostgREST returns at most 1000 rows per request by default
const CHUNK = 500;

/**
 * Supabase (Postgres) store. Uses the service-role key, so it must only ever
 * run on the server. Row-level security is on with no policies, which means
 * the public anon key can't read or write anything.
 */
export class SupabaseStore implements Store {
  readonly kind = "supabase" as const;
  private readonly db: SupabaseClient;

  constructor(url: string, serviceKey: string) {
    this.db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  }

  // The query builder's generic types don't survive a dynamic table name, so it is typed loosely here.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private applyFilter(q: any, filter: Filter = {}) {
    for (const [k, v] of Object.entries(filter)) q = v === null ? q.is(k, null) : q.eq(k, v);
    return q;
  }

  async select<T extends Table>(table: T, filter?: Filter): Promise<Tables[T][]> {
    const out: Tables[T][] = [];
    for (let from = 0; ; from += PAGE) {
      let q = this.db.from(table).select("*");
      for (const k of PRIMARY_KEYS[table]) q = q.order(k, { ascending: true });
      q = this.applyFilter(q, filter).range(from, from + PAGE - 1);
      const { data, error } = await q;
      if (error) throw new Error(`Reading ${table} failed: ${error.message}`);
      out.push(...((data ?? []) as Tables[T][]));
      if (!data || data.length < PAGE) break;
    }
    return out;
  }

  async insert<T extends Table>(table: T, rows: Tables[T][]): Promise<void> {
    for (let i = 0; i < rows.length; i += CHUNK) {
      const { error } = await this.db.from(table).insert(rows.slice(i, i + CHUNK));
      if (error) throw new Error(`Saving ${table} failed: ${error.message}`);
    }
  }

  async upsert<T extends Table>(table: T, rows: Tables[T][]): Promise<void> {
    for (let i = 0; i < rows.length; i += CHUNK) {
      const { error } = await this.db.from(table).upsert(rows.slice(i, i + CHUNK), { onConflict: PRIMARY_KEYS[table].join(",") });
      if (error) throw new Error(`Saving ${table} failed: ${error.message}`);
    }
  }

  async update<T extends Table>(table: T, filter: Filter, patch: Partial<Tables[T]>): Promise<void> {
    const { error } = await this.applyFilter(this.db.from(table).update(patch as Record<string, unknown>), filter);
    if (error) throw new Error(`Updating ${table} failed: ${error.message}`);
  }

  async remove<T extends Table>(table: T, filter: Filter): Promise<void> {
    if (Object.keys(filter).length === 0) throw new Error("Refusing to delete without a filter; use clear()");
    const { error } = await this.applyFilter(this.db.from(table).delete(), filter);
    if (error) throw new Error(`Deleting from ${table} failed: ${error.message}`);
  }

  async clear(table: Table): Promise<void> {
    const col = PRIMARY_KEYS[table][0];
    const { error } = await this.db.from(table).delete().neq(col, "__never__");
    if (error) throw new Error(`Clearing ${table} failed: ${error.message}`);
  }
}
