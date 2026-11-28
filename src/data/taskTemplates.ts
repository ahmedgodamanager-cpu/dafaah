import { TaskCategory, TaskItem, TaskPriority } from '../types';
import { addBusinessDays, formatDateToYYYYMMDD, getTodayStr, parseDate } from '../utils/dateUtils';

export type TaskTemplateId = 'media_social' | 'seo_package' | 'salla_setup' | 'full_package';

export interface TaskTemplateItem {
  key: string;
  title: string;
  department: TaskCategory;
  /** Working days offset from contract start date (0 = start day, 3 = +3 working days, etc.). */
  dayOffset: number;
  priority: TaskPriority;
  notes?: string;
}

export interface TaskTemplate {
  id: TaskTemplateId;
  nameAr: string;
  shortLabel: string;
  descriptionAr: string;
  recommendedContracts: string[];
  accentColor: 'indigo' | 'emerald' | 'amber' | 'violet';
  tasks: TaskTemplateItem[];
}

export const TASK_TEMPLATES: TaskTemplate[] = [
  {
    id: 'media_social',
    nameAr: 'باقة الميديا والسوشيال (حملات إعلانية + سوشيال)',
    shortLabel: 'ميديا + سوشيال',
    descriptionAr: 'قالب تشغيل قياسي لعملاء الحملات الإعلانية وإدارة حسابات السوشيال ميديا خلال الشهر الأول.',
    recommendedContracts: ['ميديا باينج وسوشيال', 'ميديا وسوشيال', 'إعلانات وسوشيال'],
    accentColor: 'indigo',
    tasks: [
      {
        key: 'ms_onboarding_brief',
        title: 'استلام البريف واستكمال صلاحيات الحسابات الإعلانية والسوشيال',
        department: 'account_management',
        dayOffset: 1,
        priority: 'high',
        notes: 'توثيق حسابات المنصات وصلاحيات مدير الأعمال في خزنة الحسابات.',
      },
      {
        key: 'ms_tracking_pixels',
        title: 'فحص وربط البكسل وتتبع التحويلات (Meta / TikTok / Snap)',
        department: 'media_buying',
        dayOffset: 2,
        priority: 'high',
        notes: 'التأكد من صحة أحداث الشراء وإضافة للسلة قبل إطلاق الحملات.',
      },
      {
        key: 'ms_content_calendar',
        title: 'إعداد خطة المحتوى الشهرية (Content Calendar) وإرسالها للاعتماد',
        department: 'social_media',
        dayOffset: 4,
        priority: 'high',
      },
      {
        key: 'ms_media_strategy',
        title: 'إعداد استراتيجية الحملات الإعلانية وتوزيع الميزانية',
        department: 'media_buying',
        dayOffset: 4,
        priority: 'high',
      },
      {
        key: 'ms_creatives_batch1',
        title: 'تسليم واعتماد الدفعة الأولى من التصاميم والريلز الإعلانية',
        department: 'social_media',
        dayOffset: 7,
        priority: 'medium',
      },
      {
        key: 'ms_launch_campaigns',
        title: 'إطلاق الحملات الإعلانية الأولى ومتابعة الأداء الأولي',
        department: 'media_buying',
        dayOffset: 8,
        priority: 'high',
      },
      {
        key: 'ms_midmonth_optimization',
        title: 'اجتماع مراجعة منتصف الشهر وتحسين الحملات والمحتوى',
        department: 'account_management',
        dayOffset: 15,
        priority: 'medium',
      },
      {
        key: 'ms_monthly_report',
        title: 'إعداد وتسليم التقرير الشهري الشامل للأداء (ميديا + سوشيال)',
        department: 'account_management',
        dayOffset: 22,
        priority: 'high',
      },
    ],
  },
  {
    id: 'seo_package',
    nameAr: 'باقة تحسين محركات البحث (SEO)',
    shortLabel: 'باقة SEO',
    descriptionAr: 'خطة SEO متكاملة تبدأ بالتدقيق التقني وبحث الكلمات المفتاحية حتى تقارير الترتيب الشهرية.',
    recommendedContracts: ['سيو فقط', 'SEO', 'تحسين محركات البحث'],
    accentColor: 'emerald',
    tasks: [
      {
        key: 'seo_access_setup',
        title: 'ربط وتفعيل Search Console و Google Analytics وصلاحيات الموقع',
        department: 'account_management',
        dayOffset: 1,
        priority: 'high',
      },
      {
        key: 'seo_technical_audit',
        title: 'إجراء التدقيق التقني الشامل للموقع (Technical SEO Audit)',
        department: 'seo',
        dayOffset: 4,
        priority: 'high',
        notes: 'فحص السرعة، الأرشفة، الروابط المعطلة، وملف robots/sitemap.',
      },
      {
        key: 'seo_keyword_research',
        title: 'بحث الكلمات المفتاحية المستهدفة وخريطة المحتوى (Keyword Map)',
        department: 'seo',
        dayOffset: 6,
        priority: 'high',
      },
      {
        key: 'seo_onpage_fixes',
        title: 'تنفيذ تحسينات On-Page (العناوين، الميتا، الصور، الروابط الداخلية)',
        department: 'seo',
        dayOffset: 10,
        priority: 'medium',
      },
      {
        key: 'seo_content_articles',
        title: 'كتابة ونشر المقالات المتوافقة مع محركات البحث (الدفعة الشهرية)',
        department: 'seo',
        dayOffset: 15,
        priority: 'medium',
      },
      {
        key: 'seo_backlinks_audit',
        title: 'بناء الروابط الخلفية (Off-Page) ومتابعة صحة الدومين',
        department: 'seo',
        dayOffset: 19,
        priority: 'low',
      },
      {
        key: 'seo_monthly_report',
        title: 'تقرير ترتيب الكلمات والزيارات العضوية الشهري',
        department: 'seo',
        dayOffset: 22,
        priority: 'high',
      },
    ],
  },
  {
    id: 'salla_setup',
    nameAr: 'باقة تأسيس وإطلاق متجر سلة (Salla Store Setup)',
    shortLabel: 'تأسيس سلة',
    descriptionAr: 'قالب تشغيل جاهز لإعداد متجر سلة بالكامل من التهيئة والربط حتى الإطلاق والتجربة النهائية.',
    recommendedContracts: ['تأسيس سلة', 'متجر سلة', 'Salla'],
    accentColor: 'amber',
    tasks: [
      {
        key: 'salla_store_credentials',
        title: 'استلام بيانات متجر سلة وتوزيع إيميلات الأكسيس حسب القسم',
        department: 'account_management',
        dayOffset: 1,
        priority: 'high',
      },
      {
        key: 'salla_theme_branding',
        title: 'تخصيص القالب والهوية البصرية والأقسام الرئيسية في متجر سلة',
        department: 'social_media',
        dayOffset: 4,
        priority: 'high',
      },
      {
        key: 'salla_payments_shipping',
        title: 'تفعيل بوابات الدفع الإلكتروني وشركات الشحن والربط الضريبي',
        department: 'account_management',
        dayOffset: 5,
        priority: 'high',
      },
      {
        key: 'salla_products_seo',
        title: 'رفع المنتجات وتحسين عناوين وأوصاف المنتجات لمحركات البحث',
        department: 'seo',
        dayOffset: 8,
        priority: 'medium',
      },
      {
        key: 'salla_pixels_analytics',
        title: 'ربط Google Analytics و Search Console وبكسلات الإعلانات بمتجر سلة',
        department: 'media_buying',
        dayOffset: 10,
        priority: 'high',
      },
      {
        key: 'salla_qa_checkout',
        title: 'اختبار تجربة الشراء والدفع والجوال (QA Checklist) واعتماد الإطلاق',
        department: 'account_management',
        dayOffset: 12,
        priority: 'high',
      },
      {
        key: 'salla_launch_campaign',
        title: 'إطلاق حملة افتتاح المتجر وتقرير الأداء الأولي بعد الإطلاق',
        department: 'media_buying',
        dayOffset: 15,
        priority: 'medium',
      },
    ],
  },
  {
    id: 'full_package',
    nameAr: 'الباقة المتكاملة (فل باكدج — 360°)',
    shortLabel: 'فل باكدج',
    descriptionAr: 'قالب متكامل يغطي إدارة الحساب، السوشيال ميديا، الميديا باينج، وتحسين محركات البحث SEO.',
    recommendedContracts: ['فل باكدج', 'باقة متكاملة', 'Full Package'],
    accentColor: 'violet',
    tasks: [
      {
        key: 'fp_kickoff',
        title: 'اجتماع الانطلاق واستكمال البريف وصلاحيات كافة القنوات والمتجر',
        department: 'account_management',
        dayOffset: 1,
        priority: 'high',
      },
      {
        key: 'fp_tracking_audit',
        title: 'تهيئة التتبع الشامل (Pixels + GA4 + Search Console)',
        department: 'media_buying',
        dayOffset: 3,
        priority: 'high',
      },
      {
        key: 'fp_seo_baseline',
        title: 'التدقيق التقني للموقع وخطة الكلمات المفتاحية',
        department: 'seo',
        dayOffset: 5,
        priority: 'high',
      },
      {
        key: 'fp_social_plan',
        title: 'اعتماد خطة السوشيال ميديا والجدول التحريري للشهر الأول',
        department: 'social_media',
        dayOffset: 5,
        priority: 'high',
      },
      {
        key: 'fp_media_launch',
        title: 'إطلاق الحملات الإعلانية الممولة ومراقبة تكلفة الاستحواذ',
        department: 'media_buying',
        dayOffset: 8,
        priority: 'high',
      },
      {
        key: 'fp_seo_execution',
        title: 'تنفيذ تحسينات On-Page ونشر محتوى SEO الشهري',
        department: 'seo',
        dayOffset: 13,
        priority: 'medium',
      },
      {
        key: 'fp_midmonth_sync',
        title: 'اجتماع منتصف الشهر لمواءمة النتائج بين الميديا والسيو والسوشيال',
        department: 'account_management',
        dayOffset: 15,
        priority: 'medium',
      },
      {
        key: 'fp_monthly_exec_report',
        title: 'تسليم التقرير التنفيذي الشهري وخطة الشهر القادم',
        department: 'account_management',
        dayOffset: 22,
        priority: 'high',
      },
    ],
  },
];

export function getTaskTemplateById(templateId: TaskTemplateId): TaskTemplate | undefined {
  return TASK_TEMPLATES.find((t) => t.id === templateId);
}

export interface GenerateTemplateTasksOptions {
  assignee?: string;
  createdBy?: string;
  /** Starting order/number offset when appending to an existing client's tasks. */
  existingTaskCount?: number;
  /** Optional ID prefix for deterministic testing. */
  idPrefix?: string;
}

/**
 * Pure, unit-testable generator: creates TaskItem[] from a standard package template
 * anchored to `contractStartDate` using business-day offsets (Fri/Sat excluded).
 */
export function generateTasksFromTemplate(
  templateId: TaskTemplateId,
  contractStartDate: string,
  options: GenerateTemplateTasksOptions = {}
): TaskItem[] {
  const template = getTaskTemplateById(templateId);
  if (!template) {
    throw new Error(`قالب المهام غير معروف: ${templateId}`);
  }

  const baseDateStr = contractStartDate && parseDate(contractStartDate) ? contractStartDate : getTodayStr();
  const baseDate = parseDate(baseDateStr) || new Date();
  const startIndex = options.existingTaskCount ?? 0;
  const idPrefix = options.idPrefix || `tpl_${template.id}_${Date.now()}`;

  return template.tasks.map((item, idx) => {
    const dueDateObj = addBusinessDays(baseDate, Math.max(0, item.dayOffset));
    const startOffset = Math.max(0, item.dayOffset - 2);
    const startDateObj = addBusinessDays(baseDate, startOffset);

    const task: TaskItem = {
      id: `${idPrefix}_${idx + 1}_${item.key}`,
      taskNumber: String(startIndex + idx + 1),
      title: item.title,
      category: item.department,
      startDate: formatDateToYYYYMMDD(startDateObj),
      dueDate: formatDateToYYYYMMDD(dueDateObj),
      completed: false,
      priority: item.priority,
      order: startIndex + idx + 1,
      monthIndex: 1,
    };

    if (item.notes) {
      task.notes = item.notes;
    }
    if (options.assignee && options.assignee.trim()) {
      task.assignedTo = options.assignee.trim();
    }
    if (options.createdBy) {
      task.createdBy = options.createdBy;
    }

    return task;
  });
}

export function getPriorityLabelAr(priority?: TaskPriority): string {
  switch (priority) {
    case 'high':
      return 'أولوية عالية';
    case 'medium':
      return 'أولوية متوسطة';
    case 'low':
      return 'أولوية منخفضة';
    default:
      return 'عادية';
  }
}
