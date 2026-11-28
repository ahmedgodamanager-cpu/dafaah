import { Client, TaskItem } from '../types';

/**
 * Public client portal.
 *
 * The portal used to open the client document itself (`?view=portal&clientId=<id>`), so anyone with
 * the link — or a guessed id (`cli-<creation time>`) — could read every field of the client. Now each
 * client gets a random token, and `portals/{token}` holds ONLY what the portal page shows. Staff keep
 * that copy up to date (see useFirestoreData), and firestore.rules lets anyone read one portal
 * document but never list them or read client documents.
 */

export interface PortalTask {
  id: string;
  taskNumber: string;
  title: string;
  category: TaskItem['category'];
  dueDate: string;
  completed: boolean;
  completedAt?: string;
  notes?: string;
  monthIndex?: number;
}

export interface PortalDoc {
  clientName: string;
  companyName: string;
  contract: string;
  startDate: string;
  durationMonths: number;
  tasks: PortalTask[];
  /** Client-specific Google Drive folder link (only present when set to a safe https:// URL). */
  driveUrl?: string;
  /** When the client's data last changed (shown on the portal as "آخر تحديث"). */
  lastUpdated?: string;
  /** The client's logo (the small picture saved with the client, see utils/logoImage.ts). */
  logoUrl?: string;
  updatedAt: string;
}

/**
 * Largest portal copy that still carries the logo, in bytes. A Firestore document holds at most
 * 1 MiB: a client with a very long task list keeps a portal that updates, just without the logo.
 */
const MAX_PORTAL_BYTES_WITH_LOGO = 900_000;

/** Only a picture (data:image/… or https://…) is used as a logo. */
const logoOrNothing = (value: unknown): string | undefined =>
  typeof value === 'string' && /^(data:image\/|https:\/\/)/.test(value) ? value : undefined;

/**
 * Validates an external link (such as a client Google Drive folder URL).
 * Strictly allows ONLY `https://` URLs and rejects empty values, `javascript:`, `data:`,
 * and malformed URLs so an unset or unsafe link never renders a broken or dangerous href.
 */
export function sanitizeSafeExternalUrl(value: unknown): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

/**
 * Returns the client's dedicated Drive folder URL (`client.driveUrl`, falling back to legacy `driveFolderUrl`)
 * if it is set and valid. Returns `''` when empty or invalid so views render nothing instead of a broken `#` link.
 */
export function getClientDriveUrl(client?: Pick<Client, 'driveUrl' | 'driveFolderUrl'> | null): string {
  return sanitizeSafeExternalUrl(client?.driveUrl) || sanitizeSafeExternalUrl(client?.driveFolderUrl);
}

/** 32 random hex characters (128 bits): a portal link cannot be guessed. */
export function newPortalToken(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

/**
 * The origin to put in shared links. Development domains (ais-dev-) are turned into the public
 * preview domain (ais-pre-), so clients never get a Google Cloud Run 403 page.
 */
function getPublicOrigin(): string {
  let origin = window.location.origin;
  if (origin.includes('ais-dev-')) {
    origin = origin.replace('ais-dev-', 'ais-pre-');
  }
  return origin;
}

/** The link to send to the client. */
export function getPortalUrl(token: string): string {
  if (!token) return '';
  const url = new URL(getPublicOrigin());
  url.searchParams.set('view', 'portal');
  url.searchParams.set('token', token.trim());
  return url.toString();
}

const withoutUndefined = <T extends Record<string, any>>(obj: T): T => {
  const out: Record<string, any> = {};
  Object.entries(obj).forEach(([k, v]) => {
    if (v !== undefined) out[k] = v;
  });
  return out as T;
};

/** The portal copy of a client: only what the portal page shows (ZERO credentials or internal fields). */
export function buildPortalSnapshot(client: Client): PortalDoc {
  const safeDriveUrl = getClientDriveUrl(client);
  const snapshot: PortalDoc = {
    clientName: client.clientName || '',
    companyName: String(client.companyName || ''),
    contract: client.contract || '',
    startDate: client.startDate || '',
    durationMonths: Number(client.durationMonths) || 1,
    tasks: (client.tasks || [])
      .filter(t => t && typeof t === 'object' && t.id)
      .map(t => withoutUndefined<PortalTask>({
        id: t.id,
        taskNumber: t.taskNumber || '',
        title: t.title || '',
        category: t.category,
        dueDate: t.dueDate || '',
        completed: !!t.completed,
        completedAt: t.completedAt || undefined,
        notes: t.notes || undefined,
        monthIndex: typeof t.monthIndex === 'number' ? t.monthIndex : undefined,
      })),
    ...(safeDriveUrl ? { driveUrl: safeDriveUrl } : {}),
    ...(client.lastUpdated ? { lastUpdated: client.lastUpdated } : {}),
    updatedAt: new Date().toISOString(),
  };
  const logo = logoOrNothing(client.logoUrl);
  if (logo && new TextEncoder().encode(JSON.stringify(snapshot)).length + logo.length <= MAX_PORTAL_BYTES_WITH_LOGO) {
    snapshot.logoUrl = logo;
  }
  return snapshot;
}

const text = (value: unknown): string => (typeof value === 'string' ? value : value == null ? '' : String(value));

/** Turns a portal document into the shape the portal page renders (strictly credential-free). */
export function portalDocToClient(token: string, data: any): Client {
  const tasks: TaskItem[] = Array.isArray(data?.tasks)
    ? data.tasks
        .filter((t: any) => t && typeof t === 'object' && t.id)
        .map((t: any) => ({
          id: text(t.id),
          taskNumber: text(t.taskNumber),
          title: text(t.title),
          category: t.category || 'account_management',
          startDate: '',
          dueDate: text(t.dueDate),
          completed: t.completed === true,
          completedAt: t.completedAt ? text(t.completedAt) : undefined,
          notes: t.notes ? text(t.notes) : undefined,
          monthIndex: typeof t.monthIndex === 'number' ? t.monthIndex : undefined,
        }))
    : [];
  const duration = Number(data?.durationMonths);
  const safeDriveUrl = sanitizeSafeExternalUrl(data?.driveUrl);
  return {
    // The real client id and all credentials are NEVER part of the portal view object.
    id: '',
    portalToken: token,
    code: '',
    clientName: text(data?.clientName),
    clientNumber: '',
    groupName: '',
    companyName: text(data?.companyName),
    contract: text(data?.contract),
    startDate: text(data?.startDate),
    durationMonths: Number.isFinite(duration) && duration > 0 ? duration : 1,
    endDate: '',
    caseStatus: 'نشط',
    createdAt: '',
    ...(safeDriveUrl ? { driveUrl: safeDriveUrl } : {}),
    // Older portal copies have no lastUpdated: the time the copy was written is close enough.
    lastUpdated: text(data?.lastUpdated) || text(data?.updatedAt) || undefined,
    logoUrl: logoOrNothing(data?.logoUrl),
    tasks,
  };
}

/**
 * Strips ALL sensitive/internal fields (including `credentials`, passwords, API tokens,
 * `gmailEmail`, internal contact phone/group, `createdBy`, `deletedBy`, etc.) from a `Client`
 * before rendering or caching it for the Client Portal view.
 *
 * - Returns `null` if the client is missing or soft-deleted (`isDeleted === true`).
 * - When `expectedClientId` is provided (e.g. a `client_portal` user's scoped clientId),
 *   returns `null` if the client does not strictly match `expectedClientId`.
 * - Preserves `id` ONLY when `preserveIdForStaffShare` is explicitly true (staff preview).
 */
export function sanitizeClientForPortal(
  client: Client | null | undefined,
  options?: {
    expectedClientId?: string;
    preserveIdForStaffShare?: boolean;
  }
): Client | null {
  if (!client || typeof client !== 'object') return null;
  if (client.isDeleted === true) return null;

  if (options?.expectedClientId) {
    const expected = options.expectedClientId.trim();
    if (!expected || client.id !== expected) {
      return null;
    }
  }

  const snapshot = buildPortalSnapshot(client);
  const sanitized = portalDocToClient(client.portalToken || '', snapshot);
  if (options?.preserveIdForStaffShare && client.id) {
    sanitized.id = client.id;
  }
  return sanitized;
}

/**
 * Resolves the single portal-safe client visible to a `client_portal` visitor from a list
 * of clients (matched strictly by `scopedClientId` or `portalToken`).
 * Never returns another client's record or any credential fields.
 */
export function resolvePortalClientScope(
  clients: Client[],
  scope: { clientId?: string; portalToken?: string; expectedClientId?: string }
): Client | null {
  const targetClientId = scope.clientId?.trim();
  const targetToken = scope.portalToken?.trim();
  const expectedClientId = scope.expectedClientId?.trim();
  if (!targetClientId && !targetToken) return null;
  if (expectedClientId && targetClientId && targetClientId !== expectedClientId) {
    return null;
  }

  const matched = clients.find((c) => {
    if (!c || c.isDeleted === true) return false;
    if (targetClientId && c.id === targetClientId) return true;
    if (targetToken && (c.portalToken === targetToken || (c.portalTokens || []).includes(targetToken))) {
      return true;
    }
    return false;
  });

  if (!matched) return null;
  const enforcedId = expectedClientId || targetClientId;
  return sanitizeClientForPortal(matched, enforcedId ? { expectedClientId: enforcedId } : undefined);
}
