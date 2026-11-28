import { describe, it, expect } from 'vitest';
import { canAccessCredentialDepartment } from '../src/utils/credentialsCrypto';
import {
  isAdminUser,
  isLeadershipUser,
  isManagerUser,
} from '../src/utils/userStatusUtils';
import { sanitizeAuditLogsForExport } from '../src/utils/exportSanitizer';
import { computeDynamicLoadCap } from '../src/utils/workloadUtils';
import type { AuditLogEntry, Role } from '../src/types';

const ALL_ROLES: Role[] = [
  'admin',
  'account_manager',
  'department_head',
  'employee',
  'client_portal',
  'pending',
];

describe('Critical Path 6 — Role Permissions Matrix & Dynamic Load Cap', () => {
  it('enforces Admin-only delete & audit log visibility across all 6 roles', () => {
    const sampleAudit: AuditLogEntry[] = [
      {
        id: 'a1',
        actorUid: 'u1',
        actorEmail: 'admin@example.test',
        actorRole: 'admin',
        action: 'credential_view',
        clientId: 'c1',
        clientName: 'Client 1',
        at: '2026-11-20T00:00:00Z',
      },
    ];

    for (const role of ALL_ROLES) {
      const canDeleteOrViewAudit = isAdminUser({ email: `${role}@example.test` }, { role });
      const auditExportCount = sanitizeAuditLogsForExport(sampleAudit, role).length;

      if (role === 'admin') {
        expect(canDeleteOrViewAudit).toBe(true);
        expect(auditExportCount).toBe(1);
      } else {
        expect(canDeleteOrViewAudit).toBe(false);
        expect(auditExportCount).toBe(0);
      }
    }
  });

  it('enforces leadership (Admin + Dept Head) and manager (Admin + Dept Head + AM) scopes', () => {
    const u = { email: 'user@example.test' };

    expect(isLeadershipUser(u, { role: 'admin' })).toBe(true);
    expect(isLeadershipUser(u, { role: 'department_head' })).toBe(true);
    expect(isLeadershipUser(u, { role: 'account_manager' })).toBe(false);
    expect(isLeadershipUser(u, { role: 'employee' })).toBe(false);

    expect(isManagerUser(u, { role: 'admin' })).toBe(true);
    expect(isManagerUser(u, { role: 'department_head' })).toBe(true);
    expect(isManagerUser(u, { role: 'account_manager' })).toBe(true);
    expect(isManagerUser(u, { role: 'employee' })).toBe(false);
    expect(isManagerUser(u, { role: 'client_portal' })).toBe(false);
    expect(isManagerUser(u, { role: 'pending' })).toBe(false);
  });

  it('restricts credential visibility strictly to Admin and matching responsible department', () => {
    expect(canAccessCredentialDepartment('admin', [], 'سيو')).toBe(true);
    expect(canAccessCredentialDepartment('department_head', ['سيو'], 'سيو')).toBe(true);
    expect(canAccessCredentialDepartment('department_head', ['سيو'], 'ميديا باينج')).toBe(false);
    expect(canAccessCredentialDepartment('account_manager', [], 'أكونت مانجمنت')).toBe(true);
    expect(canAccessCredentialDepartment('account_manager', [], 'سوشيال ميديا')).toBe(false);
    expect(canAccessCredentialDepartment('employee', ['سوشيال ميديا'], 'سوشيال ميديا')).toBe(true);
    expect(canAccessCredentialDepartment('employee', ['سوشيال ميديا'], 'أكونت مانجمنت')).toBe(false);
    expect(canAccessCredentialDepartment('client_portal', ['سيو'], 'سيو')).toBe(false);
    expect(canAccessCredentialDepartment('pending', ['سيو'], 'سيو')).toBe(false);
  });

  it('preserves the dynamic load cap formula (100% / number of active Account Managers)', () => {
    expect(
      computeDynamicLoadCap([
        { id: 'am1', name: 'AM 1', role: 'account_manager', isActive: true },
      ]).dynamicCapPercent
    ).toBe(100);

    expect(
      computeDynamicLoadCap([
        { id: 'am1', name: 'AM 1', role: 'account_manager', isActive: true },
        { id: 'am2', name: 'AM 2', role: 'account_manager', isActive: true },
      ]).dynamicCapPercent
    ).toBe(50);

    expect(
      computeDynamicLoadCap([
        { id: 'am1', name: 'AM 1', role: 'account_manager', isActive: true },
        { id: 'am2', name: 'AM 2', role: 'account_manager', isActive: true },
        { id: 'am3', name: 'AM 3', role: 'account_manager', isActive: true },
        { id: 'am4', name: 'AM 4', role: 'account_manager', isActive: true },
        { id: 'emp1', name: 'Emp 1', role: 'employee', isActive: true },
        { id: 'am_inactive', name: 'AM Old', role: 'account_manager', isActive: false },
      ]).dynamicCapPercent
    ).toBe(25);
  });
});
