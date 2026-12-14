import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.js';

export async function saveImageFile(id, buffer, ext) {
  await fs.mkdir(config.uploadDir, { recursive: true });
  const fileName = `${id}${ext}`;
  await fs.writeFile(path.join(config.uploadDir, fileName), buffer);
  return fileName;
}

// Orijinal dosya hiç dönüştürülmeden, byte'ı byte'ına saklanır (görsel okumanın girdisi).
// Dönen yol upload klasörüne görelidir; veritabanında bu tutulur.
const ORIGINALS_DIR = 'originals';

export async function saveOriginalFile(id, buffer, ext) {
  await fs.mkdir(path.join(config.uploadDir, ORIGINALS_DIR), { recursive: true });
  const relativePath = path.posix.join(ORIGINALS_DIR, `${id}${ext}`);
  await fs.writeFile(path.join(config.uploadDir, relativePath), buffer);
  return relativePath;
}

export async function deleteImageFile(fileName) {
  await fs.rm(path.join(config.uploadDir, fileName), { force: true });
}

export function imageFilePath(fileName) {
  return path.join(config.uploadDir, fileName);
}
