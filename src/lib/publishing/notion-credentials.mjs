import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { parseEnv } from 'node:util';

function decryptVaultWithShell(shellName, vaultPath) {
  const psScript = [
    "$ErrorActionPreference='Stop'",
    `$s=Get-Content -Raw -LiteralPath '${vaultPath.replaceAll("'", "''")}'`,
    '$v=ConvertTo-SecureString ($s.Trim())',
    "Write-Output ([Net.NetworkCredential]::new('', $v).Password)",
  ].join(';');

  return execFileSync(shellName, ['-NoProfile', '-NonInteractive', '-Command', psScript], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
}

/**
 * Loads Notion credentials safely from:
 * 1. Existing process.env
 * 2. Local .env file (via process.loadEnvFile)
 * 3. Optional Windows DPAPI vault from DeveloperIntelligence (ONLY when allowLocalVault is true, never in CI/prod)
 *
 * Never prints or returns raw tokens in diagnostic outputs.
 * @param {{ allowLocalVault?: boolean, cwd?: string, env?: NodeJS.ProcessEnv }} [options]
 * @returns {{
 *   token: string | null,
 *   publicationsDbId: string | null,
 *   parentPageId: string | null,
 *   source: string,
 *   diagnosticError: string | null
 * }}
 */
export function resolveNotionCredentials(options = {}) {
  const { allowLocalVault = false, cwd = process.cwd(), env = process.env } = options;
  let diagnosticError = null;

  const envFilePath = path.join(cwd, '.env');
  if (fs.existsSync(envFilePath) && typeof process.loadEnvFile === 'function') {
    try {
      process.loadEnvFile(envFilePath);
    } catch (err) {
      diagnosticError = `Failed to parse .env file: ${err instanceof Error ? err.message : String(err)}`;
    }
  }

  let source = env.NOTION_TOKEN ? 'env' : 'none';

  if (
    allowLocalVault &&
    !env.CI &&
    process.platform === 'win32' &&
    (!env.NOTION_TOKEN || (!env.NOTION_PUBLICATIONS_DB_ID && !env.NOTION_PARENT_PAGE_ID))
  ) {
    const localAppData = env.LOCALAPPDATA;
    if (!localAppData) {
      diagnosticError = 'LOCALAPPDATA environment variable is not set; cannot locate local DPAPI vault';
    } else {
      const vaultPath = path.join(localAppData, 'DeveloperIntelligence', 'notion.dpapi');
      if (!fs.existsSync(vaultPath)) {
        diagnosticError = `Local DPAPI credential vault not found at ${vaultPath}`;
      } else {
        let decrypted = null;
        const shellErrors = [];
        for (const shell of ['pwsh.exe', 'powershell.exe']) {
          try {
            decrypted = decryptVaultWithShell(shell, vaultPath);
            break;
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            shellErrors.push(`${shell}: ${msg.split(/\r?\n/)[0]}`);
          }
        }

        if (decrypted === null) {
          diagnosticError = `Failed to decrypt local DPAPI vault (${shellErrors.join(' | ')})`;
        } else {
          let parsed;
          try {
            parsed = parseEnv(decrypted.trim());
          } catch (err) {
            parsed = null;
            diagnosticError = `Malformed credentials in local DPAPI vault: ${err instanceof Error ? err.message : String(err)}`;
          }

          if (parsed) {
            if (!parsed.NOTION_TOKEN) {
              diagnosticError = 'Malformed local DPAPI vault: NOTION_TOKEN is missing or empty';
            } else {
              env.NOTION_TOKEN ||= parsed.NOTION_TOKEN;
              env.NOTION_PARENT_PAGE_ID ||= parsed.NOTION_PARENT_PAGE_ID || '';
              if (parsed.NOTION_PUBLICATIONS_DB_ID) {
                env.NOTION_PUBLICATIONS_DB_ID ||= parsed.NOTION_PUBLICATIONS_DB_ID;
              }
              source = 'local-dpapi-vault';
              diagnosticError = null;
            }
          }
        }
      }
    }
  }

  if (!env.NOTION_TOKEN && !diagnosticError) {
    diagnosticError = 'NOTION_TOKEN is not configured in .env, environment, or local vault';
  }

  return {
    token: env.NOTION_TOKEN || null,
    publicationsDbId: env.NOTION_PUBLICATIONS_DB_ID || null,
    parentPageId: env.NOTION_PARENT_PAGE_ID || null,
    source,
    diagnosticError,
  };
}

/**
 * Discovers the "Daily Deploy Publications" database ID under NOTION_PARENT_PAGE_ID.
 * @param {string} token
 * @param {string} parentPageId
 * @param {typeof fetch} [fetchImpl]
 * @returns {Promise<string>}
 */
export async function discoverPublicationsDbId(token, parentPageId, fetchImpl = globalThis.fetch) {
  if (!token) throw new Error('NOTION_TOKEN is required to discover databases');
  if (!parentPageId) throw new Error('NOTION_PARENT_PAGE_ID is required when NOTION_PUBLICATIONS_DB_ID is unset');

  let cursor;
  do {
    const qs = cursor ? `?page_size=100&start_cursor=${encodeURIComponent(cursor)}` : '?page_size=100';
    const res = await fetchImpl(`https://api.notion.com/v1/blocks/${parentPageId}/children${qs}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        'Notion-Version': '2022-06-28',
        'Content-Type': 'application/json',
      },
    });
    if (res.status === 401 || res.status === 403) {
      throw new Error(`Notion API authentication failed (${res.status}): check NOTION_TOKEN permissions and page connection`);
    }
    if (!res.ok) {
      throw new Error(`Failed to inspect Notion parent page (${res.status})`);
    }
    const data = await res.json();
    const match = (data.results || []).find(
      (b) => b.type === 'child_database' && b.child_database?.title === 'Daily Deploy Publications',
    );
    if (match?.id) {
      return match.id;
    }
    cursor = data.has_more ? data.next_cursor : undefined;
  } while (cursor);

  throw new Error('Could not find "Daily Deploy Publications" database under NOTION_PARENT_PAGE_ID');
}
