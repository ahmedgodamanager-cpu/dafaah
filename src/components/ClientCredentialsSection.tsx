import React, { useState, useEffect, useRef } from 'react';
import {
  Key,
  Mail,
  Share2,
  Target,
  Eye,
  EyeOff,
  Copy,
  Check,
  ExternalLink,
  Edit3,
  Plus,
  FileText,
  ShoppingBag,
  Globe,
  Lock,
  Clock,
  ShieldAlert,
  Loader2,
} from 'lucide-react';
import { toast } from 'react-hot-toast';
import { Client, SallaAccessDepartment } from '../types';
import { ClientCredentialsModal, CredentialsTab } from './ClientCredentialsModal';
import { useAuth } from '../context/AuthContext';
import { isAdminUser } from '../utils/userStatusUtils';
import {
  isEncrypted,
  isLegacyPlaintext,
  maskPassword,
  getSallaAuthMethod,
  getExpiryStatus,
  formatLifecycleDate,
  getDefaultDepartmentForSection,
  canAccessCredentialDepartment,
} from '../utils/credentialsCrypto';
import {
  revealCredentialField,
  writeAuditLog,
  getCredentialErrorArabicMessage,
} from '../utils/auditLog';
import {
  NO_DEPT_CREDENTIALS_FOR_CLIENT_AR,
  WAITING_APPROVAL_EMPTY_STATE_AR,
  canViewDepartment,
  canViewSocialMediaCredentials,
  countVisibleCredentials,
  filterCredentialsByDepartmentScope,
  isDepartmentScopedUser,
  isPendingOrUnassignedDepartmentUser,
} from '../utils/departmentScope';

const asLink = (url: string) => (/^https?:\/\//i.test(url) ? url : `https://${url}`);

interface ClientCredentialsSectionProps {
  client: Client;
  onUpdateClient?: (client: Partial<Client> & { id: string }) => Promise<boolean>;
  isReadingMode?: boolean;
}

const getDepartmentBadgeStyle = (dept: SallaAccessDepartment | string) => {
  switch (dept) {
    case 'أكونت مانجمنت':
      return 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800';
    case 'سيو':
      return 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800';
    case 'ميديا باينج':
      return 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800';
    case 'سوشيال ميديا':
      return 'bg-fuchsia-50 dark:bg-fuchsia-950/50 text-fuchsia-700 dark:text-fuchsia-300 border-fuchsia-200 dark:border-fuchsia-800';
    default:
      return 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700';
  }
};

const RestrictedCard: React.FC<{ department: string; title?: string }> = ({ department, title }) => (
  <div className="p-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-[#18181B] flex items-center gap-3 text-slate-500 dark:text-slate-400">
    <div className="w-8 h-8 rounded-lg bg-slate-200/70 dark:bg-slate-800 flex items-center justify-center shrink-0">
      <Lock className="w-4 h-4" />
    </div>
    <div className="text-xs min-w-0">
      {title && <div className="font-bold text-slate-600 dark:text-slate-300 truncate">{title}</div>}
      <p className="font-bold text-slate-700 dark:text-slate-300">ليس لديك صلاحية للوصول إلى بيانات هذا الحساب</p>
      <p className="text-[10px] opacity-80 mt-0.5">
        You do not have access to these credentials · القسم المسؤول: {department}
      </p>
    </div>
  </div>
);

const LifecycleBadges: React.FC<{ lastChangedAt?: string | null; expiresAt?: string | null }> = ({
  lastChangedAt,
  expiresAt,
}) => {
  const expiryStatus = getExpiryStatus(expiresAt);
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-slate-500 dark:text-slate-400 pt-1">
      <span className="inline-flex items-center gap-1">
        <Clock className="w-3 h-3" />
        <span>آخر تغيير: {formatLifecycleDate(lastChangedAt)}</span>
      </span>
      {expiryStatus === 'expired' && (
        <span className="px-1.5 py-0.5 rounded font-bold bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/30">
          منتهي الصلاحية
        </span>
      )}
      {expiryStatus === 'expiring_soon' && (
        <span className="px-1.5 py-0.5 rounded font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
          ينتهي قريباً ({formatLifecycleDate(expiresAt)})
        </span>
      )}
      {expiryStatus === 'ok' && expiresAt && (
        <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
          ينتهي: {formatLifecycleDate(expiresAt)}
        </span>
      )}
    </div>
  );
};

export const ClientCredentialsSection: React.FC<ClientCredentialsSectionProps> = ({
  client,
  isReadingMode = false,
}) => {
  const { user, profile, claimRole, effectiveRole, isPreviewingTestUser } = useAuth();
  const isAdmin = isAdminUser(user, profile, claimRole);
  const isDeptScoped = isDepartmentScopedUser(profile);
  const isPendingDeptUser = isPendingOrUnassignedDepartmentUser(profile, [client]);
  const userDepartments = profile?.departments;

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalInitialTab, setModalInitialTab] = useState<CredentialsTab>('salla');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  /** Plaintext values revealed from POST /api/credentials/reveal, kept in memory ONLY during this interaction. */
  const [revealedMap, setRevealedMap] = useState<Record<string, string>>({});
  const [revealingKey, setRevealingKey] = useState<string | null>(null);
  const loggedViewClientRef = useRef<string | null>(null);

  // Clear any revealed passwords when switching clients or unmounting
  useEffect(() => {
    setRevealedMap({});
    return () => {
      setRevealedMap({});
    };
  }, [client.id]);

  // Write `credential_view` audit entry once per client open (skipped in preview test mode — zero Firestore writes)
  useEffect(() => {
    if (isPreviewingTestUser || !user || !client?.id || loggedViewClientRef.current === client.id) return;
    loggedViewClientRef.current = client.id;
    void writeAuditLog({
      actorUid: user.uid,
      actorEmail: user.email || '',
      actorRole: effectiveRole,
      action: 'credential_view',
      clientId: client.id,
      clientName: client.clientName,
      field: 'credentials_section',
      department: Array.isArray(userDepartments) ? userDepartments.join(', ') : '',
    });
  }, [isPreviewingTestUser, user, client?.id, client?.clientName, effectiveRole, userDepartments]);

  const canViewDept = (dept?: string | null) => {
    if (isDeptScoped) {
      return canViewDepartment(profile, dept, client);
    }
    return canAccessCredentialDepartment(effectiveRole, userDepartments, dept);
  };

  const canSeeSocialCredentials = canViewSocialMediaCredentials(profile, client);
  const creds = isDeptScoped
    ? filterCredentialsByDepartmentScope(client.credentials, profile, client)
    : (client.credentials || {});
  const sallaStores = (creds.sallaAccounts || []).filter((s) => !s.isDeleted || isAdmin);
  const wordpressSites = (creds.wordpressSites || []).filter((w) => !w.isDeleted || isAdmin);
  const isOnWordpress = wordpressSites.length > 0 && sallaStores.length === 0;
  const socialAccounts = canSeeSocialCredentials
    ? (creds.socialAccounts || []).filter((s) => !s.isDeleted || isAdmin)
    : [];
  const adAccessAccounts = (creds.adAccessAccounts || []).filter((a) => !a.isDeleted || isAdmin);
  const gmailEmail = creds.gmailIsDeleted && !isAdmin
    ? ''
    : creds.gmailEmail || (isDeptScoped ? '' : client.gmailEmail || '');
  const gmailPassword = creds.gmailIsDeleted && !isAdmin ? '' : creds.gmailPassword || '';
  const gmailRecovery = creds.gmailIsDeleted && !isAdmin ? '' : creds.gmailRecovery || '';
  const gmailDepartment = creds.gmailDepartment || getDefaultDepartmentForSection('gmail');
  const notes = isDeptScoped ? '' : (creds.notes || '');

  const totalSallaAccess = sallaStores.reduce(
    (acc, s) => acc + (s.accessEmails || []).filter((e) => !e.isDeleted || isAdmin).length,
    0
  );
  const totalAccounts =
    sallaStores.filter((s) => !s.isDeleted).length +
    wordpressSites.filter((w) => !w.isDeleted).length +
    socialAccounts.filter((s) => !s.isDeleted).length +
    adAccessAccounts.filter((a) => !a.isDeleted).length +
    (gmailEmail && !creds.gmailIsDeleted ? 1 : 0);
  const visibleCredentialCount = countVisibleCredentials(creds);

  const copyNonSecret = async (text: string, label: string, key: string) => {
    if (!text) return;
    let copied = false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        copied = true;
      }
    } catch {
      copied = false;
    }

    if (!copied) {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.focus();
        textarea.select();
        copied = document.execCommand('copy');
        document.body.removeChild(textarea);
      } catch {
        copied = false;
      }
    }

    if (copied) {
      setCopiedKey(key);
      toast.success(`تم نسخ ${label} بنجاح`);
      setTimeout(() => setCopiedKey(null), 2000);
    } else {
      toast.error('تعذر النسخ إلى الحافظة — يمكنك إظهار القيمة ونسخها يدوياً');
    }
  };

  const handleToggleReveal = async (
    fieldPath: string,
    storedValue?: string,
    department: string = ''
  ) => {
    if (revealedMap[fieldPath] !== undefined) {
      setRevealedMap((prev) => {
        const next = { ...prev };
        delete next[fieldPath];
        return next;
      });
      return;
    }

    if (!storedValue) return;
    if (fieldPath.startsWith('social.') && !canSeeSocialCredentials) return;

    // Legacy unencrypted credentials (pre-migration): allow authorized users (already checked by canViewDept)
    // to reveal in-memory and record an audit log entry without mutating stored data.
    if (isLegacyPlaintext(storedValue)) {
      setRevealedMap((prev) => ({ ...prev, [fieldPath]: storedValue }));
      if (user && !isPreviewingTestUser) {
        void writeAuditLog({
          actorUid: user.uid,
          actorEmail: user.email || '',
          actorRole: effectiveRole,
          action: 'credential_reveal',
          clientId: client.id,
          clientName: client.clientName,
          field: fieldPath,
          department,
        });
      }
      return;
    }

    setRevealingKey(fieldPath);
    try {
      const res = await revealCredentialField(client.id, fieldPath);
      if (!res.ok) {
        toast.error(getCredentialErrorArabicMessage(res.error, res.status));
        return;
      }
      setRevealedMap((prev) => ({ ...prev, [fieldPath]: res.value ?? '' }));
    } finally {
      setRevealingKey(null);
    }
  };

  const handleCopySecret = async (
    fieldPath: string,
    label: string,
    department: string,
    storedValue?: string
  ) => {
    if (!storedValue) return;
    if (fieldPath.startsWith('social.') && !canSeeSocialCredentials) return;

    // Legacy unencrypted credentials (pre-migration): allow authorized users to copy directly
    // and log credential_copy without mutating stored data.
    if (isLegacyPlaintext(storedValue)) {
      await copyNonSecret(storedValue, label, fieldPath);
      if (user && !isPreviewingTestUser) {
        void writeAuditLog({
          actorUid: user.uid,
          actorEmail: user.email || '',
          actorRole: effectiveRole,
          action: 'credential_copy',
          clientId: client.id,
          clientName: client.clientName,
          field: fieldPath,
          department,
        });
      }
      return;
    }

    setRevealingKey(fieldPath);
    try {
      const res = await revealCredentialField(client.id, fieldPath);
      if (!res.ok) {
        toast.error(getCredentialErrorArabicMessage(res.error, res.status));
        return;
      }
      await copyNonSecret(res.value ?? '', label, fieldPath);
      if (user && !isPreviewingTestUser) {
        void writeAuditLog({
          actorUid: user.uid,
          actorEmail: user.email || '',
          actorRole: effectiveRole,
          action: 'credential_copy',
          clientId: client.id,
          clientName: client.clientName,
          field: fieldPath,
          department,
        });
      }
    } finally {
      setRevealingKey(null);
    }
  };

  const renderSecretDisplay = (params: {
    fieldPath: string;
    storedValue?: string;
    label: string;
    department: string;
  }) => {
    const { fieldPath, storedValue, label, department } = params;
    if (!storedValue) {
      return <span className="font-mono text-xs text-slate-400">غير محددة</span>;
    }
    const isLegacy = isLegacyPlaintext(storedValue);
    const revealed = revealedMap[fieldPath];
    const isVisible = revealed !== undefined;
    const isBusy = revealingKey === fieldPath;

    return (
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <span
            className={`font-mono text-xs font-bold text-slate-800 dark:text-slate-200 tracking-wider ${
              isVisible ? 'select-all break-all' : 'truncate'
            }`}
            dir="ltr"
          >
            {isVisible ? revealed : maskPassword(storedValue)}
          </span>
          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => handleToggleReveal(fieldPath, storedValue, department)}
              className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer"
              title={isVisible ? 'إخفاء' : isLegacy ? 'إظهار كلمة المرور' : 'إظهار (عبر السيرفر)'}
            >
              {isBusy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : isVisible ? (
                <EyeOff className="w-3.5 h-3.5" />
              ) : (
                <Eye className="w-3.5 h-3.5" />
              )}
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => handleCopySecret(fieldPath, label, department, storedValue)}
              className="p-1 text-slate-400 hover:text-[#593BFE] transition-colors cursor-pointer"
              title={isLegacy ? 'نسخ كلمة المرور' : 'نسخ (عبر السيرفر)'}
            >
              {copiedKey === fieldPath ? (
                <Check className="w-3.5 h-3.5 text-emerald-500" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>
        {isLegacy && (
          <div className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 text-[10px] font-bold">
            <ShieldAlert className="w-3 h-3 shrink-0" />
            <span>غير مشفّر - بانتظار الترحيل (Unencrypted - migration pending)</span>
          </div>
        )}
        {!isLegacy && isEncrypted(storedValue) && (
          <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold">
            🔒 مشفّرة (AES-256-GCM)
          </span>
        )}
      </div>
    );
  };

  const handleOpenModal = (tab: CredentialsTab = 'salla') => {
    const safeTab: CredentialsTab =
      tab === 'social' && !canSeeSocialCredentials
        ? isOnWordpress
          ? 'wordpress'
          : 'salla'
        : tab;
    setModalInitialTab(safeTab);
    setIsModalOpen(true);
  };

  if (isPendingDeptUser) {
    return (
      <div className="bg-[var(--surface)] p-8 rounded-2xl border border-dashed border-[var(--border)] text-center space-y-2" dir="rtl">
        <Lock className="w-8 h-8 text-amber-500 mx-auto" />
        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
          {WAITING_APPROVAL_EMPTY_STATE_AR}
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          لا تظهر بيانات الدخول قبل اعتماد المدير لصلاحية قسمك والعملاء المخصّصين لك.
        </p>
      </div>
    );
  }

  if (isDeptScoped && visibleCredentialCount === 0) {
    return (
      <div className="bg-[var(--surface)] p-8 rounded-2xl border border-dashed border-[var(--border)] text-center space-y-2" dir="rtl">
        <Key className="w-8 h-8 text-slate-400 mx-auto" />
        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
          {NO_DEPT_CREDENTIALS_FOR_CLIENT_AR}
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          تظهر هنا فقط حسابات الوصول المخصّصة لقسمك المعتمد لهذا العميل.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Header */}
      <div className="bg-[var(--surface)] p-5 rounded-2xl border border-[var(--border)] shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-indigo-500/10 dark:bg-indigo-500/20 text-[#593BFE] dark:text-indigo-400 flex items-center justify-center border border-indigo-500/20 shadow-xs shrink-0">
            <Key className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <span>بيانات الحسابات والوصول (Credentials & Access)</span>
              {totalAccounts > 0 && (
                <span className="text-xs px-2 py-0.5 rounded-full bg-purple-50 dark:bg-purple-950 text-[#593BFE] dark:text-purple-300 border border-purple-200 dark:border-purple-800 font-mono font-bold">
                  {totalAccounts} مسجل
                </span>
              )}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              بيانات الوصول محمية بالتشفير حسب القسم المسؤول، وكل عملية كشف أو نسخ مسجّلة في سجل التدقيق.
            </p>
          </div>
        </div>

        {!isReadingMode && !isDeptScoped && !isPreviewingTestUser && (
          <button
            type="button"
            onClick={() => handleOpenModal(isOnWordpress ? 'wordpress' : 'salla')}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 bg-[#593BFE] hover:bg-[#492de0] text-white rounded-xl text-xs font-bold shadow-xs active:scale-95 transition-all cursor-pointer whitespace-nowrap shrink-0"
          >
            <Edit3 className="w-3.5 h-3.5" />
            <span>إدارة وتعديل الحسابات</span>
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* SECTION 1A: WORDPRESS */}
        {wordpressSites.length > 0 && (
          <div className="lg:col-span-3 bg-[var(--surface)] p-5 rounded-2xl border border-[var(--border)] shadow-xs space-y-4">
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-sky-50 dark:bg-sky-950/40 text-sky-600 dark:text-sky-400 border border-sky-200/50 dark:border-sky-800/40">
                  <Globe className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">موقع ووردبريس (WordPress)</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">رابط الموقع ولوحة التحكم وبيانات الدخول.</p>
                </div>
              </div>
              {!isReadingMode && !isDeptScoped && !isPreviewingTestUser && (
                <button
                  type="button"
                  onClick={() => handleOpenModal('wordpress')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 rounded-xl text-xs font-bold cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>تعديل</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {wordpressSites.map((site, idx) => {
                const dept = site.department || getDefaultDepartmentForSection('wordpress');
                if (!canViewDept(dept)) {
                  return <RestrictedCard key={site.id || idx} department={dept} title={site.siteUrl || 'موقع ووردبريس'} />;
                }
                const loginUrl = site.adminUrl?.trim() || (site.siteUrl.trim() ? `${site.siteUrl.trim().replace(/\/+$/, '')}/wp-admin` : '');
                return (
                  <div
                    key={site.id || idx}
                    className={`p-4 rounded-2xl space-y-3 border ${
                      site.isDeleted
                        ? 'bg-rose-50/40 dark:bg-rose-950/15 border-rose-300/60 opacity-75'
                        : 'bg-slate-50/90 dark:bg-[#1E1E22] border-sky-200/60 dark:border-sky-900/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-slate-200/70 dark:border-slate-800 pb-2.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${getDepartmentBadgeStyle(dept)}`}>
                          {dept}
                        </span>
                        <span className="font-bold text-sm text-slate-800 dark:text-slate-200 truncate" dir="ltr">
                          {site.siteUrl.trim() || 'موقع ووردبريس'}
                        </span>
                        {site.isDeleted && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-500/15 text-rose-600">محذوف</span>
                        )}
                      </div>
                      {loginUrl && (
                        <a
                          href={asLink(loginUrl)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-sky-600 dark:text-sky-400 hover:underline shrink-0"
                        >
                          <span>لوحة التحكم</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      <div className="p-2.5 bg-white dark:bg-[#141416] rounded-xl border border-slate-200/70 dark:border-slate-800 space-y-1">
                        <span className="text-[10px] text-slate-400 font-bold block">اسم المستخدم:</span>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-xs font-bold truncate" dir="ltr">{site.username || 'غير محدد'}</span>
                          {site.username && (
                            <button
                              type="button"
                              onClick={() => copyNonSecret(site.username, 'اسم المستخدم', `wp-u-${site.id}`)}
                              className="p-1 text-slate-400 hover:text-sky-600 cursor-pointer"
                            >
                              {copiedKey === `wp-u-${site.id}` ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="p-2.5 bg-white dark:bg-[#141416] rounded-xl border border-slate-200/70 dark:border-slate-800 space-y-1">
                        <span className="text-[10px] text-slate-400 font-bold block">كلمة المرور:</span>
                        {renderSecretDisplay({
                          fieldPath: `wordpress.${site.id}.password`,
                          storedValue: site.password,
                          label: 'كلمة مرور ووردبريس',
                          department: dept,
                        })}
                      </div>
                    </div>

                    <LifecycleBadges lastChangedAt={site.lastChangedAt} expiresAt={site.expiresAt} />
                    {site.notes && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 bg-sky-50/40 dark:bg-sky-950/20 px-2 py-1 rounded-md">
                        {site.notes}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* SECTION 1B: SALLA */}
        {!isOnWordpress && (
          <div className="lg:col-span-3 bg-[var(--surface)] p-5 rounded-2xl border border-[var(--border)] shadow-xs space-y-4">
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 border border-emerald-200/50 dark:border-emerald-800/40">
                  <ShoppingBag className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <span>حسابات متجر سلة (Salla Store) وإيميلات الأكسيس</span>
                    {sallaStores.length > 0 && (
                      <span className="text-xs font-normal text-slate-400">
                        ({sallaStores.length} متجر · {totalSallaAccess} إيميلات أكسيس)
                      </span>
                    )}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    بيانات حساب سلة الرئيسي وإيميلات الوصول الموزعة حسب القسم المسؤول.
                  </p>
                </div>
              </div>
              {!isReadingMode && !isDeptScoped && !isPreviewingTestUser && (
                <button
                  type="button"
                  onClick={() => handleOpenModal('salla')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 rounded-xl text-xs font-bold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>إضافة / تعديل</span>
                </button>
              )}
            </div>

            {sallaStores.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {sallaStores.map((store, sIdx) => {
                  const storeDept = store.department || getDefaultDepartmentForSection('salla_main');
                  const canSeeMain = canViewDept(storeDept);
                  const accessList = (store.accessEmails || []).filter((a) => !a.isDeleted || isAdmin);

                  return (
                    <div
                      key={store.id || sIdx}
                      className={`p-4 rounded-2xl space-y-3.5 border shadow-2xs ${
                        store.isDeleted
                          ? 'bg-rose-50/40 dark:bg-rose-950/15 border-rose-300/60 opacity-75'
                          : 'bg-slate-50/90 dark:bg-[#1E1E22] border-emerald-200/60 dark:border-emerald-900/40'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 border-b border-slate-200/70 dark:border-slate-800 pb-2.5">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-6 h-6 rounded-lg bg-emerald-500 text-white text-xs font-bold flex items-center justify-center shrink-0">
                            {sIdx + 1}
                          </span>
                          <h4 className="font-bold text-sm text-slate-800 dark:text-slate-200 truncate">
                            {store.storeName || 'متجر سلة'}
                          </h4>
                          <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${getDepartmentBadgeStyle(storeDept)}`}>
                            {storeDept}
                          </span>
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold border bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700">
                            {getSallaAuthMethod(store) === 'api_token' ? 'API Token' : 'كلمة مرور'}
                          </span>
                          {store.isDeleted && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-500/15 text-rose-600">محذوف</span>
                          )}
                        </div>
                        {store.storeUrl && (
                          <a
                            href={asLink(store.storeUrl)}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400 hover:underline shrink-0"
                          >
                            <span>رابط المتجر</span>
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                      </div>

                      {!canSeeMain ? (
                        <RestrictedCard department={storeDept} title="الحساب الرئيسي لمتجر سلة" />
                      ) : (
                        <>
                          {(getSallaAuthMethod(store) === 'api_token' || store.apiToken) && (
                            <div className="space-y-1.5">
                              <div className="p-2.5 bg-white dark:bg-[#141416] rounded-xl border border-emerald-200/70 dark:border-emerald-900/50 space-y-1">
                                <span className="text-[10px] text-emerald-700 dark:text-emerald-400 font-bold block">
                                  رمز Salla API Token:
                                </span>
                                {renderSecretDisplay({
                                  fieldPath: `salla.${store.id}.apiToken`,
                                  storedValue: store.apiToken,
                                  label: 'رمز Salla API Token',
                                  department: storeDept,
                                })}
                              </div>
                              <LifecycleBadges
                                lastChangedAt={store.apiTokenLastChangedAt}
                                expiresAt={store.apiTokenExpiresAt}
                              />
                            </div>
                          )}

                          {(store.mainEmailOrPhone || store.mainPassword) && (
                            <>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                                {store.mainEmailOrPhone && (
                                  <div className="p-2.5 bg-white dark:bg-[#141416] rounded-xl border border-slate-200/70 dark:border-slate-800 space-y-1">
                                    <span className="text-[10px] text-slate-400 font-bold block">حساب سلة الرئيسي:</span>
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="font-mono text-xs font-bold truncate" dir="ltr">
                                        {store.mainEmailOrPhone}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => copyNonSecret(store.mainEmailOrPhone || '', 'الحساب الرئيسي', `salla-login-${store.id}`)}
                                        className="p-1 text-slate-400 hover:text-emerald-600 cursor-pointer shrink-0"
                                      >
                                        {copiedKey === `salla-login-${store.id}` ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                                      </button>
                                    </div>
                                  </div>
                                )}
                                {store.mainPassword && (
                                  <div className="p-2.5 bg-white dark:bg-[#141416] rounded-xl border border-slate-200/70 dark:border-slate-800 space-y-1">
                                    <span className="text-[10px] text-slate-400 font-bold block">كلمة المرور الرئيسية:</span>
                                    {renderSecretDisplay({
                                      fieldPath: `salla.${store.id}.mainPassword`,
                                      storedValue: store.mainPassword,
                                      label: 'كلمة مرور سلة الرئيسية',
                                      department: storeDept,
                                    })}
                                  </div>
                                )}
                              </div>
                              <LifecycleBadges lastChangedAt={store.lastChangedAt} expiresAt={store.expiresAt} />
                            </>
                          )}
                        </>
                      )}

                      {/* Salla Access Emails */}
                      <div className="space-y-2 pt-1">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                            <Key className="w-3 h-3 text-emerald-600" />
                            <span>إيميلات الأكسيس الممنوحة على المتجر:</span>
                          </span>
                          <span className="text-[10px] font-mono text-slate-400">{accessList.length} أكسيس</span>
                        </div>

                        {accessList.length === 0 ? (
                          <p className="text-[11px] text-slate-400 italic py-1">لا توجد إيميلات أكسيس مسجلة بعد.</p>
                        ) : (
                          <div className="space-y-2">
                            {accessList.map((acc, aIdx) => {
                              const accDept = acc.department || 'ميديا باينج';
                              if (!canViewDept(accDept)) {
                                return <RestrictedCard key={acc.id || aIdx} department={accDept} />;
                              }
                              return (
                                <div
                                  key={acc.id || aIdx}
                                  className={`p-3 rounded-xl space-y-2 border ${
                                    acc.isDeleted
                                      ? 'bg-rose-50/40 dark:bg-rose-950/15 border-rose-300/60 opacity-75'
                                      : 'bg-white dark:bg-[#141416] border-slate-200/80 dark:border-slate-800'
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-1.5 min-w-0">
                                      <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${getDepartmentBadgeStyle(accDept)}`}>
                                        {accDept}
                                      </span>
                                      {acc.isDeleted && (
                                        <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-500/15 text-rose-600">محذوف</span>
                                      )}
                                    </div>
                                    {acc.notes && (
                                      <span className="text-[10px] text-slate-400 max-w-[160px] truncate" title={acc.notes}>
                                        {acc.notes}
                                      </span>
                                    )}
                                  </div>

                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                                    <div className="flex items-center justify-between gap-1.5 bg-slate-50 dark:bg-[#1C1C20] px-2.5 py-1.5 rounded-lg border border-slate-200/60 dark:border-slate-800 font-mono">
                                      <span className="font-bold truncate" dir="ltr">{acc.email || 'بدون إيميل'}</span>
                                      {acc.email && (
                                        <button
                                          type="button"
                                          onClick={() => copyNonSecret(acc.email, 'إيميل الأكسيس', `salla-em-${acc.id}`)}
                                          className="p-1 text-slate-400 hover:text-emerald-600 cursor-pointer shrink-0"
                                        >
                                          {copiedKey === `salla-em-${acc.id}` ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                                        </button>
                                      )}
                                    </div>
                                    <div className="bg-slate-50 dark:bg-[#1C1C20] px-2.5 py-1.5 rounded-lg border border-slate-200/60 dark:border-slate-800">
                                      {renderSecretDisplay({
                                        fieldPath: `salla.${store.id}.access.${acc.id}.password`,
                                        storedValue: acc.password,
                                        label: 'كلمة مرور الأكسيس',
                                        department: accDept,
                                      })}
                                    </div>
                                  </div>
                                  <LifecycleBadges lastChangedAt={acc.lastChangedAt} expiresAt={acc.expiresAt} />
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="py-8 text-center text-xs text-slate-400 space-y-2">
                <p>لم يتم تسجيل متجر سلة أو موقع ووردبريس لهذا العميل بعد.</p>
                {!isReadingMode && (
                  <button
                    type="button"
                    onClick={() => handleOpenModal('salla')}
                    className="px-3.5 py-1.5 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 rounded-xl text-xs font-bold cursor-pointer"
                  >
                    + إضافة متجر سلة أو موقع ووردبريس
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* SECTION 2: GMAIL */}
        <div className="bg-[var(--surface)] p-5 rounded-2xl border border-[var(--border)] shadow-xs flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
              <div className="flex items-center gap-2">
                <div className="p-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400">
                  <Mail className="w-4 h-4" />
                </div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">إيميل الجيميل (Gmail)</h3>
              </div>
              <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${getDepartmentBadgeStyle(gmailDepartment)}`}>
                {gmailDepartment}
              </span>
            </div>

            {!canViewDept(gmailDepartment) ? (
              <RestrictedCard department={gmailDepartment} />
            ) : gmailEmail ? (
              <div className="space-y-2.5">
                {creds.gmailIsDeleted && (
                  <span className="inline-block px-2 py-0.5 rounded text-[10px] font-bold bg-rose-500/15 text-rose-600">
                    محذوف (حذف ناعم)
                  </span>
                )}
                <div className="p-3 bg-slate-50 dark:bg-[#1E1E22] rounded-xl border border-slate-200/80 dark:border-slate-800 space-y-1">
                  <span className="text-[10px] text-slate-400 font-bold block">العنوان:</span>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold truncate" dir="ltr">{gmailEmail}</span>
                    <button
                      type="button"
                      onClick={() => copyNonSecret(gmailEmail, 'إيميل الجيميل', 'gmail-email')}
                      className="p-1 text-slate-400 hover:text-[#593BFE] cursor-pointer shrink-0"
                    >
                      {copiedKey === 'gmail-email' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                {gmailPassword && (
                  <div className="p-3 bg-slate-50 dark:bg-[#1E1E22] rounded-xl border border-slate-200/80 dark:border-slate-800 space-y-1">
                    <span className="text-[10px] text-slate-400 font-bold block">كلمة المرور:</span>
                    {renderSecretDisplay({
                      fieldPath: 'gmail.password',
                      storedValue: gmailPassword,
                      label: 'كلمة مرور الجيميل',
                      department: gmailDepartment,
                    })}
                  </div>
                )}

                {gmailRecovery && (
                  <div className="p-3 bg-slate-50 dark:bg-[#1E1E22] rounded-xl border border-slate-200/80 dark:border-slate-800 space-y-1">
                    <span className="text-[10px] text-slate-400 font-bold block">الاسترداد (Recovery):</span>
                    <span className="font-mono text-xs text-slate-700 dark:text-slate-300 block truncate" dir="ltr">
                      {gmailRecovery}
                    </span>
                  </div>
                )}

                <LifecycleBadges lastChangedAt={creds.gmailLastChangedAt} expiresAt={creds.gmailExpiresAt} />
              </div>
            ) : (
              <div className="py-8 text-center text-xs text-slate-400 space-y-2">
                <p>لم يتم تسجيل إيميل جيميل لهذا العميل بعد.</p>
                {!isReadingMode && (
                  <button
                    type="button"
                    onClick={() => handleOpenModal('gmail')}
                    className="px-3.5 py-1.5 bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 rounded-xl text-xs font-bold cursor-pointer"
                  >
                    + إضافة إيميل الجيميل
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* SECTION 3: SOCIAL MEDIA — hidden from SEO and Media Buying employees */}
        {canSeeSocialCredentials && (
        <div className="lg:col-span-2 bg-[var(--surface)] p-5 rounded-2xl border border-[var(--border)] shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
            <div className="flex items-center gap-2">
              <div className="p-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 text-[#593BFE] dark:text-indigo-400">
                <Share2 className="w-4 h-4" />
              </div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">حسابات منصات التواصل الاجتماعي</h3>
            </div>
            <span className="px-2 py-0.5 rounded-full text-xs font-mono font-bold bg-indigo-50 dark:bg-indigo-950 text-[#593BFE] dark:text-indigo-400">
              {socialAccounts.filter((s) => !s.isDeleted).length} حسابات
            </span>
          </div>

          {socialAccounts.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {socialAccounts.map((acc, idx) => {
                const dept = acc.department || getDefaultDepartmentForSection('social');
                if (!canViewDept(dept)) {
                  return <RestrictedCard key={acc.id || idx} department={dept} title={acc.platform} />;
                }
                return (
                  <div
                    key={acc.id || idx}
                    className={`p-3.5 rounded-xl space-y-2 border ${
                      acc.isDeleted
                        ? 'bg-rose-50/40 dark:bg-rose-950/15 border-rose-300/60 opacity-75'
                        : 'bg-slate-50 dark:bg-[#1E1E22] border-slate-200/80 dark:border-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-bold text-xs text-indigo-700 dark:text-indigo-300 truncate">{acc.platform}</span>
                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${getDepartmentBadgeStyle(dept)}`}>
                          {dept}
                        </span>
                        {acc.isDeleted && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-500/15 text-rose-600">محذوف</span>
                        )}
                      </div>
                      {acc.url && (
                        <a href={asLink(acc.url)} target="_blank" rel="noreferrer" className="p-1 text-slate-400 hover:text-[#593BFE]">
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 bg-white dark:bg-[#141416] px-2.5 py-1.5 rounded-lg border border-slate-200/70 dark:border-slate-800 text-xs font-mono">
                      <span className="font-bold truncate" dir="ltr">{acc.username}</span>
                      <button
                        type="button"
                        onClick={() => copyNonSecret(acc.username, 'اسم المستخدم', `soc-u-${acc.id}`)}
                        className="p-1 text-slate-400 hover:text-[#593BFE] cursor-pointer shrink-0"
                      >
                        {copiedKey === `soc-u-${acc.id}` ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                      </button>
                    </div>

                    {acc.password && (
                      <div className="bg-white dark:bg-[#141416] px-2.5 py-1.5 rounded-lg border border-slate-200/70 dark:border-slate-800">
                        {renderSecretDisplay({
                          fieldPath: `social.${acc.id}.password`,
                          storedValue: acc.password,
                          label: `كلمة مرور ${acc.platform}`,
                          department: dept,
                        })}
                      </div>
                    )}

                    <LifecycleBadges lastChangedAt={acc.lastChangedAt} expiresAt={acc.expiresAt} />
                    {acc.notes && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 bg-indigo-50/30 dark:bg-indigo-950/20 px-2 py-1 rounded-md">
                        {acc.notes}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="py-8 text-center text-xs text-slate-400 space-y-2">
              <p>لم يتم تسجيل أي حسابات سوشيال ميديا لهذا العميل بعد.</p>
              {!isReadingMode && !isDeptScoped && !isPreviewingTestUser && (
                <button
                  type="button"
                  onClick={() => handleOpenModal('social')}
                  className="px-3.5 py-1.5 bg-indigo-50 dark:bg-indigo-950/50 text-[#593BFE] dark:text-indigo-300 rounded-xl text-xs font-bold cursor-pointer"
                >
                  + إضافة حساب سوشيال ميديا
                </button>
              )}
            </div>
          )}
        </div>
        )}

        {/* SECTION 4: AD ACCESS */}
        <div className="lg:col-span-3 bg-[var(--surface)] p-5 rounded-2xl border border-[var(--border)] shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
            <div className="flex items-center gap-2">
              <div className="p-1.5 rounded-lg bg-purple-50 dark:bg-purple-950/40 text-purple-600 dark:text-purple-400">
                <Target className="w-4 h-4" />
              </div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">الحسابات الإعلانية وصلاحيات الوصول</h3>
            </div>
            <span className="px-2 py-0.5 rounded-full text-xs font-mono font-bold bg-purple-50 dark:bg-purple-950 text-purple-600 dark:text-purple-400">
              {adAccessAccounts.filter((a) => !a.isDeleted).length} حسابات
            </span>
          </div>

          {adAccessAccounts.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {adAccessAccounts.map((ad, idx) => {
                const dept = ad.department || getDefaultDepartmentForSection('ads');
                if (!canViewDept(dept)) {
                  return <RestrictedCard key={ad.id || idx} department={dept} title={ad.platform} />;
                }
                return (
                  <div
                    key={ad.id || idx}
                    className={`p-4 rounded-xl space-y-2.5 border ${
                      ad.isDeleted
                        ? 'bg-rose-50/40 dark:bg-rose-950/15 border-rose-300/60 opacity-75'
                        : 'bg-slate-50/90 dark:bg-[#1E1E22] border-slate-200/80 dark:border-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="font-bold text-xs text-purple-700 dark:text-purple-300">{ad.platform}</span>
                      <div className="flex items-center gap-1">
                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${getDepartmentBadgeStyle(dept)}`}>
                          {dept}
                        </span>
                        {ad.isDeleted && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-500/15 text-rose-600">محذوف</span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 bg-white dark:bg-[#141416] px-2.5 py-1.5 rounded-lg border border-slate-200/70 dark:border-slate-800 text-xs font-mono">
                      <span className="text-[11px] text-slate-400 font-sans">الإيميل:</span>
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-bold truncate" dir="ltr">{ad.email || 'غير محدد'}</span>
                        {ad.email && (
                          <button
                            type="button"
                            onClick={() => copyNonSecret(ad.email, 'إيميل الأكسيس', `ad-em-${ad.id}`)}
                            className="p-1 text-slate-400 hover:text-[#593BFE] cursor-pointer"
                          >
                            {copiedKey === `ad-em-${ad.id}` ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                          </button>
                        )}
                      </div>
                    </div>

                    {ad.password && (
                      <div className="bg-white dark:bg-[#141416] px-2.5 py-1.5 rounded-lg border border-slate-200/70 dark:border-slate-800">
                        {renderSecretDisplay({
                          fieldPath: `ads.${ad.id}.password`,
                          storedValue: ad.password,
                          label: `كلمة مرور ${ad.platform}`,
                          department: dept,
                        })}
                      </div>
                    )}

                    {ad.accountId && (
                      <div className="flex items-center justify-between gap-2 bg-white dark:bg-[#141416] px-2.5 py-1.5 rounded-lg border border-slate-200/70 dark:border-slate-800 text-xs font-mono">
                        <span className="text-[11px] text-slate-400 font-sans">المعرف:</span>
                        <span className="truncate" dir="ltr">{ad.accountId}</span>
                      </div>
                    )}

                    <LifecycleBadges lastChangedAt={ad.lastChangedAt} expiresAt={ad.expiresAt} />
                    {ad.notes && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 bg-purple-50/40 dark:bg-purple-950/20 px-2 py-1 rounded-md">
                        {ad.notes}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="py-8 text-center text-xs text-slate-400 space-y-2">
              <p>لم يتم تسجيل أي حسابات إعلانية لهذا العميل بعد.</p>
              {!isReadingMode && (
                <button
                  type="button"
                  onClick={() => handleOpenModal('ads')}
                  className="px-3.5 py-1.5 bg-purple-50 dark:bg-purple-950/50 text-purple-700 dark:text-purple-300 rounded-xl text-xs font-bold cursor-pointer"
                >
                  + إضافة حساب إعلاني
                </button>
              )}
            </div>
          )}
        </div>

        {/* SECTION 5: NOTES */}
        {notes && (
          <div className="lg:col-span-3 bg-[var(--surface)] p-5 rounded-2xl border border-[var(--border)] shadow-xs space-y-2">
            <div className="flex items-center gap-2 text-slate-900 dark:text-slate-100 font-bold text-xs">
              <FileText className="w-4 h-4 text-amber-500" />
              <span>تعليمات الدخول والـ 2FA:</span>
            </div>
            <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-wrap bg-amber-50/30 dark:bg-amber-950/20 p-3.5 rounded-xl border border-amber-200/50 dark:border-amber-900/30">
              {notes}
            </p>
          </div>
        )}
      </div>

      {isModalOpen && (
        <ClientCredentialsModal
          isOpen={isModalOpen}
          onClose={() => setIsModalOpen(false)}
          client={client}
          initialTab={modalInitialTab}
        />
      )}
    </div>
  );
};

export default ClientCredentialsSection;
