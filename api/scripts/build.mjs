import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
const manifest = JSON.parse(await readFile('.openai/hosting.json', 'utf8'));
if (!manifest.project_id || manifest.d1 !== 'DB') throw new Error('Configuração de hospedagem incompleta.');
await mkdir('dist/server', { recursive: true });
await mkdir('dist/.openai', { recursive: true });
await copyFile('worker.js', 'dist/server/index.js');
await writeFile('dist/.openai/hosting.json', JSON.stringify(manifest, null, 2));
console.log('API e configuração prontas para publicação.');
