import { collection, doc, writeBatch } from 'firebase/firestore';
import { db } from '../firebase';
import {
  ClientDepartmentAssignments,
  ClientDepartmentKey,
  ClientTransferDepartmentRole,
  TaskItem,
} from '../types';
import {
  NOT_ASSIGNED_LABEL_AR,
  applyClientTransferToTasks,
  applyDepartmentAssignmentToTasks,
  getClientDepartmentLabelAr,
  getTransferDepartmentRoleLabel,
  sanitizeClientDepartmentAssignments,
} from './clientManagement';
import { computeAssignedUserIds } from './assignedUsers';
import type { ClientReassignmentPlan } from './bulkTransfer';

const BATCH_LIMIT = 400;

/**
 * Moves a client to another employee — ONE implementation shared across Client Management,
 * Client Form, and Users views.
 *
 * Updates the client owner/assignee fields (+ optional assignedDepartment), updates matching
 * task documents in `clients/{clientId}/tasks` so Operations Kanban / Follow-up / Home
 * immediately follow the new assignee (respecting department scoping), writes a transfer
 * notification, and records a client activity log entry.
 */
export async function transferClientToUser(params: {
  clientId: string;
  clientName: string;
  clientCode?: string;
  targetUserId: string;
  targetUserName: string;
  targetDepartmentRole?: ClientTransferDepartmentRole;
  oldAssigneeName?: string;
  oldDepartmentLabel?: string;
  departmentAssignments?: ClientDepartmentAssignments | null;
  clientTasks?: TaskItem[];
  tasksMaterialized?: boolean;
  performedBy: string;
}): Promise<{ updatedTaskCount: number }> {
  const {
    clientId,
    clientName,
    targetUserId,
    targetUserName,
    targetDepartmentRole,
    oldAssigneeName,
    oldDepartmentLabel,
    departmentAssignments,
    clientTasks,
    performedBy,
  } = params;

  const now = new Date().toISOString();
  const effectiveRole: ClientTransferDepartmentRole = targetDepartmentRole || 'account_manager';
  const roleLabel = getTransferDepartmentRoleLabel(effectiveRole);

  // Determine which tasks should follow the new assignee while respecting department scoping
  const { updatedTasks, updatedCount } = applyClientTransferToTasks(clientTasks || [], {
    targetUserName,
    targetDepartmentRole: effectiveRole,
  });

  // 1. Primary atomic batch: client doc + notification + activity log
  const primaryBatch = writeBatch(db);
  const clientUpdate: Record<string, any> = {
    createdBy: targetUserId,
    assignedUserIds: computeAssignedUserIds({
      createdBy: targetUserId,
      departmentAssignments,
    }),
    ownerName: targetUserName,
    assignedTo: targetUserName,
    assignedToName: targetUserName,
    accountManager: targetUserName,
    lastUpdated: now,
  };
  if (targetDepartmentRole) {
    clientUpdate.assignedDepartment = targetDepartmentRole;
  }

  primaryBatch.update(doc(db, 'clients', clientId), clientUpdate);

  primaryBatch.set(doc(collection(db, 'notifications')), {
    userId: targetUserId,
    title: 'تم نقل عميل جديد إليك',
    message: targetDepartmentRole
      ? `تم نقل العميل "${clientName}" إلى عهدتك (${roleLabel}) من قبل ${performedBy}.`
      : `تم نقل العميل "${clientName}" إلى عهدتك من قبل ${performedBy}.`,
    isRead: false,
    createdAt: now,
    type: 'transfer',
    linkToClientId: clientId,
  });

  const activityId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const fromPart = oldAssigneeName
    ? `من ${oldAssigneeName}${oldDepartmentLabel ? ` (${oldDepartmentLabel})` : ''} `
    : '';
  primaryBatch.set(doc(db, 'clients', clientId, 'activities', activityId), {
    id: activityId,
    action: 'نقل العميل',
    details: `تم نقل العميل ${fromPart}إلى ${targetUserName}${targetDepartmentRole ? ` (${roleLabel})` : ''}${updatedCount > 0 ? ` — وتحديث مسؤولية ${updatedCount} مهمة` : ''}`,
    createdAt: now,
    performedBy,
  });

  // Include first chunk of task updates in the same atomic batch when small enough
  const firstChunk = updatedTasks.slice(0, BATCH_LIMIT);
  for (const task of firstChunk) {
    const taskData: Record<string, any> = {};
    Object.entries(task).forEach(([k, v]) => {
      if (v !== undefined) taskData[k] = v;
    });
    taskData.id = task.id;
    primaryBatch.set(doc(db, 'clients', clientId, 'tasks', task.id), taskData, { merge: true });
  }

  await primaryBatch.commit();

  // Any remaining tasks beyond BATCH_LIMIT are committed in subsequent chunks
  for (let i = BATCH_LIMIT; i < updatedTasks.length; i += BATCH_LIMIT) {
    const chunkBatch = writeBatch(db);
    const slice = updatedTasks.slice(i, i + BATCH_LIMIT);
    for (const task of slice) {
      const taskData: Record<string, any> = {};
      Object.entries(task).forEach(([k, v]) => {
        if (v !== undefined) taskData[k] = v;
      });
      taskData.id = task.id;
      chunkBatch.set(doc(db, 'clients', clientId, 'tasks', task.id), taskData, { merge: true });
    }
    await chunkBatch.commit();
  }

  return { updatedTaskCount: updatedCount };
}

/**
 * Updates ONLY a single department's responsible user on a client (`departmentAssignments[department]`).
 *
 * Guarantees:
 * - Does NOT touch whole-client fields (`createdBy`, `ownerName`, `assignedTo`, `assignedToName`,
 *   `accountManager`, `assignedDepartment`).
 * - Updates ONLY that client's tasks belonging to `department` (leaves all other departments' tasks untouched).
 * - When cleared (`targetUserId === ''` / `targetUserName === null`), removes the department key and clears
 *   `assignedTo` on that department's tasks without inventing any fallback assignee.
 */
export async function updateClientDepartmentAssignment(params: {
  clientId: string;
  clientName: string;
  department: ClientDepartmentKey;
  targetUserId: string;
  targetUserName: string | null;
  oldUserName: string;
  createdBy?: string | null;
  nextDepartmentAssignments: ClientDepartmentAssignments;
  clientTasks?: TaskItem[];
  performedBy: string;
}): Promise<{ updatedTaskCount: number }> {
  const {
    clientId,
    clientName,
    department,
    targetUserId,
    targetUserName,
    oldUserName,
    createdBy,
    nextDepartmentAssignments,
    clientTasks,
    performedBy,
  } = params;

  const now = new Date().toISOString();
  const deptLabelAr = getClientDepartmentLabelAr(department);
  const sanitizedAssignments = sanitizeClientDepartmentAssignments(nextDepartmentAssignments);
  const assignedUserIds = computeAssignedUserIds({
    createdBy,
    departmentAssignments: sanitizedAssignments,
  });

  // Update ONLY tasks in this single department
  const { updatedTasks, updatedCount } = applyDepartmentAssignmentToTasks(clientTasks || [], {
    department,
    targetUserName,
  });

  const primaryBatch = writeBatch(db);
  // Save `departmentAssignments`, `assignedUserIds`, and `lastUpdated` on the client document
  primaryBatch.update(doc(db, 'clients', clientId), {
    departmentAssignments: sanitizedAssignments,
    assignedUserIds,
    lastUpdated: now,
  });

  // Notify newly assigned user (when assigned to a real user)
  if (targetUserId && targetUserName) {
    primaryBatch.set(doc(collection(db, 'notifications')), {
      userId: targetUserId,
      title: `تم تعيينك مسؤول قسم ${deptLabelAr}`,
      message: `تم تعيينك مسؤولاً عن قسم ${deptLabelAr} للعميل "${clientName}" من قبل ${performedBy}.`,
      isRead: false,
      createdAt: now,
      type: 'transfer',
      linkToClientId: clientId,
    });
  }

  // Activity log on the client
  const activityId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const newLabel = targetUserName || NOT_ASSIGNED_LABEL_AR;
  primaryBatch.set(doc(db, 'clients', clientId, 'activities', activityId), {
    id: activityId,
    action: 'تعيين مسؤول قسم',
    details: `تم تحديث مسؤول قسم ${deptLabelAr} من "${oldUserName}" إلى "${newLabel}"${
      updatedCount > 0 ? ` — وتحديث ${updatedCount} مهمة في هذا القسم فقط` : ''
    }`,
    createdAt: now,
    performedBy,
  });

  const firstChunk = updatedTasks.slice(0, BATCH_LIMIT);
  for (const task of firstChunk) {
    const taskData: Record<string, any> = {};
    Object.entries(task).forEach(([k, v]) => {
      if (v !== undefined) taskData[k] = v;
    });
    taskData.id = task.id;
    primaryBatch.set(doc(db, 'clients', clientId, 'tasks', task.id), taskData, { merge: true });
  }

  await primaryBatch.commit();

  for (let i = BATCH_LIMIT; i < updatedTasks.length; i += BATCH_LIMIT) {
    const chunkBatch = writeBatch(db);
    const slice = updatedTasks.slice(i, i + BATCH_LIMIT);
    for (const task of slice) {
      const taskData: Record<string, any> = {};
      Object.entries(task).forEach(([k, v]) => {
        if (v !== undefined) taskData[k] = v;
      });
      taskData.id = task.id;
      chunkBatch.set(doc(db, 'clients', clientId, 'tasks', task.id), taskData, { merge: true });
    }
    await chunkBatch.commit();
  }

  return { updatedTaskCount: updatedCount };
}

/**
 * Executes a deterministic `ClientReassignmentPlan` (produced by `buildClientReassignmentPlan`)
 * atomically in Firestore:
 * - Updates `clients/{clientId}` (`departmentAssignments`, `assignedUserIds`, `lastUpdated`, and
 *   whole-client owner fields only when `plan.transferWholeClient` is true). Never touches
 *   `credentials` or `isDeleted`.
 * - Updates ONLY the tasks in `plan.updatedTasks` in chunks of `BATCH_LIMIT`.
 * - Appends 1 `clients/{clientId}/activities` record describing the exact transfer scope.
 * - Writes 1 `notifications` entry for the newly assigned user (when not an unassign action).
 */
export async function executeClientReassignment(params: {
  plan: ClientReassignmentPlan;
  targetUserId: string;
  targetUserName: string | null;
  sourceLabelAr: string;
  scopeLabelAr: string;
  performedBy: string;
}): Promise<{
  changed: boolean;
  updatedTaskCount: number;
  changedDepartments: ClientDepartmentKey[];
  transferWholeClient: boolean;
}> {
  const {
    plan,
    targetUserId,
    targetUserName,
    sourceLabelAr,
    scopeLabelAr,
    performedBy,
  } = params;

  if (!plan.hasChanges) {
    return {
      changed: false,
      updatedTaskCount: 0,
      changedDepartments: [],
      transferWholeClient: false,
    };
  }

  const now = new Date().toISOString();
  const primaryBatch = writeBatch(db);

  const clientUpdate: Record<string, any> = {
    departmentAssignments: plan.nextDepartmentAssignments,
    assignedUserIds: plan.nextAssignedUserIds,
    lastUpdated: now,
  };

  if (plan.transferWholeClient && plan.nextCreatedBy && targetUserName) {
    clientUpdate.createdBy = plan.nextCreatedBy;
    clientUpdate.ownerName = targetUserName;
    clientUpdate.assignedTo = targetUserName;
    clientUpdate.assignedToName = targetUserName;
    clientUpdate.accountManager = targetUserName;
  }

  primaryBatch.update(doc(db, 'clients', plan.clientId), clientUpdate);

  const deptNames = plan.changedDepartments.map((d) => getClientDepartmentLabelAr(d));
  const movedParts: string[] = [];
  if (plan.transferWholeClient) movedParts.push('المسؤول الكلي للعميل');
  if (deptNames.length > 0) movedParts.push(deptNames.join('، '));
  const movedSummary = movedParts.join(' + ') || scopeLabelAr;

  const destinationLabel = targetUserName || NOT_ASSIGNED_LABEL_AR;

  if (!plan.isUnassignAction && targetUserId && targetUserName) {
    primaryBatch.set(doc(collection(db, 'notifications')), {
      userId: targetUserId,
      title: plan.transferWholeClient
        ? 'تم نقل عميل إليك'
        : `تم تعيينك على عميل (${movedSummary})`,
      message: `تم نقل (${movedSummary}) للعميل "${plan.clientName}" إليك من قبل ${performedBy}.`,
      isRead: false,
      createdAt: now,
      type: 'transfer',
      linkToClientId: plan.clientId,
    });
  }

  const activityId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  primaryBatch.set(doc(db, 'clients', plan.clientId, 'activities', activityId), {
    id: activityId,
    action: plan.transferWholeClient ? 'نقل العميل' : 'تعيين مسؤول قسم',
    details: `تم نقل (${movedSummary}) من "${sourceLabelAr}" إلى "${destinationLabel}"${
      plan.affectedTaskCount > 0 ? ` — وتحديث ${plan.affectedTaskCount} مهمة` : ''
    }`,
    createdAt: now,
    performedBy,
  });

  const firstChunk = plan.updatedTasks.slice(0, BATCH_LIMIT);
  for (const task of firstChunk) {
    const taskData: Record<string, any> = {};
    Object.entries(task).forEach(([k, v]) => {
      if (v !== undefined) taskData[k] = v;
    });
    taskData.id = task.id;
    primaryBatch.set(doc(db, 'clients', plan.clientId, 'tasks', task.id), taskData, { merge: true });
  }

  await primaryBatch.commit();

  for (let i = BATCH_LIMIT; i < plan.updatedTasks.length; i += BATCH_LIMIT) {
    const chunkBatch = writeBatch(db);
    const slice = plan.updatedTasks.slice(i, i + BATCH_LIMIT);
    for (const task of slice) {
      const taskData: Record<string, any> = {};
      Object.entries(task).forEach(([k, v]) => {
        if (v !== undefined) taskData[k] = v;
      });
      taskData.id = task.id;
      chunkBatch.set(doc(db, 'clients', plan.clientId, 'tasks', task.id), taskData, { merge: true });
    }
    await chunkBatch.commit();
  }

  return {
    changed: true,
    updatedTaskCount: plan.affectedTaskCount,
    changedDepartments: plan.changedDepartments,
    transferWholeClient: plan.transferWholeClient,
  };
}

