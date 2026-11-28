import { describe, expect, it } from 'vitest';
import { Client } from '../src/types';
import {
  buildMonthlyReportCsv,
  buildMonthlyReportJson,
  computePerClientMonthlyReports,
  getNextMonthYear,
  getPreviousMonthYear,
} from '../src/utils/monthlyReportUtils';

describe('Phase 7 — Monthly Client Reports & Credential-Free Export', () => {
  const sampleClients: Client[] = [
    {
      id: 'fictional-mr-1',
      code: 'MR-01',
      clientName: 'متجر الريادة التجريبي',
      clientNumber: '0501234567',
      groupName: 'تجريبي',
      companyName: 'رمّاح - Ramah',
      contract: 'باقة نمو',
      contractDate: '2026-09-01',
      caseStatus: 'نشط',
      startDate: '2026-09-01',
      endDate: '2027-03-01',
      durationMonths: 6,
      createdAt: '2026-09-01T00:00:00Z',
      credentials: {
        gmailEmail: 'private@riada.test',
        gmailPassword: 'SecretGmailPassword!123',
        sallaAccounts: [
          {
            id: 's1',
            storeName: 'سلة الريادة',
            authMethod: 'api_token',
            mainPassword: 'SallaSecretPassword!456',
            apiToken: 'enc:v1:U2VjcmV0QXBpVG9rZW5QYXlsb2FkMTIzNDU2Nzg5MA==',
          },
        ],
      },
      tasks: [
        {
          id: 't1',
          taskNumber: '1',
          title: 'مهمة مكتملة في نوفمبر',
          category: 'account_management',
          startDate: '2026-11-01',
          dueDate: '2026-11-10',
          completed: true,
          completedAt: '2026-11-08',
        },
        {
          id: 't2',
          taskNumber: '2',
          title: 'مهمة متأخرة في نوفمبر',
          category: 'seo',
          startDate: '2026-11-01',
          dueDate: '2026-11-12',
          completed: false,
        },
        {
          id: 't3',
          taskNumber: '3',
          title: 'مهمة معلقة خلال نوفمبر',
          category: 'media_buying',
          startDate: '2026-11-02',
          dueDate: '2026-11-15',
          completed: false,
          isOnHold: true,
          holdStartDate: '2026-11-10',
          holdExpectedResumeDate: '2026-11-15',
          holdReason: 'بانتظار مراجعة العميل',
        },
        {
          id: 't4',
          taskNumber: '4',
          title: 'مهمة مستحقة الشهر القادم',
          category: 'social_media',
          startDate: '2026-11-25',
          dueDate: '2026-12-08',
          completed: false,
        },
      ],
    },
  ];

  it('navigates months across year boundaries accurately', () => {
    expect(getPreviousMonthYear(2026, 1)).toEqual({ year: 2025, month: 12 });
    expect(getNextMonthYear(2026, 12)).toEqual({ year: 2027, month: 1 });
  });

  it('computes per-client monthly metrics accurately (completed, overdue, due next month, SLA, Hold days, Arabic summary)', () => {
    const rows = computePerClientMonthlyReports(
      sampleClients,
      2026,
      11,
      new Date('2026-11-20T12:00:00Z')
    );

    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(row.completedInMonth).toBe(1);
    expect(row.overdueAtMonthEnd).toBe(1);
    expect(row.dueNextMonth).toBe(1);
    expect(row.onHoldTasksCount).toBe(1);
    expect(row.holdDaysInMonth).toBe(6); // Nov 10..15 inclusive
    expect(row.slaPercent).toBe(50); // 1 on-track out of 2 active tasks due in Nov
    expect(row.statusSummaryAr.length).toBeGreaterThan(10);
  });

  it('exports monthly CSV and JSON strictly free of passwords, apiTokens, and enc:v1: ciphertexts', () => {
    const rows = computePerClientMonthlyReports(
      sampleClients,
      2026,
      11,
      new Date('2026-11-20T12:00:00Z')
    );
    const csvResult = buildMonthlyReportCsv(rows, { year: 2026, month: 11 });
    const jsonResult = buildMonthlyReportJson(rows, {
      year: 2026,
      month: 11,
      exportedByRole: 'admin',
    });

    const forbidden = [
      'SecretGmailPassword!123',
      'SallaSecretPassword!456',
      'enc:v1:',
      'private@riada.test',
    ];

    for (const secret of forbidden) {
      expect(csvResult.csv).not.toContain(secret);
      expect(jsonResult.json).not.toContain(secret);
    }

    expect(csvResult.csv).toContain('متجر الريادة التجريبي');
    expect(jsonResult.payload.containsPasswords).toBe(false);
    expect(jsonResult.payload.containsCredentials).toBe(false);
  });
});
