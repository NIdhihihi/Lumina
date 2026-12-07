export interface PdfPageText {
  pageNumber: number;
  text: string;
}

/**
 * Extracts text page by page from a PDF File completely client-side via pdfjs-dist.
 */
export async function extractPdfPages(file: File): Promise<PdfPageText[]> {
  const arrayBuffer = await file.arrayBuffer();
  const pdfjs = await import("pdfjs-dist");

  if (!pdfjs.GlobalWorkerOptions.workerSrc) {
    pdfjs.GlobalWorkerOptions.workerSrc = "/workers/pdf.worker.min.mjs";
  }

  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(arrayBuffer) });
  const pdfDoc = await loadingTask.promise;
  const pages: PdfPageText[] = [];

  for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
    const page = await pdfDoc.getPage(pageNum);
    const content = await page.getTextContent();
    const strings = content.items
      .map((item) => ("str" in item && typeof item.str === "string" ? item.str : ""))
      .filter(Boolean);
    const text = strings.join(" ").trim();
    if (text) {
      pages.push({ pageNumber: pageNum, text });
    }
  }

  return pages;
}
