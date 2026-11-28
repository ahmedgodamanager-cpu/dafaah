# دليل بوابة العميل والتحقق منها (Client Portal Verification Guide)

> **English Summary:** This document explains how the Client Portal isolates each client's read-only view, what Firestore security rules enforce, how Google Drive links (`driveUrl`) behave, how to verify the portal against the `staging` database once provisioned, and notes that live Salla API token validation is deferred as a post-Phase 6 follow-up for the store owner.

---

## 1. كيف تعمل بوابة العميل وعزل البيانات (Portal Scoping)

تعمل بوابة العميل عبر مسارين آمنين، وكلاهما يمرّ إجبارياً عبر طبقة تنقية صارمة (`sanitizeClientForPortal` و `buildPortalSnapshot` في `src/utils/portalUtils.ts`):

1. **رابط البوابة المرمّز (`/?p=<token>`):**
   - يقرأ مستنداً واحداً فقط من المجموعة العامة المنقّاة `portals/{token}`.
   - يحتوي مستند `portals/{token}` فقط على: اسم العميل، الشركة، الشعار، نوع العقد، تواريخ البداية والنهاية، رابط مجلد Google Drive (فقط إذا كان مُدخلاً وآمناً بـ `https://`)، وقائمة مهام هذا العميل المنقّاة (العنوان، القسم، تاريخ الاستحقاق، حالة الإنجاز).
   - **لا يحتوي نهائياً** على حقل `credentials` أو أي كلمات مرور أو نص مشفّر `enc:v1:...` أو رموز Salla API Token أو بريد Gmail أو رقم هاتف العميل أو ملاحظات داخلية.
2. **معاينة الموظف أو مستخدم `client_portal` (`?view=portal&clientId=...`):**
   - تم إزالة أي مسح جماعي لمجموعة `clients` عند فتح البوابة.
   - يتم تمرير الكائن فوراً عبر `sanitizeClientForPortal()` داخل `App.tsx` وكذلك بشكل دفاعي داخل `ClientPortalView.tsx` قبل التخزين المؤقت أو العرض.
   - مستخدم الدور `client_portal` يُقيَّد بـ `clientId` الخاص به فقط ولا يمكنه فتح عميل آخر أو رؤية قائمة المستخدمين أو سجل التدقيق أو حالة تواجد الفريق.

---

## 2. ما تفرضه قواعد أمان Firestore (`firestore.rules`)

> ملاحظة: تم تحديث `firestore.rules` محلياً فقط ضمن Phase 1 و Phase 6 ولم يتم نشرها بعد؛ تُنشر فقط بعد مراجعة قائمة التحقق (`docs/release-checklist.md`) وموافقة أحمد.

| المجموعة | صلاحية `client_portal` / زائر البوابة | ملاحظات الأمان |
| --- | --- | --- |
| `portals/{token}` | `get` فقط (لا يوجد `list`) | القواعد تمنع كتابة أي مستند بوابة يحتوي على `credentials` أو `gmailPassword` أو `gmailEmail` أو `clientNumber`. |
| `clients/{clientId}` | **ممنوع بالكامل** | محصور بـ `isActiveStaff()` لأن مستند العميل يحوي `credentials` (بما فيها كلمات مرور سلة ورموز `apiToken`). |
| `clients/{clientId}/tasks/{taskId}` | `read` لمهام العميل الخاص به فقط (`isOwnPortalClient(clientId)`) | الكتابة محصورة بالموظفين النشطين. |
| `users/{userId}` | قراءة مستند المستخدم نفسه فقط | لا يمكن لـ `client_portal` قراءة قائمة الفريق أو تعديل دوره. |
| `auditLogs/{logId}` | **ممنوع بالكامل** | قراءة محصورة بـ `admin` فقط. |
| `presence/{userId}` | **ممنوع بالكامل** | قراءة وكتابة محصورة بـ `isActiveStaff()` فقط. |

---

## 3. رابط مجلد Google Drive للعميل (`driveUrl`)

- يُخزّن الحقل `driveUrl` على مستند العميل ويدعم القراءة الاحتياطية من الحقل القديم `driveFolderUrl` إن وُجد.
- **صلاحية التعديل:** حصرية لدوري **Admin** و **Account Manager** فقط داخل نافذة تعديل/إضافة العميل (`ClientFormModal.tsx`). يظهر للموظفين الآخرين للعرض فقط إن كان مُدخلاً ولا يمكنهم تعديله.
- **التحقق من الأمان:** يُقبل فقط رابط آمن يبدأ بـ `https://` عبر `sanitizeSafeExternalUrl`.
- **عندما يكون فارغاً:** لا يُعرض أي زر أو رابط مكسور (`#`) سواء في صفحة تفاصيل العميل أو في بوابة العميل أو في كرت العميل.
- **حالة عميل رمّاح / عبد الله (`cli-1794406164146`):** لم يُعثر على رابط Google Drive مخزّن له في الكود أو البيانات المحلية، لذا يبقى الحقل فارغاً دون قيمة افتراضية ليقوم أحمد بإدخاله لاحقاً.

---

## 4. خطوات التحقق في بيئة التجربة (`staging`) بعد إنشائها

بعد إنشاء قاعدة بيانات `staging` وتعبئتها بالبيانات الوهمية (`STG-01` و `STG-02`) وفق `docs/staging.md`:

1. افتح عميل التجربة الأول (`STG-01` — شركة الأفق التجريبي للتجارة) واضغط **«نسخ رابط العميل»** للحصول على رابط `/?p=<token>`.
2. افتح الرابط في نافذة تصفح متخفٍ (Incognito) بدون تسجيل دخول وتحقّق من:
   - ظهور مهام ونسبة إنجاز `STG-01` فقط.
   - عدم ظهور أي بيانات لعميل التجربة الثاني (`STG-02`).
   - عدم ظهور أي كلمة مرور أو نص `enc:v1:` أو رمز API Token أو تبويب «الحسابات والباسوردات» أو سجل التدقيق.
   - ظهور زر «مجلد ملفات المشروع على Google Drive» فقط عند تعبئة `driveUrl`، واختفاؤه تماماً عند تفريغ الحقل.
3. شغّل اختبار Playwright الخاص بالبوابة والتخطيط الجوّال (390×844):
   ```bash
   STAGING_BASE_URL=http://localhost:3000 \
   STAGING_PORTAL_TOKEN=<token> \
   npx playwright test tests/e2e/portal.spec.ts
   ```

---

## 5. ملاحظة متابعة: دعم رمز سلة API Token والتحقق الحي

- يدعم النظام الآن اختيار طريقة المصادقة لكل متجر سلة: **كلمة مرور (الافتراضي)** أو **رمز API Token (مشفّر)**.
- يخضع `apiToken` لنفس ضوابط Phase 1 بالكامل: تشفير AES-256-GCM عبر `POST /api/credentials/encrypt`، عزل حسب القسم، فشل مغلق `503 encryption_not_configured` عند غياب المفتاح، تسجيل `credential_reveal` عند الكشف، وحذف كامل من كل ملفات التصدير CSV/JSON والنسخ الاحتياطي.
- **خارج نطاق Phase 6 (متابعة لاحقة لصاحب المتجر):** اختبار صلاحية رمز Salla API Token مباشرةً أمام واجهة Salla API الحية (Live API validation / OAuth app) خارج نطاق هذه المرحلة، وسيُنفّذ لاحقاً كخطوة مستقلة مع صاحب المتجر عند ربط تطبيق سلة رسمياً.
