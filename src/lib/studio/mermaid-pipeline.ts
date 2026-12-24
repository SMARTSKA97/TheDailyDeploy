import crypto from 'node:crypto';
import type { DestinationId } from './adapters.ts';

export type MermaidSupportMode = 'native' | 'image';

/**
 * Authoritative capability matrix for Mermaid diagrams per publishing destination.
 * - `native`: keep fenced ```mermaid blocks intact (rendered client-side/theme-aware).
 * - `image`: must convert every Mermaid block into a stored image asset before publishing.
 */
export const MERMAID_SUPPORT: Record<DestinationId, MermaidSupportMode> = {
  'daily-deploy': 'native',
  portfolio: 'native',
  devto: 'image',
  hashnode: 'image',
  linkedin: 'image',
  facebook: 'image',
  x: 'image',
  instagram: 'image',
  reddit: 'image',
};

export interface ExtractedMermaidBlock {
  index: number;
  source: string;
  sha256: string;
  rawMatch: string;
  suggestedFilename: string;
}

export interface RenderedMermaidAsset {
  sha256: string;
  assetUrl: string;
  alt?: string;
}

const MERMAID_FENCE_RE = /```mermaid\s*\r?\n([\s\S]*?)```/gi;

export function extractMermaidBlocks(markdown: string): ExtractedMermaidBlock[] {
  const blocks: ExtractedMermaidBlock[] = [];
  let match: RegExpExecArray | null;
  let idx = 0;
  MERMAID_FENCE_RE.lastIndex = 0;
  while ((match = MERMAID_FENCE_RE.exec(markdown)) !== null) {
    const source = (match[1] || '').trim();
    const sha256 = crypto.createHash('sha256').update(source, 'utf8').digest('hex');
    blocks.push({
      index: idx++,
      source,
      sha256,
      rawMatch: match[0],
      suggestedFilename: `mermaid-${sha256.slice(0, 12)}.png`,
    });
  }
  return blocks;
}

/**
 * Prepares Markdown for a specific destination:
 * - Native destinations (`daily-deploy`, `portfolio`) keep ```mermaid blocks untouched.
 * - Image destinations replace every block with `![Diagram](url)` when rendered assets exist,
 *   or return explicit `missingDiagrams` so raw Mermaid code is never accidentally posted.
 */
export function prepareMarkdownForDestination(
  markdown: string,
  destination: DestinationId,
  renderedAssets: RenderedMermaidAsset[] = []
): {
  mode: MermaidSupportMode;
  markdown: string;
  diagrams: ExtractedMermaidBlock[];
  missingDiagrams: ExtractedMermaidBlock[];
} {
  const mode = MERMAID_SUPPORT[destination];
  const diagrams = extractMermaidBlocks(markdown);

  if (mode === 'native' || diagrams.length === 0) {
    return { mode, markdown, diagrams, missingDiagrams: [] };
  }

  const byHash = new Map<string, RenderedMermaidAsset>(
    renderedAssets.map((a) => [a.sha256, a])
  );
  const missingDiagrams: ExtractedMermaidBlock[] = [];
  let output = markdown;

  for (const d of diagrams) {
    const asset = byHash.get(d.sha256);
    if (!asset) {
      missingDiagrams.push(d);
      continue;
    }
    const alt = asset.alt?.trim() || `Workflow diagram ${d.index + 1}`;
    output = output.replace(d.rawMatch, `![${alt}](${asset.assetUrl})`);
  }

  return { mode, markdown: output, diagrams, missingDiagrams };
}
