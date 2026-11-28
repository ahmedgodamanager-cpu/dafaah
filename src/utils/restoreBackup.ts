/**
 * Pure, isomorphic Firestore backup snapshot validator & dry-run restore planner (Phase 4).
 *
 * Supports:
 * 1. Phase 0 REST API 8-file JSON snapshot bundles:
 *    - `{ "clients.json": { documents: [...] }, "users.json": { documents: [...] }, ... }`
 *    - or `{ files: { "clients.json": { documents: [...] }, ... } }`
 *    - or `{ collections: { clients: { documents: [...] }, ... } }`
 * 2. In-app Admin browser snapshots (sanitized):
 *    - `{ app: "Account CRM", format: "sanitized_browser_snapshot", collections: { clients: [...], ... } }`
 *
 * SECURITY & SAFETY INVARIANTS:
 * - Dry-run is ALWAYS the default.
 * - Malformed snapshots (invalid JSON, bad structure, missing doc IDs/names, prototype pollution keys)
 *   are strictly refused with structured errors.
 * - Browser snapshots contain `{ present, encrypted }` password markers instead of secret values;
 *   the planner explicitly marks those credential slots as preserved/skipped so a browser snapshot
 *   NEVER overwrites real stored passwords.
 * - Real restore testing against a live database happens ONLY on a staging environment (Phase 5)
 *   after taking a fresh backup first.
 */

export const EXPECTED_BACKUP_COLLECTIONS = [
  'clients',
  'users',
  'notifications',
  'presence',
  'auditLogs',
  'portals',
  'clients_tasks',
  'clients_activities',
] as const;

export type ExpectedBackupCollection = (typeof EXPECTED_BACKUP_COLLECTIONS)[number];

export interface NormalizedRestoreDocument {
  collection: string;
  /** Full Firestore document path (e.g. `clients/abc` or `clients/abc/tasks/t1`). */
  docPath: string;
  id: string;
  parentClientId?: string;
  data: Record<string, unknown>;
  /** True when the document contains browser-backup password markers `{ present, encrypted }`. */
  hasPasswordMarkers: boolean;
}

export interface CollectionValidationSummary {
  collection: string;
  fileName: string;
  documentCount: number;
  isExpected: boolean;
  isSubcollection: boolean;
  passwordMarkerDocs: number;
}

export interface SnapshotValidationResult {
  valid: boolean;
  format: 'rest_api_snapshot' | 'in_app_snapshot' | 'unknown';
  sanitizedBrowserSnapshot: boolean;
  errors: string[];
  warnings: string[];
  totalDocuments: number;
  collections: CollectionValidationSummary[];
  missingCollections: string[];
  extraCollections: string[];
  documentsByCollection: Record<string, NormalizedRestoreDocument[]>;
  manifest?: Record<string, unknown>;
}

export type PlannedOperationAction = 'create' | 'update' | 'skip';

export interface PlannedDocumentOperation {
  collection: string;
  docPath: string;
  id: string;
  action: PlannedOperationAction;
  reason?: string;
  preservesCredentials?: boolean;
}

export interface CollectionRestorePlan {
  collection: string;
  total: number;
  create: number;
  update: number;
  skip: number;
  preserveCredentialMarkers: number;
}

export interface DryRunRestorePlan {
  dryRun: true;
  generatedAt: string;
  format: SnapshotValidationResult['format'];
  sanitizedBrowserSnapshot: boolean;
  existingStateChecked: boolean;
  warningAr: string;
  warningEn: string;
  stagingNoteAr: string;
  stagingNoteEn: string;
  totalDocuments: number;
  counts: {
    create: number;
    update: number;
    skip: number;
  };
  perCollection: CollectionRestorePlan[];
  sampleOperations: PlannedDocumentOperation[];
  warnings: string[];
}

const FORBIDDEN_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const SUBCOLLECTION_MAP: Record<string, string> = {
  clients_tasks: 'tasks',
  clients_activities: 'activities',
  clients_dailyActivations: 'dailyActivations',
};

function hasForbiddenKeysDeep(value: unknown, depth = 0): boolean {
  if (depth > 30 || value === null || value === undefined || typeof value !== 'object') {
    return false;
  }
  if (Array.isArray(value)) {
    return value.some((item) => hasForbiddenKeysDeep(item, depth + 1));
  }
  for (const key of Object.keys(value as Record<string, unknown>)) {
    if (FORBIDDEN_OBJECT_KEYS.has(key)) return true;
    if (hasForbiddenKeysDeep((value as Record<string, unknown>)[key], depth + 1)) return true;
  }
  return false;
}

function isPasswordMarkerObject(val: unknown): boolean {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return false;
  const keys = Object.keys(val as Record<string, unknown>);
  return (
    keys.length === 2 &&
    keys.includes('present') &&
    keys.includes('encrypted') &&
    typeof (val as Record<string, unknown>).present === 'boolean' &&
    typeof (val as Record<string, unknown>).encrypted === 'boolean'
  );
}

function containsPasswordMarkersDeep(val: unknown, depth = 0): boolean {
  if (depth > 20 || val === null || val === undefined || typeof val !== 'object') return false;
  if (isPasswordMarkerObject(val)) return true;
  if (Array.isArray(val)) {
    return val.some((item) => containsPasswordMarkersDeep(item, depth + 1));
  }
  return Object.values(val as Record<string, unknown>).some((child) =>
    containsPasswordMarkersDeep(child, depth + 1)
  );
}

/**
 * Decodes a single Firestore REST API Value object into a plain JavaScript value.
 */
export function decodeFirestoreRestValue(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object') return raw;
  const v = raw as Record<string, unknown>;

  if ('stringValue' in v) return String(v.stringValue ?? '');
  if ('booleanValue' in v) return Boolean(v.booleanValue);
  if ('nullValue' in v) return null;
  if ('integerValue' in v) {
    const n = Number(v.integerValue);
    return Number.isNaN(n) ? v.integerValue : n;
  }
  if ('doubleValue' in v) {
    const n = Number(v.doubleValue);
    return Number.isNaN(n) ? v.doubleValue : n;
  }
  if ('timestampValue' in v) return String(v.timestampValue ?? '');
  if ('bytesValue' in v) return String(v.bytesValue ?? '');
  if ('referenceValue' in v) return String(v.referenceValue ?? '');
  if ('geoPointValue' in v) return v.geoPointValue;
  if ('arrayValue' in v) {
    const arrObj = v.arrayValue as { values?: unknown[] } | undefined;
    const vals = Array.isArray(arrObj?.values) ? arrObj.values : [];
    return vals.map(decodeFirestoreRestValue);
  }
  if ('mapValue' in v) {
    const mapObj = v.mapValue as { fields?: Record<string, unknown> } | undefined;
    return decodeFirestoreRestFields(mapObj?.fields || {});
  }

  return raw;
}

/** Decodes a Firestore REST API `fields` map into a plain JS object. */
export function decodeFirestoreRestFields(
  fields: Record<string, unknown> | undefined
): Record<string, unknown> {
  if (!fields || typeof fields !== 'object') return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) {
    if (FORBIDDEN_OBJECT_KEYS.has(k)) continue;
    out[k] = decodeFirestoreRestValue(v);
  }
  return out;
}

/** Extracts relative Firestore document path after `/documents/` from a REST resource name. */
export function extractRelativeDocPath(restName: string): string | null {
  const marker = '/documents/';
  const idx = restName.indexOf(marker);
  if (idx === -1) return null;
  const rel = restName.slice(idx + marker.length).replace(/^\/+|\/+$/g, '');
  if (!rel) return null;
  const segments = rel.split('/');
  // Valid Firestore document paths always have an even number of segments (collection/doc[/sub/doc])
  if (segments.length < 2 || segments.length % 2 !== 0) return null;
  if (segments.some((s) => !s || s === '.' || s === '..')) return null;
  return rel;
}

function normalizeCollectionKey(rawKey: string): string {
  return rawKey.trim().replace(/\.json$/i, '');
}

function parseRawSnapshotInput(rawInput: unknown): {
  ok: boolean;
  parsed?: Record<string, unknown>;
  error?: string;
} {
  if (typeof rawInput === 'string') {
    const trimmed = rawInput.trim();
    if (!trimmed) {
      return { ok: false, error: 'الملف أو النص فارغ (Empty snapshot input).' };
    }
    try {
      const parsed = JSON.parse(trimmed);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return {
          ok: false,
          error: 'بنية اللقطة غير صالحة: يجب أن يكون الجذر كائن JSON (Root must be a JSON object).',
        };
      }
      return { ok: true, parsed: parsed as Record<string, unknown> };
    } catch (err) {
      return {
        ok: false,
        error: `فشل تحليل ملف JSON: ${(err as Error)?.message || 'Invalid JSON syntax'}`,
      };
    }
  }

  if (!rawInput || typeof rawInput !== 'object' || Array.isArray(rawInput)) {
    return {
      ok: false,
      error: 'بنية اللقطة غير صالحة: يجب تمرير كائن JSON صالح (Invalid snapshot payload).',
    };
  }

  return { ok: true, parsed: rawInput as Record<string, unknown> };
}

/**
 * Validates a backup snapshot (Phase 0 REST API 8-file bundle OR in-app sanitized snapshot).
 * Strictly refuses malformed payloads and reports exact counts per collection.
 */
export function validateBackupSnapshot(rawInput: unknown): SnapshotValidationResult {
  const emptyResult = (errors: string[]): SnapshotValidationResult => ({
    valid: false,
    format: 'unknown',
    sanitizedBrowserSnapshot: false,
    errors,
    warnings: [],
    totalDocuments: 0,
    collections: [],
    missingCollections: [...EXPECTED_BACKUP_COLLECTIONS],
    extraCollections: [],
    documentsByCollection: {},
  });

  const parsedStep = parseRawSnapshotInput(rawInput);
  if (!parsedStep.ok || !parsedStep.parsed) {
    return emptyResult([parsedStep.error || 'Malformed snapshot input']);
  }

  const root = parsedStep.parsed;

  if (hasForbiddenKeysDeep(root)) {
    return emptyResult([
      'تم رفض اللقطة لاحتوائها على مفاتيح غير آمنة (__proto__ / constructor / prototype).',
    ]);
  }

  // Unwrap `{ files: {...} }` or `{ collections: {...} }` or accept top-level map of `<name>.json`
  let collectionEntries: Record<string, unknown> = {};
  let detectedFormat: SnapshotValidationResult['format'] = 'unknown';
  let sanitizedBrowserSnapshot = Boolean(root.sanitized === true || root.format === 'sanitized_browser_snapshot');
  let manifest: Record<string, unknown> | undefined =
    root.manifest && typeof root.manifest === 'object' && !Array.isArray(root.manifest)
      ? (root.manifest as Record<string, unknown>)
      : undefined;

  if (root.files && typeof root.files === 'object' && !Array.isArray(root.files)) {
    collectionEntries = root.files as Record<string, unknown>;
    detectedFormat = 'rest_api_snapshot';
  } else if (root.collections && typeof root.collections === 'object' && !Array.isArray(root.collections)) {
    collectionEntries = root.collections as Record<string, unknown>;
    detectedFormat = root.app === 'Account CRM' ? 'in_app_snapshot' : 'rest_api_snapshot';
  } else if (Array.isArray(root.documents)) {
    // Single REST collection file passed directly -> inspect first document path to infer collection
    const firstDoc = root.documents[0] as Record<string, unknown> | undefined;
    let inferred = 'clients';
    if (firstDoc && typeof firstDoc.name === 'string') {
      const rel = extractRelativeDocPath(firstDoc.name);
      if (rel) {
        const segs = rel.split('/');
        inferred = segs.length === 4 ? `${segs[0]}_${segs[2]}` : segs[0];
      }
    }
    collectionEntries = { [inferred]: root };
    detectedFormat = 'rest_api_snapshot';
  } else {
    // Top-level dictionary of collection files (e.g. `{ "clients.json": { documents: [...] }, ... }`)
    const metaKeys = new Set([
      'app',
      'version',
      'format',
      'sanitized',
      'containsPasswords',
      'exportedAt',
      'exportedBy',
      'projectId',
      'databaseId',
      'counts',
      'manifest',
    ]);
    for (const [k, v] of Object.entries(root)) {
      if (metaKeys.has(k)) continue;
      collectionEntries[k] = v;
    }
    if (root.app === 'Account CRM') {
      detectedFormat = 'in_app_snapshot';
    }
  }

  const rawKeys = Object.keys(collectionEntries);
  if (rawKeys.length === 0) {
    return emptyResult([
      'اللقطة لا تحتوي على أي مجموعات بيانات (No collections found in snapshot).',
    ]);
  }

  const errors: string[] = [];
  const warnings: string[] = [];
  const documentsByCollection: Record<string, NormalizedRestoreDocument[]> = {};
  const collectionsSummary: CollectionValidationSummary[] = [];
  const expectedSet = new Set<string>(EXPECTED_BACKUP_COLLECTIONS);
  let totalDocuments = 0;

  for (const [rawKey, rawVal] of Object.entries(collectionEntries)) {
    // Skip MANIFEST.txt if bundled inside a files map
    if (rawKey.toLowerCase() === 'manifest.txt' || rawKey.toLowerCase() === 'manifest') {
      continue;
    }

    const colName = normalizeCollectionKey(rawKey);
    if (!colName || /[^a-zA-Z0-9_-]/.test(colName)) {
      errors.push(`اسم مجموعة غير صالح: "${rawKey}" (Invalid collection identifier).`);
      continue;
    }

    // Parse stringified JSON if a file map passed raw file text
    let colValue = rawVal;
    if (typeof colValue === 'string') {
      try {
        colValue = JSON.parse(colValue);
      } catch (err) {
        errors.push(
          `فشل تحليل ملف "${rawKey}": ${(err as Error)?.message || 'Invalid JSON'}`
        );
        continue;
      }
    }

    const normalizedDocs: NormalizedRestoreDocument[] = [];
    let passwordMarkerDocs = 0;

    // Case A: Firestore REST API shape `{ documents?: [...] }` (empty REST collection may be `{}`)
    if (
      colValue &&
      typeof colValue === 'object' &&
      !Array.isArray(colValue)
    ) {
      const obj = colValue as Record<string, unknown>;
      const keys = Object.keys(obj);

      if (keys.length === 0 || ('documents' in obj && obj.documents === undefined)) {
        // Valid empty Firestore REST response `{}`
        if (detectedFormat === 'unknown') detectedFormat = 'rest_api_snapshot';
      } else if ('documents' in obj) {
        if (!Array.isArray(obj.documents)) {
          errors.push(
            `الحقل documents في "${rawKey}" يجب أن يكون مصفوفة (documents must be an array).`
          );
          continue;
        }
        if (detectedFormat === 'unknown') detectedFormat = 'rest_api_snapshot';

        for (let i = 0; i < obj.documents.length; i++) {
          const docEntry = obj.documents[i];
          if (!docEntry || typeof docEntry !== 'object' || Array.isArray(docEntry)) {
            errors.push(`مستند غير صالح في "${rawKey}" عند الفهرس ${i}.`);
            continue;
          }
          const d = docEntry as Record<string, unknown>;
          if (typeof d.name !== 'string' || !d.name.trim()) {
            errors.push(
              `مستند في "${rawKey}" (فهرس ${i}) يفتقد الحقل الإلزامي name (Missing REST document name).`
            );
            continue;
          }
          const relPath = extractRelativeDocPath(d.name);
          if (!relPath) {
            errors.push(
              `مسار مستند غير صالح في "${rawKey}" (فهرس ${i}): "${d.name}".`
            );
            continue;
          }
          if (d.fields !== undefined && (typeof d.fields !== 'object' || d.fields === null || Array.isArray(d.fields))) {
            errors.push(
              `الحقل fields غير صالح في "${rawKey}" (فهرس ${i}): يجب أن يكون كائناً.`
            );
            continue;
          }

          const segments = relPath.split('/');
          const docId = segments[segments.length - 1];
          const parentClientId = segments.length === 4 && segments[0] === 'clients' ? segments[1] : undefined;
          const plainData = decodeFirestoreRestFields(d.fields as Record<string, unknown> | undefined);
          const hasMarkers = containsPasswordMarkersDeep(plainData);
          if (hasMarkers) {
            passwordMarkerDocs++;
            sanitizedBrowserSnapshot = true;
          }

          normalizedDocs.push({
            collection: colName,
            docPath: relPath,
            id: docId,
            parentClientId,
            data: plainData,
            hasPasswordMarkers: hasMarkers,
          });
        }
      } else {
        errors.push(
          `تنسيق غير معروف للمجموعة "${rawKey}": متوقع كائن REST يحتوي على documents أو مصفوفة مستندات.`
        );
        continue;
      }
    } else if (Array.isArray(colValue)) {
      // Case B: Plain array of documents (in-app snapshot format)
      if (detectedFormat === 'unknown') detectedFormat = 'in_app_snapshot';

      for (let i = 0; i < colValue.length; i++) {
        const docEntry = colValue[i];
        if (!docEntry || typeof docEntry !== 'object' || Array.isArray(docEntry)) {
          errors.push(`مستند غير صالح في "${rawKey}" عند الفهرس ${i}.`);
          continue;
        }
        const d = docEntry as Record<string, unknown>;
        const id = typeof d.id === 'string' && d.id.trim() ? d.id.trim() : '';
        if (!id) {
          errors.push(
            `مستند في "${rawKey}" (فهرس ${i}) يفتقد المعرف id (Missing document id).`
          );
          continue;
        }

        let docPath: string;
        let parentClientId: string | undefined;

        if (typeof d.docPath === 'string' && d.docPath.trim()) {
          const rel = d.docPath.trim().replace(/^\/+|\/+$/g, '');
          const segs = rel.split('/');
          if (segs.length < 2 || segs.length % 2 !== 0) {
            errors.push(`مسار docPath غير صالح في "${rawKey}" للمستند "${id}".`);
            continue;
          }
          docPath = rel;
          if (segs.length === 4 && segs[0] === 'clients') parentClientId = segs[1];
        } else if (colName in SUBCOLLECTION_MAP) {
          parentClientId =
            typeof d.parentClientId === 'string' && d.parentClientId.trim()
              ? d.parentClientId.trim()
              : typeof d.clientId === 'string' && d.clientId.trim()
                ? d.clientId.trim()
                : undefined;
          if (!parentClientId) {
            errors.push(
              `مستند المجموعة الفرعية "${rawKey}" (id="${id}") يفتقد parentClientId.`
            );
            continue;
          }
          docPath = `clients/${parentClientId}/${SUBCOLLECTION_MAP[colName]}/${id}`;
        } else {
          docPath = `${colName}/${id}`;
        }

        const plainData: Record<string, unknown> =
          d.data && typeof d.data === 'object' && !Array.isArray(d.data)
            ? { ...(d.data as Record<string, unknown>) }
            : Object.fromEntries(
                Object.entries(d).filter(
                  ([k]) => k !== 'id' && k !== 'docPath' && k !== 'parentClientId'
                )
              );

        const hasMarkers = containsPasswordMarkersDeep(plainData);
        if (hasMarkers) {
          passwordMarkerDocs++;
          sanitizedBrowserSnapshot = true;
        }

        normalizedDocs.push({
          collection: colName,
          docPath,
          id,
          parentClientId,
          data: plainData,
          hasPasswordMarkers: hasMarkers,
        });
      }
    } else {
      errors.push(
        `قيمة غير صالحة للمجموعة "${rawKey}": يجب أن تكون كائن REST أو مصفوفة مستندات.`
      );
      continue;
    }

    documentsByCollection[colName] = normalizedDocs;
    totalDocuments += normalizedDocs.length;
    collectionsSummary.push({
      collection: colName,
      fileName: rawKey.endsWith('.json') ? rawKey : `${colName}.json`,
      documentCount: normalizedDocs.length,
      isExpected: expectedSet.has(colName),
      isSubcollection: colName in SUBCOLLECTION_MAP,
      passwordMarkerDocs,
    });
  }

  const foundSet = new Set(collectionsSummary.map((c) => c.collection));
  const missingCollections = EXPECTED_BACKUP_COLLECTIONS.filter((c) => !foundSet.has(c));
  const extraCollections = collectionsSummary
    .map((c) => c.collection)
    .filter((c) => !expectedSet.has(c));

  if (missingCollections.length > 0) {
    warnings.push(
      `مجموعات مفقودة من اللقطة مقارنةً بلقطة المرحلة 0 الكاملة: ${missingCollections.join(', ')}`
    );
  }
  if (extraCollections.length > 0) {
    warnings.push(`مجموعات إضافية غير قياسية في اللقطة: ${extraCollections.join(', ')}`);
  }
  if (sanitizedBrowserSnapshot) {
    warnings.push(
      'هذه لقطة متصفح مُنقّاة (بدون كلمات مرور): عند الاستعادة سيتم تخطي/حفظ حقول كلمات المرور الحالية وعدم الكتابة فوقها.'
    );
  }

  if (collectionsSummary.length === 0) {
    errors.push('لم يتم العثور على أي مجموعة صالحة للاستعادة.');
  }

  return {
    valid: errors.length === 0,
    format: detectedFormat,
    sanitizedBrowserSnapshot,
    errors,
    warnings,
    totalDocuments,
    collections: collectionsSummary,
    missingCollections,
    extraCollections,
    documentsByCollection,
    manifest,
  };
}

/**
 * Builds a deterministic dry-run restore plan from a validated snapshot.
 * If `existingDocPaths` is supplied, classifies each document into `create`, `update`, or `skip`;
 * otherwise assumes `create` (or `skip` for immutable audit logs when already present).
 */
export function buildDryRunRestorePlan(
  validation: SnapshotValidationResult,
  existingDocPaths?: Set<string> | null
): DryRunRestorePlan {
  if (!validation.valid) {
    throw new Error(`Cannot build restore plan from invalid snapshot: ${validation.errors.join('; ')}`);
  }

  const existingStateChecked = existingDocPaths instanceof Set;
  const perCollection: CollectionRestorePlan[] = [];
  const sampleOperations: PlannedDocumentOperation[] = [];
  let totalCreate = 0;
  let totalUpdate = 0;
  let totalSkip = 0;

  for (const colSummary of validation.collections) {
    const docs = validation.documentsByCollection[colSummary.collection] || [];
    let create = 0;
    let update = 0;
    let skip = 0;
    let preserveCredentialMarkers = 0;

    for (const doc of docs) {
      const exists = existingStateChecked ? existingDocPaths!.has(doc.docPath) : false;
      let action: PlannedOperationAction;
      let reason: string | undefined;

      if (colSummary.collection === 'auditLogs' && exists) {
        // Append-only audit logs are never overwritten
        action = 'skip';
        reason = 'سجل التدقيق غير قابل للتعديل (append-only) وموجود مسبقاً';
        skip++;
      } else if (exists) {
        action = 'update';
        reason = doc.hasPasswordMarkers
          ? 'تحديث الحقول غير السرية فقط مع الإبقاء على كلمات المرور الحالية دون استبدال'
          : 'سيتم الكتابة فوق المستند الموجود';
        update++;
      } else {
        action = 'create';
        reason = doc.hasPasswordMarkers
          ? 'إنشاء مستند بدون كلمات مرور (لقطة متصفح منقاة)'
          : 'إنشاء مستند جديد';
        create++;
      }

      if (doc.hasPasswordMarkers) {
        preserveCredentialMarkers++;
      }

      if (sampleOperations.length < 40) {
        sampleOperations.push({
          collection: colSummary.collection,
          docPath: doc.docPath,
          id: doc.id,
          action,
          reason,
          preservesCredentials: doc.hasPasswordMarkers || undefined,
        });
      }
    }

    totalCreate += create;
    totalUpdate += update;
    totalSkip += skip;

    perCollection.push({
      collection: colSummary.collection,
      total: docs.length,
      create,
      update,
      skip,
      preserveCredentialMarkers,
    });
  }

  return {
    dryRun: true,
    generatedAt: new Date().toISOString(),
    format: validation.format,
    sanitizedBrowserSnapshot: validation.sanitizedBrowserSnapshot,
    existingStateChecked,
    warningAr:
      'تحذير حرج: الاستعادة الفعلية (Live Restore) تكتب فوق البيانات الحية في قاعدة البيانات! يجب دائماً أخذ نسخة احتياطية جديدة كاملة قبل أي استعادة فعلية.',
    warningEn:
      'CRITICAL WARNING: Live restore overwrites live Firestore data. You MUST take a fresh full backup before running any live restore.',
    stagingNoteAr:
      'وضع المحاكاة (Dry-Run) لا يعدّل أي بيانات حية. يتم اختبار الاستعادة الفعلية فقط على بيئة الاختبار (Staging) في المرحلة 5.',
    stagingNoteEn:
      'Dry-run mode never modifies live data. Actual restore execution is tested on the Phase 5 staging environment only.',
    totalDocuments: validation.totalDocuments,
    counts: {
      create: totalCreate,
      update: totalUpdate,
      skip: totalSkip,
    },
    perCollection,
    sampleOperations,
    warnings: [...validation.warnings],
  };
}
