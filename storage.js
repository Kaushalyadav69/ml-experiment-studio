import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync } from 'node:fs';
import path from 'node:path';

export function createStore(dataDir, env = process.env, dependencies = {}) {
  const neon = Boolean(env.DATABASE_URL);
  const supabase = Boolean(env.SUPABASE_URL && env.SUPABASE_SECRET_KEY);
  const remote = Boolean(env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN);
  const hosted = Boolean(env.VERCEL);
  if (!neon && !supabase && !remote && !hosted) mkdirSync(dataDir, {recursive:true});
  let neonClient;
  async function postgres() {
    if (!neonClient) neonClient = (async () => {
      const factory = dependencies.neonFactory || (await import('@neondatabase/serverless')).neon;
      const sql = factory(env.DATABASE_URL);
      await sql`create table if not exists experiment_studio_collections (
        name text primary key, records jsonb not null default '[]'::jsonb
      )`;
      return sql;
    })().catch(error => { neonClient = null; throw error; });
    return neonClient;
  }
  async function postgresRequest(operation) {
    try { return await operation(await postgres()); }
    catch {
      const error = new Error('PostgreSQL storage is unavailable.');
      error.status = 503;
      throw error;
    }
  }
  async function supabaseRequest(query, options = {}) {
    let upstreamStatus;
    try {
      const response = await fetch(env.SUPABASE_URL.replace(/\/$/,'') + '/rest/v1/experiment_studio_collections' + query, {
        ...options,
        headers:{apikey:env.SUPABASE_SECRET_KEY, 'Content-Type':'application/json', ...options.headers},
        signal:AbortSignal.timeout(10000)
      });
      if (!response.ok) { upstreamStatus = response.status; throw new Error(); }
      const body = await response.text();
      return body ? JSON.parse(body) : null;
    } catch {
      const error = new Error('Supabase storage is unavailable' + (upstreamStatus ? ' (HTTP ' + upstreamStatus + ')' : '') + '. Check the project connection and collection table.');
      error.status = 503;
      throw error;
    }
  }
  async function command(args) {
    try {
      const response = await fetch(env.UPSTASH_REDIS_REST_URL, {
        method:'POST',
        headers:{Authorization:'Bearer ' + env.UPSTASH_REDIS_REST_TOKEN, 'Content-Type':'application/json'},
        body:JSON.stringify(args), signal:AbortSignal.timeout(10000)
      });
      if (!response.ok) throw new Error();
      const result = await response.json();
      if (result.error) throw new Error();
      return result.result;
    } catch {
      const error = new Error('Hosted storage is unavailable. Check the storage configuration.');
      error.status = 503;
      throw error;
    }
  }
  function requireStorage() {
    if (hosted && !neon && !remote && !supabase) {
      const error = new Error('Hosted storage is not configured.');
      error.status = 503;
      throw error;
    }
  }
  return {
    async read(name) {
      requireStorage();
      if (neon) return postgresRequest(async sql => {
        const rows = await sql`select records from experiment_studio_collections where name = ${name}`;
        return rows[0]?.records || [];
      });
      if (supabase) {
        const rows = await supabaseRequest('?select=records&name=eq.' + encodeURIComponent(name));
        return rows?.[0]?.records || [];
      }
      if (remote) {
        const value = await command(['GET','experiment-studio:' + name]);
        return value ? JSON.parse(value) : [];
      }
      const file = path.join(dataDir, name + '.json');
      return existsSync(file) ? JSON.parse(readFileSync(file,'utf8')) : [];
    },
    async write(name, records) {
      requireStorage();
      if (neon) {
        await postgresRequest(sql => sql`insert into experiment_studio_collections (name, records)
          values (${name}, ${JSON.stringify(records)}::jsonb)
          on conflict (name) do update set records = excluded.records`);
        return;
      }
      if (supabase) {
        await supabaseRequest('?on_conflict=name', {method:'POST', headers:{Prefer:'resolution=merge-duplicates,return=minimal'},
          body:JSON.stringify({name,records})});
        return;
      }
      const value = JSON.stringify(records,null,2);
      if (remote) { await command(['SET','experiment-studio:' + name,value]); return; }
      const file = path.join(dataDir, name + '.json');
      writeFileSync(file + '.tmp',value);
      renameSync(file + '.tmp',file);
    },
    configured: !hosted || neon || remote || supabase
  };
}
