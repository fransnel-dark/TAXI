import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import pg from 'pg';
import { CONFIG, type Config } from './config.js';

pg.types.setTypeParser(20, Number); // bigint
pg.types.setTypeParser(1700, Number); // numeric
pg.types.setTypeParser(1082, (v) => v); // date : on garde AAAA-MM-JJ

type Ligne = Record<string, any>;

export class Requetes {
  constructor(protected readonly source: pg.Pool | pg.PoolClient) {}
  async tous<T = Ligne>(sql: string, ...v: unknown[]): Promise<T[]> {
    return (await this.source.query(sql, v)).rows as T[];
  }
  async un<T = Ligne>(sql: string, ...v: unknown[]): Promise<T | undefined> {
    return (await this.source.query(sql, v)).rows[0] as T | undefined;
  }
  /** Nombre de lignes touchées. */
  async exec(sql: string, ...v: unknown[]): Promise<number> {
    return (await this.source.query(sql, v)).rowCount ?? 0;
  }
}

/** Transaction. Ce qui est prévu par `apres` ne part que si elle est validée. */
export class Tx extends Requetes {
  readonly suites: (() => void)[] = [];
  apres(f: () => void) { this.suites.push(f); }
}

@Injectable()
export class Bd extends Requetes implements OnModuleDestroy {
  readonly pool: pg.Pool;
  constructor(@Inject(CONFIG) config: Config) {
    const pool = new pg.Pool({ connectionString: config.DATABASE_URL, max: 20 });
    super(pool);
    this.pool = pool;
    pool.on('error', () => undefined); // connexion au repos coupée : le pool en rouvre une
  }
  async tx<T>(f: (t: Tx) => Promise<T>): Promise<T> {
    const c = await this.pool.connect();
    const t = new Tx(c);
    let r: T;
    try {
      await c.query('begin');
      r = await f(t);
      await c.query('commit');
    } catch (e) {
      await c.query('rollback').catch(() => undefined);
      throw e;
    } finally {
      c.release();
    }
    for (const s of t.suites) s();
    return r;
  }
  async onModuleDestroy() { await this.pool.end(); }
}

/** Nom de la contrainte d'unicité violée, sinon undefined. */
export const doublon = (e: unknown): string | undefined =>
  (e as pg.DatabaseError)?.code === '23505' ? (e as pg.DatabaseError).constraint : undefined;

export interface Point { lat: number; lon: number }
/** Fragments SQL pour écrire et lire un point. `$i` = longitude, `$i+1` = latitude. */
export const pointSql = (i: number) => `st_setsrid(st_makepoint($${i}, $${i + 1}), 4326)::geography`;
export const lirePoint = (col: string, nom: string) =>
  `case when ${col} is null then null else json_build_object('lat', st_y(${col}::geometry), 'lon', st_x(${col}::geometry)) end as ${nom}`;
