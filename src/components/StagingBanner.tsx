import React, { useState } from 'react';
import { FlaskConical, Database, Sparkles } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { ACTIVE_FIRESTORE_DATABASE_ID, IS_STAGING_ENV } from '../firebase';
import { seedStagingDatabase } from '../utils/stagingSeed';
import { ConfirmationModal } from './ConfirmationModal';
import { getArabicErrorMessage } from '../utils/errorMessages';

interface StagingBannerProps {
  isAdmin: boolean;
}

/**
 * High-visibility environment banner displayed ONLY when `VITE_FIRESTORE_DATABASE_ID`
 * points to the isolated `staging` Firestore database. Never renders on production.
 */
export const StagingBanner: React.FC<StagingBannerProps> = ({ isAdmin }) => {
  const [confirmSeedOpen, setConfirmSeedOpen] = useState(false);
  const [seeding, setSeeding] = useState(false);

  if (!IS_STAGING_ENV) return null;

  const handleConfirmSeed = async () => {
    setSeeding(true);
    try {
      const res = await seedStagingDatabase(ACTIVE_FIRESTORE_DATABASE_ID);
      toast.success(
        `تمت تعبئة بيانات التجربة في Staging: ${res.clientsCount} عملاء وهميين، ${res.tasksCount} مهام، ${res.usersCount} مستخدمين.`
      );
      setConfirmSeedOpen(false);
    } catch (err) {
      toast.error(getArabicErrorMessage(err));
    } finally {
      setSeeding(false);
    }
  };

  return (
    <>
      <div
        dir="rtl"
        role="status"
        aria-live="polite"
        data-testid="staging-banner"
        className="w-full bg-amber-400 text-amber-950 border-b-2 border-amber-600/40 px-4 py-2 text-xs sm:text-sm font-black print:hidden z-50"
      >
        <div className="max-w-[1600px] mx-auto flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FlaskConical className="w-4 h-4 shrink-0" />
            <span>وضع التجربة — بيانات اختبارية فقط</span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-950/15 font-mono text-[11px]">
              <Database className="w-3 h-3" />
              {ACTIVE_FIRESTORE_DATABASE_ID}
            </span>
          </div>

          {isAdmin && (
            <button
              type="button"
              disabled={seeding}
              onClick={() => setConfirmSeedOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-amber-950 text-amber-100 hover:bg-amber-900 text-xs font-bold transition-colors disabled:opacity-50"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {seeding ? 'جاري التعبئة...' : 'تعبئة بيانات اختبارية (Seed Staging)'}
            </button>
          )}
        </div>
      </div>

      <ConfirmationModal
        isOpen={confirmSeedOpen}
        onClose={() => !seeding && setConfirmSeedOpen(false)}
        onConfirm={handleConfirmSeed}
        title="تعبئة بيانات اختبارية في قاعدة Staging"
        message={`سيتم إنشاء بيانات وهمية بالكامل (2 عملاء اختباريين، 2 مستخدمين اختباريين، ومهام اختبارية عبر الأقسام) داخل قاعدة البيانات "${ACTIVE_FIRESTORE_DATABASE_ID}" فقط. لا يتم لمس قاعدة الإنتاج نهائياً.`}
        confirmText="تأكيد التعبئة في Staging"
        cancelText="إلغاء"
        variant="warning"
      />
    </>
  );
};

export default StagingBanner;
