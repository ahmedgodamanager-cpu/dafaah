import { collection, getDocsFromServer } from 'firebase/firestore';
import type { QueryDocumentSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import firebaseConfig from '../../firebase-applet-config.json';
import { isPermissionError } from './firebaseUtils';
import {
  assertNoSecretsInSerializedExport,
  sanitizeClientForBrowserBackup,
  stripSecretsDeep,
} from './exportSanitizer';
import { writeAuditLog } from './auditLog';
import { Role } from '../types';

/**
 * Credential-safe Admin browser backup (Phase 4).
 *
 * SECURITY GUARANTEE:
 * - Reads live Firestore data the signed-in Admin can access directly from the server.
 * - Uses the Phase 0 8-collection snapshot structure (`clients`, `users`, `notifications`,
 *   `presence`, `auditLogs`, `portals`, `clients_tasks`, `clients_activities`) plus a `manifest`.
 * - Every password field is replaced by `{ present: boolean, encrypted: boolean }` markers via
 *   `sanitizeClientForBrowserBackup` — NEVER includes plaintext or `enc:v1:...` ciphertext in a
 *   browser download!
 * - For full-fidelity backups (including stored credentials), use `scripts/backup-firestore.sh`
 *   in Cloud Shell.
 */

export interface BackupProgress {
  done: number;
  total: number;
  stage?: string;
}

export interface SanitizedBrowserSnapshot {
  app: 'Account CRM';
  version: 2;
  format: 'sanitized_browser_snapshot';
  sanitized: true;
  containsPasswords: false;
  passwordHandlingNote: string;
  manifest: {
    projectId: string;
    databaseId: string;
    exportedAt: string;
    exportedBy: string;
    method: 'in_app_admin_snapshot';
    counts: Record<string, number>;
    totalDocuments: number;
  };
  collections: {
    clients: Array<Record<string, unknown>>;
    users: Array<Record<string, unknown>>;
    notifications: Array<Record<string, unknown>>;
    presence: Array<Record<string, unknown>>;
    auditLogs: Array<Record<string, unknown>>;
    portals: Array<Record<string, unknown>>;
    clients_tasks: Array<Record<string, unknown>>;
    clients_activities: Array<Record<string, unknown>>;
    clients_dailyActivations: Array<Record<string, unknown>>;
  };
}

/** Clients read at the same time (gentle on the connection and on the database). */
const PARALLEL_CLIENTS = 4;

const rows = (docs: QueryDocumentSnapshot[]) =>
  docs.map((d) => ({
    id: d.id,
    ...stripSecretsDeep(d.data() as Record<string, unknown>, 'marker'),
  }));

async function safeReadCollection(name: string): Promise<Array<Record<string, unknown>>> {
  try {
    const snap = await getDocsFromServer(collection(db, name));
    return rows(snap.docs);
  } catch (err) {
    if (isPermissionError(err)) {
      console.warn(`Backup: collection "${name}" skipped (permission denied)`);
      return [];
    }
    throw err;
  }
}

export async function buildFullBackup(
  exportedBy: string,
  onProgress?: (progress: BackupProgress) => void,
  auditActor?: { uid: string; email: string; role: Role | string }
): Promise<SanitizedBrowserSnapshot> {
  onProgress?.({ done: 0, total: 1, stage: 'جاري قراءة المجموعات الرئيسية...' });

  const [clientsSnap, usersSnap] = await Promise.all([
    getDocsFromServer(collection(db, 'clients')),
    getDocsFromServer(collection(db, 'users')),
  ]);

  const [notifications, presence, auditLogs, portals] = await Promise.all([
    safeReadCollection('notifications'),
    safeReadCollection('presence'),
    safeReadCollection('auditLogs'),
    safeReadCollection('portals'),
  ]);

  const clientDocs = clientsSnap.docs;
  const total = clientDocs.length;
  const sanitizedClients: Array<Record<string, unknown>> = [];
  const allTasks: Array<Record<string, unknown>> = [];
  const allActivities: Array<Record<string, unknown>> = [];
  const allDailyActivations: Array<Record<string, unknown>> = [];

  let next = 0;
  let done = 0;
  let failed = false;
  onProgress?.({ done, total, stage: 'جاري قراءة بيانات العملاء والمهام...' });

  const worker = async () => {
    while (!failed && next < clientDocs.length) {
      const clientDoc = clientDocs[next++];
      const id = clientDoc.id;
      let tasksSnap, dailySnap, activitiesSnap;
      try {
        [tasksSnap, dailySnap, activitiesSnap] = await Promise.all([
          getDocsFromServer(collection(db, 'clients', id, 'tasks')),
          getDocsFromServer(collection(db, 'clients', id, 'dailyActivations')),
          getDocsFromServer(collection(db, 'clients', id, 'activities')),
        ]);
      } catch (err) {
        failed = true;
        throw err;
      }
      if (failed) return;

      const sanitizedClientData = sanitizeClientForBrowserBackup(
        clientDoc.data() as Record<string, unknown>
      );
      sanitizedClients.push({
        id,
        docPath: `clients/${id}`,
        ...sanitizedClientData,
      });

      for (const tDoc of tasksSnap.docs) {
        allTasks.push({
          id: tDoc.id,
          parentClientId: id,
          docPath: `clients/${id}/tasks/${tDoc.id}`,
          ...stripSecretsDeep(tDoc.data() as Record<string, unknown>, 'marker'),
        });
      }

      for (const aDoc of activitiesSnap.docs) {
        allActivities.push({
          id: aDoc.id,
          parentClientId: id,
          docPath: `clients/${id}/activities/${aDoc.id}`,
          ...stripSecretsDeep(aDoc.data() as Record<string, unknown>, 'marker'),
        });
      }

      for (const dDoc of dailySnap.docs) {
        allDailyActivations.push({
          id: dDoc.id,
          parentClientId: id,
          docPath: `clients/${id}/dailyActivations/${dDoc.id}`,
          ...stripSecretsDeep(dDoc.data() as Record<string, unknown>, 'marker'),
        });
      }

      done++;
      if (!failed) {
        onProgress?.({ done, total, stage: `جاري تجهيز العملاء (${done}/${total})...` });
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(PARALLEL_CLIENTS, Math.max(1, total)) }, worker));

  sanitizedClients.sort((a, b) => String(a.id).localeCompare(String(b.id)));
  const users = rows(usersSnap.docs);

  const counts: Record<string, number> = {
    clients: sanitizedClients.length,
    users: users.length,
    notifications: notifications.length,
    presence: presence.length,
    auditLogs: auditLogs.length,
    portals: portals.length,
    clients_tasks: allTasks.length,
    clients_activities: allActivities.length,
    clients_dailyActivations: allDailyActivations.length,
  };

  const totalDocuments = Object.values(counts).reduce((sum, n) => sum + n, 0);

  const snapshot: SanitizedBrowserSnapshot = {
    app: 'Account CRM',
    version: 2,
    format: 'sanitized_browser_snapshot',
    sanitized: true,
    containsPasswords: false,
    passwordHandlingNote:
      'All password values are stripped and replaced with { present, encrypted } markers. For full-fidelity backups, run scripts/backup-firestore.sh in Cloud Shell.',
    manifest: {
      projectId: firebaseConfig.projectId || '',
      databaseId: firebaseConfig.firestoreDatabaseId || '(default)',
      exportedAt: new Date().toISOString(),
      exportedBy,
      method: 'in_app_admin_snapshot',
      counts,
      totalDocuments,
    },
    collections: {
      clients: sanitizedClients,
      users,
      notifications,
      presence,
      auditLogs,
      portals,
      clients_tasks: allTasks,
      clients_activities: allActivities,
      clients_dailyActivations: allDailyActivations,
    },
  };

  // Defense-in-depth verification: guarantee zero `enc:v1:` ciphertext in output
  const serialized = JSON.stringify(snapshot);
  assertNoSecretsInSerializedExport(serialized);

  if (auditActor?.uid) {
    await writeAuditLog({
      actorUid: auditActor.uid,
      actorEmail: auditActor.email,
      actorRole: auditActor.role,
      action: 'export',
      clientId: 'system',
      clientName: 'نسخة احتياطية منقاة (Browser Snapshot)',
      field: `format:json;scope:backup_snapshot;totalDocs:${totalDocuments};clients:${counts.clients};tasks:${counts.clients_tasks}`,
      department: 'admin',
    });
  }

  return snapshot;
}

/** Saves the sanitized backup as a .json file on this computer (with zero-secret self-check). */
export function downloadJsonFile(data: unknown, fileName: string) {
  const serialized = JSON.stringify(data, null, 2);
  assertNoSecretsInSerializedExport(serialized);
  const blob = new Blob([serialized], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
