# القواعد الهندسية الصارمة للتعامل مع البيانات (Account CRM)

> **English Summary:** No one-off patch, debug, or fix scripts may EVER be written or executed against live Firestore data again. All schema or data changes must go through a reviewed, unit-tested migration helper or the app UI, with a verified backup taken first and dry-run validation executed on staging before production.

---

## 1. الحظر التام لسكربتات التصحيح الفردية (Zero One-Off Live Scripts)

- **يُمنع منعاً باتاً** إنشاء أو تشغيل أي سكربتات فردية في جذر المستودع أو خارجه مثل `fix_*.cjs`, `debug_*.cjs`, `patch_*.cjs`, `check_*.cjs`, `import_*.cjs`, `merge_*.cjs`, `delete_*.cjs`, `update_*.cjs` ضد قاعدة البيانات الحية.
- تم تنظيف جذر المستودع بالكامل وحذف جميع سكربتات التصحيح التاريخية (135 ملفاً) في المرحلة 5، وتوثيقها في `CHANGELOG.md`.
- السكربتات الوحيدة المسموح بها في المستودع تعيش داخل مجلد `scripts/` ومراجعة ومختبرة بالكامل:
  1. `scripts/backup-firestore.sh` — النسخ الاحتياطي المجاني عبر REST API (`--dry-run` و `--validate-dir`).
  2. `scripts/seed-staging.mjs` — تعبئة بيانات وهمية حصرياً لقاعدة `staging` (يمنع التنفيذ على الإنتاج برمجياً).

## 2. المسار الإلزامي لأي تعديل على البيانات

أي تعديل جماعي أو ترحيل بيانات (Migration) يجب أن يتبع هذه الخطوات الأربع دون استثناء:

1. **نسخة احتياطية موثّقة أولاً:** تشغيل `scripts/backup-firestore.sh` والتحقق من `MANIFEST.txt` قبل أي عملية كتابة.
2. **أداة ترحيل مختبرة أو واجهة التطبيق:** كتابة التغيير داخل وحدة TypeScript مختبرة بوحدات Vitest (أو تنفيذه من واجهة التطبيق المحمية بقواعد `firestore.rules` وسجل التدقيق `auditLogs`).
3. **المحاكاة والتجربة على Staging أولاً:** تشغيل وضع `dryRun: true` أولاً، ثم الاختبار الكامل على قاعدة `staging` (`VITE_FIRESTORE_DATABASE_ID=staging`).
4. **موافقة صريحة من مدير النظام (أحمد):** لا يُنفّذ أي ترحيل على قاعدة الإنتاج إلا بعد موافقة صريحة وتحديث `CHANGELOG.md`.

## 3. قواعد الأمان والجودة المستمرة

- **لا أسرار أو مفاتيح في الكود أو المستودع:** مفاتيح التشفير تبقى في Google Cloud Secret Manager فقط، ويجب أن تفشل نقاط التشفير مغلقة (`503`) عند غياب المفتاح.
- **لا إيميلات مشفّرة داخل الكود لتجاوز الصلاحيات:** التحقق من الأدوار يتم عبر Custom Claims أولاً ثم مستند `users/{uid}` كخطة انتقالية.
- **التصدير خالٍ من كلمات المرور دائماً:** أي مسار تصدير جديد يجب أن يمر عبر `src/utils/exportSanitizer.ts`.
- **اجتياز الاختبارات قبل النشر:** `npm run lint` و `npm run build` و `npm test` يجب أن تنجح بنسبة 100% قبل أي طلب نشر.
