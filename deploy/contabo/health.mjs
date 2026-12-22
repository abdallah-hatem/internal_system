// Mounted read-only into each app container: health.mjs <port> [path]. Any answer below 500 means the app is up.
const [port, path = '/'] = process.argv.slice(2);
const response = await fetch(`http://127.0.0.1:${port}${path}`, { redirect: 'manual', signal: AbortSignal.timeout(4000) });
process.exit(response.status < 500 ? 0 : 1);
