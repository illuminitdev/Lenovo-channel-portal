import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { env } from '../env';
import { badRequest } from '../lib/http';

export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export const MAX_CAMPAIGN_BYTES = 100 * 1024 * 1024;
const MAX_FILES = 20;

const BUCKET = process.env.NEON_BUCKET || 'uploads';
const useBucket = !!(process.env.AWS_ENDPOINT_URL_S3 && process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY);
const s3 = useBucket ? new S3Client({ forcePathStyle: true }) : null;

if (!useBucket) fs.mkdirSync(env.uploadDir, { recursive: true });

const safeKey = (storedAs: string) =>
  storedAs
    .replace(/\\/g, '/')
    .split('/')
    .filter((s) => s && s !== '.' && s !== '..')
    .join('/');

export const filePath = (storedAs: string) => path.join(env.uploadDir, safeKey(storedAs));

function makeKey(originalName: string, prefix = '') {
  const cleanPrefix = safeKey(prefix).replace(/[^a-zA-Z0-9/_-]/g, '');
  const id = crypto.randomUUID() + path.extname(originalName).slice(0, 12).replace(/[^.a-zA-Z0-9]/g, '');
  return cleanPrefix ? `${cleanPrefix}/${id}` : id;
}

async function putStored(storedAs: string, body: Buffer, mime: string) {
  if (s3) {
    await s3.send(new PutObjectCommand({ Bucket: BUCKET, Key: storedAs, Body: body, ContentType: mime }));
    return;
  }
  const dest = filePath(storedAs);
  await fs.promises.mkdir(path.dirname(dest), { recursive: true });
  await fs.promises.writeFile(dest, body);
}

export async function readStored(storedAs: string): Promise<Buffer> {
  if (s3) {
    try {
      const res = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: storedAs }));
      const bytes = await res.Body?.transformToByteArray();
      if (bytes) return Buffer.from(bytes);
    } catch {
      // Fall back to local disk for any legacy files uploaded before bucket migration.
    }
  }
  return fs.promises.readFile(filePath(storedAs));
}

export function removeStored(storedAs: string) {
  if (s3) {
    s3.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: storedAs })).catch(() => undefined);
  }
  fs.rm(filePath(storedAs), { force: true }, () => undefined);
}

export interface Saved {
  name: string;
  storedAs: string;
  size: number;
  mime: string;
}

/** Takes the "files" entries from a multipart form, checks limits and writes them to Neon Object Storage (or local disk). */
export async function saveUploads(form: FormData, prefix = ''): Promise<Saved[]> {
  const files = form.getAll('files').filter((f): f is File => typeof f !== 'string' && f.size > 0);
  if (!files.length) throw badRequest('Choose at least one file.');
  if (files.length > MAX_FILES) throw badRequest(`Upload at most ${MAX_FILES} files at once.`);
  if (files.some((f) => f.size > MAX_FILE_BYTES)) throw badRequest('Maximum 25 MB per file.');
  const saved: Saved[] = [];
  for (const f of files) {
    const storedAs = makeKey(f.name, prefix);
    const mime = f.type || 'application/octet-stream';
    await putStored(storedAs, Buffer.from(await f.arrayBuffer()), mime);
    saved.push({ name: f.name.slice(0, 200), storedAs, size: f.size, mime });
  }
  return saved;
}

/** Saves an optional single file from a multipart form field. */
export async function saveOptionalSingleUpload(form: FormData, field = 'file', prefix = ''): Promise<Saved | null> {
  const f = form.get(field);
  if (!f || typeof f === 'string' || f.size === 0) return null;
  if (f.size > MAX_FILE_BYTES) throw badRequest('Maximum 25 MB per file.');
  const storedAs = makeKey(f.name, prefix);
  const mime = f.type || 'application/octet-stream';
  await putStored(storedAs, Buffer.from(await f.arrayBuffer()), mime);
  return { name: f.name.slice(0, 200), storedAs, size: f.size, mime };
}
