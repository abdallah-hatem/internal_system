// Development against the mock API: starts mock/server.ts on 3011 and the site on 3002 pointed at it.
import { spawn } from 'node:child_process';

const env = { ...process.env, NEXT_PUBLIC_API_URL: 'http://localhost:3011/api/v1' };
const kids = [
  spawn(process.execPath, ['mock/server.ts'], { stdio: 'inherit', env }),
  spawn('npx', ['next', 'dev', '-p', '3002'], { stdio: 'inherit', env }),
];
const stop = () => kids.forEach((k) => k.kill('SIGTERM'));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
