import type { FileAttachment, VisionContentPart, WireMessageContent } from '../types';

const MAX_EXTRACTED_CHARS = 36000;
const MAX_IMAGE_DIMENSION = 1280;
const JPEG_COMPRESSION_QUALITY = 0.82;
const COMPRESS_THRESHOLD_BYTES = 350 * 1024;

export const ACCEPTED_FILE_EXTENSIONS =
  '.txt,.md,.csv,.json,.js,.jsx,.ts,.tsx,.py,.html,.htm,.css,.xml,.yaml,.yml,.sql,.sh,.pdf';

export const ACCEPTED_IMAGE_EXTENSIONS = 'image/*';

export function isImageAttachment(att: Pick<FileAttachment, 'isImage' | 'type'>): boolean {
  return Boolean(att.isImage || (att.type && att.type.startsWith('image/')));
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
}

async function compressImageDataUrl(
  dataUrl: string,
  originalType: string,
  originalSize: number
): Promise<{ dataUrl: string; mimeType: string }> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return { dataUrl, mimeType: originalType || 'image/jpeg' };
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const { naturalWidth, naturalHeight } = img;
      const needsResize =
        naturalWidth > MAX_IMAGE_DIMENSION || naturalHeight > MAX_IMAGE_DIMENSION;
      const needsRecompress = originalSize > COMPRESS_THRESHOLD_BYTES;

      if (!needsResize && !needsRecompress) {
        resolve({ dataUrl, mimeType: originalType || 'image/jpeg' });
        return;
      }

      const scale = needsResize
        ? Math.min(MAX_IMAGE_DIMENSION / naturalWidth, MAX_IMAGE_DIMENSION / naturalHeight)
        : 1;
      const width = Math.max(1, Math.round(naturalWidth * scale));
      const height = Math.max(1, Math.round(naturalHeight * scale));

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve({ dataUrl, mimeType: originalType || 'image/jpeg' });
        return;
      }

      ctx.drawImage(img, 0, 0, width, height);
      const outputDataUrl = canvas.toDataURL('image/jpeg', JPEG_COMPRESSION_QUALITY);
      if (outputDataUrl && outputDataUrl.startsWith('data:image/')) {
        resolve({ dataUrl: outputDataUrl, mimeType: 'image/jpeg' });
      } else {
        resolve({ dataUrl, mimeType: originalType || 'image/jpeg' });
      }
    };
    img.onerror = () => resolve({ dataUrl, mimeType: originalType || 'image/jpeg' });
    img.src = dataUrl;
  });
}

export async function parseImageFile(file: File): Promise<FileAttachment> {
  const rawDataUrl = await readFileAsDataUrl(file);
  const { dataUrl, mimeType } = await compressImageDataUrl(rawDataUrl, file.type, file.size);

  return {
    id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: file.name,
    type: mimeType,
    size: file.size,
    content: dataUrl,
    isImage: true,
  };
}

async function extractPdfText(file: File): Promise<string> {
  try {
    const pdfjs = await import('pdfjs-dist');
    const arrayBuffer = await file.arrayBuffer();
    const loadingTask = pdfjs.getDocument({
      data: new Uint8Array(arrayBuffer),
      useWorkerFetch: false,
      useSystemFonts: true,
    });
    const pdf = await loadingTask.promise;
    const pages: string[] = [];
    const maxPages = Math.min(pdf.numPages, 40);

    for (let i = 1; i <= maxPages; i += 1) {
      const page = await pdf.getPage(i);
      const textContent = await page.getTextContent();
      const pageText = textContent.items
        .map((item) => ('str' in item && typeof item.str === 'string' ? item.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (pageText) {
        pages.push(`--- Page ${i} ---\n${pageText}`);
      }
      if (pages.join('\n\n').length >= MAX_EXTRACTED_CHARS) break;
    }

    const joined = pages.join('\n\n').trim();
    if (joined) return joined;
    return '[PDF contained no selectable text layer — it may be a scanned image.]';
  } catch {
    // Graceful text fallback if PDF worker or parsing fails in restricted browsers
    return '[Could not extract PDF text cleanly in this browser. Try exporting to .txt or .md.]';
  }
}

export async function parseAttachmentFile(file: File): Promise<FileAttachment> {
  const isPdf =
    file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');

  let rawText = '';
  if (isPdf) {
    rawText = await extractPdfText(file);
  } else {
    rawText = await file.text();
  }

  let truncated = false;
  let content = rawText;
  if (content.length > MAX_EXTRACTED_CHARS) {
    content = `${content.slice(0, MAX_EXTRACTED_CHARS)}\n\n[...truncated at ${MAX_EXTRACTED_CHARS.toLocaleString()} characters to fit context window]`;
    truncated = true;
  }

  return {
    id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: file.name,
    type: file.type || (isPdf ? 'application/pdf' : 'text/plain'),
    size: file.size,
    content,
    truncated,
  };
}

export function formatAttachmentsForPrompt(
  promptText: string,
  attachments?: FileAttachment[]
): string {
  if (!attachments || attachments.length === 0) return promptText;
  const textAttachments = attachments.filter((att) => !isImageAttachment(att));
  if (textAttachments.length === 0) return promptText;
  const blocks = textAttachments.map(
    (att) => `<attached_file name="${att.name}">\n${att.content}\n</attached_file>`
  );
  return `${blocks.join('\n\n')}\n\n${promptText}`;
}

export function buildUserMessageWireContent(
  promptText: string,
  attachments?: FileAttachment[]
): WireMessageContent {
  const combinedText = formatAttachmentsForPrompt(promptText, attachments);
  const imageAttachments = (attachments || []).filter((att) => isImageAttachment(att));
  if (imageAttachments.length === 0) {
    return combinedText;
  }

  const parts: VisionContentPart[] = [
    {
      type: 'text',
      text: combinedText.trim().length > 0 ? combinedText : 'Analyze this image.',
    },
  ];
  for (const img of imageAttachments) {
    parts.push({
      type: 'image_url',
      image_url: { url: img.content },
    });
  }
  return parts;
}
