import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import path from 'node:path';
import fs from 'node:fs/promises';
import os from 'node:os';
import https from 'node:https';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildApp } from '../src/app.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CLIENT_STATIC_DIR = path.resolve(__dirname, '../../client/static');

describe('Seam: LAN HTTPS Server, Root CA Route & Android PWA Manifest', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'retro-pi-hub-tls-'));
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('GET /cert/retro-pi-hub-ca.crt returns 404 when caCertPath is omitted or missing', async () => {
    const appWithoutCa = buildApp({ romsDir: tempDir });
    const res1 = await appWithoutCa.inject({
      method: 'GET',
      url: '/cert/retro-pi-hub-ca.crt'
    });
    expect(res1.statusCode).toBe(404);
    await appWithoutCa.close();

    const appMissingFile = buildApp({
      romsDir: tempDir,
      caCertPath: path.join(tempDir, 'nonexistent-ca.crt')
    });
    const res2 = await appMissingFile.inject({
      method: 'GET',
      url: '/cert/retro-pi-hub-ca.crt'
    });
    expect(res2.statusCode).toBe(404);
    await appMissingFile.close();
  });

  it('GET /cert/retro-pi-hub-ca.crt returns 200 with x509 headers and exact PEM content', async () => {
    const caPath = path.join(tempDir, 'retro-pi-hub-ca.crt');
    const fakePem = '-----BEGIN CERTIFICATE-----\nTESTCAPEM\n-----END CERTIFICATE-----\n';
    await fs.writeFile(caPath, fakePem, 'utf8');

    const app = buildApp({
      romsDir: tempDir,
      caCertPath: caPath
    });

    const response = await app.inject({
      method: 'GET',
      url: '/cert/retro-pi-hub-ca.crt'
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toContain('application/x-x509-ca-cert');
    expect(response.headers['content-disposition']).toBe('attachment; filename="retro-pi-hub-ca.crt"');
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body).toBe(fakePem);

    await app.close();
  });

  it('buildApp with https options serves API routes over TLS', async () => {
    const keyPath = path.join(tempDir, 'test.key');
    const certPath = path.join(tempDir, 'test.crt');

    execFileSync('openssl', [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-keyout',
      keyPath,
      '-out',
      certPath,
      '-days',
      '1',
      '-subj',
      '/CN=127.0.0.1'
    ], { stdio: 'ignore' });

    const [key, cert] = await Promise.all([
      fs.readFile(keyPath),
      fs.readFile(certPath)
    ]);

    const app = buildApp({
      romsDir: tempDir,
      https: { key, cert }
    });

    const address = await app.listen({ port: 0, host: '127.0.0.1' });
    expect(address.startsWith('https://')).toBe(true);

    const statusRes = await new Promise<{ statusCode: number; body: string }>((resolve, reject) => {
      const req = https.get(
        `${address}/api/saves/tv_lock_status`,
        { rejectUnauthorized: false },
        (res) => {
          let data = '';
          res.on('data', (chunk) => {
            data += chunk;
          });
          res.on('end', () => {
            resolve({ statusCode: res.statusCode || 0, body: data });
          });
        }
      );
      req.on('error', reject);
    });

    expect(statusRes.statusCode).toBe(200);
    expect(JSON.parse(statusRes.body)).toEqual({ active: false });

    await app.close();
  });

  it('PWA manifest declares 192x192 and 512x512 PNG icons backed by valid PNG files', async () => {
    const manifestRaw = await fs.readFile(path.join(CLIENT_STATIC_DIR, 'manifest.json'), 'utf8');
    const manifest = JSON.parse(manifestRaw) as {
      display: string;
      start_url: string;
      icons: Array<{ src: string; sizes: string; type: string; purpose?: string }>;
    };

    expect(manifest.display).toBe('standalone');
    expect(manifest.start_url).toBe('/');

    const png192 = manifest.icons.find((i) => i.type === 'image/png' && i.sizes === '192x192');
    const png512 = manifest.icons.find((i) => i.type === 'image/png' && i.sizes === '512x512');
    expect(png192).toBeDefined();
    expect(png512).toBeDefined();

    for (const icon of manifest.icons.filter((i) => i.type === 'image/png')) {
      const rel = icon.src.replace(/^\//, '');
      const buf = await fs.readFile(path.join(CLIENT_STATIC_DIR, rel));
      // PNG magic bytes: 89 50 4E 47
      expect(buf.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))).toBe(true);
    }
  });
});
