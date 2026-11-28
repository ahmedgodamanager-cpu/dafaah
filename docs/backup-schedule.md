# خطة النسخ الاحتياطي والاستعادة المجانية (Account CRM)

> **ملخص تنفيذي (English Summary):**
> This project runs on Google Cloud / Firebase **Starter Tier** (no Cloud Billing account attached). Because native managed Firestore export (`gcloud firestore export` to Cloud Storage), Cloud Storage bucket creation (`403`), and Cloud Scheduler all require a billing upgrade (`PERMISSION_DENIED`), the officially supported **$0 backup method** is the verified Phase 0 **Firestore REST API JSON snapshot** (`scripts/backup-firestore.sh`), complemented by the in-app **Admin "Backup Now"** button (credential-stripped browser snapshot). Run manually **every Sunday**, keep the **last 4 weekly snapshots** in Cloud Shell home (`~/firestore-backup-YYYY-MM-DD`), and test live restore **only on the Phase 5 staging environment** first.

---

## 1. لماذا نستخدم لقطات JSON عبر REST API بدلاً من التصدير المُدار؟ (قيود Starter Tier)

يعمل المشروع الحالي (`sunlit-destiny-mds98` / قاعدة البيانات `ai-studio-accountcrm-24c5924c-d8aa-4e1e-8cdb-b688bd2c6e9e`) على **باقة Starter Tier المجانية** بدون حساب فوترة مفعّل، مما يعني:

- **التصدير المُدار (`gcloud firestore export`) غير متاح:** يعيد `PERMISSION_DENIED` لأنه يتطلب حساب فوترة وحاوية Cloud Storage.
- **إنشاء حاوية Cloud Storage (Bucket) غير متاح:** يعيد `403 Forbidden`.
- **Cloud Scheduler غير متاح:** يتطلب تفعيل الفوترة وصلاحيات Owner.
- **Secret Manager و KMS غير مفعّلتين حالياً** بدون ترقية الفوترة.

لذلك فإن **لقطة REST API بصيغة JSON** (التي تم التحقق منها في المرحلة 0: 8 ملفات، 152 مستنداً) هي الطريقة المجانية المعتمدة بالكامل، وفي حال قام مالك المشروع لاحقاً بترقية المشروع إلى باقة مدفوعة (Pay-as-you-go)، يمكنه التحول إلى التصدير المُدار (`gcloud firestore export`) دون أي تغيير في بنية البيانات أو التطبيق.

---

## 2. جدول النسخ الاحتياطي الأسبوعي والاحتفاظ (Cadence & Retention)

| البند | السياسة المعتمدة |
|---|---|
| **الدورية (Cadence)** | **كل يوم أحد** (تشغيل يدوي بواسطة مدير النظام Admin) |
| **النسخة الكاملة (Full-Fidelity)** | تشغيل `scripts/backup-firestore.sh` من **Google Cloud Shell** (تحتوي على جميع المجموعات والبيانات كاملة كما هي مخزنة) |
| **النسخة السريعة من المتصفح** | زر **«نسخ احتياطي الآن»** داخل **مركز التصدير والنسخ الاحتياطي** في التطبيق (لقطة منقاة بدون أي كلمات مرور — تستبدل كلمات المرور بعلامة `{ present, encrypted }` فقط) |
| **موقع التخزين الأساسي** | مجلد Cloud Shell الشخصي: `~/firestore-backup-YYYY-MM-DD` |
| **سياسة الاحتفاظ (Retention)** | **الاحتفاظ بآخر 4 نسخ أسبوعية** (شهر كامل)، وحذف الأقدم فقط بعد التحقق من سلامة `MANIFEST.txt` للنسخة الأحدث |
| **نسخة الأمان المرجعية (Phase 0)** | `~/firestore-backup-2026-11-20-phase0` — **لا تُحذف ولا تُعدّل أبداً** |

---

## 3. خطوات تنفيذ النسخ الاحتياطي كل يوم أحد (Cloud Shell)

1. افتح **Google Cloud Shell** بحساب مدير النظام المخوّل.
2. نفّذ السكربت:
   ```bash
   chmod +x scripts/backup-firestore.sh
   ./scripts/backup-firestore.sh
   ```
3. يقوم السكربت تلقائياً بما يلي:
   - جلب التوكن عبر `gcloud auth print-access-token`.
   - سحب المجموعات الـ 8 القياسية مع دعم تعدد الصفحات (`nextPageToken`):
     1. `clients.json`
     2. `users.json`
     3. `notifications.json`
     4. `presence.json`
     5. `auditLogs.json`
     6. `portals.json`
     7. `clients_tasks.json`
     8. `clients_activities.json`
   - التحقق من أن كل ملف JSON سليم وقابل للقراءة، وعدّ المستندات في كل ملف.
   - كتابة ملف **`MANIFEST.txt`** بجانب الملفات يحتوي على التاريخ ومعرف المشروع وقاعدة البيانات وعدد المستندات في كل ملف.
4. تحقّق من مخرجات `MANIFEST.txt`:
   ```bash
   cat ~/firestore-backup-$(date +%Y-%m-%d)/MANIFEST.txt
   ```
5. احذف النسخ التي تتجاوز آخر **4 نسخ أسبوعية** (مع إبقاء نسخة Phase 0 دائماً):
   ```bash
   ls -dt ~/firestore-backup-20* | grep -v phase0
   ```

---

## 4. الفرق بين النسخة الكاملة (Cloud Shell) ونسخة المتصفح (In-App)

- **نسخة المتصفح («نسخ احتياطي الآن» داخل التطبيق):**
  - متاحة لمدير النظام (Admin) فقط.
  - **خالٍ تماماً من كلمات المرور** (لا نصوص عادية ولا نصوص مشفرة `enc:v1:...`): كل حقل كلمة مرور يتحول إلى `{ "present": true/false, "encrypted": true/false }`.
  - تُسجّل عملية التصدير تلقائياً في سجل التدقيق (`auditLogs`) مع أعداد المستندات فقط.
  - مناسبة للأرشفة السريعة والمراجعة وتقارير الإدارة.
- **نسخة Cloud Shell (`scripts/backup-firestore.sh`):**
  - محفوظة داخل بيئة Cloud Shell المحمية (وليست تنزيلاً عبر المتصفح).
  - تحتوي على المستندات كاملة وهي النسخة المعتمدة للاستعادة الكاملة في حالات الطوارئ.

---

## 5. إجراءات الاستعادة خطوة بخطوة (Restore Procedure)

> **تحذير حرج:** الاستعادة الفعلية (`dryRun: false`) تكتب فوق البيانات الحية في قاعدة البيانات. لا تُنفّذ أبداً على الإنتاج بدون نسخة احتياطية جديدة كاملة قبلها.

### الخطوة 1: أخذ نسخة احتياطية طازجة قبل الاستعادة (إلزامي)
```bash
BACKUP_DIR=~/firestore-backup-pre-restore-$(date +%Y-%m-%d-%H%M) ./scripts/backup-firestore.sh
```

### الخطوة 2: التحقق من سلامة اللقطة محلياً (Validation)
```bash
./scripts/backup-firestore.sh --validate-dir ~/firestore-backup-YYYY-MM-DD
```

### الخطوة 3: المحاكاة الآمنة (Dry-Run — الوضع الافتراضي)
يمكن تشغيل المحاكاة بإحدى طريقتين بدون تعديل أي بيانات حية:
- **من واجهة التطبيق:** افتح **مركز التصدير والنسخ الاحتياطي ← أداة الاستعادة والتحقق (Dry-Run)** وارفع ملفات اللقطة لمراجعة خطة الإضافة/التحديث/التخطي والتحذيرات.
- **عبر نقطة النهاية الخلفية (Admin-only):**
  `POST /api/admin/restore-backup` مع `{ "snapshot": ..., "dryRun": true }` (القيمة الافتراضية لـ `dryRun` هي `true`).

### الخطوة 4: الاختبار على بيئة Staging أولاً (المرحلة 5)
- تُختبر الاستعادة الفعلية (`dryRun: false` مع `confirmOverwrite: true`) **أولاً وحصرياً على بيئة Staging** في المرحلة 5 للتحقق من سلامة المجموعات الفرعية (`tasks` و `activities`) وعدم فقدان أي بيانات.
- عند استخدام لقطة متصفح منقاة (تحتوي على علامات `{ present, encrypted }`)، تتجاهل أداة الاستعادة حقل `credentials` وتُدمج باقي الحقول فقط حتى لا تُمسح كلمات المرور الحقيقية المخزنة.
- لا تُعاد كتابة سجلات التدقيق (`auditLogs`) الموجودة مسبقاً لأنها append-only.
