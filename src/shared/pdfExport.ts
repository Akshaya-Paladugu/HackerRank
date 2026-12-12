function sanitizePdfText(str: string): string {
  // Strip/replace non-ASCII characters cleanly for standard Helvetica Type1 PDF encoding
  return str
    .replace(/[^\x20-\x7E]/g, (ch) => {
      if (ch === '·') return '-';
      if (ch === '—' || ch === '–') return '-';
      if (ch === '→') return '->';
      if (ch === '±') return '+/-';
      if (ch === '×') return 'x';
      if (ch === '≥') return '>=';
      if (ch === '≤') return '<=';
      return ' ';
    })
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function wrapLine(text: string, maxChars: number): string[] {
  if (text.length <= maxChars) return [text];
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if ((current + ' ' + word).trim().length > maxChars) {
      if (current) lines.push(current.trim());
      current = word;
    } else {
      current = current ? `${current} ${word}` : word;
    }
  }
  if (current.trim()) lines.push(current.trim());
  return lines;
}

export interface PdfSectionBlock {
  heading: string;
  lines: string[];
}

export function generateClientReportPdf(
  title: string,
  subtitle: string,
  sections: PdfSectionBlock[]
): Uint8Array {
  const PAGE_WIDTH = 612;
  const PAGE_HEIGHT = 792;
  const MARGIN_X = 46;
  const START_Y = 744;
  const MIN_Y = 52;
  const MAX_CHARS = 92;

  interface RenderLine {
    text: string;
    bold: boolean;
    size: number;
    gapBefore: number;
    gapAfter: number;
  }

  const allLines: RenderLine[] = [
    { text: title, bold: true, size: 15, gapBefore: 0, gapAfter: 6 },
    { text: subtitle, bold: false, size: 9.5, gapBefore: 0, gapAfter: 12 },
  ];

  for (const sec of sections) {
    allLines.push({
      text: sec.heading,
      bold: true,
      size: 11,
      gapBefore: 10,
      gapAfter: 4,
    });
    for (const raw of sec.lines) {
      const wrapped = wrapLine(raw, MAX_CHARS);
      wrapped.forEach((wl, idx) => {
        allLines.push({
          text: wl,
          bold: false,
          size: 9,
          gapBefore: 0,
          gapAfter: idx === wrapped.length - 1 ? 3 : 1,
        });
      });
    }
  }

  // Paginate lines across PDF pages
  const pages: Array<Array<{ text: string; bold: boolean; size: number; y: number }>> = [];
  let currentPage: Array<{ text: string; bold: boolean; size: number; y: number }> = [];
  let cursorY = START_Y;

  for (const item of allLines) {
    cursorY -= item.gapBefore;
    const lineHeight = item.size + 4;
    if (cursorY - lineHeight < MIN_Y) {
      pages.push(currentPage);
      currentPage = [];
      cursorY = START_Y;
    }
    currentPage.push({ text: item.text, bold: item.bold, size: item.size, y: cursorY });
    cursorY -= lineHeight + item.gapAfter;
  }
  if (currentPage.length > 0) {
    pages.push(currentPage);
  }

  // Build PDF object graph:
  // 1: Catalog
  // 2: Pages
  // 3: Font Helvetica
  // 4: Font Helvetica-Bold
  // 5..: Page + Content stream pairs
  const objects: string[] = [];
  const pageObjNums: number[] = [];

  objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  objects.push(''); // Placeholder for Pages (obj 2)
  objects.push('3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n');
  objects.push('4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n');

  let nextObjNum = 5;
  pages.forEach((pageLines, pIdx) => {
    const pageObj = nextObjNum++;
    const contentObj = nextObjNum++;
    pageObjNums.push(pageObj);

    const streamOps: string[] = [];
    // Dark navy top header bar on page 1
    if (pIdx === 0) {
      streamOps.push('0.043 0.082 0.157 rg');
      streamOps.push(`0 ${PAGE_HEIGHT - 24} ${PAGE_WIDTH} 24 re f`);
      streamOps.push('0 0 0 rg');
    }
    for (const ln of pageLines) {
      const fontAlias = ln.bold ? '/F2' : '/F1';
      streamOps.push('BT');
      streamOps.push(`${fontAlias} ${ln.size} Tf`);
      streamOps.push(`1 0 0 1 ${MARGIN_X} ${ln.y.toFixed(1)} Tm`);
      streamOps.push(`(${sanitizePdfText(ln.text)}) Tj`);
      streamOps.push('ET');
    }
    // Footer page number
    streamOps.push('BT');
    streamOps.push('/F1 8 Tf');
    streamOps.push(`1 0 0 1 ${MARGIN_X} 28 Tm`);
    streamOps.push(
      `(CAMPAIGNIQ Decision Report - Page ${pIdx + 1} of ${pages.length}) Tj`
    );
    streamOps.push('ET');

    const streamStr = streamOps.join('\n');
    objects.push(
      `${pageObj} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentObj} 0 R >>\nendobj\n`
    );
    objects.push(
      `${contentObj} 0 obj\n<< /Length ${streamStr.length} >>\nstream\n${streamStr}\nendstream\nendobj\n`
    );
  });

  objects[1] = `2 0 obj\n<< /Type /Pages /Kids [${pageObjNums
    .map((n) => `${n} 0 R`)
    .join(' ')}] /Count ${pageObjNums.length} >>\nendobj\n`;

  let pdfStr = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(pdfStr.length);
    pdfStr += obj;
  }

  const xrefOffset = pdfStr.length;
  pdfStr += `xref\n0 ${objects.length + 1}\n`;
  pdfStr += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdfStr += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdfStr += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;

  return new TextEncoder().encode(pdfStr);
}
