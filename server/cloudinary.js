'use strict';
// توقيع رفع Cloudinary: الخادم يوقّع والمتصفح يرفع مباشرة، والسر لا يصل للمتصفح أبداً.
// مقيّد بمجلد shein-store فقط وبصيغ صور محددة.

const crypto = require('crypto');

const FOLDER = 'shein-store';
const ALLOWED_FORMATS = 'jpg,jpeg,png,webp';

function buildUploadSignature() {
  const timestamp = Math.floor(Date.now() / 1000);
  const params = {
    allowed_formats: ALLOWED_FORMATS,
    folder: FOLDER,
    timestamp: String(timestamp),
  };
  const toSign = Object.keys(params)
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join('&');
  const signature = crypto
    .createHash('sha1')
    .update(toSign + process.env.CLOUDINARY_API_SECRET)
    .digest('hex');
  return {
    signature,
    timestamp,
    api_key: process.env.CLOUDINARY_API_KEY,
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    folder: FOLDER,
    allowed_formats: ALLOWED_FORMATS.split(','),
  };
}

module.exports = { buildUploadSignature, FOLDER, ALLOWED_FORMATS };
