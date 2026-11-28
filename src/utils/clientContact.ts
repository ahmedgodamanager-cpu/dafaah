import { Client, TaskItem } from '../types';
import { getWhatsAppLink } from './dateUtils';

export const NO_CONTACT_NUMBER_LABEL = 'لا يوجد رقم تواصل مسجّل (No contact number on file)';

type ClientContactLike = Pick<Client, 'clientNumber'> & {
  phone?: string;
};

type ClientAssigneeLike = Pick<
  Client,
  'createdBy' | 'assignedToName' | 'ownerName' | 'assignedTo' | 'accountManager'
>;

/**
 * Reads the client's contact number strictly from existing Client/Firestore fields
 * (`client.clientNumber`, with read-only fallback to legacy `phone`).
 * Returns an empty string when absent — never invents or fabricates a number.
 */
export function getClientContactNumber(client: ClientContactLike | null | undefined): string {
  if (!client) return '';
  if (typeof client.clientNumber === 'string' && client.clientNumber.trim()) {
    return client.clientNumber.trim();
  }
  if (typeof client.phone === 'string' && client.phone.trim()) {
    return client.phone.trim();
  }
  return '';
}

/**
 * Builds a WhatsApp link for a client's real contact number, or returns null if none exists.
 */
export function getClientContactWhatsAppHref(
  client: ClientContactLike | null | undefined,
  message?: string
): string | null {
  const number = getClientContactNumber(client);
  if (!number) return null;
  const href = getWhatsAppLink(number, message);
  return href && href !== '#' ? href : null;
}

/**
 * Resolves the Account Manager / assignee display name for a task/client pair
 * using only existing fields + `usersMap`.
 */
export function resolveTaskOrClientAssignee(
  client: ClientAssigneeLike | null | undefined,
  task?: Pick<TaskItem, 'assignedTo'> | null,
  usersMap?: Record<string, string>
): string {
  if (task?.assignedTo && task.assignedTo.trim()) {
    const raw = task.assignedTo.trim();
    return usersMap?.[raw] || raw;
  }
  if (!client) return 'غير محدد';
  if (client.createdBy && usersMap?.[client.createdBy]) {
    return usersMap[client.createdBy];
  }
  if (client.assignedToName && client.assignedToName.trim()) {
    return client.assignedToName.trim();
  }
  if (client.ownerName && client.ownerName.trim()) {
    return client.ownerName.trim();
  }
  if (client.assignedTo && client.assignedTo.trim()) {
    const raw = client.assignedTo.trim();
    return usersMap?.[raw] || raw;
  }
  if (client.accountManager && client.accountManager.trim()) {
    return client.accountManager.trim();
  }
  if (client.createdBy && client.createdBy.trim()) {
    return client.createdBy.trim();
  }
  return 'غير محدد';
}
