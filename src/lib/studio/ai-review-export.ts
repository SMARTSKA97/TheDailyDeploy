import type { StudioSnapshot } from './notion-studio';
import type { DiMediaManifestEntry } from './media-studio';
import type { ZipInputFile } from './zip';
import { extractStorySelectionScore, sortPlatformVariants } from './story-helpers.ts';

export const EDITORIAL_STYLE_GUIDE = `# Daily Deploy Editorial Style Guide

- **Voice**: Direct, concrete, senior-engineer-to-engineer tone. Lead with the real failure mode, constraint, or surprising behavior observed in production or tests.
- **Evidence First**: Ground every claim in actual code changes, test outputs, or measured timings. Never fabricate metrics, benchmarks, or deployment outcomes.
- **Clarity Over Hype**: Avoid generic AI buzzwords ("revolutionary", "seamless", "game-changer"). Name the exact mechanism (e.g., optimistic concurrency, Ajv draft-07 gate, SHA-256 deduplication).
- **Platform Targets**:
  - **Daily Deploy (Website)**: Full technical narrative with clear headings, code/config context, and takeaways.
  - **LinkedIn**: Strong 1–2 line opening hook, concise technical story, bulleted takeaways, <= 3,000 characters.
  - **X**: Crisp single post (<= 280 chars) or numbered thread (\`1/N\`) with one concrete insight per post.
  - **DEV Community / Hashnode**: Tutorial-friendly framing with canonical context.
- **Visuals**: Every diagram/screenshot must have accurate alt text, clear provenance, and match the exact numbers/behavior in the post.
`;

export const AI_EDITORIAL_PROMPT = `# Reusable AI Editorial Enhancement Prompt

You are reviewing an engineering publishing package from **Daily Deploy Studio** (for ChatGPT, Claude, or Gemini).

Please review the attached **Platform Publications**, **Technical Evidence & Testing**, **Attached Visuals (PNG/SVG/GIF)**, and the **Editorial Style Guide**, then provide:

1. **Per-Platform Critique & Tightened Edits**:
   - **Daily Deploy**: Structure, technical depth, clarity of the problem -> decision -> outcome arc.
   - **LinkedIn**: Opening hook strength, scannability, concrete engineering takeaway.
   - **X**: Punchiness within 280 characters (or thread pacing) without losing technical accuracy.
2. **Factual & Consistency Check**:
   - Flag any claim in the drafts that is not supported by the Technical Evidence / Testing section.
   - Flag any mismatch between the text and the attached visual diagrams/captions.
3. **Visual Review** (if images are attached):
   - Check readability, contrast, label clarity, and whether the alt text accurately describes the visual.
4. **Strict Constraint**:
   - Do **not** invent new metrics, benchmarks, or unverified features. Preserve exact version numbers, dates, and test counts.
`;

export function sanitizeForAiExport(text: string | null | undefined): string {
  if (!text) return '';
  return text
    .replace(/https:\/\/prod-files-secure\.s3[^\s)"']+/gi, '[redacted-temporary-notion-url]')
    .replace(/ntn_[A-Za-z0-9]{15,}/g, '[redacted-token]')
    .replace(/secret_[A-Za-z0-9]{15,}/g, '[redacted-token]')
    .replace(/[A-Za-z]:\\Users\\[^\s)"']+/g, '[redacted-local-path]');
}

export interface StoryExportBundle {
  story: any;
  variants: Array<{
    platform: string;
    kind: 'publication' | 'calendar';
    title: string;
    slug: string;
    status: string;
    revision: number | null;
    dueAt: string | null;
    markdown: string;
  }>;
  journals: any[];
  mediaItems: Array<{
    id: string;
    notionPageId: string | null;
    title: string;
    alt: string;
    credit: string;
    status: string;
    sha256: string | null;
    localDiSha256: string | null;
  }>;
}

export function buildStoryExportBundle(
  snapshot: StudioSnapshot,
  story: any,
  diMedia: DiMediaManifestEntry[] = [],
): StoryExportBundle {
  const journals = snapshot.journal.filter((j) => story.journalIds.includes(j.pageId));
  const linkedCal = sortPlatformVariants(
    snapshot.calendar.filter((c) => c.storyIds.includes(story.pageId) && c.status !== 'Archived'),
  );
  const calIds = new Set(linkedCal.map((c) => c.pageId));
  const linkedPubs = snapshot.publications.filter(
    (p) => p.entryIds.some((eid: string) => calIds.has(eid)) && p.status !== 'Archived',
  );

  const variants: StoryExportBundle['variants'] = [
    ...linkedPubs.map((p) => ({
      platform: 'Daily Deploy',
      kind: 'publication' as const,
      title: p.title,
      slug: p.slug || '',
      status: p.status || 'Draft',
      revision: p.revision ?? 1,
      dueAt: p.dueAt || null,
      markdown: sanitizeForAiExport(p.markdown),
    })),
    ...linkedCal
      .filter((c) => !(c.platform === 'Daily Deploy' && linkedPubs.length > 0))
      .map((c) => ({
        platform: c.platform || 'Social',
        kind: 'calendar' as const,
        title: c.title,
        slug: '',
        status: c.status || 'Draft',
        revision: c.revision ?? 1,
        dueAt: c.dueAt || null,
        markdown: sanitizeForAiExport(c.markdown),
      })),
  ];

  // Collect unique Media Library rows linked to story, calendar, or publications
  const mediaIdSet = new Set<string>();
  for (const m of snapshot.media) {
    if (m.storyIds.includes(story.pageId)) mediaIdSet.add(m.pageId);
  }
  for (const c of linkedCal) {
    for (const mid of c.mediaIds || []) mediaIdSet.add(mid);
  }
  for (const p of linkedPubs) {
    for (const mid of p.mediaIds || []) mediaIdSet.add(mid);
  }

  const mediaItems: StoryExportBundle['mediaItems'] = snapshot.media
    .filter((m) => mediaIdSet.has(m.pageId))
    .map((m) => ({
      id: m.stableId || m.pageId,
      notionPageId: m.pageId,
      title: m.title,
      alt: m.alt || '',
      credit: '',
      status: m.status || 'Private',
      sha256: null,
      localDiSha256: null,
    }));

  // Also include topic-matched local DI visuals if not already represented
  const hay = `${story.title} ${story.markdown}`.toLowerCase();
  for (const dm of diMedia) {
    if (dm.topic && hay.includes(dm.topic.toLowerCase())) {
      mediaItems.push({
        id: dm.sha256.slice(0, 12),
        notionPageId: null,
        title: dm.file.split('/').pop() || dm.topic,
        alt: dm.alt,
        credit: dm.credit,
        status: dm.state || 'Private',
        sha256: dm.sha256,
        localDiSha256: dm.localAvailable ? dm.sha256 : null,
      });
    }
  }

  return { story, variants, journals, mediaItems };
}

export function formatStoryAiReviewMarkdown(bundle: StoryExportBundle): string {
  const score = extractStorySelectionScore(bundle.story.markdown);
  const lines: string[] = [
    `# AI Editorial Review Package: ${bundle.story.title}`,
    '',
    `- **Story Status**: ${bundle.story.status || 'Draft'}`,
    `- **Revision**: ${bundle.story.revision ?? 1}`,
    ...(score ? [`- **Story-Selection Score (Internal Triage)**: ${score}`] : []),
    '',
    '## 1. Platform-Specific Publication Bodies',
    '',
  ];

  if (bundle.variants.length === 0) {
    lines.push('_No platform publication drafts linked yet._', '');
  } else {
    for (const v of bundle.variants) {
      lines.push(
        `### ${v.platform} — ${v.title}`,
        `- Status: \`${v.status}\` | Revision: \`${v.revision}\` | Due: \`${v.dueAt || 'Unscheduled'}\``,
        '',
        v.markdown || '_(empty)_',
        '',
      );
    }
  }

  lines.push(
    '## 2. Original Problem, Implementation Decisions & Technical Evidence',
    '',
    sanitizeForAiExport(bundle.story.markdown) || '_(No engineering brief recorded.)_',
    '',
  );

  if (bundle.journals.length > 0) {
    lines.push('## 3. Source Development Journal & Testing Notes', '');
    for (const j of bundle.journals) {
      lines.push(
        `### ${j.title}`,
        `- Developed: \`${j.developedAt || '—'}\` | Status: \`${j.status || '—'}\``,
        ...(j.notes ? [`- Notes / Test Results: ${sanitizeForAiExport(j.notes)}`] : []),
        '',
      );
    }
  }

  lines.push('## 4. Associated Media (Captions, Alt Text & Provenance)', '');
  if (bundle.mediaItems.length === 0) {
    lines.push('_No media attached._', '');
  } else {
    for (const m of bundle.mediaItems) {
      lines.push(
        `- **${m.title}** (${m.status})`,
        `  - Alt Text: ${m.alt || 'Missing alt text'}`,
        ...(m.credit ? [`  - Provenance / Credit: ${m.credit}`] : []),
        ...(m.sha256 ? [`  - SHA-256: \`${m.sha256}\``] : []),
      );
    }
    lines.push('');
  }

  return lines.join('\n');
}

export function buildAiReviewClipboardText(bundle: StoryExportBundle): string {
  return [
    AI_EDITORIAL_PROMPT,
    '---',
    EDITORIAL_STYLE_GUIDE,
    '---',
    formatStoryAiReviewMarkdown(bundle),
  ].join('\n\n');
}

export function safeZipSegment(input: string, fallback: string): string {
  const s = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50);
  return s || fallback;
}

export function createBaseAiZipFiles(bundles: StoryExportBundle[]): ZipInputFile[] {
  const files: ZipInputFile[] = [
    { name: 'AI_EDITORIAL_PROMPT.md', data: AI_EDITORIAL_PROMPT },
    { name: 'STYLE_GUIDE.md', data: EDITORIAL_STYLE_GUIDE },
  ];

  const reviewSections: string[] = [
    `# Daily Deploy Studio — AI Editorial Review Export`,
    `Exported at: ${new Date().toISOString()}`,
    `Stories included: ${bundles.length}`,
    '',
  ];

  for (const bundle of bundles) {
    const storySlug = safeZipSegment(bundle.story.title, bundle.story.pageId.slice(0, 8));
    const md = formatStoryAiReviewMarkdown(bundle);
    reviewSections.push(md, '---', '');
    files.push({ name: `stories/${storySlug}/REVIEW.md`, data: md });

    for (const v of bundle.variants) {
      const plat = safeZipSegment(v.platform, 'platform');
      const vName = safeZipSegment(v.slug || v.title, 'post');
      files.push({
        name: `stories/${storySlug}/${plat}-${vName}.md`,
        data: `# ${v.title}\n\nPlatform: ${v.platform}\nStatus: ${v.status}\nDue: ${v.dueAt || 'Unscheduled'}\n\n${v.markdown}\n`,
      });
    }
  }

  files.push({ name: 'REVIEW_PACKAGE.md', data: reviewSections.join('\n') });
  return files;
}
