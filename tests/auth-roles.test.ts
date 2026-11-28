import { describe, it, expect } from 'vitest';
import {
  getRoleLabelAr,
  isAccountManagerUser,
  isAdminUser,
  isClientPortalUser,
  isDepartmentHeadUser,
  isEmployeeUser,
  isUserSuspended,
  mapLegacyRole,
  resolveEffectiveRole,
} from '../src/utils/userStatusUtils';

describe('Critical Path 1 — Login & Role Resolution (Claims-First + Legacy Mapping)', () => {
  it('maps legacy roles cleanly to the Phase 1 canonical role model', () => {
    expect(mapLegacyRole('admin')).toBe('admin');
    expect(mapLegacyRole('account_manager_head')).toBe('department_head');
    expect(mapLegacyRole('manager')).toBe('department_head');
    expect(mapLegacyRole('department_head')).toBe('department_head');
    expect(mapLegacyRole('account_manager')).toBe('account_manager');
    expect(mapLegacyRole('member')).toBe('employee');
    expect(mapLegacyRole('user')).toBe('employee');
    expect(mapLegacyRole('employee')).toBe('employee');
    expect(mapLegacyRole('client_portal')).toBe('client_portal');
    expect(mapLegacyRole('pending')).toBe('pending');
    expect(mapLegacyRole('')).toBe('pending');
    expect(mapLegacyRole('unknown_garbage')).toBe('pending');
  });

  it('prefers Firebase Auth Custom Claim over users/{uid} Firestore fallback', () => {
    const resolved = resolveEffectiveRole('admin', 'employee');
    expect(resolved).toEqual({ role: 'admin', source: 'claim' });

    const legacyClaim = resolveEffectiveRole('account_manager_head', 'member');
    expect(legacyClaim).toEqual({ role: 'department_head', source: 'claim' });
  });

  it('falls back to users/{uid} Firestore role when custom claim is unset', () => {
    expect(resolveEffectiveRole(undefined, 'account_manager')).toEqual({
      role: 'account_manager',
      source: 'firestore',
    });
    expect(resolveEffectiveRole('', 'member')).toEqual({
      role: 'employee',
      source: 'firestore',
    });
  });

  it('enforces access gate with NO hard-coded super-admin email bypass', () => {
    const fakeAuthUser = { email: 'ahmedgoda.manager@gmail.com' } as any;

    // Even the historical owner email is blocked if role is pending or profile is suspended
    expect(isUserSuspended({ role: 'pending' }, fakeAuthUser, undefined)).toBe(true);
    expect(isUserSuspended({ role: 'admin', isSuspended: true }, fakeAuthUser, 'admin')).toBe(true);
    expect(isUserSuspended({ role: 'admin', status: 'موقوف' }, fakeAuthUser, 'admin')).toBe(true);
    expect(isUserSuspended(null, fakeAuthUser, undefined)).toBe(true);

    // Active staff role via claim or profile passes the gate
    expect(isUserSuspended({ role: 'admin', status: 'active' }, fakeAuthUser, 'admin')).toBe(false);
    expect(isUserSuspended({ role: 'employee', status: 'active' }, fakeAuthUser, undefined)).toBe(false);

    // client_portal role is not active internal staff
    expect(isUserSuspended({ role: 'client_portal' }, fakeAuthUser, 'client_portal')).toBe(true);
  });

  it('provides accurate role helper predicates and Arabic labels', () => {
    const u = { email: 'staff@example.test' };
    expect(isAdminUser(u, { role: 'admin' })).toBe(true);
    expect(isDepartmentHeadUser(u, { role: 'account_manager_head' })).toBe(true);
    expect(isAccountManagerUser(u, { role: 'account_manager' })).toBe(true);
    expect(isEmployeeUser(u, { role: 'member' })).toBe(true);
    expect(isClientPortalUser(u, { role: 'client_portal' })).toBe(true);

    // Suspended profile revokes admin helper even with claim
    expect(isAdminUser(u, { role: 'admin', disabled: true }, 'admin')).toBe(false);

    expect(getRoleLabelAr('admin')).toContain('Admin');
    expect(getRoleLabelAr('account_manager')).toContain('Account Manager');
    expect(getRoleLabelAr('department_head')).toContain('Department Head');
  });
});
