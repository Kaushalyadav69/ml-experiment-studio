import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

const types = new Set(['projects','experiments','comparisons']);
const schema = readFileSync(new URL('./db/schema.sql', import.meta.url), 'utf8')
  .split(';').map(s => s.trim()).filter(Boolean);
const failure = (message, status) => Object.assign(new Error(message), {status});

// Every operation is scoped to an owner. PostgreSQL stores each record separately.
export function createRepository({env = process.env, directory = path.resolve('data'), neonFactory, allowLegacy = false} = {}) {
  const hosted = Boolean(env.VERCEL || env.NODE_ENV === 'production');
  const url = env.DATABASE_URL;
  if (hosted && !url) {
    const unavailable = async () => { throw failure('A database connection is required for this environment.',503); };
    return {list:unavailable,get:unavailable,put:unavailable,remove:unavailable,identity:unavailable,health:unavailable};
  }
  let client;
  async function database() {
    if (!client) client = (async () => {
      const factory = neonFactory || (await import('@neondatabase/serverless')).neon;
      const sql = factory(url);
      await sql.transaction([
        sql.query('select pg_advisory_xact_lock(719424061)'),
        ...schema.map(statement => sql.query(statement)),
        sql.query('delete from studio_rate_limits where window_start < extract(epoch from now())::bigint - 86400')
      ]);
      if (!allowLegacy) {
        const legacy = (await sql.query("select to_regclass('experiment_studio_collections') as name"))[0]?.name;
        if (legacy) {
          const pending = await sql.query(`select 1 from experiment_studio_collections
            where name in ('projects','experiments','comparisons') and jsonb_array_length(records)>0
            and not exists(select 1 from studio_migrations where name='legacy-import-v1') limit 1`);
          if (pending.length) throw failure('Legacy data must be migrated before using this workspace.',503);
        }
      }
      return sql;
    })().catch(error => { client = undefined; throw error; });
    return client;
  }
  async function queryWork(fn) {
    try { return await fn(await database()); }
    catch (error) {
      if (error.status) throw error;
      throw failure('PostgreSQL storage is unavailable.', 503);
    }
  }
  const localFile = path.join(directory, 'workspace-v2.json');
  if (!url) mkdirSync(directory, {recursive:true});
  function local() {
    return existsSync(localFile) ? JSON.parse(readFileSync(localFile, 'utf8')) :
      {projects:[], experiments:[], comparisons:[], users:[], keys:[], limits:{}};
  }
  function save(state) {
    const temp = localFile + '.' + randomUUID() + '.tmp';
    writeFileSync(temp, JSON.stringify(state), {mode:0o600});
    renameSync(temp, localFile);
  }
  function check(type) { if (!types.has(type)) throw failure('Unknown record type.', 400); }
  const experimentSelect = `select e.id,e.project_id,e.data,e.revision,
    coalesce((select jsonb_object_agg(m.name,m.value) from studio_metrics m
      where m.owner_id=e.owner_id and m.experiment_id=e.id),'{}'::jsonb) as metrics,
    coalesce((select r.data->>'report' from studio_reports r where r.owner_id=e.owner_id
      and r.experiment_id=e.id and r.kind='experiment'),'') as report
    from studio_experiments e`;
  function decode(type, row) {
    if (!row) return null;
    if (type === 'experiments') return {...row.data,id:row.id,projectId:row.project_id,
      metrics:row.metrics || {},report:row.report || '',version:row.revision};
    return {...row.data,id:row.id,version:row.revision};
  }
  async function list(type, owner) {
    check(type);
    if (!url) return local()[type].filter(r => r.owner === owner).map(({owner:_,...r}) => r);
    return queryWork(async sql => {
      const statement = type === 'experiments' ? experimentSelect + ' where e.owner_id=$1' :
        type === 'projects' ? 'select id,data,revision from studio_projects where owner_id=$1' :
        "select id,data, '' as revision from studio_reports where owner_id=$1 and kind='comparison'";
      const rows = await sql.query(statement,[owner]);
      return rows.map(row => decode(type,row)).sort((a,b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    });
  }
  async function get(type, owner, id) {
    check(type);
    if (!url) return (await list(type,owner)).find(r => r.id === id) || null;
    return queryWork(async sql => {
      const statement = type === 'experiments' ? experimentSelect + ' where e.owner_id=$1 and e.id=$2' :
        type === 'projects' ? 'select id,data,revision from studio_projects where owner_id=$1 and id=$2' :
        "select id,data,'' as revision from studio_reports where owner_id=$1 and id=$2 and kind='comparison'";
      return decode(type,(await sql.query(statement,[owner,id]))[0]);
    });
  }
  async function put(type, owner, record, expectedVersion = null) {
    check(type);
    const version = randomUUID();
    if (!url) {
      const state = local(), index = state[type].findIndex(r => r.id === record.id && r.owner === owner);
      if ((expectedVersion === null && index !== -1) || (expectedVersion !== null &&
        (index === -1 || state[type][index].version !== expectedVersion))) throw failure('Record changed. Reload and try again.',409);
      const item = {...record,owner,version};
      if (index === -1) state[type].unshift(item); else state[type][index] = item;
      save(state); const {owner:_,...result} = item; return result;
    }
    return queryWork(async sql => {
      const {id,version:ignored,projectId,metrics,report,...data} = record;
      // Comparison snapshots retain their report text inside the report record.
      if (type === 'comparisons') {
        const payload = JSON.stringify({...record,version});
        if (expectedVersion !== null) throw failure('Comparison snapshots are immutable.',409);
        await sql.query("insert into studio_reports(id,owner_id,kind,data) values($1,$2,'comparison',$3::jsonb)",[id,owner,payload]);
      } else if (type === 'projects') {
        const rows = expectedVersion === null ?
          await sql.query('insert into studio_projects(id,owner_id,data,revision) values($1,$2,$3::jsonb,$4) returning id',
            [id,owner,JSON.stringify(data),version]) :
          await sql.query('update studio_projects set data=$3::jsonb,revision=$4 where id=$1 and owner_id=$2 and revision=$5 returning id',
            [id,owner,JSON.stringify(data),version,expectedVersion]);
        if (!rows.length) throw failure('Record changed. Reload and try again.',409);
      } else {
        const mutation = expectedVersion === null ?
          sql.query('insert into studio_experiments(id,owner_id,project_id,data,revision) values($1,$2,$3,$4::jsonb,$5) returning id',
            [id,owner,projectId || null,JSON.stringify(data),version]) :
          sql.query('update studio_experiments set project_id=$3,data=$4::jsonb,revision=$5 where id=$1 and owner_id=$2 and revision=$6 returning id',
            [id,owner,projectId || null,JSON.stringify(data),version,expectedVersion]);
        const gate = 'exists(select 1 from studio_experiments where id=$1 and owner_id=$2 and revision=$3)';
        const results = await sql.transaction([
          mutation,
          sql.query('delete from studio_metrics where experiment_id=$1 and owner_id=$2 and ' + gate,[id,owner,version]),
          sql.query('insert into studio_metrics(owner_id,experiment_id,name,value) select $2,$1,key,value::double precision from jsonb_each_text($4::jsonb) where ' + gate,
            [id,owner,version,JSON.stringify(metrics || {})]),
          sql.query('delete from studio_reports where experiment_id=$1 and owner_id=$2 and kind=\'experiment\' and ' + gate,[id,owner,version]),
          sql.query("insert into studio_reports(id,owner_id,kind,experiment_id,data) select $4,$2,'experiment',$1,$5::jsonb where " + gate + ' and $6::boolean',
            [id,owner,version,'experiment:'+id,JSON.stringify({report:report || ''}),Boolean(report)])
        ]);
        if (!results[0].length) throw failure('Record changed. Reload and try again.',409);
      }
      return {...record,version};
    });
  }
  async function remove(type, owner, id) {
    check(type);
    if (!url) {
      const state = local(), index = state[type].findIndex(r => r.id === id && r.owner === owner);
      if (index < 0) return false;
      if (type === 'projects' && state.experiments.some(r => r.owner === owner && r.projectId === id))
        throw failure('Move or delete the project experiments first.',409);
      state[type].splice(index,1); save(state); return true;
    }
    return queryWork(async sql => {
      const table = type === 'projects' ? 'studio_projects' : type === 'experiments' ? 'studio_experiments' : 'studio_reports';
      if (type === 'projects' && (await sql.query('select 1 from studio_experiments where owner_id=$1 and project_id=$2 limit 1',[owner,id])).length)
        throw failure('Move or delete the project experiments first.',409);
      const rows = await sql.query('delete from '+table+' where owner_id=$1 and id=$2'+
        (type === 'comparisons' ? " and kind='comparison'" : '')+' returning id',[owner,id]);
      return Boolean(rows.length);
    });
  }
  async function identity(action, data = {}) {
    if (!url) {
      const state = local();
      if (action === 'user') return state.users.find(u => u.email === data.email) || null;
      if (action === 'addUser') { if (state.users.some(u => u.email === data.email)) throw failure('Email already exists.',409); state.users.push(data); }
      if (action === 'updatePassword') { const u = state.users.find(u => u.email === data.email); if (!u) return false; u.passwordHash = data.passwordHash; }
      if (action === 'key') return state.keys.find(k => k.keyHash === data.keyHash && !k.revokedAt) || null;
      if (action === 'addKey') state.keys.push(data);
      if (action === 'keys') return state.keys.filter(k => k.owner === data.owner).map(({keyHash,...k}) => k);
      if (action === 'revoke') { const key = state.keys.find(k => k.owner === data.owner && k.id === data.id && !k.revokedAt); if (!key) return false; key.revokedAt = new Date().toISOString(); }
      if (action === 'rate') {
        const previous = state.limits[data.bucket];
        const hits = previous?.start === data.start ? previous.hits + 1 : 1;
        state.limits[data.bucket] = {start:data.start,hits}; save(state); return hits;
      }
      save(state); return true;
    }
    return queryWork(async sql => {
      const q = (statement,values) => sql.query(statement,values);
      if (action === 'user') { const r = (await q('select id,email,password_hash,role from studio_users where email=$1',[data.email]))[0]; return r ? {id:r.id,email:r.email,passwordHash:r.password_hash,role:r.role} : null; }
      if (action === 'addUser') { const r = await q("insert into studio_users(id,email,password_hash,role) values($1,$2,$3,$4) on conflict(email) do nothing returning id",[data.id,data.email,data.passwordHash,data.role]); if (!r.length) throw failure('Email already exists.',409); return true; }
      if (action === 'updatePassword') return Boolean((await q('update studio_users set password_hash=$2 where email=$1 returning id',[data.email,data.passwordHash])).length);
      if (action === 'key') { const r = (await q('select id,owner_id,label,scopes from studio_api_keys where key_hash=$1 and revoked_at is null',[data.keyHash]))[0]; return r ? {id:r.id,owner:r.owner_id,label:r.label,scopes:r.scopes} : null; }
      if (action === 'addKey') { await q('insert into studio_api_keys(id,owner_id,label,key_hash,scopes) values($1,$2,$3,$4,$5::jsonb)',[data.id,data.owner,data.label,data.keyHash,JSON.stringify(data.scopes)]); return true; }
      if (action === 'keys') return q('select id,label,scopes,created_at as "createdAt",revoked_at as "revokedAt" from studio_api_keys where owner_id=$1 order by created_at desc',[data.owner]);
      if (action === 'revoke') return Boolean((await q('update studio_api_keys set revoked_at=now() where owner_id=$1 and id=$2 and revoked_at is null returning id',[data.owner,data.id])).length);
      if (action === 'rate') return Number((await q(`insert into studio_rate_limits(bucket,window_start,hits) values($1,$2,1)
        on conflict(bucket) do update set hits=case when studio_rate_limits.window_start=excluded.window_start then studio_rate_limits.hits+1 else 1 end,
        window_start=excluded.window_start returning hits`,[data.bucket,data.start]))[0].hits);
      throw failure('Unknown identity operation.',400);
    });
  }
  async function health() {
    if (!url) return {connected:true,mode:'local'};
    return queryWork(async sql => { await sql.query('select 1'); return {connected:true,mode:'postgresql'}; });
  }
  return {list,get,put,remove,identity,health};
}
