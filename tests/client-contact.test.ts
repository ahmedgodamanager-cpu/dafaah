import { describe, it, expect } from 'vitest';
import {
  NO_CONTACT_NUMBER_LABEL,
  getClientContactNumber,
  getClientContactWhatsAppHref,
  resolveTaskOrClientAssignee,
} from '../src/utils/clientContact';

describe('clientContact helpers (Operations Kanban, Follow-up, ClientCard, ClientDetail)', () => {
  it('returns the exact clientNumber stored on the client without altering or inventing data', () => {
    expect(getClientContactNumber({ clientNumber: '+966 53 641 3541' })).toBe('+966 53 641 3541');
    expect(getClientContactNumber({ clientNumber: '  0551234567  ' })).toBe('0551234567');
  });

  it('falls back read-only to legacy phone field only if clientNumber is empty', () => {
    expect(getClientContactNumber({ clientNumber: '', phone: '0501112222' })).toBe('0501112222');
  });

  it('returns empty string and null WhatsApp link when no contact number is stored (never invents a number)', () => {
    expect(getClientContactNumber({ clientNumber: '' })).toBe('');
    expect(getClientContactNumber({ clientNumber: '   ' })).toBe('');
    expect(getClientContactWhatsAppHref({ clientNumber: '' })).toBeNull();
    expect(NO_CONTACT_NUMBER_LABEL).toContain('No contact number on file');
  });

  it('builds a valid WhatsApp link when a real phone number is present', () => {
    expect(getClientContactWhatsAppHref({ clientNumber: '0551234567' })).toBe('https://wa.me/966551234567');
  });

  it('resolves assignee from task.assignedTo, usersMap, or client Account Manager fields', () => {
    const usersMap = { uid_am_1: 'Ikonaccountmanager1' };
    expect(
      resolveTaskOrClientAssignee(
        { createdBy: 'uid_am_1', accountManager: 'Fallback AM' },
        { assignedTo: undefined },
        usersMap
      )
    ).toBe('Ikonaccountmanager1');

    expect(
      resolveTaskOrClientAssignee(
        { createdBy: 'uid_am_1', accountManager: 'Fallback AM' },
        { assignedTo: 'Task Specialist' },
        usersMap
      )
    ).toBe('Task Specialist');

    expect(
      resolveTaskOrClientAssignee(
        { accountManager: 'Ikonaccountmanager1' },
        null,
        {}
      )
    ).toBe('Ikonaccountmanager1');

    expect(resolveTaskOrClientAssignee({}, null, {})).toBe('غير محدد');
  });
});
