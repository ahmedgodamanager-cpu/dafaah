import { describe, it, expect } from 'vitest';
import { normalizeClientDoc, normalizeTask, isGarbageTask } from '../src/utils/taskStore';
import { checkClientDuplication } from '../src/utils/clientValidation';
import { generateTasksFromTemplate, TASK_TEMPLATES } from '../src/data/taskTemplates';
import { calculateClientProgress } from '../src/utils/dateUtils';
import { filterClientsForExport } from '../src/utils/exportSanitizer';
import { isTaskOnHold } from '../src/utils/holdUtils';
import type { AuditLogEntry, Client, TaskItem } from '../src/types';

describe('Critical Path 2 — Opening a Client (Shaping, Soft-Delete Exclusion, Duplication)', () => {
  it('shapes a valid Firestore client document and rejects zombie documents', () => {
    const valid = normalizeClientDoc(
      {
        code: 'STG-01',
        clientName: 'عميل تجريبي',
        clientNumber: '966500000101',
        contract: 'فل باكدج',
        durationMonths: 6,
      },
      'cli_1'
    );
    expect(valid).not.toBeNull();
    expect(valid?.id).toBe('cli_1');
    expect(valid?.code).toBe('STG-01');
    expect(valid?.durationMonths).toBe(6);

    // Zombie document with only lastUpdated is rejected (returns null)
    const zombie = normalizeClientDoc({ lastUpdated: '2026-11-20T00:00:00Z' }, 'cli_zombie');
    expect(zombie).toBeNull();
  });

  it('excludes soft-deleted clients from operational datasets by default', () => {
    const clients: Client[] = [
      {
        id: 'c_active',
        code: 'A1',
        clientName: 'Active Client',
        clientNumber: '966511111111',
        groupName: 'Active Group',
        contract: 'سيو فقط',
        startDate: '2026-01-01',
        endDate: '2026-12-31',
        durationMonths: 12,
        caseStatus: 'نشط',
        tasks: [],
        createdAt: '2026-01-01T00:00:00Z',
      },
      {
        id: 'c_deleted',
        code: 'D1',
        clientName: 'Deleted Client',
        clientNumber: '966522222222',
        groupName: 'Deleted Group',
        contract: 'سيو فقط',
        startDate: '2026-01-01',
        endDate: '2026-12-31',
        durationMonths: 12,
        caseStatus: 'مؤجل',
        isDeleted: true,
        deletedAt: '2026-11-10T00:00:00Z',
        deletedBy: 'admin_1',
        tasks: [],
        createdAt: '2026-01-01T00:00:00Z',
      },
    ];

    const visible = filterClientsForExport(clients, { role: 'account_manager' });
    expect(visible.map((c) => c.id)).toEqual(['c_active']);
  });

  it('detects duplicate client code, phone, and group name while allowing self-edit', () => {
    const existing = [
      { id: 'c1', code: 'R10', clientNumber: '966500000101', groupName: 'مجموعة الأفق' },
    ];

    expect(checkClientDuplication({ code: ' r10 ' }, existing).isDuplicate).toBe(true);
    expect(checkClientDuplication({ clientNumber: '966500000101' }, existing).isDuplicate).toBe(true);
    expect(checkClientDuplication({ groupName: 'مجموعة الأفق' }, existing).isDuplicate).toBe(true);
    // Editing the same client ID is allowed
    expect(
      checkClientDuplication({ id: 'c1', code: 'R10', clientNumber: '966500000101' }, existing).isDuplicate
    ).toBe(false);
  });
});

describe('Critical Path 4 & 5 — Creating & Closing Tasks (Templates, Validation, Status & Audit)', () => {
  it('generates valid tasks from every standard template skipping weekends (Fri/Sat)', () => {
    for (const tpl of TASK_TEMPLATES) {
      const tasks = generateTasksFromTemplate(tpl.id, '2026-11-01', {
        assignee: 'Staging User',
        createdBy: 'stg_admin',
        existingTaskCount: 5,
        idPrefix: `test_${tpl.id}`,
      });

      expect(tasks.length).toBe(tpl.tasks.length);
      expect(tasks[0].taskNumber).toBe('6');
      expect(tasks[0].completed).toBe(false);
      expect(tasks[0].assignedTo).toBe('Staging User');

      for (const task of tasks) {
        expect(isGarbageTask(task)).toBe(false);
        expect(task.dueDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        const day = new Date(`${task.dueDate}T12:00:00Z`).getUTCDay();
        // Friday (5) and Saturday (6) are excluded business days
        expect(day).not.toBe(5);
        expect(day).not.toBe(6);
      }
    }
  });

  it('rejects unknown task template IDs', () => {
    expect(() => generateTasksFromTemplate('invalid_tpl' as any, '2026-11-01')).toThrow();
  });

  it('normalizes task records and updates client completion progress when a task is closed', () => {
    const rawTask = normalizeTask(
      { title: 'إعداد خطة SEO', category: 'seo', dueDate: '2026-11-20', completed: false },
      'task_1'
    );
    const secondTask = normalizeTask(
      { title: 'إطلاق حملة', category: 'media_buying', dueDate: '2026-11-22', completed: false },
      'task_2'
    );

    const clientBefore: Client = {
      id: 'c_prog',
      code: 'P1',
      clientName: 'Progress Client',
      clientNumber: '966500000555',
      groupName: 'Progress Group',
      contract: 'فل باكدج',
      startDate: '2026-11-01',
      endDate: '2027-02-01',
      durationMonths: 3,
      caseStatus: 'نشط',
      tasks: [rawTask, secondTask],
      createdAt: '2026-11-01T00:00:00Z',
    };

    const progressBefore = calculateClientProgress(clientBefore);
    expect(progressBefore.completedTasks).toBe(0);
    expect(progressBefore.progressPercent).toBe(0);

    // Close first task (status transition -> completed: true + completedAt timestamp)
    const closedTask: TaskItem = {
      ...rawTask,
      completed: true,
      completedAt: '2026-11-20T10:30:00.000Z',
    };
    const progressAfter = calculateClientProgress({
      ...clientBefore,
      tasks: [closedTask, secondTask],
    });
    expect(progressAfter.completedTasks).toBe(1);
    expect(progressAfter.totalTasks).toBe(2);
    expect(progressAfter.progressPercent).toBe(50);
  });

  it('recognizes formal Hold state on tasks and validates audit log entry shapes', () => {
    const heldTask: TaskItem = {
      id: 't_hold',
      taskNumber: '1',
      title: 'مهمة معلقة',
      category: 'seo',
      startDate: '2026-11-01',
      dueDate: '2026-11-10',
      completed: false,
      isOnHold: true,
      holdReason: 'بانتظار اعتماد العميل',
    };
    expect(isTaskOnHold(heldTask)).toBe(true);

    const auditSample: AuditLogEntry = {
      id: 'aud_hold_1',
      actorUid: 'stg_user_admin',
      actorEmail: 'staging-admin@example.test',
      actorRole: 'admin',
      action: 'hold_start',
      clientId: 'stg_client_alpha',
      clientName: 'Staging Alpha',
      field: 'task:t_hold',
      department: 'سيو',
      at: '2026-11-20T11:00:00.000Z',
    };
    expect(auditSample.action).toBe('hold_start');
    expect(auditSample.actorRole).toBe('admin');
  });
});
