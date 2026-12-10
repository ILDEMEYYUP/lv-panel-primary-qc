import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import sharp from 'sharp';
import { convertToWebp } from '../src/services/imageConverter.js';
import { makeImage } from './fixtures.js';

describe('convertToWebp', () => {
  it('converts JPEG and PNG input to WebP', async () => {
    for (const input of [await makeImage.goodJpeg(), await makeImage.goodPng()]) {
      const out = await convertToWebp(input);
      assert.equal(out.mimeType, 'image/webp');
      assert.equal(out.ext, '.webp');
      assert.equal(out.buffer.subarray(0, 4).toString(), 'RIFF');
      assert.equal(out.buffer.subarray(8, 12).toString(), 'WEBP');
      assert.equal((await sharp(out.buffer).metadata()).format, 'webp');
    }
  });

  it('downscales the long side to the limit and does not upscale small images', async () => {
    const large = await convertToWebp(await makeImage.goodJpeg(3000, 1500));
    assert.equal(large.width, 2560);
    assert.equal(large.height, 1280);

    const small = await convertToWebp(await makeImage.goodJpeg(800, 600));
    assert.equal(small.width, 800);
  });

  it('applies EXIF orientation and strips metadata from the output', async () => {
    // orientation 6 = 90° döndürülmüş: 800x600 olarak saklanan fotoğraf 600x800 görünmeli
    const rotated = await sharp(await makeImage.goodJpeg(800, 600)).withMetadata({ orientation: 6 }).jpeg().toBuffer();
    const out = await convertToWebp(rotated);
    assert.equal(out.width, 600);
    assert.equal(out.height, 800);
    const meta = await sharp(out.buffer).metadata();
    assert.equal(meta.exif, undefined);
    assert.equal(meta.orientation, undefined);
  });
});
