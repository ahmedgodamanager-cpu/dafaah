import { describe, it, expect } from 'vitest';
import {
  DEPARTMENT_IDS,
  DEPARTMENT_META,
  canViewClientContactNumber,
  canViewClientInDepartmentScope,
  canViewDepartment,
  canViewSocialMediaCredentials,
  countVisibleCredentials,
  filterCalendarEventsByDepartmentScope,
  filterClientsByDepartmentScope,
  filterCredentialsByDepartmentScope,
  filterFollowUpsByDepartmentScope,
  filterNotificationsByDepartmentScope,
  filterReportRowsByDepartmentScope,
  filterTasksByDepartmentScope,
  getApprovedDepartmentAssignment,
  isDepartmentScopedUser,
  isPendingOrUnassignedDepartmentUser,
} from '../src/utils/departmentScope';
import {
  FICTIONAL_PREVIEW_CLIENTS,
  FICTIONAL_PREVIEW_USERS,
  PREVIEW_CLIENT_ID_RAMAH_R2,
  PREVIEW_CLIENT_ID_SOOMI_R1,
} from '../src/data/previewDepartmentData';
import { computeDynamicLoadCap } from '../src/utils/workloadUtils';
import type { AppNotification, ScopedUserProfile } from '../src/types';

function makeApprovedFictionalUser(id: string): ScopedUserProfile {
  const base = FICTIONAL_PREVIEW_USERS.find((u) => u.id === id);
  if (!base) throw new Error(`Missing fictional user ${id}`);
  return {
    ...base,
    departmentAssignment: { ...base.defaultAssignment, clientIds: [...base.defaultAssignment.clientIds] },
  };
}

const socialMediaUser = makeApprovedFictionalUser('preview-test-social-media');
const seoUser = makeApprovedFictionalUser('preview-test-seo');
const mediaBuyingUser = makeApprovedFictionalUser('preview-test-media-buying');

const pendingEmployee: ScopedUserProfile = {
  id: 'preview-pending-employee',
  name: 'موظف تجريبي معلّق',
  role: 'employee',
  departmentAssignment: {
    department: 'social_media',
    clientIds: [PREVIEW_CLIENT_ID_RAMAH_R2],
    status: 'pending',
    assignedBy: 'Ahmed',
    assignedAt: '2026-11-21T09:00:00.000Z',
  },
};

const unassignedDeptHead: ScopedUserProfile = {
  id: 'preview-unassigned-head',
  name: 'رئيس قسم تجريبي بدون تخصيص',
  role: 'department_head',
  departmentAssignment: null,
};

const adminUser: ScopedUserProfile = {
  id: 'preview-admin-ahmed',
  name: 'Ahmed (Admin)',
  role: 'admin',
  claimRole: 'admin',
};

const sampleNotifications: (AppNotification & { department?: string })[] = [
  {
    id: 'n-r2-sm',
    userId: 'u1',
    title: 'تحديث مهام سوشيال ميديا',
    message: 'تمت إضافة مهمة سوشيال ميديا لعميل عبد الله / رمّاح',
    isRead: false,
    createdAt: '2026-11-21T10:00:00.000Z',
    type: 'system',
    linkToClientId: PREVIEW_CLIENT_ID_RAMAH_R2,
    department: 'social_media',
  },
  {
    id: 'n-r2-mb',
    userId: 'u1',
    title: 'تحديث حملة ميديا باينج',
    message: 'تنبيه ميزانية ميديا باينج لعميل عبد الله / رمّاح',
    isRead: false,
    createdAt: '2026-11-21T10:00:00.000Z',
    type: 'system',
    linkToClientId: PREVIEW_CLIENT_ID_RAMAH_R2,
    department: 'media_buying',
  },
  {
    id: 'n-r1-seo',
    userId: 'u1',
    title: 'تحديث مهام سيو',
    message: 'مهمة SEO جديدة لعميل سومي لاند R1',
    isRead: false,
    createdAt: '2026-11-21T10:00:00.000Z',
    type: 'system',
    linkToClientId: PREVIEW_CLIENT_ID_SOOMI_R1,
    department: 'seo',
  },
];

describe('Phase 8 — Department-Scoped Access (Single Source of Truth)', () => {
  it('defines exactly 3 canonical departments with Arabic + English labels and TaskCategory/CredentialDepartment mappings', () => {
    expect(DEPARTMENT_IDS).toEqual(['social_media', 'seo', 'media_buying']);
    expect(DEPARTMENT_META.social_media.labelAr).toBe('سوشيال ميديا');
    expect(DEPARTMENT_META.seo.labelAr).toBe('سيو');
    expect(DEPARTMENT_META.media_buying.labelAr).toBe('ميديا باينج');
    expect(DEPARTMENT_META.social_media.taskCategory).toBe('social_media');
    expect(DEPARTMENT_META.seo.taskCategory).toBe('seo');
    expect(DEPARTMENT_META.media_buying.taskCategory).toBe('media_buying');
    expect(DEPARTMENT_META.social_media.credentialDepartment).toBe('سوشيال ميديا');
    expect(DEPARTMENT_META.seo.credentialDepartment).toBe('سيو');
    expect(DEPARTMENT_META.media_buying.credentialDepartment).toBe('ميديا باينج');
  });

  it('marks only employee and department_head as department-scoped roles', () => {
    expect(isDepartmentScopedUser(socialMediaUser)).toBe(true);
    expect(isDepartmentScopedUser(unassignedDeptHead)).toBe(true);
    expect(isDepartmentScopedUser(adminUser)).toBe(false);
    expect(isDepartmentScopedUser({ role: 'account_manager' })).toBe(false);
    expect(isDepartmentScopedUser({ role: 'client_portal' })).toBe(false);
  });

  describe('(a) & (b) Fictional Employee 1 — Social Media assigned to Abdullah / Ramah R2', () => {
    it('sees ONLY Abdullah / Ramah R2 and ONLY social_media tasks and credentials', () => {
      const scopedClients = filterClientsByDepartmentScope(FICTIONAL_PREVIEW_CLIENTS, socialMediaUser);
      expect(scopedClients.map((c) => c.id)).toEqual([PREVIEW_CLIENT_ID_RAMAH_R2]);

      // Tasks: only social_media on R2 (2 tasks), zero seo/media_buying, zero R1
      const r2 = scopedClients[0];
      expect(r2.tasks.length).toBe(2);
      expect(r2.tasks.every((t) => t.category === 'social_media')).toBe(true);

      // Direct check on unassigned client R1 returns []
      const r1Client = FICTIONAL_PREVIEW_CLIENTS.find((c) => c.id === PREVIEW_CLIENT_ID_SOOMI_R1)!;
      expect(filterTasksByDepartmentScope(r1Client.tasks, socialMediaUser, r1Client)).toEqual([]);
      expect(canViewClientInDepartmentScope(socialMediaUser, r1Client)).toBe(false);

      // Credentials: only Instagram (سوشيال ميديا) + Salla access email for سوشيال ميديا;
      // owner mainEmailOrPhone stripped, adAccessAccounts empty, wordpressSites empty
      const r2Creds = filterCredentialsByDepartmentScope(r2.credentials, socialMediaUser, r2);
      expect(r2Creds.socialAccounts?.map((a) => a.id)).toEqual(['preview-cred-r2-sm-ig']);
      expect(r2Creds.adAccessAccounts).toEqual([]);
      expect(r2Creds.wordpressSites).toEqual([]);
      expect(r2Creds.sallaAccounts?.length).toBe(1);
      expect(r2Creds.sallaAccounts?.[0].mainEmailOrPhone).toBeUndefined();
      expect(r2Creds.sallaAccounts?.[0].accessEmails?.map((e) => e.id)).toEqual(['preview-cred-r2-salla-sm']);
      expect(countVisibleCredentials(r2Creds)).toBe(2);

      // Zero credentials for unassigned client R1
      const r1Creds = filterCredentialsByDepartmentScope(r1Client.credentials, socialMediaUser, r1Client);
      expect(countVisibleCredentials(r1Creds)).toBe(0);

      // Department gate checks
      expect(canViewDepartment(socialMediaUser, 'social_media')).toBe(true);
      expect(canViewDepartment(socialMediaUser, 'seo')).toBe(false);
      expect(canViewDepartment(socialMediaUser, 'media_buying')).toBe(false);

      // Follow-ups, calendar events, notifications
      const allFollowUps = FICTIONAL_PREVIEW_CLIENTS.flatMap((c) =>
        c.tasks.map((t) => ({ client: c, task: t, clientId: c.id, category: t.category }))
      );
      const smFollowUps = filterFollowUpsByDepartmentScope(allFollowUps, socialMediaUser);
      expect(smFollowUps.length).toBe(2);
      expect(smFollowUps.every((i) => i.clientId === PREVIEW_CLIENT_ID_RAMAH_R2 && i.category === 'social_media')).toBe(true);

      const smCal = filterCalendarEventsByDepartmentScope(allFollowUps, socialMediaUser);
      expect(smCal.length).toBe(2);

      const smNotifs = filterNotificationsByDepartmentScope(
        sampleNotifications,
        socialMediaUser,
        FICTIONAL_PREVIEW_CLIENTS
      );
      expect(smNotifs.map((n) => n.id)).toEqual(['n-r2-sm']);
    });
  });

  describe('(a) & (b) Fictional Employee 2 — SEO assigned to Soomi Land R1', () => {
    it('sees ONLY Soomi Land R1 and ONLY seo tasks and credentials', () => {
      const scopedClients = filterClientsByDepartmentScope(FICTIONAL_PREVIEW_CLIENTS, seoUser);
      expect(scopedClients.map((c) => c.id)).toEqual([PREVIEW_CLIENT_ID_SOOMI_R1]);

      const r1 = scopedClients[0];
      expect(r1.tasks.length).toBe(2);
      expect(r1.tasks.every((t) => t.category === 'seo')).toBe(true);

      // Unassigned client R2 blocked
      const r2Client = FICTIONAL_PREVIEW_CLIENTS.find((c) => c.id === PREVIEW_CLIENT_ID_RAMAH_R2)!;
      expect(filterTasksByDepartmentScope(r2Client.tasks, seoUser, r2Client)).toEqual([]);
      expect(countVisibleCredentials(filterCredentialsByDepartmentScope(r2Client.credentials, seoUser, r2Client))).toBe(0);

      // Credentials on R1: only WordPress (سيو) + Salla access email for سيو
      const r1Creds = filterCredentialsByDepartmentScope(r1.credentials, seoUser, r1);
      expect(r1Creds.wordpressSites?.map((w) => w.id)).toEqual(['preview-cred-r1-seo-wp']);
      expect(r1Creds.socialAccounts).toEqual([]);
      expect(r1Creds.adAccessAccounts).toEqual([]);
      expect(r1Creds.sallaAccounts?.[0].mainEmailOrPhone).toBeUndefined();
      expect(r1Creds.sallaAccounts?.[0].accessEmails?.map((e) => e.id)).toEqual(['preview-cred-r1-salla-seo']);
      expect(countVisibleCredentials(r1Creds)).toBe(2);

      expect(canViewDepartment(seoUser, 'seo')).toBe(true);
      expect(canViewDepartment(seoUser, 'social_media')).toBe(false);
      expect(canViewDepartment(seoUser, 'media_buying')).toBe(false);

      const seoNotifs = filterNotificationsByDepartmentScope(
        sampleNotifications,
        seoUser,
        FICTIONAL_PREVIEW_CLIENTS
      );
      expect(seoNotifs.map((n) => n.id)).toEqual(['n-r1-seo']);
    });
  });

  describe('(a) & (b) Fictional Employee 3 — Media Buying assigned to Abdullah / Ramah R2', () => {
    it('sees ONLY Abdullah / Ramah R2 and ONLY media_buying tasks and credentials', () => {
      const scopedClients = filterClientsByDepartmentScope(FICTIONAL_PREVIEW_CLIENTS, mediaBuyingUser);
      expect(scopedClients.map((c) => c.id)).toEqual([PREVIEW_CLIENT_ID_RAMAH_R2]);

      const r2 = scopedClients[0];
      expect(r2.tasks.length).toBe(2);
      expect(r2.tasks.every((t) => t.category === 'media_buying')).toBe(true);

      // Unassigned client R1 blocked
      const r1Client = FICTIONAL_PREVIEW_CLIENTS.find((c) => c.id === PREVIEW_CLIENT_ID_SOOMI_R1)!;
      expect(filterTasksByDepartmentScope(r1Client.tasks, mediaBuyingUser, r1Client)).toEqual([]);
      expect(countVisibleCredentials(filterCredentialsByDepartmentScope(r1Client.credentials, mediaBuyingUser, r1Client))).toBe(0);

      // Credentials on R2: only Snapchat Ads (ميديا باينج) + Salla access email for ميديا باينج
      const r2Creds = filterCredentialsByDepartmentScope(r2.credentials, mediaBuyingUser, r2);
      expect(r2Creds.adAccessAccounts?.map((a) => a.id)).toEqual(['preview-cred-r2-mb-snap']);
      expect(r2Creds.socialAccounts).toEqual([]);
      expect(r2Creds.wordpressSites).toEqual([]);
      expect(r2Creds.sallaAccounts?.[0].mainEmailOrPhone).toBeUndefined();
      expect(r2Creds.sallaAccounts?.[0].accessEmails?.map((e) => e.id)).toEqual(['preview-cred-r2-salla-mb']);
      expect(countVisibleCredentials(r2Creds)).toBe(2);

      expect(canViewDepartment(mediaBuyingUser, 'media_buying')).toBe(true);
      expect(canViewDepartment(mediaBuyingUser, 'social_media')).toBe(false);
      expect(canViewDepartment(mediaBuyingUser, 'seo')).toBe(false);

      const mbNotifs = filterNotificationsByDepartmentScope(
        sampleNotifications,
        mediaBuyingUser,
        FICTIONAL_PREVIEW_CLIENTS
      );
      expect(mbNotifs.map((n) => n.id)).toEqual(['n-r2-mb']);
    });
  });

  describe('(c) Pending and unassigned department users see NOTHING', () => {
    it('blocks all clients, tasks, credentials, follow-ups, calendar, reports, and notifications for pending employee', () => {
      expect(getApprovedDepartmentAssignment(pendingEmployee)).toBeNull();
      expect(isPendingOrUnassignedDepartmentUser(pendingEmployee)).toBe(true);
      expect(filterClientsByDepartmentScope(FICTIONAL_PREVIEW_CLIENTS, pendingEmployee)).toEqual([]);

      for (const client of FICTIONAL_PREVIEW_CLIENTS) {
        expect(filterTasksByDepartmentScope(client.tasks, pendingEmployee, client)).toEqual([]);
        expect(countVisibleCredentials(filterCredentialsByDepartmentScope(client.credentials, pendingEmployee, client))).toBe(0);
        expect(canViewClientInDepartmentScope(pendingEmployee, client)).toBe(false);
      }

      const reportRows = FICTIONAL_PREVIEW_CLIENTS.map((c) => ({ clientId: c.id, department: 'social_media' }));
      expect(filterReportRowsByDepartmentScope(reportRows, pendingEmployee)).toEqual([]);
      expect(filterFollowUpsByDepartmentScope(reportRows, pendingEmployee)).toEqual([]);
      expect(filterCalendarEventsByDepartmentScope(reportRows, pendingEmployee)).toEqual([]);
      expect(filterNotificationsByDepartmentScope(sampleNotifications, pendingEmployee, FICTIONAL_PREVIEW_CLIENTS)).toEqual([]);
    });

    it('blocks all data for unassigned department_head', () => {
      expect(getApprovedDepartmentAssignment(unassignedDeptHead)).toBeNull();
      expect(isPendingOrUnassignedDepartmentUser(unassignedDeptHead)).toBe(true);
      expect(filterClientsByDepartmentScope(FICTIONAL_PREVIEW_CLIENTS, unassignedDeptHead)).toEqual([]);
      expect(canViewDepartment(unassignedDeptHead, 'seo')).toBe(false);
    });
  });

  describe('(d) Admin sees ALL clients, departments, tasks, credentials, and notifications', () => {
    it('does not restrict Admin on any selector', () => {
      const adminClients = filterClientsByDepartmentScope(FICTIONAL_PREVIEW_CLIENTS, adminUser);
      expect(adminClients.length).toBe(2);
      const totalTasks = adminClients.reduce((sum, c) => sum + c.tasks.length, 0);
      expect(totalTasks).toBe(9); // 5 on R2 + 4 on R1 across all 3 departments

      for (const dept of DEPARTMENT_IDS) {
        expect(canViewDepartment(adminUser, dept)).toBe(true);
      }

      const r2 = FICTIONAL_PREVIEW_CLIENTS[0];
      const r2AdminCreds = filterCredentialsByDepartmentScope(r2.credentials, adminUser, r2);
      expect(r2AdminCreds.socialAccounts?.length).toBe(1);
      expect(r2AdminCreds.adAccessAccounts?.length).toBe(1);
      expect(r2AdminCreds.wordpressSites?.length).toBe(1);
      expect(r2AdminCreds.sallaAccounts?.[0].mainEmailOrPhone).toBe('owner-r2@fictional-preview.local');
      expect(r2AdminCreds.sallaAccounts?.[0].accessEmails?.length).toBe(3);

      const adminNotifs = filterNotificationsByDepartmentScope(
        sampleNotifications,
        adminUser,
        FICTIONAL_PREVIEW_CLIENTS
      );
      expect(adminNotifs.length).toBe(3);
    });
  });

  describe('(e) Dynamic load cap remains unchanged (100% / number of Account Managers)', () => {
    it('computes 100 / accountManagerCount accurately without counting department employees', () => {
      const makeAm = (idx: number) => ({
        id: `am-${idx}`,
        name: `Test AM ${idx}`,
        role: 'account_manager' as const,
        isActive: true,
      });
      const deptEmp = {
        id: 'emp-1',
        name: 'Test Dept Employee',
        role: 'employee' as const,
        isActive: true,
      };
      const adminRec = {
        id: 'adm-1',
        name: 'Admin',
        role: 'admin' as const,
        isActive: true,
      };

      expect(computeDynamicLoadCap([makeAm(1), deptEmp, adminRec])).toEqual({
        accountManagerCount: 1,
        effectiveDivisor: 1,
        dynamicCapPercent: 100,
      });
      expect(computeDynamicLoadCap([makeAm(1), makeAm(2), deptEmp])).toEqual({
        accountManagerCount: 2,
        effectiveDivisor: 2,
        dynamicCapPercent: 50,
      });
      expect(computeDynamicLoadCap([makeAm(1), makeAm(2), makeAm(3), makeAm(4)])).toEqual({
        accountManagerCount: 4,
        effectiveDivisor: 4,
        dynamicCapPercent: 25,
      });
      expect(computeDynamicLoadCap([deptEmp, adminRec])).toEqual({
        accountManagerCount: 0,
        effectiveDivisor: 1,
        dynamicCapPercent: 100,
      });
    });
  });

  describe('(f) Direct client.departmentAssignments scoping for active employees without user.departmentAssignment', () => {
    it('grants access strictly to assigned client & department (tasks, credentials, follow-ups, calendar, notifications) while keeping pending/unassigned users blocked', () => {
      const r1WithSocialAssignee = {
        ...FICTIONAL_PREVIEW_CLIENTS.find((c) => c.id === PREVIEW_CLIENT_ID_SOOMI_R1)!,
        departmentAssignments: { social_media: 'uid-mariam-sm' },
      };
      const r2Unassigned = {
        ...FICTIONAL_PREVIEW_CLIENTS.find((c) => c.id === PREVIEW_CLIENT_ID_RAMAH_R2)!,
        departmentAssignments: {},
      };
      const allClients = [r2Unassigned, r1WithSocialAssignee];

      const mariamEmployee: ScopedUserProfile = {
        uid: 'uid-mariam-sm',
        id: 'uid-mariam-sm',
        name: 'Mariam Ateya',
        role: 'employee',
        departments: ['سوشيال ميديا'],
        departmentAssignment: null,
      };

      // Not trapped behind waiting-approval empty state when clients include her assignment
      expect(isPendingOrUnassignedDepartmentUser(mariamEmployee, allClients)).toBe(false);
      // Unassigned client-less check or unassigned employee remains blocked
      expect(isPendingOrUnassignedDepartmentUser(unassignedDeptHead, allClients)).toBe(true);
      expect(filterClientsByDepartmentScope(allClients, unassignedDeptHead)).toEqual([]);

      // Sees ONLY Soomi R1 (never Abdullah R2)
      const scopedClients = filterClientsByDepartmentScope(allClients, mariamEmployee);
      expect(scopedClients.map((c) => c.id)).toEqual([PREVIEW_CLIENT_ID_SOOMI_R1]);
      expect(canViewClientInDepartmentScope(mariamEmployee, r1WithSocialAssignee)).toBe(true);
      expect(canViewClientInDepartmentScope(mariamEmployee, r2Unassigned)).toBe(false);

      // Sees ONLY social_media tasks on Soomi R1
      expect(scopedClients[0].tasks.length).toBeGreaterThan(0);
      expect(scopedClients[0].tasks.every((t) => t.category === 'social_media')).toBe(true);
      expect(filterTasksByDepartmentScope(r2Unassigned.tasks, mariamEmployee, r2Unassigned)).toEqual([]);

      // Sees ONLY social_media credentials on Soomi R1 (zero seo/media_buying, zero R2)
      expect(canViewDepartment(mariamEmployee, 'سوشيال ميديا', r1WithSocialAssignee)).toBe(true);
      expect(canViewDepartment(mariamEmployee, 'سيو', r1WithSocialAssignee)).toBe(false);
      expect(canViewDepartment(mariamEmployee, 'سوشيال ميديا', r2Unassigned)).toBe(false);
      const r1Creds = filterCredentialsByDepartmentScope(
        r1WithSocialAssignee.credentials,
        mariamEmployee,
        r1WithSocialAssignee
      );
      expect(r1Creds.wordpressSites).toEqual([]);
      expect(r1Creds.adAccessAccounts).toEqual([]);
      expect(r1Creds.socialAccounts?.every((a) => a.department === 'سوشيال ميديا')).toBe(true);
      expect(
        countVisibleCredentials(
          filterCredentialsByDepartmentScope(r2Unassigned.credentials, mariamEmployee, r2Unassigned)
        )
      ).toBe(0);

      // Follow-ups & calendar events stay strictly scoped to R1 + social_media
      const allItems = allClients.flatMap((c) =>
        c.tasks.map((t) => ({ client: c, task: t, clientId: c.id, category: t.category }))
      );
      const followUps = filterFollowUpsByDepartmentScope(allItems, mariamEmployee);
      expect(followUps.length).toBeGreaterThan(0);
      expect(
        followUps.every((i) => i.clientId === PREVIEW_CLIENT_ID_SOOMI_R1 && i.category === 'social_media')
      ).toBe(true);

      const calEvents = filterCalendarEventsByDepartmentScope(allItems, mariamEmployee);
      expect(calEvents.length).toBe(followUps.length);

      // Notifications: sees R1 social_media only (not R1 seo, not R2)
      const notifs = [
        ...sampleNotifications,
        {
          id: 'n-r1-sm',
          userId: 'uid-mariam-sm',
          title: 'تحديث مهام سوشيال ميديا',
          message: 'مهمة سوشيال ميديا لعميل سومي لاند R1',
          isRead: false,
          createdAt: '2026-11-23T09:00:00.000Z',
          type: 'system' as const,
          linkToClientId: PREVIEW_CLIENT_ID_SOOMI_R1,
          department: 'social_media',
        },
      ];
      expect(filterNotificationsByDepartmentScope(notifs, mariamEmployee, allClients).map((n) => n.id)).toEqual([
        'n-r1-sm',
      ]);

      // Explicitly pending employee stays strictly blocked even if listed in client.departmentAssignments
      const explicitlyPendingMariam: ScopedUserProfile = {
        ...mariamEmployee,
        departmentAssignment: {
          department: 'social_media',
          clientIds: [PREVIEW_CLIENT_ID_SOOMI_R1],
          status: 'pending',
        },
      };
      expect(isPendingOrUnassignedDepartmentUser(explicitlyPendingMariam, allClients)).toBe(true);
      expect(filterClientsByDepartmentScope(allClients, explicitlyPendingMariam)).toEqual([]);
      expect(canViewClientInDepartmentScope(explicitlyPendingMariam, r1WithSocialAssignee)).toBe(false);
    });

    it('hides and strips client phone numbers for Social Media, SEO, and Media Buying employees while keeping them visible for Admin and Account Managers', () => {
      const r1WithPhone = {
        ...FICTIONAL_PREVIEW_CLIENTS.find((c) => c.id === PREVIEW_CLIENT_ID_SOOMI_R1)!,
        clientNumber: '+966 53 641 3541',
        departmentAssignments: {
          social_media: 'uid-mariam-sm',
          seo: 'uid-seo-emp',
          media_buying: 'uid-mb-emp',
        },
      };

      const amUser: ScopedUserProfile = {
        uid: 'uid-am',
        role: 'account_manager',
      };
      const mariamSm: ScopedUserProfile = {
        uid: 'uid-mariam-sm',
        role: 'employee',
        departmentAssignment: null,
      };
      const seoEmp: ScopedUserProfile = {
        uid: 'uid-seo-emp',
        role: 'employee',
        departmentAssignment: null,
      };
      const mbEmp: ScopedUserProfile = {
        uid: 'uid-mb-emp',
        role: 'employee',
        departmentAssignment: null,
      };

      expect(canViewClientContactNumber(adminUser)).toBe(true);
      expect(canViewClientContactNumber(amUser)).toBe(true);
      expect(canViewClientContactNumber(mariamSm)).toBe(false);
      expect(canViewClientContactNumber(seoEmp)).toBe(false);
      expect(canViewClientContactNumber(mbEmp)).toBe(false);
      expect(canViewClientContactNumber(socialMediaUser)).toBe(false);
      expect(canViewClientContactNumber(seoUser)).toBe(false);
      expect(canViewClientContactNumber(mediaBuyingUser)).toBe(false);

      // Admin & AM keep the real phone number
      expect(filterClientsByDepartmentScope([r1WithPhone], adminUser)[0].clientNumber).toBe('+966 53 641 3541');
      expect(filterClientsByDepartmentScope([r1WithPhone], amUser)[0].clientNumber).toBe('+966 53 641 3541');

      // Social Media, SEO, and Media Buying employees receive empty clientNumber
      expect(filterClientsByDepartmentScope([r1WithPhone], mariamSm)[0].clientNumber).toBe('');
      expect(filterClientsByDepartmentScope([r1WithPhone], seoEmp)[0].clientNumber).toBe('');
      expect(filterClientsByDepartmentScope([r1WithPhone], mbEmp)[0].clientNumber).toBe('');
    });

    it('hides Social Media accounts and passwords from SEO and Media Buying employees even if mis-tagged, while keeping them visible for Social Media, Account Manager, and Admin', () => {
      const baseR1 = FICTIONAL_PREVIEW_CLIENTS.find((c) => c.id === PREVIEW_CLIENT_ID_SOOMI_R1)!;
      const clientWithSocialPass = {
        ...baseR1,
        departmentAssignments: {
          social_media: 'uid-mariam-sm',
          seo: 'uid-seo-emp',
          media_buying: 'uid-mb-emp',
        },
        credentials: {
          ...baseR1.credentials,
          socialAccounts: [
            {
              id: 'soc-sm-1',
              platform: 'Instagram',
              username: '@soomi_ig',
              password: 'enc:v1:secret-ig-password',
              department: 'سوشيال ميديا' as const,
            },
            {
              id: 'soc-mistagged-seo',
              platform: 'TikTok',
              username: '@soomi_tt',
              password: 'enc:v1:secret-tt-password',
              department: 'سيو' as const,
            },
            {
              id: 'soc-mistagged-mb',
              platform: 'Snapchat',
              username: '@soomi_snap',
              password: 'enc:v1:secret-snap-password',
              department: 'ميديا باينج' as const,
            },
            {
              id: 'soc-mistagged-general',
              platform: 'X',
              username: '@soomi_x',
              password: 'enc:v1:secret-x-password',
              department: 'عام' as const,
            },
          ],
        },
      };

      const amUser: ScopedUserProfile = { uid: 'uid-am', role: 'account_manager' };
      const clientPortalUser: ScopedUserProfile = { uid: 'uid-portal', role: 'client_portal' };
      const mariamSm: ScopedUserProfile = { uid: 'uid-mariam-sm', role: 'employee', departmentAssignment: null };
      const seoEmp: ScopedUserProfile = { uid: 'uid-seo-emp', role: 'employee', departmentAssignment: null };
      const mbEmp: ScopedUserProfile = { uid: 'uid-mb-emp', role: 'employee', departmentAssignment: null };

      // Helper verdicts
      expect(canViewSocialMediaCredentials(adminUser, clientWithSocialPass)).toBe(true);
      expect(canViewSocialMediaCredentials(amUser, clientWithSocialPass)).toBe(true);
      expect(canViewSocialMediaCredentials(mariamSm, clientWithSocialPass)).toBe(true);
      expect(canViewSocialMediaCredentials(seoEmp, clientWithSocialPass)).toBe(false);
      expect(canViewSocialMediaCredentials(mbEmp, clientWithSocialPass)).toBe(false);
      expect(canViewSocialMediaCredentials(seoUser, clientWithSocialPass)).toBe(false);
      expect(canViewSocialMediaCredentials(mediaBuyingUser, clientWithSocialPass)).toBe(false);
      expect(canViewSocialMediaCredentials(pendingEmployee, clientWithSocialPass)).toBe(false);
      expect(canViewSocialMediaCredentials(clientPortalUser, clientWithSocialPass)).toBe(false);

      // SEO employee gets ZERO socialAccounts (even the one mis-tagged 'سيو' or 'عام')
      const seoScoped = filterClientsByDepartmentScope([clientWithSocialPass], seoEmp)[0];
      expect(seoScoped.credentials?.socialAccounts).toEqual([]);
      expect(filterCredentialsByDepartmentScope(clientWithSocialPass.credentials, seoEmp, clientWithSocialPass).socialAccounts).toEqual([]);

      // Media Buying employee gets ZERO socialAccounts (even the one mis-tagged 'ميديا باينج' or 'عام')
      const mbScoped = filterClientsByDepartmentScope([clientWithSocialPass], mbEmp)[0];
      expect(mbScoped.credentials?.socialAccounts).toEqual([]);
      expect(filterCredentialsByDepartmentScope(clientWithSocialPass.credentials, mbEmp, clientWithSocialPass).socialAccounts).toEqual([]);

      // Social Media employee sees ONLY the properly-scoped 'سوشيال ميديا' social account
      const smScoped = filterClientsByDepartmentScope([clientWithSocialPass], mariamSm)[0];
      expect(smScoped.credentials?.socialAccounts?.map((a) => a.id)).toEqual(['soc-sm-1']);

      // Admin and Account Manager keep full social accounts
      expect(filterClientsByDepartmentScope([clientWithSocialPass], adminUser)[0].credentials?.socialAccounts?.length).toBe(4);
      expect(filterClientsByDepartmentScope([clientWithSocialPass], amUser)[0].credentials?.socialAccounts?.length).toBe(4);
    });

    it('grants access to an active employee who is whole-client owner (createdBy) or departmentAssignments.account_manager on their assigned clients only', () => {
      const r2OwnedByIkon = {
        ...FICTIONAL_PREVIEW_CLIENTS.find((c) => c.id === PREVIEW_CLIENT_ID_RAMAH_R2)!,
        clientNumber: '+966 50 111 2222',
        createdBy: 'uid-ikon-am1',
        departmentAssignments: {},
      };
      const r1AmAssignedToIkon = {
        ...FICTIONAL_PREVIEW_CLIENTS.find((c) => c.id === PREVIEW_CLIENT_ID_SOOMI_R1)!,
        clientNumber: '+966 53 641 3541',
        createdBy: 'uid-someone-else',
        departmentAssignments: {
          account_manager: 'uid-ikon-am1',
          social_media: 'uid-mariam-sm',
        },
      };
      const otherClientUnassigned = {
        ...FICTIONAL_PREVIEW_CLIENTS.find((c) => c.id === PREVIEW_CLIENT_ID_SOOMI_R1)!,
        id: 'cli-other-client',
        code: 'R9',
        clientName: 'Other Unassigned Client',
        createdBy: 'uid-other-owner',
        departmentAssignments: { account_manager: 'uid-other-owner' },
      };
      const allClients = [r2OwnedByIkon, r1AmAssignedToIkon, otherClientUnassigned];

      const ikonEmployee: ScopedUserProfile = {
        uid: 'uid-ikon-am1',
        id: 'uid-ikon-am1',
        name: 'Ikonaccountmanager1',
        role: 'employee',
        departments: ['عام'],
        departmentAssignment: null,
      };

      expect(isPendingOrUnassignedDepartmentUser(ikonEmployee, allClients)).toBe(false);
      expect(canViewClientInDepartmentScope(ikonEmployee, r2OwnedByIkon)).toBe(true);
      expect(canViewClientInDepartmentScope(ikonEmployee, r1AmAssignedToIkon)).toBe(true);
      expect(canViewClientInDepartmentScope(ikonEmployee, otherClientUnassigned)).toBe(false);

      const scoped = filterClientsByDepartmentScope(allClients, ikonEmployee);
      expect(scoped.map((c) => c.id)).toEqual([PREVIEW_CLIENT_ID_RAMAH_R2, PREVIEW_CLIENT_ID_SOOMI_R1]);
      expect(scoped[0].tasks.length).toBe(r2OwnedByIkon.tasks.length);
      expect(scoped[0].clientNumber).toBe('+966 50 111 2222');
      expect(canViewClientContactNumber(ikonEmployee, r2OwnedByIkon)).toBe(true);
      expect(canViewClientContactNumber(ikonEmployee, otherClientUnassigned)).toBe(false);
      expect(canViewSocialMediaCredentials(ikonEmployee, r1AmAssignedToIkon)).toBe(true);

      // Explicitly pending employee stays strictly blocked even if listed as createdBy / account_manager
      const pendingOwner: ScopedUserProfile = {
        ...ikonEmployee,
        departmentAssignment: {
          department: 'social_media',
          clientIds: [PREVIEW_CLIENT_ID_RAMAH_R2],
          status: 'pending',
        },
      };
      expect(isPendingOrUnassignedDepartmentUser(pendingOwner, allClients)).toBe(true);
      expect(filterClientsByDepartmentScope(allClients, pendingOwner)).toEqual([]);
      expect(canViewClientInDepartmentScope(pendingOwner, r2OwnedByIkon)).toBe(false);
    });
  });
});

