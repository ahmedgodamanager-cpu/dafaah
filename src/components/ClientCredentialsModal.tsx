import React, { useState, useEffect } from 'react';
import {
  X,
  Key,
  Mail,
  Share2,
  Target,
  Plus,
  Trash2,
  Eye,
  EyeOff,
  Copy,
  Check,
  ShieldCheck,
  ShieldAlert,
  ExternalLink,
  Save,
  FileText,
  ShoppingBag,
  Globe,
  Lock,
  Calendar,
  Clock,
  RotateCcw,
  Loader2,
} from 'lucide-react';
import { toast } from 'react-hot-toast';
import {
  Client,
  ClientCredentials,
  SocialAccountCredential,
  AdAccessAccount,
  SallaStoreAccount,
  SallaAccessEmail,
  SallaAccessDepartment,
  SallaAuthMethod,
  WordPressSiteCredential,
  CredentialDepartment,
} from '../types';
import { useAuth } from '../context/AuthContext';
import { isAdminUser } from '../utils/userStatusUtils';
import {
  CREDENTIAL_DEPARTMENTS,
  DEPARTMENT_LABELS,
  UNCHANGED_PASSWORD_SENTINEL,
  isEncrypted,
  isLegacyPlaintext,
  getSallaAuthMethod,
  getExpiryStatus,
  formatLifecycleDate,
  getDefaultDepartmentForSection,
  canAccessCredentialDepartment,
} from '../utils/credentialsCrypto';
import {
  revealCredentialField,
  encryptAndSaveCredentials,
  writeAuditLog,
  getCredentialErrorArabicMessage,
} from '../utils/auditLog';
import { ConfirmationModal } from './ConfirmationModal';
import {
  canViewDepartment,
  canViewSocialMediaCredentials,
  filterCredentialsByDepartmentScope,
  isDepartmentScopedUser,
} from '../utils/departmentScope';

export type CredentialsTab = 'social' | 'ads' | 'salla' | 'wordpress' | 'gmail' | 'notes';

interface ClientCredentialsModalProps {
  isOpen: boolean;
  onClose: () => void;
  client: Client;
  /** Optional callback notified after the server encrypts & persists credentials. Never writes credentials directly from browser. */
  onSave?: (updatedClient: Partial<Client> & { id: string }) => Promise<boolean> | void;
  initialTab?: CredentialsTab;
}

const asLink = (url: string) => (/^https?:\/\//i.test(url) ? url : `https://${url}`);

const sallaHasData = (s: SallaStoreAccount) =>
  !!(
    s.isDeleted ||
    s.storeName.trim() ||
    s.mainEmailOrPhone?.trim() ||
    s.mainPassword?.trim() ||
    s.apiToken?.trim() ||
    s.authMethod === 'api_token' ||
    s.accessEmails?.some((a) => a.isDeleted || a.email.trim() || a.password?.trim())
  );

const wordpressHasData = (s: WordPressSiteCredential) =>
  !!(s.isDeleted || s.siteUrl.trim() || s.adminUrl?.trim() || s.username.trim() || s.password?.trim() || s.notes?.trim());

type StorePlatform = 'salla' | 'wordpress';

const SOCIAL_PLATFORMS = [
  'إنستجرام (Instagram)',
  'سناب شات (Snapchat)',
  'تيك توك (TikTok)',
  'فيسبوك (Facebook)',
  'تويتر / X (Twitter)',
  'لينكدإن (LinkedIn)',
  'يوتيوب (YouTube)',
  'أخرى',
];

const AD_PLATFORMS = [
  'Meta Ads (فيسبوك وإنستجرام)',
  'Snapchat Ads Manager',
  'TikTok Ads Manager',
  'Google Ads',
  'Twitter / X Ads',
  'LinkedIn Campaign Manager',
  'أخرى',
];

const ACCESS_ROLES = [
  'مسؤول كامل (Admin)',
  'معلن (Advertiser)',
  'محلل وتقارير (Analyst / Viewer)',
  'أخرى',
];

const SALLA_DEPARTMENTS: { label: string; value: SallaAccessDepartment }[] = [
  { label: 'أكونت مانجمنت (Account Management)', value: 'أكونت مانجمنت' },
  { label: 'سيو (SEO)', value: 'سيو' },
  { label: 'ميديا باينج (Media Buying)', value: 'ميديا باينج' },
  { label: 'سوشيال ميديا (Social Media)', value: 'سوشيال ميديا' },
  { label: 'عام / أخرى', value: 'عام' },
];

const RestrictedPlaceholder: React.FC<{ department: string }> = ({ department }) => (
  <div className="p-4 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-[#141416] flex items-center gap-3 text-slate-500 dark:text-slate-400">
    <div className="w-9 h-9 rounded-xl bg-slate-200/70 dark:bg-slate-800 flex items-center justify-center shrink-0">
      <Lock className="w-4 h-4" />
    </div>
    <div className="text-xs">
      <p className="font-bold text-slate-700 dark:text-slate-300">
        ليس لديك صلاحية للوصول إلى بيانات هذا الحساب
      </p>
      <p className="text-[11px] opacity-80 mt-0.5">
        You do not have access to these credentials (القسم المسؤول: {department})
      </p>
    </div>
  </div>
);

const LifecycleRow: React.FC<{
  lastChangedAt?: string | null;
  expiresAt?: string | null;
  onChangeExpiry: (value: string) => void;
  disabled?: boolean;
  changedLabel?: string;
}> = ({ lastChangedAt, expiresAt, onChangeExpiry, disabled, changedLabel = 'آخر تغيير لكلمة المرور:' }) => {
  const status = getExpiryStatus(expiresAt);
  return (
    <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/60 dark:border-slate-800/80 text-[11px]">
      <div className="flex items-center gap-2 flex-wrap text-slate-500 dark:text-slate-400">
        <span className="inline-flex items-center gap-1">
          <Clock className="w-3 h-3" />
          <span>{changedLabel}</span>
          <strong className="text-slate-700 dark:text-slate-200 font-mono">
            {formatLifecycleDate(lastChangedAt)}
          </strong>
        </span>
        {status === 'expired' && (
          <span className="px-2 py-0.5 rounded-md font-bold bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/30">
            منتهي الصلاحية (Expired)
          </span>
        )}
        {status === 'expiring_soon' && (
          <span className="px-2 py-0.5 rounded-md font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
            ينتهي قريباً (Expires soon)
          </span>
        )}
      </div>
      <div className="flex items-center gap-1.5">
        <label className="text-slate-500 dark:text-slate-400 flex items-center gap-1">
          <Calendar className="w-3 h-3" />
          <span>تاريخ الانتهاء (اختياري):</span>
        </label>
        <input
          type="date"
          disabled={disabled}
          value={expiresAt ? expiresAt.slice(0, 10) : ''}
          onChange={(e) => onChangeExpiry(e.target.value)}
          className="px-2 py-1 bg-white dark:bg-[#141416] border border-slate-200 dark:border-slate-700 rounded-lg text-[11px] font-mono text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-indigo-500"
        />
      </div>
    </div>
  );
};

export const ClientCredentialsModal: React.FC<ClientCredentialsModalProps> = ({
  isOpen,
  onClose,
  client,
  onSave,
  initialTab = 'social',
}) => {
  const { user, profile, claimRole, effectiveRole } = useAuth();
  const isAdmin = isAdminUser(user, profile, claimRole);
  const isDeptScoped = isDepartmentScopedUser(profile);
  const canSeeSocialCredentials = canViewSocialMediaCredentials(profile, client);
  const userDepartments = profile?.departments;

  const [activeTab, setActiveTab] = useState<CredentialsTab>(
    initialTab === 'social' && !canSeeSocialCredentials ? 'salla' : initialTab
  );
  const [isSaving, setIsSaving] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  /**
   * Revealed plaintext values held strictly in memory for the current interaction only.
   * Keyed by structured server field path (e.g. 'gmail.password', 'salla.<id>.mainPassword').
   * Cleared on hide, modal close, or unmount.
   */
  const [revealedMap, setRevealedMap] = useState<Record<string, string>>({});
  const [revealingKey, setRevealingKey] = useState<string | null>(null);

  /**
   * Tracks which password fields the user explicitly typed a NEW password into during this edit session.
   * Unedited existing passwords send UNCHANGED_PASSWORD_SENTINEL so ciphertext/legacy values are
   * never echoed back or silently rotated.
   */
  const [editedPasswords, setEditedPasswords] = useState<Record<string, string>>({});

  // Local state initialized from client.credentials
  const [gmailEmail, setGmailEmail] = useState('');
  const [gmailStoredPassword, setGmailStoredPassword] = useState('');
  const [gmailRecovery, setGmailRecovery] = useState('');
  const [gmailDepartment, setGmailDepartment] = useState<CredentialDepartment>('أكونت مانجمنت');
  const [gmailLastChangedAt, setGmailLastChangedAt] = useState<string | null>(null);
  const [gmailExpiresAt, setGmailExpiresAt] = useState<string | null>(null);
  const [gmailIsDeleted, setGmailIsDeleted] = useState(false);

  const [socialAccounts, setSocialAccounts] = useState<SocialAccountCredential[]>([]);
  const [adAccessAccounts, setAdAccessAccounts] = useState<AdAccessAccount[]>([]);
  const [sallaAccounts, setSallaAccounts] = useState<SallaStoreAccount[]>([]);
  const [wordpressSites, setWordpressSites] = useState<WordPressSiteCredential[]>([]);
  const [storePlatform, setStorePlatform] = useState<StorePlatform>('salla');
  const [notes, setNotes] = useState('');
  const [pendingCredConfirm, setPendingCredConfirm] = useState<{
    title: string;
    message: string;
    confirmText: string;
    variant: 'danger' | 'success';
    onConfirm: () => void;
  } | null>(null);

  const canViewDept = (dept?: string | null) => {
    if (isDeptScoped) {
      return canViewDepartment(profile, dept, client);
    }
    return canAccessCredentialDepartment(effectiveRole, userDepartments, dept);
  };

  const sallaInUse = sallaAccounts.some((s) => !s.isDeleted && sallaHasData(s));
  const wordpressInUse = wordpressSites.some((w) => !w.isDeleted && wordpressHasData(w));
  const canSwitchTo = (platform: StorePlatform) =>
    platform === storePlatform ||
    (platform === 'wordpress' ? !sallaInUse : !wordpressInUse) ||
    (sallaInUse && wordpressInUse);
  const switchStorePlatform = (platform: StorePlatform) => {
    if (!canSwitchTo(platform)) return;
    setStorePlatform(platform);
    setActiveTab(platform);
  };

  useEffect(() => {
    if (isOpen) {
      const rawCreds = client.credentials || {};
      const creds = isDeptScoped
        ? filterCredentialsByDepartmentScope(rawCreds, profile, client)
        : rawCreds;
      setGmailEmail(creds.gmailEmail || (isDeptScoped ? '' : client.gmailEmail || ''));
      setGmailStoredPassword(creds.gmailPassword || '');
      setGmailRecovery(creds.gmailRecovery || '');
      setGmailDepartment(creds.gmailDepartment || getDefaultDepartmentForSection('gmail'));
      setGmailLastChangedAt(creds.gmailLastChangedAt ?? null);
      setGmailExpiresAt(creds.gmailExpiresAt ?? null);
      setGmailIsDeleted(creds.gmailIsDeleted === true);
      setSocialAccounts(
        canSeeSocialCredentials && creds.socialAccounts
          ? JSON.parse(JSON.stringify(creds.socialAccounts))
          : []
      );
      setAdAccessAccounts(creds.adAccessAccounts ? JSON.parse(JSON.stringify(creds.adAccessAccounts)) : []);
      setSallaAccounts(creds.sallaAccounts ? JSON.parse(JSON.stringify(creds.sallaAccounts)) : []);
      setWordpressSites(creds.wordpressSites ? JSON.parse(JSON.stringify(creds.wordpressSites)) : []);
      setNotes(isDeptScoped ? '' : (creds.notes || ''));
      setRevealedMap({});
      setEditedPasswords({});
      setCopiedKey(null);

      const platform: StorePlatform =
        (creds.wordpressSites || []).some((w) => !w.isDeleted && wordpressHasData(w)) &&
        !(creds.sallaAccounts || []).some((s) => !s.isDeleted && sallaHasData(s))
          ? 'wordpress'
          : 'salla';
      setStorePlatform(platform);
      const requestedTab: CredentialsTab = initialTab
        ? initialTab === 'salla' || initialTab === 'wordpress'
          ? platform
          : initialTab
        : platform;
      setActiveTab(
        requestedTab === 'social' && !canSeeSocialCredentials ? platform : requestedTab
      );
    } else {
      // Clear any revealed plaintext from memory on close
      setRevealedMap({});
      setEditedPasswords({});
    }
  }, [isOpen, client, initialTab, isDeptScoped, canSeeSocialCredentials, profile]);

  useEffect(() => {
    return () => {
      setRevealedMap({});
      setEditedPasswords({});
    };
  }, []);

  const copyPlainText = async (text: string, label: string, key: string) => {
    if (!text) {
      toast.error('لا يوجد نص لنسخه');
      return;
    }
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

  /** Reveals a single password field (directly for legacy unencrypted, via POST /api/credentials/reveal for encrypted). */
  const handleToggleReveal = async (
    fieldPath: string,
    storedValue?: string,
    department: string = ''
  ) => {
    // If already revealed, hide and clear from memory
    if (revealedMap[fieldPath] !== undefined) {
      setRevealedMap((prev) => {
        const next = { ...prev };
        delete next[fieldPath];
        return next;
      });
      return;
    }

    // If user typed a new password locally (not saved yet), toggle visibility for their typed value
    if (editedPasswords[fieldPath] !== undefined) {
      setRevealedMap((prev) => ({ ...prev, [fieldPath]: editedPasswords[fieldPath] }));
      return;
    }

    if (!storedValue) return;
    if (fieldPath.startsWith('social.') && !canSeeSocialCredentials) return;

    if (isLegacyPlaintext(storedValue)) {
      setRevealedMap((prev) => ({ ...prev, [fieldPath]: storedValue }));
      if (user) {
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

  /** Copies a single password field (directly for legacy unencrypted, via POST /api/credentials/reveal for encrypted) and logs credential_copy. */
  const handleCopyPassword = async (
    fieldPath: string,
    label: string,
    department: string,
    storedValue?: string
  ) => {
    if (editedPasswords[fieldPath] !== undefined) {
      await copyPlainText(editedPasswords[fieldPath], label, fieldPath);
      return;
    }
    if (fieldPath.startsWith('social.') && !canSeeSocialCredentials) return;
    if (!storedValue) {
      toast.error('لا توجد كلمة مرور محفوظة');
      return;
    }
    if (isLegacyPlaintext(storedValue)) {
      await copyPlainText(storedValue, label, fieldPath);
      if (user) {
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
      await copyPlainText(res.value ?? '', label, fieldPath);
      if (user) {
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

  const renderPasswordControl = (params: {
    fieldPath: string;
    storedValue?: string;
    label: string;
    department: string;
    ringColor?: string;
    disabled?: boolean;
  }) => {
    const { fieldPath, storedValue, label, department, ringColor = 'focus:ring-[#593BFE]', disabled } = params;
    const isEdited = editedPasswords[fieldPath] !== undefined;
    const isRevealed = revealedMap[fieldPath] !== undefined;
    const isLegacy = !isEdited && isLegacyPlaintext(storedValue);
    const hasStored = !isEdited && !!storedValue;
    const isBusy = revealingKey === fieldPath;

    const inputValue = isEdited
      ? editedPasswords[fieldPath]
      : isRevealed
      ? revealedMap[fieldPath]
      : '';

    const placeholder = isEdited
      ? 'اكتب كلمة المرور الجديدة...'
      : isLegacy
      ? '•••••••• (غير مشفّر - بانتظار الترحيل)'
      : hasStored
      ? '•••••••••••• (محفوظة ومشفّرة — اكتب لتغييرها)'
      : '••••••••••••';

    return (
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">{label}</span>
          {isLegacy && (
            <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
              غير مشفّر - بانتظار الترحيل (Unencrypted)
            </span>
          )}
          {!isEdited && isEncrypted(storedValue) && (
            <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25">
              مشفّرة AES-GCM
            </span>
          )}
        </div>
        <div className="relative flex items-center">
          <input
            type={isRevealed ? 'text' : 'password'}
            dir="ltr"
            disabled={disabled}
            value={inputValue}
            onChange={(e) => {
              const val = e.target.value;
              setEditedPasswords((prev) => ({ ...prev, [fieldPath]: val }));
              if (revealedMap[fieldPath] !== undefined) {
                setRevealedMap((prev) => ({ ...prev, [fieldPath]: val }));
              }
            }}
            placeholder={placeholder}
            className={`w-full pl-16 pr-3 py-2 bg-white dark:bg-[#141416] border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 ${ringColor} font-mono text-left tracking-wider`}
          />
          <div className="absolute left-1.5 flex items-center gap-0.5">
            <button
              type="button"
              disabled={isBusy || (!hasStored && !isEdited)}
              onClick={() => handleToggleReveal(fieldPath, storedValue, department)}
              className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer disabled:opacity-40"
              title={isRevealed ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
            >
              {isBusy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : isRevealed ? (
                <EyeOff className="w-3.5 h-3.5" />
              ) : (
                <Eye className="w-3.5 h-3.5" />
              )}
            </button>
            <button
              type="button"
              disabled={isBusy || (!hasStored && !isEdited)}
              onClick={() => handleCopyPassword(fieldPath, label, department, storedValue)}
              className="p-1 text-slate-400 hover:text-[#593BFE] transition-colors cursor-pointer disabled:opacity-40"
              title="نسخ كلمة المرور"
            >
              {copiedKey === fieldPath ? (
                <Check className="w-3.5 h-3.5 text-emerald-500" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>
      </div>
    );
  };

  // Admin-only soft-delete helper
  const requireAdminForDelete = (): boolean => {
    if (!isAdmin) {
      toast.error('حذف بيانات الحسابات متاح لمدير النظام (Admin) فقط.');
      return false;
    }
    return true;
  };

  // Social helpers
  const handleAddSocialAccount = () => {
    const newAccount: SocialAccountCredential = {
      id: `soc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      platform: 'إنستجرام (Instagram)',
      username: '',
      password: '',
      department: getDefaultDepartmentForSection('social'),
      lastChangedAt: null,
      expiresAt: null,
      url: '',
      notes: '',
    };
    setSocialAccounts((prev) => [newAccount, ...prev]);
  };

  const handleUpdateSocialAccount = (id: string, updates: Partial<SocialAccountCredential>) => {
    setSocialAccounts((prev) => prev.map((acc) => (acc.id === id ? { ...acc, ...updates } : acc)));
  };

  const handleSoftDeleteSocial = (id: string) => {
    if (!requireAdminForDelete()) return;
    const target = socialAccounts.find((acc) => acc.id === id);
    if (!target) return;
    const label = [target.platform, target.username].filter(Boolean).join(' — ') || 'حساب سوشيال ميديا';
    const restoring = !!target.isDeleted;
    setPendingCredConfirm({
      title: restoring ? 'استعادة حساب سوشيال ميديا' : 'حذف حساب سوشيال ميديا (حذف ناعم)',
      message: restoring
        ? `هل تريد استعادة بيانات الحساب "${label}"؟ سيظهر مجدداً للقسم المسؤول عند حفظ التغييرات.`
        : `هل أنت متأكد من حذف بيانات الحساب "${label}"؟ سيتم تعليمه كمحذوف (حذف ناعم) وإخفاؤه عن غير مدير النظام عند الضغط على "حفظ وتشفير البيانات".`,
      confirmText: restoring ? 'استعادة الحساب' : 'تأكيد الحذف',
      variant: restoring ? 'success' : 'danger',
      onConfirm: () => {
        setSocialAccounts((prev) =>
          prev.map((acc) =>
            acc.id === id
              ? {
                  ...acc,
                  isDeleted: !acc.isDeleted,
                  deletedAt: !acc.isDeleted ? new Date().toISOString() : undefined,
                  deletedBy: !acc.isDeleted ? user?.uid : undefined,
                }
              : acc
          )
        );
      },
    });
  };

  // WordPress helpers
  const handleAddWordpressSite = () => {
    const newSite: WordPressSiteCredential = {
      id: `wp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      siteUrl: '',
      adminUrl: '',
      username: '',
      password: '',
      department: getDefaultDepartmentForSection('wordpress'),
      lastChangedAt: null,
      expiresAt: null,
      notes: '',
    };
    setWordpressSites((prev) => [newSite, ...prev]);
  };

  const handleUpdateWordpressSite = (id: string, updates: Partial<WordPressSiteCredential>) => {
    setWordpressSites((prev) => prev.map((site) => (site.id === id ? { ...site, ...updates } : site)));
  };

  const handleSoftDeleteWordpress = (id: string) => {
    if (!requireAdminForDelete()) return;
    const target = wordpressSites.find((site) => site.id === id);
    if (!target) return;
    const label = target.siteUrl || target.username || 'موقع ووردبريس';
    const restoring = !!target.isDeleted;
    setPendingCredConfirm({
      title: restoring ? 'استعادة بيانات ووردبريس' : 'حذف بيانات ووردبريس (حذف ناعم)',
      message: restoring
        ? `هل تريد استعادة بيانات الموقع "${label}"؟ سيظهر مجدداً للقسم المسؤول عند حفظ التغييرات.`
        : `هل أنت متأكد من حذف بيانات الموقع "${label}"؟ سيتم تعليمه كمحذوف (حذف ناعم) عند حفظ التغييرات.`,
      confirmText: restoring ? 'استعادة الموقع' : 'تأكيد الحذف',
      variant: restoring ? 'success' : 'danger',
      onConfirm: () => {
        setWordpressSites((prev) =>
          prev.map((site) =>
            site.id === id
              ? {
                  ...site,
                  isDeleted: !site.isDeleted,
                  deletedAt: !site.isDeleted ? new Date().toISOString() : undefined,
                  deletedBy: !site.isDeleted ? user?.uid : undefined,
                }
              : site
          )
        );
      },
    });
  };

  // Ad access helpers
  const handleAddAdAccessAccount = () => {
    const newAd: AdAccessAccount = {
      id: `ad-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      platform: 'Meta Ads (فيسبوك وإنستجرام)',
      email: '',
      password: '',
      department: getDefaultDepartmentForSection('ads'),
      lastChangedAt: null,
      expiresAt: null,
      roleOrAccessLevel: 'مسؤول كامل (Admin)',
      accountId: '',
      notes: '',
    };
    setAdAccessAccounts((prev) => [newAd, ...prev]);
  };

  const handleUpdateAdAccessAccount = (id: string, updates: Partial<AdAccessAccount>) => {
    setAdAccessAccounts((prev) => prev.map((acc) => (acc.id === id ? { ...acc, ...updates } : acc)));
  };

  const handleSoftDeleteAd = (id: string) => {
    if (!requireAdminForDelete()) return;
    const target = adAccessAccounts.find((acc) => acc.id === id);
    if (!target) return;
    const label = [target.platform, target.email].filter(Boolean).join(' — ') || 'حساب إعلاني';
    const restoring = !!target.isDeleted;
    setPendingCredConfirm({
      title: restoring ? 'استعادة حساب إعلاني' : 'حذف حساب إعلاني (حذف ناعم)',
      message: restoring
        ? `هل تريد استعادة بيانات الحساب الإعلاني "${label}"؟ سيظهر مجدداً للقسم المسؤول عند حفظ التغييرات.`
        : `هل أنت متأكد من حذف بيانات الحساب الإعلاني "${label}"؟ سيتم تعليمه كمحذوف (حذف ناعم) عند حفظ التغييرات.`,
      confirmText: restoring ? 'استعادة الحساب' : 'تأكيد الحذف',
      variant: restoring ? 'success' : 'danger',
      onConfirm: () => {
        setAdAccessAccounts((prev) =>
          prev.map((acc) =>
            acc.id === id
              ? {
                  ...acc,
                  isDeleted: !acc.isDeleted,
                  deletedAt: !acc.isDeleted ? new Date().toISOString() : undefined,
                  deletedBy: !acc.isDeleted ? user?.uid : undefined,
                }
              : acc
          )
        );
      },
    });
  };

  // Salla helpers
  const handleAddSallaStore = () => {
    const newStore: SallaStoreAccount = {
      id: `salla-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      storeName: '',
      storeUrl: '',
      authMethod: 'password',
      mainEmailOrPhone: '',
      mainPassword: '',
      apiToken: '',
      apiTokenLastChangedAt: null,
      apiTokenExpiresAt: null,
      department: getDefaultDepartmentForSection('salla_main'),
      lastChangedAt: null,
      expiresAt: null,
      accessEmails: [
        {
          id: `acc-${Date.now()}-1`,
          email: '',
          password: '',
          department: 'ميديا باينج',
          lastChangedAt: null,
          expiresAt: null,
          assignedPerson: '',
          notes: '',
        },
      ],
      notes: '',
    };
    setSallaAccounts((prev) => [newStore, ...prev]);
  };

  const handleUpdateSallaStore = (storeId: string, updates: Partial<SallaStoreAccount>) => {
    setSallaAccounts((prev) => prev.map((s) => (s.id === storeId ? { ...s, ...updates } : s)));
  };

  const handleSoftDeleteSallaStore = (storeId: string) => {
    if (!requireAdminForDelete()) return;
    const target = sallaAccounts.find((s) => s.id === storeId);
    if (!target) return;
    const label = target.storeName || target.mainEmailOrPhone || 'متجر سلة';
    const restoring = !!target.isDeleted;
    setPendingCredConfirm({
      title: restoring ? 'استعادة متجر سلة' : 'حذف متجر سلة (حذف ناعم)',
      message: restoring
        ? `هل تريد استعادة بيانات المتجر "${label}"؟ سيظهر مجدداً للقسم المسؤول عند حفظ التغييرات.`
        : `هل أنت متأكد من حذف بيانات المتجر "${label}"؟ سيتم تعليمه كمحذوف (حذف ناعم) عند حفظ التغييرات.`,
      confirmText: restoring ? 'استعادة المتجر' : 'تأكيد الحذف',
      variant: restoring ? 'success' : 'danger',
      onConfirm: () => {
        setSallaAccounts((prev) =>
          prev.map((s) =>
            s.id === storeId
              ? {
                  ...s,
                  isDeleted: !s.isDeleted,
                  deletedAt: !s.isDeleted ? new Date().toISOString() : undefined,
                  deletedBy: !s.isDeleted ? user?.uid : undefined,
                }
              : s
          )
        );
      },
    });
  };

  const handleAddSallaAccessEmail = (storeId: string) => {
    const newEmail: SallaAccessEmail = {
      id: `acc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      email: '',
      password: '',
      department: 'ميديا باينج',
      lastChangedAt: null,
      expiresAt: null,
      assignedPerson: '',
      notes: '',
    };
    setSallaAccounts((prev) =>
      prev.map((s) =>
        s.id !== storeId ? s : { ...s, accessEmails: [...(s.accessEmails || []), newEmail] }
      )
    );
  };

  const handleUpdateSallaAccessEmail = (
    storeId: string,
    emailId: string,
    updates: Partial<SallaAccessEmail>
  ) => {
    setSallaAccounts((prev) =>
      prev.map((s) =>
        s.id !== storeId
          ? s
          : {
              ...s,
              accessEmails: (s.accessEmails || []).map((e) => (e.id === emailId ? { ...e, ...updates } : e)),
            }
      )
    );
  };

  const handleSoftDeleteSallaAccessEmail = (storeId: string, emailId: string) => {
    if (!requireAdminForDelete()) return;
    const store = sallaAccounts.find((s) => s.id === storeId);
    const target = store?.accessEmails?.find((e) => e.id === emailId);
    if (!target) return;
    const label = target.email || `بريد أكسيس (${target.department})`;
    const restoring = !!target.isDeleted;
    setPendingCredConfirm({
      title: restoring ? 'استعادة بريد أكسيس سلة' : 'حذف بريد أكسيس سلة (حذف ناعم)',
      message: restoring
        ? `هل تريد استعادة بريد الأكسيس "${label}"؟ سيظهر مجدداً للقسم المسؤول عند حفظ التغييرات.`
        : `هل أنت متأكد من حذف بريد الأكسيس "${label}"؟ سيتم تعليمه كمحذوف (حذف ناعم) عند حفظ التغييرات.`,
      confirmText: restoring ? 'استعادة البريد' : 'تأكيد الحذف',
      variant: restoring ? 'success' : 'danger',
      onConfirm: () => {
        setSallaAccounts((prev) =>
          prev.map((s) =>
            s.id !== storeId
              ? s
              : {
                  ...s,
                  accessEmails: (s.accessEmails || []).map((e) =>
                    e.id === emailId
                      ? {
                          ...e,
                          isDeleted: !e.isDeleted,
                          deletedAt: !e.isDeleted ? new Date().toISOString() : undefined,
                          deletedBy: !e.isDeleted ? user?.uid : undefined,
                        }
                      : e
                  ),
                }
          )
        );
      },
    });
  };

  const resolveOutgoingPassword = (fieldPath: string, storedValue?: string): string => {
    if (editedPasswords[fieldPath] !== undefined) {
      return editedPasswords[fieldPath].trim();
    }
    if (storedValue) {
      // Never echo stored plaintext or ciphertext unnecessarily; server preserves untouched fields
      return UNCHANGED_PASSWORD_SENTINEL;
    }
    return '';
  };

  const handleSaveAll = async () => {
    setIsSaving(true);
    try {
      const payload: ClientCredentials = {
        gmailEmail: gmailEmail.trim(),
        gmailPassword: resolveOutgoingPassword('gmail.password', gmailStoredPassword),
        gmailRecovery: gmailRecovery.trim(),
        gmailDepartment,
        gmailLastChangedAt,
        gmailExpiresAt: gmailExpiresAt || null,
        gmailIsDeleted,
        socialAccounts: socialAccounts
          .filter((a) => a.isDeleted || a.username.trim() || a.password?.trim() || editedPasswords[`social.${a.id}.password`] || a.notes?.trim())
          .map((a) => ({
            ...a,
            password: resolveOutgoingPassword(`social.${a.id}.password`, a.password),
          })),
        adAccessAccounts: adAccessAccounts
          .filter((a) => a.isDeleted || a.email.trim() || a.password?.trim() || editedPasswords[`ads.${a.id}.password`] || a.accountId?.trim() || a.notes?.trim())
          .map((a) => ({
            ...a,
            password: resolveOutgoingPassword(`ads.${a.id}.password`, a.password),
          })),
        wordpressSites: wordpressSites
          .filter((w) => w.isDeleted || wordpressHasData(w) || !!editedPasswords[`wordpress.${w.id}.password`])
          .map((w) => ({
            ...w,
            password: resolveOutgoingPassword(`wordpress.${w.id}.password`, w.password),
          })),
        sallaAccounts: sallaAccounts
          .filter(
            (s) =>
              s.isDeleted ||
              sallaHasData(s) ||
              !!editedPasswords[`salla.${s.id}.mainPassword`] ||
              !!editedPasswords[`salla.${s.id}.apiToken`]
          )
          .map((s) => ({
            ...s,
            authMethod: getSallaAuthMethod(s),
            mainPassword: resolveOutgoingPassword(`salla.${s.id}.mainPassword`, s.mainPassword),
            apiToken: resolveOutgoingPassword(`salla.${s.id}.apiToken`, s.apiToken),
            accessEmails: (s.accessEmails || [])
              .filter((e) => e.isDeleted || e.email.trim() || e.password?.trim() || !!editedPasswords[`salla.${s.id}.access.${e.id}.password`])
              .map((e) => ({
                ...e,
                password: resolveOutgoingPassword(`salla.${s.id}.access.${e.id}.password`, e.password),
              })),
          })),
        notes: notes.trim(),
      };

      // All credential writes go ONLY through the server encrypt endpoint (AES-256-GCM)
      const res = await encryptAndSaveCredentials(client.id, payload);
      if (!res.ok) {
        toast.error(getCredentialErrorArabicMessage(res.error, res.status), { duration: 6000 });
        return;
      }

      if (user) {
        await writeAuditLog({
          actorUid: user.uid,
          actorEmail: user.email || '',
          actorRole: effectiveRole,
          action: 'credential_edit',
          clientId: client.id,
          clientName: client.clientName,
          field: activeTab,
          department: 'credentials',
        });
      }

      if (onSave && res.credentials) {
        await onSave({
          id: client.id,
          credentials: res.credentials,
          gmailEmail: gmailEmail.trim(),
        });
      }

      toast.success('تم تشفير وحفظ بيانات الحسابات بنجاح');
      setRevealedMap({});
      setEditedPasswords({});
      onClose();
    } catch (err) {
      console.error('Error saving encrypted credentials:', err);
      toast.error('حدث خطأ أثناء حفظ البيانات');
    } finally {
      setIsSaving(false);
    }
  };

  if (!isOpen) return null;

  const visibleSallaCount = sallaAccounts.filter((s) => !s.isDeleted).length;
  const visibleWpCount = wordpressSites.filter((w) => !w.isDeleted).length;
  const visibleSocialCount = socialAccounts.filter((s) => !s.isDeleted).length;
  const visibleAdsCount = adAccessAccounts.filter((a) => !a.isDeleted).length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
      <div
        className="bg-white dark:bg-[#18181B] border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden text-right"
        dir="rtl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/60 dark:bg-[#202024]/60">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-indigo-500/10 dark:bg-indigo-500/20 text-[#593BFE] dark:text-indigo-400 flex items-center justify-center border border-indigo-500/20 shadow-xs">
              <Key className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <span>بيانات الحسابات والوصول (Credentials)</span>
                <span className="text-xs font-mono font-medium px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                  {client.code}
                </span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                العميل: <span className="font-semibold text-slate-800 dark:text-slate-200">{client.clientName}</span> ({client.companyName || 'رمّاح - Ramah'})
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
            title="إغلاق النافذة"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center px-6 pt-3 border-b border-slate-100 dark:border-slate-800 gap-2 overflow-x-auto scrollbar-none bg-white dark:bg-[#18181B]">
          {storePlatform === 'salla' ? (
            <button
              type="button"
              onClick={() => setActiveTab('salla')}
              className={`flex items-center gap-2 px-4 py-2.5 text-xs font-bold border-b-2 transition-all cursor-pointer whitespace-nowrap ${
                activeTab === 'salla'
                  ? 'border-emerald-500 text-emerald-600 dark:text-emerald-400 bg-emerald-50/30 dark:bg-emerald-950/20'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-300'
              }`}
            >
              <ShoppingBag className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>متجر سلة (Salla)</span>
              <span className="px-1.5 py-0.2 rounded-full text-[10px] font-mono bg-emerald-50 dark:bg-emerald-950 text-emerald-600 dark:text-emerald-400 font-bold border border-emerald-200 dark:border-emerald-800">
                {visibleSallaCount}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setActiveTab('wordpress')}
              className={`flex items-center gap-2 px-4 py-2.5 text-xs font-bold border-b-2 transition-all cursor-pointer whitespace-nowrap ${
                activeTab === 'wordpress'
                  ? 'border-sky-500 text-sky-600 dark:text-sky-400 bg-sky-50/30 dark:bg-sky-950/20'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-300'
              }`}
            >
              <Globe className="w-4 h-4 text-sky-600 dark:text-sky-400" />
              <span>موقع ووردبريس (WordPress)</span>
              <span className="px-1.5 py-0.2 rounded-full text-[10px] font-mono bg-sky-50 dark:bg-sky-950 text-sky-600 dark:text-sky-400 font-bold border border-sky-200 dark:border-sky-800">
                {visibleWpCount}
              </span>
            </button>
          )}

          {canSeeSocialCredentials && (
            <button
              type="button"
              onClick={() => setActiveTab('social')}
              className={`flex items-center gap-2 px-4 py-2.5 text-xs font-bold border-b-2 transition-all cursor-pointer whitespace-nowrap ${
                activeTab === 'social'
                  ? 'border-[#593BFE] text-[#593BFE] dark:text-indigo-400'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-300'
              }`}
            >
              <Share2 className="w-4 h-4" />
              <span>حسابات السوشيال ميديا</span>
              <span className="px-1.5 py-0.2 rounded-full text-[10px] font-mono bg-indigo-50 dark:bg-indigo-950 text-[#593BFE] dark:text-indigo-400 font-bold">
                {visibleSocialCount}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setActiveTab('ads')}
            className={`flex items-center gap-2 px-4 py-2.5 text-xs font-bold border-b-2 transition-all cursor-pointer whitespace-nowrap ${
              activeTab === 'ads'
                ? 'border-[#593BFE] text-[#593BFE] dark:text-indigo-400'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-300'
            }`}
          >
            <Target className="w-4 h-4" />
            <span>الحسابات الإعلانية</span>
            <span className="px-1.5 py-0.2 rounded-full text-[10px] font-mono bg-purple-50 dark:bg-purple-950 text-purple-600 dark:text-purple-400 font-bold">
              {visibleAdsCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('gmail')}
            className={`flex items-center gap-2 px-4 py-2.5 text-xs font-bold border-b-2 transition-all cursor-pointer whitespace-nowrap ${
              activeTab === 'gmail'
                ? 'border-[#593BFE] text-[#593BFE] dark:text-indigo-400'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-300'
            }`}
          >
            <Mail className="w-4 h-4" />
            <span>إيميل الجيميل (Gmail)</span>
            {gmailEmail && !gmailIsDeleted && <span className="w-2 h-2 rounded-full bg-emerald-500" />}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('notes')}
            className={`flex items-center gap-2 px-4 py-2.5 text-xs font-bold border-b-2 transition-all cursor-pointer whitespace-nowrap ${
              activeTab === 'notes'
                ? 'border-[#593BFE] text-[#593BFE] dark:text-indigo-400'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-300'
            }`}
          >
            <FileText className="w-4 h-4" />
            <span>تعليمات الدخول والـ 2FA</span>
            {notes && <span className="w-2 h-2 rounded-full bg-amber-500" />}
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Store Platform Toggle */}
          {(activeTab === 'salla' || activeTab === 'wordpress') && (
            <div className="space-y-2">
              <span className="block text-[11px] font-bold text-slate-600 dark:text-slate-300">متجر العميل على</span>
              <div className="inline-flex p-1 gap-1 rounded-xl bg-slate-100 dark:bg-[#141416] border border-slate-200 dark:border-slate-800">
                {(
                  [
                    { value: 'salla', label: 'سلة', Icon: ShoppingBag, active: 'bg-emerald-600 text-white shadow-xs' },
                    { value: 'wordpress', label: 'ووردبريس', Icon: Globe, active: 'bg-sky-600 text-white shadow-xs' },
                  ] as const
                ).map(({ value, label, Icon, active }) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => switchStorePlatform(value)}
                    disabled={!canSwitchTo(value)}
                    aria-pressed={storePlatform === value}
                    className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-bold transition-all ${
                      storePlatform === value
                        ? active
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* TAB: SALLA */}
          {activeTab === 'salla' && (
            <div className="space-y-5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <ShoppingBag className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <span>حسابات متجر سلة (Salla Store) وإيميلات الأكسيس</span>
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    سجل بيانات المتجر الرئيسي وإيميلات الأكسيس حسب القسم المسؤول.
                  </p>
                </div>
                {canViewDept('أكونت مانجمنت') && (
                  <button
                    type="button"
                    onClick={handleAddSallaStore}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-xs cursor-pointer shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>إضافة متجر سلة</span>
                  </button>
                )}
              </div>

              {sallaAccounts.length === 0 ? (
                <div className="py-10 border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-3xl text-center space-y-2 bg-slate-50/50 dark:bg-[#1A1A1E]">
                  <p className="text-xs text-slate-500">لم يتم تسجيل متجر سلة بعد.</p>
                </div>
              ) : (
                <div className="space-y-5">
                  {sallaAccounts.map((store, storeIdx) => {
                    if (store.isDeleted && !isAdmin) return null;
                    const storeDept = store.department || getDefaultDepartmentForSection('salla_main');
                    const canAccessMain = canViewDept(storeDept);

                    return (
                      <div
                        key={store.id || storeIdx}
                        className={`p-5 rounded-2xl space-y-4 border shadow-2xs ${
                          store.isDeleted
                            ? 'bg-rose-50/40 dark:bg-rose-950/15 border-rose-300/60 dark:border-rose-900/50 opacity-75'
                            : 'bg-slate-50/90 dark:bg-[#1E1E22] border-emerald-200/60 dark:border-emerald-900/40'
                        }`}
                      >
                        <div className="flex items-center justify-between border-b border-slate-200/70 dark:border-slate-800 pb-3 gap-2 flex-wrap">
                          <div className="flex items-center gap-2">
                            <span className="w-6 h-6 rounded-lg bg-emerald-500 text-white text-xs font-bold flex items-center justify-center">
                              {storeIdx + 1}
                            </span>
                            <span className="font-bold text-xs text-emerald-700 dark:text-emerald-300">
                              {store.storeName || `متجر سلة #${storeIdx + 1}`}
                            </span>
                            {store.isDeleted && (
                              <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/30">
                                محذوف (حذف ناعم)
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-2">
                            {canAccessMain && (
                              <select
                                value={storeDept}
                                onChange={(e) =>
                                  handleUpdateSallaStore(store.id, {
                                    department: e.target.value as CredentialDepartment,
                                  })
                                }
                                className="text-[11px] font-bold px-2 py-1 bg-white dark:bg-[#141416] border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200"
                              >
                                {CREDENTIAL_DEPARTMENTS.map((d) => (
                                  <option key={d} value={d}>
                                    {DEPARTMENT_LABELS[d]}
                                  </option>
                                ))}
                              </select>
                            )}
                            {store.storeUrl && (
                              <a
                                href={asLink(store.storeUrl)}
                                target="_blank"
                                rel="noreferrer"
                                className="p-1.5 text-slate-400 hover:text-emerald-600"
                                title="فتح رابط المتجر"
                              >
                                <ExternalLink className="w-4 h-4" />
                              </a>
                            )}
                            <button
                              type="button"
                              onClick={() => handleSoftDeleteSallaStore(store.id)}
                              className="p-1.5 text-slate-400 hover:text-rose-500 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                              title={store.isDeleted ? 'استعادة المتجر (Admin)' : 'حذف المتجر (Admin فقط)'}
                            >
                              {store.isDeleted ? <RotateCcw className="w-4 h-4 text-emerald-500" /> : <Trash2 className="w-4 h-4" />}
                            </button>
                          </div>
                        </div>

                        {!canAccessMain ? (
                          <RestrictedPlaceholder department={storeDept} />
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">اسم المتجر</label>
                              <input
                                type="text"
                                value={store.storeName || ''}
                                onChange={(e) => handleUpdateSallaStore(store.id, { storeName: e.target.value })}
                                placeholder="مثال: متجر سومي لاند"
                                className="w-full px-3 py-2 bg-white dark:bg-[#141416] border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">رابط المتجر</label>
                              <input
                                type="url"
                                dir="ltr"
                                value={store.storeUrl || ''}
                                onChange={(e) => handleUpdateSallaStore(store.id, { storeUrl: e.target.value })}
                                placeholder="https://salla.sa/store"
                                className="w-full px-3 py-2 bg-white dark:bg-[#141416] border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500 text-left font-mono"
                              />
                            </div>

                            {/* Auth Method Selector: Password vs API Token */}
                            <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 pt-1">
                              <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                                طريقة المصادقة لمتجر سلة:
                              </span>
                              <div className="inline-flex p-0.5 gap-1 rounded-xl bg-slate-200/70 dark:bg-[#141416] border border-slate-200 dark:border-slate-700">
                                {(
                                  [
                                    { value: 'password' as SallaAuthMethod, label: 'كلمة مرور (Password)' },
                                    { value: 'api_token' as SallaAuthMethod, label: 'رمز API Token (مشفّر)' },
                                  ]
                                ).map((opt) => {
                                  const active = getSallaAuthMethod(store) === opt.value;
                                  return (
                                    <button
                                      key={opt.value}
                                      type="button"
                                      aria-pressed={active}
                                      onClick={() => handleUpdateSallaStore(store.id, { authMethod: opt.value })}
                                      className={`px-3 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                                        active
                                          ? 'bg-emerald-600 text-white shadow-xs'
                                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                                      }`}
                                    >
                                      {opt.label}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>

                            {getSallaAuthMethod(store) === 'api_token' ? (
                              <>
                                <div className="sm:col-span-2 space-y-1.5">
                                  {renderPasswordControl({
                                    fieldPath: `salla.${store.id}.apiToken`,
                                    storedValue: store.apiToken,
                                    label: 'رمز Salla API Token (مشفّر عبر الخادم)',
                                    department: storeDept,
                                    ringColor: 'focus:ring-emerald-500',
                                  })}
                                  <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-relaxed">
                                    يُحفظ رمز API مشفّراً بخوارزمية AES-256-GCM ولا يظهر أبداً في التصدير أو البوابة. التحقق المباشر من صلاحية الرمز مع خوادم سلة خارج نطاق هذا التحديث.
                                  </p>
                                </div>
                                <LifecycleRow
                                  lastChangedAt={store.apiTokenLastChangedAt}
                                  expiresAt={store.apiTokenExpiresAt}
                                  changedLabel="آخر تحديث لرمز API:"
                                  onChangeExpiry={(val) =>
                                    handleUpdateSallaStore(store.id, { apiTokenExpiresAt: val || null })
                                  }
                                />
                              </>
                            ) : (
                              <>
                                <div>
                                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">إيميل أو رقم حساب سلة الرئيسي</label>
                                  <div className="relative flex items-center">
                                    <input
                                      type="text"
                                      dir="ltr"
                                      value={store.mainEmailOrPhone || ''}
                                      onChange={(e) => handleUpdateSallaStore(store.id, { mainEmailOrPhone: e.target.value })}
                                      placeholder="owner@store.com"
                                      className="w-full pl-9 pr-3 py-2 bg-white dark:bg-[#141416] border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500 font-mono text-left"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => copyPlainText(store.mainEmailOrPhone || '', 'حساب سلة الرئيسي', `salla-login-${store.id}`)}
                                      className="absolute left-1.5 p-1 text-slate-400 hover:text-emerald-600 cursor-pointer"
                                    >
                                      {copiedKey === `salla-login-${store.id}` ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                                    </button>
                                  </div>
                                </div>
                                <div>
                                  {renderPasswordControl({
                                    fieldPath: `salla.${store.id}.mainPassword`,
                                    storedValue: store.mainPassword,
                                    label: 'كلمة مرور حساب سلة الرئيسي',
                                    department: storeDept,
                                    ringColor: 'focus:ring-emerald-500',
                                  })}
                                </div>
                                <LifecycleRow
                                  lastChangedAt={store.lastChangedAt}
                                  expiresAt={store.expiresAt}
                                  onChangeExpiry={(val) => handleUpdateSallaStore(store.id, { expiresAt: val || null })}
                                />
                              </>
                            )}
                          </div>
                        )}

                        {/* Salla Access Emails */}
                        <div className="mt-4 pt-3 border-t border-slate-200/70 dark:border-slate-800 space-y-3">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                              <Key className="w-3.5 h-3.5 text-emerald-600" />
                              <span>إيميلات الأكسيس الممنوحة على المتجر</span>
                            </span>
                            <button
                              type="button"
                              onClick={() => handleAddSallaAccessEmail(store.id)}
                              className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 hover:text-emerald-700 cursor-pointer"
                            >
                              <Plus className="w-3 h-3" />
                              <span>إضافة إيميل أكسيس</span>
                            </button>
                          </div>

                          {(store.accessEmails || []).map((accEmail, emailIdx) => {
                            if (accEmail.isDeleted && !isAdmin) return null;
                            const accDept = accEmail.department || 'ميديا باينج';
                            if (!canViewDept(accDept)) {
                              return <RestrictedPlaceholder key={accEmail.id || emailIdx} department={accDept} />;
                            }
                            return (
                              <div
                                key={accEmail.id || emailIdx}
                                className={`p-3 rounded-xl space-y-2.5 border ${
                                  accEmail.isDeleted
                                    ? 'bg-rose-50/40 dark:bg-rose-950/15 border-rose-300/60 opacity-75'
                                    : 'bg-white dark:bg-[#141416] border-slate-200 dark:border-slate-700/80'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-2">
                                    <span className="text-[10px] font-bold text-slate-400 font-mono">#{emailIdx + 1}</span>
                                    <select
                                      value={accDept}
                                      onChange={(e) =>
                                        handleUpdateSallaAccessEmail(store.id, accEmail.id, {
                                          department: e.target.value as SallaAccessDepartment,
                                        })
                                      }
                                      className="text-[11px] font-bold px-2 py-1 bg-slate-50 dark:bg-[#1C1C20] border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200"
                                    >
                                      {SALLA_DEPARTMENTS.map((dept) => (
                                        <option key={dept.value} value={dept.value}>
                                          {dept.label}
                                        </option>
                                      ))}
                                    </select>
                                    {accEmail.isDeleted && (
                                      <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-500/15 text-rose-600">
                                        محذوف
                                      </span>
                                    )}
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => handleSoftDeleteSallaAccessEmail(store.id, accEmail.id)}
                                    className="p-1 text-slate-400 hover:text-rose-500 rounded-md cursor-pointer"
                                    title={accEmail.isDeleted ? 'استعادة (Admin)' : 'حذف (Admin فقط)'}
                                  >
                                    {accEmail.isDeleted ? <RotateCcw className="w-3.5 h-3.5 text-emerald-500" /> : <Trash2 className="w-3.5 h-3.5" />}
                                  </button>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                                  <div>
                                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                                      إيميل الأكسيس
                                    </label>
                                    <div className="relative flex items-center">
                                      <input
                                        type="email"
                                        dir="ltr"
                                        value={accEmail.email || ''}
                                        onChange={(e) =>
                                          handleUpdateSallaAccessEmail(store.id, accEmail.id, { email: e.target.value })
                                        }
                                        placeholder="salla.media@domain.com"
                                        className="w-full pl-8 pr-2.5 py-2 bg-slate-50 dark:bg-[#1A1A1E] border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono text-left"
                                      />
                                      <button
                                        type="button"
                                        onClick={() => copyPlainText(accEmail.email || '', 'إيميل الأكسيس', `salla-acc-em-${accEmail.id}`)}
                                        className="absolute left-1.5 p-1 text-slate-400 hover:text-emerald-600 cursor-pointer"
                                      >
                                        {copiedKey === `salla-acc-em-${accEmail.id}` ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                                      </button>
                                    </div>
                                  </div>

                                  <div>
                                    {renderPasswordControl({
                                      fieldPath: `salla.${store.id}.access.${accEmail.id}.password`,
                                      storedValue: accEmail.password,
                                      label: 'كلمة مرور الأكسيس',
                                      department: accDept,
                                      ringColor: 'focus:ring-emerald-500',
                                    })}
                                  </div>

                                  <div className="sm:col-span-2">
                                    <input
                                      type="text"
                                      value={accEmail.notes || ''}
                                      onChange={(e) =>
                                        handleUpdateSallaAccessEmail(store.id, accEmail.id, { notes: e.target.value })
                                      }
                                      placeholder="ملاحظات أو اسم الموظف المسؤول..."
                                      className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-[#1A1A1E] border border-slate-200 dark:border-slate-700 rounded-lg text-[11px]"
                                    />
                                  </div>

                                  <LifecycleRow
                                    lastChangedAt={accEmail.lastChangedAt}
                                    expiresAt={accEmail.expiresAt}
                                    onChangeExpiry={(val) =>
                                      handleUpdateSallaAccessEmail(store.id, accEmail.id, { expiresAt: val || null })
                                    }
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB: WORDPRESS */}
          {activeTab === 'wordpress' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <Globe className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                    <span>مواقع ووردبريس (WordPress)</span>
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    سجل رابط الموقع ولوحة التحكم وبيانات الدخول والقسم المسؤول.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleAddWordpressSite}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-sky-600 hover:bg-sky-700 text-white rounded-xl text-xs font-bold cursor-pointer shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>إضافة موقع</span>
                </button>
              </div>

              {wordpressSites.map((site, idx) => {
                if (site.isDeleted && !isAdmin) return null;
                const dept = site.department || getDefaultDepartmentForSection('wordpress');
                if (!canViewDept(dept)) {
                  return <RestrictedPlaceholder key={site.id || idx} department={dept} />;
                }
                return (
                  <div
                    key={site.id || idx}
                    className={`p-4 rounded-2xl space-y-3 border ${
                      site.isDeleted
                        ? 'bg-rose-50/40 dark:bg-rose-950/15 border-rose-300/60 opacity-75'
                        : 'bg-slate-50/80 dark:bg-[#1E1E22] border-sky-200/60 dark:border-sky-900/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-slate-200/60 dark:border-slate-800 pb-2.5 flex-wrap">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-slate-400 font-mono">#{idx + 1}</span>
                        <span className="font-bold text-xs text-sky-700 dark:text-sky-300" dir="ltr">
                          {site.siteUrl.trim() || 'موقع ووردبريس'}
                        </span>
                        {site.isDeleted && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-500/15 text-rose-600">محذوف</span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <select
                          value={dept}
                          onChange={(e) =>
                            handleUpdateWordpressSite(site.id, { department: e.target.value as CredentialDepartment })
                          }
                          className="text-[11px] font-bold px-2 py-1 bg-white dark:bg-[#141416] border border-slate-200 dark:border-slate-700 rounded-lg"
                        >
                          {CREDENTIAL_DEPARTMENTS.map((d) => (
                            <option key={d} value={d}>
                              {DEPARTMENT_LABELS[d]}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => handleSoftDeleteWordpress(site.id)}
                          className="p-1.5 text-slate-400 hover:text-rose-500 rounded-lg cursor-pointer"
                          title={site.isDeleted ? 'استعادة (Admin)' : 'حذف (Admin فقط)'}
                        >
                          {site.isDeleted ? <RotateCcw className="w-4 h-4 text-emerald-500" /> : <Trash2 className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">رابط الموقع</label>
                        <input
                          type="url"
                          dir="ltr"
                          value={site.siteUrl}
                          onChange={(e) => handleUpdateWordpressSite(site.id, { siteUrl: e.target.value })}
                          placeholder="https://example.com"
                          className="w-full px-3 py-2 bg-white dark:bg-[#141416] border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono text-left"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">رابط لوحة التحكم</label>
                        <input
                          type="url"
                          dir="ltr"
                          value={site.adminUrl || ''}
                          onChange={(e) => handleUpdateWordpressSite(site.id, { adminUrl: e.target.value })}
                          placeholder="https://example.com/wp-admin"
                          className="w-full px-3 py-2 bg-white dark:bg-[#141416] border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono text-left"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">اسم المستخدم أو الإيميل</label>
                        <input
                          type="text"
                          dir="ltr"
                          value={site.username}
                          onChange={(e) => handleUpdateWordpressSite(site.id, { username: e.target.value })}
                          placeholder="admin"
                          className="w-full px-3 py-2 bg-white dark:bg-[#141416] border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono text-left"
                        />
                      </div>
                      <div>
                        {renderPasswordControl({
                          fieldPath: `wordpress.${site.id}.password`,
                          storedValue: site.password,
                          label: 'كلمة المرور (Password)',
                          department: dept,
                          ringColor: 'focus:ring-sky-500',
                        })}
                      </div>
                      <div className="sm:col-span-2">
                        <input
                          type="text"
                          value={site.notes || ''}
                          onChange={(e) => handleUpdateWordpressSite(site.id, { notes: e.target.value })}
                          placeholder="ملاحظات..."
                          className="w-full px-3 py-2 bg-white dark:bg-[#141416] border border-slate-200 dark:border-slate-700 rounded-xl text-xs"
                        />
                      </div>
                      <LifecycleRow
                        lastChangedAt={site.lastChangedAt}
                        expiresAt={site.expiresAt}
                        onChangeExpiry={(val) => handleUpdateWordpressSite(site.id, { expiresAt: val || null })}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* TAB: SOCIAL — hidden from SEO and Media Buying employees */}
          {canSeeSocialCredentials && activeTab === 'social' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">حسابات منصات التواصل الاجتماعي</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    سجل حسابات السوشيال ميديا مع تحديد القسم المسؤول وتاريخ الانتهاء الاختياري.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleAddSocialAccount}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#593BFE] hover:bg-[#492de0] text-white rounded-xl text-xs font-bold cursor-pointer shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>إضافة حساب</span>
                </button>
              </div>

              {socialAccounts.map((acc, idx) => {
                if (acc.isDeleted && !isAdmin) return null;
                const dept = acc.department || getDefaultDepartmentForSection('social');
                if (!canViewDept(dept)) {
                  return <RestrictedPlaceholder key={acc.id || idx} department={dept} />;
                }
                return (
                  <div
                    key={acc.id || idx}
                    className={`p-4 rounded-2xl space-y-3 border ${
                      acc.isDeleted
                        ? 'bg-rose-50/40 dark:bg-rose-950/15 border-rose-300/60 opacity-75'
                        : 'bg-slate-50/80 dark:bg-[#1E1E22] border-slate-200/80 dark:border-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-slate-200/60 dark:border-slate-800 pb-2.5 flex-wrap">
                      <div className="flex items-center gap-2 flex-1 min-w-[180px]">
                        <span className="text-xs font-bold text-slate-400 font-mono">#{idx + 1}</span>
                        <select
                          value={acc.platform}
                          onChange={(e) => handleUpdateSocialAccount(acc.id, { platform: e.target.value })}
                          className="px-2.5 py-1.5 bg-white dark:bg-[#141416] border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold"
                        >
                          {SOCIAL_PLATFORMS.map((p) => (
                            <option key={p} value={p}>
                              {p}
                            </option>
                          ))}
                        </select>
                        {acc.isDeleted && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-500/15 text-rose-600">محذوف</span>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <select
                          value={dept}
                          onChange={(e) =>
                            handleUpdateSocialAccount(acc.id, { department: e.target.value as CredentialDepartment })
                          }
                          className="text-[11px] font-bold px-2 py-1 bg-white dark:bg-[#141416] border border-slate-200 dark:border-slate-700 rounded-lg"
                        >
                          {CREDENTIAL_DEPARTMENTS.map((d) => (
                            <option key={d} value={d}>
                              {DEPARTMENT_LABELS[d]}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => handleSoftDeleteSocial(acc.id)}
                          className="p-1.5 text-slate-400 hover:text-rose-500 rounded-lg cursor-pointer"
                          title={acc.isDeleted ? 'استعادة (Admin)' : 'حذف (Admin فقط)'}
                        >
                          {acc.isDeleted ? <RotateCcw className="w-4 h-4 text-emerald-500" /> : <Trash2 className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">اسم المستخدم</label>
                        <div className="relative flex items-center">
                          <input
                            type="text"
                            dir="ltr"
                            value={acc.username}
                            onChange={(e) => handleUpdateSocialAccount(acc.id, { username: e.target.value })}
                            placeholder="@handle"
                            className="w-full pl-9 pr-3 py-2 bg-white dark:bg-[#141416] border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono text-left"
                          />
                          <button
                            type="button"
                            onClick={() => copyPlainText(acc.username, 'اسم المستخدم', `soc-user-${acc.id}`)}
                            className="absolute left-1.5 p-1 text-slate-400 hover:text-[#593BFE] cursor-pointer"
                          >
                            {copiedKey === `soc-user-${acc.id}` ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </div>
                      <div>
                        {renderPasswordControl({
                          fieldPath: `social.${acc.id}.password`,
                          storedValue: acc.password,
                          label: 'كلمة المرور (Password)',
                          department: dept,
                        })}
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">رابط الحساب</label>
                        <input
                          type="url"
                          dir="ltr"
                          value={acc.url || ''}
                          onChange={(e) => handleUpdateSocialAccount(acc.id, { url: e.target.value })}
                          placeholder="https://instagram.com/..."
                          className="w-full px-3 py-2 bg-white dark:bg-[#141416] border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-left"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">ملاحظات الـ 2FA</label>
                        <input
                          type="text"
                          value={acc.notes || ''}
                          onChange={(e) => handleUpdateSocialAccount(acc.id, { notes: e.target.value })}
                          placeholder="ملاحظات..."
                          className="w-full px-3 py-2 bg-white dark:bg-[#141416] border border-slate-200 dark:border-slate-700 rounded-xl text-xs"
                        />
                      </div>
                      <LifecycleRow
                        lastChangedAt={acc.lastChangedAt}
                        expiresAt={acc.expiresAt}
                        onChangeExpiry={(val) => handleUpdateSocialAccount(acc.id, { expiresAt: val || null })}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* TAB: ADS */}
          {activeTab === 'ads' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">الحسابات الإعلانية وصلاحيات الوصول</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    سجل إيميلات وكلمات مرور الحسابات الإعلانية والقسم المسؤول.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleAddAdAccessAccount}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-bold cursor-pointer shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>إضافة حساب إعلاني</span>
                </button>
              </div>

              {adAccessAccounts.map((ad, idx) => {
                if (ad.isDeleted && !isAdmin) return null;
                const dept = ad.department || getDefaultDepartmentForSection('ads');
                if (!canViewDept(dept)) {
                  return <RestrictedPlaceholder key={ad.id || idx} department={dept} />;
                }
                return (
                  <div
                    key={ad.id || idx}
                    className={`p-4 rounded-2xl space-y-3 border ${
                      ad.isDeleted
                        ? 'bg-rose-50/40 dark:bg-rose-950/15 border-rose-300/60 opacity-75'
                        : 'bg-slate-50/80 dark:bg-[#1E1E22] border-slate-200/80 dark:border-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-slate-200/60 dark:border-slate-800 pb-2.5 flex-wrap">
                      <div className="flex items-center gap-2 flex-1 min-w-[180px]">
                        <span className="text-xs font-bold text-slate-400 font-mono">#{idx + 1}</span>
                        <select
                          value={ad.platform}
                          onChange={(e) => handleUpdateAdAccessAccount(ad.id, { platform: e.target.value })}
                          className="px-2.5 py-1.5 bg-white dark:bg-[#141416] border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold"
                        >
                          {AD_PLATFORMS.map((p) => (
                            <option key={p} value={p}>
                              {p}
                            </option>
                          ))}
                        </select>
                        {ad.isDeleted && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-500/15 text-rose-600">محذوف</span>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <select
                          value={dept}
                          onChange={(e) =>
                            handleUpdateAdAccessAccount(ad.id, { department: e.target.value as CredentialDepartment })
                          }
                          className="text-[11px] font-bold px-2 py-1 bg-white dark:bg-[#141416] border border-slate-200 dark:border-slate-700 rounded-lg"
                        >
                          {CREDENTIAL_DEPARTMENTS.map((d) => (
                            <option key={d} value={d}>
                              {DEPARTMENT_LABELS[d]}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => handleSoftDeleteAd(ad.id)}
                          className="p-1.5 text-slate-400 hover:text-rose-500 rounded-lg cursor-pointer"
                          title={ad.isDeleted ? 'استعادة (Admin)' : 'حذف (Admin فقط)'}
                        >
                          {ad.isDeleted ? <RotateCcw className="w-4 h-4 text-emerald-500" /> : <Trash2 className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">إيميل الوصول</label>
                        <div className="relative flex items-center">
                          <input
                            type="email"
                            dir="ltr"
                            value={ad.email}
                            onChange={(e) => handleUpdateAdAccessAccount(ad.id, { email: e.target.value })}
                            placeholder="agency.buyer@domain.com"
                            className="w-full pl-9 pr-3 py-2 bg-white dark:bg-[#141416] border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono text-left"
                          />
                          <button
                            type="button"
                            onClick={() => copyPlainText(ad.email, 'إيميل الأكسيس', `ad-email-${ad.id}`)}
                            className="absolute left-1.5 p-1 text-slate-400 hover:text-[#593BFE] cursor-pointer"
                          >
                            {copiedKey === `ad-email-${ad.id}` ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </div>
                      <div>
                        {renderPasswordControl({
                          fieldPath: `ads.${ad.id}.password`,
                          storedValue: ad.password,
                          label: 'كلمة المرور (Password)',
                          department: dept,
                        })}
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">مستوى الصلاحية</label>
                        <select
                          value={ad.roleOrAccessLevel || 'مسؤول كامل (Admin)'}
                          onChange={(e) => handleUpdateAdAccessAccount(ad.id, { roleOrAccessLevel: e.target.value })}
                          className="w-full px-2.5 py-2 bg-white dark:bg-[#141416] border border-slate-200 dark:border-slate-700 rounded-xl text-xs"
                        >
                          {ACCESS_ROLES.map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">معرّف الحساب الإعلاني</label>
                        <input
                          type="text"
                          dir="ltr"
                          value={ad.accountId || ''}
                          onChange={(e) => handleUpdateAdAccessAccount(ad.id, { accountId: e.target.value })}
                          placeholder="act_1234567890"
                          className="w-full px-3 py-2 bg-white dark:bg-[#141416] border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono text-left"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <input
                          type="text"
                          value={ad.notes || ''}
                          onChange={(e) => handleUpdateAdAccessAccount(ad.id, { notes: e.target.value })}
                          placeholder="ملاحظات..."
                          className="w-full px-3 py-2 bg-white dark:bg-[#141416] border border-slate-200 dark:border-slate-700 rounded-xl text-xs"
                        />
                      </div>
                      <LifecycleRow
                        lastChangedAt={ad.lastChangedAt}
                        expiresAt={ad.expiresAt}
                        onChangeExpiry={(val) => handleUpdateAdAccessAccount(ad.id, { expiresAt: val || null })}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* TAB: GMAIL */}
          {activeTab === 'gmail' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">إيميل الجيميل الخاص بالمشروع (Gmail)</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    سجل إيميل الجيميل وكلمة المرور المشفّرة والقسم المسؤول.
                  </p>
                </div>
                {canViewDept(gmailDepartment) && (
                  <div className="flex items-center gap-2">
                    <select
                      value={gmailDepartment}
                      onChange={(e) => setGmailDepartment(e.target.value as CredentialDepartment)}
                      className="text-[11px] font-bold px-2.5 py-1.5 bg-white dark:bg-[#141416] border border-slate-200 dark:border-slate-700 rounded-xl"
                    >
                      {CREDENTIAL_DEPARTMENTS.map((d) => (
                        <option key={d} value={d}>
                          {DEPARTMENT_LABELS[d]}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        if (!requireAdminForDelete()) return;
                        const label = gmailEmail.trim() || 'إيميل الجيميل';
                        const restoring = gmailIsDeleted;
                        setPendingCredConfirm({
                          title: restoring ? 'استعادة بيانات الجيميل' : 'حذف بيانات الجيميل (حذف ناعم)',
                          message: restoring
                            ? `هل تريد استعادة حساب الجيميل "${label}"؟ سيظهر مجدداً للقسم المسؤول عند حفظ التغييرات.`
                            : `هل أنت متأكد من حذف حساب الجيميل "${label}"؟ سيتم تعليمه كمحذوف (حذف ناعم) عند حفظ التغييرات.`,
                          confirmText: restoring ? 'استعادة الجيميل' : 'تأكيد الحذف',
                          variant: restoring ? 'success' : 'danger',
                          onConfirm: () => setGmailIsDeleted((prev) => !prev),
                        });
                      }}
                      className="p-1.5 text-slate-400 hover:text-rose-500 rounded-lg cursor-pointer"
                      title={gmailIsDeleted ? 'استعادة (Admin)' : 'حذف (Admin فقط)'}
                    >
                      {gmailIsDeleted ? <RotateCcw className="w-4 h-4 text-emerald-500" /> : <Trash2 className="w-4 h-4" />}
                    </button>
                  </div>
                )}
              </div>

              {!canViewDept(gmailDepartment) ? (
                <RestrictedPlaceholder department={gmailDepartment} />
              ) : (
                <div className="p-5 bg-slate-50/80 dark:bg-[#1E1E22] border border-slate-200/80 dark:border-slate-800 rounded-2xl space-y-4">
                  {gmailIsDeleted && (
                    <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-600 dark:text-rose-400 text-xs font-bold">
                      هذا الحساب معلم كمحذوف (حذف ناعم — مرئي لمدير النظام فقط).
                    </div>
                  )}
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">عنوان إيميل الجيميل</label>
                    <input
                      type="email"
                      dir="ltr"
                      value={gmailEmail}
                      onChange={(e) => setGmailEmail(e.target.value)}
                      placeholder="client.brand@gmail.com"
                      className="w-full px-3 py-2.5 bg-white dark:bg-[#141416] border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono text-left"
                    />
                  </div>

                  {renderPasswordControl({
                    fieldPath: 'gmail.password',
                    storedValue: gmailStoredPassword,
                    label: 'كلمة مرور الجيميل (Password)',
                    department: gmailDepartment,
                  })}

                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">الاسترداد (Recovery)</label>
                    <input
                      type="text"
                      dir="ltr"
                      value={gmailRecovery}
                      onChange={(e) => setGmailRecovery(e.target.value)}
                      placeholder="recovery@domain.com أو رقم الجوال"
                      className="w-full px-3 py-2.5 bg-white dark:bg-[#141416] border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-left font-mono"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2">
                    <LifecycleRow
                      lastChangedAt={gmailLastChangedAt}
                      expiresAt={gmailExpiresAt}
                      onChangeExpiry={(val) => setGmailExpiresAt(val || null)}
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB: NOTES */}
          {activeTab === 'notes' && (
            <div className="space-y-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">ملاحظات عامة وتعليمات الدخول والـ 2FA</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  لا تضع كلمات مرور نصية هنا؛ استخدم الحقول المخصصة المشفّرة أعلاه.
                </p>
              </div>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={6}
                placeholder="اكتب تعليمات التحقق بخطوتين أو أوقات توفر العميل..."
                className="w-full p-4 bg-slate-50/80 dark:bg-[#1E1E22] border border-slate-200 dark:border-slate-700 rounded-2xl text-xs leading-relaxed resize-none"
              />
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-[#202024]/60 flex items-center justify-between gap-3 flex-wrap">
          <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
            <span>يتم تشفير كلمات المرور على السيرفر بـ AES-256-GCM وتسجيل كل عملية في سجل التدقيق.</span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="button"
              onClick={handleSaveAll}
              disabled={isSaving}
              className="inline-flex items-center gap-2 px-5 py-2 bg-[#593BFE] hover:bg-[#492de0] text-white rounded-xl text-xs font-bold shadow-xs disabled:opacity-50 cursor-pointer"
            >
              {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              <span>{isSaving ? 'جاري التشفير والحفظ...' : 'حفظ وتشفير البيانات'}</span>
            </button>
          </div>
        </div>
      </div>

      <ConfirmationModal
        isOpen={!!pendingCredConfirm}
        onClose={() => setPendingCredConfirm(null)}
        onConfirm={() => pendingCredConfirm?.onConfirm()}
        title={pendingCredConfirm?.title || ''}
        message={pendingCredConfirm?.message || ''}
        confirmText={pendingCredConfirm?.confirmText || 'تأكيد'}
        cancelText="إلغاء"
        variant={pendingCredConfirm?.variant || 'danger'}
      />
    </div>
  );
};

export default ClientCredentialsModal;
