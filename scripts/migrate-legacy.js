import {existsSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {neon} from '@neondatabase/serverless';
import {createRepository} from '../repository.js';
import {userId} from '../auth.js';

const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
if (existsSync(path.join(root,'.env'))) process.loadEnvFile(path.join(root,'.env'));
const args=process.argv.slice(2), apply=args.includes('--apply');
const backupIndex=args.indexOf('--backup'), backup=backupIndex>=0 ? args[backupIndex+1] : null;
if (!process.env.DATABASE_URL || !process.env.STUDIO_ADMIN_EMAIL)
  throw new Error('Set DATABASE_URL and STUDIO_ADMIN_EMAIL securely before running.');
if (apply && !backup) throw new Error('--apply requires --backup <new private file path>.');
if (apply) {
  const relative=path.relative(root,path.resolve(backup));
  if (!relative.startsWith('..'+path.sep) && relative!=='..' && !path.isAbsolute(relative))
    throw new Error('Keep the backup outside the repository.');
}
const sql=neon(process.env.DATABASE_URL);
const exists=(await sql.query("select to_regclass('experiment_studio_collections') as name"))[0].name;
const rows=exists ? await sql.query("select name,records from experiment_studio_collections where name in ('projects','experiments','comparisons')") : [];
const snapshot={exportedAt:new Date().toISOString(),collections:Object.fromEntries(rows.map(r=>[r.name,r.records]))};
for (const name of ['projects','experiments','comparisons']) {
  snapshot.collections[name] ||= [];
  if (!Array.isArray(snapshot.collections[name])) throw new Error('Unexpected legacy collection format.');
}
console.log('Legacy record counts:',Object.fromEntries(Object.entries(snapshot.collections).map(([k,v])=>[k,v.length])));
if (!apply) { console.log('Dry run only. No records changed.'); process.exit(0); }
// Refuse to overwrite a backup. Keep this private and outside the repository.
writeFileSync(path.resolve(backup),JSON.stringify(snapshot,null,2),{flag:'wx',mode:0o600});
const owner=userId(process.env.STUDIO_ADMIN_EMAIL);
const repo=createRepository({allowLegacy:true});
await repo.health();
const projects=new Set(snapshot.collections.projects.map(p=>p.id));
let imported=0,skipped=0;
for (const type of ['projects','experiments','comparisons']) {
  for (const original of snapshot.collections[type]) {
    if (!original.id) throw new Error('Legacy record without an ID; review the backup.');
    if (await repo.get(type,owner,original.id)) { skipped++; continue; }
    const record={...original};
    if (type==='experiments' && record.projectId && !projects.has(record.projectId)) record.projectId=null;
    await repo.put(type,owner,record); imported++;
  }
}
for (const type of ['projects','experiments','comparisons'])
  for (const record of snapshot.collections[type])
    if (!await repo.get(type,owner,record.id)) throw new Error('Verification failed. Legacy data remains intact.');
await sql.query("insert into studio_migrations(name) values('legacy-import-v1') on conflict do nothing");
console.log({imported,skipped,verified:true});
console.log('Legacy tables were retained. Keep the backup private and deploy the new version during the maintenance window.');
