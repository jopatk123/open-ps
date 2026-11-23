export type PdfPageInfo = { widthPt: number; heightPt: number };

export type PdfInspect = {
  fileName: string;
  pageCount: number;
  pages: PdfPageInfo[];
};

export type PdfImportChoice = {
  page: number;
  allPages: boolean;
  ppi: number;
  antialias: boolean;
};
