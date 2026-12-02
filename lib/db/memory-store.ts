import fs from "node:fs";
import path from "node:path";
import { PRIMARY_KEYS, TABLE_ORDER, type Filter, type Store, type Table, type Tables } from "./types";

type Data = { [T in Table]: Tables[T][] };

const empty = (): Data => Object.fromEntries(TABLE_ORDER.map((t) => [t, []])) as unknown as Data;

const matches = (row: object, filter: Filter = {}) =>
  Object.entries(filter).every(([k, v]) => (row as Record<string, unknown>)[k] === v);

const keyOf = (table: Table, row: object) => PRIMARY_KEYS[table].map((k) => String((row as Record<string, unknown>)[k])).join("|");

const clone = <T,>(v: T): T => structuredClone(v);

/**
 * In-memory store. With a file path it also persists to JSON after every
 * write, which is what local development uses when Supabase isn't configured.
 */
export class MemoryStore implements Store {
  readonly kind: "file" | "memory";
  private data: Data;

  constructor(private readonly file: string | null = null) {
    this.kind = file ? "file" : "memory";
    this.data = empty();
    // The file is a local development convenience; the turbopackIgnore hints keep
    // the production build from tracing (and bundling) the whole project.
    if (file && fs.existsSync(/*turbopackIgnore: true*/ file)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ file, "utf8")) as Partial<Data>;
        for (const t of TABLE_ORDER) (this.data[t] as unknown[]) = Array.isArray(parsed[t]) ? (parsed[t] as unknown[]) : [];
      } catch {
        this.data = empty();
      }
    }
  }

  private persist() {
    if (!this.file) return;
    fs.mkdirSync(/*turbopackIgnore: true*/ path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(/*turbopackIgnore: true*/ tmp, JSON.stringify(this.data));
    fs.renameSync(/*turbopackIgnore: true*/ tmp, this.file);
  }

  async select<T extends Table>(table: T, filter?: Filter): Promise<Tables[T][]> {
    return clone((this.data[table] as Tables[T][]).filter((r) => matches(r, filter)));
  }

  async insert<T extends Table>(table: T, rows: Tables[T][]): Promise<void> {
    const existing = new Set((this.data[table] as object[]).map((r) => keyOf(table, r)));
    for (const r of rows) {
      const k = keyOf(table, r);
      if (existing.has(k)) throw new Error(`Duplicate key in ${table}: ${k}`);
      existing.add(k);
    }
    (this.data[table] as Tables[T][]).push(...clone(rows));
    this.persist();
  }

  async upsert<T extends Table>(table: T, rows: Tables[T][]): Promise<void> {
    const list = this.data[table] as Tables[T][];
    const index = new Map(list.map((r, i) => [keyOf(table, r), i]));
    for (const r of clone(rows)) {
      const k = keyOf(table, r);
      const i = index.get(k);
      if (i === undefined) {
        index.set(k, list.length);
        list.push(r);
      } else list[i] = { ...list[i], ...r };
    }
    this.persist();
  }

  async update<T extends Table>(table: T, filter: Filter, patch: Partial<Tables[T]>): Promise<void> {
    const list = this.data[table] as Tables[T][];
    for (let i = 0; i < list.length; i++) if (matches(list[i], filter)) list[i] = { ...list[i], ...clone(patch) };
    this.persist();
  }

  async remove<T extends Table>(table: T, filter: Filter): Promise<void> {
    (this.data[table] as Tables[T][]) = (this.data[table] as Tables[T][]).filter((r) => !matches(r, filter));
    this.persist();
  }

  async clear(table: Table): Promise<void> {
    (this.data[table] as unknown[]) = [];
    this.persist();
  }
}
