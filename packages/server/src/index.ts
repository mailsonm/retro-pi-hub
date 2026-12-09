import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import { buildApp } from './app.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = parseInt(process.env.PORT || '3000', 10);
const HTTPS_PORT = parseInt(process.env.HTTPS_PORT || '3443', 10);
const HOST = process.env.HOST || '0.0.0.0';

// Default paths for Raspberry Pi / RetroPie
const HOME = os.homedir();
const ROMS_DIR = process.env.ROMS_DIR || path.join(HOME, 'RetroPie', 'roms');
const SAVES_DIR = process.env.SAVES_DIR || ROMS_DIR;
const TV_LOCK_FILE = process.env.TV_LOCK_FILE || '/dev/shm/retroarch_active.json';
const EMULATORJS_DIR = process.env.EMULATORJS_DIR || path.resolve(__dirname, '../../../public/emulatorjs');
const CLIENT_DIST_DIR = process.env.CLIENT_DIST_DIR || path.resolve(__dirname, '../../client/dist');
const DEFAULT_CERTS_DIR = path.join(HOME, '.retro-pi-hub', 'certs');
const TLS_CERT_PATH = process.env.TLS_CERT_PATH || path.join(DEFAULT_CERTS_DIR, 'server.crt');
const TLS_KEY_PATH = process.env.TLS_KEY_PATH || path.join(DEFAULT_CERTS_DIR, 'server.key');
const CA_CERT_PATH = process.env.CA_CERT_PATH || path.join(DEFAULT_CERTS_DIR, 'retro-pi-hub-ca.crt');

function getLocalIpv4Addresses(): string[] {
  const interfaces = os.networkInterfaces();
  const localIps: string[] = [];

  for (const netInterface of Object.values(interfaces)) {
    if (!netInterface) continue;
    for (const iface of netInterface) {
      if (iface.family === 'IPv4' && !iface.internal) {
        localIps.push(iface.address);
      }
    }
  }

  return localIps;
}

async function main() {
  const baseOptions = {
    romsDir: ROMS_DIR,
    savesDir: SAVES_DIR,
    tvLockFilePath: TV_LOCK_FILE,
    emulatorJsDir: EMULATORJS_DIR,
    clientDistDir: CLIENT_DIST_DIR,
    checkPidLiveness: true,
    cacheTtlMs: 30000,
    caCertPath: CA_CERT_PATH
  };

  const httpApp = buildApp(baseOptions);
  let httpsApp: FastifyInstance | null = null;

  try {
    await httpApp.listen({ port: PORT, host: HOST });

    if (fs.existsSync(TLS_CERT_PATH) && fs.existsSync(TLS_KEY_PATH)) {
      try {
        const key = fs.readFileSync(TLS_KEY_PATH);
        const cert = fs.readFileSync(TLS_CERT_PATH);
        httpsApp = buildApp({
          ...baseOptions,
          https: { key, cert }
        });
        await httpsApp.listen({ port: HTTPS_PORT, host: HOST });
      } catch (tlsErr) {
        console.warn(`Warning: Failed to start HTTPS listener on port ${HTTPS_PORT}:`, tlsErr);
        if (httpsApp) {
          await httpsApp.close().catch(() => {});
          httpsApp = null;
        }
      }
    }

    const localIps = getLocalIpv4Addresses();
    const httpsPortSuffix = HTTPS_PORT === 443 ? '' : `:${HTTPS_PORT}`;

    console.log('='.repeat(55));
    console.log('🎮  RETRO-PI HUB DAEMON STARTED  🎮');
    console.log('='.repeat(55));
    console.log(`📡 Local HTTP:    http://localhost:${PORT}`);
    if (httpsApp) {
      console.log(`🔒 Local HTTPS:   https://localhost${httpsPortSuffix}`);
    }
    for (const ip of localIps) {
      console.log(`📱 Mobile HTTP:   http://${ip}:${PORT}`);
      if (httpsApp) {
        console.log(`📲 Mobile PWA:    https://${ip}${httpsPortSuffix}`);
        if (fs.existsSync(CA_CERT_PATH)) {
          console.log(`🪪 Root CA Cert:  http://${ip}:${PORT}/cert/retro-pi-hub-ca.crt`);
        }
      }
    }
    console.log(`📁 ROMs Folder:   ${ROMS_DIR}`);
    console.log(`💾 Saves Folder:  ${SAVES_DIR}`);
    console.log(`🔒 TV Lock File:  ${TV_LOCK_FILE}`);
    console.log('='.repeat(55));
    console.log('Ready for web players and TV sessions.\n');

    // Graceful shutdown
    const shutdown = async (signal: string) => {
      console.log(`\nReceived ${signal}, shutting down gracefully...`);
      const forceExitTimer = setTimeout(() => {
        console.warn('Shutdown timed out after 3s, forcing exit...');
        process.exit(0);
      }, 3000);
      forceExitTimer.unref();

      try {
        await Promise.all([
          httpApp.close(),
          httpsApp ? httpsApp.close() : Promise.resolve()
        ]);
      } catch (err) {
        console.error('Error closing application:', err);
      }
      process.exit(0);
    };

    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGTERM', () => shutdown('SIGTERM'));
  } catch (err) {
    console.error('Fatal error starting Retro-Pi Hub:', err);
    process.exit(1);
  }
}

main();
