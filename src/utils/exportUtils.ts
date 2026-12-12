import { jsPDF } from 'jspdf';

export interface PdfSection {
  heading: string;
  body: string;
}

export interface PdfDocumentOptions {
  title: string;
  subtitle?: string;
  sections: PdfSection[];
  footer?: string;
  filename: string;
}

/**
 * Triggers a clean browser download for a UTF-8 Markdown file.
 */
export function downloadMarkdownFile(filename: string, content: string): void {
  const safeName = filename.endsWith('.md') ? filename : `${filename}.md`;
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', safeName);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Wraps text character-by-character / word-aware inside maxWidth on a Canvas 2D context.
 * Works reliably for Japanese (no spaces) as well as English text.
 */
export function wrapCanvasLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  if (!text) return [];
  const paragraphs = text.replace(/\r\n/g, '\n').split('\n');
  const result: string[] = [];

  for (const para of paragraphs) {
    if (!para.trim()) {
      result.push('');
      continue;
    }
    let currentLine = '';
    for (const ch of Array.from(para)) {
      const candidate = currentLine + ch;
      if (ctx.measureText(candidate).width > maxWidth && currentLine.length > 0) {
        result.push(currentLine);
        currentLine = ch === ' ' ? '' : ch;
      } else {
        currentLine = candidate;
      }
    }
    if (currentLine) {
      result.push(currentLine);
    }
  }
  return result;
}

/**
 * Generates a real downloadable multi-page A4 PDF file using HTML Canvas rendering + jsPDF
 * so Japanese / CJK typography renders cleanly without missing font tofu boxes or popup windows.
 */
export async function downloadPdfFromDocument(opts: PdfDocumentOptions): Promise<void> {
  const safeName = opts.filename.endsWith('.pdf') ? opts.filename : `${opts.filename}.pdf`;

  // A4 aspect ratio at crisp 150 DPI equivalent (1240 x 1754 px)
  const pageWidth = 1240;
  const pageHeight = 1754;
  const marginX = 92;
  const marginTop = 96;
  const marginBottom = 96;
  const contentWidth = pageWidth - marginX * 2;
  const fontFamily =
    '"Plus Jakarta Sans", "Hiragino Kaku Gothic ProN", "Yu Gothic", "Meiryo", sans-serif';

  const pages: HTMLCanvasElement[] = [];

  const createPage = (pageNum: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; y: number } => {
    const canvas = document.createElement('canvas');
    canvas.width = pageWidth;
    canvas.height = pageHeight;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, pageWidth, pageHeight);

    // Subtle header bar
    ctx.fillStyle = '#0891b2';
    ctx.fillRect(marginX, 54, contentWidth, 3);

    // Footer
    ctx.fillStyle = '#64748b';
    ctx.font = `400 18px ${fontFamily}`;
    const footerText = opts.footer || 'Axovara Research Report';
    ctx.fillText(footerText, marginX, pageHeight - 46);
    const pageLabel = `Page ${pageNum}`;
    const pageLabelW = ctx.measureText(pageLabel).width;
    ctx.fillText(pageLabel, pageWidth - marginX - pageLabelW, pageHeight - 46);

    pages.push(canvas);
    return { canvas, ctx, y: marginTop };
  };

  let current = createPage(1);

  const ensureSpace = (needed: number) => {
    if (current.y + needed > pageHeight - marginBottom) {
      current = createPage(pages.length + 1);
    }
  };

  // Document Title
  current.ctx.fillStyle = '#0f172a';
  current.ctx.font = `700 38px ${fontFamily}`;
  const titleLines = wrapCanvasLines(current.ctx, opts.title, contentWidth);
  for (const line of titleLines) {
    ensureSpace(50);
    current.ctx.fillText(line, marginX, current.y);
    current.y += 50;
  }

  if (opts.subtitle) {
    current.ctx.fillStyle = '#475569';
    current.ctx.font = `500 22px ${fontFamily}`;
    const subLines = wrapCanvasLines(current.ctx, opts.subtitle, contentWidth);
    for (const line of subLines) {
      ensureSpace(34);
      current.ctx.fillText(line, marginX, current.y);
      current.y += 32;
    }
  }

  current.y += 18;
  current.ctx.fillStyle = '#e2e8f0';
  current.ctx.fillRect(marginX, current.y, contentWidth, 2);
  current.y += 34;

  // Sections
  for (const sec of opts.sections) {
    ensureSpace(80);
    current.ctx.fillStyle = '#0e7490';
    current.ctx.font = `700 27px ${fontFamily}`;
    const headLines = wrapCanvasLines(current.ctx, sec.heading, contentWidth);
    for (const line of headLines) {
      ensureSpace(40);
      current.ctx.fillText(line, marginX, current.y);
      current.y += 38;
    }
    current.y += 6;

    current.ctx.fillStyle = '#1e293b';
    current.ctx.font = `400 22px ${fontFamily}`;
    const bodyLines = wrapCanvasLines(current.ctx, sec.body, contentWidth);
    for (const line of bodyLines) {
      ensureSpace(36);
      if (line === '') {
        current.y += 16;
      } else {
        current.ctx.fillText(line, marginX, current.y);
        current.y += 34;
      }
    }

    current.y += 26;
  }

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pdfW = pdf.internal.pageSize.getWidth();
  const pdfH = pdf.internal.pageSize.getHeight();

  pages.forEach((canvas, idx) => {
    if (idx > 0) pdf.addPage();
    const imgData = canvas.toDataURL('image/jpeg', 0.92);
    pdf.addImage(imgData, 'JPEG', 0, 0, pdfW, pdfH);
  });

  pdf.save(safeName);
}
