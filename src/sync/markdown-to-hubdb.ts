#!/usr/bin/env ts-node
/**
 * Sync learning modules from Git (markdown) to HubDB
 *
 * This script:
 * 1. Reads all modules from content/modules/
 * 2. Parses markdown + frontmatter
 * 3. Converts to HTML
 * 4. Upserts to HubDB table
 * 5. Publishes table
 *
 * Usage: npm run sync:content [-- --dry-run]
 */

import 'dotenv/config'; // Load .env file
import { readdir, readFile } from 'fs/promises';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { marked } from 'marked';
import matter from 'gray-matter';
import { getHubSpotClient } from '../shared/hubspot.js';
import { unrelatedDraftPaths } from './draft-state.js';
import type { ModuleMedia } from '../shared/types.js';

// ES module compatibility: get __dirname equivalent
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Configure marked for better code block handling
marked.setOptions({
  gfm: true, // GitHub Flavored Markdown
  breaks: false,
});

const TABLE_ID = process.env.HUBDB_MODULES_TABLE_ID;

interface ModuleFrontmatter {
  title: string;
  slug: string;
  difficulty: 'beginner' | 'intermediate' | 'advanced';
  estimated_minutes: number;
  version?: string;
  validated_on?: string;
  tags: string[];
  description: string;
  order?: number;
  archived?: boolean;
  social_image?: string;
  media?: ModuleMedia[];
}

// Helper: Sleep for specified milliseconds
function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// Helper: Check if error is Cloudflare rate limiting
function isCloudflareBlock(err: any): boolean {
  if (err.code === 403 && typeof err.body === 'string') {
    return err.body.includes('Cloudflare') || err.body.includes('cf-ray');
  }
  return false;
}

// Helper: Check if error is rate limiting
function isRateLimitError(err: any): boolean {
  if (err.code === 429) return true;
  if (isCloudflareBlock(err)) return true;
  if (err.message && err.message.includes('rate limit')) return true;
  return false;
}

// Helper: Retry with exponential backoff
async function retryWithBackoff<T>(
  fn: () => Promise<T>,
  maxRetries: number = 3,
  initialDelayMs: number = 2000
): Promise<T> {
  let lastError: any;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err: any) {
      lastError = err;

      // Don't retry if not a rate limit issue
      if (!isRateLimitError(err) && err.code !== 404) {
        throw err;
      }

      // Don't retry on last attempt
      if (attempt === maxRetries) {
        throw err;
      }

      // Calculate delay with exponential backoff: 2s, 4s, 8s, etc.
      const delayMs = initialDelayMs * Math.pow(2, attempt);

      if (isCloudflareBlock(err)) {
        console.log(`  ⏳ Cloudflare block detected, waiting ${delayMs/1000}s before retry ${attempt + 1}/${maxRetries}...`);
      } else {
        console.log(`  ⏳ Rate limit hit, waiting ${delayMs/1000}s before retry ${attempt + 1}/${maxRetries}...`);
      }

      await sleep(delayMs);
    }
  }

  throw lastError;
}

async function readAllRows(hubspot: ReturnType<typeof getHubSpotClient>, table: string, draft: boolean) {
  const rows: any[] = [];
  const seen = new Set<string>();
  let after: string | undefined;
  do {
    const page = await retryWithBackoff(() => draft
      ? hubspot.cms.hubdb.rowsApi.readDraftTableRows(table, undefined, after, 100)
      : hubspot.cms.hubdb.rowsApi.getTableRows(table, undefined, after, 100));
    rows.push(...page.results);
    after = page.paging?.next?.after;
    if (after) {
      if (seen.has(after)) throw new Error('HubDB row pagination repeated a cursor');
      seen.add(after);
    }
  } while (after);
  return rows;
}

async function syncModules(dryRun: boolean = false, selectedSlugs: string[] = []) {
  console.log('🔄 Starting module sync to HubDB...\n');
  if (selectedSlugs.some(slug => !/^[a-z0-9-]+$/.test(slug))) {
    throw new Error('Module slugs must contain only lowercase letters, digits, and hyphens');
  }

  if (dryRun) {
    console.log('🧪 Dry run enabled — HubDB updates will be skipped.\n');
  } else if (!TABLE_ID) {
    throw new Error('HUBDB_MODULES_TABLE_ID environment variable not set');
  }

  const modulesDir = join(process.cwd(), 'content/modules');
  const moduleDirs = await readdir(modulesDir, { withFileTypes: true });
  const allModules = moduleDirs.filter(d => d.isDirectory()).map(d => d.name);
  const missing = selectedSlugs.filter(slug => !allModules.includes(slug));
  if (missing.length) throw new Error(`Unknown module slug(s): ${missing.join(', ')}`);
  const modules = selectedSlugs.length ? allModules.filter(slug => selectedSlugs.includes(slug)) : allModules;
  const hubspot = dryRun ? undefined : getHubSpotClient();

  // Discover archived modules directory (soft archive or delete per strategy)
  const archiveDirRel = process.env.SYNC_ARCHIVE_DIR || 'content/archive';
  const archiveStrategy = (process.env.SYNC_ARCHIVE_STRATEGY || 'tag').toLowerCase(); // 'tag' | 'delete'
  let archivedSlugs: string[] = [];
  try {
    const archiveDir = join(process.cwd(), archiveDirRel);
    const archiveDirs = await readdir(archiveDir, { withFileTypes: true });
    archivedSlugs = archiveDirs.filter(d => d.isDirectory()).map(d => d.name.toLowerCase());
    if (archivedSlugs.length) console.log(`Found ${archivedSlugs.length} archived module(s) in ${archiveDirRel}: ${archivedSlugs.join(', ')}`);
  } catch {
    // no archive directory
  }

  console.log(`Found ${modules.length} modules to sync:\n`);

  // Fetch all existing rows once at the start
  let existingRows: any[] = [];
  if (!dryRun) {
    console.log('📥 Fetching existing HubDB rows...');
    existingRows = await readAllRows(hubspot!, TABLE_ID!, false);
    console.log(`   Found ${existingRows.length} existing rows\n`);
    if (selectedSlugs.length) {
      const draftRows = await readAllRows(hubspot!, TABLE_ID!, true);
      const pending = unrelatedDraftPaths(existingRows, draftRows, selectedSlugs);
      if (pending.length) throw new Error(`Unpublished HubDB drafts exist before scoped sync: ${pending.join(', ')}`);
    }
  }


  let successCount = 0;
  let failCount = 0;

  for (let i = 0; i < modules.length; i++) {
    const moduleSlug = modules[i];

    try {
      // Read README.md
      const readmePath = join(modulesDir, moduleSlug, 'README.md');
      const fileContent = await readFile(readmePath, 'utf-8');

      // Parse frontmatter + markdown content
      const { data: frontmatter, content: markdown } = matter(fileContent);
      const fm = frontmatter as ModuleFrontmatter;
      const mediaItems = normalizeMedia((frontmatter as any).media);

      // Read optional meta.json for prerequisites and learning objectives
      let metaData: any = null;
      try {
        const metaPath = join(modulesDir, moduleSlug, 'meta.json');
        const metaContent = await readFile(metaPath, 'utf-8');
        metaData = JSON.parse(metaContent);
      } catch {
        // meta.json is optional
      }

      // Read optional completion.json (CompletionTask declarations for the module)
      let completionTasksJson = '';
      let awardsCertificate = false;
      try {
        const completionPath = join(modulesDir, moduleSlug, 'completion.json');
        const completionContent = await readFile(completionPath, 'utf-8');
        const completionData = JSON.parse(completionContent);
        completionTasksJson = JSON.stringify(completionData.completion_tasks ?? []);
        awardsCertificate = completionData.awards_certificate ?? false;
      } catch {
        // completion.json is optional; absence treated as no tasks declared
      }

      // Read optional quiz.json (quiz questions with correct answers — server-side only)
      // IMPORTANT: quiz.json contains correct answers and must NEVER be served to the client.
      // It is synced to HubDB quiz_schema_json and read only by the Lambda grading endpoint.
      let quizSchemaJson = '';
      try {
        const quizPath = join(modulesDir, moduleSlug, 'quiz.json');
        const quizContent = await readFile(quizPath, 'utf-8');
        JSON.parse(quizContent); // validate JSON before storing
        quizSchemaJson = quizContent.trim();
      } catch {
        // quiz.json is optional; absence means no graded quiz for this module
      }

      // Convert markdown to HTML
      let html = await marked(markdown);
      const stripH1 = (process.env.SYNC_STRIP_LEADING_H1 || 'true').toLowerCase() === 'true';
      if (stripH1) {
        html = html.replace(/^\s*<h1[^>]*>[\s\S]*?<\/h1>\s*/i, '');
      }

      // Insert a plain-text sentinel immediately before the <h2>Assessment</h2>
      // heading so the shadow module-page HubL template can split on it without
      // using HTML angle-bracket characters inside a HubL {% %} expression block
      // (HubSpot's template engine rejects HTML in logic-block string literals).
      // The sentinel is stripped from rendered output when the template takes
      // content_parts|first — the Assessment block and everything after it is discarded.
      html = html.replace('<h2>Assessment</h2>', 'HHL_ASSESSMENT_SPLIT<h2>Assessment</h2>');

      // Map difficulty to HubDB SELECT option format
      const difficultyMap: Record<string, any> = {
        'beginner': { id: '1', name: 'beginner', type: 'option' },
        'intermediate': { id: '2', name: 'intermediate', type: 'option' },
        'advanced': { id: '3', name: 'advanced', type: 'option' }
      };
      const difficultyValue = difficultyMap[fm.difficulty || 'beginner'] || difficultyMap['beginner'];

      // Prepare HubDB row
      // Note: 'name' and 'path' are row-level fields for dynamic pages
      // 'path' maps to hs_path (URL slug), 'name' maps to hs_name (Name/display title)
      // Build tags, ensure 'archived' tag is present if front matter marks archived
      let tagsCsv = Array.isArray(fm.tags) ? fm.tags.join(',') : '';
      if (fm.archived) {
        const tagsSet = new Set(tagsCsv.split(',').map(t => t.trim()).filter(Boolean));
        tagsSet.add('archived');
        tagsCsv = Array.from(tagsSet).join(',');
      }

      // Prepare prerequisites JSON
      let prerequisitesJson = '';
      if (metaData && metaData.prerequisites && Array.isArray(metaData.prerequisites)) {
        prerequisitesJson = JSON.stringify(metaData.prerequisites);
      }

      const values: Record<string, any> = {
        // NO 'title' here - it's in 'name' at row level!
        // Removed slug column - use row.path (hs_path) instead
        meta_description: fm.description || '', // SEO meta description (for metadata mapping)
        difficulty: difficultyValue, // Use option object for SELECT field
        estimated_minutes: fm.estimated_minutes || 30,
        tags: tagsCsv,
        full_content: html,
        display_order: fm.order || 999,
        social_image_url: fm.social_image || '',
        prerequisites_json: prerequisitesJson,
        // Completion framework fields (shadow-only consumers; safe to populate for all stages)
        completion_tasks_json: completionTasksJson,
        // quiz_schema_json contains correct answers — server-side read only; never exposed to client
        quiz_schema_json: quizSchemaJson,
        // Certificate eligibility flag — HubDB BOOLEAN columns require 1/0 integers, not JS booleans
        awards_certificate: awardsCertificate ? 1 : 0
      };

      if (mediaItems.length) {
        values.media_json = {
          items: mediaItems,
          version: '1.0.0'
        };
      }

      const row = {
        name: fm.title, // Maps to hs_name (Name column) - this is the display title!
        path: (fm.slug || moduleSlug).toLowerCase(), // Maps to hs_path (Page Path) - must be lowercase
        childTableId: 0, // Required for API compatibility
        values
      };

      // Find existing row by path (hs_path field)
      if (dryRun) {
        console.log(`  • [dry-run] ${fm.title}`);
        successCount++;
        continue;
      }

      const existingRow = existingRows.find((r: any) => r.path === row.path);

      // Try to update existing row, create if doesn't exist (with retry)
      await retryWithBackoff(async () => {
        if (existingRow) {
          // Update existing row using its numeric ID
          await hubspot!.cms.hubdb.rowsApi.updateDraftTableRow(
            TABLE_ID!,
            String(existingRow.id), // numeric id -> string
            row as any
          );
          console.log(`  ✓ Updated: ${fm.title}`);
        } else {
          // Row doesn't exist, create it
          await hubspot!.cms.hubdb.rowsApi.createTableRow(
            TABLE_ID!,
            row as any
          );
          console.log(`  ✓ Created: ${fm.title}`);
        }
      });

      successCount++;

      // Add delay between modules to avoid rate limits (except after last module)
      if (i < modules.length - 1) {
        await sleep(1500); // 1.5 second delay between modules
      }

    } catch (err: any) {
      failCount++;

      console.error(`  ✗ Failed to sync ${moduleSlug}:`);
      console.error(`     Error code: ${err.code}`);
      console.error(`     Message: ${err.message}`);

      if (err.body) {
        if (typeof err.body === 'object') {
          console.error(`     Body:`, JSON.stringify(err.body, null, 2));
        } else if (typeof err.body === 'string') {
          // For Cloudflare HTML responses, just show first 500 chars
          const bodyPreview = err.body.substring(0, 500);
          if (err.body.includes('Cloudflare')) {
            console.error(`     Body: [Cloudflare block page - ${err.body.length} chars]`);
          } else {
            console.error(`     Body preview:`, bodyPreview);
          }
        }
      }
    }
  }

  if (failCount) throw new Error(`${failCount} module(s) failed to sync; table was not published`);

  if (!dryRun && selectedSlugs.length) {
    const publishedRows = await readAllRows(hubspot!, TABLE_ID!, false);
    const draftRows = await readAllRows(hubspot!, TABLE_ID!, true);
    const unrelated = unrelatedDraftPaths(publishedRows, draftRows, selectedSlugs);
    if (unrelated.length) throw new Error(`Unrelated HubDB drafts appeared during scoped sync: ${unrelated.join(', ')}`);
  }

  // Optionally delete or archive HubDB rows that no longer exist in content/modules
  const deleteMissing = selectedSlugs.length === 0 && (process.env.SYNC_DELETE_MISSING || 'true').toLowerCase() === 'true';
  if (!dryRun && deleteMissing) {
    const contentSlugs = new Set(modules.map((m) => m.toLowerCase()));
    const toDelete = existingRows.filter((r: any) => !contentSlugs.has((r.path || '').toLowerCase()));
    if (toDelete.length) {
      // Partition into archived vs actual deletes, based on content/archive
      const wantsArchive = toDelete.filter((r: any) => archivedSlugs.includes(String(r.path || '').toLowerCase()));
      const realDeletes = toDelete.filter((r: any) => !archivedSlugs.includes(String(r.path || '').toLowerCase()));

      if (wantsArchive.length) {
        if (archiveStrategy === 'delete') {
          console.log(`\n🗑️  Deleting ${wantsArchive.length} archived row(s) (SYNC_ARCHIVE_STRATEGY=delete)...`);
          for (const r of wantsArchive) {
            try {
              await retryWithBackoff(async () => {
                await hubspot!.cms.hubdb.rowsApi.purgeDraftTableRow(TABLE_ID!, String(r.id));
              });
              console.log(`  • Deleted (archived dir): ${r.path}`);
            } catch (err: any) {
              console.error(`  ✗ Failed to delete ${r.path || r.id}: ${err.message}`);
            }
          }
        } else {
          console.log(`\n📦 Marking ${wantsArchive.length} row(s) as archived (soft-hide via tags)...`);
          for (const r of wantsArchive) {
            try {
              const currentTags = ((r.values && r.values.tags) || '').split(',').map((t: string) => t.trim()).filter(Boolean);
              if (!currentTags.map((t: string) => t.toLowerCase()).includes('archived')) currentTags.push('archived');
              const update = {
                name: r.name,
                path: r.path,
                childTableId: 0,
                values: { ...(r.values || {}), tags: currentTags.join(',') }
              } as any;
              await retryWithBackoff(async () => {
              await hubspot!.cms.hubdb.rowsApi.updateDraftTableRow(TABLE_ID!, String(r.id), update);
              });
              console.log(`  • Archived (tagged): ${r.path}`);
            } catch (err: any) {
              console.error(`  ✗ Failed to tag archived ${r.path || r.id}: ${err.message}`);
            }
          }
        }
      }

      if (realDeletes.length) {
        console.log(`\n🗑️  Deleting ${realDeletes.length} HubDB row(s) not present in content/modules or archive...`);
        for (const r of realDeletes) {
          try {
            await retryWithBackoff(async () => {
              await hubspot!.cms.hubdb.rowsApi.purgeDraftTableRow(TABLE_ID!, String(r.id));
            });
            console.log(`  • Deleted: ${r.path || r.id}`);
          } catch (err: any) {
            console.error(`  ✗ Failed to delete ${r.path || r.id}: ${err.message}`);
          }
        }
      }

      // Publish after updates/deletions
      console.log('📤 Publishing HubDB table after updates...');
      await retryWithBackoff(async () => {
    await hubspot!.cms.hubdb.tablesApi.publishDraftTable(TABLE_ID!);
      });
    }
  } else if (dryRun) {
    console.log('\nℹ️  Dry run: skipped delete/archive checks.');
  } else {
    console.log('\nℹ️  SYNC_DELETE_MISSING=false – skipped deleting removed modules from HubDB.');
  }

  if (!dryRun) {
    // Publish table (with retry)
    console.log('\n📤 Publishing HubDB table...');
    await retryWithBackoff(async () => {
      await hubspot!.cms.hubdb.tablesApi.publishDraftTable(TABLE_ID!);
    });

    console.log('✅ Sync complete! Table published.\n');
  } else {
    console.log('\n✅ Dry run complete!');
  }
  console.log(`Summary: ${successCount} succeeded, ${failCount} failed\n`);
}

async function main() {
  const args = process.argv.slice(2);
  const unknown = args.filter(arg => arg !== '--dry-run' && !arg.startsWith('--module='));
  if (unknown.length) throw new Error(`Unknown sync argument(s): ${unknown.join(', ')}`);
  const envScope = process.env.SYNC_MODULE_SLUGS || '';
  const envSlugs = envScope.split(',').map(slug => slug.trim()).filter(Boolean);
  if (envScope.trim() && !envSlugs.length) throw new Error('SYNC_MODULE_SLUGS contains no module slugs');
  const selectedSlugs = [
    ...args.filter(arg => arg.startsWith('--module=')).map(arg => arg.slice('--module='.length).trim()),
    ...envSlugs,
  ];
  await syncModules(args.includes('--dry-run'), [...new Set(selectedSlugs)]);
}

main().catch(err => {
  console.error('❌ Sync failed:', err);
  process.exit(1);
});
function normalizeMedia(value: unknown): ModuleMedia[] {
  if (!Array.isArray(value)) return [];

  const media: ModuleMedia[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') continue;
    const raw = entry as Record<string, unknown>;
    const type = typeof raw.type === 'string' ? raw.type.toLowerCase() : '';
    const url = typeof raw.url === 'string' ? raw.url.trim() : '';
    const alt = typeof raw.alt === 'string' ? raw.alt.trim() : '';
    if ((type !== 'image' && type !== 'video') || !url || !alt) continue;

    const mediaItem: ModuleMedia = {
      type: type as ModuleMedia['type'],
      url,
      alt,
    };

    if (typeof raw.caption === 'string' && raw.caption.trim()) {
      mediaItem.caption = raw.caption.trim();
    }

    if (typeof raw.credit === 'string' && raw.credit.trim()) {
      mediaItem.credit = raw.credit.trim();
    }

    if (typeof raw.thumbnail_url === 'string' && raw.thumbnail_url.trim()) {
      mediaItem.thumbnail_url = raw.thumbnail_url.trim();
    }

    media.push(mediaItem);
  }

  return media;
}
