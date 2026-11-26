import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { PGlite } from "@electric-sql/pglite";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { Snapshot } from "@/lib/types";

type Routine = "party_snapshot" | "party_cast" | "party_phase" | "party_issue" | "party_nominee" | "party_display" | "party_reveal";

const globalDatabase = globalThis as typeof globalThis & {
  rehearsalDatabase?: Promise<PGlite>;
  rehearsalMigrations?: Promise<void>;
  rehearsalMigrationsVersion?: string;
};
const rehearsalDirectory = resolve(/*turbopackIgnore: true*/ process.env.REHEARSAL_DATA_DIR ?? ".rehearsal");
const portraitDirectory = join(rehearsalDirectory, "portraits");
const bucket = "party-portraits";
const migrationsVersion = "20261127080000";
const migration = "20261116000000_party_ballot.sql";
let cloudClient: SupabaseClient | undefined;

export const portraitKey = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.webp$/;
export const rehearsal = () => process.env.REHEARSAL_MODE === "1" ||
  (process.env.NODE_ENV === "development" && !process.env.SUPABASE_URL && !process.env.SUPABASE_SERVICE_ROLE_KEY);

function cloud() {
  if (!cloudClient) {
    const url = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) throw new Error("Configure SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.");
    cloudClient = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
  }
  return cloudClient;
}

/** Applies every local rehearsal migration that is not installed yet. */
async function migrateLocalDatabase(db: PGlite) {
  const current = await db.query<{ installed: boolean }>("select to_regclass('public.party_poll') is not null as installed");
  if (!current.rows[0].installed) {
    await db.exec("create role anon; create role authenticated; create role service_role bypassrls;").catch(async (error: { code?: string }) => {
      if (error.code !== "42710") throw error;
    });
    await db.exec(await readFile(join(process.cwd(), "supabase", "migrations", migration), "utf8"));
  }
  const raceMigration = await db.query<{ installed: boolean }>(
    "select exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'party_poll' and column_name = 'race_visible') as installed"
  );
  if (!raceMigration.rows[0].installed) {
    await db.exec(await readFile(join(process.cwd(), "supabase", "migrations", "20261127000000_race_display.sql"), "utf8"));
  }
  const rosterMigration = await db.query<{ installed: boolean }>(
    "select exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'party_poll' and column_name = 'contestants_per_category') as installed"
  );
  if (!rosterMigration.rows[0].installed) {
    await db.exec(await readFile(join(process.cwd(), "supabase", "migrations", "20261127010000_five_contestants.sql"), "utf8"));
  }
  const codeMigration = await db.query<{ installed: boolean }>(
    "select exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'party_passes' and column_name = 'code_digits') as installed"
  );
  if (!codeMigration.rows[0].installed) {
    await db.exec(await readFile(join(process.cwd(), "supabase", "migrations", "20261127020000_three_digit_codes.sql"), "utf8"));
  }
  const projectorMigration = await db.query<{ installed: boolean }>(
    `select exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'party_poll' and column_name = 'stage_view')
      and exists (select 1 from information_schema.routines where routine_schema = 'public' and routine_name = 'party_reveal') as installed`
  );
  if (!projectorMigration.rows[0].installed) {
    await db.exec(await readFile(join(process.cwd(), "supabase", "migrations", "20261127030000_projector_reveal.sql"), "utf8"));
  }
  const reopenMigration = await db.query<{ installed: boolean }>(
    `select position('(''closed'', ''open'')' in pg_get_functiondef('public.party_phase(jsonb)'::regprocedure)) > 0 as installed`
  );
  if (!reopenMigration.rows[0].installed) {
    await db.exec(await readFile(join(process.cwd(), "supabase", "migrations", "20261127040000_reopen_voting.sql"), "utf8"));
  }
  const revealReopenMigration = await db.query<{ installed: boolean }>(
    `select position('(''revealed'', ''open'')' in pg_get_functiondef('public.party_phase(jsonb)'::regprocedure)) > 0 as installed`
  );
  if (!revealReopenMigration.rows[0].installed) {
    await db.exec(await readFile(join(process.cwd(), "supabase", "migrations", "20261127050000_reopen_after_reveal.sql"), "utf8"));
  }
  const editClosedMigration = await db.query<{ installed: boolean }>(
    `select position('has_ballots' in pg_get_functiondef('public.party_nominee(jsonb)'::regprocedure)) > 0 as installed`
  );
  if (!editClosedMigration.rows[0].installed) {
    await db.exec(await readFile(join(process.cwd(), "supabase", "migrations", "20261127060000_edit_nominees_when_closed.sql"), "utf8"));
  }
  const racePlayMigration = await db.query<{ installed: boolean }>(
    "select exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'party_poll' and column_name = 'race_play_started') as installed"
  );
  if (!racePlayMigration.rows[0].installed) {
    await db.exec(await readFile(join(process.cwd(), "supabase", "migrations", "20261127070000_reset_race_play.sql"), "utf8"));
  }
  const raceHoldMigration = await db.query<{ installed: boolean }>(
    "select exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'party_poll' and column_name = 'race_hold') as installed"
  );
  if (!raceHoldMigration.rows[0].installed) {
    await db.exec(await readFile(join(process.cwd(), "supabase", "migrations", "20261127080000_race_reset_hold.sql"), "utf8"));
  }
}

/** Opens the rehearsal database and makes sure every migration has run. */
async function localDatabase() {
  if (!globalDatabase.rehearsalDatabase) {
    globalDatabase.rehearsalDatabase = (async () => {
      const { PGlite } = await import("@electric-sql/pglite");
      await mkdir(rehearsalDirectory, { recursive: true });
      return new PGlite(join(rehearsalDirectory, "database"));
    })().catch((error) => {
      delete globalDatabase.rehearsalDatabase;
      throw error;
    });
  }
  const db = await globalDatabase.rehearsalDatabase;
  if (!globalDatabase.rehearsalMigrations || globalDatabase.rehearsalMigrationsVersion !== migrationsVersion) {
    globalDatabase.rehearsalMigrationsVersion = migrationsVersion;
    globalDatabase.rehearsalMigrations = migrateLocalDatabase(db).catch((error) => {
      delete globalDatabase.rehearsalMigrations;
      delete globalDatabase.rehearsalMigrationsVersion;
      throw error;
    });
  }
  await globalDatabase.rehearsalMigrations;
  return db;
}

export async function call<T>(routine: Routine, args: object): Promise<T> {
  if (rehearsal()) {
    const db = await localDatabase();
    const result = await db.query<{ data: T }>(`select public.${routine}($1::jsonb) as data`, [JSON.stringify(args)]);
    return result.rows[0].data;
  }
  const { data, error } = await cloud().rpc(routine, { p: args });
  if (error) throw error;
  return data as T;
}

export async function snapshot(view: "host" | "ballot" | "stage"): Promise<Snapshot> {
  const data = await call<Snapshot>("party_snapshot", { view });
  for (const nominee of data.nominees) {
    if (nominee.photo) nominee.photo = rehearsal()
      ? `/api/photo/${nominee.photo}`
      : cloud().storage.from(bucket).getPublicUrl(nominee.photo).data.publicUrl;
  }
  return data;
}

export async function savePortrait(key: string, bytes: Buffer) {
  if (rehearsal()) {
    await mkdir(portraitDirectory, { recursive: true });
    await writeFile(join(portraitDirectory, key), bytes);
    return;
  }
  const { error } = await cloud().storage.from(bucket).upload(key, bytes, {
    upsert: false, contentType: "image/webp", cacheControl: "31536000",
  });
  if (error) throw error;
}

export async function removePortrait(key: string) {
  try {
    if (rehearsal()) await unlink(join(portraitDirectory, key));
    else {
      const { error } = await cloud().storage.from(bucket).remove([key]);
      if (error) throw error;
    }
  } catch (error) {
    console.error("Portrait cleanup failed", error);
  }
}

export async function readPortrait(key: string) {
  return readFile(join(portraitDirectory, key));
}
