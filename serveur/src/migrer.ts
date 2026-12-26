import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const dossier = new URL('../../migrations/', import.meta.url);

/** Applique dans l'ordre les fichiers SQL pas encore passés. */
export async function migrer(url: string): Promise<string[]> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  const faites: string[] = [];
  try {
    await c.query(`select pg_advisory_lock(715001)`);
    await c.query('create table if not exists migrations (nom text primary key, passee_le timestamptz not null default now())');
    const deja = new Set((await c.query('select nom from migrations')).rows.map((r) => r.nom));
    for (const f of (await readdir(dossier)).filter((n) => n.endsWith('.sql')).sort()) {
      if (deja.has(f)) continue;
      await c.query('begin');
      try {
        await c.query(await readFile(new URL(f, dossier), 'utf8'));
        await c.query('insert into migrations (nom) values ($1)', [f]);
        await c.query('commit');
        faites.push(f);
      } catch (e) { await c.query('rollback'); throw new Error(`Migration ${f} : ${(e as Error).message}`); }
    }
  } finally { await c.end(); }
  return faites;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const f = await migrer(process.env.DATABASE_URL ?? '');
  console.log(f.length ? `Migrations passées : ${f.join(', ')}` : 'Base déjà à jour.');
}
