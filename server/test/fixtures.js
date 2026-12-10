import sharp from 'sharp';

// Rastgele gürültü: ortalama parlaklık ~127 ve çok yüksek netlik verir (iyi fotoğraf yerine geçer).
function noise(width, height, scale = 1) {
  const pixels = Buffer.alloc(width * height);
  for (let i = 0; i < pixels.length; i++) pixels[i] = Math.floor(Math.random() * 256 * scale);
  return sharp(pixels, { raw: { width, height, channels: 1 } });
}

function flat(width, height, value) {
  return sharp({ create: { width, height, channels: 3, background: { r: value, g: value, b: value } } });
}

export const makeImage = {
  goodJpeg: (w = 800, h = 600) => noise(w, h).jpeg({ quality: 90 }).toBuffer(),
  goodPng: (w = 800, h = 600) => noise(w, h).png().toBuffer(),
  darkJpeg: () => noise(800, 600, 0.15).jpeg().toBuffer(),
  brightJpeg: () => flat(800, 600, 250).jpeg().toBuffer(),
  blurryJpeg: () => flat(800, 600, 128).jpeg().toBuffer(),
  smallJpeg: () => noise(400, 300).jpeg().toBuffer(),
};
