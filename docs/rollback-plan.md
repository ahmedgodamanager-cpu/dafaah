# خطة التراجع واستعادة النظام في الطوارئ (Rollback Plan)

> **English Summary:** Step-by-step rollback procedure if a release causes regressions or data issues: (1) restore previous code via AI Studio Checkpoint or GitHub, (2) restore only affected Firestore collections from the latest verified REST JSON snapshot using Phase 4 restore tooling (dry-run first, then live), (3) redeploy the previous `firestore.rules`, and (4) run post-rollback verification on login, dashboard counts, and client detail.

---

## متى نفعّل خطة التراجع؟

- تعطل تسجيل الدخول أو عدم تحميل بيانات لوحة التحكم بعد النشر.
- خطأ في الصلاحيات (رفض مستخدمين مخوّلين أو كشف بيانات غير مصرح بها).
- تلف أو تعديل غير مقصود في مستندات قاعدة البيانات الحية.

---

## الخطوة 1: التراجع عن الكود (Code Rollback)

### الخيار أ: عبر AI Studio Checkpoint (الأسرع)
1. افتح سجل النسخ (Version History / Checkpoints) في AI Studio.
2. اختر آخر نقطة مستقرة قبل النشر المتأثر واضغط **Restore** ثم أعد النشر.

### الخيار ب: عبر GitHub
```bash
# عرض آخر الالتزامات وتحديد آخر commit مستقر
git log -n 10 --oneline

# إنشاء فرع أو التراجع الآمن بدون حذف التاريخ
git revert <BAD_COMMIT_SHA>
# أو الرجوع لنسخة سابقة معتمدة ثم إعادة البناء والنشر
```

---

## الخطوة 2: استعادة بيانات Firestore المتأثرة فقط (Data Rollback)

> **قاعدة ذهبية:** لا تستعد قاعدة البيانات بالكامل إذا كانت المشكلة محصورة في مجموعة واحدة (مثل `clients_tasks` فقط). خذ دائماً لقطة طازجة للحالة الحالية قبل أي استعادة!

1. **التقاط نسخة طازجة للحالة الراهنة قبل التراجع (لحفظ أي تغييرات لم تتضرر):**
   ```bash
   BACKUP_DIR=~/firestore-backup-pre-rollback-$(date +%Y-%m-%d-%H%M) ./scripts/backup-firestore.sh
   ```
2. **التحقق من سلامة اللقطة المستهدفة (آخر لقطة سليمة من يوم الأحد أو قبل النشر):**
   ```bash
   ./scripts/backup-firestore.sh --validate-dir ~/firestore-backup-YYYY-MM-DD
   ```
3. **تشغيل المحاكاة أولاً (Dry-Run — إلزامي):**
   - عبر واجهة **مركز التصدير والنسخ الاحتياطي ← أداة الاستعادة والتحقق (Dry-Run)** أو `POST /api/admin/restore-backup` مع `dryRun: true`.
   - ارفع **ملفات المجموعات المتأثرة فقط** (مثلاً `clients.json` و `clients_tasks.json`) وراجع أعداد `create / update / skip`.
   - تأكد أن سجلات التدقيق (`auditLogs`) الموجودة لن يُكتب فوقها وأن علامات كلمات المرور المنقاة لن تمسح كلمات المرور الحقيقية.
4. **تنفيذ الاستعادة الفعلية (`dryRun: false` + `confirmOverwrite: true`):**
   - بعد مراجعة خطة المحاكاة وموافقة أحمد، نفّذ الاستعادة على المجموعات المتأثرة فقط (على مشروع بصلاحيات Admin SDK / IAM، أو عبر استعادة المستندات المتأثرة بـ REST API).

---

## الخطوة 3: إعادة نشر قواعد الأمان السابقة (`firestore.rules`)

إذا كان التراجع متعلقاً بقواعد Firestore:
1. استرجع نسخة `firestore.rules` من آخر Checkpoint أو Commit مستقر.
2. راجع القواعد للتأكد من سلامة قيود الأدوار وعدم كشف كلمات المرور.
3. أعد نشر القواعد فقط:
   ```bash
   firebase deploy --only firestore:rules
   ```
   (أو عبر واجهة Firebase Console ← Firestore Database ← Rules ← Restore previous version).

---

## الخطوة 4: التحقق بعد التراجع (Post-Rollback Verification)

لا يُعلن انتهاء التراجع إلا بعد نجاح الفحوصات الأربعة التالية:

- [ ] **تسجيل الدخول (Login):** الدخول بحساب Admin وحساب موظف والتحقق من نجاح المصادقة وعدم ظهور أخطاء صلاحيات.
- [ ] **أعداد لوحة التحكم (Dashboard Counts):** مقارنة عدد العملاء النشطين وإجمالي المهام والمتأخرة والمكتملة مع ملف `MANIFEST.txt` للقطة المرجعية.
- [ ] **تفاصيل العميل (Client Detail):** فتح عميلين على الأقل (من بينهما عميل يحتوي على مهام وحسابات سلة) والتحقق من اكتمال البيانات.
- [ ] **تسجيل الحادثة:** توثيق سبب التراجع والإجراء التصحيحي في `CHANGELOG.md` قبل أي محاولة نشر تالية.
