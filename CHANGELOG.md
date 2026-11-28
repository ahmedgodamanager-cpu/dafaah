# سجل التغييرات (CHANGELOG — Account CRM)

جميع التغييرات الجوهرية في المشروع موثّقة هنا بترتيب زمني عكسي.

---

## [Unreleased] — المرحلة 8 (عزل الصلاحيات حسب القسم — وضع المعاينة فقط) والمرحلة 7

*English: Phase 8 department-scoped access (preview-only, in-memory) and Phase 7 completed in preview alongside pending console/staging operations before production rollout.*

### أُضيف في المرحلة 8 (Added in Phase 8 — PREVIEW ONLY)
- **النموذج الموحّد للأقسام وتخصيصها (`src/types.ts` و `src/utils/departmentScope.ts`):**
  - إضافة النوع المعياري `DepartmentId` (`social_media` = سوشيال ميديا، `seo` = سيو، `media_buying` = ميديا باينج) مع ربطه بـ `TaskCategory` و `CredentialDepartment` و `DepartmentType`، وإضافة `DepartmentAssignment` بحالة `pending | approved` ومجموعة دوال التصفية المركزية (`isDepartmentScopedUser`, `getApprovedDepartmentAssignment`, `canViewDepartment`, `filterTasksByDepartmentScope`, `filterClientsByDepartmentScope`, `filterCredentialsByDepartmentScope`, وفلاتر المتابعة والتقويم والتقارير والإشعارات).
  - *English: Added canonical `DepartmentId` & `DepartmentAssignment` (`pending | approved`) and single-source-of-truth scoping module `src/utils/departmentScope.ts` covering clients, tasks, credentials, follow-ups, calendar, reports, and notifications.*
- **تطبيق العزل على مستوى محدّدات البيانات في التطبيق والشاشات (`App.tsx`، `OperationsView.tsx`، `FocusView.tsx`، `CalendarView.tsx`، `MonthlyReportsView.tsx`، `ClientDetailPage.tsx`، `ClientCredentialsSection.tsx`، `ExportCenterView.tsx`، `UsersView.tsx`):**
  - فرض التصفية في محدّدات البيانات (وليس إخفاء التبويبات فقط) مع حالات فراغ عربية واضحة (`لا توجد بيانات صلاحية الوصول بعد — بانتظار موافقة المدير` و `لا توجد مهام في قسمك لهذا العميل`)، وتشديد بوابة المدير على `UsersView` و `AuditLogView` و `DepartmentAccessView`.
  - *English: Enforced department scoping at the data-selector level across Dashboard, Client Detail, Credentials, Operations, Follow-up, Calendar, Reports, Exports, and Notifications, with Arabic empty/pending states and Admin-only role gates.*
- **شاشة «صلاحيات الأقسام» للمدير فقط ومبدّل معاينة الموظفين التجريبيين (`DepartmentAccessView.tsx`، `AuthContext.tsx`، `src/data/previewDepartmentData.ts`):**
  - إضافة شاشة **صلاحيات الأقسام (Department Access)** بذاكرة محلية للمعاينة فقط (صفر كتابة على Firestore وبدون إنشاء أي حسابات Firebase Auth) تتيح للمدير اختيار قسم واحد وعملاء محددين (`Abdullah / Ramah R2` و `Soomi Land R1`) ثم الحفظ كمعلّق والاعتماد أو الإلغاء، مع 3 حسابات تجريبية وهمية وشريط ثابت للخروج الفوري من المعاينة.
  - *English: Added Admin-only in-memory `DepartmentAccessView` (Pending vs Approved tabs, zero Firestore/Auth writes) and a Preview-as-Test-User switcher for 3 fictional employees with a sticky Exit Test Preview bar.*
- **اختبارات وتوثيق المرحلة 8 (`tests/department-scope.test.ts` و `docs/phase8-go-live-notes.md`):**
  - إضافة اختبارات Vitest تثبت عزل كل موظف تجريبي داخل قسمه وعميله فقط، وحجب البيانات عن المستخدم المعلّق، ورؤية المدير للجميع، وبقاء السعة الديناميكية (`100% ÷ عدد مديري الحسابات`) دون تغيير.
  - *English: Added Vitest suite `tests/department-scope.test.ts` proving strict per-department/per-client isolation, pending-user zero visibility, Admin full access, and unchanged dynamic load cap, plus go-live documentation.*

### أُضيف في المرحلة 7 (Added in Phase 7)
- **التقرير الشهري المفصّل لكل عميل (`MonthlyReportsView.tsx` و `src/utils/monthlyReportUtils.ts`):**
  - إضافة جدول التقرير الشهري لكل عميل (المهام المكتملة خلال الشهر، المتأخرة بنهاية الشهر، المستحقة الشهر القادم، نسبة الـ SLA للشهر، مدة التعليق Hold، وملخص حالة عربي مختصر)، مع أزرار التنقل بين الشهر السابق والتالي، وتصدير CSV/JSON خالٍ تماماً من بيانات الدخول عبر `exportSanitizer` مع تسجيل عملية `export` في `auditLogs`.
  - *English: Extended MonthlyReportsView with prev/next month navigation, per-client monthly metrics table (completed, overdue, due next month, monthly SLA, Hold duration, Arabic status summary), and credential-free CSV/JSON export with audit logging.*
- **لوحة القيادة التنفيذية للقراءة فقط (`LeadershipDashboardView.tsx`):**
  - شاشة قيادية مجمّعة مستقلة للقراءة فقط (بدون أي أزرار تعديل) متاحة لـ Admin (كافة العملاء) و Account Manager (نطاق عملائه)، تعرض مؤشرات المهام والـ SLA مقابل مستهدف 90%، توزيع التصعيدات للمستويات 0–3، المهام المعلّقة، حمل الفريق مقابل السعة الديناميكية (`100% ÷ عدد مديري الحسابات`) مع تنبيه زيادة الحمل، وجداول ملخص العملاء والأقسام.
  - *English: Added strictly read-only LeadershipDashboardView scoped by role (Admin/AM) with aggregate KPIs, SLA vs 90% target, escalations by level 0–3, team load vs dynamic cap, and per-client/department tables.*
- **رصد أنماط التأخير المتكررة (`src/utils/delayPatterns.ts`):**
  - وحدة تحليل نقية للقراءة فقط تعتمد على بيانات المهام فقط (بدون بيانات دخول ودون تعديل أي مهمة) لرصد 4 أنماط: تأخر العميل في شهرين متتاليين أو أكثر، تكرار تأخر نفس المهمة/القسم، المهام التي تجاوزت موعدها أكثر من مرة، والأقسام ذات معدل التأخير المرتفع — وتُعرض حصراً داخل لوحة القيادة.
  - *English: Added pure read-only recurring-delay pattern detection covering all 4 pattern types from task data only, surfaced exclusively in LeadershipDashboardView.*
- **مساعد صياغة تحديث العميل عبر Gemini (`src/utils/clientUpdateDraft.ts`، `ClientUpdateDraftModal.tsx`، `POST /api/ai/client-update-draft`):**
  - إجراء **«صياغة تحديث للعميل»** على صفحة العميل محصور بـ Admin و Account Manager فقط، يبني المدخلات من بيانات المهام وحالة التعليق فقط (صفر بيانات دخول)، ويستدعي Gemini (`gemini-4-hydrogen`) عبر الخادم مع قالب عربي احتياطي شفاف عند عدم توفر المفتاح في المعاينة، ويُعرض في نافذة مراجعة وتعديل (نسخ فقط — دون إرسال تلقائي) مع تسجيل `client_update_draft` في `auditLogs` وتحديث `firestore.rules` محلياً دون نشر.
  - *English: Added Admin/AM-only Gemini-assisted client-update drafting (task-data-only, zero credentials, server-side `gemini-4-hydrogen` with transparent Arabic template fallback, editable review modal with copy-only, and audit logging).*
- **اختبارات الوحدات للمرحلة 7 (`tests/delay-patterns.test.ts`، `tests/client-update-draft.test.ts`، `tests/monthly-reports.test.ts`):**
  - اختبارات بيانات وهمية تثبت رصد الأنماط الأربعة دون إنذارات كاذبة، وتثبت خلو مدخلات ومسودة تحديث العميل وتصديرات التقرير الشهري تماماً من أي كلمات مرور أو رموز API أو نصوص مشفّرة (`enc:v1:`).
  - *English: Added unit tests proving all 4 delay patterns with zero false positives and zero credential leakage in client-update drafts and monthly report exports.*

### متابعات قبل الإطلاق الفعلي (Pending Before Production Rollout)
- إنشاء قاعدة بيانات `staging` في Firebase Console وتعبئتها بالبيانات الوهمية (`scripts/seed-staging.mjs --apply`).
- تشغيل اختبارات Playwright E2E الكاملة (`tests/e2e/critical-paths.spec.ts` و `tests/e2e/portal.spec.ts`) والتحقق من جلسة مستخدم مسجّلة وبوابة عميل حقيقية واستعادة النسخة الاحتياطية على `staging`.
- التحقق من استدعاء Gemini الحي لمسار `POST /api/ai/client-update-draft` ضمن جلسة مصادق عليها بعد توفر `GEMINI_API_KEY` في البيئة.
- إدخال رابط مجلد Google Drive (`driveUrl`) لعميل رمّاح / عبد الله (`cli-1794406164146`) من قِبل أحمد (أُبقي الحقل فارغاً دون قيمة افتراضية).
- تفعيل مفتاح التشفير في Secret Manager وضبط Custom Claims للمستخدمين بعد اعتماد الترقية (مؤجل حسب قرار الإدارة).
- متابعة لاحقة لصاحب المتجر: التحقق الحي لرموز Salla API Token أمام واجهة Salla API الحية.
- مراجعة قائمة التحقق (`docs/release-checklist.md`) والحصول على موافقة النشر النهائية من أحمد قبل النشر أو نشر قواعد `firestore.rules`.

---

## [Phase 6] — التحقق من بوابة العميل، تخطيط الجوال (390px)، رابط Google Drive، ودعم Salla API Token (2026-11-20)

*English: Client portal scoping hardening & tests, 390px phone-width layout fixes across all 5 views, Admin/AM-editable Google Drive link (`driveUrl`), and encrypted Salla API-token support.*

### أُضيف وحُسّن (Added & Hardened)
- **التحقق من بوابة العميل وتشديد العزل (Client Portal Verification):**
  - إضافة دالتي `sanitizeClientForPortal` و `resolvePortalClientScope` في `src/utils/portalUtils.ts` وتطبيق التنقية الإلزامية في `src/App.tsx` ودفاعياً في `src/components/ClientPortalView.tsx` مع إزالة المسح الجماعي لمجموعة `clients` من مسار البوابة.
  - تحديث قواعد `firestore.rules` محلياً (دون نشر) لإضافة `isOwnPortalClient(clientId)`، منع وجود حقول `credentials` داخل مستندات `portals/{token}`، وحصر `presence/{userId}` بالموظفين النشطين فقط.
  - إضافة اختبارات الوحدات `tests/portal-scoping.test.ts`، مواصفة Playwright `tests/e2e/portal.spec.ts` (بانتظار بيئة `staging` ومتصفح Chromium)، ودليل البوابة `docs/client-portal.md`.
- **تخطيط الجوال بعرض الهاتف (~390px — Mobile Layout):**
  - تدقيق وإصلاح الاستجابة دون تمرير أفقي أو قص للأزرار عبر جميع الشاشات الخمس: لوحة التحكم (`App.tsx`, `AppExperience.tsx`, `StatsOverview.tsx`, `ClientCard.tsx`)، صفحة تفاصيل العميل (`ClientDetailPage.tsx`)، لوحة مهام الأوبريشن (`OperationsView.tsx`)، شاشة المتابعة (`FocusView.tsx`)، وبوابة العميل (`ClientPortalView.tsx`).
- **رابط مجلد Google Drive (`driveUrl`):**
  - إضافة حقل `driveUrl` على `Client` قابل للتعديل من **Admin** و **Account Manager** فقط في `ClientFormModal.tsx` مع تحقق صارم (`https://`).
  - عرض رابط Drive في `ClientDetailPage.tsx` و `ClientPortalView.tsx` و `ClientCard.tsx` فقط عند توفره (إخفاء كامل عند الفراغ بدون أي رابط `#` مكسور). تُرك الحقل فارغاً لعميل رمّاح / عبد الله (`cli-1794406164146`) ليُعبّئه أحمد لاحقاً.
- **دعم رمز Salla API Token (دون تدوير كلمات مرور ودون ربط مدفوع):**
  - إضافة `authMethod: 'password' | 'api_token'` (الافتراضي `'password'`) و `apiToken` وحقول دورة الحياة (`apiTokenLastChangedAt`, `apiTokenExpiresAt`, `apiTokenMigratedAt`) في `src/types.ts` و `src/utils/credentialsCrypto.ts`.
  - دعم تشفير وكشف وتدقيق `salla.<storeId>.apiToken` في `server.ts` بنفس قواعد Phase 1 (عزل الأقسام، فشل مغلق `503 encryption_not_configured`، تسجيل `credential_reveal` دون تسجيل القيمة).
  - تحديث `ClientCredentialsModal.tsx` و `ClientCredentialsSection.tsx`، وتحديث `src/utils/exportSanitizer.ts` لحذف `apiToken` من كل صادرات CSV/JSON والنسخ الاحتياطي.
  - إضافة اختبارات الوحدات `tests/salla-token.test.ts`.
  - *ملاحظة:* التحقق الحي من صلاحية رمز Salla API أمام خوادم سلة خارج نطاق Phase 6 (متابعة لاحقة لصاحب المتجر).

---

## [Phase 5] — التنظيف والاختبارات وبيئة التجربة وتوثيق الإطلاق (2026-11-20)

*English: Repo cleanup (135 one-off patch scripts removed), Vitest unit suite + Playwright E2E specs, isolated staging environment support & fictional seeder, and full release/rollback docs.*

### أُضيف (Added)
- **بيئة التجربة المعزولة (Staging Environment):**
  - دعم اختيار قاعدة بيانات Firestore عبر متغير البيئة `VITE_FIRESTORE_DATABASE_ID` في `src/firebase.ts` و `FIRESTORE_DATABASE_ID` في `server.ts` مع الإبقاء على قاعدة الإنتاج (`ai-studio-accountcrm-24c5924c-d8aa-4e1e-8cdb-b688bd2c6e9e`) كخيار افتراضي.
  - وحدة `src/utils/stagingConfig.ts` بحواجز أمان تمنع تشغيل أي تعبئة (Seed) على قاعدة الإنتاج.
  - وحدة بيانات وهمية 100% (`src/utils/stagingSeedData.ts` و `src/utils/stagingSeed.ts`) وسكربت `scripts/seed-staging.mjs` (بوضع `--dry-run` افتراضي) لعميلين وهميين ومستخدمين وهميين ومهام عبر الأقسام الأربعة وكلمات مرور اختبارية واضحة فقط.
  - شريط تحذير علوي دائم `StagingBanner.tsx` يعرض **«وضع التجربة — بيانات اختبارية فقط»** عند تفعيل قاعدة `staging` فقط مع زر تعبئة Staging محصور بـ Admin.
- **مجموعة الاختبارات الشاملة (Vitest + Playwright):**
  - إعداد Vitest (`vitest.config.ts`) واختبارات الوحدات للمسارات الحرجة: `tests/auth-roles.test.ts`، `tests/clients-and-tasks.test.ts`، `tests/credentials-salla.test.ts`، `tests/permissions-matrix.test.ts`، `tests/staging-config.test.ts`، وتوحيد `tests/phase4.test.ts` ضمن `npm test`.
  - إعداد Playwright (`playwright.config.ts`) ومواصفات E2E لبيئة Staging (`tests/e2e/critical-paths.spec.ts` و `tests/e2e/README.md`).
- **وثائق الهندسة والإطلاق والتراجع:**
  - `docs/engineering-rules.md` — حظر سكربتات التصحيح الفردية ضد البيانات الحية للأبد.
  - `docs/staging.md` — دليل إنشاء وتشغيل وتعبئة والعودة من بيئة `staging`.
  - `docs/release-checklist.md` — قائمة التحقق الكاملة قبل وبعد النشر.
  - `docs/rollback-plan.md` — خطة التراجع للكود والبيانات وقواعد الأمان.
  - تحديث `.env.example` بمتغيرات Staging و Playwright.

### حُذف (Removed — تنظيف 135 سكربت تصحيح وتجربة فردي من جذر المستودع)
تم حذف جميع سكربتات التصحيح الفردية والملفات المؤقتة التاريخية التالية بعد التحقق من عدم اعتماد أي جزء من التطبيق عليها:

`add_expanded_section.cjs`, `add_trend_chart.cjs`, `add_workload_to_stats.cjs`, `clean_stats.cjs`, `copy_tasks.cjs`, `extract_source.cjs`, `fix-css.js`, `fix-inputs.js`, `fix.cjs`, `fix2.cjs`, `fix_admin_doc.js`, `fix_alerts.cjs`, `fix_app.cjs`, `fix_app_clients.cjs`, `fix_app_edit_modal.cjs`, `fix_app_modal_again.cjs`, `fix_card.cjs`, `fix_card_design.cjs`, `fix_card_styles.cjs`, `fix_card_styles2.cjs`, `fix_categories.cjs`, `fix_client_card_expanded.cjs`, `fix_copy_revert.cjs`, `fix_detail.cjs`, `fix_duplicate_imports.cjs`, `fix_end2.cjs`, `fix_file.js`, `fix_file.py`, `fix_final.cjs`, `fix_fragments.js`, `fix_grid.cjs`, `fix_h1.cjs`, `fix_icons_modals.cjs`, `fix_init_state.cjs`, `fix_jsx_end.cjs`, `fix_lucide.cjs`, `fix_minibrief.cjs`, `fix_modals.cjs`, `fix_notes.cjs`, `fix_one_div.cjs`, `fix_one_div_undo.cjs`, `fix_onedit.cjs`, `fix_order.cjs`, `fix_pdf.cjs`, `fix_portals.cjs`, `fix_react_import.cjs`, `fix_react_import2.cjs`, `fix_search.cjs`, `fix_section_modals.cjs`, `fix_sla.sh`, `fix_sort.cjs`, `fix_submit.cjs`, `fix_syntax2.cjs`, `fix_tasks.cjs`, `fix_tasks_imports.cjs`, `fix_textarea.cjs`, `fix_theme.js`, `fix_titles.cjs`, `fix_trend_chart_reverse.cjs`, `fix_type.cjs`, `fix_update_client.cjs`, `get_bounds.cjs`, `get_dep_logic.cjs`, `get_funcs.cjs`, `get_section_logic.cjs`, `hide_old_bar.cjs`, `make_tasks_section.cjs`, `patch.cjs`, `patch.js`, `patch2.cjs`, `patch2.js`, `patch_add_task_modal.cjs`, `patch_all_modals.cjs`, `patch_app.cjs`, `patch_app.js`, `patch_app_experience.cjs`, `patch_app_header.cjs`, `patch_callbacks.cjs`, `patch_client_card.cjs`, `patch_client_detail.cjs`, `patch_client_table.cjs`, `patch_copy_client.cjs`, `patch_dateUtils.cjs`, `patch_dates.cjs`, `patch_due_dates.cjs`, `patch_firebaseUtils.cjs`, `patch_header.cjs`, `patch_hook.cjs`, `patch_hooks.cjs`, `patch_hooks.js`, `patch_icons.cjs`, `patch_locales.cjs`, `patch_modals.cjs`, `patch_monthly.cjs`, `patch_more_dark.cjs`, `patch_roles.cjs`, `patch_stats_memo.cjs`, `patch_tasks.cjs`, `patch_updateTask.cjs`, `patch_useFirestoreData.cjs`, `patch_users_view.cjs`, `patch_workload.cjs`, `remove_customizer.cjs`, `remove_nav_workload.cjs`, `remove_summary.cjs`, `replace_activities.cjs`, `restore_1000.cjs`, `revert_i18n.cjs`, `revert_rtl_dirs.cjs`, `revert_stats.cjs`, `revert_titles.cjs`, `rewrite_workload.cjs`, `safe_remove.cjs`, `selector_test.js`, `tasks_handlers.txt`, `tasks_jsx.txt`, `temp_tail.txt`, `test-console.js`, `test-console2.js`, `test-date.ts`, `test-grep.ts`, `test-input-color.js`, `test-selector.js`, `test.tsx`, `test_categories.js`, `test_categories2.js`, `test_remove.cjs`, `test_stats_perf.js`, `update_app_modals.cjs`, `update_css.js`, `update_filters.cjs`, `update_hook.cjs`, `update_hover.cjs`, `update_reports.cjs`, `update_stats.cjs`.

---

## [Phase 4] — التصدير الخالي من كلمات المرور والنسخ الاحتياطي المجاني وأداة الاستعادة (2026-11-20)

*English: Credential-free CSV/JSON Export Center, free Starter-Tier REST snapshot backup script + schedule docs, and dry-run restore validator/endpoint.*

- إنشاء المعقّم المشترك `src/utils/exportSanitizer.ts` لمنع تسرب أي كلمة مرور (نصية أو مشفّرة `enc:v1:...`) في أي ملف CSV أو JSON أو نسخة متصفح.
- إضافة شاشة **مركز التصدير والنسخ الاحتياطي** (`src/components/ExportCenterView.tsx`) مع تصدير العملاء والمهام وسجل التدقيق (Admin فقط)، استبعاد العملاء المحذوفين ناعماً افتراضياً، وتسجيل `action: 'export'` في `auditLogs`.
- إضافة النسخ الاحتياطي المجاني عبر Cloud Shell (`scripts/backup-firestore.sh`) وزر «نسخ احتياطي الآن» المنقّى في المتصفح ودليل الجدول الأسبوعي (`docs/backup-schedule.md`).
- إضافة أداة التحقق والمحاكاة للاستعادة (`src/utils/restoreBackup.ts`) ونقطة `POST /api/admin/restore-backup` بوضع `dryRun: true` افتراضياً.

---

## [Phase 3] — محرك تصعيد SLA والتعليق الرسمي وقوالب المهام وخطة إعادة التوزيع (2026-11-20)

*English: Pure SLA escalation engine (Levels 0–3, dry-run default), formal Hold workflow, team load dashboard preserving dynamic cap (100% / AM count), task templates, and task redistribution plan (plan only).*

- محرك تقييم التصعيد النقي (المستويات 0 إلى 3) بوضع المحاكاة (Dry-Run) مع استثناء المهام المعلقة والعملاء المحذوفين ناعماً، وشاشة التصعيد (`EscalationsView.tsx`).
- نظام التعليق الرسمي (Hold Status) الذي يوقف مؤقت SLA والتصعيد مع سجل تدقيق واعتماد طلبات الموظفين.
- الحفاظ على معادلة السقف الديناميكي للحمل (`100% ÷ عدد مديري الحسابات`) في لوحة حِمل الفريق (`WorkloadDashboardView.tsx`).
- قوالب المهام القياسية (`src/data/taskTemplates.ts` و `TaskTemplateModal.tsx`) وخطة إعادة توزيع المهام المقترحة كخطة فقط بدون تعديل البيانات الحية (`docs/task-redistribution-plan.md` و `RedistributionPlanView.tsx`).

---

## [Phase 2] — التنقل ولوحة عمليات كانبان والتأكيدات والرسائل العربية (2026-11-20)

*English: Full-card client navigation, Operations Kanban task board, unified confirmation dialogs, Arabic error handling, loading skeletons, and notifications improvements.*

- جعل بطاقات العملاء قابلة للنقر بالكامل وللوصول بلوحة المفاتيح مع زر `عرض التفاصيل` واضح في البطاقات والجداول دون تداخل مع أزرار الحسابات السريعة.
- إعادة بناء صفحة الأوبريشن (`OperationsView.tsx`) كلوحة مهام كانبان حقيقية بأعمدة (متأخرة، اليوم، قادمة، مكتملة) مع قائمة التشغيل اليومية.
- توحيد نوافذ التأكيد (`ConfirmationModal.tsx`)، ترجمة رسائل الأخطاء للعربية (`errorMessages.ts`)، وإضافة هياكل التحميل (`LoadingSkeletons.tsx`).

---

## [Phase 1] — نموذج الصلاحيات والتشفير وسجل التدقيق والحذف الناعم (2026-11-20)

*English: 6-role RBAC model with claims-first auth, fail-closed AES-256-GCM server credential endpoints (key setup deferred), append-only audit log, lifecycle fields, soft-delete, and rewritten firestore.rules (not deployed).*

- اعتماد مصفوفة الأدوار (`admin | account_manager | department_head | employee | client_portal | pending`) وإزالة تجاوز البريد المشفّر من الكود والقواعد، والانتقال للتحقق عبر Custom Claims أولاً مع خطة احتياطية من `users/{uid}` (تفعيل Claims والمفتاح مؤجلان).
- إضافة نقاط التشفير الخلفية بـ AES-256-GCM في `server.ts` بنمط Fail-Closed (`503 encryption_not_configured`) عند غياب مفتاح Secret Manager.
- إضافة سجل التدقيق غير القابل للتعديل (`auditLogs` + `AuditLogView.tsx`)، الحذف الناعم للعملاء والحسابات (Admin فقط)، وحقول دورة حياة كلمات المرور.
- إعادة كتابة `firestore.rules` (جاهزة للمراجعة والاختبار على Staging، ولم تُنشر بعد).

---

## [Phase 0] — التدقيق الأولي والنسخة الاحتياطية المرجعية وتنظيف الحسابات الخاملة (2026-11-20)

*English: Baseline security/data audit, verified 8-file / 152-document Firestore REST JSON backup, dormant account cleanup, and freeze banning one-off live patch scripts.*

- تدقيق شامل لقاعدة البيانات الحية وحسابات المستخدمين وتوثيق كلمات المرور النصية المخزنة (4 كلمات مرور لعميل واحد بدون تدوير).
- أخذ نسخة احتياطية مرجعية موثّقة عبر Firestore REST API (8 ملفات JSON، 152 مستنداً) محفوظة في `~/firestore-backup-2026-11-20-phase0`.
- تنظيف الحسابات الخاملة وإقرار تجميد حظر سكربتات التصحيح الفردية ضد قاعدة الإنتاج.
