# قائمة التحقق قبل النشر والإطلاق (Release Checklist)

> **English Summary:** Mandatory step-by-step release checklist before publishing any changes to production: build/typecheck, unit tests, staging E2E tests, preview acceptance verification, fresh verified backup, Firestore rules audit, secrets scan, migration sign-off, changelog update, Ahmed's publish approval, and post-publish smoke checks.

---

## المرحلة 1: جودة الكود والاختبارات (Build & Tests)

- [ ] نجاح الفحص النوعي (Typecheck): تشغيل `npm run lint` (`tsc --noEmit`) بـ **0 أخطاء**.
- [ ] نجاح البناء الكامل (Build): تشغيل `npm run build` بنجاح لكل من الواجهة (`vite build`) والخادم (`dist/server.cjs`).
- [ ] نجاح جميع اختبارات الوحدات (Unit Tests): تشغيل `npm test` (Vitest) بنجاح 100% لجميع المسارات الحرجة ومعقّم التصدير وأداة الاستعادة.
- [ ] نجاح اختبارات E2E على بيئة **Staging** فقط: تشغيل `npm run test:e2e` ضد قاعدة `staging` واجتياز مسارات (الدخول، فتح العميل، سلة، إنشاء مهمة، إغلاق مهمة، الصلاحيات).
- [ ] اجتياز اختبارات القبول للمعاينة (Preview Acceptance Tests) للمرحلة المطلوب إطلاقها.

## المرحلة 2: الأمان والبيانات والنسخ الاحتياطي (Security & Backup)

- [ ] أخذ نسخة احتياطية طازجة كاملة عبر `scripts/backup-firestore.sh` والتحقق من ملف `MANIFEST.txt` وعدد المستندات.
- [ ] مراجعة `firestore.rules`:
  - لا يوجد أي إيميل مشفّر داخل القواعد لتجاوز الصلاحيات (لا `isSuperAdmin()` بالإيميل).
  - التحقق من الأدوار يعتمد على Custom Claims أولاً ثم مستند `users/{uid}`.
  - الحذف وسجل التدقيق مقتصران على `admin` فقط، وكلمات المرور غير قابلة للكتابة مباشرة من المتصفح عند تفعيل التشفير.
- [ ] التحقق من خلو الكود والمستودع وملف `.env.example` من أي مفاتيح تشفير أو أسرار أو كلمات مرور حقيقية.
- [ ] التحقق من عدم وجود أي ترحيل بيانات حي (Live Data Migration) معلّق أو غير معتمد.
- [ ] التأكد من عدم وجود أي سكربتات تصحيح فردية (`fix_*.cjs` / `debug_*.cjs`) في جذر المستودع.
- [ ] التأكد من أن متغير قاعدة البيانات الإنتاجي هو الافتراضي (عدم ترك `VITE_FIRESTORE_DATABASE_ID=staging` في بيئة الإنتاج).

## المرحلة 3: التوثيق والاعتماد (Documentation & Approval)

- [ ] تحديث ملف `CHANGELOG.md` بملخص التغييرات الجديدة باللغتين العربية والإنجليزية.
- [ ] التأكد من جاهزية خطة التراجع (`docs/rollback-plan.md`) ومعرفة نقطة الاسترجاع (AI Studio Checkpoint / GitHub commit).
- [ ] الحصول على **موافقة صريحة للنشر من أحمد (Admin)** قبل الضغط على Publish / Deploy.

## المرحلة 4: فحص الدخان بعد النشر (Post-Publish Smoke Check)

- [ ] **فحص الصحة:** `GET /api/health` يعيد `200` و `"environment": "production"`.
- [ ] **تسجيل الدخول (Login):** الدخول بحساب فعّال والتحقق من تحميل الدور الصحيح بدون أخطاء.
- [ ] **لوحة التحكم (Dashboard):** تطابق أعداد العملاء والمهام مع النسخة الاحتياطية الأخيرة، وعدم ظهور شريط Staging.
- [ ] **صفحة تفاصيل العميل (Client Detail):** فتح عميل فعلي عبر البطاقة الكاملة أو زر `عرض التفاصيل` والتأكد من تحميل المهام والحسابات بشكل سليم.
- [ ] **فحص سريع للتصدير:** تنزيل ملف CSV من مركز التصدير والتأكد من خلوه التام من أي كلمات مرور.
