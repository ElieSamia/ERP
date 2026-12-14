import { promises as fs } from 'fs';
import path from 'path';
import { put, del, get } from '@vercel/blob';
import { HttpError } from './api';
import { storageReady, storeOpts } from './attachments';

/**
 * Private file storage for visa documents: the Vercel Blob store in production. For local testing only, setting
 * LOCAL_FILES_DIR keeps files in that folder instead. Paths never leave the server.
 */
const local = () => (!storageReady() && process.env.LOCAL_FILES_DIR ? process.env.LOCAL_FILES_DIR : null);
export const filesReady = () => storageReady() || !!local();
const NOT_READY = 'File storage isn’t connected yet. In Vercel, open Storage, create a private Blob store and connect it to this project.';

export async function putFile(key: string, file: File): Promise<string> {
  const dir = local();
  if (dir) {
    const name = `${key}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const full = path.join(dir, name);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, Buffer.from(await file.arrayBuffer()));
    return `local:${name}`;
  }
  if (!storageReady()) throw new HttpError(503, NOT_READY);
  const blob = await put(key, file, { access: 'private', addRandomSuffix: true, contentType: file.type, ...storeOpts() });
  return blob.pathname;
}
export async function delFiles(paths: string[]) {
  const dir = process.env.LOCAL_FILES_DIR;
  const loc = paths.filter((p) => p.startsWith('local:')), blob = paths.filter((p) => !p.startsWith('local:'));
  if (dir) for (const p of loc) await fs.rm(path.join(dir, p.slice(6)), { force: true }).catch(() => null);
  if (blob.length && storageReady()) await del(blob, storeOpts()).catch((e) => console.error('Could not delete files', e));
}
/** A stored file's bytes, e.g. to attach it to an email. */
export async function readStored(p: string): Promise<Buffer> {
  if (p.startsWith('local:')) {
    const dir = process.env.LOCAL_FILES_DIR;
    if (!dir) throw new HttpError(404, 'File not found.');
    return fs.readFile(path.join(dir, p.slice(6)));
  }
  const res = await get(p, { access: 'private', ...storeOpts() });
  if (!res || res.statusCode !== 200) throw new HttpError(404, 'File not found in storage.');
  return Buffer.from(await new Response(res.stream).arrayBuffer());
}
export async function fileResponse(p: string, name: string, type: string, download: boolean) {
  const headers = {
    'Content-Type': type, 'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(name)}`,
    'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
  };
  if (p.startsWith('local:')) {
    const dir = process.env.LOCAL_FILES_DIR;
    if (!dir) throw new HttpError(404, 'File not found.');
    const buf = await fs.readFile(path.join(dir, p.slice(6))).catch(() => { throw new HttpError(404, 'File not found in storage.'); });
    return new Response(new Uint8Array(buf), { headers });
  }
  const res = await get(p, { access: 'private', ...storeOpts() });
  if (!res || res.statusCode !== 200) throw new HttpError(404, 'File not found in storage.');
  return new Response(res.stream, { headers });
}
