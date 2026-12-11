import { isHttpUrl } from '../middleware/validate.js';
import { dayStartUtc, safeTimeZone } from './streak.js';
import { normalizeTopics } from './topics.js';

const FORMULA_PREFIX_RE = /^[\s\u0000-\u001F]*[=+\-@\t\r]/;
const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;
const VALID_DIFFICULTIES = new Set(['easy', 'medium', 'hard']);
const VALID_STATUSES = new Set(['solved', 'revisit', 'stuck']);

export const CSV_EXPORT_HEADERS = [
  'title',
  'platform',
  'url',
  'difficulty',
  'topics',
  'status',
  'timeMinutes',
  'solvedAt',
  'notes',
];

/**
 * Guard against spreadsheet formula injection (CWE-1236) and RFC-4180 quote a CSV cell.
 */
export function escapeCsvCell(value) {
  let str = value == null ? '' : String(value);
  if (str.length > 0 && FORMULA_PREFIX_RE.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str) || str !== str.trim()) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Unescape one leading spreadsheet guard quote emitted during CSV export.
 */
function unescapeImportGuard(value) {
  const str = value == null ? '' : String(value);
  if (str.length >= 2 && str[0] === "'" && /^[=+\-@\t\r\s]/.test(str.slice(1))) {
    return str.slice(1);
  }
  return str;
}

export function serializeProblemsToCsv(problems) {
  const lines = [CSV_EXPORT_HEADERS.join(',')];
  for (const p of problems) {
    const row = [
      escapeCsvCell(p.title || ''),
      escapeCsvCell(p.platform || 'other'),
      escapeCsvCell(p.url || ''),
      escapeCsvCell(p.difficulty || 'medium'),
      escapeCsvCell(Array.isArray(p.topics) ? p.topics.join(', ') : ''),
      escapeCsvCell(p.status || 'solved'),
      escapeCsvCell(p.timeMinutes ?? 0),
      escapeCsvCell(p.solvedAt ? new Date(p.solvedAt).toISOString() : ''),
      escapeCsvCell(p.notes || ''),
    ];
    lines.push(row.join(','));
  }
  return lines.join('\r\n');
}

/**
 * RFC-4180 compliant CSV parser supporting CRLF/LF, BOM, quoted fields, and doubled quotes.
 */
export function parseCsv(text) {
  if (typeof text !== 'string') return [];
  const input = text.replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r') {
      if (input[i + 1] === '\n') i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  if (inQuotes) {
    const err = new Error('Malformed CSV: unclosed quoted field');
    err.statusCode = 400;
    throw err;
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

const HEADER_ALIASES = {
  title: 'title',
  name: 'title',
  platform: 'platform',
  url: 'url',
  link: 'url',
  difficulty: 'difficulty',
  topics: 'topics',
  tags: 'topics',
  status: 'status',
  timeminutes: 'timeMinutes',
  time_minutes: 'timeMinutes',
  time: 'timeMinutes',
  solvedat: 'solvedAt',
  solved_at: 'solvedAt',
  date: 'solvedAt',
  notes: 'notes',
  externalid: 'externalId',
  external_id: 'externalId',
};

export function parseImportRows(csvText, existingProblems, timezone) {
  const rows = parseCsv(csvText);
  if (rows.length < 2) {
    const err = new Error('CSV must contain a header row and at least one data row');
    err.statusCode = 400;
    throw err;
  }

  const rawHeaders = rows[0].map((h) => HEADER_ALIASES[h.trim().toLowerCase()] || null);
  if (!rawHeaders.includes('title')) {
    const err = new Error('CSV header must include a "title" column');
    err.statusCode = 400;
    throw err;
  }

  const tz = safeTimeZone(timezone);
  const existingKeys = new Set();
  const existingExternalKeys = new Set();
  for (const p of existingProblems) {
    const plat = (p.platform || 'other').trim().toLowerCase();
    existingKeys.add(`${(p.title || '').trim().toLowerCase()}::${plat}`);
    if (p.externalId) existingExternalKeys.add(`${plat}::${p.externalId}`);
  }

  const seenKeys = new Set();
  const seenExternalKeys = new Set();
  const previewRows = [];
  const validPayloads = [];
  let duplicateCount = 0;
  let errorCount = 0;

  const dataRows = rows.slice(1, 2001);
  dataRows.forEach((cols, idx) => {
    const rowNumber = idx + 2;
    const raw = {};
    rawHeaders.forEach((field, colIdx) => {
      if (field) raw[field] = unescapeImportGuard(cols[colIdx] ?? '');
    });

    const errors = [];
    const title = (raw.title || '').trim();
    if (!title) errors.push('Title is required');
    else if (title.length > 300) errors.push('Title must be 300 characters or fewer');

    const platform = (raw.platform || 'other').trim() || 'other';
    if (platform.length > 50) errors.push('Platform must be 50 characters or fewer');

    const url = (raw.url || '').trim();
    if (url && !isHttpUrl(url)) {
      errors.push('URL must use http:// or https://');
    }

    const diffRaw = (raw.difficulty || '').trim().toLowerCase();
    const difficulty = diffRaw || 'medium';
    if (!VALID_DIFFICULTIES.has(difficulty)) {
      errors.push(`Invalid difficulty "${raw.difficulty}" (expected easy, medium, or hard)`);
    }

    const statusRaw = (raw.status || '').trim().toLowerCase();
    const status = statusRaw || 'solved';
    if (!VALID_STATUSES.has(status)) {
      errors.push(`Invalid status "${raw.status}" (expected solved, revisit, or stuck)`);
    }

    const topics = normalizeTopics(
      (raw.topics || '')
        .split(/[;,]/)
        .map((t) => t.trim())
        .filter(Boolean)
    );
    if (topics.length > 30) errors.push('At most 30 topics allowed');
    if (topics.some((t) => t.length > 50)) errors.push('Each topic must be 50 characters or fewer');

    let timeMinutes = 0;
    const timeRaw = (raw.timeMinutes || '').trim();
    if (timeRaw !== '') {
      const parsedTime = Number(timeRaw);
      if (!Number.isFinite(parsedTime) || parsedTime < 0 || parsedTime > 100000) {
        errors.push(`Invalid timeMinutes "${raw.timeMinutes}"`);
      } else {
        timeMinutes = parsedTime;
      }
    }

    let solvedAt = new Date();
    const solvedRaw = (raw.solvedAt || '').trim();
    if (solvedRaw !== '') {
      const d = DATE_ONLY_RE.test(solvedRaw) ? dayStartUtc(solvedRaw, tz) : new Date(solvedRaw);
      if (Number.isNaN(d.getTime())) {
        errors.push(`Invalid solvedAt date "${raw.solvedAt}"`);
      } else {
        solvedAt = d;
      }
    }

    const notes = raw.notes || '';
    if (notes.length > 5000) errors.push('Notes must be 5000 characters or fewer');

    const externalId = (raw.externalId || '').trim() || undefined;
    if (externalId && externalId.length > 200) errors.push('externalId must be 200 characters or fewer');

    if (errors.length > 0) {
      errorCount += 1;
      previewRows.push({
        rowNumber,
        title: title || '(missing title)',
        platform,
        difficulty,
        status,
        topics,
        state: 'error',
        errors,
      });
      return;
    }

    const dedupKey = `${title.toLowerCase()}::${platform.toLowerCase()}`;
    const extKey = externalId ? `${platform.toLowerCase()}::${externalId}` : null;
    const isDuplicate =
      existingKeys.has(dedupKey) ||
      seenKeys.has(dedupKey) ||
      (extKey && (existingExternalKeys.has(extKey) || seenExternalKeys.has(extKey)));

    if (isDuplicate) {
      duplicateCount += 1;
      previewRows.push({
        rowNumber,
        title,
        platform,
        difficulty,
        status,
        topics,
        state: 'duplicate',
        errors: ['Duplicate problem (already exists or repeated in CSV)'],
      });
      return;
    }

    seenKeys.add(dedupKey);
    if (extKey) seenExternalKeys.add(extKey);

    const payload = {
      title,
      platform,
      url,
      difficulty,
      topics,
      status,
      timeMinutes,
      notes,
      solvedAt,
      source: 'manual',
      ...(externalId ? { externalId } : {}),
    };
    validPayloads.push(payload);
    previewRows.push({
      rowNumber,
      title,
      platform,
      difficulty,
      status,
      topics,
      state: 'valid',
      errors: [],
    });
  });

  return {
    totalRows: dataRows.length,
    validCount: validPayloads.length,
    duplicateCount,
    errorCount,
    truncated: rows.length - 1 > 2000,
    rows: previewRows,
    validPayloads,
  };
}
