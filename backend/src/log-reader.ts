import { open, readdir } from 'node:fs/promises';

export type ConnectorLogEntry = { occurredAt: string; type: 'INFO' | 'WARNING' | 'ERROR'; text: string };

const ipv4Pattern = /\b(?:\d{1,3}\.){3}\d{1,3}(?::\d{1,5})?\b/g;
const ipv6BracketPattern = /\[[0-9a-fA-F:]{2,}\](?::\d{1,5})?/g;
const mcColorPattern = /§[0-9a-fk-orx]/gi;
const controlPattern = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g;
const linePattern = /^\[(\d{2}):(\d{2}):(\d{2})\]\s+\[[^/\]]+\/([A-Z]+)\]:\s*(.*)$/;

export function scrubLogText(raw: string, maxLength = 240): string {
  const cleaned = raw
    .replace(mcColorPattern, '')
    .replace(ipv6BracketPattern, '[redacted-ip]')
    .replace(ipv4Pattern, '[redacted-ip]')
    .replace(controlPattern, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return [...cleaned].slice(0, maxLength).join('');
}

function mapLevel(level: string): 'INFO' | 'WARNING' | 'ERROR' {
  if (level === 'WARN' || level === 'WARNING') return 'WARNING';
  if (level === 'ERROR' || level === 'FATAL' || level === 'SEVERE') return 'ERROR';
  return 'INFO';
}

function resolveLogTimestamp(hours: number, minutes: number, seconds: number, now: Date): string {
  const candidate = new Date(now.getTime());
  candidate.setHours(hours, minutes, seconds, 0);
  // Handle midnight rollover so yesterday's 23:59 line at 00:01 isn't stamped in the future.
  if (candidate.getTime() > now.getTime() + 60000) {
    candidate.setDate(candidate.getDate() - 1);
  }
  return candidate.toISOString();
}

export function parseLogLines(raw: string, maxLines = 30, now = new Date()): ConnectorLogEntry[] {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const entries: ConnectorLogEntry[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const match = linePattern.exec(trimmed);
    if (match) {
      const text = scrubLogText(match[5] ?? '');
      if (!text) continue;
      entries.push({
        occurredAt: resolveLogTimestamp(Number(match[1]), Number(match[2]), Number(match[3]), now),
        type: mapLevel(match[4]!),
        text
      });
    } else if (entries.length > 0 && /^(\t|Caused by:|at |java\.|net\.|org\.)/.test(trimmed)) {
      const text = scrubLogText(trimmed);
      if (text) {
        entries.push({ occurredAt: entries.at(-1)!.occurredAt, type: 'ERROR', text });
      }
    }
  }
  return entries.slice(-maxLines);
}

// Read only the final tail bytes of logs/latest.log (never loads large files into memory).
export async function readRecentLogs(logFilePath: string, maxLines = 30, maxBytes = 16384): Promise<ConnectorLogEntry[] | null> {
  try {
    const handle = await open(logFilePath, 'r');
    try {
      const info = await handle.stat();
      if (!info.isFile()) return null;
      const size = Math.min(info.size, maxBytes);
      if (size === 0) return [];
      const offset = Math.max(0, info.size - size);
      const buffer = Buffer.alloc(size);
      const { bytesRead } = await handle.read(buffer, 0, size, offset);
      let text = buffer.subarray(0, bytesRead).toString('utf8');
      // If we started mid-line, drop the partial first line.
      if (offset > 0) {
        const firstBreak = text.indexOf('\n');
        text = firstBreak >= 0 ? text.slice(firstBreak + 1) : '';
      }
      return parseLogLines(text, maxLines);
    } finally {
      await handle.close();
    }
  } catch {
    return null;
  }
}

export async function readPluginList(pluginsDir: string, maxItems = 50): Promise<string[] | null> {
  try {
    const entries = await readdir(pluginsDir, { withFileTypes: true });
    const names = entries
      .filter(entry => entry.isFile() && /\.jar$/i.test(entry.name))
      .map(entry => entry.name.replace(/\.jar$/i, '').replace(controlPattern, '').trim().slice(0, 60))
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b));
    return [...new Set(names)].slice(0, maxItems);
  } catch {
    return null;
  }
}
