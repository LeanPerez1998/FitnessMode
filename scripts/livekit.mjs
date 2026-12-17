// Servidor de video para desarrollo y pruebas. `pnpm livekit` lo descarga a .tools/ y comprueba su huella.
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const VERSION = '1.14.1';
const FILES = {
  'win32-x64': ['windows_amd64.zip', 'e97e314cde8907ed0a99aebca43f569f9e1ddb0a04e995c37bd04c4acf202734'],
  'linux-x64': ['linux_amd64.tar.gz', '29343c0fec9fd0ef87e68fd339eb7aae4b8c9c22217db7b5695bb0290f91eb54'],
};
const dir = resolve(import.meta.dirname, '../.tools/livekit');
const bin = resolve(dir, process.platform === 'win32' ? 'livekit-server.exe' : 'livekit-server');
/** Claves públicas, solo para la máquina local. */
export const LOCAL = { LIVEKIT_API_KEY: 'devkey', LIVEKIT_API_SECRET: 'clave-local-solo-para-desarrollo-123' };
export const installed = () => existsSync(bin);

async function download() {
  const file = FILES[`${process.platform}-${process.arch}`];
  if (!file) throw new Error('No hay un LiveKit preparado para este sistema. Instalalo desde https://github.com/livekit/livekit');
  const name = `livekit_${VERSION}_${file[0]}`;
  const res = await fetch(`https://github.com/livekit/livekit/releases/download/v${VERSION}/${name}`);
  if (!res.ok) throw new Error(`No se pudo descargar LiveKit (${res.status}).`);
  const data = Buffer.from(await res.arrayBuffer());
  if (createHash('sha256').update(data).digest('hex') !== file[1]) throw new Error('La huella de LiveKit no coincide: no lo uso.');
  mkdirSync(dir, { recursive: true });
  writeFileSync(resolve(dir, name), data);
  // El tar de Windows también abre zip; el de Git Bash no, por eso la ruta completa.
  const tar = process.platform === 'win32' ? `${process.env.SystemRoot}\\System32\\tar.exe` : 'tar';
  execFileSync(tar, ['-xf', name], { cwd: dir });
}

/** Arranca el servidor y espera a que responda. Devuelve la dirección y cómo apagarlo. */
export async function startLivekit(port = 7880) {
  const config = { port, bind_addresses: ['127.0.0.1'], rtc: { tcp_port: port + 1, udp_port: port + 2, use_external_ip: false, node_ip: '127.0.0.1', enable_loopback_candidate: true }, keys: { [LOCAL.LIVEKIT_API_KEY]: LOCAL.LIVEKIT_API_SECRET }, token_revocation: { enabled: true }, logging: { level: 'error' } };
  const child = spawn(bin, ['--config-body', JSON.stringify(config)], { stdio: ['ignore', 'ignore', 'inherit'] });
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw new Error('LiveKit no arrancó.');
    if (await fetch(`http://127.0.0.1:${port}`).then((r) => r.ok, () => false)) return { url: `ws://127.0.0.1:${port}`, child, stop: () => child.kill() };
    await new Promise((r) => setTimeout(r, 100));
  }
  child.kill();
  throw new Error('LiveKit no respondió.');
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!installed()) await download();
  console.log(execFileSync(bin, ['--version']).toString().trim());
}
