const base=process.env.STUDIO_URL || 'http://127.0.0.1:3000';
const key=process.env.STUDIO_HEALTH_API_KEY;
if (!key) throw new Error('Set STUDIO_HEALTH_API_KEY to a read-scoped key.');
try {
  const res=await fetch(new URL('/api/health',base),{headers:{Authorization:'Bearer '+key},signal:AbortSignal.timeout(15000)});
  const status=await res.json();
  if (!res.ok || !status.databaseConnected) throw new Error('Health check failed (HTTP '+res.status+').');
  console.log('Database connected:',status.database);
} catch (error) { console.error(error.message); process.exitCode=1; }
