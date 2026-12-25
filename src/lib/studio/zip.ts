/**
 * Consolidated re-export of the canonical DEFLATE ZIP builder in `./zip-writer.ts`.
 * Kept for backwards compatibility with existing imports.
 */
export { buildZipArchive, crc32, readZipEntries } from './zip-writer.ts';
export type { ZipInputEntry as ZipInputFile, ZipInputEntry } from './zip-writer.ts';
