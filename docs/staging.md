# دليل بيئة التجربة والاختبار (Staging Environment Guide)

> **English Summary:** How to create a free second Firestore database named `staging` in the same Firebase project (`sunlit-destiny-mds98`, $0 / no billing required), point the AI Studio preview at `staging` via `VITE_FIRESTORE_DATABASE_ID=staging`, seed it with 100% fictional test data, verify the visible staging banner, and switch safely back to production (`ai-studio-accountcrm-24c5924c-d8aa-4e1e-8cdb-b688bd2c6e9e`).

---

## 1. كيف يختار التطبيق قاعدة البيانات؟

يقرأ ملف `src/firebase.ts` (وكذلك `server.ts`) اسم قاعدة البيانات من متغيرات البيئة:

| البيئة | متغير الواجهة (`VITE_FIRESTORE_DATABASE_ID`) | متغير الخادم (`FIRESTORE_DATABASE_ID`) | القاعدة الفعلية | شريط التحذير |
|---|---|---|---|---|
| **الإنتاج (الافتراضي)** | فارغ / غير مضبوط | فارغ / غير مضبوط | `ai-studio-accountcrm-24c5924c-d8aa-4e1e-8cdb-b688bd2c6e9e` | مخفي |
| **التجربة (Staging)** | `staging` | `staging` | `staging` | **يظهر دائماً:** `وضع التجربة — بيانات اختبارية فقط` |

> **ضمان أمان:** إذا تُرك المتغير فارغاً، يتصل التطبيق تلقائياً بقاعدة الإنتاج ولا تعمل أي أداة تعبئة (Seed) على الإنتاج مطلقاً (ترفض برمجياً عبر `assertStagingDatabaseActive`).

---

## 2. إنشاء قاعدة بيانات `staging` في Firebase Console (مجانية بدون فوترة)

1. افتح **Firebase Console** واختر المشروع: `sunlit-destiny-mds98`.
2. من القائمة الجانبية اختر **Build ← Firestore Database**.
3. اضغط **Create database** (إنشاء قاعدة بيانات إضافية في نفس المشروع).
4. في خانة **Database ID** اكتب بالضبط:
   ```text
   staging
   ```
5. اختر نفس المنطقة (Location) المستخدمة في قاعدة الإنتاج، ثم اضغط **Create**.
   - إنشاء قاعدة بيانات ثانية باسم `staging` في نفس المشروع مجاني على الباقة الأساسية ولا يتطلب ترقية فوترة.
6. انسخ قواعد الأمان نفسها من `firestore.rules` وطبّقها على قاعدة `staging` أولاً لاختبارها قبل الإنتاج.

---

## 3. توجيه المعاينة (Preview) نحو قاعدة `staging`

في إعدادات البيئة (أو ملف `.env.local` المحلي غير المرفوع للريبو):

```bash
VITE_FIRESTORE_DATABASE_ID=staging
FIRESTORE_DATABASE_ID=staging
```

ثم أعد تشغيل خادم التطوير (`npm run dev`). ستلاحظ فوراً ظهور الشريط الأصفر العلوي في شاشة الدخول واللوحة الرئيسية:

> **وضع التجربة — بيانات اختبارية فقط (`staging`)**

---

## 4. تعبئة البيانات الاختبارية الوهمية (Seed Staging Data)

> **تنبيه صارم:** بيانات التجربة وهمية بالكامل (عميلان وهميان `STG-01` و `STG-02`، مستخدمان وهميان `@example.test`، مهام عبر الأقسام الأربعة، وكلمات مرور وهمية واضحة مثل `test-only-not-a-real-password`). يُمنع نسخ أي اسم عميل حقيقي أو إيميل أو كلمة مرور حقيقية إلى `staging`.

يمكنك التعبئة بإحدى طريقتين (كلاهما يرفض التنفيذ تماماً إذا لم تكن قاعدة `staging` هي النشطة):

### الطريقة أ: من داخل التطبيق (للمدير Admin فقط)
1. تأكد من ظهور الشريط العلوي `وضع التجربة — بيانات اختبارية فقط`.
2. اضغط زر **«تعبئة بيانات اختبارية (Seed Staging)»** داخل الشريط وأكّد التنفيذ.

### الطريقة ب: عبر سطر الأوامر (Cloud Shell)
```bash
# 1. معاينة خطة التعبئة أولاً بدون أي كتابة (Dry-Run)
node scripts/seed-staging.mjs --dry-run

# 2. التنفيذ الفعلي على قاعدة staging فقط
FIRESTORE_DATABASE_ID=staging node scripts/seed-staging.mjs --apply
```

---

## 5. ما الذي نختبره على `staging`؟

1. تشغيل اختبارات Playwright E2E الشاملة (`npm run test:e2e`) بحسابات التجربة.
2. اختبار الاستعادة الفعلية للنسخة الاحتياطية (Phase 4 Restore Tooling) باستخدام `dryRun: true` ثم `dryRun: false` ضد `staging` فقط للتحقق من سلامة المجموعات الفرعية.
3. اختبار قواعد `firestore.rules` المحدّثة وتجربة كل دور (Admin / Account Manager / Department Head / Employee).

---

## 6. العودة الآمنة إلى الإنتاج (Switch Back to Production)

1. احذف أو أفرغ المتغيرين:
   ```bash
   VITE_FIRESTORE_DATABASE_ID=""
   FIRESTORE_DATABASE_ID=""
   ```
2. أعد تشغيل الخادم (`npm run dev`) وتأكد من **اختفاء** شريط `وضع التجربة — بيانات اختبارية فقط`.
3. تحقّق من استجابة `GET /api/health` أنها تعيد `"environment": "production"`.
