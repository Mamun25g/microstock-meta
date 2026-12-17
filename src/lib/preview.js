'use strict';
/* Large-file support (v0.5.7): originals may be 100+ MB. The renderer and
 * Gemini only ever receive a downscaled JPEG preview (max 1280px), made in
 * the main process with Electron nativeImage. Embed works on the file on
 * disk via ExifTool, so original size does not matter there. */
const MAX_PREVIEW_DIM = 1280;
const PREVIEW_JPEG_QUALITY = 85;

function fitDimensions(width, height, maxDim) {
  const max = maxDim || MAX_PREVIEW_DIM;
  const w = Math.max(1, Math.round(Number(width) || 0));
  const h = Math.max(1, Math.round(Number(height) || 0));
  const scale = Math.min(1, max / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)), scaled: scale < 1 };
}

/* nativeImage is injected (Electron in main, a fake in tests). */
function makePreviewJpeg(nativeImage, filePath) {
  const img = nativeImage.createFromPath(filePath);
  if (!img || (typeof img.isEmpty === 'function' && img.isEmpty())) return null;
  const size = img.getSize();
  const fit = fitDimensions(size.width, size.height);
  const out = fit.scaled ? img.resize({ width: fit.width, height: fit.height, quality: 'best' }) : img;
  const buf = out.toJPEG(PREVIEW_JPEG_QUALITY);
  return { base64: buf.toString('base64'), mime: 'image/jpeg', width: fit.width, height: fit.height, previewBytes: buf.length };
}

module.exports = { MAX_PREVIEW_DIM, PREVIEW_JPEG_QUALITY, fitDimensions, makePreviewJpeg };
