/* ==========================================================================
   مِحبرة — app.js
   --------------------------------------------------------------------------
   1. الثوابت والتخزين
   2. الـ Gemini API
   3. قوالب المواد + الـ schema + الـ prompt
   4. الرسم على الورقة
   5. «خططي» — حفظ وفتح ومسح
   6. تصدير Word (docx حقيقي من غير مكتبات)
   7. الأحداث والإعدادات
   ========================================================================== */
(function () {
  'use strict';

  /* --------------------------------------------------- 1. الثوابت */
  var LS_KEY = 'mihbara.geminiKey';
  var LS_TAVILY = 'mihbara.tavilyKey';
  var LS_MODEL = 'mihbara.model';
  var LS_COVER = 'mihbara.cover';
  var LS_PLANS = 'mihbara.plans';
  var LS_FORM = 'mihbara.form';
  var DEFAULT_MODEL = 'gemini-4-hydrogen';
  var API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models/';
  var MAX_PLANS = 50;
  var LS_FOLLOW = 'mihbara.follow';

  var STAGES = [
    'التهيئة وإعداد الخطة',
    'جمع المادة العلمية',
    'التغذية الراجعة والتطبيق الميداني',
    'التحليل والنتائج والتوصيات',
    'المنتج النهائي',
    'العرض التقديمي'
  ];
  var TOOLS = [
    'تجربة عملية في المعمل',
    'موقع محاكاة',
    'استبيان',
    'تحليل بيانات',
    'ملاحظة',
    'مقابلة',
    'أداة أخرى'
  ];
  var STAGE_STATES = ['لم تبدأ', 'جارية', 'تمت'];

  // مفتاح واحد للبراندنج في الطباعة/الـPDF: true = كارت VoltHub والفوتر بيظهروا، false = بيختفوا (الشاشة زي ما هي).
  var VOLT_PRINT = true;

  var COVER_DEFAULTS = {
    student: 'عمرو طه',
    school: 'مدرسة كفر الحما الثانوية المشتركة',
    supervisor: 'مستر طارق عبد العزيز',
    year: '2026 / 2027',
    org: 'kafr',
    rank: 'student',
    edu: '',
    count: '1',
    student2: '',
    student3: '',
    student4: '',
    student5: ''
  };

  var ORGS = [
    { id: 'kafr', name: 'مدرسة كفر الحما الثانوية المشتركة', style: 'school' },
    { id: 'cairo', name: 'جامعة القاهرة', style: 'university' },
    { id: 'ain', name: 'جامعة عين شمس', style: 'university' },
    { id: 'azhar', name: 'جامعة الأزهر', style: 'azhar' },
    { id: 'alex', name: 'جامعة الإسكندرية', style: 'university' },
    { id: 'mansoura', name: 'جامعة المنصورة', style: 'university' },
    { id: 'tanta', name: 'جامعة طنطا', style: 'university' },
    { id: 'zagazig', name: 'جامعة الزقازيق', style: 'university' },
    { id: 'helwan', name: 'جامعة حلوان', style: 'university' },
    { id: 'assiut', name: 'جامعة أسيوط', style: 'university' },
    { id: 'auc', name: 'الجامعة الأمريكية بالقاهرة', style: 'university' },
    { id: 'custom', name: '', style: 'custom' }
  ];

  var RANKS = [
    { id: 'student', label: 'طالب', prefix: 'إعداد الطالب', plural: 'إعداد الطلاب', degree: '' },
    { id: 'master', label: 'باحث ماجستير', prefix: 'إعداد الباحث', plural: 'إعداد الباحثين', degree: 'رسالة مقدمة لنيل درجة الماجستير' },
    { id: 'phd', label: 'باحث دكتوراه', prefix: 'إعداد الباحث', plural: 'إعداد الباحثين', degree: 'رسالة مقدمة لنيل درجة الدكتوراه' },
    { id: 'doctor', label: 'دكتور', prefix: 'إعداد الدكتور', plural: 'إعداد الدكتور', degree: '' },
    { id: 'teacher', label: 'معلم', prefix: 'إعداد المعلم', plural: 'إعداد المعلمين', degree: '' }
  ];

  function orgById(id) {
    for (var i = 0; i < ORGS.length; i++) { if (ORGS[i].id === id) return ORGS[i]; }
    return ORGS[0];
  }
  function rankById(id) {
    for (var i = 0; i < RANKS.length; i++) { if (RANKS[i].id === id) return RANKS[i]; }
    return RANKS[0];
  }

  var SYSTEMS = {
    bac: {
      label: 'البكالوريا المصرية',
      doc: 'مشروع بحثي',
      known: true,
      rules: { wordsMin: 3000, wordsMax: 5000, pagesMin: 15, pagesMax: 16, wordsPerPage: 250 },
      structure: 'غلاف، فهرس، مقدمة، خمسة أبحاث فردية (كل بحث لطالب)، خاتمة، مراجع'
    },
    thanaweya: {
      label: 'الثانوية العامة',
      doc: 'بحث / تقرير مرجعي',
      known: false,
      rules: null,
      structure: 'غلاف، مقدمة، أقسام البحث، خاتمة، مراجع'
    },
    ig: {
      label: 'IGCSE / IG',
      doc: 'research report',
      known: false,
      rules: null,
      structure: 'cover page, introduction, body sections, conclusion, references'
    },
    uni: {
      label: 'جامعي / تخرج',
      doc: 'ورقة بحثية',
      known: false,
      rules: null,
      structure: 'غلاف، ملخص، مقدمة، إطار نظري، منهجية، نتائج، خاتمة وتوصيات، مراجع (APA)'
    },
    other: {
      label: 'نظام تاني',
      doc: 'بحث',
      known: false,
      rules: null,
      structure: 'غلاف، مقدمة، أقسام البحث، خاتمة، مراجع'
    }
  };

  function systemInfo() {
    var id = el.system ? el.system.value : 'bac';
    var sys = SYSTEMS[id] || SYSTEMS.bac;
    var out = { id: id, label: sys.label, doc: sys.doc, known: sys.known, structure: sys.structure, rules: sys.rules };
    if (id === 'other' && el.sysOther && el.sysOther.value.trim()) out.label = el.sysOther.value.trim();
    return out;
  }

  var TRACKS = {
    med: { label: 'مسار الطب وعلوم الحياة', subjects: ['physics', 'math'], advanced: 'أحياء متقدم + كيمياء متقدم' },
    eng: { label: 'مسار الهندسة وعلوم الحاسب', subjects: ['chemistry', 'programming'], advanced: 'رياضيات متقدم + فيزياء متقدم' },
    biz: { label: 'مسار الأعمال', subjects: ['accounting', 'business'], advanced: 'اقتصاد متقدم + رياضيات' },
    arts: { label: 'مسار الآداب والفنون', subjects: ['psychology', 'second_lang'], advanced: 'جغرافيا متقدم + إحصاء' }
  };
  var GENERAL_SUBJECTS = ['arabic', 'history', 'english'];

  var SUBJECTS = {
    programming: {
      label: 'برمجة وذكاء اصطناعي',
      scope: 'الأبحاث الخمسة تغطي: (١) أساسيات البرمجة ولغاتها، (٢) الذكاء الاصطناعي ومفاهيمه وتطبيقاته، (٣) التقنية في الحياة اليومية والتعليم والصحة، (٤) الأخلاقيات والخصوصية والمخاطر، (٥) مستقبل التقنية والمهارات المطلوبة. النقاط تكون تقنية عملية بأمثلة وأدوات حقيقية.'
    },
    arabic: {
      label: 'لغة عربية',
      scope: 'الأبحاث الخمسة تغطي: (١) النحو والإعراب، (٢) البلاغة والصورة الفنية، (٣) الشعر العربي وأغراضه، (٤) النثر والقصة والمقال، (٥) قضايا لغوية معاصرة (التعريب، اللهجات، اللغة في الإنترنت). النقاط تكون نصية بأمثلة من نصوص معروفة.'
    },
    english: {
      label: 'لغة إنجليزية',
      scope: 'الأبحاث الخمسة تغطي: (١) Grammar foundations، (٢) Vocabulary and word formation، (٣) Reading comprehension skills، (٤) Writing: paragraph and essay، (٥) Technology and language learning. اكتب عناوين الأبحاث بالإنجليزي، والنقاط بالعربي مع المصطلح الإنجليزي بين قوسين.'
    },
    history: {
      label: 'تاريخ',
      scope: 'الأبحاث الخمسة تغطي: (١) مصر القديمة وحضارتها، (٢) الحضارة الإسلامية في مصر، (٣) مصر الحديثة منذ محمد علي، (٤) الحركات الوطنية والثورات، (٥) التاريخ العالمي وأثره على مصر. النقاط تكون محاور وأسئلة للبحث، من غير اختراع تواريخ أو أرقام.'
    },
    physics: {
      label: 'الفيزياء',
      scope: 'الأبحاث الخمسة تغطي: (١) الحركة والقوى، (٢) الشغل والطاقة، (٣) الكهرباء والدوائر، (٤) الموجات والصوت والضوء، (٥) تطبيقات فيزيائية في الحياة والتقنية. النقاط تكون قوانين وتجارب وأمثلة محسوبة، من غير اختراع أرقام أو نتائج.'
    },
    math: {
      label: 'الرياضيات',
      scope: 'الأبحاث الخمسة تغطي: (١) الدوال والتمثيل البياني، (٢) النهايات والاتصال، (٣) التفاضل وتطبيقاته، (٤) التكامل وتطبيقاته، (٥) تطبيقات رياضية في العلوم والحياة. النقاط تكون بخطوات حل وأمثلة، من غير اختراع نتائج.'
    },
    chemistry: {
      label: 'الكيمياء',
      scope: 'الأبحاث الخمسة تغطي: (١) بنية الذرة والجدول الدوري، (٢) الروابط والتفاعلات، (٣) المحاليل والأحماض والقواعد، (٤) الكيمياء العضوية، (٥) الكيمياء في الصناعة والبيئة. النقاط تكون بتفاعلات وأمثلة عملية.'
    },
    accounting: {
      label: 'المحاسبة',
      scope: 'الأبحاث الخمسة تغطي: (١) أساسيات المحاسبة ودورة القيود، (٢) الميزانية وقائمة الدخل، (٣) تحليل القوائم المالية، (٤) محاسبة التكاليف، (٥) المحاسبة في المشروعات الصغيرة. النقاط تكون بخطوات عملية وأمثلة رقمية بسيطة من غير اختراع أرقام شركات حقيقية.'
    },
    business: {
      label: 'إدارة الأعمال',
      scope: 'الأبحاث الخمسة تغطي: (١) فكرة المشروع ودراسة السوق، (٢) التخطيط والهيكل التنظيمي، (٣) التسويق والمبيعات، (٤) التمويل والتكاليف، (٥) إدارة الفريق والمخاطر. النقاط تكون عملية بمثال مشروع صغير.'
    },
    psychology: {
      label: 'علم النفس',
      scope: 'الأبحاث الخمسة تغطي: (١) مقدمة في علم النفس ومدارسه، (٢) الإدراك والذاكرة والتعلم، (٣) الدافعية والانفعالات، (٤) الشخصية والسلوك الاجتماعي، (٥) الصحة النفسية والضغوط. النقاط تكون بمفاهيم وأمثلة من الحياة اليومية.'
    },
    second_lang: {
      label: 'اللغة الأجنبية الثانية',
      scope: 'الأبحاث الخمسة تغطي: (١) مهارات الاستماع والتحدث، (٢) القراءة والفهم، (٣) الكتابة والتعبير، (٤) القواعد الأساسية، (٥) الثقافة والحياة اليومية في البلد اللي بتدرس لغته. النقاط تكون بمهارات وأمثلة تدريبية.'
    },
    general: {
      label: 'بحث حر',
      scope: 'قسّم الموضوع على خمسة أبحاث فردية مترابطة، كل واحد يغطي جانب مختلف منه، بحيث مجموعهم يجاوب على السؤال الرئيسي.'
    }
  };

  var $ = function (id) { return document.getElementById(id); };

  var el = {
    topic: $('topic'), charCount: $('charCount'), form: $('planForm'), buildBtn: $('buildBtn'),
    system: $('system'), sysOther: $('sysOther'), sysOtherWrap: $('sysOtherWrap'), checkRulesWrap: $('checkRulesWrap'), checkRules: $('checkRules'),
    track: $('track'), trackWrap: $('trackWrap'),
    subject: $('subject'), grade: $('grade'), pages: $('pages'), lang: $('lang'),
    steps: $('steps'), sheet: $('sheet'), sheetTitle: $('sheetTitle'), sheetMeta: $('sheetMeta'),
    sheetBody: $('sheetBody'), sheetTools: $('sheetTools'), emptyState: $('emptyState'), btnDemo: $('btnDemo'),
    btnWord: $('btnWord'), btnPrint: $('btnPrint'), btnAgain: $('btnAgain'), btnReset: $('btnReset'),
    btnSettings: $('btnSettings'), keyDot: $('keyDot'),
    btnPlans: $('btnPlans'), plansCount: $('plansCount'), plansDrawer: $('plansDrawer'),
    plansScrim: $('plansScrim'), btnClosePlans: $('btnClosePlans'), plansList: $('plansList'), plansFoot: $('plansFoot'),
    modal: $('settingsModal'), geminiKey: $('geminiKey'), tavilyKey: $('tavilyKey'), model: $('model'),
    coverStudent: $('coverStudent'), coverSchool: $('coverSchool'), coverSupervisor: $('coverSupervisor'), coverYear: $('coverYear'),
    coverCount: $('coverCount'),
    coverStudent2: $('coverStudent2'), coverStudent3: $('coverStudent3'), coverStudent4: $('coverStudent4'), coverStudent5: $('coverStudent5'),
    coverOrg: $('coverOrg'), coverRank: $('coverRank'), coverEdu: $('coverEdu'), voltBlock: $('voltBlock'),
    tabForm: $('tabForm'), formPanel: $('formPanel'), formMeta: $('formMeta'), formSaveState: $('formSaveState'),
    fTitle: $('fTitle'), fSubject: $('fSubject'), fSupervisor: $('fSupervisor'), fTeamCount: $('fTeamCount'),
    fSchool: $('fSchool'), fEdu: $('fEdu'), fStart: $('fStart'), fDue: $('fDue'), fMainQ: $('fMainQ'),
    fReasons: $('fReasons'), fOutcomes: $('fOutcomes'), fSubQ: $('fSubQ'), fIndividual: $('fIndividual'),
    fTimeline: $('fTimeline'), fReviewNotes: $('fReviewNotes'), fReviewFixes: $('fReviewFixes'),
    btnFormReset: $('btnFormReset'), btnBundle: $('btnBundle'),
    btnSaveSettings: $('btnSaveSettings'), btnCloseSettings: $('btnCloseSettings'),
    btnClearGemini: $('btnClearGemini'), btnClearTavily: $('btnClearTavily'),
    saveState: $('saveState'), toast: $('toast')
  };

  var state = { busy: false, plan: null, topic: '', demo: false, sources: null, cover: null };

  var store = {
    get: function (k, d) { try { var v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } },
    del: function (k) { try { localStorage.removeItem(k); } catch (e) {} },
    json: function (k, d) {
      var raw = store.get(k, null);
      if (!raw) return d;
      try { return JSON.parse(raw); } catch (e) { return d; }
    }
  };

  function geminiKey() { return (store.get(LS_KEY, '') || '').trim(); }
  function tavilyKey() { return (store.get(LS_TAVILY, '') || '').trim(); }
  function modelId() { return store.get(LS_MODEL, '') || DEFAULT_MODEL; }

  function coverData() {
    var saved = store.json(LS_COVER, {}) || {};
    var out = {};
    Object.keys(COVER_DEFAULTS).forEach(function (k) {
      out[k] = (saved && typeof saved[k] === 'string') ? saved[k].trim() : (COVER_DEFAULTS[k] || '');
    });
    return out;
  }

  function syncKeyDot() { if (el.keyDot) el.keyDot.hidden = !geminiKey(); }

  /* --------------------------------------------------- 2. Gemini API */
  function AppError(userMessage, detail) {
    this.name = 'AppError';
    this.userMessage = userMessage;
    this.detail = detail || '';
  }

  function mapHttpError(status, data) {
    var msg = (data && data.error && data.error.message) || '';
    if (status === 400 && /API key not valid|API_KEY_INVALID/i.test(msg)) {
      return new AppError('مفتاح Gemini مش صحيح. افتح الإعدادات وراجع المفتاح.', msg);
    }
    if (status === 400 && /responseJsonSchema|responseSchema|Unknown name|Invalid JSON payload/i.test(msg)) {
      var e = new AppError('مشكلة في شكل الطلب. جرّب تاني.', msg);
      e.schemaIssue = true;
      return e;
    }
    if (status === 400 && /SAFETY|blocked/i.test(msg)) {
      return new AppError('الموضوع اترفض من فلتر المحتوى عند جوجل. جرّب صياغة تانية.', msg);
    }
    if (status === 403) return new AppError('المفتاح مش عنده صلاحية على الموديل ده. جرّب موديل تاني من الإعدادات.', msg);
    if (status === 404) return new AppError('الموديل مش متاح للمفتاح ده. اختار موديل تاني من الإعدادات.', msg);
    if (status === 429) return new AppError('خلصت الحصة المجانية دلوقتي. استنى دقيقة وجرّب تاني، أو جرّب الموديل الأسرع من الإعدادات.', msg);
    if (status >= 500) return new AppError('خدمة جوجل مشغولة دلوقتي. جرّب تاني بعد لحظة.', msg);
    if (status === 400) return new AppError('جوجل رفضت الطلب. جرّب تصيغ الموضوع بشكل تاني.', msg);
    return new AppError('حصل خطأ غير متوقع (' + status + '). جرّب تاني.', msg);
  }

  function postGemini(body, model) {
    var url = API_BASE + encodeURIComponent(model) + ':generateContent';
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': geminiKey() },
      body: JSON.stringify(body)
    }).then(function (res) {
      return res.text().then(function (txt) {
        var data = null;
        try { data = txt ? JSON.parse(txt) : null; } catch (e) { data = null; }
        if (!res.ok) throw mapHttpError(res.status, data);
        if (!data) throw new AppError('رد جوجل مش مفهوم. جرّب تاني.');
        return data;
      });
    }, function () {
      throw new AppError('المتصفح مقدر يوصل لجوجل. اتأكد من النت، ولو فيه مانع إعلانات جرّب تقفله.');
    });
  }

  function extractJson(data) {
    var cand = data && data.candidates && data.candidates[0];
    if (!cand) {
      var blocked = data && data.promptFeedback && data.promptFeedback.blockReason;
      throw new AppError(blocked ? 'الموضوع اترفض من فلتر المحتوى عند جوجل. جرّب صياغة تانية.' : 'جوجل رجّعت رد فاضي. جرّب تاني.');
    }
    if (cand.finishReason === 'MAX_TOKENS') throw new AppError('الرد اتقطع قبل ما يخلص. جرّب موديل أسرع من الإعدادات.');
    if (cand.finishReason === 'SAFETY') throw new AppError('الموضوع اترفض من فلتر المحتوى عند جوجل. جرّب صياغة تانية.');
    var parts = (cand.content && cand.content.parts) || [];
    var text = parts.filter(function (p) { return p && typeof p.text === 'string' && !p.thought; })
      .map(function (p) { return p.text; }).join('');
    if (!text) throw new AppError('مفيش نص في رد جوجل. جرّب تاني.');
    var cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '');
    var first = cleaned.indexOf('{'), last = cleaned.lastIndexOf('}');
    if (first > 0 || last < cleaned.length - 1) cleaned = cleaned.slice(first, last + 1);
    try { return JSON.parse(cleaned); } catch (e) { throw new AppError('الرد مش JSON سليم. جرّب تاني.'); }
  }

  /* ------------------------- 3. الـ schema والـ prompt ------------------------- */
  var SCHEMA = {
    type: 'object',
    properties: {
      title: { type: 'string', description: 'عنوان البحث بصيغة أكاديمية' },
      mainQuestion: { type: 'string', description: 'سؤال البحث الرئيسي' },
      scopeNote: { type: 'string', description: 'سطر يحدد حدود البحث' },
      introduction: { type: 'array', items: { type: 'string' }, description: '4 إلى 6 نقاط للمقدمة' },
      researches: {
        type: 'array',
        description: 'خمسة أبحاث فردية بالظبط',
        items: {
          type: 'object',
          properties: {
            title: { type: 'string', description: 'عنوان البحث الفردي' },
            question: { type: 'string', description: 'سؤال هذا البحث' },
            points: { type: 'array', items: { type: 'string' }, description: '4 إلى 5 نقاط' }
          },
          required: ['title', 'question', 'points']
        }
      },
      conclusion: { type: 'array', items: { type: 'string' }, description: '3 إلى 5 نقاط للخاتمة' },
      keywords: { type: 'array', items: { type: 'string' }, description: '2 إلى 4 مصطلحات قصيرة' },
      searchQueries: { type: 'array', items: { type: 'string' }, description: 'استعلامات بحث قصيرة' },
      timeline: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            period: { type: 'string', description: 'مثال: اليوم 1-2، الأسبوع الأول' },
            tasks: { type: 'array', items: { type: 'string' } }
          },
          required: ['period', 'tasks']
        }
      }
    },
    required: ['title', 'mainQuestion', 'introduction', 'researches', 'conclusion', 'timeline', 'searchQueries']
  };

  function upperTypes(node) {
    if (!node || typeof node !== 'object') return node;
    if (Array.isArray(node)) return node.map(upperTypes);
    var out = {};
    Object.keys(node).forEach(function (k) {
      var v = node[k];
      if (k === 'type' && typeof v === 'string') out[k] = v.toUpperCase();
      else out[k] = upperTypes(v);
    });
    return out;
  }

  function buildSystemPrompt() {
    return [
      'أنت «مِحبرة»، مساعد بحث أكاديمي مصري. وظيفتك تبني خطة بحث مدرسية جاهزة للتنفيذ، مش تكتب البحث نفسه.',
      'قواعد ثابتة:',
      '- عربية فصحى واضحة ومباشرة، من غير مقدمات ولا اعتذارات ولا خاتمة كلامية.',
      '- السؤال الرئيسي: سؤال واحد محدد قابل للبحث، مش عنوان.',
      '- researches: خمسة أبحاث فردية بالظبط (مش أقل ولا أكتر)، كل واحد لطالب مختلف، وكل واحد: عنوان + سؤال + 4 إلى 5 نقاط تغطي صفحتين كتابة.',
      '- introduction: من 4 إلى 6 نقاط تشرح إيه اللي البحث هيعمله وليه مهم.',
      '- conclusion: من 3 إلى 5 نقاط لخلاصة ونتائج وتوصيات.',
      '- timeline: من 4 إلى 6 مراحل بفترات واقعية (اليوم 1-2، الأسبوع الأول…) وتوزّع الأبحاث الخمسة على المراحل.',
      '- keywords: من 2 إلى 4 مصطلحات قصيرة (كلمتين لكل واحد بالكتير) تصلح كعناوين موسوعية.',
      '- searchQueries: من 4 إلى 6 استعلامات قصيرة (2 إلى 5 كلمات). لو الموضوع عربي اكتب أغلبها عربي.',
      '- متخترعش أرقام ولا إحصاءات ولا أسماء مصادر ولا تواريخ مش مؤكدة. الخطة أسئلة ومحاور، مش وقائع.',
      '- كل النصوص من غير Markdown ولا نجوم ولا شرطات في أول السطر.'
    ].join('\n');
  }

  function buildPrompt(topic, meta) {
    var subj = SUBJECTS[meta.subject] || SUBJECTS.general;
    var sys = SYSTEMS[meta.system] || SYSTEMS.bac;
    var rules = sys.rules;
    var pagesN = pageTarget();
    var sizeLine = rules
      ? 'المطلوب: ' + sys.doc + ' من ' + pagesN + ' صفحة، من ' +
        rules.wordsMin + ' إلى ' + rules.wordsMax + ' كلمة، مقسوم على خمسة أبحاث فردية متساوية في الطول.'
      : 'المطلوب: ' + sys.doc + ' حسب ضوابط المدرسة/الجامعة (عدد الصفحات والكلمات بيحدده نظامك)، مقسوم على خمسة أقسام بحث متوازنة.';
    var lines = [
      'الموضوع: ' + topic,
      'النظام التعليمي: ' + (meta.systemLabel || sys.label) + ' — نوع المستند: ' + sys.doc,
      meta.trackLabel ? ('المسار: ' + meta.trackLabel + ' (مواد التخصص المتقدمة: ' + meta.trackAdvanced + ') — اربط البحث بالمنهج ونواتج التعلم بتاعة المسار ده.') : '',
      'المادة: ' + subj.label,
      'الصف/السنة: ' + (meta.grade || 'الثاني الثانوي'),
      sizeLine,
      'هيكل البحث النهائي: ' + sys.structure + '.',
      '',
      'توزيع المادة على الأبحاث الخمسة: ' + subj.scope,
      'لغة البحث: ' + (meta.lang === 'en' ? 'الإنجليزية' : 'العربية')
    ];
    if (meta.lang === 'en') lines.push('Write every text field in English.');
    return lines.join('\n');
  }

  function normalizePlan(raw) {
    var p = raw || {};
    var arr = function (v) { return Array.isArray(v) ? v : []; };
    var strs = function (v) {
      return arr(v).map(function (x) { return typeof x === 'string' ? x : (x && x.text) || ''; })
        .map(function (x) { return x.trim(); }).filter(Boolean);
    };
    return {
      title: String(p.title || state.topic).trim(),
      mainQuestion: String(p.mainQuestion || '').trim(),
      scopeNote: String(p.scopeNote || '').trim(),
      introduction: strs(p.introduction),
      researches: arr(p.researches).map(function (r) {
        return {
          title: String((r && r.title) || '').trim(),
          question: String((r && r.question) || '').trim(),
          points: strs(r && r.points)
        };
      }).filter(function (r) { return r.title; }).slice(0, 5),
      conclusion: strs(p.conclusion),
      keywords: strs(p.keywords),
      searchQueries: strs(p.searchQueries),
      timeline: arr(p.timeline).map(function (t) {
        return { period: String((t && t.period) || '').trim(), tasks: strs(t && t.tasks) };
      }).filter(function (t) { return t.period || t.tasks.length; })
    };
  }

  function requestPlan(topic, meta) {
    var payload = {
      systemInstruction: { parts: [{ text: buildSystemPrompt() }] },
      contents: [{ role: 'user', parts: [{ text: buildPrompt(topic, meta) }] }],
      generationConfig: {
        responseMimeType: 'application/json',
        responseJsonSchema: SCHEMA,
        maxOutputTokens: 8192
      }
    };

    var attempts = [
      function () { return postGemini(payload, modelId()); },
      function () {
        var legacy = JSON.parse(JSON.stringify(payload));
        delete legacy.generationConfig.responseJsonSchema;
        legacy.generationConfig.responseSchema = upperTypes(SCHEMA);
        return postGemini(legacy, modelId());
      },
      function () {
        var plain = JSON.parse(JSON.stringify(payload));
        delete plain.generationConfig.responseJsonSchema;
        plain.contents[0].parts[0].text += '\n\nرجّع JSON بس بالحقول دي: title, mainQuestion, scopeNote, introduction[], researches[{title, question, points[]}], conclusion[], keywords[], searchQueries[], timeline[{period, tasks[]}].';
        return postGemini(plain, modelId());
      }
    ];

    return (async function () {
      var lastErr = null;
      for (var i = 0; i < attempts.length; i++) {
        try {
          var data = await attempts[i]();
          return normalizePlan(extractJson(data));
        } catch (err) {
          lastErr = err;
          if (!err || !err.schemaIssue) throw err;
        }
      }
      throw lastErr;
    })();
  }

  /* --------------------------------------------------- 4. الرسم */
  function reduceMotion() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, reduceMotion() ? 0 : ms); }); }
  function mk(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function clearBody() {
    el.sheetBody.innerHTML = '';
    if (el.voltBlock) el.voltBlock.hidden = true;
    if (el.tabForm) el.tabForm.hidden = true;
    if (el.formPanel) el.formPanel.hidden = true;
    if (el.tabPlan && el.tabCheck) showTab('plan');
  }

  function setTitle(text, opts) {
    el.sheetTitle.innerHTML = '';
    if (!text) { el.sheetTitle.appendChild(mk('span', 'title-ph', 'موضوع البحث')); return; }
    el.sheetTitle.appendChild(document.createTextNode(text));
    if (opts && opts.caret) el.sheetTitle.appendChild(mk('span', 'caret'));
  }

  function subjectLabel(key) { return (SUBJECTS[key] || SUBJECTS.general).label; }

  function setMeta(plan, extra) {
    el.sheetMeta.innerHTML = '';
    var bits = [];
    var sys = systemInfo();
    if (sys.label) bits.push(sys.label);
    var tr = trackInfo();
    if (tr) bits.push(tr.label);
    if (plan && plan.subjectKey) bits.push(subjectLabel(plan.subjectKey));
    if (plan && plan.grade) bits.push(plan.grade);
    if (plan && plan.pages) bits.push(plan.pages + ' صفحة');
    bits.forEach(function (b) { el.sheetMeta.appendChild(mk('span', null, b)); });
    if (plan && plan.demo) {
      var tag = mk('span', null, 'مثال للعرض');
      tag.style.color = 'var(--red)';
      el.sheetMeta.appendChild(tag);
    }
    if (extra) el.sheetMeta.appendChild(mk('span', null, extra));
  }

  function sectionNode(num, title, bodyNode, tagText) {
    var sec = mk('section', 'sec reveal');
    var head = mk('div', 'sec-head');
    head.appendChild(mk('span', 'sec-num', pad2(num)));
    head.appendChild(mk('h3', null, title));
    if (tagText) head.appendChild(mk('span', 'sec-tag', tagText));
    sec.appendChild(head);
    if (bodyNode) sec.appendChild(bodyNode);
    return sec;
  }

  function mainQuestionNode(plan) {
    var wrap = document.createElement('div');
    wrap.appendChild(mk('p', 'main-q', plan.mainQuestion || '—'));
    if (plan.scopeNote) wrap.appendChild(mk('p', 'scope-note', plan.scopeNote));
    return wrap;
  }

  var ORDINALS = ['الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس'];

  function indexNode(plan) {
    var box = mk('div', 'index-list');
    var rows = [{ n: '١', t: 'المقدمة' }];
    plan.researches.forEach(function (r, i) {
      rows.push({ n: String(i + 2), t: 'البحث ' + (ORDINALS[i] || (i + 1)) + ': ' + r.title });
    });
    rows.push({ n: String(rows.length + 1), t: 'الخاتمة' });
    rows.push({ n: String(rows.length + 1), t: 'المراجع' });
    rows.forEach(function (r, i) {
      var row = mk('div', 'index-row');
      row.appendChild(mk('b', null, pad2(i + 1)));
      row.appendChild(mk('span', null, r.t));
      row.appendChild(mk('i', null, '—'));
      box.appendChild(row);
    });
    return box;
  }

  function researchesNode(plan) {
    var box = mk('div', 'res-list');
    plan.researches.forEach(function (r, i) {
      var block = mk('div', 'res-block');
      var head = mk('div', 'res-head');
      head.appendChild(mk('span', 'res-num', 'البحث ' + (ORDINALS[i] || (i + 1))));
      head.appendChild(mk('span', 'res-title', r.title));
      block.appendChild(head);
      if (r.question) block.appendChild(mk('p', 'res-q', r.question));
      if (r.points.length) {
        var ul = mk('ul', 'res-points');
        r.points.forEach(function (p) { ul.appendChild(mk('li', null, p)); });
        block.appendChild(ul);
      }
      box.appendChild(block);
    });
    return box;
  }

  function introConclusionNode(plan) {
    var wrap = mk('div', 'two-col');
    var a = mk('div');
    a.appendChild(mk('p', 'mini-head', 'المقدمة'));
    var ul1 = mk('ul', 'mini-list');
    plan.introduction.forEach(function (x) { ul1.appendChild(mk('li', null, x)); });
    a.appendChild(ul1);
    var b = mk('div');
    b.appendChild(mk('p', 'mini-head', 'الخاتمة'));
    var ul2 = mk('ul', 'mini-list');
    plan.conclusion.forEach(function (x) { ul2.appendChild(mk('li', null, x)); });
    b.appendChild(ul2);
    wrap.appendChild(a); wrap.appendChild(b);
    return wrap;
  }

  function timelineNode(plan) {
    var ol = mk('ol', 'timeline');
    plan.timeline.forEach(function (t) {
      var li = mk('li', 'tl-item');
      li.appendChild(mk('span', 'tl-period', t.period));
      if (t.tasks.length) {
        var ul = mk('ul', 'tl-tasks');
        t.tasks.forEach(function (x) { ul.appendChild(mk('li', null, x)); });
        li.appendChild(ul);
      }
      ol.appendChild(li);
    });
    return ol;
  }

  var KIND_LABEL = { web: 'موقع', wiki: 'موسوعة', paper: 'ورقة بحثية' };

  function sourceRow(item, i) {
    var row = mk('div', 'src');
    row.appendChild(mk('span', 'src-idx', pad2(i + 1)));
    var a = mk('a', 'src-title', item.title || item.url);
    a.href = item.url; a.target = '_blank'; a.rel = 'noopener noreferrer';
    row.appendChild(a);
    var meta = mk('div', 'src-meta');
    if (item.site || item.domain) meta.appendChild(mk('span', 'src-domain', item.site || item.domain));
    if (item.year) meta.appendChild(mk('span', 'src-kind', item.year));
    if (KIND_LABEL[item.kind]) meta.appendChild(mk('span', 'src-kind', KIND_LABEL[item.kind]));
    if (item.meta) meta.appendChild(mk('span', null, item.meta));
    row.appendChild(meta);
    if (item.snippet) row.appendChild(mk('p', 'src-snippet', item.snippet));
    row.appendChild(mk('span', 'src-url', item.url));
    return row;
  }

  function srcStateNode(kind, text) {
    var box = mk('div', 'src-state' + (kind ? ' ' + kind : ''));
    box.appendChild(mk('span', 'dot'));
    box.appendChild(mk('span', null, text));
    return box;
  }

  function renderSources(container, result) {
    container.innerHTML = '';
    if (!result || !result.items || !result.items.length) {
      container.appendChild(srcStateNode('warn', (result && result.note) || 'مفيش مصادر للموضوع ده.'));
      return;
    }
    if (result.note) container.appendChild(srcStateNode('warn', result.note));
    var list = mk('div', 'src-list');
    result.items.forEach(function (it, i) { list.appendChild(sourceRow(it, i)); });
    container.appendChild(list);
  }

  function resetSteps() {
    Array.prototype.forEach.call(el.steps.querySelectorAll('li'), function (li) { li.classList.remove('active', 'done'); });
  }
  function setStep(name, cls) {
    var li = el.steps.querySelector('li[data-step="' + name + '"]');
    if (!li) return;
    li.classList.remove('active', 'done');
    if (cls) li.classList.add(cls);
  }
  function on(node) { void node.offsetWidth; node.classList.add('on'); }

  function showSkeleton() {
    clearBody();
    var sk = mk('div', 'skeleton');
    for (var i = 0; i < 4; i++) sk.appendChild(mk('i'));
    el.sheetBody.appendChild(sk);
  }

  async function paint(plan, opts) {
    opts = opts || {};
    clearBody();
    setTitle(plan.title || state.topic);
    setMeta(plan);
    el.sheetTools.hidden = true;

    var sourcesBox = mk('div');
    var preloaded = opts.sources || null;
    if (preloaded) renderSources(sourcesBox, preloaded);
    else sourcesBox.appendChild(srcStateNode('busy', 'بيدوّر على مصادر حقيقية…'));

    var secQ = sectionNode(1, 'السؤال الرئيسي', mainQuestionNode(plan));
    var secIdx = sectionNode(2, 'فهرس البحث', indexNode(plan), (plan.pages || pageTarget()) + ' صفحة');
    var secRes = sectionNode(3, 'الأبحاث الخمسة', researchesNode(plan), plan.researches.length + ' أبحاث');
    var secIntro = sectionNode(4, 'المقدمة والخاتمة', introConclusionNode(plan));
    var secSrc = sectionNode(5, 'المصادر', sourcesBox);
    var secTime = sectionNode(6, 'الخريطة الزمنية', timelineNode(plan), plan.timeline.length + ' مراحل');

    [secQ, secIdx, secRes, secIntro, secSrc, secTime].forEach(function (s) { el.sheetBody.appendChild(s); });

    setStep('read', 'done');
    setStep('question', 'active');
    await wait(150);
    on(secQ);
    setStep('question', 'done');
    setStep('subs', 'active');

    await wait(380);
    on(secIdx);
    await wait(300);
    on(secRes);
    setStep('subs', 'done');
    setStep('struct', 'active');

    var sourcesPromise;
    if (preloaded) {
      sourcesPromise = Promise.resolve(preloaded);
      setStep('sources', 'done');
    } else {
      sourcesPromise = window.MihbaraSources
        ? window.MihbaraSources.getSources(state.topic, plan)
        : Promise.resolve({ status: 'error', items: [], note: 'طبقة المصادر مش محمّلة.' });
      on(secSrc);
      setStep('sources', 'active');
    }

    var sourcesSettled = sourcesPromise.then(function (res) {
      if (!preloaded) {
        renderSources(sourcesBox, res);
        setStep('sources', 'done');
      }
      state.sources = res;
      return res;
    }).catch(function () {
      if (!preloaded) renderSources(sourcesBox, { status: 'error', note: 'حصلت مشكلة وأنا بجيب المصادر. الخطة زي ما هي.' });
      setStep('sources', 'done');
      return null;
    });

    await wait(420);
    on(secIntro);
    setStep('struct', 'done');
    setStep('time', 'active');

    await wait(360);
    on(secTime);
    setStep('time', 'done');

    await sourcesSettled;
    if (el.voltBlock) el.voltBlock.hidden = false;
    el.sheetTools.hidden = false;
    if (el.tabForm) el.tabForm.hidden = false;
    renderFollow(false);
  }

  function showError(message) {
    clearBody();
    var box = mk('div', 'src-state err');
    box.appendChild(mk('span', 'dot'));
    box.appendChild(mk('span', null, message));
    el.sheetBody.appendChild(box);
    var retry = mk('button', 'link-btn', 'جرّب تاني');
    retry.type = 'button';
    retry.style.marginTop = '14px';
    retry.addEventListener('click', function () { el.form.dispatchEvent(new Event('submit', { cancelable: true })); });
    el.sheetBody.appendChild(retry);
    el.sheetTools.hidden = true;
  }

  /* --------------------------------------------------- 5. «خططي» */
  function loadPlans() {
    var list = store.json(LS_PLANS, []);
    return Array.isArray(list) ? list : [];
  }

  function renderPlansCount() {
    var n = loadPlans().length;
    el.plansCount.textContent = String(n);
    el.plansCount.hidden = !n;
  }

  function savePlan(plan) {
    if (!plan || !plan.researches || !plan.researches.length) return null;
    var entry = {
      id: 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      ts: plan.ts || Date.now(),
      topic: state.topic,
      subjectKey: plan.subjectKey,
      trackKey: (trackInfo() || {}).id || '',
      grade: plan.grade || '',
      pages: plan.pages || '',
      lang: el.lang.value,
      plan: plan,
      sources: state.sources || null,
      cover: coverData()
    };
    var list = loadPlans();
    list.unshift(entry);
    list = list.slice(0, MAX_PLANS);
    if (!store.set(LS_PLANS, JSON.stringify(list))) {
      toast('مساحة المتصفح مليانة — امسح خطة قديمة من «خططي».', true);
      return null;
    }
    renderPlansCount();
    return entry;
  }

  function deletePlan(id) {
    var list = loadPlans().filter(function (p) { return p.id !== id; });
    store.set(LS_PLANS, JSON.stringify(list));
    renderPlansCount();
    renderPlansList();
  }

  function fmtDate(ts) {
    try {
      return new Date(ts).toLocaleDateString('ar-EG', { day: 'numeric', month: 'long', year: 'numeric' });
    } catch (e) { return ''; }
  }

  function renderPlansList() {
    var list = loadPlans();
    el.plansList.innerHTML = '';
    if (!list.length) {
      var empty = mk('div', 'drawer-empty');
      empty.appendChild(mk('b', null, 'لسه مفيش خطط محفوظة'));
      empty.appendChild(document.createTextNode('أول خطة تتبني هتتحفظ هنا لوحدها، وتقدر تفتحها تاني في أي وقت.'));
      el.plansList.appendChild(empty);
      el.plansFoot.textContent = '';
      return;
    }
    list.forEach(function (item) {
      var row = mk('div', 'plan-item');
      var main = mk('div', 'plan-main');
      main.appendChild(mk('h4', null, (item.plan && item.plan.title) || item.topic || 'خطة'));
      var meta = mk('div', 'plan-meta');
      meta.appendChild(mk('b', null, subjectLabel(item.subjectKey)));
      meta.appendChild(mk('span', null, fmtDate(item.ts)));
      var srcCount = item.sources && item.sources.items ? item.sources.items.length : 0;
      if (srcCount) meta.appendChild(mk('span', null, srcCount + ' مصدر'));
      main.appendChild(meta);
      row.appendChild(main);

      var actions = mk('div', 'plan-actions');
      var openBtn = mk('button', null, 'افتح');
      openBtn.type = 'button';
      openBtn.addEventListener('click', function () { openPlan(item.id); });
      var delBtn = mk('button', 'danger', 'امسح');
      delBtn.type = 'button';
      delBtn.addEventListener('click', function () {
        deletePlan(item.id);
        toast('الخطة اتمسحت من «خططي».');
      });
      actions.appendChild(openBtn);
      actions.appendChild(delBtn);
      row.appendChild(actions);
      el.plansList.appendChild(row);
    });
    el.plansFoot.textContent = list.length + ' خطة محفوظة على الجهاز ده';
  }

  async function openPlan(id) {
    var item = loadPlans().filter(function (p) { return p.id === id; })[0];
    if (!item) return;
    closePlans();
    state.topic = item.topic;
    state.sources = item.sources;
    el.topic.value = item.topic;
    el.charCount.textContent = item.topic.length + ' / 300';
    if (item.trackKey && TRACKS[item.trackKey] && el.track) { el.track.value = item.trackKey; syncTrackField(); }
    if (item.subjectKey) el.subject.value = item.subjectKey;
    el.grade.value = item.grade || '';
    if (item.pages) el.pages.value = item.pages;
    if (item.lang) el.lang.value = item.lang;
    var plan = item.plan;
    plan.subjectKey = item.subjectKey;
    plan.grade = item.grade;
    plan.pages = item.pages;
    plan.ts = item.ts;
    state.plan = plan;
    state.currentId = item.id;
    el.steps.classList.add('on');
    resetSteps();
    await paint(plan, { sources: item.sources });
    if (plan.qa && plan.qa.length) renderQA(plan.qa);
    window.scrollTo({ top: 0, behavior: reduceMotion() ? 'auto' : 'smooth' });
  }

  function openPlans() {
    renderPlansList();
    el.plansDrawer.hidden = false;
  }
  function closePlans() { el.plansDrawer.hidden = true; }

  /* ---------------------------------------------- 6. تصدير Word (docx) */
  var CRC_TABLE = (function () {
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  })();

  function crc32(u8) {
    var c = 0xFFFFFFFF;
    for (var i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  // ZIP من غير ضغط (store) — كفاية لملف docx
  function zipStore(files) {
    var enc = new TextEncoder();
    var chunks = [], central = [], offset = 0;
    var now = new Date();
    var dosTime = ((now.getHours() << 11) | (now.getMinutes() << 5) | Math.floor(now.getSeconds() / 2)) & 0xFFFF;
    var dosDate = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xFFFF;

    files.forEach(function (f) {
      var nameBytes = enc.encode(f.name);
      var data = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
      var crc = crc32(data);

      var lh = new Uint8Array(30 + nameBytes.length);
      var dv = new DataView(lh.buffer);
      dv.setUint32(0, 0x04034b50, true);
      dv.setUint16(4, 20, true);
      dv.setUint16(6, 0x0800, true);
      dv.setUint16(8, 0, true);
      dv.setUint16(10, dosTime, true);
      dv.setUint16(12, dosDate, true);
      dv.setUint32(14, crc, true);
      dv.setUint32(18, data.length, true);
      dv.setUint32(22, data.length, true);
      dv.setUint16(26, nameBytes.length, true);
      dv.setUint16(28, 0, true);
      lh.set(nameBytes, 30);

      chunks.push(lh, data);

      var cd = new Uint8Array(46 + nameBytes.length);
      var cv = new DataView(cd.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, dosTime, true);
      cv.setUint16(14, dosDate, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, data.length, true);
      cv.setUint32(24, data.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      cd.set(nameBytes, 46);
      central.push(cd);

      offset += lh.length + data.length;
    });

    var centralSize = central.reduce(function (a, b) { return a + b.length; }, 0);
    var eocd = new Uint8Array(22);
    var ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);

    return new Blob(chunks.concat(central, [eocd]), {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    });
  }

  function escXml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
  }

  var NS_W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  var NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

  function arNum(n) {
    return String(n).replace(/[0-9]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'[+d]; });
  }

  function authorNames(cover) {
    return [cover.student, cover.student2, cover.student3, cover.student4, cover.student5]
      .map(function (n) { return (n || '').trim(); })
      .filter(function (n) { return !!n; })
      .join('، ');
  }

  function buildDocumentXml(model) {
    var plan = model.plan, cover = model.cover;
    var links = [], linkN = 0;

    function rel(url) {
      linkN++;
      var id = 'rIdL' + linkN;
      links.push({ id: id, url: url });
      return id;
    }

    function rpr(o) {
      o = o || {};
      var sz = o.size || 28;
      var out = '<w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/>';
      if (o.bold) out += '<w:b/><w:bCs/>';
      if (o.italic) out += '<w:i/>';
      if (o.color) out += '<w:color w:val="' + o.color + '"/>';
      if (o.underline) out += '<w:u w:val="single"/>';
      out += '<w:sz w:val="' + sz + '"/><w:szCs w:val="' + sz + '"/>';
      out += '<w:rtl/></w:rPr>';
      return out;
    }

    function para(text, o) {
      o = o || {};
      var p = '<w:p><w:pPr>';
      if (o.keepNext) p += '<w:keepNext/>';
      if (o.pageBreakBefore) p += '<w:pageBreakBefore/>';
      if (o.box) {
        p += '<w:pBdr>' +
          '<w:top w:val="single" w:sz="6" w:space="10" w:color="1A1815"/>' +
          '<w:left w:val="single" w:sz="6" w:space="10" w:color="1A1815"/>' +
          '<w:bottom w:val="single" w:sz="6" w:space="10" w:color="1A1815"/>' +
          '<w:right w:val="single" w:sz="6" w:space="10" w:color="1A1815"/></w:pBdr>';
      } else if (o.rule) {
        p += '<w:pBdr><w:bottom w:val="single" w:sz="8" w:space="6" w:color="8A7F6B"/></w:pBdr>';
      }
      if (!o.ltr) p += '<w:bidi/>';
      p += '<w:spacing w:before="' + (o.before || 0) + '" w:after="' + (o.after == null ? 120 : o.after) +
        '" w:line="' + (o.line || 360) + '" w:lineRule="auto"/>';
      p += '<w:jc w:val="' + (o.align || (o.ltr ? 'left' : 'both')) + '"/>';
      p += '</w:pPr>';
      if (text) p += '<w:r>' + rpr(o) + '<w:t xml:space="preserve">' + escXml(text) + '</w:t></w:r>';
      return p + '</w:p>';
    }

    function linkPara(text, url, o) {
      o = o || {};
      var id = rel(url);
      var pPr = '<w:pPr><w:bidi/><w:spacing w:before="0" w:after="' + (o.after == null ? 40 : o.after) +
        '" w:line="300" w:lineRule="auto"/><w:jc w:val="' + (o.align || 'both') + '"/></w:pPr>';
      return '<w:p>' + pPr + '<w:hyperlink r:id="' + id + '"><w:r>' +
        rpr({ size: o.size || 24, color: '0563C1', underline: true }) +
        '<w:t xml:space="preserve">' + escXml(text) + '</w:t></w:r></w:hyperlink></w:p>';
    }

    var body = '';
    var subjLabel = subjectLabel(plan.subjectKey);

    /* ---- ملف فردي لطالب واحد ---- */
    if (model.solo) {
      var st = model.solo.student, si = model.solo.index;
      var fm = model.form || {};
      body += para('خطة عمل الطالب', { size: 34, bold: true, align: 'center', after: 60 });
      body += para((st.name || ('الطالب ' + arNum(si + 1))) + ' — ' + (fm.title || plan.title || ''),
        { size: 26, bold: true, align: 'center', after: 240, color: '6B6459' });
      var soloRows = [
        ['الطالب', st.name || ('الطالب ' + arNum(si + 1))],
        ['المجموعة', st.group],
        ['المدرسة', fm.school || cover.school],
        ['الصف / السنة', plan.grade],
        ['المادة', fm.subject || subjLabel],
        ['المشرف / المعلم', fm.supervisor || cover.supervisor],
        ['السؤال الرئيسي', st.mainQ || plan.mainQuestion],
        ['السؤال الفرعي المسؤول عنه', st.subQ],
        ['أدوات جمع البيانات', (st.tools && st.tools.length) ? st.tools.join(' · ') : ''],
        ['مبررات اختيار الأدوات', st.why],
        ['العينة أو الفترة الزمنية', st.sample],
        ['المصادر الأولية المقترحة', st.sources],
        ['التحديات المحتملة وطريقة التغلب عليها', st.challenges]
      ];
      var soloTbl = '<w:tbl><w:tblPr><w:bidiVisual/><w:tblW w:w="5000" w:type="pct"/>' +
        '<w:tblBorders>' +
        '<w:top w:val="single" w:sz="4" w:space="0" w:color="9A9287"/>' +
        '<w:left w:val="single" w:sz="4" w:space="0" w:color="9A9287"/>' +
        '<w:bottom w:val="single" w:sz="4" w:space="0" w:color="9A9287"/>' +
        '<w:right w:val="single" w:sz="4" w:space="0" w:color="9A9287"/>' +
        '<w:insideH w:val="single" w:sz="4" w:space="0" w:color="9A9287"/>' +
        '<w:insideV w:val="single" w:sz="4" w:space="0" w:color="9A9287"/>' +
        '</w:tblBorders><w:tblLayout w:type="fixed"/></w:tblPr>' +
        '<w:tblGrid><w:gridCol w:w="2721"/><w:gridCol w:w="6349"/></w:tblGrid>';
      soloRows.forEach(function (r) {
        soloTbl += '<w:tr>' +
          '<w:tc><w:tcPr><w:tcW w:w="1500" w:type="pct"/><w:shd w:val="clear" w:color="auto" w:fill="F2ECDE"/></w:tcPr>' +
          para(r[0], { size: 22, bold: true, after: 0, line: 280 }) + '</w:tc>' +
          '<w:tc><w:tcPr><w:tcW w:w="3500" w:type="pct"/></w:tcPr>' +
          para(r[1] || '—', { size: 22, after: 0, line: 280 }) + '</w:tc>' +
          '</w:tr>';
      });
      soloTbl += '</w:tbl>';
      body += soloTbl + para('', { after: 160 });
      var soloSect = '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/>' +
        '<w:pgMar w:top="1418" w:right="1418" w:bottom="1418" w:left="1418" w:header="708" w:footer="708" w:gutter="0"/>' +
        '<w:bidi/><w:docGrid w:linePitch="360"/></w:sectPr>';
      return {
        doc: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<w:document xmlns:w="' + NS_W + '" xmlns:r="' + NS_R + '"><w:body>' + body + soloSect + '</w:body></w:document>',
        links: []
      };
    }


    /* ---- الغلاف: شكل حسب المؤسسة واللقب ---- */
    var org = orgById(cover.org), rank = rankById(cover.rank);
    var inst = cover.school || org.name || '';
    var gradeLabel = rank.id === 'student' ? 'الصف / السنة' : 'الفرقة / السنة';

    var names = [cover.student, cover.student2, cover.student3, cover.student4, cover.student5]
      .map(function (n) { return (n || '').trim(); })
      .filter(function (n) { return !!n; });
    var count = parseInt(cover.count, 10);
    if (!count || count < 1) count = names.length || 1;

    function namesBlock(after) {
      if (names.length === 1) {
        return para(rank.prefix + ': ' + names[0], { size: 30, bold: true, align: 'center', after: after, line: 300 });
      }
      if (names.length > 1) {
        var out = para(rank.plural + ':', { size: 29, bold: true, align: 'center', after: 40, line: 300 });
        names.forEach(function (n, i) {
          out += para(arNum(i + 1) + '. ' + n, { size: 28, bold: true, align: 'center', after: i === names.length - 1 ? after : 30, line: 300 });
        });
        return out;
      }
      return para('عدد الطلاب: ' + arNum(count), { size: 30, bold: true, align: 'center', after: after, line: 300 });
    }

    if (org.style === 'school') {
      body += para('وزارة التربية والتعليم', { size: 22, align: 'center', after: 40, color: '6B6459', line: 280 });
      if (cover.edu) body += para('الإدارة التعليمية: ' + cover.edu, { size: 24, align: 'center', after: 40, color: '33302B', line: 280 });
      body += para(inst, { size: 38, bold: true, align: 'center', after: 40, line: 300 });
      body += para('', { after: 620 });
      body += para('بحث بعنوان', { size: 22, align: 'center', after: 120, color: '6B6459', line: 280 });
      body += para(plan.title, { size: 52, bold: true, align: 'center', after: 620, line: 340 });
      body += namesBlock(120);
      if (rank.degree) body += para(rank.degree, { size: 24, align: 'center', after: 120, color: '6B6459', line: 280 });
      if (plan.grade) body += para(gradeLabel + ': ' + plan.grade, { size: 28, align: 'center', after: 90, line: 300 });
      body += para('المادة: ' + subjLabel, { size: 28, align: 'center', after: 90, line: 300 });
      body += para('تحت إشراف: ' + cover.supervisor, { size: 28, align: 'center', after: 90, line: 300 });
      body += para('العام الدراسي: ' + cover.year, { size: 28, align: 'center', after: 90, line: 300 });
    } else if (org.style === 'university') {
      body += para(inst, { size: 40, bold: true, align: 'center', after: 60, line: 300 });
      body += para('', { rule: true, after: 420 });
      body += para('بحث بعنوان', { size: 22, align: 'center', after: 160, color: '6B6459', line: 280 });
      body += para(plan.title, { size: 50, bold: true, align: 'center', after: 420, line: 340, box: true });
      if (rank.degree) body += para(rank.degree, { size: 26, align: 'center', after: 160, color: '6B6459', line: 300 });
      body += namesBlock(140);
      if (plan.grade) body += para(gradeLabel + ': ' + plan.grade, { size: 27, align: 'center', after: 90, line: 300 });
      body += para('المادة: ' + subjLabel, { size: 27, align: 'center', after: 90, line: 300 });
      body += para('تحت إشراف: ' + cover.supervisor, { size: 27, align: 'center', after: 90, line: 300 });
      body += para('', { after: 520 });
      body += para('العام الجامعي: ' + cover.year, { size: 27, align: 'center', after: 90, line: 300 });
    } else if (org.style === 'azhar') {
      body += para('الأزهر الشريف', { size: 30, bold: true, align: 'center', after: 50, line: 280 });
      body += para(inst, { size: 40, bold: true, align: 'center', after: 50, line: 300 });
      body += para('', { rule: true, after: 300 });
      body += namesBlock(110);
      if (rank.degree) body += para(rank.degree, { size: 24, align: 'center', after: 340, color: '6B6459', line: 280 });
      else body += para('', { after: 300 });
      body += para('بحث بعنوان', { size: 22, align: 'center', after: 120, color: '6B6459', line: 280 });
      body += para(plan.title, { size: 50, bold: true, align: 'center', after: 360, line: 340 });
      body += para('المادة: ' + subjLabel, { size: 27, align: 'center', after: 90, line: 300 });
      body += para('تحت إشراف: ' + cover.supervisor, { size: 27, align: 'center', after: 90, line: 300 });
      body += para('العام الدراسي: ' + cover.year, { size: 27, align: 'center', after: 90, line: 300 });
    } else {
      if (inst) body += para(inst, { size: 36, bold: true, align: 'center', after: 560, line: 300 });
      body += para(plan.title, { size: 48, bold: true, align: 'center', after: 420, line: 340 });
      body += namesBlock(110);
      if (rank.degree) body += para(rank.degree, { size: 24, align: 'center', after: 110, color: '6B6459', line: 280 });
      body += para('المادة: ' + subjLabel, { size: 27, align: 'center', after: 90, line: 300 });
      body += para('تحت إشراف: ' + cover.supervisor, { size: 27, align: 'center', after: 90, line: 300 });
      body += para('العام الدراسي: ' + cover.year, { size: 27, align: 'center', after: 90, line: 300 });
    }

    /* ---- الفهرس ---- */
    body += para('الفهرس', { size: 36, bold: true, align: 'center', after: 300, pageBreakBefore: true });
    var idx = ['المقدمة'];
    plan.researches.forEach(function (r, i) { idx.push('البحث ' + (ORDINALS[i] || i + 1) + ': ' + r.title); });
    idx.push('الخاتمة');
    idx.push('المراجع');
    idx.forEach(function (t, i) {
      body += para('\u200F' + arNum(i + 1) + '.  ' + t + '\u200F', { size: 28, align: 'both', after: 100, line: 320 });
    });

    /* ---- المقدمة ---- */
    body += para('المقدمة', { size: 34, bold: true, align: 'both', after: 220, pageBreakBefore: true, keepNext: true });
    plan.introduction.forEach(function (t) { body += para(t, { size: 28, after: 140 }); });

    /* ---- الأبحاث الخمسة ---- */
    plan.researches.forEach(function (r, i) {
      body += para('البحث ' + (ORDINALS[i] || i + 1) + ': ' + r.title,
        { size: 34, bold: true, align: 'both', after: 160, pageBreakBefore: true, keepNext: true });
      if (r.question) body += para('سؤال البحث: ' + r.question, { size: 28, bold: true, color: '7A2E22', after: 120 });
      body += para('المطلوب: صفحتين — حوّل كل نقطة تحت لفقرة كاملة بأمثلة.', { size: 22, color: '777777', after: 200 });
      r.points.forEach(function (t) { body += para(t, { size: 28, after: 140 }); });
    });

    /* ---- الخاتمة ---- */
    body += para('الخاتمة', { size: 34, bold: true, align: 'both', after: 220, pageBreakBefore: true, keepNext: true });
    plan.conclusion.forEach(function (t) { body += para(t, { size: 28, after: 140 }); });

    /* ---- المراجع ---- */
    body += para('المراجع', { size: 34, bold: true, align: 'both', after: 220, pageBreakBefore: true, keepNext: true });
    var sources = (model.sources && model.sources.items) || [];
    if (!sources.length) {
      body += para('لسه مفيش مصادر محفوظة مع الخطة دي. ارجع لمِحبرة وجرّب «خطة تانية» عشان تتجمع المصادر.', { size: 26, color: '777777' });
    } else {
      sources.forEach(function (s, i) {
        var title = s.title || s.url;
        var isLatin = !/[\u0600-\u06FF]/.test(title);
        var line = isLatin ? (arNum(i + 1) + '. ' + title) : ('\u200F' + arNum(i + 1) + '. ' + title + '\u200F');
        body += para(line, { size: 26, after: 20, line: 300, ltr: isLatin });
        var sub = [s.site || s.domain || '', s.year || ''].filter(Boolean).join(' · ');
        if (sub) body += para(sub, { size: 22, align: 'both', after: 20, line: 280, color: '555555' });
        var shown = s.url.length > 95 ? s.url.slice(0, 92) + '…' : s.url;
        body += linkPara(shown, s.url, { size: 20, after: 140 });
      });
    }

    /* ---- استمارة المتابعة ---- */
    var form = model.form;
    if (form) {
      var PAGE_W = 9070;
      function cellXml(text, pct, o) {
        o = o || {};
        var tcPr = '<w:tcPr><w:tcW w:w="' + Math.round(pct * 50) + '" w:type="pct"/>' +
          (o.shade ? '<w:shd w:val="clear" w:color="auto" w:fill="F2ECDE"/>' : '') +
          '<w:vAlign w:val="center"/></w:tcPr>';
        return '<w:tc>' + tcPr + para(text, {
          size: o.size || 22, bold: o.bold, align: o.align || 'both',
          after: 0, line: 280, color: o.color
        }) + '</w:tc>';
      }
      function table(rows, widths) {
        var out = '<w:tbl><w:tblPr><w:bidiVisual/><w:tblW w:w="5000" w:type="pct"/>' +
          '<w:tblBorders>' +
          '<w:top w:val="single" w:sz="4" w:space="0" w:color="9A9287"/>' +
          '<w:left w:val="single" w:sz="4" w:space="0" w:color="9A9287"/>' +
          '<w:bottom w:val="single" w:sz="4" w:space="0" w:color="9A9287"/>' +
          '<w:right w:val="single" w:sz="4" w:space="0" w:color="9A9287"/>' +
          '<w:insideH w:val="single" w:sz="4" w:space="0" w:color="9A9287"/>' +
          '<w:insideV w:val="single" w:sz="4" w:space="0" w:color="9A9287"/>' +
          '</w:tblBorders><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>';
        widths.forEach(function (w) { out += '<w:gridCol w:w="' + Math.round(PAGE_W * w / 100) + '"/>'; });
        out += '</w:tblGrid>';
        rows.forEach(function (r) {
          out += '<w:tr>';
          r.forEach(function (c, ci) {
            out += cellXml(c.text, widths[ci], { bold: c.bold, shade: c.shade, align: c.align, size: c.size, color: c.color });
          });
          out += '</w:tr>';
        });
        out += '</w:tbl>';
        return out + para('', { after: 100 });
      }
      function secTitle(t) {
        return para(t, { size: 28, bold: true, align: 'both', after: 120, keepNext: true, color: '7A2E22' });
      }
      function kv(rows) {
        return table(rows.map(function (r) {
          return [{ text: r[0], bold: true, shade: true, align: 'both' }, { text: r[1] || '—' }];
        }), [30, 70]);
      }

      body += para('استمارة المتابعة', { size: 34, bold: true, align: 'center', after: 40, pageBreakBefore: true, keepNext: true });
      body += para('مشروع بحثي — ' + (form.subject || subjLabel), { size: 24, align: 'center', after: 260, color: '6B6459' });

      body += secTitle('١) بيانات المشروع والفريق');
      body += kv([
        ['عنوان البحث', form.title],
        ['المادة الدراسية', form.subject],
        ['اسم المشرف / المعلم', form.supervisor],
        ['عدد أعضاء الفريق', arNum(form.teamCount || '1')],
        ['المدرسة', form.school],
        ['الإدارة التعليمية', form.edu],
        ['تاريخ بدء المشروع', form.start],
        ['الموعد النهائي للتسليم', form.due]
      ]);

      body += secTitle('٢) السؤال البحثي الرئيسي');
      body += table([[{ text: form.mainQ || '—' }]], [100]);

      body += secTitle('٣) سبب اختيار المجموعة للسؤال');
      body += table(form.reasons.map(function (t, i) {
        return [{ text: arNum(i + 1) + '.', bold: true, align: 'center' }, { text: t || '—' }];
      }), [8, 92]);

      body += secTitle('٤) صلة المشروع بنواتج التعلم في المقرر');
      body += table(form.outcomes.map(function (t, i) {
        return [{ text: arNum(i + 1) + '.', bold: true, align: 'center' }, { text: t || '—' }];
      }), [8, 92]);

      body += secTitle('٥) توزيع الأسئلة الفرعية على أعضاء الفريق');
      body += table([[
        { text: 'الطالب', bold: true, shade: true, align: 'center' },
        { text: 'السؤال الفرعي المسؤول عنه', bold: true, shade: true, align: 'center' }
      ]].concat(form.students.map(function (st, i) {
        return [{ text: st.name || ('الطالب ' + arNum(i + 1)), bold: true }, { text: st.subQ || '—' }];
      })), [28, 72]);

      body += secTitle('٦) خطة العمل الفردية');
      form.students.forEach(function (st, i) {
        body += para('الطالب ' + arNum(i + 1) + (st.name ? ': ' + st.name : ''),
          { size: 26, bold: true, align: 'both', after: 100, keepNext: true });
        body += kv([
          ['اسم المجموعة', st.group],
          ['السؤال الرئيسي', st.mainQ || form.mainQ],
          ['السؤال الفرعي المسؤول عنه', st.subQ],
          ['أدوات جمع البيانات', (st.tools && st.tools.length) ? st.tools.join(' · ') : ''],
          ['مبررات اختيار الأدوات', st.why],
          ['العينة أو الفترة الزمنية', st.sample],
          ['المصادر الأولية المقترحة', st.sources],
          ['التحديات المحتملة وطريقة التغلب عليها', st.challenges]
        ]);
      });

      body += secTitle('٧) الخريطة الزمنية');
      body += table([[
        { text: 'المرحلة', bold: true, shade: true, align: 'center' },
        { text: 'موعد البدء', bold: true, shade: true, align: 'center' },
        { text: 'موعد التسليم', bold: true, shade: true, align: 'center' },
        { text: 'حالة التنفيذ', bold: true, shade: true, align: 'center' }
      ]].concat(form.stages.map(function (sg, i) {
        return [
          { text: arNum(i + 1) + '. ' + sg.name },
          { text: sg.start || '—', align: 'center' },
          { text: sg.due || '—', align: 'center' },
          { text: sg.state || '—', align: 'center' }
        ];
      })), [46, 18, 18, 18]);

      body += secTitle('٨) ملاحظات جلسة المراجعة الأولى');
      body += kv([
        ['ملاحظات المعلم', form.reviewNotes],
        ['التعديلات التي أُجريت بعد المراجعة', form.reviewFixes]
      ]);
    }

    var sectPr = '<w:sectPr><w:footerReference w:type="default" r:id="rIdFooter"/>' +
      '<w:pgSz w:w="11906" w:h="16838"/>' +
      '<w:pgMar w:top="1418" w:right="1418" w:bottom="1418" w:left="1418" w:header="708" w:footer="708" w:gutter="0"/>' +
      '<w:bidi/><w:docGrid w:linePitch="360"/></w:sectPr>';

    var doc = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:document xmlns:w="' + NS_W + '" xmlns:r="' + NS_R + '"><w:body>' + body + sectPr + '</w:body></w:document>';

    return { doc: doc, links: links };
  }

  function buildDocxBlob(model) {
    var built = buildDocumentXml(model);
    var plan = model.plan, cover = model.cover;

    var rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
      '<Relationship Id="rIdFooter" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>' +
      built.links.map(function (l) {
        return '<Relationship Id="' + l.id + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="' +
          escXml(l.url) + '" TargetMode="External"/>';
      }).join('') +
      '</Relationships>';

    var styles = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:styles xmlns:w="' + NS_W + '">' +
      '<w:docDefaults><w:rPrDefault><w:rPr>' +
      '<w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/>' +
      '<w:sz w:val="28"/><w:szCs w:val="28"/><w:rtl/></w:rPr></w:rPrDefault>' +
      '<w:pPrDefault><w:pPr><w:bidi/><w:spacing w:after="120" w:line="360" w:lineRule="auto"/></w:pPr></w:pPrDefault>' +
      '</w:docDefaults>' +
      '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
      '</w:styles>';

    var pageField = '<w:r><w:fldChar w:fldCharType="begin"/></w:r>' +
      '<w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r>' +
      '<w:r><w:fldChar w:fldCharType="separate"/></w:r>' +
      '<w:r><w:t>1</w:t></w:r>' +
      '<w:r><w:fldChar w:fldCharType="end"/></w:r>';

    var footer = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:ftr xmlns:w="' + NS_W + '"><w:p><w:pPr><w:bidi/>' +
      '<w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/><w:jc w:val="center"/></w:pPr>' +
      '<w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr><w:t xml:space="preserve">' +
      escXml(plan.title || '') + '</w:t></w:r></w:p>' +
      '<w:p><w:pPr><w:bidi/><w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/><w:jc w:val="center"/></w:pPr>' + pageField + '</w:p></w:ftr>';

    var contentTypes = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
      '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>' +
      '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
      '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>' +
      '</Types>';

    var rootRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
      '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>' +
      '</Relationships>';

    var nowIso = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
    var core = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' +
      'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" ' +
      'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
      '<dc:title>' + escXml(plan.title || '') + '</dc:title>' +
      '<dc:creator>' + escXml(authorNames(cover)) + '</dc:creator>' +
      '<cp:lastModifiedBy>' + escXml(authorNames(cover)) + '</cp:lastModifiedBy>' +
      '<dcterms:created xsi:type="dcterms:W3CDTF">' + nowIso + '</dcterms:created>' +
      '<dcterms:modified xsi:type="dcterms:W3CDTF">' + nowIso + '</dcterms:modified>' +
      '</cp:coreProperties>';

    var app = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" ' +
      'xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">' +
      '<Application>مِحبرة</Application><Company>' + escXml(cover.school || '') + '</Company></Properties>';

    return zipStore([
      { name: '[Content_Types].xml', data: contentTypes },
      { name: '_rels/.rels', data: rootRels },
      { name: 'docProps/core.xml', data: core },
      { name: 'docProps/app.xml', data: app },
      { name: 'word/document.xml', data: built.doc },
      { name: 'word/_rels/document.xml.rels', data: rels },
      { name: 'word/styles.xml', data: styles },
      { name: 'word/footer1.xml', data: footer }
    ]);
  }

  function safeFileName(s) {
    return String(s || 'خطة').replace(/[\\/:*?"<>|\n\r\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 70) || 'خطة';
  }

  function downloadBlob(blob, name) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 2000);
  }

  function exportWord() {
    if (!state.plan) { toast('ابني خطة الأول.', true); return; }
    try {
      var model = { plan: state.plan, cover: coverData(), sources: state.sources, form: null };
      try { model.form = readFollow(); } catch (e) { model.form = state.follow || null; }
      var blob = buildDocxBlob(model);
      downloadBlob(blob, 'مِحبرة - ' + safeFileName(state.plan.title) + '.docx');
      toast('الملف بينزل — افتحه في Word أو Google Docs.');
    } catch (e) {
      toast('مقدرتش أعمل ملف الـWord. جرّب تاني.', true);
    }
  }

  /* ------------------------------------------- 7. الأحداث والإعدادات */
  var toastTimer = null;
  function toast(msg, isErr) {
    el.toast.textContent = msg;
    el.toast.className = 'toast' + (isErr ? ' err' : '');
    el.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.toast.hidden = true; }, 5200);
  }

  function setBusy(busy) {
    state.busy = busy;
    el.buildBtn.disabled = busy;
    el.buildBtn.classList.toggle('is-busy', busy);
    el.buildBtn.querySelector('.build-label').textContent = busy ? 'بيتبني…' : 'ابني الخطة';
  }

  var BASE_SUBJECTS = ['programming', 'arabic', 'english', 'history', 'general'];

  var CDN = {
    jszip: 'https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js',
    pptx: 'https://cdn.jsdelivr.net/npm/pptxgenjs@3.12.0/dist/pptxgen.bundle.js',
    lz: 'https://cdn.jsdelivr.net/npm/lz-string@1.5.0/libs/lz-string.min.js'
  };

  function loadScript(url) {
    return new Promise(function (resolve, reject) {
      var found = document.querySelector('script[data-cdn="' + url + '"]');
      if (found) {
        if (found.getAttribute('data-ready') === '1') return resolve();
        found.addEventListener('load', function () { resolve(); });
        found.addEventListener('error', function () { reject(new Error('cdn')); });
        return;
      }
      var el2 = document.createElement('script');
      el2.src = url;
      el2.async = true;
      el2.setAttribute('data-cdn', url);
      el2.addEventListener('load', function () { el2.setAttribute('data-ready', '1'); resolve(); });
      el2.addEventListener('error', function () { reject(new Error('cdn')); });
      document.head.appendChild(el2);
    });
  }

  function shortTitle(t) {
    var clean = String(t || '').replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim();
    if (clean.length > 48) clean = clean.slice(0, 48).trim();
    return clean || 'بحث';
  }

  var PAGES_DEFAULT = 16;
  var PAGES_MIN = 2;

  // عدد الصفحات: رقم صحيح حر من ٢ لأي عدد. أقل من ٢ بيرجع لـ٢، والكسور بتتقرب، والفاضي بيرجع للافتراضي.
  function pageTarget() {
    var raw = el.pages ? String(el.pages.value).trim() : '';
    if (raw === '') return PAGES_DEFAULT;
    var n = Math.round(Number(raw.replace(/[^0-9.\-]/g, '')));
    if (!isFinite(n)) return PAGES_DEFAULT;
    if (n < PAGES_MIN) return PAGES_MIN;
    return n;
  }

  function normalizePagesField() {
    if (!el.pages) return;
    var n = pageTarget();
    if (String(el.pages.value).trim() !== String(n)) el.pages.value = String(n);
  }

  function trackInfo() {
    var id = el.track ? el.track.value : '';
    var t = TRACKS[id] || null;
    return t ? { id: id, label: t.label, advanced: t.advanced } : null;
  }

  function subjectKeysFor(systemId, trackId) {
    if (systemId !== 'bac') return BASE_SUBJECTS.slice();
    var t = TRACKS[trackId];
    var keys = t ? t.subjects.concat(GENERAL_SUBJECTS) : GENERAL_SUBJECTS.slice();
    keys.push('general');
    return keys;
  }

  function renderSubjectOptions() {
    var sys = systemInfo();
    var tr = trackInfo();
    var keys = subjectKeysFor(sys.id, tr ? tr.id : '');
    var current = el.subject.value;
    el.subject.innerHTML = '';
    keys.forEach(function (k) {
      var o = document.createElement('option');
      o.value = k;
      o.textContent = (SUBJECTS[k] || SUBJECTS.general).label;
      el.subject.appendChild(o);
    });
    if (keys.indexOf(current) >= 0) el.subject.value = current;
    return keys.indexOf(current) >= 0 ? current : el.subject.value;
  }

  function syncTrackField() {
    var sys = systemInfo();
    var isBac = sys.id === 'bac';
    if (el.trackWrap) el.trackWrap.hidden = !isBac;
    var before = el.subject.value;
    renderSubjectOptions();
    if (isBac && before && el.subject.value !== before) {
      toast('المادة اتغيرت عشان تبقى من المسار الجديد — اختار مادتك من جديد.');
    }
  }

  function readMeta() {
    var sys = systemInfo();
    return {
      system: sys.id,
      systemLabel: sys.label,
      track: (trackInfo() || {}).id || '',
      trackLabel: (trackInfo() || {}).label || '',
      trackAdvanced: (trackInfo() || {}).advanced || '',
      systemOther: el.sysOther ? el.sysOther.value.trim() : '',
      subject: el.subject.value,
      grade: el.grade.value.trim(),
      pages: String(pageTarget()),
      lang: el.lang.value
    };
  }

  function persistForm() {
    store.set(LS_FORM, JSON.stringify(readMeta()));
  }

  function restoreForm() {
    var f = store.json(LS_FORM, null);
    if (!f) return;
    if (f.system && SYSTEMS[f.system]) el.system.value = f.system;
    if (f.track && TRACKS[f.track] && el.track) el.track.value = f.track;
    if (f.systemOther && el.sysOther) el.sysOther.value = f.systemOther;
    syncSystemFields();
    renderSubjectOptions();
    if (f.subject && SUBJECTS[f.subject]) el.subject.value = f.subject;
    if (f.grade) el.grade.value = f.grade;
    if (f.pages) el.pages.value = f.pages;
    if (f.lang) el.lang.value = f.lang;
  }

  function prepareSources() {
    if (window.MihbaraSources) window.MihbaraSources.configure({ tavilyKey: tavilyKey(), lang: el.lang.value });
  }

  async function runPlan(topic, meta, demoPlan) {
    if (state.busy) return;
    state.topic = topic;
    state.demo = !!demoPlan;
    state.sources = null;
    setBusy(true);
    resetSteps();
    el.steps.classList.add('on');
    showSkeleton();
    setTitle(topic, { caret: true });
    if (window.matchMedia('(max-width: 1000px)').matches) {
      el.sheet.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' });
    }

    try {
      prepareSources();
      var plan = demoPlan || await requestPlan(topic, meta);
      plan.demo = !!demoPlan;
      plan.subjectKey = meta.subject;
      plan.grade = meta.grade;
      plan.pages = meta.pages;
      plan.ts = Date.now();
      state.plan = plan;
      await paint(plan);
      state.currentId = (savePlan(plan) || {}).id || null;
    } catch (err) {
      showError((err && err.userMessage) || 'حصل خطأ غير متوقع. جرّب تاني.');
      setStep('read', 'done');
      if (err && err.detail) console.warn('[مِحبرة]', err.detail);
    } finally {
      setBusy(false);
    }
  }

  el.form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (state.busy) return;
    var topic = el.topic.value.trim();
    if (!topic) { el.topic.focus(); toast('اكتب موضوع البحث الأول.', true); return; }
    if (!geminiKey()) { openSettings(); toast('محتاج مفتاح Gemini الأول — من الإعدادات.', true); return; }
    persistForm();
    runPlan(topic, readMeta());
  });

  ['subject', 'grade', 'pages', 'lang'].forEach(function (k) {
    el[k].addEventListener('change', persistForm);
  });
  el.pages.addEventListener('change', normalizePagesField);
  el.pages.addEventListener('blur', normalizePagesField);

  function syncSystemFields() {
    var sys = systemInfo();
    if (el.sysOtherWrap) el.sysOtherWrap.hidden = sys.id !== 'other';
    if (el.checkRulesWrap) el.checkRulesWrap.hidden = !!(sys.known && sys.rules);
  }
  el.system.addEventListener('change', function () {
    syncSystemFields();
    syncTrackField();
    persistForm();
  });
  if (el.track) el.track.addEventListener('change', function () {
    syncTrackField();
    persistForm();
  });
  if (el.sysOther) el.sysOther.addEventListener('input', persistForm);

  var typeTimer = null;
  el.topic.addEventListener('input', function () {
    var v = el.topic.value;
    el.charCount.textContent = v.length + ' / 300';
    if (state.busy || state.plan) return;
    clearTimeout(typeTimer);
    typeTimer = setTimeout(function () {
      var t = v.trim();
      if (state.busy || state.plan) return;
      if (!t) { setTitle(''); return; }
      setTitle(t.length > 90 ? t.slice(0, 90) + '…' : t, { caret: true });
      if (el.emptyState && el.emptyState.parentNode) el.emptyState.parentNode.removeChild(el.emptyState);
      if (!el.sheetBody.querySelector('.skeleton')) showSkeleton();
    }, 180);
  });

  el.topic.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') el.form.dispatchEvent(new Event('submit', { cancelable: true }));
  });

  el.btnReset.addEventListener('click', function () {
    if (state.busy) return;
    state.plan = null;
    state.sources = null;
    state.topic = '';
    el.topic.value = '';
    el.charCount.textContent = '0 / 300';
    el.sheetMeta.innerHTML = '';
    setTitle('');
    clearBody();
    el.sheetBody.appendChild(buildEmptyState());
    el.emptyState = $('emptyState');
    el.btnDemo = $('btnDemo');
    bindEmptyState();
    el.sheetTools.hidden = true;
    el.steps.classList.remove('on');
    resetSteps();
    el.topic.focus();
  });

  el.btnAgain.addEventListener('click', function () {
    state.plan = null;
    state.sources = null;
    el.topic.focus();
    el.topic.select();
    window.scrollTo({ top: 0, behavior: reduceMotion() ? 'auto' : 'smooth' });
  });

  el.btnPrint.addEventListener('click', function () { window.print(); });
  el.btnWord.addEventListener('click', exportWord);

  el.btnPlans.addEventListener('click', openPlans);
  el.btnClosePlans.addEventListener('click', closePlans);
  el.plansScrim.addEventListener('click', closePlans);
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (!el.plansDrawer.hidden) closePlans();
    else if (!el.modal.hidden) closeSettings();
  });

  function buildEmptyState() {
    var box = mk('div', 'empty');
    box.id = 'emptyState';
    var nib = mk('div', 'empty-nib');
    nib.innerHTML = '<svg viewBox="0 0 64 64" fill="none"><path d="M32 6c7 8.4 11.5 14.6 11.5 20a11.5 11.5 0 1 1-23 0C20.5 20.6 25 14.4 32 6Z" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/><path d="M32 30v18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path d="M25 52h14" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';
    box.appendChild(nib);
    box.appendChild(mk('p', 'empty-line', 'الورقة لسه فاضية.'));
    box.appendChild(mk('p', 'empty-hint', 'اكتب موضوعك في اللوحة، وهتبدأ تتكتب هنا سطر بسطر: السؤال، الأبحاث الخمسة، المصادر، والخريطة الزمنية.'));
    var b = mk('button', 'link-btn', 'شوف مثال جاهز');
    b.type = 'button';
    b.id = 'btnDemo';
    box.appendChild(b);
    var ghosts = mk('div', 'ghost-list');
    ghosts.setAttribute('aria-hidden', 'true');
    ['السؤال الرئيسي', 'فهرس البحث', 'الأبحاث الخمسة', 'المقدمة والخاتمة', 'المصادر', 'الخريطة الزمنية'].forEach(function (label, i) {
      var row = mk('div', 'ghost');
      row.appendChild(mk('span', null, pad2(i + 1)));
      row.appendChild(mk('b', null, label));
      row.appendChild(mk('i'));
      ghosts.appendChild(row);
    });
    box.appendChild(ghosts);
    return box;
  }

  function bindEmptyState() {
    if (!el.btnDemo) return;
    el.btnDemo.addEventListener('click', function () { startDemo(); });
  }

  function startDemo() {
    el.topic.value = DEMO.topic;
    el.charCount.textContent = el.topic.value.length + ' / 300';
    el.system.value = DEMO.meta.system || 'bac';
    syncSystemFields();
    syncTrackField();
    el.subject.value = DEMO.meta.subject;
    el.grade.value = DEMO.meta.grade;
    el.pages.value = DEMO.meta.pages;
    el.lang.value = 'ar';
    runPlan(DEMO.topic, DEMO.meta, JSON.parse(JSON.stringify(DEMO.plan)));
  }

  function syncOrgField() {
    var id = el.coverOrg.value, org = orgById(id);
    if (id === 'custom') {
      el.coverSchool.readOnly = false;
      el.coverSchool.classList.remove('is-locked');
    } else {
      el.coverSchool.value = org.name;
      el.coverSchool.readOnly = true;
      el.coverSchool.classList.add('is-locked');
    }
  }
  el.coverOrg.addEventListener('change', syncOrgField);

  function openSettings() {
    el.geminiKey.value = geminiKey();
    el.tavilyKey.value = tavilyKey();
    el.model.value = modelId();
    var c = coverData();
    el.coverStudent.value = c.student;
    el.coverCount.value = c.count || '1';
    el.coverStudent2.value = c.student2 || '';
    el.coverStudent3.value = c.student3 || '';
    el.coverStudent4.value = c.student4 || '';
    el.coverStudent5.value = c.student5 || '';
    el.coverSchool.value = c.school;
    el.coverSupervisor.value = c.supervisor;
    el.coverYear.value = c.year;
    el.coverOrg.value = c.org;
    el.coverRank.value = c.rank;
    el.coverEdu.value = c.edu || '';
    if (el.coverOrg.value !== 'custom' && c.school !== orgById(el.coverOrg.value).name) el.coverOrg.value = 'custom';
    syncOrgField();
    el.saveState.textContent = '';
    el.modal.hidden = false;
    setTimeout(function () { el.geminiKey.focus(); }, 60);
  }
  function closeSettings() { el.modal.hidden = true; el.btnSettings.focus(); }

  el.btnSettings.addEventListener('click', openSettings);
  el.btnCloseSettings.addEventListener('click', closeSettings);
  el.modal.addEventListener('click', function (e) { if (e.target === el.modal) closeSettings(); });

  el.btnSaveSettings.addEventListener('click', function () {
    var g = el.geminiKey.value.trim(), t = el.tavilyKey.value.trim();
    if (g) store.set(LS_KEY, g); else store.del(LS_KEY);
    if (t) store.set(LS_TAVILY, t); else store.del(LS_TAVILY);
    store.set(LS_MODEL, el.model.value);
    store.set(LS_COVER, JSON.stringify({
      student: el.coverStudent.value.trim(),
      count: el.coverCount.value.trim() || '1',
      student2: el.coverStudent2.value.trim(),
      student3: el.coverStudent3.value.trim(),
      student4: el.coverStudent4.value.trim(),
      student5: el.coverStudent5.value.trim(),
      school: el.coverSchool.value.trim() || orgById(el.coverOrg.value).name || COVER_DEFAULTS.school,
      supervisor: el.coverSupervisor.value.trim() || COVER_DEFAULTS.supervisor,
      year: el.coverYear.value.trim() || COVER_DEFAULTS.year,
      org: el.coverOrg.value,
      rank: el.coverRank.value,
      edu: el.coverEdu.value.trim()
    }));
    syncKeyDot();
    prepareSources();
    el.saveState.textContent = 'اتحفظ ✓';
    toast('الإعدادات اتحفظت على الجهاز ده.');
    setTimeout(closeSettings, 620);
  });

  el.btnClearGemini.addEventListener('click', function () {
    el.geminiKey.value = ''; store.del(LS_KEY); syncKeyDot();
    el.saveState.textContent = 'مفتاح Gemini اتمسح';
  });
  el.btnClearTavily.addEventListener('click', function () {
    el.tavilyKey.value = ''; store.del(LS_TAVILY); prepareSources();
    el.saveState.textContent = 'مفتاح Tavily اتمسح';
  });


  /* ------------------------------------ 8. المدقّق وأسئلة المناقشة */
  el.tabPlan = $('tabPlan');
  el.tabCheck = $('tabCheck');
  el.checkerPanel = $('checkerPanel');
  el.checkText = $('checkText');
  el.btnCheck = $('btnCheck');
  el.btnCheckClear = $('btnCheckClear');
  el.checkNote = $('checkNote');
  el.checkResult = $('checkResult');
  el.btnQA = $('btnQA');

  function showTab(which) {
    var isPlan = which === 'plan', isCheck = which === 'check', isForm = which === 'form';
    el.tabPlan.classList.toggle('is-active', isPlan);
    el.tabCheck.classList.toggle('is-active', isCheck);
    if (el.tabForm) el.tabForm.classList.toggle('is-active', isForm);
    el.tabPlan.setAttribute('aria-selected', isPlan ? 'true' : 'false');
    el.tabCheck.setAttribute('aria-selected', isCheck ? 'true' : 'false');
    if (el.tabForm) el.tabForm.setAttribute('aria-selected', isForm ? 'true' : 'false');
    el.sheet.hidden = !isPlan;
    el.sheetTools.hidden = isCheck ? true : !state.plan;
    el.checkerPanel.hidden = !isCheck;
    if (el.formPanel) el.formPanel.hidden = !isForm;
    if (!isPlan && window.matchMedia('(max-width: 1000px)').matches) {
      var target = isForm ? el.formPanel : el.checkerPanel;
      if (target) target.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' });
    }
  }

  el.tabPlan.addEventListener('click', function () { showTab('plan'); });
  el.tabCheck.addEventListener('click', function () { showTab('check'); });

  /* ---------- المدقّق: كل الحساب في المتصفح ---------- */
  var CHECK_TARGET = { wordsMin: 3000, wordsMax: 5000, pagesMin: 15, pagesMax: 16, wordsPerPage: 250 };

  // ضوابط المدقق بتتبع النظام المختار. البكالوريا ضوابطها معروفة، وغيرها المستخدم بيكتبها.
  function checkTargets() {
    var sys = systemInfo();
    if (sys.known && sys.rules) return sys.rules;
    var raw = el.checkRules ? el.checkRules.value : '';
    var w = /(\d{3,5})\s*[-–—]\s*(\d{3,5})\s*(?:كلمة|كلمه|word)/.exec(raw);
    var pg = /(\d{1,2})\s*[-–—]\s*(\d{1,2})\s*(?:صفحة|صفحه|page)/.exec(raw);
    return {
      wordsMin: w ? parseInt(w[1], 10) : 0,
      wordsMax: w ? parseInt(w[2], 10) : 0,
      pagesMin: pg ? parseInt(pg[1], 10) : 0,
      pagesMax: pg ? parseInt(pg[2], 10) : 0,
      wordsPerPage: 250
    };
  }

  function countWords(text) {
    var toks = String(text || '').split(/\s+/), n = 0;
    for (var i = 0; i < toks.length; i++) {
      if (/[\u0600-\u06FFA-Za-z0-9]/.test(toks[i])) n++;
    }
    return n;
  }

  function num(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }

  function runCheck(text) {
    var t = String(text || '');
    var words = countWords(t);
    var pages = Math.max(1, Math.round(words / CHECK_TARGET.wordsPerPage));
    var head = t.slice(0, 700);
    var rows = [];

    function push(title, value, status, fix) { rows.push({ title: title, value: value, status: status, fix: fix }); }

    var T = checkTargets();
    if (T.pagesMin) {
      var want = pageTarget();
      T.pagesMin = want;
      T.pagesMax = want;
    }

    if (T.wordsMin && T.wordsMax) {
      var ws = (words >= T.wordsMin && words <= T.wordsMax) ? 'ok'
        : (words >= T.wordsMin * 0.83 && words <= T.wordsMax * 1.2 ? 'warn' : 'bad');
      push('عدد الكلمات', num(words) + ' كلمة · المطلوب ' + num(T.wordsMin) + '–' + num(T.wordsMax), ws,
        words < T.wordsMin
          ? 'ناقص حوالي ' + num(T.wordsMin - words) + ' كلمة. ضيف نقطة إضافية في كل قسم، كل نقطة 4–5 سطور.'
          : 'زيادة حوالي ' + num(words - T.wordsMax) + ' كلمة. احذف الجمل الإنشائية والتكرار بين الأقسام.');
    } else {
      push('عدد الكلمات', num(words) + ' كلمة · المطلوب مش محدد', 'warn',
        'مفيش عدد رسمي معروف لنظامك. اكتب المطلوب من مدرستك/جامعتك في خانة «ضوابط نظامك» فوق، والمدقّق هيقيس عليه.');
    }

    if (T.pagesMin && T.pagesMax) {
      var exact = T.pagesMin === T.pagesMax;
      var wantTxt = exact ? (num(T.pagesMin) + ' صفحة') : (num(T.pagesMin) + '–' + num(T.pagesMax));
      var ps = exact
        ? ((pages >= T.pagesMin - 1 && pages <= T.pagesMin + 1) ? 'ok' : ((pages >= T.pagesMin - 3 && pages <= T.pagesMin + 3) ? 'warn' : 'bad'))
        : ((pages >= T.pagesMin && pages <= T.pagesMax) ? 'ok' : ((pages >= T.pagesMin - 2 && pages <= T.pagesMax + 3) ? 'warn' : 'bad'));
      push('عدد الصفحات (تقديري)', '≈ ' + pages + ' صفحة · المطلوب ' + wantTxt, ps,
        'التقدير على 250 كلمة للصفحة. لو النص مظبوط فعلاً ظبط المسافات والخط في Word، ولو ناقص ضيف صفحات للأقسام الأقصر.');
    } else {
      push('عدد الصفحات (تقديري)', '≈ ' + pages + ' صفحة · المطلوب مش محدد', 'warn',
        'التقدير على 250 كلمة للصفحة. اكتب عدد الصفحات المطلوب في خانة «ضوابط نظامك» فوق عشان المدقّق يقيس عليه.');
    }

    var coverRe = /إعداد\s*(الطالب|الطالبة)?|تحت إشراف|العام الدراسي|المدرسة/;
    var hasCover = coverRe.test(head);
    push('الغلاف (المدرسة · الطالب · المشرف · العام)', hasCover ? 'موجود في أول النص' : 'مش لاقيه في أول النص', hasCover ? 'ok' : 'bad',
      'ضيف صفحة غلاف في الأول: اسم المدرسة، عنوان البحث، إعداد الطالب، الصف، المادة، تحت إشراف، العام الدراسي. أو نزّل ملف Word من مِحبرة وهو بيطلع بالغلاف جاهز.');

    var hasIndex = /الفهرس|فهرس المحتويات/.test(t);
    push('الفهرس', hasIndex ? 'موجود' : 'ناقص', hasIndex ? 'ok' : 'bad',
      'ضيف صفحة فهرس بعد الغلاف بعناوين الأقسام وترتيبها، وسيب أرقام الصفحات تتحدّث بعد التنسيق.');

    var hasIntro = /المقدمة|مقدمة البحث|مقدمة\s*:/.test(t);
    push('المقدمة', hasIntro ? 'موجودة' : 'ناقصة', hasIntro ? 'ok' : 'bad',
      'ضيف مقدمة صفحة واحدة: المشكلة، ليه الموضوع مهم، والسؤال اللي البحث بيجاوب عليه.');

    var resCount = ['الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس'].filter(function (w) {
      return new RegExp('البحث\\s*' + w).test(t);
    }).length;
    push('الأبحاث الخمسة الفردية', resCount + ' من 5', resCount >= 5 ? 'ok' : (resCount >= 3 ? 'warn' : 'bad'),
      'لازم خمس أبحاث معنونة «البحث الأول» … «البحث الخامس»، كل واحد لطالب مختلف وصفحتين على الأقل.');

    var hasConc = /الخاتمة|خاتمة|النتائج والتوصيات/.test(t);
    push('الخاتمة', hasConc ? 'موجودة' : 'ناقصة', hasConc ? 'ok' : 'bad',
      'ضيف خاتمة نص صفحة: أهم النتائج + توصيتين على الأقل، وربطها بالسؤال الرئيسي.');

    var hasRefs = /المراجع|المصادر|قائمة المراجع/.test(t);
    push('قسم المراجع', hasRefs ? 'موجود' : 'ناقص', hasRefs ? 'ok' : 'bad',
      'ضيف صفحة مراجع في الآخر، مرقّمة، وكل مرجع فيه: العنوان، الموقع، السنة، واللينك.');

    var links = (t.match(/https?:\/\/[^\s)»"'،]+/g) || []).length;
    push('لينكات حقيقية في المراجع', links + ' لينك', links >= 3 ? 'ok' : (links >= 1 ? 'warn' : 'bad'),
      'كل مرجع لازم يكون عليه لينك شغال. 3 لينكات على الأقل — تقدر تجيبهم من تاب الورقة (قسم المصادر).');

    var score = rows.reduce(function (a, r) { return a + (r.status === 'ok' ? 1 : r.status === 'warn' ? 0.5 : 0); }, 0);
    var pct = Math.round((score / rows.length) * 100);
    return { rows: rows, pct: pct, words: words, pages: pages };
  }

  function renderCheck(result) {
    el.checkResult.innerHTML = '';
    var score = mk('div', 'check-score');
    var ring = mk('div', 'score-ring');
    ring.style.setProperty('--p', String(result.pct));
    ring.appendChild(mk('b', null, result.pct + '%'));
    score.appendChild(ring);

    var txt = mk('div');
    var okCount = result.rows.filter(function (r) { return r.status === 'ok'; }).length;
    var badCount = result.rows.filter(function (r) { return r.status === 'bad'; }).length;
    var verdict = result.pct >= 90 ? 'جاهز للتسليم' : (result.pct >= 60 ? 'قريب — ناقص شوية' : 'لسه محتاج شغل');
    txt.appendChild(mk('h3', null, verdict));
    txt.appendChild(mk('p', null, okCount + ' من ' + result.rows.length + ' ضوابط مظبوطة' +
      (badCount ? ' · ' + badCount + ' بند لازم يتصلح' : '') +
      ' · ' + num(result.words) + ' كلمة (≈ ' + result.pages + ' صفحة)'));
    score.appendChild(txt);
    el.checkResult.appendChild(score);

    result.rows.forEach(function (r) {
      var row = mk('div', 'check-row ' + r.status);
      row.appendChild(mk('span', 'check-icon', r.status === 'ok' ? '✓' : (r.status === 'warn' ? '!' : '✕')));
      var body = mk('div');
      var line = mk('div', 'check-line');
      line.appendChild(mk('b', null, r.title));
      line.appendChild(mk('span', 'check-val', r.value));
      body.appendChild(line);
      if (r.fix) body.appendChild(mk('p', 'check-fix', r.fix));
      row.appendChild(body);
      el.checkResult.appendChild(row);
    });
  }

  el.btnCheck.addEventListener('click', function () {
    var text = el.checkText.value.trim();
    if (!text) { el.checkNote.textContent = 'الصق نص البحث الأول.'; el.checkText.focus(); return; }
    renderCheck(runCheck(text));
    el.checkNote.textContent = 'اتدقّق في المتصفح — مفيش حاجة اتبعتت لأي مكان.';
  });

  el.btnCheckClear.addEventListener('click', function () {
    el.checkText.value = '';
    el.checkResult.innerHTML = '';
    el.checkNote.textContent = '';
    el.checkText.focus();
  });

  /* ---------- أسئلة المناقشة ---------- */
  var QA_SCHEMA = {
    type: 'object',
    properties: {
      qa: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            q: { type: 'string', description: 'سؤال متوقع من لجنة المناقشة' },
            a: { type: 'string', description: 'إجابة قصيرة من محتوى البحث' }
          },
          required: ['q', 'a']
        }
      }
    },
    required: ['qa']
  };

  function buildQaPrompt(plan) {
    var lines = ['دي خطة بحث مدرسي:', 'العنوان: ' + plan.title, 'السؤال الرئيسي: ' + plan.mainQuestion, ''];
    plan.researches.forEach(function (r, i) {
      lines.push('البحث ' + (ORDINALS[i] || i + 1) + ': ' + r.title);
      if (r.question) lines.push('  سؤاله: ' + r.question);
      if (r.points && r.points.length) lines.push('  محاوره: ' + r.points.join(' / '));
    });
    lines.push('');
    lines.push('المطلوب: 20 سؤال متوقع من لجنة المناقشة على البحث ده بالظبط، وكل سؤال معاه إجابة قصيرة (2 إلى 4 سطور) مستخرجة من محاور الخطة نفسها.');
    lines.push('نوّع الأسئلة: المنهجية، اختيار المصادر، المفاهيم الأساسية، النتائج والتوصيات، وليه اخترت الموضوع.');
    lines.push('ممنوع تخترع أرقام أو إحصاءات أو مصادر. لو الإجابة محتاجة رقم مش موجود، اكتب إنها محتاجة رجوع للمصدر بدل ما تخترع.');
    lines.push('بالعربي الفصيح، من غير مقدمات.');
    return lines.join('\n');
  }

  function renderQA(qa) {
    var old = $('qaSection');
    if (old) old.remove();
    var list = mk('div', 'qa-list');
    qa.forEach(function (item, i) {
      var row = mk('div', 'qa-item');
      var q = mk('div', 'qa-q');
      q.appendChild(mk('span', null, pad2(i + 1)));
      q.appendChild(mk('b', null, item.q));
      row.appendChild(q);
      row.appendChild(mk('p', 'qa-a', item.a));
      list.appendChild(row);
    });
    var sec = sectionNode(7, 'أسئلة المناقشة المتوقعة', list, qa.length + ' سؤال');
    sec.id = 'qaSection';
    el.sheetBody.appendChild(sec);
    on(sec);
    return sec;
  }

  function updateSavedQA() {
    if (!state.currentId || !state.plan) return;
    var list = loadPlans(), changed = false;
    list.forEach(function (p) {
      if (p.id === state.currentId) { p.plan = state.plan; changed = true; }
    });
    if (changed) store.set(LS_PLANS, JSON.stringify(list));
  }

  var qaBusy = false;
  el.btnQA.addEventListener('click', async function () {
    if (qaBusy) return;
    if (!state.plan) { toast('ابني خطة الأول.', true); return; }
    if (state.plan.qa && state.plan.qa.length) {
      var sec = $('qaSection');
      if (sec) sec.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' });
      return;
    }
    if (!geminiKey()) { openSettings(); toast('محتاج مفتاح Gemini الأول — من الإعدادات.', true); return; }
    qaBusy = true;
    var label = el.btnQA.childNodes[el.btnQA.childNodes.length - 1];
    var oldText = label.textContent;
    label.textContent = ' بيتجهّز…';
    el.btnQA.disabled = true;
    try {
      var payload = {
        systemInstruction: { parts: [{ text: 'أنت مدرّس خبير في مناقشة أبحاث المدارس المصرية. أسئلتك دقيقة، وإجاباتك قصيرة من محتوى البحث نفسه.' }] },
        contents: [{ role: 'user', parts: [{ text: buildQaPrompt(state.plan) }] }],
        generationConfig: { responseMimeType: 'application/json', responseJsonSchema: QA_SCHEMA, maxOutputTokens: 6144 }
      };
      var data = await postGemini(payload, modelId());
      var raw = extractJson(data);
      var qa = (raw && raw.qa ? raw.qa : []).map(function (x) {
        return { q: String((x && x.q) || '').trim(), a: String((x && x.a) || '').trim() };
      }).filter(function (x) { return x.q && x.a; }).slice(0, 20);
      if (!qa.length) throw new AppError('مفيش أسئلة في الرد. جرّب تاني.');
      state.plan.qa = qa;
      renderQA(qa);
      updateSavedQA();
      toast('20 سؤال اتحفظوا مع الخطة.');
    } catch (err) {
      toast((err && err.userMessage) || 'مقدرتش أطلع الأسئلة. جرّب تاني.', true);
    } finally {
      qaBusy = false;
      el.btnQA.disabled = false;
      label.textContent = oldText;
    }
  });

  /* --------------------------------------------------------- المثال */
  var DEMO = {
    topic: 'أثر الذكاء الاصطناعي على سوق العمل في مصر',
    meta: { system: 'bac', subject: 'programming', grade: 'الثاني الثانوي', pages: '16', lang: 'ar' },
    plan: {
      title: 'أثر الذكاء الاصطناعي على سوق العمل في مصر',
      mainQuestion: 'إزاي بيغيّر الذكاء الاصطناعي شكل الوظائف المطلوبة في السوق المصري، وإيه اللي الطالب يقدر يعمله عشان يلحق التغيير ده؟',
      scopeNote: 'البحث بيركّز على الوظائف المكتبية والخدمية في مصر خلال آخر خمس سنين، ومش بيتناول الجانب التشريعي ولا العسكري.',
      introduction: [
        'الذكاء الاصطناعي بقى جزء من شغل الشركات والمكاتب في مصر، مش حاجة في الأفلام.',
        'البحث بيسأل: إيه الوظائف اللي بتتغير فعلاً، وإيه المهارات الجديدة اللي السوق بيطلبها.',
        'بيركّز على خمس زوايا: الوظائف المعرضة للتغيير، المهارات الجديدة، فرق بين الخريج والموظف القديم، القطاع الخاص مقابل الحكومي، والمبادرات الرسمية.',
        'منهج البحث: قراءة مصادر منشورة ومقارنة تقارير، من غير استبيان ميداني.',
        'الهدف: خطة عملية للطالب يعرف يذاكر إيه في السنتين الجايين.'
      ],
      researches: [
        {
          title: 'الوظائف اللي الذكاء الاصطناعي بيغيّرها فعلاً في مصر',
          question: 'إيه أكتر الوظائف اللي اتأثرت في السوق المصري، وإزاي اتغير شكلها؟',
          points: [
            'خدمة العملاء والدعم الفني: الشات بوت بدأ ياخد الاستفسارات المتكررة.',
            'الترجمة والتحرير: الأدوات بقت بتعمل مسودة، والمراجع البشري بقى هو المطلوب.',
            'المحاسبة وإدخال البيانات: المهام المتكررة بتتأتمت، والتحليل هو اللي بيفضل.',
            'التصميم والتصوير: أدوات التوليد بقت مساعدة سريعة، والذوق والمتابعة هما الفرق.',
            'الوظائف اللي لسه صعب تتأتمت: الصيانة، التمريض، التدريس، والحرف اليدوية.'
          ]
        },
        {
          title: 'المهارات الجديدة اللي السوق بقى بيطلبها',
          question: 'إيه المهارات اللي بقت مطلوبة في نفس الوظائف بعد دخول الذكاء الاصطناعي؟',
          points: [
            'استخدام أدوات الذكاء الاصطناعي نفسها في الشغل اليومي (كتابة، تحليل، تلخيص).',
            'التحليل واتخاذ القرار: فهم الأرقام وقراءة النتائج بدل تنفيذ خطوات.',
            'المهارات الإنسانية: البيع، التفاوض، إدارة الفريق، والتعامل مع العميل الغاضب.',
            'الأمان والخصوصية: معرفة إيه اللي ينفع يتحط في أداة وإيه اللي ممنوع.',
            'التعلم المستمر: مهارة إنك تتعلم أداة جديدة كل شهور بقت جزء من الوظيفة.'
          ]
        },
        {
          title: 'الخريج الجديد مقابل الموظف اللي عنده خبرة',
          question: 'مين أكتر اللي بيتأثر: اللي لسه متخرج ولا اللي عنده سنين خبرة؟',
          points: [
            'الخريج الجديد بيتأثر في المهام المكتبية البسيطة اللي كان بيدخل بيها السوق.',
            'الموظف صاحب الخبرة بيتأثر في الجزء التنفيذي، لكن خبرته في القرار بتحميه.',
            'الفجوة الحقيقية في المهارات: الاتنين محتاجين تدريب على الأدوات، مش على التخصص.',
            'الشهادة لوحدها بقت أضعف من ملف أعمال صغير بيوري شغل حقيقي.',
            'التوصية: مشروع تخرج أو تدريب عملي بيوزن أكتر من كورس إضافي.'
          ]
        },
        {
          title: 'القطاع الخاص والحكومي: مين أسرع في التبني؟',
          question: 'إيه الفرق بين القطاع الخاص والقطاع الحكومي في استخدام الذكاء الاصطناعي؟',
          points: [
            'الشركات الناشئة والخاصة بتجرب أدوات جديدة بسرعة لأن القرار مركزي.',
            'القطاع الحكومي بيتحرك أبطأ بسبب الإجراءات وحجم البيانات الحساسة.',
            'الشركات الكبيرة عندها ميزانية تدريب، والصغيرة عندها سرعة بس مش وقت تدريب.',
            'النتيجة: نفس الوظيفة في مكانين مختلفين بقى ليها وصف شغل مختلف.',
            'الفرصة: التدريب الحكومي المجاني بيوصل لفئات مش بتوصلها كورسات الشركات.'
          ]
        },
        {
          title: 'المبادرات الرسمية وخطة الطالب',
          question: 'إيه اللي بتعمله الجهات الرسمية والجامعات، وإيه اللي الطالب يعمله من دلوقتي؟',
          points: [
            'برامج تدريب مجانية في وزارة الاتصالات ومراكز الإبداع.',
            'تحديث مناهج بعض الكليات لإدخال أساسيات البيانات والذكاء الاصطناعي.',
            'مسابقات ومبادرات للطلاب بتدي شهادة وخبرة عملية مش مجرد كورس.',
            'خطة الطالب: مهارة تقنية واحدة + مهارة إنسانية واحدة + مشروع حقيقي في السنة.',
            'قياس التقدم كل ثلاثة شهور بملف أعمال، مش بعدد الكورسات.'
          ]
        }
      ],
      conclusion: [
        'الذكاء الاصطناعي مش بيشيل الوظائف كلها، بيشيل المهام المتكررة جواها.',
        'السوق المصري بيتحرك في الخدمات والمكاتب أسرع من الصناعة والقطاعات الحكومية.',
        'المهارة اللي بتفرق: إنك تستخدم الأداة وتفهم نتيجتها، مش إنك تحفظ خطواتها.',
        'التوصية الأساسية: تدريب عملي ومشروع حقيقي قبل التخرج.',
        'البحث القادم يقدر يكمل باستبيان ميداني على شركات في محافظة واحدة.'
      ],
      keywords: ['الذكاء الاصطناعي', 'سوق العمل'],
      searchQueries: [
        'أثر الذكاء الاصطناعي على الوظائف في مصر',
        'مستقبل سوق العمل المصري 2026',
        'AI impact on labour market Egypt',
        'skills demanded artificial intelligence jobs Egypt'
      ],
      timeline: [
        { period: 'اليوم 1-2', tasks: ['تثبيت السؤال الرئيسي وحدود البحث', 'تجميع 8 مصادر أولية'] },
        { period: 'الأسبوع الأول', tasks: ['كتابة المقدمة', 'البحث الأول والثاني'] },
        { period: 'الأسبوع التاني', tasks: ['البحث الثالث والرابع', 'مراجعة المصادر وتوثيق اللينكات'] },
        { period: 'الأسبوع التالت', tasks: ['البحث الخامس والخاتمة', 'تجهيز الفهرس والغلاف'] },
        { period: 'الأسبوع الرابع', tasks: ['مراجعة اللغة والتنسيق', 'تدقيق الضوابط قبل التسليم'] }
      ]
    }
  };

  /* ------------------------------------ 8ب. حزمة الفريق (ZIP) */
  function currentModel(extra) {
    var model = { plan: state.plan, cover: coverData(), sources: state.sources, form: null };
    try { model.form = readFollow(); } catch (e) { model.form = state.follow || null; }
    if (extra) Object.keys(extra).forEach(function (k) { model[k] = extra[k]; });
    return model;
  }

  async function exportBundle() {
    if (!state.plan) return;
    if (el.btnBundle) el.btnBundle.disabled = true;
    try {
      var model = currentModel();
      var form = model.form || {};
      var base = shortTitle(state.plan.title || state.topic);
      var files = [{ name: 'بحث ' + base + ' - البحث الكامل.docx', blob: buildDocxBlob(model) }];
      (form.students || []).forEach(function (st, i) {
        if (!st || !st.name) return;
        var m2 = currentModel({ solo: { student: st, index: i } });
        files.push({ name: 'بحث ' + base + ' - ' + shortTitle(st.name) + '.docx', blob: buildDocxBlob(m2) });
      });
      if (files.length === 1) {
        downloadBlob(files[0].blob, files[0].name);
        toast('مفيش أسماء طلبة في الاستمارة، فنزّل البحث الكامل بس.');
        return;
      }
      await loadScript(CDN.jszip);
      if (!window.JSZip) throw new Error('zip');
      var zip = new window.JSZip();
      files.forEach(function (f) { zip.file(f.name, f.blob); });
      var blob = await zip.generateAsync({ type: 'blob' });
      downloadBlob(blob, 'بحث ' + base + ' - حزمة الفريق.zip');
      toast('الحزمة نزلت: ' + files.length + ' ملف.');
    } catch (e) {
      toast('مقدرتش أعمل الحزمة — اتأكد من النت وجرّب تاني.', true);
    } finally {
      if (el.btnBundle) el.btnBundle.disabled = false;
    }
  }

  if (el.btnBundle) el.btnBundle.addEventListener('click', exportBundle);

  /* ------------------------------------------- 9. استمارة المتابعة */
  function followKey() { return state.plan && state.plan.demo ? 'demo' : (state.currentId || 'draft'); }

  function loadFollow() {
    var all = store.json(LS_FOLLOW, {}) || {};
    return all[followKey()] || null;
  }

  function saveFollow(data) {
    var all = store.json(LS_FOLLOW, {}) || {};
    all[followKey()] = data;
    var ok = store.set(LS_FOLLOW, JSON.stringify(all));
    if (el.formSaveState) el.formSaveState.textContent = ok ? 'اتحفظ ✓' : 'مساحة المتصفح مليانة';
  }

  function isoDate(d) {
    var m = String(d.getMonth() + 1), day = String(d.getDate());
    return d.getFullYear() + '-' + (m.length < 2 ? '0' + m : m) + '-' + (day.length < 2 ? '0' + day : day);
  }

  function pad5(a) {
    var out = Array.isArray(a) ? a.slice(0, 5) : [];
    while (out.length < 5) out.push('');
    return out.map(function (x) { return String(x || ''); });
  }

  function defaultFollow() {
    var plan = state.plan || {};
    var cover = coverData();
    var names = [cover.student, cover.student2, cover.student3, cover.student4, cover.student5]
      .map(function (n) { return (n || '').trim(); }).filter(function (n) { return !!n; });
    var start = new Date();
    var due = new Date(start.getTime() + 21 * 864e5);
    var researches = plan.researches || [];
    var students = [];
    for (var i = 0; i < 5; i++) {
      students.push({
        name: names[i] || '',
        group: '',
        mainQ: plan.mainQuestion || '',
        subQ: (researches[i] && researches[i].question) || '',
        tools: [],
        why: '',
        sample: '',
        sources: '',
        challenges: ''
      });
    }
    var stages = STAGES.map(function (name, i) {
      var s0 = new Date(start.getTime() + i * 3 * 864e5);
      var s1 = new Date(start.getTime() + (i * 3 + 3) * 864e5);
      return { name: name, start: isoDate(s0), due: isoDate(s1), state: STAGE_STATES[0] };
    });
    return {
      title: plan.title || state.topic || '',
      subject: subjectLabel(plan.subjectKey || el.subject.value),
      supervisor: cover.supervisor,
      teamCount: String(Math.max(names.length, parseInt(cover.count, 10) || 1)),
      school: cover.school,
      edu: cover.edu || '',
      start: isoDate(start),
      due: isoDate(due),
      mainQ: plan.mainQuestion || '',
      reasons: pad5(plan.formReasons),
      outcomes: pad5(plan.formOutcomes),
      students: students,
      stages: stages,
      reviewNotes: '',
      reviewFixes: ''
    };
  }

  function fieldRow(id, value, placeholder) {
    var wrap = mk('label', 'f-field');
    wrap.appendChild(mk('span', null, placeholder));
    var inp = mk('input');
    inp.type = 'text';
    inp.id = id;
    inp.value = value || '';
    inp.maxLength = 300;
    wrap.appendChild(inp);
    return wrap;
  }

  function pointRow(container, id, idx, value) {
    var row = mk('div', 'f-point');
    row.appendChild(mk('b', null, arNum(idx + 1)));
    var inp = mk('input');
    inp.type = 'text';
    inp.id = id;
    inp.value = value || '';
    inp.maxLength = 300;
    inp.placeholder = 'اكتب النقطة ' + arNum(idx + 1) + '…';
    row.appendChild(inp);
    container.appendChild(row);
  }

  function renderFollow(force) {
    if (!el.formPanel) return;
    var data = (!force && loadFollow()) || defaultFollow();
    state.follow = data;

    el.fTitle.value = data.title;
    el.fSubject.value = data.subject;
    el.fSupervisor.value = data.supervisor;
    el.fTeamCount.value = data.teamCount;
    el.fSchool.value = data.school;
    el.fEdu.value = data.edu;
    el.fStart.value = data.start;
    el.fDue.value = data.due;
    el.fMainQ.value = data.mainQ;
    el.fReviewNotes.value = data.reviewNotes || '';
    el.fReviewFixes.value = data.reviewFixes || '';

    el.fReasons.innerHTML = '';
    el.fOutcomes.innerHTML = '';
    for (var i = 0; i < 5; i++) {
      pointRow(el.fReasons, 'fReason' + (i + 1), i, data.reasons[i]);
      pointRow(el.fOutcomes, 'fOutcome' + (i + 1), i, data.outcomes[i]);
    }

    el.fSubQ.innerHTML = '';
    data.students.forEach(function (st, i) {
      var row = mk('div', 'f-subq-row');
      var nameWrap = mk('label', 'f-subq-name');
      nameWrap.appendChild(mk('i', null, arNum(i + 1)));
      var nm = mk('input');
      nm.type = 'text';
      nm.id = 'fSubName' + (i + 1);
      nm.value = st.name || '';
      nm.placeholder = 'اسم الطالب ' + arNum(i + 1);
      nm.maxLength = 60;
      nameWrap.appendChild(nm);
      row.appendChild(nameWrap);
      var q = mk('input');
      q.type = 'text';
      q.id = 'fSubQ' + (i + 1);
      q.value = st.subQ || '';
      q.placeholder = 'السؤال الفرعي المسؤول عنه';
      q.maxLength = 300;
      row.appendChild(q);
      el.fSubQ.appendChild(row);
    });

    el.fIndividual.innerHTML = '';
    data.students.forEach(function (st, i) {
      el.fIndividual.appendChild(studentBlock(st, i));
    });

    el.fTimeline.innerHTML = '';
    var head = mk('div', 'f-stage');
    ['المرحلة', 'موعد البدء', 'موعد التسليم', 'حالة التنفيذ'].forEach(function (t) {
      head.appendChild(mk('span', 'f-stage-head', t));
    });
    el.fTimeline.appendChild(head);
    data.stages.forEach(function (sg, i) {
      var row = mk('div', 'f-stage');
      row.appendChild(mk('span', 'f-stage-name', arNum(i + 1) + '. ' + sg.name));
      var s1 = mk('input'); s1.type = 'date'; s1.id = 'fStageStart' + (i + 1); s1.value = sg.start || '';
      var s2 = mk('input'); s2.type = 'date'; s2.id = 'fStageDue' + (i + 1); s2.value = sg.due || '';
      var sel = mk('select'); sel.id = 'fStageState' + (i + 1);
      STAGE_STATES.forEach(function (v) {
        var o = mk('option', null, v);
        o.value = v;
        if (v === sg.state) o.selected = true;
        sel.appendChild(o);
      });
      row.appendChild(s1); row.appendChild(s2); row.appendChild(sel);
      el.fTimeline.appendChild(row);
    });

    if (el.formMeta) {
      el.formMeta.innerHTML = '';
      var bits = [];
      if (data.title) bits.push(data.title);
      if (data.subject) bits.push(data.subject);
      bits.push(data.teamCount + ' أعضاء');
      bits.forEach(function (b) { el.formMeta.appendChild(mk('span', null, b)); });
    }
  }

  function studentBlock(st, i) {
    var box = mk('div', 'f-student');
    var head = mk('button', 'f-student-head');
    head.type = 'button';
    head.appendChild(mk('b', null, 'الطالب ' + arNum(i + 1)));
    head.appendChild(mk('span', null, st.name || 'من غير اسم'));
    var chev = mk('i', null, '▾');
    head.appendChild(chev);
    box.appendChild(head);

    var body = mk('div', 'f-student-body');
    body.hidden = i !== 0;

    body.appendChild(fieldRow('fStGroup' + (i + 1), st.group, 'اسم المجموعة'));
    body.appendChild(fieldRow('fStSubQ' + (i + 1), st.subQ, 'السؤال الفرعي المسؤول عنه'));

    var toolsWrap = mk('div', 'f-field f-wide');
    toolsWrap.appendChild(mk('span', null, 'أدوات جمع البيانات'));
    var chips = mk('div', 'f-chips');
    TOOLS.forEach(function (t, ti) {
      var chip = mk('button', 'f-chip', t);
      chip.type = 'button';
      chip.dataset.tool = t;
      chip.id = 'fTool' + (i + 1) + '_' + ti;
      chip.setAttribute('aria-pressed', (st.tools || []).indexOf(t) >= 0 ? 'true' : 'false');
      chips.appendChild(chip);
    });
    toolsWrap.appendChild(chips);
    body.appendChild(toolsWrap);

    body.appendChild(areaField('fStWhy' + (i + 1), st.why, 'مبررات اختيار الأدوات'));
    body.appendChild(areaField('fStSample' + (i + 1), st.sample, 'العينة أو الفترة الزمنية'));
    body.appendChild(areaField('fStSources' + (i + 1), st.sources, 'المصادر الأولية المقترحة'));
    body.appendChild(areaField('fStChallenges' + (i + 1), st.challenges, 'التحديات المحتملة وطريقة التغلب عليها'));

    box.appendChild(body);
    head.addEventListener('click', function () {
      body.hidden = !body.hidden;
      chev.textContent = body.hidden ? '▾' : '▴';
    });
    chips.addEventListener('click', function (e) {
      var chip = e.target.closest('.f-chip');
      if (!chip) return;
      chip.setAttribute('aria-pressed', chip.getAttribute('aria-pressed') === 'true' ? 'false' : 'true');
      scheduleFollowSave();
    });
    return box;
  }

  function areaField(id, value, label) {
    var wrap = mk('label', 'f-field f-wide');
    wrap.appendChild(mk('span', null, label));
    var ta = mk('textarea', 'f-area');
    ta.id = id;
    ta.rows = 2;
    ta.maxLength = 700;
    ta.value = value || '';
    wrap.appendChild(ta);
    return wrap;
  }

  function readFollow() {
    var data = state.follow || defaultFollow();
    data.title = el.fTitle.value.trim();
    data.subject = el.fSubject.value.trim();
    data.supervisor = el.fSupervisor.value.trim();
    data.teamCount = el.fTeamCount.value.trim() || '1';
    data.school = el.fSchool.value.trim();
    data.edu = el.fEdu.value.trim();
    data.start = el.fStart.value;
    data.due = el.fDue.value;
    data.mainQ = el.fMainQ.value.trim();
    data.reviewNotes = el.fReviewNotes.value.trim();
    data.reviewFixes = el.fReviewFixes.value.trim();

    data.reasons = [1, 2, 3, 4, 5].map(function (n) { var f = $('fReason' + n); return f ? f.value.trim() : ''; });
    data.outcomes = [1, 2, 3, 4, 5].map(function (n) { var f = $('fOutcome' + n); return f ? f.value.trim() : ''; });

    data.students = data.students.map(function (st, i) {
      var n = i + 1;
      var nm = $('fSubName' + n), q = $('fSubQ' + n);
      var chips = document.querySelectorAll('#fIndividual .f-student');
      var block = chips[i];
      var tools = [];
      if (block) {
        block.querySelectorAll('.f-chip').forEach(function (c) {
          if (c.getAttribute('aria-pressed') === 'true') tools.push(c.dataset.tool);
        });
      }
      function val(id) { var f = $(id); return f ? f.value.trim() : ''; }
      return {
        name: nm ? nm.value.trim() : st.name,
        group: val('fStGroup' + n),
        mainQ: data.mainQ,
        subQ: q ? q.value.trim() : st.subQ,
        tools: tools,
        why: val('fStWhy' + n),
        sample: val('fStSample' + n),
        sources: val('fStSources' + n),
        challenges: val('fStChallenges' + n)
      };
    });

    data.stages = data.stages.map(function (sg, i) {
      var n = i + 1;
      function val(id) { var f = $(id); return f ? f.value : ''; }
      return {
        name: sg.name,
        start: val('fStageStart' + n),
        due: val('fStageDue' + n),
        state: val('fStageState' + n) || STAGE_STATES[0]
      };
    });

    state.follow = data;
    return data;
  }

  var followTimer = null;
  function scheduleFollowSave() {
    if (followTimer) clearTimeout(followTimer);
    followTimer = setTimeout(function () {
      if (!state.plan) return;
      saveFollow(readFollow());
    }, 500);
  }

  if (el.formPanel) {
    el.formPanel.addEventListener('input', scheduleFollowSave);
    el.formPanel.addEventListener('change', scheduleFollowSave);
  }
  if (el.tabForm) {
    el.tabForm.addEventListener('click', function () {
      if (!state.plan) return;
      renderFollow(false);
      showTab('form');
    });
  }
  if (el.btnFormReset) {
    el.btnFormReset.addEventListener('click', function () {
      renderFollow(true);
      saveFollow(readFollow());
      toast('الاستمارة رجعت لبيانات الخطة.');
    });
  }

  /* ------------------------------------------------------------ إقلاع */
  document.documentElement.classList.toggle('hide-volt-print', !VOLT_PRINT);
  syncKeyDot();
  restoreForm();
  syncSystemFields();
  syncTrackField();
  bindEmptyState();
  renderPlansCount();
  prepareSources();

  if (/[?&]settings(=1)?(&|$)/.test(location.search)) setTimeout(openSettings, 400);
  if (/[?&]plans(=1)?(&|$)/.test(location.search)) setTimeout(openPlans, 400);
  if (/[?&]demo(=1)?(&|$)/.test(location.search)) {
    setTimeout(function () { if ($('btnDemo')) startDemo(); }, 350);
  }
  if (!geminiKey()) {
    setTimeout(function () {
      if (!geminiKey()) toast('ابدأ بمفتاح Gemini من الإعدادات — بيتحفظ على جهازك بس.');
    }, 1600);
  }
})();
