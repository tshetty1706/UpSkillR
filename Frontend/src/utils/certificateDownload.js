import { API_BASE } from '../config/api';

export const buildFallbackPdfFilename = (cert) => {
  const rawCourse = (cert?.courseTitle || cert?.courseNameSnapshot || '').trim();
  const sanitized = rawCourse
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
  const suffix = sanitized || (cert?.certificateId ? String(cert.certificateId).replace(/[^a-zA-Z0-9_-]/g, '_') : 'Course');
  return `Certificate_${suffix}.pdf`;
};

const extractFilenameFromDisposition = (headerValue) => {
  if (!headerValue || typeof headerValue !== 'string') return '';
  const match = headerValue.match(/filename\*?=(?:UTF-8''|")?([^";\r\n]+)"?/i);
  if (!match || !match[1]) return '';
  try {
    return decodeURIComponent(match[1].trim()).replace(/["/\\]/g, '_');
  } catch {
    return match[1].trim().replace(/["/\\]/g, '_');
  }
};

/**
 * Downloads the authenticated learner's certificate directly as a PDF via the backend endpoint
 * using a same-origin Blob URL so browsers save the file cleanly without opening a new tab.
 */
export const downloadCertificatePdf = async (cert) => {
  const certKey = cert?._id || cert?.certificateId;
  if (!certKey) {
    throw new Error('Certificate identifier is missing.');
  }

  const token = sessionStorage.getItem('upskillr_token');
  const headers = token ? { Authorization: `Bearer ${token}` } : {};

  const response = await fetch(`${API_BASE}/certificates/${encodeURIComponent(certKey)}/download`, {
    method: 'GET',
    headers,
    credentials: 'include'
  });

  if (!response.ok) {
    let errorMessage = 'Failed to download certificate PDF.';
    try {
      const errorData = await response.json();
      if (errorData?.message) errorMessage = errorData.message;
    } catch {
      // Non-JSON error body; keep fallback message
    }
    throw new Error(errorMessage);
  }

  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  if (contentType && !contentType.includes('pdf') && !contentType.includes('octet-stream')) {
    throw new Error('Unexpected response format while preparing certificate PDF.');
  }

  const blob = await response.blob();
  if (!blob || blob.size === 0) {
    throw new Error('Downloaded certificate file is empty.');
  }

  const headerFilename = extractFilenameFromDisposition(response.headers.get('content-disposition'));
  let filename = headerFilename || buildFallbackPdfFilename(cert);
  if (!filename.toLowerCase().endsWith('.pdf')) {
    filename = `${filename}.pdf`;
  }

  const pdfBlob = blob.type === 'application/pdf' ? blob : new Blob([blob], { type: 'application/pdf' });
  const blobUrl = window.URL.createObjectURL(pdfBlob);

  try {
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = filename;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } finally {
    setTimeout(() => {
      window.URL.revokeObjectURL(blobUrl);
    }, 1500);
  }

  return filename;
};
