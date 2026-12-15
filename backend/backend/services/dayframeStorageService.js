// services/dayframeStorageService.js
// Private storage for DayFrame handwritten pages.
//
// Why not the existing video storage? `/uploads` is served publicly by express.static
// and the Cloudinary integration produces public delivery URLs. Journal pages are far
// more sensitive, so they go into a private MongoDB GridFS bucket (same database, works
// on Render without a persistent disk), encrypted with AES-256-GCM, and are only ever
// streamed through an authenticated, owner-checked route.

const mongoose = require('mongoose');
const multer = require('multer');
const { Readable } = require('stream');
const { encryptBuffer, decryptBuffer } = require('../utils/fileEncryption');
const logger = require('../utils/logger');

const BUCKET_NAME = 'dayframe_pages';
const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB per page
const MAX_PAGES = 6;
const MAX_TOTAL_BYTES = 18 * 1024 * 1024;     // Gemini inline request budget (~20 MB)

const ALLOWED = {
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
  'image/webp': ['.webp'],
  'application/pdf': ['.pdf'],
};

/** Detects the real file type from magic bytes — never trust the client-supplied mimetype. */
function sniffMimeType(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  if (buf.subarray(0, 5).toString('ascii') === '%PDF-') return 'application/pdf';
  return null;
}

function validateFile(file) {
  const claimed = String(file.mimetype || '').toLowerCase().replace('image/jpg', 'image/jpeg');
  const name = String(file.originalname || '').toLowerCase();
  const ext = name.includes('.') ? name.slice(name.lastIndexOf('.')) : '';
  const actual = sniffMimeType(file.buffer);

  if (!actual) {
    return { ok: false, error: `"${file.originalname || 'file'}" is not a supported JPG, PNG, WEBP or PDF file.` };
  }
  if (claimed && ALLOWED[claimed] && claimed !== actual) {
    return { ok: false, error: `"${file.originalname || 'file'}" content does not match its file type.` };
  }
  if (ext && !Object.values(ALLOWED).flat().includes(ext)) {
    return { ok: false, error: `"${file.originalname}" has an unsupported extension.` };
  }
  if (file.size > MAX_FILE_SIZE_BYTES) {
    return { ok: false, error: `"${file.originalname || 'file'}" is larger than 10 MB.` };
  }
  return { ok: true, mimeType: actual };
}

// Memory storage: files are validated, encrypted, then written to GridFS — never to disk.
const pageUploader = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE_BYTES, files: MAX_PAGES },
  fileFilter: (_req, file, cb) => {
    const mime = String(file.mimetype || '').toLowerCase();
    if (Object.keys(ALLOWED).includes(mime) || mime === 'image/jpg' || mime === 'application/octet-stream') {
      return cb(null, true);
    }
    const err = new Error('Only JPG, JPEG, PNG, WEBP and PDF files are allowed.');
    err.status = 400;
    return cb(err, false);
  },
});

function getBucket() {
  const db = mongoose.connection.db;
  if (!db) throw new Error('Database not connected');
  return new mongoose.mongo.GridFSBucket(db, { bucketName: BUCKET_NAME });
}

/** Encrypts and stores a page. Returns the GridFS ObjectId. */
async function savePage(buffer, { userId, mimeType }) {
  const bucket = getBucket();
  const encrypted = encryptBuffer(buffer);
  return new Promise((resolve, reject) => {
    const upload = bucket.openUploadStream(`dayframe-${userId}-${Date.now()}`, {
      metadata: { user: String(userId), mimeType, encrypted: true, originalSize: buffer.length },
    });
    Readable.from(encrypted)
      .pipe(upload)
      .on('error', reject)
      .on('finish', () => resolve(upload.id));
  });
}

/** Reads + decrypts a page. Ownership is verified against GridFS metadata as a second check. */
async function readPage(fileId, userId) {
  const bucket = getBucket();
  const id = typeof fileId === 'string' ? new mongoose.Types.ObjectId(fileId) : fileId;
  const files = await bucket.find({ _id: id }).limit(1).toArray();
  if (!files.length) {
    const err = new Error('Page not found');
    err.status = 404;
    throw err;
  }
  if (files[0].metadata?.user && userId && files[0].metadata.user !== String(userId)) {
    const err = new Error('Page not found');
    err.status = 404;
    throw err;
  }
  const chunks = [];
  await new Promise((resolve, reject) => {
    bucket.openDownloadStream(id)
      .on('data', (c) => chunks.push(c))
      .on('error', reject)
      .on('end', resolve);
  });
  return decryptBuffer(Buffer.concat(chunks));
}

async function deletePage(fileId) {
  try {
    await getBucket().delete(typeof fileId === 'string' ? new mongoose.Types.ObjectId(fileId) : fileId);
  } catch (err) {
    // FileNotFound is fine — already gone
    logger.warn({ message: 'DayFrame page delete failed', fileId: String(fileId), error: err.message });
  }
}

async function deletePages(pages = []) {
  await Promise.all(pages.map((p) => deletePage(p.fileId)));
}

module.exports = {
  pageUploader,
  validateFile,
  sniffMimeType,
  savePage,
  readPage,
  deletePage,
  deletePages,
  MAX_PAGES,
  MAX_FILE_SIZE_BYTES,
  MAX_TOTAL_BYTES,
  BUCKET_NAME,
};
