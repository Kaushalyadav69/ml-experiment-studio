import {existsSync,openSync,closeSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
if (existsSync(path.join(root,'.env'))) process.loadEnvFile(path.join(root,'.env'));
if (!process.env.DATABASE_URL || !process.argv[2]) throw new Error('Provide DATABASE_URL and a new private backup path.');
const target=path.resolve(process.argv[2]), relative=path.relative(root,target);
if (!relative.startsWith('..'+path.sep) && relative!=='..') throw new Error('Keep backups outside the repository.');
const url=new URL(process.env.DATABASE_URL);
const fd=openSync(target,'wx',0o600);
try {
  const result=spawnSync('pg_dump',['--format=custom','--no-password'],{stdio:['ignore',fd,'pipe'],env:{
    ...process.env,PGHOST:url.hostname,PGPORT:url.port || '5432',PGUSER:decodeURIComponent(url.username),
    PGPASSWORD:decodeURIComponent(url.password),PGDATABASE:decodeURIComponent(url.pathname.slice(1)),
    PGSSLMODE:url.searchParams.get('sslmode') || 'require'}});
  if (result.error || result.status!==0) throw new Error('pg_dump failed. The output may be incomplete; check pg_dump installation and connection settings.');
} finally { closeSync(fd); }
console.log('Private PostgreSQL backup created. Verify it with pg_restore --list before relying on it.');
