import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.js';

export async function saveImageFile(id, buffer, ext) {
  await fs.mkdir(config.uploadDir, { recursive: true });
  const fileName = `${id}${ext}`;
  await fs.writeFile(path.join(config.uploadDir, fileName), buffer);
  return fileName;
}

export async function deleteImageFile(fileName) {
  await fs.rm(path.join(config.uploadDir, fileName), { force: true });
}

export function imageFilePath(fileName) {
  return path.join(config.uploadDir, fileName);
}
