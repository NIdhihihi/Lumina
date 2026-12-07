import { extractPdfPages, type PdfPageText } from "@/lib/pdf/extract-text";
import type { NoteAttachment } from "@/lib/types";

export type ExtractedPage = PdfPageText;

export async function extractPagesFromPDF(file: File): Promise<ExtractedPage[]> {
  return extractPdfPages(file);
}

export function pagesToNoteAttachments(fileName: string, pages: ExtractedPage[]): NoteAttachment[] {
  return pages.map((p) => ({
    name: `${fileName} (Page ${p.pageNumber})`,
    textContent: p.text,
    approxPage: p.pageNumber,
  }));
}
