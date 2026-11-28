# اختبارات Playwright الشاملة (E2E) — بيئة التجربة (Staging)

> **English Summary:** End-to-end Playwright specs covering the 6 critical paths (login, open client, manage Salla credentials, create task, close task, and role permissions). Designed to run **exclusively against the isolated `staging` Firestore database** with dedicated test accounts — never run write E2E tests against production.

## المتطلبات المسبقة (Prerequisites)

1. إنشاء قاعدة بيانات `staging` المجانية في Firebase Console (راجع `docs/staging.md`).
2. تعبئة البيانات الاختبارية الوهمية فقط عبر:
   ```bash
   FIRESTORE_DATABASE_ID=staging node scripts/seed-staging.mjs --apply
   ```
3. تشغيل المعاينة موجّهة نحو قاعدة `staging`:
   ```bash
   VITE_FIRESTORE_DATABASE_ID=staging FIRESTORE_DATABASE_ID=staging npm run dev
   ```
4. تثبيت متصفح Playwright مرة واحدة في بيئة التشغيل المحلية / CI:
   ```bash
   npx playwright install chromium
   ```
5. ضبط متغيرات حسابات الاختبار (حسابات Staging فقط — يُمنع استخدام حسابات الإنتاج):
   ```bash
   export PLAYWRIGHT_BASE_URL="http://127.0.0.1:3000"
   export STAGING_E2E_ADMIN_EMAIL="staging-admin@example.test"
   export STAGING_E2E_ADMIN_PASSWORD="<staging-admin-test-password>"
   export STAGING_E2E_EMPLOYEE_EMAIL="staging-seo@example.test"
   export STAGING_E2E_EMPLOYEE_PASSWORD="<staging-employee-test-password>"
   ```

## التشغيل (Running E2E Specs)

```bash
# تشغيل جميع اختبارات E2E
npm run test:e2e

# تشغيل اختبار الدخان فقط (لا يتطلب بيانات دخول)
npx playwright test --grep "Smoke"
```

## المسارات المغطاة (Covered Critical Paths)

1. **Smoke**: تحميل التطبيق بنجاح، صحة `/api/health`، ورفض استدعاء `/api/admin/restore-backup` بدون مصادقة (`401`).
2. **Login & Staging Guard**: تسجيل الدخول بحساب Admin التجريبي والتحقق من ظهور شريط `وضع التجربة — بيانات اختبارية فقط` قبل تنفيذ أي كتابة.
3. **Open Client**: فتح بطاقة العميل الوهمي (`STG-01`) عبر النقر الكامل على البطاقة أو زر `عرض التفاصيل`.
4. **Manage Salla Credentials**: فتح تبويب حسابات متجر سلة والتحقق من إخفاء كلمات المرور وبيانات أقسام الأكسيس.
5. **Create Task**: إنشاء مهمة تجريبية جديدة على العميل الوهمي وظهورها في قائمة المهام.
6. **Close Task**: إغلاق المهمة التجريبية والتحقق من تحديث حالة الإنجاز.
7. **Permissions**: تسجيل الدخول بحساب موظف تجريبي والتأكد من إخفاء سجل التدقيق وخيارات الحذف المقتصرة على Admin.
