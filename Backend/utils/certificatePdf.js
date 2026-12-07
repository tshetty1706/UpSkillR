const zlib = require('zlib');
const sharp = require('sharp');
const { fetchRemoteBufferWithCloudinaryFallback } = require('./documentProxyHelper');

/**
 * Generates a clean, filesystem-safe PDF download filename based on the course name.
 * Example: "Web Development" -> "Certificate_Web_Development.pdf"
 */
const buildCertificatePdfFilename = (cert) => {
  const rawCourse = (cert?.courseNameSnapshot || cert?.courseTitle || '').trim();
  const sanitizedCourse = rawCourse
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);

  const suffix = sanitizedCourse || (cert?.certificateId ? String(cert.certificateId).replace(/[^a-zA-Z0-9_-]/g, '_') : 'Course');
  return `Certificate_${suffix}.pdf`;
};

/**
 * Wraps a rendered certificate raster buffer (PNG/JPEG/WebP) into a single-page lossless
 * PDF 1.4 document matching the original certificate layout and dimensions.
 */
const convertImageBufferToPdfBuffer = async (imageBuffer) => {
  const { data: rgbBuffer, info } = await sharp(imageBuffer)
    .flatten({ background: '#ffffff' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const imgWidth = info.width;
  const imgHeight = info.height;
  if (!imgWidth || !imgHeight) {
    throw new Error('Invalid certificate image dimensions.');
  }

  const compressedImage = zlib.deflateSync(rgbBuffer, { level: 6 });

  // Standard landscape width (792pt = 11in) scaled proportionally so layout renders full-bleed
  const pageWidth = 792;
  const pageHeight = Number(((pageWidth * imgHeight) / imgWidth).toFixed(2));
  const contentStream = Buffer.from(`q\n${pageWidth} 0 0 ${pageHeight} 0 0 cm\n/Im0 Do\nQ\n`, 'ascii');

  const chunks = [];
  let byteOffset = 0;
  const pushChunk = (buf) => {
    const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf, 'binary');
    chunks.push(b);
    byteOffset += b.length;
  };

  // Header with binary marker comment per PDF 1.4 spec
  pushChunk('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n');

  const offsets = [];
  const startObject = (objNum) => {
    offsets[objNum] = byteOffset;
    pushChunk(`${objNum} 0 obj\n`);
  };

  startObject(1);
  pushChunk('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  startObject(2);
  pushChunk('<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');

  startObject(3);
  pushChunk(
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`
  );

  startObject(4);
  pushChunk(
    `<< /Type /XObject /Subtype /Image /Width ${imgWidth} /Height ${imgHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${compressedImage.length} >>\nstream\n`
  );
  pushChunk(compressedImage);
  pushChunk('\nendstream\nendobj\n');

  startObject(5);
  pushChunk(`<< /Length ${contentStream.length} >>\nstream\n`);
  pushChunk(contentStream);
  pushChunk('endstream\nendobj\n');

  const xrefOffset = byteOffset;
  pushChunk('xref\n0 6\n0000000000 65535 f \n');
  for (let i = 1; i <= 5; i += 1) {
    pushChunk(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  pushChunk(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

  return Buffer.concat(chunks);
};

/**
 * Fetches a certificate's PDF (or renders a crisp lossless PDF from its stored Cloudinary certificate image).
 */
const fetchCertificatePdfBuffer = async (cert) => {
  // 1. If a pre-generated PDF URL exists and resolves cleanly as a PDF, return it directly
  if (cert?.certificatePdfUrl && typeof cert.certificatePdfUrl === 'string' && cert.certificatePdfUrl.trim()) {
    try {
      const pdfRes = await fetchRemoteBufferWithCloudinaryFallback(cert.certificatePdfUrl.trim(), 'application/pdf,*/*');
      if (pdfRes.buffer && pdfRes.buffer.slice(0, 5).toString('ascii') === '%PDF-') {
        return pdfRes.buffer;
      }
    } catch (_) {
      // Fall back to certificateImageUrl conversion if PDF asset cannot be fetched
    }
  }

  // 2. Fetch the stored Cloudinary PNG certificate image and convert losslessly to PDF
  const imageUrl = cert?.certificateImageUrl ? String(cert.certificateImageUrl).trim() : '';
  if (!imageUrl || (!imageUrl.startsWith('http://') && !imageUrl.startsWith('https://'))) {
    const missingErr = new Error('Certificate file URL is missing.');
    missingErr.statusCode = 404;
    throw missingErr;
  }

  const imageRes = await fetchRemoteBufferWithCloudinaryFallback(imageUrl, 'image/*,*/*');
  if (!imageRes.buffer || imageRes.buffer.length === 0) {
    const emptyErr = new Error('Downloaded certificate image is empty.');
    emptyErr.statusCode = 502;
    throw emptyErr;
  }

  const pdfBuffer = await convertImageBufferToPdfBuffer(imageRes.buffer);
  if (!pdfBuffer || pdfBuffer.slice(0, 5).toString('ascii') !== '%PDF-') {
    const invalidErr = new Error('Failed to generate valid certificate PDF.');
    invalidErr.statusCode = 500;
    throw invalidErr;
  }

  return pdfBuffer;
};

module.exports = {
  buildCertificatePdfFilename,
  convertImageBufferToPdfBuffer,
  fetchCertificatePdfBuffer
};
