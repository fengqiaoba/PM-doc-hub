declare module 'word-extractor' {
  interface ExtractedDoc {
    getBody(): string;
    getHeaders(): string;
    getFootnotes(): string;
    getEndnotes(): string;
    getFooters(): string;
  }

  export default class WordExtractor {
    extract(filePath: string | Buffer): Promise<ExtractedDoc>;
  }
}
