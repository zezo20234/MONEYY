import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import 'dotenv/config';

const root = resolve(process.cwd());
const host = '127.0.0.1';
const port = 8765;
const contentTypes = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.mp3': 'audio/mpeg',
    '.webmanifest': 'application/manifest+json'
};

const server = createServer(async (request, response) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
        response.writeHead(405, { Allow: 'GET, HEAD' }).end('Method not allowed');
        return;
    }

    try {
        const url = new URL(request.url || '/', `http://${host}:${port}`);
        if (url.pathname === '/api/firebase-config') {
            const config = {
                apiKey: process.env.FIREBASE_API_KEY,
                authDomain: process.env.FIREBASE_AUTH_DOMAIN,
                databaseURL: process.env.FIREBASE_DATABASE_URL,
                projectId: process.env.FIREBASE_PROJECT_ID,
                storageBucket: process.env.FIREBASE_STORAGE_BUCKET,
                messagingSenderId: process.env.FIREBASE_MESSAGING_SENDER_ID,
                appId: process.env.FIREBASE_APP_ID,
                measurementId: process.env.FIREBASE_MEASUREMENT_ID
            };
            if (Object.entries(config).some(([key, value]) => key !== 'measurementId' && !value)) {
                response.writeHead(503, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: 'Firebase web configuration is not set in the local .env file.' }));
                return;
            }
            response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(config));
            return;
        }
        const pathname = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
        const file = resolve(root, `.${pathname}`);
        if (file !== root && !file.startsWith(root + sep)) {
            response.writeHead(403).end('Forbidden');
            return;
        }
        const content = await readFile(file);
        response.writeHead(200, {
            'Content-Type': contentTypes[extname(file).toLowerCase()] || 'application/octet-stream',
            'X-Content-Type-Options': 'nosniff',
            'Cache-Control': 'no-cache'
        });
        response.end(request.method === 'HEAD' ? undefined : content);
    } catch (error) {
        response.writeHead(error.code === 'ENOENT' ? 404 : 500).end('File not found');
    }
});

server.on('error', (error) => {
    if (error.code === 'EADDRINUSE') {
        console.log(`A server is already using http://${host}:${port}/`);
        return;
    }
    console.error('Local server failed:', error.message);
    process.exitCode = 1;
});

server.listen(port, host, () => {
    console.log(`Money app available at http://${host}:${port}/`);
});
