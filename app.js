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
  var LS_AI_FORM = 'mihbara.aiForm';

  var STAGES = [
    'التهيئة وإعداد الخطة',
    'جمع المادة العلمية',
    'التغذية الراجعة والتطبيق الميداني',
    'التحليل والنتائج والتوصيات',
    'المنتج النهائي للبحث',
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

  /* سقف خرج الموديل: Gemini 4 Hydrogen بياخد 65,536 توكن في النداء العادي،
     وتوكنز التفكير بتتحسب من نفس السقف. عشان كده بننزّل مستوى التفكير لـ low
     في نداءات توليد النص، والباقي كله بيتساب للنص نفسه. */
  var MAX_OUT_TOKENS = 65536;
  var EXPAND_TOKENS = 4096;

  /* مفيش أي قيمة افتراضية هنا: اسم الطالب والمشرف والمدرسة والإدارة والعام الدراسي
     كلهم فاضيين، والمستخدم هو اللي بيكتبهم. */
  var COVER_DEFAULTS = {
    student: '',
    school: '',
    supervisor: '',
    year: '',
    org: 'kafr',
    rank: 'student',
    edu: '',
    count: '1',
    student2: '',
    student3: '',
    student4: '',
    student5: ''
  };

  var RANKS = [
    { id: 'student', label: 'طالب', prefix: 'إعداد الطالب', plural: 'إعداد الطلاب', degree: '' },
    { id: 'master', label: 'باحث ماجستير', prefix: 'إعداد الباحث', plural: 'إعداد الباحثين', degree: 'رسالة مقدمة لنيل درجة الماجستير' },
    { id: 'phd', label: 'باحث دكتوراه', prefix: 'إعداد الباحث', plural: 'إعداد الباحثين', degree: 'رسالة مقدمة لنيل درجة الدكتوراه' },
    { id: 'doctor', label: 'دكتور', prefix: 'إعداد الدكتور', plural: 'إعداد الدكتور', degree: '' },
    { id: 'teacher', label: 'معلم', prefix: 'إعداد المعلم', plural: 'إعداد المعلمين', degree: '' }
  ];

  // شكل الغلاف بيتحدد من اسم المدرسة/الجامعة نفسه (مفيش خانة تانية).
  function orgStyleFor(name) {
    var n = String(name || '');
    if (/أزهر|الازهر/.test(n)) return 'azhar';
    if (/جامعة|كلية|معهد|أكاديمية|اكاديمية/.test(n)) return 'university';
    return 'school';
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

  /* شكل المخرج: «official» = استمارة المشروع البحثي الوزارية (الافتراضي في البكالوريا)،
     «academic» = البحث الأكاديمي الحر بالشكل القديم. */
  var SHAPES = {
    official: { label: 'استمارة المشروع البحثي' },
    academic: { label: 'بحث أكاديمي حر' },
    booklet: { label: 'كراسة العربي (توجيه البحيرة)' },
    teacher: { label: 'ورقة المعلم (مقدمة · محتوى بمصادر · خاتمة)' },
    thesis: { label: 'بحث أكاديمي كامل (٥ فصول · ١٥–٢٥ صفحة)' },
    thesisMid: { label: 'بحث أكاديمي (٨–١٢ صفحة · للمدرسي)' },
    thesisLite: { label: 'بحث أكاديمي مخفف (٥–٨ صفحات)' }
  };

  function shapeDefaultFor(systemId) { return systemId === 'bac' ? 'official' : 'thesisMid'; }

  function shapeMode() {
    var v = el.shape ? el.shape.value : '';
    return SHAPES[v] ? v : 'academic';
  }

  /* الاستمارة الوزارية للبكالوريا بس؛ أي نظام تاني بيرجع للبحث الأكاديمي. */
  function officialMode() {
    return shapeMode() === 'official' && (el.system ? el.system.value : 'bac') === 'bac';
  }

  /* كراسة العربي (توجيه اللغة العربية بالبحيرة) — سبعة أقسام بترتيبها. */
  function bookletMode() { return shapeMode() === 'booklet'; }

  /* ورقة المعلم: غلاف + مقدمة + محتوى بمصدر تحت كل فقرة + خاتمة + مراجع. */
  function teacherMode() { return shapeMode() === 'teacher'; }

  /* الشكلان الأكاديميان: كامل (٥ فصول بهيكل الرسالة) ومخفف (بدون فصل الإحصاء). */
  function thesisMode() { var m = shapeMode(); return m === 'thesis' || m === 'thesisMid' || m === 'thesisLite'; }
  function thesisKind() { var m = shapeMode(); return m === 'thesis' ? 'full' : (m === 'thesisMid' ? 'mid' : 'lite'); }
  function thesisFull() { return thesisKind() === 'full'; }

  /* سويتش «مصدر تحت كل فقرة» — بيتحكم في سطر المصدر في كل الأوضاع. */
  var LS_SRC_UNDER = 'mihbara.srcUnder';
  function srcUnderEnabled() {
    var v = store.get(LS_SRC_UNDER, null);
    if (v === null || v === '') return true;
    return v !== '0';
  }

  /* نص زرار التنزيل من غير ما نلمس الأيقونة اللي جواه. */
  function setBtnLabel(btn, text) {
    if (!btn) return;
    for (var i = btn.childNodes.length - 1; i >= 0; i--) {
      if (btn.childNodes[i].nodeType === 3) { btn.childNodes[i].nodeValue = text; return; }
    }
  }

  /* شريط اختيار الطالب في وضع «ورقة المعلم» (ملف لكل طالب أو ملف واحد للفريق). */
  function syncTeacherBar(plan) {
    var bar = $('teacherBar'), sel = $('teacherStudent');
    if (!bar || !sel) return;
    if (!teacherMode()) { bar.hidden = true; return; }
    var team = officialTeam(plan);
    sel.innerHTML = '';
    var all = document.createElement('option');
    all.value = ''; all.textContent = 'كل الفريق (ملف واحد)';
    sel.appendChild(all);
    team.forEach(function (st, i) {
      var o = document.createElement('option');
      o.value = String(i);
      o.textContent = st.name || ('الطالب ' + (ORDINALS[i] || arNum(i + 1)));
      sel.appendChild(o);
    });
    if (state.teacherStudent === undefined) state.teacherStudent = 0;
    if (state.teacherStudent === '' || state.teacherStudent == null) sel.value = '';
    else sel.value = String(Math.min(Number(state.teacherStudent), team.length - 1));
    bar.hidden = false;
  }

  function syncShapeLabels(mode) {
    var isOfficial = mode === 'official' || mode === true;
    var isBooklet = mode === 'booklet';
    var isTeacher = mode === 'teacher';
    var tab = isOfficial ? 'الاستمارة' : (isBooklet ? 'الكراسة' : (isTeacher ? 'الورقة' : 'البحث'));
    var word = isOfficial ? 'نزّل الاستمارة (Word)' : (isBooklet ? 'نزّل الكراسة (Word)' : (isTeacher ? 'نزّل الورقة (Word)' : 'نزّل البحث (Word)'));
    if (el.tabResearch) el.tabResearch.textContent = tab;
    setBtnLabel(el.btnWordResearch, word);
    var more = $('btnResearchMore');
    if (more) more.setAttribute('aria-label', 'صيغ تنزيل ' + tab);
  }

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
    shape: $('shape'), shapeWrap: $('shapeWrap'),
    subject: $('subject'), grade: $('grade'), pages: $('pages'), wordsTarget: $('wordsTarget'), lang: $('lang'), srcUnderToggle: $('srcUnderToggle'),
    steps: $('steps'), sheet: $('sheet'), sheetTitle: $('sheetTitle'), sheetMeta: $('sheetMeta'),
    sheetBody: $('sheetBody'), sheetTools: $('sheetTools'), emptyState: $('emptyState'), btnDemo: $('btnDemo'),
    btnWord: $('btnWord'), btnWordResearch: $('btnWordResearch'), shareConfirm: $('shareConfirm'),
    btnShareNames: $('btnShareNames'), btnShareAnon: $('btnShareAnon'), btnShareCancel: $('btnShareCancel'), btnAgain: $('btnAgain'), btnReset: $('btnReset'),
    btnSettings: $('btnSettings'), keyDot: $('keyDot'),
    btnPlans: $('btnPlans'), plansCount: $('plansCount'), plansDrawer: $('plansDrawer'),
    plansScrim: $('plansScrim'), btnClosePlans: $('btnClosePlans'), plansList: $('plansList'), plansFoot: $('plansFoot'),
    modal: $('settingsModal'), geminiKey: $('geminiKey'), tavilyKey: $('tavilyKey'), model: $('model'),
    aiFormToggle: $('aiFormToggle'),
    coverStudent: $('coverStudent'), coverSchool: $('coverSchool'), coverSupervisor: $('coverSupervisor'), coverYear: $('coverYear'),
    coverCount: $('coverCount'),
    coverStudent2: $('coverStudent2'), coverStudent3: $('coverStudent3'), coverStudent4: $('coverStudent4'), coverStudent5: $('coverStudent5'),
    coverRank: $('coverRank'), coverEdu: $('coverEdu'), voltBlock: $('voltBlock'),
    tabForm: $('tabForm'), formPanel: $('formPanel'), formMeta: $('formMeta'), formSaveState: $('formSaveState'),
    fTitle: $('fTitle'), fSubject: $('fSubject'), fSupervisor: $('fSupervisor'), fTeamCount: $('fTeamCount'),
    fSchool: $('fSchool'), fEdu: $('fEdu'), fStart: $('fStart'), fDue: $('fDue'), fMainQ: $('fMainQ'), fGroup: $('fGroup'), fClass: $('fClass'),
    fReasons: $('fReasons'), fOutcomes: $('fOutcomes'), fSubQ: $('fSubQ'), fIndividual: $('fIndividual'),
    fTimeline: $('fTimeline'), fReviewNotes: $('fReviewNotes'), fReviewFixes: $('fReviewFixes'),
    btnFormReset: $('btnFormReset'), btnBundle: $('btnBundle'), btnSlides: $('btnSlides'),
    btnShare: $('btnShare'), shareBanner: $('shareBanner'), shareBannerNote: $('shareBannerNote'),
    btnSaveSettings: $('btnSaveSettings'), btnCloseSettings: $('btnCloseSettings'),
    btnClearGemini: $('btnClearGemini'), btnClearTavily: $('btnClearTavily'),
    saveState: $('saveState'), toast: $('toast')
  };

  var state = { busy: false, plan: null, topic: '', demo: false, sources: null, cover: null, readOnly: false, sharedForm: null, sharedMeta: null };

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

  /* خيار الإعدادات: هل استمارة الإفصاح تتحط في ملف البحث ولا لأ. مفعّلة افتراضيًا. */
  function aiFormEnabled() {
    var v = store.get(LS_AI_FORM, null);
    if (v === null || v === '') return true;
    return v !== '0';
  }
  /* بيخفي قسم الاستمارة وفهارسها من ورقة الشاشة ومن الطباعة، والملف بيتحكم فيه وقت التصدير. */
  function applyAiFormClass() {
    document.documentElement.classList.toggle('ai-form-off', !aiFormEnabled());
  }
  /* لو الاستمارة مقفولة، أي سطر في نص الخطة بيشاور عليها بيتحوّل لصيغة محايدة. */
  function aiRefText(t) {
    var s = String(t == null ? '' : t);
    if (!s || s.indexOf('استمارة الإفصاح') < 0 || aiFormEnabled()) return s;
    return s.replace(/\s*مذكورة في استمارة الإفصاح/g, ' مذكورة في تقرير الفريق')
      .replace(/استمارة الإفصاح/g, 'تقرير الفريق');
  }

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
      abstract: { type: 'string', description: 'ملخص من 3 إلى 5 جمل: المشكلة، الطريقة، أهم نتيجة، التوصية' },
      introduction: { type: 'array', items: { type: 'string' }, description: '3 إلى 5 فقرات للمقدمة' },
      problem: { type: 'string', description: 'مشكلة البحث في جملتين' },
      importance: { type: 'array', items: { type: 'string' }, description: '2 إلى 4 نقاط لأهمية البحث' },
      questions: { type: 'array', items: { type: 'string' }, description: '3 إلى 5 أسئلة بحثية فرعية' },
      objectives: { type: 'array', items: { type: 'string' }, description: '3 إلى 5 أهداف تبدأ بفعل' },
      hypotheses: { type: 'array', items: { type: 'string' }, description: '2 إلى 4 فرضيات قابلة للاختبار' },
      researches: {
        type: 'array',
        description: 'خمسة محاور بحثية بالظبط، كل محور لطالب ولسؤال فرعي',
        items: {
          type: 'object',
          properties: {
            title: { type: 'string', description: 'عنوان المحور' },
            question: { type: 'string', description: 'السؤال الفرعي لهذا المحور' },
            years: { type: 'string', description: 'المدى الزمني اللي بيغطيه المحور، مثال: 2015-2020' },
            points: { type: 'array', items: { type: 'string' }, description: '4 إلى 5 نقاط' }
          },
          required: ['title', 'question', 'points']
        }
      },
      methodology: {
        type: 'object',
        description: 'المنهجية وإجراءات الدراسة',
        properties: {
          approach: { type: 'string', description: 'اسم المنهج، مثال: المنهج الوصفي التحليلي الوثائقي' },
          tools: { type: 'array', items: { type: 'string' }, description: '2 إلى 4 أدوات جمع بيانات' },
          sample: { type: 'string', description: 'العينة أو مجتمع الدراسة أو الفترة الزمنية' },
          ethics: { type: 'array', items: { type: 'string' }, description: '2 إلى 4 ضوابط أخلاقية' }
        },
        required: ['approach', 'tools', 'ethics']
      },
      results: { type: 'array', items: { type: 'string' }, description: '3 إلى 6 نتائج' },
      resultsMatrix: {
        type: 'array',
        description: '3 إلى 5 صفوف لمصفوفة النتائج، كل صف مربوط بمحور',
        items: {
          type: 'object',
          properties: {
            axis: { type: 'string', description: 'اسم المحور' },
            finding: { type: 'string', description: 'النتيجة الأساسية في سطر' },
            evidence: { type: 'string', description: 'نوع الدليل اللي بيسند النتيجة: تقرير منشور، مقال، إحصاء رسمي — من غير أسماء مصادر مختلقة' }
          },
          required: ['axis', 'finding', 'evidence']
        }
      },
      discussion: { type: 'array', items: { type: 'string' }, description: '3 إلى 6 نقاط تحليل ومناقشة' },
      conclusion: { type: 'array', items: { type: 'string' }, description: '3 إلى 5 نقاط للاستنتاج' },
      recommendations: { type: 'array', items: { type: 'string' }, description: '3 إلى 5 توصيات عملية' },
      reflection: {
        type: 'object',
        description: 'التأمل الذاتي للفريق',
        properties: {
          lessons: { type: 'array', items: { type: 'string' }, description: '2 إلى 4 دروس مستفادة' },
          strengths: { type: 'array', items: { type: 'string' }, description: '2 إلى 4 جوانب قوة' },
          improvements: { type: 'array', items: { type: 'string' }, description: '2 إلى 4 جوانب تحسين مستقبلية' }
        },
        required: ['lessons', 'strengths', 'improvements']
      },
      unit: { type: 'string', description: 'الوحدة التعليمية من منهج المادة اللي الموضوع تابع لها' },
      concepts: { type: 'array', items: { type: 'string' }, description: '3 إلى 6 مفاهيم أساسية متضمنة في الموضوع' },
      generalGoal: { type: 'string', description: 'الهدف العام من البحث في جملة واحدة تبدأ بـ يهدف البحث إلى' },
      curves: { type: 'array', items: { type: 'string' }, description: '3 إلى 4 نقاط قراءة منحنيات: اتجاه المتغير وتفسيره من غير أرقام مخترعة' },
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
    required: ['title', 'mainQuestion', 'abstract', 'introduction', 'problem', 'questions', 'researches', 'methodology', 'results', 'conclusion', 'recommendations', 'timeline', 'searchQueries', 'unit', 'concepts', 'generalGoal', 'curves']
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
      '- abstract: ملخص من 3 إلى 5 جمل: المشكلة، الطريقة، أهم نتيجة، التوصية.',
      '- problem: مشكلة البحث في جملتين. importance: من 2 إلى 4 نقاط.',
      '- questions: من 3 إلى 5 أسئلة فرعية. objectives: من 3 إلى 5 أهداف تبدأ بفعل. hypotheses: من 2 إلى 4 فرضيات.',
      '- researches: خمسة محاور بالظبط (مش أقل ولا أكتر)، كل واحد لطالب مختلف، وكل واحد: عنوان + سؤال فرعي + مدى زمني + 4 إلى 5 نقاط مختصرة (سطر أو سطرين للنقطة — التفصيل بيتكتب بعد كده في نداء تاني).',
      '- methodology: اسم المنهج بالاسم (زي المنهج الوصفي التحليلي الوثائقي أو شبه التجريبي) + أدوات جمع البيانات + العينة أو الفترة + الضوابط الأخلاقية.',
      '- results: من 3 إلى 6 نتائج. resultsMatrix: من 3 إلى 5 صفوف تربط كل محور بنتيجته ونوع الدليل اللي بيسندها.',
      '- discussion: من 3 إلى 6 نقاط تحليل ومناقشة. conclusion: من 3 إلى 5 نقاط. recommendations: من 3 إلى 5 توصيات.',
      '- reflection: دروس مستفادة + جوانب قوة + جوانب تحسين مستقبلية (من 2 إلى 4 لكل واحد).',
      '- timeline: من 4 إلى 6 مراحل بفترات واقعية (اليوم 1-2، الأسبوع الأول…) وتوزّع المحاور الخمسة على المراحل.',
      '- keywords: من 2 إلى 4 مصطلحات قصيرة. searchQueries: من 4 إلى 6 استعلامات قصيرة (2 إلى 5 كلمات).',
      '- unit: الوحدة التعليمية من منهج المادة اللي الموضوع تابع لها (مثال: الوحدة الثانية — الذكاء الاصطناعي وتطبيقاته).',
      '- concepts: من 3 إلى 6 مفاهيم أساسية متضمنة في الموضوع، كل واحد مصطلح قصير.',
      '- generalGoal: الهدف العام من البحث في جملة واحدة تبدأ بـ «يهدف البحث إلى».',
      '- curves: من 3 إلى 4 نقاط «قراءة منحنيات»: كل نقطة تقرأ اتجاه المتغير اللي البحث بيقيسه (زيادة، ثبات، تراجع) وتفسّره، من غير أرقام مخترعة.',
      '- متخترعش أرقام ولا إحصاءات ولا أسماء مصادر ولا تواريخ مش مؤكدة. الخطة أسئلة ومحاور، مش وقائع. في evidence اكتب نوع الدليل بس (تقرير منشور، إحصاء رسمي، مقال) من غير اسم مصدر مختلق.',
      '- كل النصوص من غير Markdown ولا نجوم ولا شرطات في أول السطر.'
    ].join('\n');
  }

  function buildPrompt(topic, meta) {
    var subj = SUBJECTS[meta.subject] || SUBJECTS.general;
    var sys = SYSTEMS[meta.system] || SYSTEMS.bac;
    var rules = sys.rules;
    var pagesN = pageTarget();
    var tgt = wordTarget();
    var sizeLine = rules
      ? 'المطلوب: ' + sys.doc + ' من ' + pagesN + ' صفحة، والتقرير النهائي من ' + tgt.min + ' إلى ' + tgt.max +
        ' كلمة، مقسوم على خمسة أبحاث فردية متساوية في الطول.'
      : 'المطلوب: ' + sys.doc + ' من ' + pagesN + ' صفحة، والتقرير النهائي من ' + tgt.min + ' إلى ' + tgt.max +
        ' كلمة، مقسوم على خمسة أقسام بحث متوازنة.';
    var lines = [
      'الموضوع: ' + topic,
      'النظام التعليمي: ' + (meta.systemLabel || sys.label) + ' — نوع المستند: ' + sys.doc,
      meta.trackLabel ? ('المسار: ' + meta.trackLabel + ' (مواد التخصص المتقدمة: ' + meta.trackAdvanced + ') — اربط البحث بالمنهج ونواتج التعلم بتاعة المسار ده.') : '',
      'المادة: ' + subj.label,
      'الصف/السنة: ' + (meta.grade || 'الثاني الثانوي'),
      sizeLine,
      'هيكل البحث النهائي: ' + sys.structure + '.',
      'هيكل الورقة اللي بتتسلّم: ملخص، مقدمة ومشكلة البحث وأهميته، الأسئلة والأهداف والفرضيات، الإطار النظري على خمسة محاور، المنهجية والأدوات والضوابط الأخلاقية، عرض النتائج، التحليل والمناقشة، الاستنتاج والتوصيات والتأمل الذاتي، المراجع APA 7، استمارة الإفصاح عن استخدام أدوات الذكاء الاصطناعي.',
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
    var str = function (v) { return String(v == null ? '' : v).trim(); };
    var meth = p.methodology || {};
    var refl = p.reflection || {};
    return {
      title: str(p.title) || state.topic,
      mainQuestion: str(p.mainQuestion),
      scopeNote: str(p.scopeNote),
      unit: str(p.unit),
      concepts: strs(p.concepts),
      generalGoal: str(p.generalGoal),
      curves: strs(p.curves),
      abstract: str(p.abstract),
      introduction: strs(p.introduction),
      problem: str(p.problem),
      importance: strs(p.importance),
      questions: strs(p.questions),
      objectives: strs(p.objectives),
      hypotheses: strs(p.hypotheses),
      researches: arr(p.researches).map(function (r) {
        return {
          title: str(r && r.title),
          question: str(r && r.question),
          years: str(r && r.years),
          points: strs(r && r.points),
          body: strs(r && r.body),
          srcPicks: arr(r && r.srcPicks).map(function (x) { return Number(x) || 0; })
        };
      }).filter(function (r) { return r.title; }).slice(0, 5),
      methodology: {
        approach: str(meth.approach),
        tools: strs(meth.tools),
        sample: str(meth.sample),
        ethics: strs(meth.ethics)
      },
      results: strs(p.results),
      resultsMatrix: arr(p.resultsMatrix).map(function (r) {
        return { axis: str(r && r.axis), finding: str(r && r.finding), evidence: str(r && r.evidence) };
      }).filter(function (r) { return r.axis || r.finding; }).slice(0, 6),
      discussion: strs(p.discussion),
      conclusion: strs(p.conclusion),
      recommendations: strs(p.recommendations),
      reflection: {
        lessons: strs(refl.lessons),
        strengths: strs(refl.strengths),
        improvements: strs(refl.improvements)
      },
      keywords: strs(p.keywords),
      qa: arr(p.qa).map(function (x) {
        return { q: str(x && x.q), a: str(x && x.a) };
      }).filter(function (x) { return x.q; }),
      searchQueries: strs(p.searchQueries),
      timeline: arr(p.timeline).map(function (t) {
        return { period: str(t && t.period), tasks: strs(t && t.tasks) };
      }).filter(function (t) { return t.period || t.tasks.length; })
    };
  }

  function ensurePlanShape(plan) {
    if (!plan) return plan;
    var n = normalizePlan(plan);
    n.subjectKey = plan.subjectKey;
    n.grade = plan.grade;
    n.pages = plan.pages;
    n.demo = plan.demo;
    n.formReasons = plan.formReasons;
    n.formOutcomes = plan.formOutcomes;
    return n;
  }

  function requestPlan(topic, meta) {
    var payload = {
      systemInstruction: { parts: [{ text: buildSystemPrompt() }] },
      contents: [{ role: 'user', parts: [{ text: buildPrompt(topic, meta) }] }],
      generationConfig: {
        responseMimeType: 'application/json',
        responseJsonSchema: SCHEMA,
        maxOutputTokens: MAX_OUT_TOKENS,
        thinkingConfig: { thinkingLevel: 'low' }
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
        delete plain.generationConfig.thinkingConfig;
        plain.contents[0].parts[0].text += '\n\nرجّع JSON بس بالحقول دي: title, mainQuestion, scopeNote, abstract, introduction[], problem, importance[], questions[], objectives[], hypotheses[], researches[{title, question, years, points[]}], methodology{approach, tools[], sample, ethics[]}, results[], resultsMatrix[{axis, finding, evidence}], discussion[], conclusion[], recommendations[], reflection{lessons[], strengths[], improvements[]}, keywords[], searchQueries[], timeline[{period, tasks[]}].';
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
  /* --------------------------------------------------- 2b. توسيع الأبحاث */
  /* الخطة بتطلع نقاط مختصرة في نداء واحد، والتقرير لازم 3,000–5,000 كلمة.
     هنا بنعمل نداء لكل بحث يوسّعه لفقرات متصلة، والطول المطلوب بيتحسب من إعداد
     الطول ومن كلمات الخطة الفعلية — عشان الإجمالي يقرب من النص المستهدف. */
  var EXPAND_SYS = [
    'أنت «مِحبرة»، كاتب بحث أكاديمي مصري.',
    'بتكتب نص القسم اللي بيتطلب منك بس، بفقرات متصلة، بعربية فصحى واضحة.',
    'قواعد: من غير عناوين فرعية، من غير Markdown ولا نجوم ولا شرطات في أول السطر، من غير مقدمات ولا اعتذارات ولا خاتمة كلامية.',
    'متخترعش أرقام ولا إحصاءات ولا أسماء مصادر ولا تواريخ مش مؤكدة. لو محتاج دليل، اكتب نوعه بس (تقرير منشور، إحصاء رسمي، مقال).',
    'كل فقرة من 4 إلى 6 سطور، ومتكررش نفس الفكرة في أكتر من فقرة.'
  ].join('\n');

  function expandPrompt(plan, r, i, meta, words, continuation) {
    var subj = SUBJECTS[(plan && plan.subjectKey) || (meta && meta.subject)] || SUBJECTS.general;
    var pts = (r.points || []).map(function (p, k) { return '  ' + (k + 1) + '. ' + p; }).join('\n');
    return [
      'الموضوع العام: ' + (plan.title || (meta && meta.topic) || ''),
      'السؤال الرئيسي: ' + (plan.mainQuestion || ''),
      'المادة: ' + subj.label,
      'القسم رقم ' + (i + 1) + ' من خمسة: ' + (r.title || ''),
      'سؤال القسم: ' + (r.question || ''),
      'المدى الزمني: ' + (r.years || ''),
      'النقاط اللي لازم تتغطى:',
      pts,
      '',
      continuation ? 'القسم ده اتكتب قبل كده ومحتاج تكميل: كمّل بنفس الأسلوب من غير ما تعيد أي فكرة اتقالت.' : '',
      'اكتب نص القسم كامل في حدود ' + words + ' كلمة (من ' + Math.round(words * 0.9) + ' إلى ' + Math.round(words * 1.1) + ' كلمة)، مقسّم على 5 إلى 7 فقرات.',
      'رجّع JSON بس بالشكل ده: {"body": ["فقرة", "فقرة", ...]}'
    ].join('\n');
  }

  function requestExpand(plan, r, i, meta, words, continuation) {
    var payload = {
      systemInstruction: { parts: [{ text: EXPAND_SYS }] },
      contents: [{ role: 'user', parts: [{ text: expandPrompt(plan, r, i, meta, words, continuation) }] }],
      generationConfig: {
        responseMimeType: 'application/json',
        responseJsonSchema: {
          type: 'object',
          properties: { body: { type: 'array', items: { type: 'string' } } },
          required: ['body']
        },
        maxOutputTokens: EXPAND_TOKENS,
        thinkingConfig: { thinkingLevel: 'low' }
      }
    };
    return postGemini(payload, modelId()).then(function (data) {
      var raw = extractJson(data);
      var body = (raw && Array.isArray(raw.body) ? raw.body : [])
        .map(function (x) { return String(x == null ? '' : x).trim(); })
        .filter(Boolean);
      if (!body.length) throw new AppError('القسم رجع فاضي. جرّب تاني.');
      return body;
    });
  }

  function planWords(plan) {
    var parts = [plan.title, plan.abstract, plan.problem, plan.scopeNote, plan.generalGoal];
    ['introduction', 'importance', 'results', 'discussion', 'conclusion', 'recommendations', 'curves'].forEach(function (k) {
      parts = parts.concat(plan[k] || []);
    });
    (plan.researches || []).forEach(function (r) {
      parts = parts.concat([r.title, r.question], r.points || [], r.body || []);
    });
    return countWords(parts.join(' '));
  }

  function setExpandNote(text) {
    var span = el.steps ? el.steps.querySelector('li[data-step="expand"] span') : null;
    if (span) span.textContent = text;
  }

  async function expandResearches(plan, meta) {
    var list = plan.researches || [];
    if (!list.length) return plan;
    var tgt = wordTarget();
    if (teacherMode()) {
      setStep('expand', 'active');
      for (var ti = 0; ti < list.length; ti++) {
        setExpandNote('بنكتب زاوية ' + arNum(ti + 1) + ' من ' + arNum(list.length) + '…');
        try { list[ti].body = await requestExpand(plan, list[ti], ti, meta, 380, false); }
        catch (e) { if (window.console) console.warn('[مِحبرة] توسيع الزاوية فشل', e && e.userMessage); }
      }
      setStep('expand', 'done');
      setExpandNote('الزوايا جاهزة');
      return plan;
    }
    /* بنستهدف التلت الأول من المدى مش نصه: صفحات الطلاب والجداول والعناوين
       بتضيف كلمات مش موجودة في نص الخطة، فالرقم النهائي بيطلع أعلى من الحساب ده. */
    var goal = Math.round(tgt.min + (tgt.max - tgt.min) * 0.35);
    if (planWords(plan) >= goal) { setStep('expand', 'done'); setExpandNote('الخطة طويلة كفاية'); return plan; }
    setStep('expand', 'active');
    var failed = 0;
    /* جولة أولى بتوسّع الخمسة، وجولة تانية للتكميل بس لو الإجمالي لسه تحت الحد الأدنى. */
    for (var round = 0; round < 2; round++) {
      var have = planWords(plan);
      if (have >= goal || have >= tgt.max) break;
      if (round > 0 && have >= tgt.min) break;
      var per = Math.ceil((goal - have) / list.length);
      per = Math.max(round ? 150 : 350, Math.min(900, per));
      for (var i = 0; i < list.length; i++) {
        if (planWords(plan) >= tgt.max) break;
        setExpandNote('بنكتب البحث ' + arNum(i + 1) + ' من ' + arNum(list.length) + (round ? ' (تكميل)' : '') + '…');
        try {
          var more = await requestExpand(plan, list[i], i, meta, per, round > 0);
          list[i].body = (list[i].body || []).concat(more);
        } catch (e) {
          /* قسم واحد فشل مش بيوقف التقرير كله — بيفضل بنقاطه، والخطة بتطلع عادي */
          failed++;
          if (window.console) console.warn('[مِحبرة] توسيع القسم ' + (i + 1) + ' فشل', e && e.userMessage);
        }
      }
      if (failed) break;   /* لو فيه فشل، مش هنعيد جولة تانية */
    }
    setStep('expand', 'done');
    setExpandNote(failed ? ('الأبحاث جاهزة — ' + arNum(list.length - failed) + ' من ' + arNum(list.length)) : 'الأبحاث الخمسة جاهزة');
    if (failed) {
      toast(arNum(failed) + ' أقسام مطلعوش بالنص الكامل (غالبًا حصة المفتاح خلصت). التقرير جاهز بنقاطهم، ولو عايزهم كاملين جرّب «خطة تانية» بعد شوية.', true);
    }
    return plan;
  }

  function reduceMotion() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, reduceMotion() ? 0 : ms); }); }
  /* ------------------------- طبقة اتجاه النص (bidi) ------------------------- */
  var AR_RE = /[\u0600-\u06FF]/;
  var RLM = '\u200F', LRM = '\u200E';

  function arabizePunct(s) {
    var out = '';
    for (var i = 0; i < s.length; i++) {
      var ch = s.charAt(i);
      var prev = s.charAt(i - 1), next = s.charAt(i + 1);
      var nearAr = AR_RE.test(prev) || AR_RE.test(next);
      if (ch === ',' && nearAr) out += '،';
      else if (ch === ';' && nearAr) out += '؛';
      else if (ch === '?' && nearAr) out += '؟';
      else out += ch;
    }
    return out;
  }

  function bidiText(value) {
    var t = value == null ? '' : String(value);
    if (!AR_RE.test(t)) return t;
    t = arabizePunct(t);
    /* المدى بين سنتين بيتحفظ بشرطة (–) ومش بيتحوّل فاصلة مع باقي الشرطات. */
    t = t.replace(/(\u200E?)(\d{4})\s*[-\u2013\u2014]\s*(\d{4})(\u200E?)/g,
      function (m, a, b, c, d) { return (a || LRM) + b + '\u0001' + c + (d || LRM); });
    t = t.replace(/\s*[\u2014\u2013]\s*/g, '\u060C ');
    t = t.replace(/\u0001/g, '\u2013');
    t = t.replace(/\(([^()]*)\)/g, function (m, inner) {
      var mark = AR_RE.test(inner) ? RLM : LRM;
      return mark + '(' + inner + ')' + mark;
    });
    t = t.replace(/(^|[^\u0600-\u06FF\u200E\u200F])([A-Za-z][A-Za-z0-9&+.\-\/]*(?:\s+[A-Za-z0-9][A-Za-z0-9&+.\-\/]*)*)/g,
      function (m, pre, latin) { return pre + LRM + latin + LRM; });
    return t;
  }

  function tx(value) { return bidiText(value); }

  /* نص إنجليزي خالص بيتحط في اتجاه LTR، عشان ? و: و( ) ميتنقلوش لآخر/أول السطر في صفحة RTL */
  function isLtrText(t) { return !AR_RE.test(String(t)) && /[A-Za-z]/.test(String(t)); }
  function mk(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) {
      if (typeof text === 'string' && isLtrText(text)) {
        n.dir = 'ltr';
        n.textContent = text;
      } else {
        n.textContent = typeof text === 'string' ? bidiText(text) : text;
      }
    }
    return n;
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function clearBody() {
    el.sheetBody.innerHTML = '';
    if (el.researchBody) { el.researchBody.innerHTML = ''; el.researchBody.hidden = true; }
    if (el.tabResearch) el.tabResearch.hidden = true;
    if (el.voltBlock) el.voltBlock.hidden = true;
    if (el.tabForm) el.tabForm.hidden = true;
    if (el.formPanel) el.formPanel.hidden = true;
    if (el.tabPlan && el.tabCheck) showTab('plan');
  }

  function setTitle(text, opts) {
    el.sheetTitle.innerHTML = '';
    if (!text) { el.sheetTitle.appendChild(mk('span', 'title-ph', 'موضوع البحث')); return; }
    var tNode = document.createTextNode(text);
    if (isLtrText(text)) el.sheetTitle.setAttribute('dir', 'ltr');
    else el.sheetTitle.removeAttribute('dir');
    el.sheetTitle.appendChild(tNode);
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
    var cov = state.readOnly
      ? { school: (state.sharedForm && state.sharedForm.school) || '' }
      : coverData();
    if (cov.school) bits.push(cov.school);
    if (plan && plan.subjectKey) bits.push(subjectLabel(plan.subjectKey));
    if (plan && plan.grade) bits.push(plan.grade);
    if (plan && plan.pages) bits.push(teacherMode() ? '٢–٣ صفحات محتوى' : (plan.pages + ' صفحة'));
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
    if (num != null) head.appendChild(mk('span', 'sec-num', pad2(num)));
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
  var ORDINALS_F = ['الأولى', 'الثانية', 'الثالثة', 'الرابعة', 'الخامسة'];

  var PAPER_TOC = [
    'الملخص',
    'المقدمة ومشكلة البحث وأهميته',
    'الأسئلة البحثية والأهداف والفرضيات',
    'الإطار النظري والمادة العلمية',
    'المنهجية وإجراءات الدراسة والأدوات والضوابط الأخلاقية',
    'عرض النتائج',
    'التحليل والمناقشة',
    'الاستنتاج والتوصيات والتأمل الذاتي',
    'قائمة المراجع (APA 7)',
    'استمارة الإفصاح عن استخدام أدوات الذكاء الاصطناعي'
  ];
  var TABLES_TOC = [
    { n: '١', t: 'توزيع الأسئلة الفرعية والأدوار على أعضاء الفريق', where: 'القسم ٣' },
    { n: '٢', t: 'مصفوفة النتائج التحليلية المستخلصة من فصول البحث', where: 'القسم ٦' },
    { n: '٣', t: 'بيان الإفصاح عن استخدام الأدوات الرقمية والذكاء الاصطناعي', where: 'القسم ١٠' }
  ];
  /* قاموس الترجمة: العناوين والنصوص اللي بيولّدها الكود في مستند الـWord.
     النصوص اللي جاية من الخطة نفسها (محتوى الـAI) مبتترجمش، بتطلع زي ما هي. */
  var EN_T = {
    'الملخص': 'Abstract',
    'المقدمة ومشكلة البحث وأهميته': 'Introduction, Problem and Significance',
    'الأسئلة البحثية والأهداف والفرضيات': 'Research Questions, Objectives and Hypotheses',
    'الإطار النظري والمادة العلمية': 'Theoretical Framework and Literature Review',
    'المنهجية وإجراءات الدراسة والأدوات والضوابط الأخلاقية': 'Methodology, Procedures, Tools and Ethics',
    'عرض النتائج': 'Results',
    'التحليل والمناقشة': 'Analysis and Discussion',
    'الاستنتاج والتوصيات والتأمل الذاتي': 'Conclusion, Recommendations and Self-Reflection',
    'قائمة المراجع (APA 7)': 'References (APA 7)',
    'استمارة الإفصاح عن استخدام أدوات الذكاء الاصطناعي': 'AI Use Disclosure Form',
    'توزيع الأسئلة الفرعية والأدوار على أعضاء الفريق': 'Distribution of Sub-questions and Roles',
    'مصفوفة النتائج التحليلية المستخلصة من فصول البحث': 'Matrix of Analytical Findings',
    'بيان الإفصاح عن استخدام الأدوات الرقمية والذكاء الاصطناعي': 'Disclosure of Digital Tools and AI Use',
    'فهرس المحتويات': 'Table of Contents',
    'فهرس الجداول': 'List of Tables',
    'فهرس الخطة': 'Plan Index',
    'فهرس البحث': 'Research Index',
    'خطة البحث': 'Research Plan',
    'توزيع الشغل على الفريق قبل الكتابة': 'Work split across the team before writing',
    'السؤال الرئيسي': 'Main Question',
    'حدود البحث: ': 'Scope: ',
    'المقدمة': 'Introduction',
    'الخاتمة': 'Conclusion',
    'المصادر': 'Sources',
    'الخريطة الزمنية': 'Timeline',
    'الأبحاث الخمسة': 'The Five Research Sections',
    'المقدمة والخاتمة': 'Introduction and Conclusion',
    'سؤال البحث: ': 'Research question: ',
    'المطلوب: صفحتين — حوّل كل نقطة تحت لفقرة كاملة بأمثلة.': 'Required: two pages — turn each point below into a full paragraph with examples.',
    'لسه مفيش مصادر محفوظة مع الخطة دي. ارجع لمِحبرة وجرّب «خطة تانية» عشان تتجمع المصادر.': 'No sources are saved with this plan yet. Generate another plan in Mi7bara to collect sources.',
    'المرحلة': 'Stage',
    'المهام': 'Tasks',
    'الكلمات المفتاحية: ': 'Keywords: ',
    'مشكلة البحث': 'Research Problem',
    'أهمية البحث': 'Significance of the Research',
    'الأسئلة البحثية الفرعية': 'Sub-questions',
    'أهداف البحث': 'Objectives',
    'فرضيات البحث': 'Hypotheses',
    'قائد الفريق': 'Team leader',
    'عضو فريق': 'Team member',
    'اسم الطالب': 'Student name',
    'الدور': 'Role',
    'المحور': 'Theme',
    'م': 'No.',
    'السؤال الفرعي: ': 'Sub-question: ',
    'المنهج: ': 'Approach: ',
    'أدوات جمع البيانات: ': 'Data collection tools: ',
    'العينة أو مجتمع الدراسة': 'Sample or Study Population',
    'الضوابط الأخلاقية': 'Ethical Guidelines',
    'النتائج': 'Results',
    'النتيجة الأساسية': 'Key finding',
    'الدليل': 'Evidence',
    'الاستنتاج': 'Conclusion',
    'التوصيات': 'Recommendations',
    'الدروس المستفادة': 'Lessons learned',
    'جوانب القوة': 'Strengths',
    'جوانب التحسين المستقبلية': 'Areas for improvement',
    'التأمل الذاتي': 'Self-Reflection',
    'المراجع بأسلوب APA 7 ومرتّبة أبجديًا. اللي من غير سنة مكتوب (n.d.)، واللي من غير مؤلف مكتوب باسم الموقع.': 'References follow APA 7 and are sorted alphabetically. Missing dates are shown as (n.d.); items without an author use the site name.',
    'الأداة / الخدمة': 'Tool / Service',
    'الغرض من الاستخدام': 'Purpose of use',
    'كيف تحقّق الفريق من المحتوى': 'How the team verified the content',
    'الصف الأول بيتولّد تلقائيًا لأن مِحبرة اتستخدمت في التخطيط والصياغة. عدّل الصفوف أو ضيف الأدوات اللي فريقك استخدمها فعلاً قبل التسليم.': 'The first row is generated automatically because Mi7bara was used for planning and drafting. Edit the rows or add the tools your team actually used before submitting.',
    'استمارة المتابعة': 'Project Follow-up Form',
    'مشروع بحثي — ': 'Research project — ',
    '١) بيانات المشروع والفريق': '1) Project and team details',
    'عنوان البحث': 'Research title',
    'المادة الدراسية': 'Subject',
    'اسم المشرف / المعلم': 'Supervisor / Teacher',
    'عدد أعضاء الفريق': 'Number of team members',
    'المدرسة': 'School',
    'الإدارة التعليمية': 'Education administration',
    'تاريخ بدء المشروع': 'Project start date',
    'الموعد النهائي للتسليم': 'Submission deadline',
    '٢) السؤال البحثي الرئيسي': '2) Main research question',
    '٣) سبب اختيار المجموعة للسؤال': '3) Why the group chose this question',
    '٤) صلة المشروع بنواتج التعلم في المقرر': '4) Link to the course learning outcomes',
    '٥) توزيع الأسئلة الفرعية على أعضاء الفريق': '5) Sub-questions assigned to team members',
    '٦) خطة العمل الفردية': '6) Individual work plan',
    'اسم المجموعة': 'Group name',
    '٧) الخريطة الزمنية': '7) Timeline',
    'موعد البدء': 'Start date',
    'موعد التسليم': 'Due date',
    'حالة التنفيذ': 'Status',
    '٨) ملاحظات جلسة المراجعة الأولى': '8) First review session notes',
    'ملاحظات المعلم': 'Teacher notes',
    'التعديلات التي أُجريت بعد المراجعة': 'Changes made after the review',
    'خطة عمل الطالب': 'Student Work Plan',
    'الطالب': 'Student',
    'الطالب ': 'Student ',
    'المجموعة': 'Group',
    'الصف / السنة': 'Grade / Year',
    'المادة': 'Subject',
    'المشرف / المعلم': 'Supervisor / Teacher',
    'السؤال الفرعي المسؤول عنه': 'Assigned sub-question',
    'أدوات جمع البيانات': 'Data collection tools',
    'مبررات اختيار الأدوات': 'Rationale for the tools',
    'العينة أو الفترة الزمنية': 'Sample or time frame',
    'المصادر الأولية المقترحة': 'Suggested primary sources',
    'التحديات المحتملة وطريقة التغلب عليها': 'Expected challenges and how to handle them',
    'الفرقة / السنة': 'Year',
    'نوع الدراسة: ': 'Study type: ',
    'السؤال البحثي الرئيسي: ': 'Main research question: ',
    'تاريخ التسليم: ': 'Submission date: ',
    ' (قائد الفريق)': ' (team leader)',
    'عدد الطلاب: ': 'Number of students: ',
    'وزارة التربية والتعليم': 'Ministry of Education',
    'الإدارة التعليمية: ': 'Education administration: ',
    'بحث بعنوان': 'A research paper titled',
    'المادة: ': 'Subject: ',
    'تحت إشراف: ': 'Supervised by: ',
    'العام الدراسي: ': 'Academic year: ',
    'العام الجامعي: ': 'Academic year: ',
    'الأزهر الشريف': 'Al-Azhar',
    'جدول (': 'Table (',
    'المرحلة ': 'Stage ',
    'البحث ': 'Research ',
    'القسم ': 'Section ',
    'القسم ٣': 'Section 3',
    'القسم ٦': 'Section 6',
    'القسم ١٠': 'Section 10',
    'إعداد الطالب: ': 'Prepared by: ',
    'إعداد الطلاب: ': 'Prepared by: ',
    'إعداد الباحث: ': 'Prepared by: ',
    'إعداد الباحثين: ': 'Prepared by: ',
    'إعداد الدكتور: ': 'Prepared by: ',
    'إعداد المعلم: ': 'Prepared by: ',
    'إعداد المعلمين: ': 'Prepared by: '
  };
  var EN_KEYS = Object.keys(EN_T).sort(function (a, b) { return b.length - a.length; });

  var AI_COLS = [
    { k: 'tool', h: 'الأداة / الخدمة' },
    { k: 'purpose', h: 'الغرض من الاستخدام' },
    { k: 'stage', h: 'المرحلة' },
    { k: 'check', h: 'كيف تحقّق الفريق من المحتوى' }
  ];

  /* اسم الأداة في الاستمارة: مِحبرة نفسها، ومكتوب جنبها إن الطالب هو اللي طوّرها. */
  var AI_TOOL_LABEL = 'مِحبرة: من تطوير عمرو عصام ناصر طه \u00B7 \u200E@DevVoltX';
  var AI_TOOL_LEGACY = 'مِحبرة (مساعد بحث بالذكاء الاصطناعي)';

  function defaultAiRows() {
    return [{
      tool: AI_TOOL_LABEL,
      purpose: 'تخطيط البحث وترتيب المحاور وصياغة مسودة الأسئلة والنقاط',
      stage: 'التخطيط والصياغة',
      check: 'الفريق راجع كل نص وعدّله قبل التسليم، والمسؤولية النهائية على الفريق'
    }];
  }

  /* صف محفوظ من نسخة قديمة بياخد الاسم الجديد بدل ما يفضل القديم. */
  function normalizeAiRows(rows) {
    if (!Array.isArray(rows)) return rows;
    rows.forEach(function (r) {
      if (r && String(r.tool || '').trim() === AI_TOOL_LEGACY) r.tool = AI_TOOL_LABEL;
    });
    return rows;
  }

  function currentFollowData() {
    try {
      if (state.follow && state.follow.students) return state.follow;
      var d = state.sharedForm || loadFollow();
      if (d && d.students) { state.follow = d; return d; }
    } catch (e) { /* ignore */ }
    try { return defaultFollow(); } catch (e2) { return { students: [], aiRows: defaultAiRows() }; }
  }

  function aiRowsRef() {
    var f = currentFollowData();
    if (!Array.isArray(f.aiRows) || !f.aiRows.length) f.aiRows = defaultAiRows();
    return normalizeAiRows(f.aiRows);
  }

  function listNode(items, cls) {
    var ul = mk('ul', cls || 'mini-list');
    (items || []).forEach(function (x) { ul.appendChild(mk('li', null, aiRefText(x))); });
    return ul;
  }

  function subBlock(title, node) {
    var box = mk('div', 'sub-block');
    box.appendChild(mk('p', 'mini-head', title));
    box.appendChild(node);
    return box;
  }

  function tableCaption(num, title) {
    if (num == null) return mk('p', 'pt-cap', title);
    return mk('p', 'pt-cap', 'جدول (' + num + '): ' + title);
  }

  function paperTable(head, rows, cls) {
    var wrap = mk('div', 'pt-wrap');
    var tbl = mk('table', 'pt' + (cls ? ' ' + cls : ''));
    if (head && head.length) {
      var thead = document.createElement('thead');
      var tr = document.createElement('tr');
      head.forEach(function (h) { tr.appendChild(mk('th', null, h)); });
      thead.appendChild(tr);
      tbl.appendChild(thead);
    }
    var tbody = document.createElement('tbody');
    rows.forEach(function (r) {
      var row = document.createElement('tr');
      r.forEach(function (c) {
        var td = document.createElement('td');
        var lines = Array.isArray(c) ? c : String(c == null ? '' : c).split('\n');
        lines.forEach(function (ln) { td.appendChild(mk('div', null, ln)); });
        row.appendChild(td);
      });
      tbody.appendChild(row);
    });
    tbl.appendChild(tbody);
    wrap.appendChild(tbl);
    return wrap;
  }

  /* ============ استمارة المشروع البحثي (وزارة التربية والتعليم) ============
     ترتيب الاستمارة الرسمية: غلاف، بيانات المشروع والفريق، صفحة لكل طالب،
     فهرس وتوزيع الأسئلة الفرعية، مقدمة وأهمية وأهداف، خمسة أقسام كل واحد
     بسؤال صاحبه وبمصادره، خلاصة مشتركة، مراجع، وملحق الاستبيان لو الأداة استبيان. */

  var OFFICIAL_LINE = 'أول دفعة لنظام البكالوريا المصرية – الصف الثاني';
  var FILL_LINE = '……………………………………';

  /* أي خانة فاضية بتطلع خط منقط يتملا، مش قيمة افتراضية. */
  function fillLine(v) {
    var s = String(v == null ? '' : v).trim();
    return s || FILL_LINE;
  }

  function fmtDateOut(d) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(d || ''));
    return m ? (m[3] + '/' + m[2] + '/' + m[1]) : '';
  }

  /* أرقام وشرطة في وسط سطر عربي: بنقفلها في اتجاه LTR عشان ترتيبها ميتقلبش. */
  function ltrRun(s) {
    return '\u202A' + String(s == null ? '' : s) + '\u202C';
  }

  /* غلاف الاستمارة: نفس بيانات الغلاف، ولو الرابط مشاركة بياخد أسماء النسخة المشتركة. */
  function officialCover() {
    var c = coverData();
    if (state.readOnly) {
      var sf = state.sharedForm || {};
      var nm = ((sf.students || []).map(function (s) { return (s.name || '').trim(); })).filter(Boolean);
      c = {
        student: nm[0] || '', student2: nm[1] || '', student3: nm[2] || '',
        student4: nm[3] || '', student5: nm[4] || '',
        school: sf.school || '', edu: sf.edu || '', supervisor: sf.supervisor || '',
        year: '', count: String(nm.length || 1), rank: 'student'
      };
    }
    return c;
  }

  /* صفحة لكل عضو: بياناته + سؤاله الفرعي + أدواته + الخريطة الزمنية.
     عدد الصفحات = عدد أعضاء الفريق، والحد الأقصى ٥ لأن الأقسام خمسة. */
  function officialTeamFrom(plan, form, cover) {
    plan = plan || {};
    form = form || {};
    cover = cover || {};
    var names = [cover.student, cover.student2, cover.student3, cover.student4, cover.student5]
      .map(function (n) { return (n || '').trim(); }).filter(Boolean);
    var res = plan.researches || [];
    var saved = form.students || [];
    var want = parseInt(form.teamCount, 10);
    if (!want || want < 1) want = names.length || saved.length || 5;
    if (want > 5) want = 5;
    var out = [];
    for (var i = 0; i < want; i++) {
      var st = saved[i] || {};
      var r = res[i] || {};
      out.push({
        index: i,
        name: (st.name || '').trim() || names[i] || '',
        role: st.role || (i === 0 ? 'قائد الفريق' : 'عضو فريق'),
        group: (st.group || '').trim() || (form.group || '').trim(),
        subQ: (st.subQ || '').trim() || r.question || '',
        title: r.title || '',
        tools: st.tools || [],
        why: st.why || '',
        sample: st.sample || '',
        sources: st.sources || '',
        challenges: st.challenges || '',
        points: r.points || [],
        body: r.body || []
      });
    }
    return out;
  }

  function officialTeam(plan) { return officialTeamFrom(plan, currentFollowData() || {}, officialCover()); }

  /* مهام كل مرحلة: اللي اتكتب في الاستمارة، ولو فاضي ياخد من الخريطة الزمنية في الورقة. */
  function officialStageTasks(form, plan) {
    form = form || {};
    var saved = Array.isArray(form.stageTasks) ? form.stageTasks : [];
    var tl = (plan && plan.timeline) || [];
    return STAGES.map(function (name, i) {
      var v = String(saved[i] || '').trim();
      if (!v && tl[i] && tl[i].tasks && tl[i].tasks.length) v = tl[i].tasks.join(' · ');
      return v;
    });
  }

  function officialStages(form, plan) {
    form = form || {};
    var tasks = officialStageTasks(form, plan);
    var stg = Array.isArray(form.stages) ? form.stages : [];
    return STAGES.map(function (name, i) {
      var s = stg[i] || {};
      return {
        name: name,
        tasks: tasks[i],
        state: s.state || '',
        start: fmtDateOut(s.start),
        due: fmtDateOut(s.due)
      };
    });
  }

  /* الملحق بيتحط بس لو أداة من أدوات الفريق استبيان. */
  function officialSurvey(form, plan) {
    var tools = (plan && plan.methodology && plan.methodology.tools) || [];
    var hit = tools.some(function (t) { return String(t).indexOf('استبيان') >= 0; });
    if (hit) return true;
    return ((form && form.students) || []).some(function (st) {
      return (st.tools || []).indexOf('استبيان') >= 0;
    });
  }

  /* توزيع المراجع على الأقسام الخمسة بالتساوي، بالترتيب. */
  function officialSectionSources(items, i, n) {
    items = items || [];
    if (!items.length) return [];
    var base = Math.floor(items.length / n), rem = items.length % n;
    var start = i * base + Math.min(i, rem);
    var size = base + (i < rem ? 1 : 0);
    return items.slice(start, start + size);
  }

  function kvTableNode(rows, cls) {
    var wrap = mk('div', 'pt-wrap');
    var tbl = mk('table', 'pt pt-kv' + (cls ? ' ' + cls : ''));
    var tb = document.createElement('tbody');
    rows.forEach(function (r) {
      var tr = document.createElement('tr');
      var k = mk('td', 'kv-k');
      k.appendChild(mk('b', null, r[0]));
      tr.appendChild(k);
      tr.appendChild(mk('td', 'kv-v', r[1] == null ? '' : String(r[1])));
      tb.appendChild(tr);
    });
    tbl.appendChild(tb);
    wrap.appendChild(tbl);
    return wrap;
  }

  /* جدول بيانات بخانتين في السطر، زي الاستمارة الرسمية:
     كل صف إما [[عنوان, قيمة], [عنوان, قيمة]] أو [[عنوان, قيمة]] لوحده بيمتد. */
  function kvPairsNode(rows) {
    var wrap = mk('div', 'pt-wrap');
    var tbl = mk('table', 'pt pt-kv pt-pairs');
    var tb = document.createElement('tbody');
    rows.forEach(function (r) {
      var tr = document.createElement('tr');
      if (r.length === 1) {
        var k = mk('td', 'kv-k');
        k.appendChild(mk('b', null, r[0][0]));
        var v = mk('td', 'kv-v', r[0][1] == null ? '' : String(r[0][1]));
        v.colSpan = 3;
        tr.appendChild(k);
        tr.appendChild(v);
      } else {
        r.forEach(function (c) {
          var kk = mk('td', 'kv-k');
          kk.appendChild(mk('b', null, c[0]));
          tr.appendChild(kk);
          tr.appendChild(mk('td', 'kv-v', c[1] == null ? '' : String(c[1])));
        });
      }
      tb.appendChild(tr);
    });
    tbl.appendChild(tb);
    wrap.appendChild(tbl);
    return wrap;
  }

  /* سطور مسطّرة فاضية للكتابة اليدوية (ملاحظات المراجعة). */
  function blankLines(n) {
    var wrap = mk('div', 'pt-blank');
    for (var i = 0; i < n; i++) wrap.appendChild(mk('div', 'blank-line'));
    return wrap;
  }

  /* ---- ربط كل فقرة بمصدرها: الموديل بيختار رقم من المصادر الحقيقية بس ---- */
  var SRC_PICK_SCHEMA = {
    type: 'object',
    properties: { picks: { type: 'array', items: { type: 'integer' } } },
    required: ['picks']
  };

  function srcPickPrompt(srcItems, paras) {
    var lines = ['المصادر المتاحة (أرقامها ثابتة):'];
    srcItems.forEach(function (x, i) {
      lines.push((i + 1) + '. ' + [x.title || '', x.site || x.domain || '', x.year || ''].filter(Boolean).join(' — '));
    });
    lines.push('', 'الفقرات:');
    paras.forEach(function (t, i) { lines.push((i + 1) + '. ' + String(t).slice(0, 320)); });
    lines.push('');
    lines.push('لكل فقرة اختار رقم المصدر اللي بيسندها من القايمة اللي فوق. لو مفيش مصدر مناسب اكتب 0.');
    lines.push('ممنوع تألف مصدر أو تكتب رقم مش موجود في القايمة. متكتبش أسماء مصادر في الرد.');
    lines.push('رجّع JSON بس بالشكل ده: {"picks": [...]} بعدد عناصر = عدد الفقرات (' + paras.length + ').');
    return lines.join('\n');
  }

  async function assignSourcesForResearch(r, srcItems) {
    var paras = (r.body && r.body.length) ? r.body : (r.points || []);
    if (!paras.length || !srcItems.length) { r.srcPicks = []; return; }
    var payload = {
      systemInstruction: { parts: [{ text: 'أنت محرر بحثي دقيق. بتربط كل فقرة بمصدرها من قايمة مصادر حقيقية، ومبتألفش مصادر ولا أرقام.' }] },
      contents: [{ role: 'user', parts: [{ text: srcPickPrompt(srcItems, paras) }] }],
      generationConfig: {
        responseMimeType: 'application/json',
        responseJsonSchema: SRC_PICK_SCHEMA,
        maxOutputTokens: 2048,
        thinkingConfig: { thinkingLevel: 'low' }
      }
    };
    var data = await postGemini(payload, modelId());
    var raw = extractJson(data);
    var picks = (raw && Array.isArray(raw.picks)) ? raw.picks : [];
    if (picks.length !== paras.length) throw new AppError('ترقيم المصادر مرجعش صح.');
    r.srcPicks = picks.map(function (n) {
      n = Number(n) || 0;
      return (n >= 1 && n <= srcItems.length) ? n : 0;
    });
  }

  async function assignAllSources(plan) {
    var items = (state.sources && state.sources.items) || [];
    if (!items.length) return false;
    var changed = false;
    var list = (plan && plan.researches) || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].srcPicks && list[i].srcPicks.length) continue;
      try { await assignSourcesForResearch(list[i], items); }
      catch (e) {
        list[i].srcPicks = [];   /* فشل الربط = سطور فاضية، مش مصادر عشوائية */
        if (window.console) console.warn('[مِحبرة] ربط المصادر فشل', e && e.userMessage);
      }
      changed = true;
    }
    return changed;
  }

  /* ---- ورقة المعلم: موديل مشترك بين الشاشة والـWord ---- */
  function teacherDocModel(plan) {
    var f = currentFollowData() || {};
    var cover = officialCover();
    var team = officialTeamFrom(plan, f, cover);
    var en = (el.lang && el.lang.value) === 'en';
    var srcItems = ((state.sources && state.sources.items) || []).slice();
    var pick = state.teacherStudent;
    if (pick === undefined) pick = 0;   /* الافتراضي: ملف كل طالب لوحده */
    var picks = (pick === '' || pick == null)
      ? team.map(function (_, i) { return i; })
      : [Math.max(0, Math.min(Number(pick) || 0, Math.max(team.length - 1, 0)))];
    var T = en
      ? { student: 'Student', klass: 'Class', supervisor: 'Supervisor', subject: 'Subject',
          intro: 'Introduction', conc: 'Conclusion', refs: 'References', src: 'Source', school: '' }
      : { student: 'الطالب', klass: 'الفصل', supervisor: 'المشرف', subject: 'المادة',
          intro: 'المقدمة', conc: 'الخاتمة', refs: 'قائمة المصادر', src: 'المصدر', school: '' };
    var docs = picks.map(function (realIdx) {
      var st = team[realIdx] || {};
      var r = (plan.researches || [])[realIdx] || {};
      var content = (r.body && r.body.length) ? r.body.slice() : (r.points || []).slice();
      if (!content.length) {
        (plan.researches || []).forEach(function (x) { content = content.concat(x.points || []); });
      }
      /* الموديل بيختار رقم المصدر لكل فقرة من القايمة الحقيقية.
         مفيش اختيار = سطر فاضي بالنقط. ممنوع أي مصدر مش من القايمة. */
      var picks = (r.srcPicks && r.srcPicks.length) ? r.srcPicks : null;
      var paras = content.map(function (p, k) {
        var n = picks ? picks[k] : 0;
        var src = (n >= 1 && srcItems[n - 1]) ? srcItems[n - 1] : null;
        return { text: p, source: src, n: src ? n : 0 };
      });
      return {
        student: st,
        cover: {
          title: f.title || plan.title || state.topic,
          sub: st.subQ || plan.mainQuestion || '',
          name: st.name || '',
          klass: f.klass || '',
          supervisor: f.supervisor || cover.supervisor || '',
          subject: f.subject || subjectLabel(plan.subjectKey),
          school: f.school || cover.school || ''
        },
        intro: (plan.introduction || []).slice(0, 2),
        paras: paras,
        conclusion: (plan.conclusion || []).slice(0, 3),
        refs: srcItems.slice(0, 10)
      };
    });
    return { en: en, T: T, docs: docs };
  }

  /* سطر المصدر: رقمه في قائمة المصادر + العنوان والجهة والسنة.
     الـURL الكامل في قائمة المصادر، عشان السطر يفضل قصير ومايتقسمش على سطرين. */
  function srcLineText(T, src, n) {
    if (!src) return T.src + ': ' + FILL_LINE;
    var bits = [src.title || '', src.site || src.domain || '', src.year ? String(src.year) : ''].filter(Boolean);
    return T.src + ': ' + (n ? arNum(n) + ' — ' : '') + bits.join(' — ');
  }

  function teacherNodes(plan) {
    var m = teacherDocModel(plan);
    var T = m.T;
    var showSrc = srcUnderEnabled();
    var nodes = [];

    m.docs.forEach(function (doc, di) {
      /* الغلاف */
      var cv = mk('div', 't-cover');
      if (doc.cover.school) cv.appendChild(mk('p', 't-cover-school', doc.cover.school));
      cv.appendChild(mk('h2', 't-cover-title', doc.cover.title || ''));
      if (doc.cover.sub) cv.appendChild(mk('p', 't-cover-sub', doc.cover.sub));
      cv.appendChild(mk('p', 't-cover-line', T.subject + ': ' + (doc.cover.subject || FILL_LINE)));
      cv.appendChild(mk('p', 't-cover-line', T.student + ': ' + (doc.cover.name || FILL_LINE)));
      cv.appendChild(mk('p', 't-cover-line', T.klass + ': ' + (doc.cover.klass || FILL_LINE)));
      cv.appendChild(mk('p', 't-cover-line', T.supervisor + ': ' + (doc.cover.supervisor || FILL_LINE)));
      var cvSec = mk('div', 'sec t-cover-sec');
      cvSec.appendChild(cv);
      cvSec.classList.add(di === 0 ? 'sec-first' : 'sec-break');
      nodes.push(cvSec);

      /* المقدمة */
      var introBox = mk('div');
      doc.intro.forEach(function (t) { introBox.appendChild(mk('p', 't-para', t)); });
      nodes.push(sectionNode(null, T.intro, introBox));

      /* المحتوى: فقرات + سطر مصدر تحت كل فقرة */
      var bodyBox = mk('div');
      doc.paras.forEach(function (p) {
        bodyBox.appendChild(mk('p', 't-para', p.text));
        if (showSrc) bodyBox.appendChild(mk('p', 't-src', srcLineText(T, p.source, p.n)));
      });
      nodes.push(sectionNode(null, '', bodyBox));

      /* الخاتمة */
      var concBox = mk('div');
      doc.conclusion.forEach(function (t) { concBox.appendChild(mk('p', 't-para', t)); });
      nodes.push(sectionNode(null, T.conc, concBox));

      /* المراجع */
      var refBox = mk('div');
      if (doc.refs.length) {
        var ol = mk('div', 't-refs');
        doc.refs.forEach(function (it, k) {
          ol.appendChild(mk('p', 't-ref', arNum(k + 1) + '. ' + apaEntry(it)));
        });
        refBox.appendChild(ol);
      } else {
        refBox.appendChild(mk('p', 't-para', FILL_LINE));
      }
      nodes.push(sectionNode(null, T.refs, refBox));
    });
    return nodes;
  }

  /* كراسة العربي: المراحل الست وأدوات البحث ومقياس العمل في كل جلسة. */
  var BOOKLET_STAGES = [
    { name: 'التهيئة وإعداد الخطة', measure: ['تحديد العنوان', 'تحديد الزاوية', 'الأهداف المنهجية', 'الموارد'] },
    { name: 'جمع المادة العلمية', measure: ['جمع المصادر', 'تصنيف المعلومات وتوثيقها', 'إعداد المسودة'] },
    { name: 'التغذية الراجعة والتطبيق', measure: ['مراجعة المسودة', 'تعديلها', 'استخدام الأدوات عند الحاجة'] },
    { name: 'التحليل واستخراج النتائج', measure: ['تنظيم البيانات', 'تحليلها', 'استخراج النتائج والتوصيات'] },
    { name: 'المنتج النهائي والتوثيق', measure: ['إعداد التقرير النهائي', 'مراجعته', 'توثيق مصادره'] },
    { name: 'العرض التقديمي والتأمل', measure: ['إعداد العرض', 'توزيع الأدوار', 'التدرب على العرض', 'التأمل الذاتي'] }
  ];
  var BOOKLET_TOOLS = ['ملاحظة', 'تحليل وثائق ومصادر تاريخية', 'تحليل بيانات وإحصاءات', 'مقابلة', 'استبيان'];

  function bookletNodes(plan) {
    var f = currentFollowData() || {};
    var cover = officialCover();
    var team = officialTeam(plan);
    var stages = officialStages(f, plan);
    var srcAll = ((state.sources && state.sources.items) || []).slice();
    var nodes = [];

    /* ---- ١) بطاقة تعريف المجموعة البحثية ---- */
    var s1 = mk('div');
    s1.appendChild(mk('p', 'pt-note', 'كراسة المشروع البحثي — اللغة العربية — توجيه اللغة العربية بالبحيرة'));
    s1.appendChild(kvTableNode([
      ['اسم المدرسة', fillLine(f.school || cover.school)],
      ['اسم المجموعة البحثية', fillLine(f.group)],
      ['الفصل', fillLine(f.klass)],
      ['عنوان البحث', fillLine(f.title || plan.title)],
      ['السؤال البحثي الرئيسي', fillLine(f.mainQ || plan.mainQuestion)],
      ['المعلم المشرف', fillLine(f.supervisor || cover.supervisor)]
    ]));
    nodes.push(sectionNode('١', 'بطاقة تعريف المجموعة البحثية', s1, 'كراسة البحيرة'));

    team.forEach(function (st, i) {
      var who = st.name || ('الطالب ' + (ORDINALS[i] || arNum(i + 1)));

      /* ---- ٢) بطاقة تعريف الطالب والمشروع البحثي ---- */
      var s2 = mk('div');
      s2.appendChild(mk('p', 'pt-note', 'يحتفظ كل طالب بهذه الكراسة طوال فترة تنفيذ المشروع لتسجيل خطواته ومصادره وملاحظات جلسات الإشراف.'));
      s2.appendChild(kvTableNode([
        ['اسم الطالب', fillLine(st.name)],
        ['الزاوية البحثية الفرعية', fillLine(st.subQ)]
      ]));
      var toolsBox = mk('div', 'pt-block');
      toolsBox.appendChild(tableCaption(null, 'أدوات البحث'));
      toolsBox.appendChild(mk('p', 'para', BOOKLET_TOOLS.map(function (t) {
        return ((st.tools || []).indexOf(t) >= 0 ? '☑ ' : '☐ ') + t;
      }).join('    ')));
      s2.appendChild(toolsBox);
      var sec2 = sectionNode('٢', 'بطاقة تعريف الطالب والمشروع البحثي', s2, who);
      sec2.classList.add('sec-break');
      nodes.push(sec2);

      /* ---- ٣) سجل متابعة جلسات الإشراف الست ---- */
      var s3 = mk('div');
      s3.appendChild(mk('p', 'pt-note', 'يدون الطالب في كل جلسة ما أنجزه، وملاحظات المعلم الداعمة أو التعديلية، وما تم تنفيذه قبل الجلسة التالية.'));
      s3.appendChild(paperTable(
        ['الجلسة والمرحلة', 'مقياس العمل البحثي', 'ما أنجزه الطالب', 'ملاحظات المعلم', 'التعديلات المنفذة بعد المراجعة وتوقيع المعلم'],
        BOOKLET_STAGES.map(function (sg, si) {
          return [
            ['الجلسة ' + (ORDINALS[si] || arNum(si + 1)), sg.name, 'التاريخ: ' + (stages[si].start || '')],
            sg.measure.map(function (m, mi) { return (mi + 1) + '. ' + m; }),
            '', '', ''
          ];
        }), 'pt-stages'));
      s3.appendChild(mk('p', 'pt-note', 'تقييم المراحل: ٦ مراحل × ٢٠٪ = ١٠٠٪.'));
      s3.appendChild(paperTable(['المرحلة', 'الوزن', 'الدرجة'],
        BOOKLET_STAGES.map(function (sg) { return [sg.name, '٢٠٪', '']; }).concat([['الإجمالي', '١٠٠٪', '']]), 'pt-stages'));
      var sec3 = sectionNode('٣', 'سجل متابعة جلسات الإشراف الست', s3, who);
      sec3.classList.add('sec-break');
      nodes.push(sec3);

      /* ---- ٤) سجل توثيق المصادر والأدلة ---- */
      var s4 = mk('div');
      var rows4 = [];
      var srcN = Math.max(8, srcAll.length);
      for (var k4 = 0; k4 < srcN; k4++) {
        var it = srcAll[k4];
        rows4.push([
          arNum(k4 + 1),
          it ? fillLine(it.title) : '',
          it ? fillLine(it.site || it.domain || '') : '',
          it ? fillLine(String(it.year || '')) : '',
          ''
        ]);
      }
      s4.appendChild(paperTable(['م', 'اسم المصدر/الكتاب/الوثيقة', 'المؤلف/الجهة الناشرة', 'تاريخ النشر/الاطلاع', 'أهم المعلومات والأدلة المستخلصة'], rows4, 'pt-src-log'));
      var sec4 = sectionNode('٤', 'سجل توثيق المصادر والأدلة', s4, who);
      sec4.classList.add('sec-break');
      nodes.push(sec4);

      /* ---- ٥) سجل خطوات العمل والمسودات ---- */
      var s5 = mk('div');
      var rows5 = [];
      for (var k5 = 0; k5 < 8; k5++) rows5.push(['', '', '', '']);
      s5.appendChild(paperTable(['التاريخ', 'الخطوة أو النشاط المنفذ', 'النتيجة أو المعلومة', 'ملاحظات أو صعوبات'], rows5, 'pt-steps'));
      var sec5 = sectionNode('٥', 'سجل خطوات العمل والمسودات الميدانية', s5, who);
      sec5.classList.add('sec-break');
      nodes.push(sec5);

      /* ---- ٦) الإفصاح عن الأدوات الرقمية ---- */
      var s6 = mk('div');
      s6.appendChild(mk('p', 'para', 'هل تم استخدام أداة مساعدة؟        ☐ نعم        ☐ لا'));
      s6.appendChild(paperTable(['اسم الأداة والغرض', 'كيفية التحقق من صحة المعلومات'],
        (aiRowsRef() || []).map(function (r) {
          return [fillLine(r.tool + (r.purpose ? ' — ' + r.purpose : '')), fillLine(r.check)];
        }), 'pt-ai'));
      var sec6 = sectionNode('٦', 'الإفصاح عن الأدوات الرقمية', s6, who);
      sec6.classList.add('sec-break');
      nodes.push(sec6);

      /* ---- ٧) بطاقة التأمل الذاتي ---- */
      var s7 = mk('div');
      var refl = plan.reflection || {};
      var skills = (refl.lessons || []).concat(refl.strengths || []);
      s7.appendChild(subBlock('أهم المهارات والمعارف', skills.length ? listNode(skills) : blankLines(3)));
      s7.appendChild(subBlock('أبرز الصعوبات وكيف تغلبت عليها', (refl.improvements || []).length ? listNode(refl.improvements) : blankLines(3)));
      s7.appendChild(subBlock('تقييمي لدوري داخل الفريق وما سأطوره', blankLines(3)));
      s7.appendChild(mk('p', 'pt-note', 'إقرار الطالب: أقر بأن هذا العمل من إعداد فريقنا، وأن كل مصدر تم توثيقه، وأن ما استُخدم من أدوات رقمية مذكور أعلاه.'));
      s7.appendChild(kvTableNode([['توقيع الطالب', ''], ['اعتماد المعلم', '']]));
      var sec7 = sectionNode('٧', 'بطاقة التأمل الذاتي', s7, who);
      sec7.classList.add('sec-break');
      nodes.push(sec7);
    });

    return nodes;
  }

  /* ================= الشكلان الأكاديميان =================
     هيكل رسالة أكاديمية: غلاف جامعي، فهرس، قوائم جداول/أشكال، خمسة فصول، مراجع، ملاحق.
     المحتوى بيتجمع من حقول الخطة الموجودة (مشكلة، أهداف، أهمية، فروض، منهجية، نتائج، توصيات)
     ومن المصادر الحقيقية. أي حاجة محتاجة بيانات ميدانية بتطلع سطر منقّط، مفيش أرقام متألفة. */

  var THESIS_CH = ['الإطار العام للدراسة', 'الإطار النظري والدراسات السابقة', 'منهجية الدراسة', 'الدراسة الميدانية', 'النتائج والتوصيات'];
  var THESIS_CH_LITE = ['المقدمة ومشكلة الدراسة', 'أهداف الدراسة وأسئلتها', 'الخلفية النظرية', 'منهجية الدراسة', 'النتائج والتوصيات'];

  function thesisDocModel(plan) {
    var kind = thesisKind();               /* full | mid | lite */
    var full = kind === 'full';
    var cov = coverData();
    var f = (function () { try { return currentFollowData() || {}; } catch (e) { return {}; } })();
    var items = (state.sources && state.sources.items) || [];
    var refs = items.slice(0, 12);
    var team = [];
    try {
      team = (f.team || []).map(function (t) { return (t && (t.name || t)) || ''; }).filter(Boolean);
    } catch (e) { team = []; }

    /* كل حقل بيطلع مرة واحدة بس، وعلى مستوى الجملة كمان:
       أي جملة (٨ كلمات أو أكتر) اتكررت في نفس المستند بتتشال ويفضل أول ظهور لها. */
    var seen = {};
    var seenSent = {};
    function cleanSentences(t) {
      var parts = String(t).match(/[^.؟!؛]+[.؟!؛]?/g) || [];
      var keep = [];
      parts.forEach(function (raw) {
        var one = raw.trim();
        if (!one) return;
        var norm = one.replace(/[.؟!؛]/g, '').replace(/\s+/g, ' ').trim();
        var wc = norm.split(/\s+/).filter(Boolean).length;
        if (wc >= 8) {
          if (seenSent[norm]) return;
          seenSent[norm] = 1;
        }
        keep.push(one);
      });
      return keep.join(' ').trim();
    }
    function once(list) {
      var out = [];
      (list || []).forEach(function (x) {
        var t = cleanSentences(String(x == null ? '' : x).trim());
        if (!t) return;
        var k = t.replace(/\s+/g, ' ');
        if (seen[k]) return;
        seen[k] = 1;
        out.push(t);
      });
      return out;
    }

    var cover = {
      uni: f.school || cov.school || '',
      faculty: f.faculty || '',
      dept: f.dept || '',
      title: plan.title || state.topic || '',
      sub: plan.mainQuestion || '',
      degree: 'بحث أكاديمي مقدَّم ضمن متطلبات المادة',
      by: team.join(' · ') || f.student || '',
      supervisor: f.supervisor || cov.supervisor || '',
      year: f.year || cov.year || ''
    };

    function methodSections(p) {
      var m = p.methodology || {};
      return [
        { h: 'منهج الدراسة', paras: once([m.approach || FILL_LINE]) },
        { h: 'أدوات جمع البيانات', bullets: once(m.tools) },
        { h: 'مجتمع وعينة الدراسة', paras: once([m.sample || FILL_LINE]) },
        { h: 'أساليب التحليل', paras: once(['المتوسطات والانحرافات المعيارية ومعاملات الارتباط: ' + FILL_LINE]) },
        { h: 'الضوابط الأخلاقية', bullets: once(m.ethics) }
      ];
    }
    function resultSections(p) {
      var res = (p.results && p.results.length) ? p.results : (p.conclusion || []);
      return [
        { h: 'أولاً: نتائج الدراسة', bullets: once(res) },
        { h: 'ثانياً: توصيات الدراسة', bullets: once(p.recommendations) },
        { h: 'ثالثاً: الخاتمة', paras: once((p.conclusion || []).slice(0, 2)) }
      ];
    }
    function theorySections(p, short) {
      return (p.researches || []).map(function (r) {
        var body = (r.body && r.body.length ? r.body : (r.points || [])).slice();
        if (short) body = body.slice(0, 1);
        return { h: r.title, paras: once(body) };
      });
    }

    var chapters = [];

    if (full) {
      /* الفصل الأول: الإطار العام */
      var hyps = once(plan.hypotheses || []).map(function (h, i) {
        var t = /^(يُتوقع|يتوقع|توجد|يوجد|هناك)/.test(h) ? h : ('يُتوقع أن ' + h);
        return 'الفرض ' + arNum(i + 1) + ': ' + t;
      });
      chapters.push({ title: 'الإطار العام للدراسة', sections: [
        { h: 'أولاً: مشكلة الدراسة', paras: once([plan.problem || (plan.introduction || [])[0] || FILL_LINE]) },
        { h: 'ثانياً: مصطلحات الدراسة', bullets: once((plan.concepts || []).map(function (c) { return c + ': ' + FILL_LINE; })) },
        { h: 'ثالثاً: الدراسات السابقة', paras: once(['الدراسات السابقة المتاحة في قائمة المصادر:']),
          bullets: refs.length ? refs.map(function (r, i) { return arNum(i + 1) + '. ' + apaEntry(r); }) : [FILL_LINE] },
        { h: 'رابعاً: أهداف الدراسة', bullets: once(plan.objectives) },
        { h: 'خامساً: أهمية الدراسة', paras: once(plan.importance) },
        { h: 'سادساً: فروض الدراسة', bullets: hyps },
        { h: 'سابعاً: حدود الدراسة', paras: once([plan.scopeNote || FILL_LINE]) },
        { h: 'ثامناً: هيكل الدراسة', bullets: ['الفصل ١: الإطار العام للدراسة', 'الفصل ٢: الإطار النظري', 'الفصل ٣: منهجية الدراسة', 'الفصل ٤: منهجية مقترحة', 'الفصل ٥: النتائج والتوصيات'] }
      ] });
      chapters.push({ title: 'الإطار النظري', sections: theorySections(plan, false) });
      chapters.push({ title: 'منهجية الدراسة', sections: methodSections(plan) });
      /* الفصل الرابع: منهجية مقترحة — صفر أرقام متألفة */
      chapters.push({ title: 'منهجية مقترحة', sections: [
        { h: 'الدراسة الميدانية (اختيارية)', paras: ['مِحبرة مش بتألّف أرقام. القسم ده بيوصف اللي هتعمله لو قررت تعمل دراسة ميدانية؛ الجداول بتتعبّى ببياناتك انت: خصائص العينة، والتحليل الوصفي، واختبار الفروض. من غير بيانات حقيقية مفيش أرقام هنا.'] },
        { h: 'الخطوات لو قررت تعملها', bullets: [
          'تحديد مجتمع الدراسة والعينة: ' + FILL_LINE,
          'اختيار الأداة (استبيان أو مقابلة) وتصميمها: ' + FILL_LINE,
          'توزيع الأداة وجمع البيانات: ' + FILL_LINE,
          'تحليل البيانات (متوسطات · ارتباط · اختبار الفروض): ' + FILL_LINE
        ] },
        { h: 'لو مش هتعملها', paras: ['سيب القسم ده زي ما هو أو احذفه. البحث بيفضل كامل من غير فصل ميداني.'] }
      ] });
      chapters.push({ title: 'النتائج والتوصيات', sections: resultSections(plan) });
    } else if (kind === 'mid') {
      chapters.push({ title: 'المقدمة ومشكلة الدراسة', sections: [
        { h: 'المقدمة', paras: once((plan.introduction || []).slice(0, 3)) },
        { h: 'مشكلة الدراسة', paras: once([plan.problem || FILL_LINE]) },
        { h: 'أهمية الدراسة', paras: once(plan.importance) }
      ] });
      chapters.push({ title: 'أهداف الدراسة وأسئلتها', sections: [
        { h: 'أهداف الدراسة', bullets: once(plan.objectives) },
        { h: 'أسئلة الدراسة', bullets: once(plan.questions) }
      ] });
      chapters.push({ title: 'الخلفية النظرية', sections: theorySections(plan, false) });
      chapters.push({ title: 'منهجية الدراسة', sections: methodSections(plan) });
      chapters.push({ title: 'النتائج والتوصيات', sections: resultSections(plan) });
    } else {
      chapters.push({ title: 'المقدمة ومشكلة الدراسة', sections: [
        { h: 'المقدمة', paras: once((plan.introduction || []).slice(0, 2)) },
        { h: 'مشكلة الدراسة', paras: once([plan.problem || FILL_LINE]) }
      ] });
      chapters.push({ title: 'أهداف الدراسة وأسئلتها', sections: [
        { h: 'أهداف الدراسة', bullets: once(plan.objectives) },
        { h: 'أسئلة الدراسة', bullets: once(plan.questions) }
      ] });
      chapters.push({ title: 'الخلفية النظرية', sections: theorySections(plan, true) });
      chapters.push({ title: 'منهجية الدراسة', sections: methodSections(plan).slice(0, 3) });
      chapters.push({ title: 'النتائج والتوصيات', sections: resultSections(plan) });
    }

    /* أرقام صفحات الفهرس: تقدير من عدد كلمات كل فصل (٢٥٠ كلمة للصفحة). الغلاف ١، والفهرس ٢. */
    var pg = 3;
    var toc = [];
    chapters.forEach(function (ch, i) {
      var words = 0;
      ch.sections.forEach(function (sec) {
        (sec.paras || []).forEach(function (t) { words += String(t).split(/\s+/).length; });
        (sec.bullets || []).forEach(function (t) { words += String(t).split(/\s+/).length; });
      });
      toc.push({ num: arNum(i + 1), t: 'الفصل ' + arNum(i + 1) + ': ' + ch.title, p: pg });
      pg += Math.max(1, Math.round(words / 250));
    });
    toc.push({ num: '', t: 'المراجع', p: pg });

    return { kind: kind, full: full, cover: cover, toc: toc, chapters: chapters, refs: refs };
  }

  function thesisTableNode(spec) {
    var wrap = mk('div', 'pt-wrap');
    var tbl = mk('table', 'pt');
    var thead = document.createElement('thead');
    var trh = document.createElement('tr');
    spec.head.forEach(function (h) { trh.appendChild(mk('th', null, h)); });
    thead.appendChild(trh);
    tbl.appendChild(thead);
    var tb = document.createElement('tbody');
    spec.rows.forEach(function (r) {
      var tr = document.createElement('tr');
      r.forEach(function (c) { tr.appendChild(mk('td', null, c == null ? '' : String(c))); });
      tb.appendChild(tr);
    });
    tbl.appendChild(tb);
    wrap.appendChild(tbl);
    return wrap;
  }

  function thesisNodes(plan) {
    var m = thesisDocModel(plan);
    var nodes = [];

    /* الغلاف الجامعي */
    var cv = mk('div', 't-cover th-cover');
    cv.appendChild(mk('p', 't-cover-school', m.cover.uni || FILL_LINE));
    cv.appendChild(mk('p', 't-cover-line', m.cover.faculty || FILL_LINE));
    cv.appendChild(mk('p', 't-cover-line', m.cover.dept || FILL_LINE));
    cv.appendChild(mk('h2', 't-cover-title', m.cover.title || ''));
    if (m.cover.sub) cv.appendChild(mk('p', 't-cover-sub', m.cover.sub));
    cv.appendChild(mk('p', 't-cover-line', m.cover.degree));
    cv.appendChild(mk('p', 't-cover-line', 'إعداد: ' + (m.cover.by || FILL_LINE)));
    cv.appendChild(mk('p', 't-cover-line', 'تحت إشراف: ' + (m.cover.supervisor || FILL_LINE)));
    if (m.cover.year) cv.appendChild(mk('p', 't-cover-line', 'العام الجامعي: ' + m.cover.year));
    var cvSec = mk('div', 'sec t-cover-sec sec-first');
    cvSec.appendChild(cv);
    nodes.push(cvSec);

    /* فهرس المحتويات — بنفس markup فهرس البحث عشان يتصدّر في الـPDF بالشكل الصح */
    var tocBox = mk('div', 'index-list');
    m.toc.forEach(function (r) {
      var row = mk('div', 'index-row');
      row.appendChild(mk('b', null, r.num || ''));
      row.appendChild(mk('span', null, r.t));
      row.appendChild(mk('i', null, arNum(r.p)));
      tocBox.appendChild(row);
    });
    nodes.push(sectionNode(null, 'فهرس المحتويات', tocBox, m.toc.length + ' عنصر'));

    /* الفصول */
    m.chapters.forEach(function (ch, i) {
      var box = mk('div');
      ch.sections.forEach(function (sec) {
        box.appendChild(mk('p', 'th-h', sec.h));
        (sec.paras || []).forEach(function (t) { box.appendChild(mk('p', 't-para', t)); });
        if (sec.bullets && sec.bullets.length) box.appendChild(listNode(sec.bullets, 'mini-list'));
        if (sec.table) box.appendChild(thesisTableNode(sec.table));
      });
      nodes.push(sectionNode(null, 'الفصل ' + arNum(i + 1) + ': ' + ch.title, box, ch.sections.length + ' مبحث'));
    });

    /* المراجع */
    var refBox = mk('div');
    if (m.refs.length) {
      var refsWrap = mk('div', 't-refs');
      m.refs.forEach(function (it, k) { refsWrap.appendChild(mk('p', 't-ref', arNum(k + 1) + '. ' + apaEntry(it))); });
      refBox.appendChild(refsWrap);
    } else {
      refBox.appendChild(mk('p', 't-para', FILL_LINE));
    }
    nodes.push(sectionNode(null, 'المراجع', refBox, 'APA 7'));

    /* الكامل والمتوسط: كل قسم بعد الغلاف في صفحة جديدة. المخفف بيمشي ورا بعضه عشان يفضل ٥–٨ صفحات. */
    nodes.forEach(function (n, i) {
      if (i > 0 && (m.kind !== 'lite' || i === 1 || i === nodes.length - 1)) n.classList.add('sec-break');
    });
    return nodes;
  }

  function officialFormNodes(plan) {
    var f = currentFollowData() || {};
    var cover = officialCover();
    var team = officialTeam(plan);
    var stages = officialStages(f, plan);
    var srcAll = ((state.sources && state.sources.items) || []).slice().sort(function (a, b) {
      return apaSortKey(a).localeCompare(apaSortKey(b), 'ar');
    });
    var withSurvey = officialSurvey(f, plan);
    var withAi = aiFormEnabled();
    var nodes = [];

    /* ---- ١) بيانات المشروع والفريق — بنفس ترتيب الاستمارة الرسمية حقل بحقل ---- */
    var sec1 = mk('div');
    sec1.appendChild(mk('p', 'pt-note', 'يتم إدخال بيانات هذا الجزء بشكل جماعي.'));
    var schoolLine = [String(f.school || cover.school || '').trim(), String(f.edu || cover.edu || '').trim()]
      .filter(Boolean).join(' — ');
    sec1.appendChild(kvPairsNode([
      [['المادة الدراسية', fillLine(f.subject || subjectLabel(plan.subjectKey))], ['عنوان المشروع', fillLine(f.title || plan.title)]],
      [['السؤال البحثي الرئيسي', fillLine(f.mainQ || plan.mainQuestion)]]
    ]));

    var reasons = pad5(f.reasons).map(function (x) { return fillLine(x); });
    var outcomes = pad5(f.outcomes).map(function (x) { return fillLine(x); });

    var rBox = mk('div', 'pt-block');
    rBox.appendChild(tableCaption(null, 'سبب اختيار المجموعة للسؤال:'));
    rBox.appendChild(paperTable(null, reasons.map(function (t, i) { return [arNum(i + 1) + '.', t]; }), 'pt-list'));
    sec1.appendChild(rBox);

    sec1.appendChild(kvPairsNode([
      [['عدد أعضاء الفريق', arNum(team.length)], ['اسم المعلم/المشرف', fillLine(f.supervisor || cover.supervisor)]],
      [['المدرسة والإدارة التعليمية', fillLine(schoolLine)]],
      [['تاريخ بدء المشروع', fillLine(fmtDateOut(f.start))], ['الموعد النهائي للتسليم', fillLine(fmtDateOut(f.due))]]
    ]));

    var oBox = mk('div', 'pt-block');
    oBox.appendChild(tableCaption(null, 'صلة المشروع بالمقرر الدراسي ونواتج التعلم:'));
    oBox.appendChild(paperTable(null, outcomes.map(function (t, i) { return [arNum(i + 1) + '.', t]; }), 'pt-list'));
    sec1.appendChild(oBox);

    var dBox = mk('div', 'pt-block');
    dBox.appendChild(tableCaption(null, 'توزيع الأسئلة الفرعية'));
    var teamRows = [];
    for (var ti = 0; ti < 5; ti++) {
      var st5 = team[ti] || {};
      teamRows.push([fillLine(st5.name), fillLine(st5.subQ)]);
    }
    dBox.appendChild(paperTable(['اسم الطالب', 'السؤال الفرعي'], teamRows, 'pt-team'));
    sec1.appendChild(dBox);

    var gBox = mk('div', 'pt-block');
    gBox.appendChild(tableCaption(null, 'والآن....اختاروا اسم مجموعتكم!'));
    gBox.appendChild(kvTableNode([['اسم المجموعة', fillLine(f.group)]]));
    sec1.appendChild(gBox);

    /* حقول زيادة على الاستمارة الرسمية — بتتحط بعد حقولها كلها عشان الترتيب الرسمي ميتغيّرش */
    var xBox = mk('div', 'pt-block');
    xBox.appendChild(tableCaption(null, 'بيانات منهجية (زيادة على الاستمارة)'));
    xBox.appendChild(kvTableNode([
      ['الوحدة التعليمية', fillLine(plan.unit)],
      ['المفاهيم المتضمنة', fillLine((plan.concepts || []).join(' · '))],
      ['الهدف العام من البحث', fillLine(plan.generalGoal)]
    ]));
    sec1.appendChild(xBox);
    sec1.appendChild(mk('p', 'pt-note', 'المشروع البحثي بـ ١٥ درجة من المادة، والتقرير من ٣٠٠٠ إلى ٥٠٠٠ كلمة، وفريق من ٤ إلى ٥ طلاب.'));
    nodes.push(sectionNode('١', 'بيانات المشروع والفريق', sec1, 'استمارة الوزارة'));

    /* ---- ٢) صفحة فردية لكل طالب ---- */
    var head2 = mk('p', 'para', 'صفحة مستقلة لكل عضو: بياناته، سؤاله الفرعي، أدواته، وخريطته الزمنية على ست مراحل.');
    nodes.push(sectionNode('٢', 'صفحات الطلاب وخطة كل طالب', head2, team.length + ' صفحات'));
    team.forEach(function (st, i) {
      var box = mk('div');
      box.appendChild(mk('p', 'pt-note', 'يتم كتابة هذا الجزء بشكل فردي.'));
      box.appendChild(kvTableNode([
        ['اسم الطالب', fillLine(st.name)],
        ['اسم المجموعة البحثية', fillLine(st.group)],
        ['السؤال البحثي الرئيسي', fillLine(f.mainQ || plan.mainQuestion)]
      ]));
      var stageBox = mk('div', 'pt-block');
      stageBox.appendChild(tableCaption(null, 'المرحلة الأولى: التهيئة واختيار خطة المشروع وإعداد خطة العمل'));
      stageBox.appendChild(kvTableNode([
        ['السؤال الفرعي المسئول عنه', fillLine(st.subQ)],
        ['الأدوات التي أرغب في استخدامها في المشروع', st.tools.length ? st.tools.join(' · ') : FILL_LINE],
        ['مبررات اختيار الأدوات', fillLine(st.why)],
        ['العينة أو الفترة الزمنية', fillLine(st.sample)],
        ['المصادر الأولية المقترحة', fillLine(st.sources)],
        ['التحديات المحتملة', fillLine(st.challenges)]
      ]));
      stageBox.appendChild(mk('p', 'pt-note', 'الأدوات المتاحة: تجربة عملية في المعمل · استخدام مواقع المحاكاة · استبيان · تحليل بيانات · مقابلة / ملاحظة / تحليل وثائق / غيرها — وفي حالة اختيار أداة أخرى تُكتب في الفراغ.'));
      box.appendChild(stageBox);

      var tlBox = mk('div', 'pt-block');
      tlBox.appendChild(tableCaption(null, 'الخريطة الزمنية للمشروع'));
      tlBox.appendChild(mk('p', 'pt-note', 'تُحدَّث الخريطة عند الحاجة، مع تسجيل تاريخ التسليم الفعلي وما تم إنجازه.'));
      tlBox.appendChild(paperTable(
        ['المرحلة', 'المهام والأنشطة', 'حالة التنفيذ/ملاحظات', 'موعد البدء', 'موعد التسليم'],
        stages.map(function (sg, si) {
          return [arNum(si + 1) + '. ' + sg.name, fillLine(sg.tasks), sg.state || '', sg.start || '', sg.due || ''];
        }), 'pt-stages'));
      box.appendChild(tlBox);
      var sec = sectionNode(null, 'صفحة الطالب ' + (ORDINALS[i] || arNum(i + 1)) + (st.name ? ': ' + st.name : ''), box, st.role);
      sec.classList.add(i === 0 ? 'sec-first' : 'sec-break');
      nodes.push(sec);

      /* صفحة ملاحظات الجلسة — زي الصفحة التالتة في الاستمارة الرسمية */
      var nBox = mk('div');
      nBox.appendChild(mk('p', 'pt-note', 'يقوم المعلم بالاستماع وإعطاء ملاحظات سواء داعمة أو للتعديل، ويدوّن الطالب الملاحظات:'));
      nBox.appendChild(tableCaption(null, 'ملاحظات جلسة المراجعة الأولى:'));
      nBox.appendChild(blankLines(7));
      nBox.appendChild(mk('p', 'pt-note', 'قبل الجلسة الثانية يقوم الطالب بكتابة التالي:'));
      nBox.appendChild(tableCaption(null, 'التعديلات التي أُجريت بعد المراجعة:'));
      nBox.appendChild(blankLines(7));
      nBox.appendChild(mk('p', 'pt-note', 'يقوم المعلم في بداية الجلسة التالية بمراجعة التعديلات مع الطالب للتأكد من القيام بها أو لمناقشة الطالب إذا كانت هناك مستجدات أخرى.'));
      var nSec = sectionNode(null, 'ملاحظات المراجعة — ' + (st.name || ('الطالب ' + (ORDINALS[i] || arNum(i + 1)))), nBox);
      nSec.classList.add('sec-break');
      nodes.push(nSec);
    });

    /* ---- ٣) الفهرس وتوزيع الأسئلة الفرعية ---- */
    var idxRows = [
      { n: '١', t: 'بيانات المشروع والفريق' },
      { n: '٢', t: 'صفحات الطلاب وخطة كل طالب' },
      { n: '٣', t: 'فهرس المحتويات وتوزيع الأسئلة الفرعية' },
      { n: '٤', t: 'المقدمة وأهمية الموضوع وأهداف البحث' },
      { n: '٥', t: 'أقسام البحث' }
    ];
    team.forEach(function (st, i) {
      idxRows.push({ n: '', t: 'القسم ' + (ORDINALS[i] || arNum(i + 1)) + ': ' + fillLine(st.subQ) });
    });
    idxRows.push({ n: '٦', t: 'النتائج وجدولها وقراءة المنحنيات والاستنتاج والتوصيات' });
    idxRows.push({ n: '٧', t: 'المراجع والمصادر' });
    if (withSurvey) idxRows.push({ n: '٨', t: 'ملحق: الاستبيان' });
    var idxBox = mk('div', 'index-list');
    idxRows.forEach(function (r) {
      var row = mk('div', 'index-row');
      row.appendChild(mk('b', null, r.n || '·'));
      row.appendChild(mk('span', null, r.t));
      row.appendChild(mk('i', null, ''));
      idxBox.appendChild(row);
    });
    var sec3 = mk('div');
    sec3.appendChild(subBlock('فهرس المحتويات', idxBox));
    var dBox2 = mk('div', 'pt-block');
    dBox2.appendChild(tableCaption(null, 'توزيع الأعضاء على الأسئلة الفرعية'));
    dBox2.appendChild(paperTable(['م', 'اسم الطالب', 'السؤال الفرعي', 'القسم'], team.map(function (st, i) {
      return [arNum(i + 1), fillLine(st.name), fillLine(st.subQ), 'القسم ' + (ORDINALS[i] || arNum(i + 1))];
    }), 'pt-team'));
    sec3.appendChild(dBox2);
    nodes.push(sectionNode('٣', 'فهرس المحتويات وتوزيع الأسئلة الفرعية', sec3));

    /* ---- ٤) المقدمة وأهمية الموضوع وأهداف البحث ---- */
    var sec4 = mk('div');
    var introParas = mk('div', 'para-list');
    (plan.introduction || []).forEach(function (t) { introParas.appendChild(mk('p', 'para', aiRefText(t))); });
    if (introParas.childNodes.length) sec4.appendChild(subBlock('المقدمة', introParas));
    if ((plan.importance || []).length) sec4.appendChild(subBlock('أهمية الموضوع', listNode(plan.importance)));
    if ((plan.objectives || []).length) sec4.appendChild(subBlock('أهداف البحث', listNode(plan.objectives)));
    nodes.push(sectionNode('٤', 'المقدمة وأهمية الموضوع وأهداف البحث', sec4));

    /* ---- ٥) أقسام البحث ---- */
    var head5 = mk('p', 'para', 'كل قسم باسم السؤال الفرعي لصاحبه، وبينتهي بمصادر الجزء.');
    nodes.push(sectionNode('٥', 'أقسام البحث', head5, team.length + ' أقسام'));
    team.forEach(function (st, i) {
      var box = mk('div');
      box.appendChild(mk('p', 'mini-head', 'الطالب: ' + fillLine(st.name) + ' — ' + (st.role || '')));
      var paras = mk('div', 'para-list');
      var stBody = (st.body && st.body.length) ? st.body : st.points;
      if (stBody.length) {
        stBody.forEach(function (p) { paras.appendChild(mk('p', 'para', aiRefText(p))); });
      } else {
        paras.appendChild(mk('p', 'para', FILL_LINE));
      }
      box.appendChild(paras);
      var mine = officialSectionSources(srcAll, i, team.length);
      var srcBox = mk('div', 'sec-src');
      srcBox.appendChild(mk('p', 'mini-head', 'المصادر التي اعتمد عليها الطالب في هذا الجزء:'));
      if (mine.length) {
        mine.forEach(function (it, k) {
          srcBox.appendChild(mk('p', 'para' + (isLatinText(apaEntry(it)) ? ' ltr' : ''), arNum(k + 1) + '. ' + apaEntry(it)));
        });
      } else {
        srcBox.appendChild(mk('p', 'para', FILL_LINE));
      }
      box.appendChild(srcBox);
      var sec = sectionNode(null, 'القسم ' + (ORDINALS[i] || arNum(i + 1)) + ': ' + fillLine(st.subQ), box, st.name || '');
      sec.classList.add(i === 0 ? 'sec-first' : 'sec-break');
      nodes.push(sec);
    });

    /* ---- ٦) النتائج وجدولها وقراءة المنحنيات والاستنتاج والتوصيات ---- */
    var sec6 = mk('div');
    if ((plan.results || []).length) sec6.appendChild(subBlock('النتائج', listNode(plan.results)));
    if ((plan.resultsMatrix || []).length) {
      var mBox = mk('div', 'pt-block');
      mBox.appendChild(tableCaption(null, 'جدول النتائج: كل محور ونتيجته والدليل اللي بيسندها'));
      mBox.appendChild(paperTable(['المحور', 'النتيجة', 'الدليل'], (plan.resultsMatrix || []).map(function (x) {
        return [fillLine(x.axis), fillLine(x.finding), fillLine(x.evidence)];
      }), 'pt-matrix'));
      sec6.appendChild(mBox);
    }
    if ((plan.curves || []).length) sec6.appendChild(subBlock('قراءة المنحنيات', listNode(plan.curves)));
    if ((plan.conclusion || []).length) sec6.appendChild(subBlock('الاستنتاج', listNode(plan.conclusion)));
    if ((plan.recommendations || []).length) sec6.appendChild(subBlock('التوصيات', listNode(plan.recommendations)));
    nodes.push(sectionNode('٦', 'النتائج وجدولها وقراءة المنحنيات والاستنتاج والتوصيات', sec6));

    /* ---- ٧) المراجع والمصادر ---- */
    var refBox = mk('div');
    if (srcAll.length) {
      var list = mk('div', 'src-list');
      srcAll.forEach(function (it, i) { list.appendChild(sourceRow(it, i)); });
      refBox.appendChild(list);
      refBox.appendChild(mk('p', 'pt-note', 'المراجع بأسلوب APA 7 ومرتّبة أبجديًا. راجعها وأضف اللي ناقص قبل التسليم.'));
    } else {
      refBox.appendChild(mk('p', 'para', 'لسه مفيش مصادر محفوظة مع الخطة دي. جرّب «خطة تانية» عشان تتجمع المصادر، أو اكتب مراجعك بنفسك.'));
    }
    nodes.push(sectionNode('٧', 'المراجع والمصادر', refBox, srcAll.length ? srcAll.length + ' مرجع' : ''));

    /* ---- ٨) ملحق الاستبيان ---- */
    if (withSurvey) {
      var sec8 = mk('div');
      sec8.appendChild(mk('p', 'para', 'أداة جمع البيانات المستخدمة في البحث: استبيان. العبارات بتتكتب هنا بالصيغة اللي اتوزّعت على المشاركين.'));
      var surveyRows = team.map(function (st, i) {
        return [arNum(i + 1), fillLine(st.subQ), '', ''];
      });
      var sBox = mk('div', 'pt-block');
      sBox.appendChild(tableCaption(null, 'محاور الاستبيان'));
      sBox.appendChild(paperTable(['م', 'محور الاستبيان (السؤال الفرعي)', 'عبارات الاستبيان', 'عدد العبارات'], surveyRows, 'pt-survey'));
      sec8.appendChild(sBox);
      nodes.push(sectionNode('٨', 'ملحق: الاستبيان', sec8));
    }

    /* ---- ملحق الإفصاح (لو الخيار مفتوح في الإعدادات) ---- */
    if (withAi) {
      var aiNum = withSurvey ? '٩' : '٨';
      var sec9 = mk('div');
      sec9.appendChild(tableCaption(null, 'بيان الإفصاح عن استخدام الأدوات الرقمية والذكاء الاصطناعي'));
      var rows = aiRowsRef();
      sec9.appendChild(paperTable(AI_COLS.map(function (c) { return c.h; }), rows.map(function (r) {
        return AI_COLS.map(function (c) { return r[c.k] || ''; });
      }), 'pt-ai'));
      var aiSec = sectionNode(aiNum, 'ملحق: استمارة الإفصاح عن استخدام أدوات الذكاء الاصطناعي', sec9);
      aiSec.classList.add('sec-ai');   /* سويتش الإفصاح بيخفيها من الشاشة والطباعة والـPDF */
      nodes.push(aiSec);
    }

    return nodes;
  }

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

  function frontMatterNode() {
    var wrap = mk('div', 'front');
    var a = mk('div', 'front-block');
    a.appendChild(mk('p', 'mini-head', 'فهرس المحتويات'));
    var list = mk('div', 'index-list');
    PAPER_TOC.forEach(function (t, i) {
      var row = mk('div', 'index-row' + (i === 9 ? ' idx-ai' : ''));
      row.appendChild(mk('b', null, arNum(i + 1)));
      row.appendChild(mk('span', null, t));
      row.appendChild(mk('i', null, ''));
      list.appendChild(row);
    });
    a.appendChild(list);
    var b = mk('div', 'front-block');
    b.appendChild(mk('p', 'mini-head', 'فهرس الجداول'));
    var l2 = mk('div', 'index-list idx-tables');
    TABLES_TOC.forEach(function (t, i) {
      var row = mk('div', 'index-row' + (i === 2 ? ' idx-ai' : ''));
      row.appendChild(mk('b', null, 'جدول ' + t.n));
      row.appendChild(mk('span', null, t.t));
      row.appendChild(mk('i', null, t.where));
      l2.appendChild(row);
    });
    b.appendChild(l2);
    wrap.appendChild(a);
    wrap.appendChild(b);
    return wrap;
  }

  function abstractNode(plan) {
    var wrap = mk('div');
    wrap.appendChild(mk('p', 'abstract-text', plan.abstract || '—'));
    if (plan.keywords.length) {
      var row = mk('div', 'kw-row');
      row.appendChild(mk('span', 'kw-label', 'الكلمات المفتاحية:'));
      plan.keywords.forEach(function (k) { row.appendChild(mk('span', 'kw', k)); });
      wrap.appendChild(row);
    }
    return wrap;
  }

  function introNode(plan) {
    var wrap = mk('div');
    var paras = mk('div', 'para-list');
    plan.introduction.forEach(function (t) { paras.appendChild(mk('p', 'para', aiRefText(t))); });
    if (paras.childNodes.length) wrap.appendChild(paras);
    if (plan.problem) wrap.appendChild(subBlock('مشكلة البحث', mk('p', 'para', plan.problem)));
    if (plan.importance.length) wrap.appendChild(subBlock('أهمية البحث', listNode(plan.importance)));
    return wrap;
  }

  function teamRows() {
    var f = currentFollowData();
    var rows = [];
    (f.students || []).forEach(function (st, i) {
      if (!st || (!st.name && !st.subQ)) return;
      var r = (state.plan && state.plan.researches[i]) || {};
      rows.push([
        arNum(rows.length + 1),
        st.name || ('الطالب ' + studentNo(i)),
        st.role || (rows.length === 0 ? 'قائد الفريق' : 'عضو فريق'),
        st.subQ || r.question || '—',
        'المرحلة ' + (ORDINALS_F[i] || arNum(i + 1))
      ]);
    });
    return rows;
  }

  function questionsNode(plan) {
    var wrap = mk('div');
    if (plan.questions.length) wrap.appendChild(subBlock('الأسئلة البحثية الفرعية', listNode(plan.questions)));
    if (plan.objectives.length) wrap.appendChild(subBlock('أهداف البحث', listNode(plan.objectives)));
    if (plan.hypotheses.length) wrap.appendChild(subBlock('فرضيات البحث', listNode(plan.hypotheses)));
    var rows = teamRows();
    if (rows.length) {
      var t1 = mk('div', 'pt-block');
      t1.appendChild(tableCaption('١', TABLES_TOC[0].t));
      t1.appendChild(paperTable(['م', 'اسم الطالب', 'الدور', 'السؤال الفرعي المسؤول عنه', 'المحور'], rows, 'pt-team'));
      t1.id = 'teamTable';
      wrap.appendChild(t1);
    }
    return wrap;
  }

  function theoryNode(plan) {
    var box = mk('div', 'res-list');
    plan.researches.forEach(function (r, i) {
      var block = mk('div', 'res-block');
      var head = mk('div', 'res-head');
      head.appendChild(mk('span', 'res-num', 'المرحلة ' + (ORDINALS_F[i] || arNum(i + 1))));
      head.appendChild(mk('span', 'res-title', r.title));
      if (r.years) head.appendChild(mk('span', 'res-years', '(' + r.years + ')'));
      block.appendChild(head);
      if (r.question) block.appendChild(mk('p', 'res-q', r.question));
      var rBody = (r.body && r.body.length) ? r.body : r.points;
      if (rBody.length) block.appendChild(listNode(rBody, 'res-points'));
      box.appendChild(block);
    });
    return box;
  }

  function methodNode(plan) {
    var m = plan.methodology || {};
    var wrap = mk('div');
    if (m.approach) {
      var line = mk('p', 'method-line');
      line.appendChild(mk('b', null, 'المنهج: '));
      line.appendChild(document.createTextNode(m.approach));
      wrap.appendChild(line);
    }
    if (m.tools.length) {
      var chips = mk('div', 'kw-row');
      chips.appendChild(mk('span', 'kw-label', 'أدوات جمع البيانات:'));
      m.tools.forEach(function (t) { chips.appendChild(mk('span', 'kw', t)); });
      wrap.appendChild(chips);
    }
    if (m.sample) wrap.appendChild(subBlock('العينة أو مجتمع الدراسة', mk('p', 'para', m.sample)));
    if (m.ethics.length) wrap.appendChild(subBlock('الضوابط الأخلاقية', listNode(m.ethics)));
    return wrap;
  }

  function resultsNode(plan) {
    var wrap = mk('div');
    if (plan.results.length) wrap.appendChild(subBlock('النتائج', listNode(plan.results)));
    if (plan.resultsMatrix.length) {
      var t2 = mk('div', 'pt-block');
      t2.appendChild(tableCaption('٢', TABLES_TOC[1].t));
      t2.appendChild(paperTable(['المحور', 'النتيجة الأساسية', 'الدليل'], plan.resultsMatrix.map(function (r) {
        return [r.axis, r.finding, r.evidence];
      }), 'pt-matrix'));
      wrap.appendChild(t2);
    }
    return wrap;
  }

  function conclusionNode(plan) {
    var wrap = mk('div');
    if (plan.conclusion.length) wrap.appendChild(subBlock('الاستنتاج', listNode(plan.conclusion)));
    if (plan.recommendations.length) wrap.appendChild(subBlock('التوصيات', listNode(plan.recommendations)));
    var rf = plan.reflection || {};
    var groups = [
      { t: 'الدروس المستفادة', v: rf.lessons },
      { t: 'جوانب القوة', v: rf.strengths },
      { t: 'جوانب التحسين المستقبلية', v: rf.improvements }
    ].filter(function (g) { return g.v && g.v.length; });
    if (groups.length) {
      var cols = mk('div', 'three-col');
      groups.forEach(function (g) { cols.appendChild(subBlock(g.t, listNode(g.v))); });
      wrap.appendChild(subBlock('التأمل الذاتي', cols));
    }
    return wrap;
  }

  function disclosureNode() {
    var wrap = mk('div');
    wrap.appendChild(tableCaption('٣', TABLES_TOC[2].t));
    var rows = aiRowsRef();
    var table = mk('table', 'pt pt-ai');
    var thead = document.createElement('thead');
    var tr = document.createElement('tr');
    AI_COLS.forEach(function (c) { tr.appendChild(mk('th', null, c.h)); });
    if (!state.readOnly) tr.appendChild(mk('th', 'pt-del-col', ''));
    thead.appendChild(tr);
    table.appendChild(thead);
    var tbody = document.createElement('tbody');

    function drawRows() {
      tbody.innerHTML = '';
      rows.forEach(function (row, ri) {
        var trEl = document.createElement('tr');
        AI_COLS.forEach(function (c) {
          var td = mk('td', null, row[c.k] || '');
          td.contentEditable = state.readOnly ? 'false' : 'true';
          td.spellcheck = false;
          td.dataset.k = c.k;
          if (!state.readOnly) {
            td.addEventListener('input', function () {
              rows[ri][c.k] = td.textContent.trim();
              state.follow = state.follow || {};
              state.follow.aiRows = rows;
              scheduleFollowSave();
            });
          }
          trEl.appendChild(td);
        });
        if (!state.readOnly) {
          var tdDel = mk('td', 'pt-del-col');
          var del = mk('button', 'pt-del', '✕');
          del.type = 'button';
          del.title = 'احذف الصف';
          del.addEventListener('click', function () {
            if (rows.length === 1) { toast('سيب صف واحد على الأقل في بيان الإفصاح.', true); return; }
            rows.splice(ri, 1);
            state.follow = state.follow || {};
            state.follow.aiRows = rows;
            scheduleFollowSave();
            drawRows();
          });
          tdDel.appendChild(del);
          trEl.appendChild(tdDel);
        }
        tbody.appendChild(trEl);
      });
    }
    drawRows();
    table.appendChild(tbody);
    var scroll = mk('div', 'pt-wrap');
    scroll.appendChild(table);
    wrap.appendChild(scroll);

    if (!state.readOnly) {
      var tools = mk('div', 'pt-actions');
      var add = mk('button', 'link-btn', '+ ضيف أداة تانية');
      add.type = 'button';
      add.addEventListener('click', function () {
        rows.push({ tool: '', purpose: '', stage: '', check: '' });
        state.follow = state.follow || {};
        state.follow.aiRows = rows;
        scheduleFollowSave();
        drawRows();
        var last = tbody.lastChild;
        if (last && last.firstChild) last.firstChild.focus();
      });
      tools.appendChild(add);
      scroll.appendChild(tools);
    }
    wrap.appendChild(mk('p', 'pt-note', 'الصف الأول بيتولّد تلقائيًا لأن مِحبرة اتستخدمت في التخطيط والصياغة. عدّل الصفوف أو ضيف الأدوات اللي فريقك استخدمها فعلاً قبل التسليم.'));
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

  function apaEntry(item) {
    var site = (item.site || item.domain || '').trim();
    var year = (item.year || '').trim();
    var title = (item.title || item.url || '').trim().replace(/\s+/g, ' ');
    title = title.replace(/[\s.،,]+$/, '');
    var y = year ? '(' + year + ').' : '(n.d.).';
    var parts = [];
    if (site) parts.push(site + '.');
    parts.push(y);
    if (title) parts.push(/[.!?؟]$/.test(title) ? title : title + '.');
    return parts.join(' ');
  }

  function isLatinText(t) { return !!t && !AR_RE.test(t); }

  function apaSortKey(item) {
    return ((item.site || item.domain || '') + ' ' + (item.title || '')).toLowerCase();
  }

  function sourceRow(item, i) {
    var row = mk('div', 'src');
    row.appendChild(mk('span', 'src-idx', arNum(i + 1)));
    var entryTxt = apaEntry(item);
    var entry = mk('p', 'src-apa' + (isLatinText(entryTxt) ? ' ltr' : ''), entryTxt);
    if (isLatinText(entryTxt)) entry.setAttribute('dir', 'ltr');
    row.appendChild(entry);
    var a = mk('a', 'src-title', item.url || '');
    a.href = item.url; a.target = '_blank'; a.rel = 'noopener noreferrer';
    a.textContent = item.url;
    row.appendChild(a);
    var meta = mk('div', 'src-meta');
    if (item.site || item.domain) meta.appendChild(mk('span', 'src-domain', item.site || item.domain));
    if (item.year) meta.appendChild(mk('span', 'src-kind', item.year));
    if (KIND_LABEL[item.kind]) meta.appendChild(mk('span', 'src-kind', KIND_LABEL[item.kind]));
    if (item.meta) meta.appendChild(mk('span', null, item.meta));
    row.appendChild(meta);
    if (item.snippet) {
      var sn = mk('p', 'src-snippet' + (isLatinText(item.snippet) ? ' ltr' : ''), item.snippet);
      if (isLatinText(item.snippet)) sn.setAttribute('dir', 'ltr');
      row.appendChild(sn);
    }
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
      container.appendChild(mk('p', 'pt-note', 'قائمة المراجع بتتبني من المصادر اللي مِحبرة جابتها. من غير مصادر مفيش مراجع تتكتب.'));
      return;
    }
    if (result.note) container.appendChild(srcStateNode('warn', result.note));
    var items = result.items.slice().sort(function (a, b) {
      return apaSortKey(a).localeCompare(apaSortKey(b), 'ar');
    });
    var list = mk('div', 'src-list');
    items.forEach(function (it, i) { list.appendChild(sourceRow(it, i)); });
    container.appendChild(list);
    container.appendChild(mk('p', 'pt-note', 'المراجع بأسلوب APA 7 ومرتّبة أبجديًا. اللي من غير سنة مكتوب (n.d.)، واللي من غير مؤلف مكتوب باسم الموقع. راجعها وأضف اللي ناقص قبل التسليم.'));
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
    plan = ensurePlanShape(plan);
    state.plan = plan;
    clearBody();
    setTitle(plan.title || state.topic);
    setMeta(plan);
    el.sheetTools.hidden = true;

    /* المصادر بتظهر في مكانين: قسم ٥ في تبويب «الخطة» وقسم ٩ في تبويب «البحث».
       كل مكان بياخد نود لوحده — نفس النود في أبوين بيتنقل مش بيتكرر، والقسم التاني بيطلع فاضي. */
    var sourcesBox = mk('div');
    var sourcesBoxR = mk('div');
    var preloaded = opts.sources || null;
    function renderBothSources(res) {
      renderSources(sourcesBox, res);
      renderSources(sourcesBoxR, res);
    }
    function sourcesBusy(text) {
      sourcesBox.innerHTML = '';
      sourcesBoxR.innerHTML = '';
      sourcesBox.appendChild(srcStateNode('busy', text));
      sourcesBoxR.appendChild(srcStateNode('busy', text));
    }
    if (preloaded) renderBothSources(preloaded);
    else sourcesBusy('بيدوّر على مصادر حقيقية…');

    /* ============ تبويب «الخطة» ============ */
    var secQ = sectionNode(1, 'السؤال الرئيسي', mainQuestionNode(plan));
    var secIdx = sectionNode(2, 'فهرس البحث', indexNode(plan), (plan.pages || pageTarget()) + ' صفحة');
    var secRes = sectionNode(3, 'الأبحاث الخمسة', researchesNode(plan), plan.researches.length + ' أبحاث');
    var secIntro = sectionNode(4, 'المقدمة والخاتمة', introConclusionNode(plan));
    var secSrc = sectionNode(5, 'المصادر', sourcesBox);
    var secTime = sectionNode(6, 'الخريطة الزمنية', timelineNode(plan), plan.timeline.length + ' مراحل');
    [secQ, secIdx, secRes, secIntro, secSrc, secTime].forEach(function (n) { el.sheetBody.appendChild(n); });

    /* ============ تبويب «البحث» أو «الاستمارة» ============ */
    var researchNodes;
    if (officialMode()) {
      researchNodes = officialFormNodes(plan);
      syncShapeLabels('official');
    } else if (bookletMode()) {
      researchNodes = bookletNodes(plan);
      syncShapeLabels('booklet');
    } else if (teacherMode()) {
      researchNodes = teacherNodes(plan);
      syncShapeLabels('teacher');
      syncTeacherBar(plan);
    } else if (thesisMode()) {
      researchNodes = thesisNodes(plan);
      syncShapeLabels('thesis');
    } else {
      var rFront = sectionNode(null, 'الفهرس', frontMatterNode());
      var r1 = sectionNode(1, PAPER_TOC[0], abstractNode(plan), 'Abstract');
      var r2 = sectionNode(2, PAPER_TOC[1], introNode(plan));
      var r3 = sectionNode(3, PAPER_TOC[2], questionsNode(plan));
      var r4 = sectionNode(4, PAPER_TOC[3], theoryNode(plan), plan.researches.length + ' محاور');
      var r5 = sectionNode(5, PAPER_TOC[4], methodNode(plan));
      var r6 = sectionNode(6, PAPER_TOC[5], resultsNode(plan));
      var r7 = sectionNode(7, PAPER_TOC[6], listNode(plan.discussion));
      var r8 = sectionNode(8, PAPER_TOC[7], conclusionNode(plan));
      var r9 = sectionNode(9, PAPER_TOC[8], sourcesBoxR, 'APA 7');
      var r10 = sectionNode(10, PAPER_TOC[9], disclosureNode(), 'جدول ٣');
      r10.classList.add('sec-ai');
      researchNodes = [rFront, r1, r2, r3, r4, r5, r6, r7, r8, r9, r10];
      syncShapeLabels('academic');
    }
    researchNodes.forEach(function (n) { el.researchBody.appendChild(n); });
    researchNodes.forEach(function (n) { n.classList.add('on'); });
    if (el.tabResearch) el.tabResearch.hidden = false;
    if (!teacherMode()) { var tb0 = $('teacherBar'); if (tb0) tb0.hidden = true; }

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
        renderBothSources(res);
        setStep('sources', 'done');
      }
      state.sources = res;
      /* ورقة الاستمارة بتبني المراجع جوا الأقسام، فلما المصادر توصل بتتحدث. */
      if (officialMode()) refreshOfficialSheet();
      /* البحث الأكاديمي: المراجع بتتحط من المصادر الحقيقية، فلما توصل بنعيد الرسم مرة واحدة. */
      if (!preloaded && thesisMode() && state.plan === plan && !state.readOnly && res && (res.items || []).length) {
        paint(plan, { sources: res });
      }
      /* ورقة المعلم: بعد ما المصادر توصل، بنسأل الموديل يختار مصدر كل فقرة، وبعدين بنعيد الرسم. */
      if (teacherMode() && !state.readOnly && res && (res.items || []).length) {
        assignAllSources(plan).then(function (changed) {
          if (changed && state.plan === plan && teacherMode()) paint(plan, { sources: state.sources });
        });
      }
      return res;
    }).catch(function () {
      if (!preloaded) renderBothSources({ status: 'error', note: 'حصلت مشكلة وأنا بجيب المصادر. الخطة زي ما هي.' });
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
    if (item.trackKey && TRACKS[item.trackKey] && el.track) { el.track.value = item.trackKey; syncTrackField(true); }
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

  /* ترقيم الطالب يبدأ من ١ دائمًا، مهما كان الاندكس جاي منين (صفر أو نص أو مش موجود). */
  function studentNo(i) {
    var n = parseInt(i, 10);
    if (!isFinite(n) || n < 0) n = 0;
    return arNum(n + 1);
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

    /* وضع «لغة البحث: English»: عناوين المستند اللي بيولّدها الكود بتتحول إنجليزي.
       محتوى الخطة نفسه (اللي الـAI كتبه) بيفضل زي ما هو. */
    var EN = model.lang === 'en';
    function tr(t) {
      if (!EN || t == null) return t;
      var k = String(t);
      if (Object.prototype.hasOwnProperty.call(EN_T, k)) return EN_T[k];
      for (var i = 0; i < EN_KEYS.length; i++) {
        var key = EN_KEYS[i];
        /* بس المفاتيح اللي شكلها «عنوان: » أو «جدول (» — عشان منلخبطش نص الخطة نفسه */
        if (key.length < 5 || !/(: |— |\()$/.test(key)) continue;
        if (k.indexOf(key) === 0) return EN_T[key] + k.slice(key.length);
      }
      return k;
    }
    function ord(n) { return EN ? String(n) : arNum(n); }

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
      if (!o.ltr) out += '<w:rtl/>';
      out += '</w:rPr>';
      return out;
    }

    function para(text, o) {
      o = o || {};
      text = tr(text);
      var plain = text == null ? '' : String(text);
      /* نص إنجليزي خالص = باراجراف LTR، عشان علامات الترقيم زي ? و: تفضل في مكانها */
      var ltrText = !!o.ltr || (!AR_RE.test(plain) && /[A-Za-z]/.test(plain));
      o = Object.assign({}, o, { ltr: ltrText });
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
      var al = o.align || (o.ltr ? 'left' : '');
      if (al === 'right' && !o.ltr) al = '';
      if (al) p += '<w:jc w:val="' + al + '"/>';
      p += '</w:pPr>';
      if (plain) {
        var shown = (ltrText || o.raw) ? plain : bidiText(plain);
        p += '<w:r>' + rpr(o) + '<w:t xml:space="preserve">' + escXml(shown) + '</w:t></w:r>';
      }
      return p + '</w:p>';
    }

    function linkPara(text, url, o) {
      o = o || {};
      var id = rel(url);
      var pPr = '<w:pPr><w:bidi/><w:spacing w:before="0" w:after="' + (o.after == null ? 40 : o.after) +
        '" w:line="300" w:lineRule="auto"/><w:jc w:val="' + (o.align || 'both') + '"/></w:pPr>';
      return '<w:p>' + pPr + '<w:hyperlink r:id="' + id + '"><w:r>' +
        rpr({ size: o.size || 24, color: '0563C1', underline: true }) +
        '<w:t xml:space="preserve">' + '\u202A' + escXml(text) + '\u202C' + '</w:t></w:r></w:hyperlink></w:p>';
    }

    var PAGE_W = 9070;

    function cellXml(text, pct, o) {
      o = o || {};
      var tcPr = '<w:tcPr><w:tcW w:w="' + Math.round(pct * 50) + '" w:type="pct"/>' +
        (o.shade ? '<w:shd w:val="clear" w:color="auto" w:fill="F2ECDE"/>' : '') +
        '<w:vAlign w:val="center"/></w:tcPr>';
      return '<w:tc>' + tcPr + para(text, {
        size: o.size || 22, bold: o.bold, align: o.align || 'right',
        after: o.after == null ? 0 : o.after, line: 280, color: o.color, keepNext: o.keepNext
      }) + '</w:tc>';
    }

    function table(rows, widths, opts) {
      opts = opts || {};
      /* جدول قصير = يفضل في صفحة واحدة: keepNext على كل الصفوف ما عدا الأخير. */
      var keepAll = opts.keepTogether !== false && rows.length <= 12;
      var out = '<w:tbl><w:tblPr>' + (EN ? '' : '<w:bidiVisual/>') + '<w:tblW w:w="5000" w:type="pct"/>' +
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
      rows.forEach(function (r, ri) {
        var isLast = ri === rows.length - 1;
        out += '<w:tr><w:trPr><w:cantSplit/>' + (ri === 0 ? '<w:tblHeader/>' : '') + '</w:trPr>';
        r.forEach(function (c, ci) {
          out += cellXml(c.text, widths[ci], {
            bold: c.bold, shade: c.shade, align: c.align, size: c.size, color: c.color,
            keepNext: keepAll && !isLast, after: isLast ? 140 : 0
          });
        });
        out += '</w:tr>';
      });
      out += '</w:tbl>';
      return out + tinyPara();
    }

    function secTitle(t) {
      return para(t, { size: 28, bold: true, align: 'right', before: 160, after: 120, keepNext: true, color: '7A2E22' });
    }

    var body = '';
    var subjLabel = subjectLabel(plan.subjectKey);
    var docKind = model.docKind === 'official' ? 'official'
      : (model.docKind === 'booklet' ? 'booklet'
      : (model.docKind === 'teacher' ? 'teacher'
      : (model.docKind === 'thesis' ? 'thesis' : (model.docKind === 'plan' ? 'plan' : 'research'))));

    /* ---- ملف فردي لطالب واحد ---- */
    if (model.solo) {
      var st = model.solo.student, si = model.solo.index;
      var fm = model.form || {};
      body += para('خطة عمل الطالب', { size: 34, bold: true, align: 'center', after: 60 });
      body += para((st.name || ('الطالب ' + studentNo(si))) + ' — ' + (fm.title || plan.title || ''),
        { size: 26, bold: true, align: 'center', after: 240, color: '6B6459' });
      var soloRows = [
        ['الطالب', st.name || ('الطالب ' + studentNo(si))],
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
          para(r[1] || '', { size: 22, after: 0, line: 280 }) + '</w:tc>' +
          '</w:tr>';
      });
      soloTbl += '</w:tbl>';
      body += soloTbl + tinyPara();
      var soloSect = '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/>' +
        '<w:pgMar w:top="1418" w:right="1418" w:bottom="1418" w:left="1418" w:header="708" w:footer="708" w:gutter="0"/>' +
        (EN ? '' : '<w:bidi/>') + '<w:docGrid w:linePitch="360"/></w:sectPr>';
      return {
        doc: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<w:document xmlns:w="' + NS_W + '" xmlns:r="' + NS_R + '"><w:body>' + body + soloSect + '</w:body></w:document>',
        links: []
      };
    }

    /* ================= استمارة المشروع البحثي (البكالوريا المصرية) =================
       نفس ترتيب الاستمارة الوزارية: غلاف، بيانات المشروع والفريق، صفحة لكل طالب،
       فهرس وتوزيع الأسئلة الفرعية، مقدمة وأهمية وأهداف، خمسة أقسام كل واحد بسؤال
       صاحبه وبمصادره، خلاصة مشتركة، مراجع، وملحق الاستبيان لو الأداة استبيان. */
    if (docKind === 'official') {
      var of = model.form || {};
      var team = officialTeamFrom(plan, of, cover);
      var oStages = officialStages(of, plan);
      var withSurvey = officialSurvey(of, plan);
      var withAi = aiFormEnabled();
      var oSubj = of.subject || subjLabel;
      var oNames = team.map(function (s) { return s.name; }).filter(function (n) { return !!n; });
      var srcAll = ((model.sources && model.sources.items) || []).slice().sort(function (a, b) {
        return apaSortKey(a).localeCompare(apaSortKey(b), 'ar');
      });

      function oH(num, title, brk) {
        return para(num + '.  ' + title, {
          size: 32, bold: true, after: 160, before: brk ? 0 : 260,
          pageBreakBefore: !!brk, keepNext: true, color: '7A2E22'
        });
      }
      function oSub(t) {
        return para(t, { size: 26, bold: true, before: 160, after: 90, keepNext: true, color: '33302B' });
      }
      function oKv(rows, size) {
        return table(rows.map(function (r) {
          return [{ text: r[0], bold: true, shade: true, align: 'both', size: size }, { text: r[1] == null ? '' : String(r[1]), size: size }];
        }), [32, 68]);
      }
      function oCenter(text, o) {
        o = o || {};
        return para(text, {
          size: o.size || 28, bold: o.bold, align: 'center',
          after: o.after == null ? 90 : o.after, line: o.line || 300, color: o.color, raw: o.raw
        });
      }

      /* ---- الغلاف ---- */
      body += oCenter('وزارة التربية والتعليم والتعليم الفني', { size: 24, bold: true, after: 60 });
      body += oCenter('نظام البكالوريا المصرية', { size: 30, bold: true, after: 40 });
      body += oCenter(OFFICIAL_LINE, { size: 24, color: '444444', after: 40, raw: true });
      body += oCenter('النشاط التعليمي: «المشروع البحثي»', { size: 24, color: '444444', after: 40 });
      body += para('', { rule: true, after: 440 });
      body += oCenter('عنوان المشروع', { size: 22, color: '6B6459', after: 80 });
      body += para(plan.title || FILL_LINE, { size: 44, bold: true, align: 'center', after: 300, line: 340 });
      body += oCenter('المادة: ' + fillLine(oSubj), { after: 110 });
      if (oNames.length) {
        body += oCenter('أسماء الطلاب', { bold: true, after: 50 });
        oNames.forEach(function (n, i) {
          body += oCenter(arNum(i + 1) + '. ' + n + (i === 0 ? ' (قائد الفريق)' : ''), { bold: true, after: 40 });
        });
        body += para('', { after: 120 });
      } else {
        body += oCenter('أسماء الطلاب: ' + FILL_LINE, { after: 140 });
      }
      body += oCenter('إشراف: ' + fillLine(of.supervisor || cover.supervisor), { after: 100 });
      var oSchool = String(of.school || cover.school || '').trim();
      var oEdu = String(of.edu || cover.edu || '').trim();
      var oSchoolLine = (oSchool && oEdu) ? (oSchool + ' — ' + oEdu) : (oSchool || oEdu || FILL_LINE);
      body += oCenter('المدرسة والإدارة التعليمية: ' + oSchoolLine, { after: 100 });
      body += oCenter('العام الدراسي: ' + ltrRun(fillLine(cover.year)), { after: 100 });

      /* ---- ١) بيانات المشروع والفريق ---- */
      body += oH('١', 'بيانات المشروع والفريق', true);
      body += oKv([
        ['المادة الدراسية', fillLine(oSubj)],
        ['عنوان المشروع', fillLine(of.title || plan.title)],
        ['السؤال البحثي الرئيسي', fillLine(of.mainQ || plan.mainQuestion)]
      ]);

      body += oSub('سبب اختيار المجموعة للسؤال:');
      body += table(pad5(of.reasons).map(function (t, i) {
        return [{ text: arNum(i + 1) + '.', bold: true, align: 'center' }, { text: fillLine(t) }];
      }), [8, 92]);

      body += oKv([
        ['عدد أعضاء الفريق', arNum(team.length)],
        ['اسم المعلم/المشرف', fillLine(of.supervisor || cover.supervisor)],
        ['المدرسة والإدارة التعليمية', fillLine([String(of.school || cover.school || '').trim(), String(of.edu || cover.edu || '').trim()].filter(Boolean).join(' — '))],
        ['تاريخ بدء المشروع', fillLine(fmtDateOut(of.start))],
        ['الموعد النهائي للتسليم', fillLine(fmtDateOut(of.due))]
      ]);

      body += para('المشروع البحثي بـ ١٥ درجة من المادة، والتقرير من ٣٠٠٠ إلى ٥٠٠٠ كلمة، وفريق من ٤ إلى ٥ طلاب.',
        { size: 22, color: '777777', after: 160 });

      body += oSub('صلة المشروع بالمقرر الدراسي ونواتج التعلم:');
      body += table(pad5(of.outcomes).map(function (t, i) {
        return [{ text: arNum(i + 1) + '.', bold: true, align: 'center' }, { text: fillLine(t) }];
      }), [8, 92]);

      body += oSub('الزوايا البحثية لكل طالب (توزيع الأسئلة الفرعية)');
      body += table([[
        { text: 'م', bold: true, shade: true, align: 'center' },
        { text: 'اسم الطالب', bold: true, shade: true, align: 'center' },
        { text: 'الدور', bold: true, shade: true, align: 'center' },
        { text: 'السؤال الفرعي المسؤول عنه', bold: true, shade: true, align: 'center' }
      ]].concat(team.map(function (st, i) {
        return [
          { text: arNum(i + 1), align: 'center' },
          { text: fillLine(st.name), bold: true },
          { text: st.role || '' },
          { text: fillLine(st.subQ) }
        ];
      })), [8, 26, 16, 50]);

      /* ---- ٢) صفحة فردية لكل طالب ---- */
      body += oH('٢', 'صفحات الطلاب وخطة كل طالب', true);
      body += para('صفحة مستقلة لكل عضو: بياناته، سؤاله الفرعي، أدواته، وخريطته الزمنية على ست مراحل.',
        { size: 24, color: '555555', after: 140 });
      team.forEach(function (st, i) {
        body += para('صفحة الطالب ' + (ORDINALS[i] || arNum(i + 1)) + (st.name ? ': ' + st.name : ''), {
          size: 30, bold: true, pageBreakBefore: i > 0, after: 140, keepNext: true
        });
        body += oKv([
          ['اسم الطالب', fillLine(st.name)],
          ['اسم المجموعة', fillLine(st.group)],
          ['السؤال البحثي الرئيسي', fillLine(of.mainQ || plan.mainQuestion)]
        ], 20);
        body += oSub('المرحلة الأولى: التهيئة');
        body += oKv([
          ['السؤال الفرعي المسند إليه', fillLine(st.subQ)],
          ['الأدوات التي يرغب في استخدامها', st.tools.length ? st.tools.join(' · ') : FILL_LINE],
          ['مبررات اختيار الأدوات', fillLine(st.why)],
          ['العينة أو الفترة الزمنية', fillLine(st.sample)],
          ['المصادر الأولية المقترحة', fillLine(st.sources)],
          ['التحديات المحتملة وطريقة التغلب عليها', fillLine(st.challenges)]
        ], 20);
        body += oSub('الخريطة الزمنية للمشروع — ٦ جلسات إشرافية على ٥ شهور (نوفمبر – مارس)');
        body += table([[
          { text: 'المرحلة', bold: true, shade: true, align: 'center', size: 20 },
          { text: 'المهام والأنشطة', bold: true, shade: true, align: 'center', size: 20 },
          { text: 'حالة التنفيذ / ملاحظات', bold: true, shade: true, align: 'center', size: 20 },
          { text: 'موعد البدء', bold: true, shade: true, align: 'center', size: 20 },
          { text: 'موعد التسليم', bold: true, shade: true, align: 'center', size: 20 }
        ]].concat(oStages.map(function (sg, si) {
          return [
            { text: arNum(si + 1) + '. ' + sg.name, size: 20 },
            { text: fillLine(sg.tasks), size: 20 },
            { text: sg.state || '', size: 20 },
            { text: sg.start || '', align: 'center', size: 20 },
            { text: sg.due || '', align: 'center', size: 20 }
          ];
        })), [18, 32, 18, 16, 16]);
      });

      /* ---- ٣) الفهرس وتوزيع الأسئلة الفرعية ---- */
      body += oH('٣', 'فهرس المحتويات وتوزيع الأسئلة الفرعية', true);
      var oIdx = [
        { n: '١', t: 'بيانات المشروع والفريق' },
        { n: '٢', t: 'صفحات الطلاب وخطة كل طالب' },
        { n: '٣', t: 'فهرس المحتويات وتوزيع الأسئلة الفرعية' },
        { n: '٤', t: 'المقدمة وأهمية الموضوع وأهداف البحث' },
        { n: '٥', t: 'أقسام البحث' }
      ];
      team.forEach(function (st, i) {
        oIdx.push({ n: '', t: 'القسم ' + (ORDINALS[i] || arNum(i + 1)) + ': ' + fillLine(st.subQ) });
      });
      oIdx.push({ n: '٦', t: 'الخلاصة المشتركة: النتائج والتوصيات' });
      oIdx.push({ n: '٧', t: 'المراجع والمصادر' });
      if (withSurvey) oIdx.push({ n: '٨', t: 'ملحق: الاستبيان' });
      oIdx.forEach(function (r) {
        body += para((r.n ? r.n + '.  ' : '        ') + r.t, { size: 26, after: 90, line: 320 });
      });
      body += oSub('توزيع الأعضاء على الأسئلة الفرعية');
      body += table([[
        { text: 'م', bold: true, shade: true, align: 'center' },
        { text: 'اسم الطالب', bold: true, shade: true, align: 'center' },
        { text: 'السؤال الفرعي', bold: true, shade: true, align: 'center' },
        { text: 'القسم', bold: true, shade: true, align: 'center' }
      ]].concat(team.map(function (st, i) {
        return [
          { text: arNum(i + 1), align: 'center' },
          { text: fillLine(st.name), bold: true },
          { text: fillLine(st.subQ) },
          { text: 'القسم ' + (ORDINALS[i] || arNum(i + 1)), align: 'center' }
        ];
      })), [8, 30, 44, 18]);

      /* ---- ٤) المقدمة وأهمية الموضوع وأهداف البحث ---- */
      body += oH('٤', 'المقدمة وأهمية الموضوع وأهداف البحث', true);
      body += oSub('المقدمة');
      (plan.introduction || []).forEach(function (t) { body += pBody(t); });
      if ((plan.importance || []).length) { body += oSub('أهمية الموضوع'); body += pList(plan.importance); }
      if ((plan.objectives || []).length) { body += oSub('أهداف البحث'); body += pList(plan.objectives); }

      /* ---- ٥) أقسام البحث ---- */
      body += oH('٥', 'أقسام البحث', true);
      team.forEach(function (st, i) {
        body += para('القسم ' + (ORDINALS[i] || arNum(i + 1)) + ': ' + fillLine(st.subQ), {
          size: 30, bold: true, pageBreakBefore: i > 0, after: 80, keepNext: true
        });
        body += para('الطالب: ' + fillLine(st.name) + (st.role ? ' — ' + st.role : ''),
          { size: 24, color: '555555', after: 140 });
        var pts = (st.body && st.body.length) ? st.body : (st.points.length ? st.points : [FILL_LINE]);
        pts.forEach(function (p) { body += pBody(p); });
        body += para('المصادر التي اعتمد عليها الطالب في هذا الجزء:', { size: 26, bold: true, before: 180, after: 80, keepNext: true });
        var mine = officialSectionSources(srcAll, i, team.length);
        if (!mine.length) {
          body += para(FILL_LINE, { size: 26, after: 120 });
        } else {
          mine.forEach(function (it, k) {
            var ent = apaEntry(it);
            var lat = isLatinText(ent);
            body += para(arNum(k + 1) + '.  ' + (lat ? '\u202A' + ent + '\u202C' : ent),
              { size: 24, after: 30, line: 300, raw: lat });
            body += linkPara(it.url, it.url, { size: 20, after: 90 });
          });
        }
      });

      /* ---- ٦) الخلاصة المشتركة ---- */
      body += oH('٦', 'النتائج وجدولها وقراءة المنحنيات والاستنتاج والتوصيات', true);
      if ((plan.results || []).length) { body += oSub('النتائج'); body += pList(plan.results); }
      if ((plan.resultsMatrix || []).length) {
        body += oSub('جدول النتائج: كل محور ونتيجته والدليل اللي بيسندها');
        body += table([[
          { text: 'المحور', bold: true, shade: true, align: 'center' },
          { text: 'النتيجة', bold: true, shade: true, align: 'center' },
          { text: 'الدليل', bold: true, shade: true, align: 'center' }
        ]].concat(plan.resultsMatrix.map(function (x) {
          return [{ text: fillLine(x.axis) }, { text: fillLine(x.finding) }, { text: fillLine(x.evidence) }];
        })), [26, 42, 32]);
      }
      if ((plan.curves || []).length) { body += oSub('قراءة المنحنيات'); body += pList(plan.curves); }
      if ((plan.conclusion || []).length) { body += oSub('الاستنتاج'); body += pList(plan.conclusion); }
      if ((plan.recommendations || []).length) { body += oSub('التوصيات'); body += pList(plan.recommendations); }

      /* ---- ٧) المراجع والمصادر ---- */
      body += oH('٧', 'المراجع والمصادر', true);
      if (!srcAll.length) {
        body += para('لسه مفيش مصادر محفوظة مع الخطة دي. جرّب «خطة تانية» عشان تتجمع المصادر، أو اكتب مراجعك بنفسك.', { size: 26, color: '777777' });
      } else {
        srcAll.forEach(function (r, i) {
          var ent = apaEntry(r);
          var lat = isLatinText(ent);
          body += para(arNum(i + 1) + '.  ' + (lat ? '\u202A' + ent + '\u202C' : ent), { size: 26, after: 30, line: 320, raw: lat });
          body += linkPara(r.url, r.url, { size: 20, after: 130 });
        });
        body += para('المراجع بأسلوب APA 7 ومرتّبة أبجديًا. راجعها وأضف اللي ناقص قبل التسليم.', { size: 22, color: '777777', after: 120 });
      }

      /* ---- ٨) ملحق الاستبيان ---- */
      if (withSurvey) {
        body += oH('٨', 'ملحق: الاستبيان', true);
        body += para('أداة جمع البيانات المستخدمة في البحث: استبيان. العبارات بتتكتب هنا بالصيغة اللي اتوزّعت على المشاركين.',
          { size: 26, after: 140 });
        body += table([[
          { text: 'م', bold: true, shade: true, align: 'center' },
          { text: 'محور الاستبيان (السؤال الفرعي)', bold: true, shade: true, align: 'center' },
          { text: 'عبارات الاستبيان', bold: true, shade: true, align: 'center' },
          { text: 'عدد العبارات', bold: true, shade: true, align: 'center' }
        ]].concat(team.map(function (st, i) {
          return [
            { text: arNum(i + 1), align: 'center' },
            { text: fillLine(st.subQ) },
            { text: '' },
            { text: '', align: 'center' }
          ];
        })), [7, 38, 37, 18]);
      }

      /* ---- ملحق الإفصاح (لو الخيار مفتوح في الإعدادات) ---- */
      if (withAi) {
        var aiNum = withSurvey ? '٩' : '٨';
        body += oH(aiNum, 'ملحق: استمارة الإفصاح عن استخدام أدوات الذكاء الاصطناعي', true);
        body += para('بيان الإفصاح عن استخدام الأدوات الرقمية والذكاء الاصطناعي', { size: 26, bold: true, after: 100, keepNext: true, color: '33302B' });
        var oAiRows = normalizeAiRows((of.aiRows && of.aiRows.length) ? of.aiRows : defaultAiRows());
        body += table([[
          { text: 'الأداة / الخدمة', bold: true, shade: true, align: 'center' },
          { text: 'الغرض من الاستخدام', bold: true, shade: true, align: 'center' },
          { text: 'المرحلة', bold: true, shade: true, align: 'center' },
          { text: 'كيف تحقّق الفريق من المحتوى', bold: true, shade: true, align: 'center' }
        ]].concat(oAiRows.map(function (r) {
          return [{ text: r.tool }, { text: r.purpose }, { text: r.stage }, { text: r.check }];
        })), [24, 28, 16, 32]);
        body += para('الصف الأول بيتولّد تلقائيًا لأن مِحبرة اتستخدمت في التخطيط والصياغة. عدّل الصفوف أو ضيف الأدوات اللي فريقك استخدمها فعلاً قبل التسليم.',
          { size: 22, color: '777777', after: 140 });
      }

      var officialSect = '<w:sectPr><w:footerReference w:type="default" r:id="rIdFooter"/>' +
        '<w:pgSz w:w="11906" w:h="16838"/>' +
        '<w:pgMar w:top="1418" w:right="1418" w:bottom="1418" w:left="1418" w:header="708" w:footer="708" w:gutter="0"/>' +
        (EN ? '' : '<w:bidi/>') + '<w:docGrid w:linePitch="360"/></w:sectPr>';

      return {
        doc: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<w:document xmlns:w="' + NS_W + '" xmlns:r="' + NS_R + '"><w:body>' + body + officialSect + '</w:body></w:document>',
        links: links
      };
    }


    /* ---- الغلاف: شكل حسب المؤسسة واللقب ---- */
    var style = orgStyleFor(cover.school), rank = rankById(cover.rank);
    var inst = (cover.school || '').trim();
    var instPara = function (o) { return inst ? para(inst, o) : para('', { after: o.after, line: o.line }); };
    var gradeLabel = rank.id === 'student' ? 'الصف / السنة' : 'الفرقة / السنة';

    var names = [cover.student, cover.student2, cover.student3, cover.student4, cover.student5]
      .map(function (n) { return (n || '').trim(); })
      .filter(function (n) { return !!n; });
    var fmv = model.form || {};
    var studyType = (plan.methodology && plan.methodology.approach) || '';
    function coverStudy() {
      var out = '';
      if (studyType) out += para('نوع الدراسة: ' + studyType, { size: 26, bold: true, align: 'center', after: 90, line: 300 });
      if (plan.mainQuestion) out += para('السؤال البحثي الرئيسي: ' + plan.mainQuestion, { size: 25, align: 'center', after: 150, line: 300, color: '33302B' });
      return out;
    }
    function fmtIso(d) {
      var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(d || ''));
      return m ? (m[3] + '/' + m[2] + '/' + m[1]) : '';
    }
    var dueTxt = fmtIso(fmv.due);
    function coverDue(size, after) {
      return dueTxt ? para('تاريخ التسليم: ' + dueTxt, { size: size || 27, align: 'center', after: after || 90, line: 300 }) : '';
    }
    var count = parseInt(cover.count, 10);
    if (!count || count < 1) count = names.length || 1;

    function namesBlock(after) {
      if (names.length === 1) {
        return para(rank.prefix + ': ' + names[0] + ' (قائد الفريق)', { size: 30, bold: true, align: 'center', after: after, line: 300 });
      }
      if (names.length > 1) {
        var out = para(rank.plural + ':', { size: 29, bold: true, align: 'center', after: 40, line: 300 });
        names.forEach(function (n, i) {
          var nm = i === 0 ? (n + ' (قائد الفريق)') : n;
          out += para(arNum(i + 1) + '. ' + nm, { size: 28, bold: true, align: 'center', after: i === names.length - 1 ? after : 30, line: 300 });
        });
        return out;
      }
      return para('عدد الطلاب: ' + arNum(count), { size: 30, bold: true, align: 'center', after: after, line: 300 });
    }

    if (docKind === 'thesis') {
      /* غلاف الرسالة بيتكتب جوه بلوك البحث الأكاديمي تحت (غلاف جامعي). */
    } else if (style === 'school') {
      body += para('وزارة التربية والتعليم', { size: 22, align: 'center', after: 40, color: '6B6459', line: 280 });
      if (cover.edu) body += para('الإدارة التعليمية: ' + cover.edu, { size: 24, align: 'center', after: 40, color: '33302B', line: 280 });
      body += instPara({ size: 38, bold: true, align: 'center', after: 40, line: 300 });
      body += para('', { after: 620 });
      body += para('بحث بعنوان', { size: 22, align: 'center', after: 120, color: '6B6459', line: 280 });
      body += para(plan.title, { size: 52, bold: true, align: 'center', after: 220, line: 340 });
      body += coverStudy();
      body += namesBlock(120);
      if (rank.degree) body += para(rank.degree, { size: 24, align: 'center', after: 120, color: '6B6459', line: 280 });
      if (plan.grade) body += para(gradeLabel + ': ' + plan.grade, { size: 28, align: 'center', after: 90, line: 300 });
      body += para('المادة: ' + subjLabel, { size: 28, align: 'center', after: 90, line: 300 });
      body += para('تحت إشراف: ' + cover.supervisor, { size: 28, align: 'center', after: 90, line: 300 });
      body += para('العام الدراسي: ' + ltrRun(cover.year), { size: 28, align: 'center', after: 90, line: 300 });
      body += coverDue();
    } else if (style === 'university') {
      body += instPara({ size: 40, bold: true, align: 'center', after: 60, line: 300 });
      body += para('', { rule: true, after: 420 });
      body += para('بحث بعنوان', { size: 22, align: 'center', after: 160, color: '6B6459', line: 280 });
      body += para(plan.title, { size: 50, bold: true, align: 'center', after: 240, line: 340, box: true });
      body += coverStudy();
      if (rank.degree) body += para(rank.degree, { size: 26, align: 'center', after: 160, color: '6B6459', line: 300 });
      body += namesBlock(140);
      if (plan.grade) body += para(gradeLabel + ': ' + plan.grade, { size: 27, align: 'center', after: 90, line: 300 });
      body += para('المادة: ' + subjLabel, { size: 27, align: 'center', after: 90, line: 300 });
      body += para('تحت إشراف: ' + cover.supervisor, { size: 27, align: 'center', after: 90, line: 300 });
      body += para('', { after: 520 });
      body += para('العام الجامعي: ' + ltrRun(cover.year), { size: 27, align: 'center', after: 90, line: 300 });
      body += coverDue();
    } else if (style === 'azhar') {
      body += para('الأزهر الشريف', { size: 30, bold: true, align: 'center', after: 50, line: 280 });
      body += instPara({ size: 40, bold: true, align: 'center', after: 50, line: 300 });
      body += para('', { rule: true, after: 300 });
      body += namesBlock(110);
      if (rank.degree) body += para(rank.degree, { size: 24, align: 'center', after: 340, color: '6B6459', line: 280 });
      else body += para('', { after: 300 });
      body += para('بحث بعنوان', { size: 22, align: 'center', after: 120, color: '6B6459', line: 280 });
      body += para(plan.title, { size: 50, bold: true, align: 'center', after: 200, line: 340 });
      body += coverStudy();
      body += para('المادة: ' + subjLabel, { size: 27, align: 'center', after: 90, line: 300 });
      body += para('تحت إشراف: ' + cover.supervisor, { size: 27, align: 'center', after: 90, line: 300 });
      body += para('العام الدراسي: ' + ltrRun(cover.year), { size: 27, align: 'center', after: 90, line: 300 });
      body += coverDue();
    } else {
      if (inst) body += para(inst, { size: 36, bold: true, align: 'center', after: 560, line: 300 });
      body += para(plan.title, { size: 48, bold: true, align: 'center', after: 220, line: 340 });
      body += coverStudy();
      body += namesBlock(110);
      if (rank.degree) body += para(rank.degree, { size: 24, align: 'center', after: 110, color: '6B6459', line: 280 });
      body += para('المادة: ' + subjLabel, { size: 27, align: 'center', after: 90, line: 300 });
      body += para('تحت إشراف: ' + cover.supervisor, { size: 27, align: 'center', after: 90, line: 300 });
      body += para('العام الدراسي: ' + ltrRun(cover.year), { size: 27, align: 'center', after: 90, line: 300 });
    }

    /* فصل صفحة اختياري: الأقسام الرئيسية بتتدفق ورا بعضها، والفصل بس للغلاف والفهارس وأول قسم. */
    function hSection(n, title, brk) {
      return para(ord(n) + '.  ' + tr(title), {
        size: 34, bold: true, before: brk ? 0 : 260, after: 200,
        pageBreakBefore: !!brk, keepNext: true
      });
    }
    /* باراجراف رفيع جدًا بدل الباراجرافات الفاضية اللي كانت بتتحدد للتباعد. */
    function tinyPara() {
      return '<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="40" w:lineRule="exact"/></w:pPr>' +
        '<w:r><w:rPr><w:sz w:val="4"/><w:szCs w:val="4"/></w:rPr><w:t xml:space="preserve"> </w:t></w:r></w:p>';
    }
    function hSub(t) {
      return para(t, { size: 26, bold: true, after: 90, keepNext: true, color: '7A2E22' });
    }
    function pBody(t) { return para(aiRefText(t), { size: 28, after: 120 }); }
    function pList(arr, size) {
      var out = '';
      (arr || []).forEach(function (x, i) {
        out += para(ord(i + 1) + '.  ' + aiRefText(x), { size: size || 27, after: 65, line: 320 });
      });
      return out;
    }
    function tCaption(num, title) {
      var tn = EN ? ({ '١': '1', '٢': '2', '٣': '3' }[num] || num) : num;
      return para('جدول (' + tn + '): ' + tr(title), { size: 24, bold: true, after: 100, keepNext: true, color: '555555' });
    }

    /* ============ ملف الخطة ============ */
    /* ============ ورقة المعلم ============ */
    if (docKind === 'teacher') {
      var tm = teacherDocModel(plan);
      var TT = tm.T;
      var showSrcD = srcUnderEnabled();
      tm.docs.forEach(function (doc, di) {
        body += para(doc.cover.school || '', { size: 24, align: 'center', color: '555555', after: 60, pageBreakBefore: di > 0 });
        body += para(doc.cover.title || '', { size: 40, bold: true, align: 'center', after: 140, line: 340 });
        if (doc.cover.sub) body += para(doc.cover.sub, { size: 30, align: 'center', after: 240, line: 320 });
        body += para(TT.subject + ': ' + (doc.cover.subject || FILL_LINE), { size: 26, align: 'center', after: 60 });
        body += para(TT.student + ': ' + (doc.cover.name || FILL_LINE), { size: 26, align: 'center', after: 60 });
        body += para(TT.klass + ': ' + (doc.cover.klass || FILL_LINE), { size: 26, align: 'center', after: 60 });
        body += para(TT.supervisor + ': ' + (doc.cover.supervisor || FILL_LINE), { size: 26, align: 'center', after: 140 });

        body += para(TT.intro, { size: 28, bold: true, pageBreakBefore: true, after: 140, keepNext: true, color: '33302B' });
        doc.intro.forEach(function (t) { body += para(t, { size: 28, after: 140, line: 360 }); });

        doc.paras.forEach(function (pp) {
          body += para(pp.text, { size: 28, after: 110, line: 360 });
          if (showSrcD) body += para(srcLineText(TT, pp.source, pp.n), { size: 24, color: '5F5F5F', after: 220, line: 300 });
        });

        body += para(TT.conc, { size: 28, bold: true, before: 220, after: 140, keepNext: true, color: '33302B' });
        doc.conclusion.forEach(function (t) { body += para(t, { size: 28, after: 140, line: 360 }); });

        body += para(TT.refs, { size: 28, bold: true, pageBreakBefore: true, after: 140, keepNext: true, color: '33302B' });
        if (doc.refs.length) {
          doc.refs.forEach(function (it, k) { body += para(arNum(k + 1) + '.  ' + apaEntry(it), { size: 24, after: 80, line: 320 }); });
        } else {
          body += para(FILL_LINE, { size: 24, after: 80 });
        }
      });
    }

    /* ============ البحث الأكاديمي (كامل / مخفف) ============ */
    if (docKind === 'thesis') {
      var thm = thesisDocModel(plan);
      function tH(t, brk) {
        return para(t, { size: 34, bold: true, after: 200, before: brk ? 0 : 240, pageBreakBefore: !!brk, keepNext: true, color: '33302B' });
      }
      function tSub(t) {
        return para(t, { size: 28, bold: true, before: 180, after: 90, keepNext: true, color: '33302B' });
      }

      /* الغلاف الجامعي */
      body += para(thm.cover.uni || FILL_LINE, { size: 26, bold: true, align: 'center', after: 80, line: 300 });
      body += para(thm.cover.faculty || FILL_LINE, { size: 24, align: 'center', after: 60 });
      body += para(thm.cover.dept || FILL_LINE, { size: 24, align: 'center', after: 60 });
      body += para(thm.cover.title, { size: 40, bold: true, align: 'center', before: 260, after: 140, line: 340 });
      if (thm.cover.sub) body += para(thm.cover.sub, { size: 28, align: 'center', after: 200, line: 320 });
      body += para(thm.cover.degree, { size: 26, align: 'center', after: 200 });
      body += para('إعداد: ' + (thm.cover.by || FILL_LINE), { size: 26, align: 'center', after: 60 });
      body += para('تحت إشراف: ' + (thm.cover.supervisor || FILL_LINE), { size: 26, align: 'center', after: 60 });
      if (thm.cover.year) body += para('العام الجامعي: ' + thm.cover.year, { size: 26, align: 'center', after: 60 });

      /* فهرس المحتويات */
      body += para('فهرس المحتويات', { size: 32, bold: true, align: 'center', pageBreakBefore: true, after: 200, keepNext: true, color: '33302B' });
      thm.toc.forEach(function (r) {
        body += para(r.t + '   ' + '……………………………' + '   ' + arNum(r.p), { size: 24, after: 70, line: 320 });
      });

      /* الفصول */
      thm.chapters.forEach(function (ch, i) {
        body += tH('الفصل ' + arNum(i + 1) + ': ' + ch.title, true);
        ch.sections.forEach(function (sec) {
          body += tSub(sec.h);
          (sec.paras || []).forEach(function (t) { body += para(t, { size: 28, after: 140, line: 360 }); });
          (sec.bullets || []).forEach(function (t) { body += para('•  ' + t, { size: 26, after: 80, line: 340 }); });
          if (sec.table) {
            var rows = [sec.table.head.map(function (h) { return { text: h, bold: true, shade: true, align: 'center', size: 24 }; })];
            sec.table.rows.forEach(function (r) {
              rows.push(r.map(function (c) { return { text: c == null ? '' : String(c), size: 24, align: 'center' }; }));
            });
            var cols = sec.table.head.length;
            var wpc = [];
            for (var ci = 0; ci < cols; ci++) wpc.push(Math.round(100 / cols));
            body += table(rows, wpc);
          }
        });
      });

      /* المراجع */
      body += tH('المراجع', true);
      if (thm.refs.length) {
        thm.refs.forEach(function (it, k) { body += para(arNum(k + 1) + '.  ' + apaEntry(it), { size: 24, after: 80, line: 320 }); });
      } else {
        body += para(FILL_LINE, { size: 24, after: 80 });
      }

    }

    /* ============ كراسة العربي (توجيه اللغة العربية بالبحيرة) ============ */
    if (docKind === 'booklet') {
      /* مساعدات محلية: oH/oSub/oKv معرّفين جوه بلوك الاستمارة، فمش متاحين هنا. */
      function bH(num, title, brk) {
        return para(num + '.  ' + title, {
          size: 32, bold: true, after: 160, before: brk ? 0 : 260,
          pageBreakBefore: !!brk, keepNext: true, color: '7A2E22'
        });
      }
      function bSub(t) {
        return para(t, { size: 26, bold: true, before: 160, after: 90, keepNext: true, color: '33302B' });
      }
      function bKv(rows, size) {
        return table(rows.map(function (r) {
          return [
            { text: r[0], bold: true, shade: true, align: 'both', size: size },
            { text: r[1] == null ? '' : String(r[1]), size: size }
          ];
        }), [32, 68]);
      }
      var bf = model.form || {};
      var bCover = model.cover || {};
      var bTeam = officialTeamFrom(plan, bf, bCover);
      var bSrc = ((model.sources && model.sources.items) || []).slice();
      var bStages = BOOKLET_STAGES.map(function (sg, i) {
        var st0 = (bf.stages || [])[i] || {};
        return { name: sg.name, measure: sg.measure, date: fmtDateOut(st0.start) };
      });

      body += bH('١', 'بطاقة تعريف المجموعة البحثية', true);
      body += para('كراسة المشروع البحثي — اللغة العربية — توجيه اللغة العربية بالبحيرة', { size: 22, color: '555555', after: 160 });
      body += bKv([
        ['اسم المدرسة', fillLine(bf.school || bCover.school)],
        ['اسم المجموعة البحثية', fillLine(bf.group)],
        ['الفصل', fillLine(bf.klass)],
        ['عنوان البحث', fillLine(bf.title || plan.title)],
        ['السؤال البحثي الرئيسي', fillLine(bf.mainQ || plan.mainQuestion)],
        ['المعلم المشرف', fillLine(bf.supervisor || bCover.supervisor)]
      ], 26);

      bTeam.forEach(function (st, i) {
        body += bH('٢', 'بطاقة تعريف الطالب والمشروع البحثي', true);
        body += bKv([
          ['اسم الطالب', fillLine(st.name)],
          ['الزاوية البحثية الفرعية', fillLine(st.subQ)],
          ['أدوات البحث', BOOKLET_TOOLS.map(function (t) {
            return ((st.tools || []).indexOf(t) >= 0 ? '☑ ' : '☐ ') + t;
          }).join('   ')]
        ], 24);

        body += bH('٣', 'سجل متابعة جلسات الإشراف الست', true);
        body += para('يدون الطالب في كل جلسة ما أنجزه، وملاحظات المعلم الداعمة أو التعديلية، وما تم تنفيذه قبل الجلسة التالية.',
          { size: 22, color: '777777', after: 120 });
        body += table([[
          { text: 'الجلسة والمرحلة', bold: true, shade: true, align: 'center', size: 20 },
          { text: 'مقياس العمل البحثي', bold: true, shade: true, align: 'center', size: 20 },
          { text: 'ما أنجزه الطالب', bold: true, shade: true, align: 'center', size: 20 },
          { text: 'ملاحظات المعلم', bold: true, shade: true, align: 'center', size: 20 },
          { text: 'التعديلات المنفذة بعد المراجعة وتوقيع المعلم', bold: true, shade: true, align: 'center', size: 20 }
        ]].concat(bStages.map(function (sg, si) {
          return [
            { text: 'الجلسة ' + (ORDINALS[si] || arNum(si + 1)) + ' — ' + sg.name + (sg.date ? ' — ' + sg.date : ''), size: 20 },
            { text: sg.measure.map(function (m, mi) { return (mi + 1) + '. ' + m; }).join('  '), size: 20 },
            { text: '', size: 20 },
            { text: '', size: 20 },
            { text: '', size: 20 }
          ];
        })), [20, 26, 18, 16, 20]);

        body += para('تقييم المراحل: ٦ مراحل × ٢٠٪ = ١٠٠٪', { size: 22, color: '777777', before: 140, after: 60 });
        body += table([[
          { text: 'المرحلة', bold: true, shade: true, align: 'center', size: 20 },
          { text: 'الوزن', bold: true, shade: true, align: 'center', size: 20 },
          { text: 'الدرجة', bold: true, shade: true, align: 'center', size: 20 }
        ]].concat(BOOKLET_STAGES.map(function (sg) {
          return [{ text: sg.name, size: 20 }, { text: '٢٠٪', align: 'center', size: 20 }, { text: '', size: 20 }];
        })).concat([[
          { text: 'الإجمالي', bold: true, size: 20 },
          { text: '١٠٠٪', align: 'center', size: 20 },
          { text: '', size: 20 }
        ]]), [50, 20, 30]);

        body += bH('٤', 'سجل توثيق المصادر والأدلة', true);
        var rows4 = [];
        var n4 = Math.max(8, bSrc.length);
        for (var k4 = 0; k4 < n4; k4++) {
          var it4 = bSrc[k4];
          rows4.push([
            { text: arNum(k4 + 1), align: 'center', size: 20 },
            { text: it4 ? fillLine(it4.title) : '', size: 20 },
            { text: it4 ? fillLine(it4.site || it4.domain || '') : '', size: 20 },
            { text: it4 ? fillLine(String(it4.year || '')) : '', align: 'center', size: 20 },
            { text: '', size: 20 }
          ]);
        }
        body += table([[
          { text: 'م', bold: true, shade: true, align: 'center', size: 20 },
          { text: 'اسم المصدر/الكتاب/الوثيقة', bold: true, shade: true, align: 'center', size: 20 },
          { text: 'المؤلف/الجهة الناشرة', bold: true, shade: true, align: 'center', size: 20 },
          { text: 'تاريخ النشر/الاطلاع', bold: true, shade: true, align: 'center', size: 20 },
          { text: 'أهم المعلومات والأدلة المستخلصة', bold: true, shade: true, align: 'center', size: 20 }
        ]].concat(rows4), [7, 28, 22, 15, 28]);

        body += bH('٥', 'سجل خطوات العمل والمسودات الميدانية', true);
        var rows5 = [];
        for (var k5 = 0; k5 < 8; k5++) rows5.push([{ text: '' }, { text: '' }, { text: '' }, { text: '' }]);
        body += table([[
          { text: 'التاريخ', bold: true, shade: true, align: 'center', size: 20 },
          { text: 'الخطوة أو النشاط المنفذ', bold: true, shade: true, align: 'center', size: 20 },
          { text: 'النتيجة أو المعلومة', bold: true, shade: true, align: 'center', size: 20 },
          { text: 'ملاحظات أو صعوبات', bold: true, shade: true, align: 'center', size: 20 }
        ]].concat(rows5), [16, 34, 28, 22]);

        body += bH('٦', 'الإفصاح عن الأدوات الرقمية', true);
        body += para('هل تم استخدام أداة مساعدة؟    ☐ نعم    ☐ لا', { size: 26, after: 140 });
        var aiRowsB = normalizeAiRows((bf.aiRows && bf.aiRows.length) ? bf.aiRows : defaultAiRows());
        body += table([[
          { text: 'اسم الأداة والغرض', bold: true, shade: true, align: 'center', size: 20 },
          { text: 'كيفية التحقق من صحة المعلومات', bold: true, shade: true, align: 'center', size: 20 }
        ]].concat(aiRowsB.map(function (r) {
          return [
            { text: fillLine(r.tool + (r.purpose ? ' — ' + r.purpose : '')), size: 20 },
            { text: fillLine(r.check), size: 20 }
          ];
        })), [55, 45]);

        body += bH('٧', 'بطاقة التأمل الذاتي', true);
        var reflB = plan.reflection || {};
        var skillsB = (reflB.lessons || []).concat(reflB.strengths || []);
        body += bSub('أهم المهارات والمعارف');
        body += pList(skillsB.length ? skillsB : ['……………………………………']);
        body += bSub('أبرز الصعوبات وكيف تغلبت عليها');
        body += pList((reflB.improvements || []).length ? reflB.improvements : ['……………………………………']);
        body += bSub('تقييمي لدوري داخل الفريق وما سأطوره');
        body += pList(['……………………………………', '……………………………………']);
        body += para('إقرار الطالب: أقر بأن هذا العمل من إعداد فريقنا، وأن كل مصدر تم توثيقه، وأن ما استُخدم من أدوات رقمية مذكور أعلاه.',
          { size: 24, after: 160 });
        body += bKv([['توقيع الطالب', ''], ['اعتماد المعلم', '']], 26);
      });
    }

    if (docKind === 'plan') {
    body += para('خطة البحث', { size: 40, bold: true, align: 'center', after: 80, pageBreakBefore: true, keepNext: true });
    body += para('توزيع الشغل على الفريق قبل الكتابة', { size: 24, align: 'center', after: 280, color: '6B6459' });

    body += hSub('السؤال الرئيسي');
    body += pBody(plan.mainQuestion || '—');
    if (plan.scopeNote) body += para('حدود البحث: ' + plan.scopeNote, { size: 24, after: 140, color: '555555' });

    body += hSub('فهرس الخطة');
    var planIdx = ['المقدمة'];
    plan.researches.forEach(function (r, i) { planIdx.push('البحث ' + (ORDINALS[i] || arNum(i + 1)) + ': ' + r.title); });
    planIdx.push('الخاتمة');
    planIdx.push('المصادر');
    planIdx.push('الخريطة الزمنية');
    planIdx.forEach(function (t, i) {
      body += para(ord(i + 1) + '.  ' + tr(t), { size: 26, after: 80, line: 320 });
    });

    body += hSub('الأبحاث الخمسة');
    plan.researches.forEach(function (r, i) {
      body += para('البحث ' + (ORDINALS[i] || arNum(i + 1)) + ': ' + r.title,
        { size: 28, bold: true, after: 100, keepNext: true, color: '7A2E22' });
      if (r.question) body += para('سؤال البحث: ' + r.question, { size: 26, bold: true, after: 90 });
      body += para('المطلوب: صفحتين — حوّل كل نقطة تحت لفقرة كاملة بأمثلة.', { size: 22, color: '777777', after: 140 });
      body += pList(r.points);
    });

    body += hSub('المقدمة والخاتمة');
    body += para('المقدمة', { size: 24, bold: true, after: 60, keepNext: true });
    body += pList(plan.introduction, 26);
    body += para('الخاتمة', { size: 24, bold: true, after: 60, keepNext: true });
    body += pList(plan.conclusion, 26);

    body += hSub('المصادر');
    var planSources = (model.sources && model.sources.items) || [];
    if (!planSources.length) {
      body += para('لسه مفيش مصادر محفوظة مع الخطة دي. ارجع لمِحبرة وجرّب «خطة تانية» عشان تتجمع المصادر.', { size: 26, color: '777777' });
    } else {
      planSources.forEach(function (r, i) {
        var sub = [r.site || r.domain || '', r.year || ''].filter(Boolean).join(' · ');
        body += para(arNum(i + 1) + '.  ' + (r.title || r.url) + (sub ? ' — ' + sub : ''), { size: 26, after: 20, line: 320 });
        body += linkPara(r.url, r.url, { size: 20, after: 70 });
      });
    }

    body += hSub('الخريطة الزمنية');
    body += table([[
      { text: 'المرحلة', bold: true, shade: true, align: 'center' },
      { text: 'المهام', bold: true, shade: true, align: 'center' }
    ]].concat(plan.timeline.map(function (t) {
      return [{ text: t.period, bold: true }, { text: t.tasks.join(' · ') }];
    })), [24, 76]);

    /* أسئلة المناقشة المتوقعة (بتتولد من تاب الورقة) — بتنزل في ملف الخطة */
    if (plan.qa && plan.qa.length) {
      body += hSub('أسئلة المناقشة المتوقعة');
      plan.qa.forEach(function (item, i) {
        var q = (item && (item.q || item.question)) || '';
        var a = (item && (item.a || item.answer)) || '';
        if (!q) return;
        body += para(arNum(i + 1) + '.  ' + q, { size: 26, bold: true, after: 40, line: 320 });
        if (a) body += para(a, { size: 26, after: 130, line: 340 });
      });
    }

    }

    /* ============ ملف البحث ============ */
    if (docKind === 'research') {
    /* خيار الإعدادات: لو الاستمارة مقفولة، قسمها وفهارسها مش بيطلعوا في الـWord خالص. */
    var withAiForm = aiFormEnabled();
    /* ---- فهرس المحتويات وفهرس الجداول ---- */
    body += para('فهرس المحتويات', { size: 36, bold: true, align: 'center', after: 240, pageBreakBefore: true, keepNext: true });
    PAPER_TOC.forEach(function (t, i) {
      if (i === 9 && !withAiForm) return;
      body += para(ord(i + 1) + '.  ' + tr(t), { size: 26, after: 90, line: 320 });
    });
    body += para('فهرس الجداول', { size: 30, bold: true, align: 'center', before: 320, after: 180, keepNext: true });
    TABLES_TOC.forEach(function (t, i) {
      if (i === 2 && !withAiForm) return;
      var tn = EN ? String(i + 1) : t.n;
      body += para('جدول (' + tn + '): ' + tr(t.t) + ' — ' + tr(t.where), { size: 24, after: 90, line: 300 });
    });

    /* ---- ١. الملخص ---- */
    body += hSection(1, PAPER_TOC[0], true);
    body += pBody(plan.abstract || '—');
    if (plan.keywords.length) {
      body += para('الكلمات المفتاحية: ' + plan.keywords.join('، '), { size: 24, after: 120, color: '555555' });
    }

    /* ---- ٢. المقدمة ومشكلة البحث وأهميته ---- */
    body += hSection(2, PAPER_TOC[1]);
    plan.introduction.forEach(function (t) { body += pBody(t); });
    if (plan.problem) { body += hSub('مشكلة البحث'); body += pBody(plan.problem); }
    if (plan.importance.length) { body += hSub('أهمية البحث'); body += pList(plan.importance); }

    /* ---- ٣. الأسئلة البحثية والأهداف والفرضيات ---- */
    body += hSection(3, PAPER_TOC[2]);
    if (plan.questions.length) { body += hSub('الأسئلة البحثية الفرعية'); body += pList(plan.questions); }
    if (plan.objectives.length) { body += hSub('أهداف البحث'); body += pList(plan.objectives); }
    if (plan.hypotheses.length) { body += hSub('فرضيات البحث'); body += pList(plan.hypotheses); }

    var teamW = [];
    (fmv.students || []).forEach(function (st, i) {
      if (!st || (!st.name && !st.subQ)) return;
      var rr = plan.researches[i] || {};
      teamW.push([
        { text: arNum(teamW.length + 1), align: 'center' },
        { text: st.name || ('الطالب ' + studentNo(i)), bold: true },
        { text: st.role || (teamW.length === 0 ? 'قائد الفريق' : 'عضو فريق') },
        { text: st.subQ || rr.question || '—' },
        { text: 'المرحلة ' + (ORDINALS_F[i] || arNum(i + 1)), align: 'center' }
      ]);
    });
    if (!teamW.length) {
      plan.researches.forEach(function (r, i) {
        teamW.push([
          { text: arNum(i + 1), align: 'center' },
          { text: 'الطالب ' + studentNo(i), bold: true },
          { text: i === 0 ? 'قائد الفريق' : 'عضو فريق' },
          { text: r.question || '—' },
          { text: 'المرحلة ' + (ORDINALS_F[i] || arNum(i + 1)), align: 'center' }
        ]);
      });
    }
    if (teamW.length) {
      body += tCaption('١', TABLES_TOC[0].t);
      body += table([[
        { text: 'م', bold: true, shade: true, align: 'center' },
        { text: 'اسم الطالب', bold: true, shade: true, align: 'center' },
        { text: 'الدور', bold: true, shade: true, align: 'center' },
        { text: 'السؤال الفرعي المسؤول عنه', bold: true, shade: true, align: 'center' },
        { text: 'المحور', bold: true, shade: true, align: 'center' }
      ]].concat(teamW), [10, 26, 16, 30, 18]);
    }

    /* ---- ٤. الإطار النظري والمادة العلمية ---- */
    body += hSection(4, PAPER_TOC[3]);
    plan.researches.forEach(function (r, i) {
      body += para('المرحلة ' + (ORDINALS_F[i] || arNum(i + 1)) + ': ' + r.title + (r.years ? ' (' + r.years + ')' : ''),
        { size: 28, bold: true, before: i === 0 ? 0 : 200, after: 100, keepNext: true, color: '7A2E22' });
      if (r.question) body += para('السؤال الفرعي: ' + r.question, { size: 26, bold: true, after: 90 });
      body += pList((r.body && r.body.length) ? r.body : r.points);
    });

    /* ---- ٥. المنهجية وإجراءات الدراسة ---- */
    body += hSection(5, PAPER_TOC[4]);
    var meth = plan.methodology || {};
    if (meth.approach) body += para('المنهج: ' + meth.approach, { size: 28, bold: true, after: 120 });
    if (meth.tools.length) body += para('أدوات جمع البيانات: ' + meth.tools.join(' · '), { size: 27, after: 120 });
    if (meth.sample) { body += hSub('العينة أو مجتمع الدراسة'); body += pBody(meth.sample); }
    if (meth.ethics.length) { body += hSub('الضوابط الأخلاقية'); body += pList(meth.ethics); }

    /* ---- ٦. عرض النتائج ---- */
    body += hSection(6, PAPER_TOC[5]);
    if (plan.results.length) { body += hSub('النتائج'); body += pList(plan.results); }
    if (plan.resultsMatrix.length) {
      body += tCaption('٢', TABLES_TOC[1].t);
      body += table([[
        { text: 'المحور', bold: true, shade: true, align: 'center' },
        { text: 'النتيجة الأساسية', bold: true, shade: true, align: 'center' },
        { text: 'الدليل', bold: true, shade: true, align: 'center' }
      ]].concat(plan.resultsMatrix.map(function (r) {
        return [{ text: r.axis }, { text: r.finding }, { text: r.evidence }];
      })), [26, 46, 28]);
    }

    /* ---- ٧. التحليل والمناقشة ---- */
    body += hSection(7, PAPER_TOC[6]);
    body += pList(plan.discussion);

    /* ---- ٨. الاستنتاج والتوصيات والتأمل الذاتي ---- */
    body += hSection(8, PAPER_TOC[7]);
    if (plan.conclusion.length) { body += hSub('الاستنتاج'); body += pList(plan.conclusion); }
    if (plan.recommendations.length) { body += hSub('التوصيات'); body += pList(plan.recommendations); }
    var refl = plan.reflection || {};
    var reflGroups = [
      { t: 'الدروس المستفادة', v: refl.lessons },
      { t: 'جوانب القوة', v: refl.strengths },
      { t: 'جوانب التحسين المستقبلية', v: refl.improvements }
    ].filter(function (g) { return g.v && g.v.length; });
    if (reflGroups.length) {
      body += hSub('التأمل الذاتي');
      reflGroups.forEach(function (g) {
        body += para(g.t, { size: 24, bold: true, after: 60, keepNext: true });
        body += pList(g.v, 26);
      });
    }

    /* ---- ٩. قائمة المراجع (APA 7) ---- */
    body += hSection(9, PAPER_TOC[8]);
    var refs = ((model.sources && model.sources.items) || []).slice().sort(function (a, b) {
      return apaSortKey(a).localeCompare(apaSortKey(b), 'ar');
    });
    if (!refs.length) {
      body += para('لسه مفيش مصادر محفوظة مع الخطة دي. ارجع لمِحبرة وجرّب «خطة تانية» عشان تتجمع المصادر.', { size: 26, color: '777777' });
    } else {
      refs.forEach(function (r, i) {
        var ent = apaEntry(r);
        if (isLatinText(ent)) {
          body += para(arNum(i + 1) + '.  ' + '\u202A' + ent + '\u202C',
            { size: 26, after: 30, line: 320, raw: true });
        } else {
          body += para(arNum(i + 1) + '.  ' + ent, { size: 26, after: 30, line: 320 });
        }
        body += linkPara(r.url, r.url, { size: 20, after: 130 });
      });
      body += para('المراجع بأسلوب APA 7 ومرتّبة أبجديًا. اللي من غير سنة مكتوب (n.d.)، واللي من غير مؤلف مكتوب باسم الموقع.', { size: 22, color: '777777', after: 120 });
    }

    /* ---- ١٠. استمارة الإفصاح (بتختفي بالكامل لو الخيار مقفول في الإعدادات) ---- */
    if (withAiForm) {
    body += hSection(10, PAPER_TOC[9]);
    var aiRows = normalizeAiRows((fmv.aiRows && fmv.aiRows.length) ? fmv.aiRows : defaultAiRows());
    body += tCaption('٣', TABLES_TOC[2].t);
    body += table([[
      { text: 'الأداة / الخدمة', bold: true, shade: true, align: 'center' },
      { text: 'الغرض من الاستخدام', bold: true, shade: true, align: 'center' },
      { text: 'المرحلة', bold: true, shade: true, align: 'center' },
      { text: 'كيف تحقّق الفريق من المحتوى', bold: true, shade: true, align: 'center' }
    ]].concat(aiRows.map(function (r) {
      return [{ text: r.tool }, { text: r.purpose }, { text: r.stage }, { text: r.check }];
    })), [24, 28, 16, 32]);
    body += para('الصف الأول بيتولّد تلقائيًا لأن مِحبرة اتستخدمت في التخطيط والصياغة. عدّل الصفوف أو ضيف الأدوات اللي فريقك استخدمها فعلاً قبل التسليم.',
      { size: 22, color: '777777', after: 140 });
    }

    }

    /* ---- استمارة المتابعة ---- */
    var form = model.form;
    if (form && docKind === 'research') {
      var SKIP_WHEN_EMPTY = ['المدرسة', 'الإدارة التعليمية'];
      function kv(rows) {
        var use = rows.filter(function (r) {
          var empty = !String(r[1] || '').trim();
          return !(empty && SKIP_WHEN_EMPTY.indexOf(r[0]) >= 0);
        });
        return table(use.map(function (r) {
          return [{ text: r[0], bold: true, shade: true, align: 'both' }, { text: r[1] || '' }];
        }), [30, 70]);
      }

      body += para('استمارة المتابعة', { size: 34, bold: true, align: 'center', before: 260, after: 40, keepNext: true });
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
        return [{ text: st.name || ('الطالب ' + studentNo(i)), bold: true }, { text: st.subQ || '—' }];
      })), [28, 72]);

      body += secTitle('٦) خطة العمل الفردية');
      form.students.forEach(function (st, i) {
        body += para('الطالب ' + studentNo(i) + (st.name ? ': ' + st.name : ''),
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
      (EN ? '' : '<w:bidi/>') + '<w:docGrid w:linePitch="360"/></w:sectPr>';

    var doc = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:document xmlns:w="' + NS_W + '" xmlns:r="' + NS_R + '"><w:body>' + body + sectPr + '</w:body></w:document>';

    return { doc: doc, links: links };
  }

  function buildDocxBlob(model) {
    var built = buildDocumentXml(model);
    var plan = model.plan, cover = model.cover;
    var EN = model.lang === 'en';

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
      '<w:sz w:val="28"/><w:szCs w:val="28"/>' + (EN ? '' : '<w:rtl/>') + '</w:rPr></w:rPrDefault>' +
      '<w:pPrDefault><w:pPr>' + (EN ? '' : '<w:bidi/>') + '<w:spacing w:after="120" w:line="360" w:lineRule="auto"/></w:pPr></w:pPrDefault>' +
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

  function exportWord(kind) {
    kind = kind === 'research' ? 'research' : 'plan';
    if (!state.plan) { toast('ابني خطة الأول.', true); return; }
    var official = kind === 'research' && officialMode();
    var booklet = kind === 'research' && bookletMode();
    var teacher = kind === 'research' && teacherMode();
    var thesis = kind === 'research' && thesisMode();
    if (kind === 'research' && (!state.sources || !(state.sources.items || []).length)) {
      toast('المراجع لسه بتتجمع. استنى ثانية وجرّب تاني لو عايزها في ملف البحث.');
    }
    try {
      var model = { plan: ensurePlanShape(state.plan), cover: coverData(), sources: state.sources, form: null, docKind: official ? 'official' : (booklet ? 'booklet' : (teacher ? 'teacher' : (thesis ? 'thesis' : kind))), lang: (el.lang && el.lang.value) || 'ar' };
      try { model.form = readFollow(); } catch (e) { model.form = state.follow || null; }
      var blob = buildDocxBlob(model);
      var label = official ? 'استمارة' : (booklet ? 'كراسة' : (teacher ? 'ورقة' : (thesis ? 'بحث أكاديمي' : (kind === 'research' ? 'بحث' : 'خطة'))));
      downloadBlob(blob, 'مِحبرة - ' + label + ' - ' + safeFileName(state.plan.title) + '.docx');
      toast(official
        ? 'ملف الاستمارة بينزل — غلاف، بيانات الفريق، صفحة لكل طالب، والأقسام الخمسة.'
        : (thesis
          ? (thesisKind() === 'full'
            ? 'ملف البحث الكامل بينزل — غلاف جامعي، فهرس، وخمسة فصول ومراجع.'
            : (thesisKind() === 'mid'
              ? 'ملف البحث بينزل — غلاف، فهرس، مشكلة وأهداف وخلفية نظرية ومنهجية ونتائج ومراجع APA.'
              : 'ملف البحث المخفف بينزل — غلاف، فهرس، وخمسة فصول قصيرة ومراجع APA.'))
        : (booklet
          ? 'ملف الكراسة بينزل — بطاقة المجموعة، وسبعة أقسام لكل طالب.'
          : (teacher
          ? 'ملف الورقة بينزل — غلاف، مقدمة، محتوى بمصادر، خاتمة، ومراجع.'
          : (kind === 'research'
          ? 'ملف البحث بينزل — فيه الهيكل الكامل والجداول والاستمارة في الآخر.'
          : 'ملف الخطة بينزل — السؤال والأبحاث الخمسة والمصادر والخريطة الزمنية.')))));
    } catch (e) {
      if (window.console) console.error('mihbara docx', e);
      toast('مقدرتش أعمل ملف الـWord. جرّب تاني.', true);
    }
  }

  /* ==========================================================================
     6b. تصدير PDF و PNG
     --------------------------------------------------------------------------
     المستند بيترسم على صفحات A4 بمحرك الرسم بتاع المتصفح نفسه (canvas)،
     فالوصلات والاتجاه والتشكيل العربي بيطلعوا زي ما المتصفح بيعرضهم بالظبط.
     بعد كده كل صفحة بتتحوّل صورة رمادية بتتحقن جوه PDF، أو بتتنزّل PNG.
     ========================================================================== */

  var A4 = { w: 794, h: 1123, m: 57, foot: 46, scale: 2 };

  var PFS = {
    body:   { f: '400 15px "Amiri", serif', fB: '700 15px "Amiri", serif', lh: 30, c: '#141414' },
    tBody:  { f: '400 19px "Amiri", serif', fB: '700 19px "Amiri", serif', lh: 38, c: '#141414' },
    tSrc:   { f: '400 16px "IBM Plex Sans Arabic", sans-serif', lh: 30, c: '#5f5f5f' },
    lead:   { f: '400 15.5px "Amiri", serif', fB: '700 15.5px "Amiri", serif', lh: 31, c: '#101010' },
    h1:     { f: '700 23px "Amiri", serif', lh: 40, c: '#0d0d0d' },
    h2:     { f: '600 14px "IBM Plex Sans Arabic", sans-serif', lh: 28, c: '#171717' },
    h3:     { f: '600 12.5px "IBM Plex Sans Arabic", sans-serif', lh: 24, c: '#333333' },
    small:  { f: '400 11.5px "IBM Plex Sans Arabic", sans-serif', lh: 21, c: '#575757' },
    tiny:   { f: '400 10.5px "IBM Plex Sans Arabic", sans-serif', lh: 19, c: '#6b6b6b' },
    url:    { f: '400 11px "IBM Plex Sans Arabic", sans-serif', lh: 20, c: '#33506e' },
    cell:   { f: '400 12px "Amiri", serif', fB: '700 12px "Amiri", serif', lh: 23, c: '#141414' },
    cellH:  { f: '700 11.5px "IBM Plex Sans Arabic", sans-serif', lh: 22, c: '#0f0f0f' },
    num:    { f: '600 12px "IBM Plex Sans Arabic", sans-serif', lh: 22, c: '#4a4a4a' },
    coverT: { f: '700 31px "Amiri", serif', lh: 56, c: '#0d0d0d' },
    coverI: { f: '700 20px "IBM Plex Sans Arabic", sans-serif', lh: 36, c: '#101010' },
    coverH: { f: '600 16px "IBM Plex Sans Arabic", sans-serif', lh: 31, c: '#141414' },
    coverS: { f: '400 13px "IBM Plex Sans Arabic", sans-serif', lh: 27, c: '#2e2e2e' },
    coverM: { f: '400 11.5px "IBM Plex Sans Arabic", sans-serif', lh: 25, c: '#6a6a6a' }
  };

  function pfont(st, bold) { return (bold && st.fB) ? st.fB : st.f; }

  /* ---- قياس النص: كانفس واحد مخفي بيمسك كل القياسات ---- */
  var _mctx = document.createElement('canvas').getContext('2d');
  var _mw = Object.create(null), _mwn = 0;
  var _fm = Object.create(null);

  function tw(text, font) {
    var k = font + '|' + text;
    var v = _mw[k];
    if (v !== undefined) return v;
    _mctx.font = font;
    v = _mctx.measureText(text).width;
    if (_mwn > 6000) { _mw = Object.create(null); _mwn = 0; }
    _mw[k] = v; _mwn++;
    return v;
  }

  function fmOf(font) {
    var v = _fm[font];
    if (v) return v;
    _mctx.font = font;
    var m = _mctx.measureText('عصم');
    var sz = parseFloat((/(\d+(?:\.\d+)?)px/.exec(font) || [0, 15])[1]) || 15;
    var asc = m.fontBoundingBoxAscent, desc = m.fontBoundingBoxDescent;
    if (!(asc > 0)) asc = sz * 0.84;
    if (!(desc > 0)) desc = sz * 0.28;
    _fm[font] = { asc: asc, desc: desc };
    return _fm[font];
  }

  /* ---- تحويل النودز لنص بمقاطع (عادي/عريض) ---- */
  function runsOf(node) {
    var runs = [];
    (function walk(n, b, it) {
      for (var c = n.firstChild; c; c = c.nextSibling) {
        if (c.nodeType === 3) {
          var t = c.nodeValue.replace(/[\t\r\n]+/g, ' ').replace(/ {2,}/g, ' ');
          if (t) runs.push({ t: t, b: b, i: it });
        } else if (c.nodeType === 1) {
          var tag = c.tagName;
          if (tag === 'BR') { runs.push({ t: '\n', b: b }); continue; }
          if (tag === 'BUTTON' || tag === 'SVG' || tag === 'SCRIPT' || tag === 'STYLE') continue;
          if (c.classList && c.classList.contains('pt-del-col')) continue;
          walk(c, b || tag === 'B' || tag === 'STRONG', it || tag === 'EM' || tag === 'I');
        }
      }
    })(node, false, false);
    if (runs.length) {
      runs[0].t = runs[0].t.replace(/^\s+/, '');
      var last = runs[runs.length - 1];
      last.t = last.t.replace(/\s+$/, '');
    }
    return runs;
  }

  function textOf(node) {
    var r = runsOf(node), out = '';
    for (var i = 0; i < r.length; i++) out += r[i].t;
    return out.replace(/\s+/g, ' ').trim();
  }

  function isHidden(node) {
    if (!node || node.nodeType !== 1) return true;
    if (node.hidden) return true;
    var cs = window.getComputedStyle(node);
    return !cs || cs.display === 'none' || cs.visibility === 'hidden';
  }

  /* ---- تقسيم النص لسطور ---- */
  function tokensOf(runs, st) {
    var out = [];
    for (var r = 0; r < runs.length; r++) {
      var run = runs[r], font = pfont(st, run.b);
      if (run.t === '\n') { out.push({ nl: true, f: font }); continue; }
      var parts = String(run.t).split(/(\s+)/);
      for (var i = 0; i < parts.length; i++) {
        var s = parts[i];
        if (!s) continue;
        if (/^\s+$/.test(s)) {
          if (out.length && !out[out.length - 1].nl) out[out.length - 1].t += ' ';
        } else {
          out.push({ t: s, f: font });
        }
      }
    }
    return out;
  }

  function lineWidth(arr) {
    var txt = '', fonts = {}, i;
    for (i = 0; i < arr.length; i++) { txt += arr[i].t; fonts[arr[i].f] = 1; }
    txt = txt.replace(/\s+$/, '');
    var keys = Object.keys(fonts);
    if (keys.length === 1) return tw(txt, keys[0]);
    var w = 0;
    for (i = 0; i < arr.length; i++) w += tw(arr[i].t, arr[i].f);
    return w;
  }

  function wrap(runs, st, maxW) {
    if (maxW < 40) maxW = 40;
    var toks = tokensOf(runs, st), lines = [], cur = [];
    function flush() { if (cur.length) { lines.push(cur); cur = []; } }
    for (var i = 0; i < toks.length; i++) {
      var tk = toks[i];
      if (tk.nl) { flush(); continue; }
      if (!cur.length) {
        if (tw(tk.t, tk.f) > maxW) {
          var acc = '', s = tk.t;
          for (var k = 0; k < s.length; k++) {
            var cand = acc + s[k];
            if (acc && tw(cand, tk.f) > maxW) { lines.push([{ t: acc, f: tk.f }]); acc = s[k]; }
            else acc = cand;
          }
          if (acc) cur = [{ t: acc, f: tk.f }];
          continue;
        }
        cur.push(tk);
        continue;
      }
      cur.push(tk);
      if (lineWidth(cur) > maxW) {
        var last = cur.pop();
        flush();
        cur.push(last);
      }
    }
    flush();
    return lines;
  }

  function lineText(ln) {
    var t = '';
    for (var i = 0; i < ln.length; i++) t += ln[i].t;
    return t.replace(/\s+$/, '');
  }

  function drawLine(ctx, ln, x, y, dir, align, color) {
    var txt = lineText(ln);
    if (!txt) return;
    var fonts = {}, i;
    for (i = 0; i < ln.length; i++) fonts[ln[i].f] = 1;
    var keys = Object.keys(fonts);
    ctx.fillStyle = color;
    ctx.direction = dir;
    if (keys.length === 1) {
      ctx.font = keys[0];
      ctx.textAlign = align === 'center' ? 'center' : (dir === 'rtl' ? 'right' : 'left');
      ctx.fillText(txt, x, y);
      return;
    }
    /* سطر مختلط (عريض + عادي): كل كلمة بتترسم لوحدها عشان الوصلات تفضل سليمة */
    if (dir === 'rtl') {
      var cx = x;
      for (i = 0; i < ln.length; i++) {
        var tk = ln[i], s = tk.t.replace(/\s+$/, '');
        if (s) {
          ctx.font = tk.f; ctx.textAlign = 'right';
          ctx.fillText(s, cx, y);
          cx -= tw(s, tk.f);
        }
        var sp = tk.t.length - s.length;
        if (sp) cx -= tw(' ', tk.f) * sp;
      }
    } else {
      var cx2 = x;
      for (i = 0; i < ln.length; i++) {
        var tk2 = ln[i], s2 = tk2.t.replace(/\s+$/, '');
        if (s2) { ctx.font = tk2.f; ctx.textAlign = 'left'; ctx.fillText(s2, cx2, y); }
        cx2 += tw(tk2.t, tk2.f);
      }
    }
  }

  /* ---- الصفحة ---- */
  function Doc(opts) {
    this.w = A4.w;
    this.h = A4.h;
    this.m = A4.m;
    this.cw = this.w - this.m * 2;
    this.pages = [];
    this.ops = [];
    this.pages.push(this.ops);
    this.y = this.m;
    this.bottom = this.h - this.m - A4.foot;
    this.title = (opts && opts.title) || '';
    this.pageMap = (opts && opts.pageMap) || null;
    this.headPages = {};
  }

  function tocKey(s) {
    return String(s || '')
      .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
      .replace(/[\s\u00A0]+/g, ' ')
      .trim();
  }
  Doc.prototype.newPage = function () {
    this.ops = [];
    this.pages.push(this.ops);
    this.y = this.m;
    this.bottom = this.h - this.m - A4.foot;
  };
  Doc.prototype.room = function () { return this.bottom - this.y; };
  Doc.prototype.need = function (h) { if (this.room() < h) this.newPage(); };
  Doc.prototype.add = function (fn) { this.ops.push(fn); };

  Doc.prototype.par = function (runs, st, o) {
    o = o || {};
    var indent = o.indent || 0;
    var lines = wrap(runs, st, this.cw - indent - (o.right || 0));
    var lh = o.lh || st.lh;
    var self = this;
    if (o.before) this.y += o.before;
    if (o.keep && lines.length) this.need(o.keepH || Math.min(lines.length, 2) * lh);
    else if (lines.length > 1) this.need(lh * 2);
    for (var i = 0; i < lines.length; i++) {
      if (this.room() < lh) this.newPage();
      var top = this.y;
      var fm = fmOf(st.f);
      let base = top + (lh - (fm.asc + fm.desc)) / 2 + fm.asc;
      let ln = lines[i];
      var x = o.align === 'center' ? this.w / 2
        : (o.dir === 'ltr' ? this.m + indent : this.w - this.m - indent);
      var dir = o.dir || 'rtl', align = o.align || 'end', color = o.color || st.c;
      this.add(function (ctx) { drawLine(ctx, ln, x, base, dir, align, color); });
      this.y += lh;
    }
    if (o.after) this.y += o.after;
    return lines.length;
  };

  Doc.prototype.hr = function (o) {
    o = o || {};
    if (o.before) this.y += o.before;
    var y = this.y, x0 = this.m + (o.inset || 0), w = this.cw - (o.inset || 0) * 2;
    var col = o.color || '#d5d5d5', h = o.h || 1;
    this.add(function (ctx) {
      ctx.fillStyle = col;
      ctx.fillRect(x0, y, w, h);
    });
    this.y += (o.after || 10);
  };

  Doc.prototype.h1 = function (num, title, tag) {
    var st = PFS.h1;
    var self = this;
    var tagW = tag ? tw(tag, PFS.small.f) + 16 : 0;
    var ind = num ? 44 : 0;
    var lines = wrap([{ t: title }], st, this.cw - ind - tagW);
    var blockH = lines.length * st.lh + 26;
    this.need(blockH + 100);
    if (!this.headPages[tocKey(title)]) this.headPages[tocKey(title)] = this.pages.length - 1;
    this.y += 12;
    var top = this.y;
    var rightX = this.w - this.m;
    for (var i = 0; i < lines.length; i++) {
      let base = top + (st.lh - (fmOf(st.f).asc + fmOf(st.f).desc)) / 2 + fmOf(st.f).asc;
      let ln = lines[i], yy = base;
      this.add(function (ctx) { drawLine(ctx, ln, rightX - ind, yy, 'rtl', 'end', st.c); });
      top += st.lh;
    }
    if (num) {
      var nb = 26, ny = this.y + (st.lh - nb) / 2;
      this.add(function (ctx) {
        ctx.fillStyle = '#f0f0f0';
        ctx.fillRect(rightX - nb, ny, nb, nb);
        ctx.fillStyle = '#3a3a3a';
        ctx.font = PFS.num.f;
        ctx.direction = 'ltr';
        ctx.textAlign = 'center';
        ctx.fillText(num, rightX - nb / 2, ny + nb / 2 + 4);
      });
    }
    if (tag) {
      var ty = this.y + (st.lh - (fmOf(PFS.small.f).asc + fmOf(PFS.small.f).desc)) / 2 + fmOf(PFS.small.f).asc;
      this.add(function (ctx) {
        ctx.font = PFS.small.f;
        ctx.direction = 'rtl';
        ctx.textAlign = 'left';
        ctx.fillStyle = '#6a6a6a';
        ctx.fillText(tag, self.m, ty);
      });
    }
    this.y += lines.length * st.lh + 8;
    this.hr({ color: '#cfcfcf', after: 14 });
  };

  Doc.prototype.h2 = function (text) {
    this.par([{ t: text }], PFS.h2, {
      before: 10, after: 2, keep: true,
      keepH: PFS.h2.lh + PFS.body.lh * 2,
      color: '#171717'
    });
  };

  Doc.prototype.item = function (runs, o) {
    o = o || {};
    var st = o.st || PFS.body;
    var mw = o.markerW || 18;
    var indent = o.indent || 0;
    var lines = wrap(runs, st, this.cw - mw - indent);
    if (!lines.length) return;
    var lh = st.lh;
    var rightX = this.w - this.m - indent;
    if (lines.length > 1) this.need(lh * 2);
    for (var i = 0; i < lines.length; i++) {
      if (this.room() < lh) this.newPage();
      var top = this.y;
      var fm = fmOf(st.f);
      let base = top + (lh - (fm.asc + fm.desc)) / 2 + fm.asc;
      let ln = lines[i];
      this.add(function (ctx) { drawLine(ctx, ln, rightX - mw, base, 'rtl', 'end', st.c); });
      if (i === 0 && o.marker) {
        var mk = o.marker, mf = o.markerFont || PFS.small.f, mcol = o.markerColor || '#8a8a8a';
        this.add(function (ctx) {
          ctx.font = mf; ctx.direction = 'rtl'; ctx.textAlign = 'right'; ctx.fillStyle = mcol;
          ctx.fillText(mk, rightX - 2, base);
        });
      }
      this.y += lh;
    }
    if (o.after) this.y += o.after;
  };

  Doc.prototype.toc = function (rows) {
    var self = this;
    var lh = 26;
    rows.forEach(function (r) {
      if (self.room() < lh) self.newPage();
      var top = self.y;
      var fm = fmOf(PFS.body.f);
      let base = top + (lh - (fm.asc + fm.desc)) / 2 + fm.asc;
      var rightX = self.w - self.m;
      var numW = 40;
      var valW = r.val ? tw(r.val, PFS.small.f) + 14 : 0;
      var titleMax = self.cw - numW - valW - 20;
      var lines = wrap([{ t: r.title }], PFS.body, titleMax);
      var num = r.num, val = r.val, title = lines[0] ? lineText(lines[0]) : '';
      if (!val && self.pageMap) {
        var pg = self.pageMap[tocKey(r.title)];
        if (pg) val = arNum(pg);
      }
      self.add(function (ctx) {
        ctx.font = PFS.num.f; ctx.direction = 'rtl'; ctx.textAlign = 'right';
        ctx.fillStyle = '#333';
        ctx.fillText(num, rightX, base);
        ctx.font = PFS.body.f; ctx.textAlign = 'right'; ctx.fillStyle = '#141414';
        ctx.fillText(title, rightX - numW, base);
        var tw2 = tw(title, PFS.body.f);
        var startX = rightX - numW - tw2 - 10, endX = self.m + valW + 10;
        if (startX > endX + 10) {
          ctx.strokeStyle = '#c8c8c8'; ctx.lineWidth = 0.8;
          ctx.beginPath();
          ctx.setLineDash([1.5, 4]);
          ctx.moveTo(startX, base - 3); ctx.lineTo(endX, base - 3);
          ctx.stroke();
          ctx.setLineDash([]);
        }
        if (val) {
          ctx.font = PFS.small.f; ctx.textAlign = 'left'; ctx.fillStyle = '#6a6a6a';
          ctx.fillText(val, self.m, base);
        }
      });
      self.y += lh;
      for (var i = 1; i < lines.length; i++) {
        let ln = lines[i];
        var top2 = self.y;
        var base2 = top2 + (lh - (fm.asc + fm.desc)) / 2 + fm.asc;
        self.add(function (ctx) { drawLine(ctx, ln, rightX - numW, base2, 'rtl', 'end', '#141414'); });
        self.y += lh;
      }
    });
  };

  Doc.prototype.abstractBox = function (runs) {
    var pad = 14;
    var lines = wrap(runs, PFS.lead, this.cw - pad * 2);
    var h = lines.length * PFS.lead.lh + pad * 2;
    this.need(Math.min(h, this.h - this.m * 2 - 60) + 10);
    var self = this;
    var top = this.y;
    this.add(function (ctx) {
      ctx.fillStyle = '#f5f5f5';
      ctx.fillRect(self.m, top, self.cw, h);
      ctx.fillStyle = '#c9c9c9';
      ctx.fillRect(self.w - self.m - 3, top, 3, h);
    });
    var y = top + pad;
    for (var i = 0; i < lines.length; i++) {
      var fm = fmOf(PFS.lead.f);
      let base = y + (PFS.lead.lh - (fm.asc + fm.desc)) / 2 + fm.asc;
      (function (ln, base) {
        self.add(function (ctx) { drawLine(ctx, ln, self.w - self.m - pad, base, 'rtl', 'end', '#141414'); });
      })(lines[i], base);
      y += PFS.lead.lh;
    }
    this.y = top + h + 16;
  };

  Doc.prototype.quoteBox = function (runs) {
    var pad = 10;
    var lines = wrap(runs, PFS.body, this.cw - pad * 2 - 8);
    var h = lines.length * PFS.body.lh + pad * 2;
    this.need(Math.min(h, this.h - this.m * 2 - 60) + 8);
    var self = this;
    var top = this.y;
    this.add(function (ctx) {
      ctx.fillStyle = '#f4f4f4';
      ctx.fillRect(self.m, top, self.cw, h);
      ctx.fillStyle = '#b5b5b5';
      ctx.fillRect(self.w - self.m - 3, top, 3, h);
    });
    var y = top + pad;
    for (var i = 0; i < lines.length; i++) {
      var fm = fmOf(PFS.body.f);
      let base = y + (PFS.body.lh - (fm.asc + fm.desc)) / 2 + fm.asc;
      let ln = lines[i];
      (function (ln, base) {
        self.add(function (ctx) { drawLine(ctx, ln, self.w - self.m - pad, base, 'rtl', 'end', '#202020'); });
      })(ln, base);
      y += PFS.body.lh;
    }
    this.y = top + h + 12;
  };

  /* ---- الجداول ---- */
  Doc.prototype.table = function (spec, caption) {
    var self = this;
    var cols = spec.cols;
    if (!cols) return;
    var pad = 7, padY = 6;
    var st = PFS.cell;

    /* عرض الأعمدة: الطبيعي الأول، وبعدين يتظبط على عرض الصفحة */
    var nat = [];
    for (var c = 0; c < cols; c++) {
      var best = 40;
      var all = (spec.head ? [spec.head] : []).concat(spec.rows);
      for (var r = 0; r < all.length; r++) {
        var cell = all[r] && all[r][c];
        if (!cell) continue;
        var w0 = lineWidth(tokensOf(cell.runs, cell.head ? PFS.cellH : st)) + pad * 2;
        if (w0 > best) best = w0;
      }
      nat.push(best);
    }
    var sum = nat.reduce(function (a, b) { return a + b; }, 0);
    var widths;
    if (sum > this.cw) {
      var k = this.cw / sum;
      widths = nat.map(function (w) { return Math.max(56, Math.floor(w * k)); });
      var s2 = widths.reduce(function (a, b) { return a + b; }, 0);
      if (s2 > this.cw) {
        var over = s2 - this.cw;
        widths = widths.map(function (w, i) { return Math.max(46, w - Math.round(over * (widths[i] / s2))); });
      }
    } else {
      var extra = (this.cw - sum) / cols;
      widths = nat.map(function (w) { return Math.floor(w + extra); });
    }
    var totalW = widths.reduce(function (a, b) { return a + b; }, 0);
    widths[0] += this.cw - totalW;

    function rowCells(row, isHead) {
      return row.map(function (cell, i) {
        if (!cell) return [];
        var cst = isHead ? PFS.cellH : st;
        return wrap(cell.runs, cst, Math.max(30, widths[i] - pad * 2));
      });
    }

    function rowH(cellLines, isHead) {
      var lh = isHead ? PFS.cellH.lh : st.lh;
      var n = 1;
      cellLines.forEach(function (l) { if (l.length > n) n = l.length; });
      return n * lh + padY * 2;
    }

    function drawRow(cellLines, isHead, top, hgt) {
      var dir = spec.dir || 'rtl';
      var x = dir === 'rtl' ? self.w - self.m : self.m;
      self.add(function (ctx) {
        ctx.fillStyle = isHead ? '#eeeeee' : '#ffffff';
        ctx.fillRect(self.m, top, self.cw, hgt);
        ctx.strokeStyle = '#bdbdbd';
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.moveTo(self.m, top + hgt); ctx.lineTo(self.m + self.cw, top + hgt);
        ctx.stroke();
      });
      var cx = x;
      for (var i = 0; i < cellLines.length; i++) {
        var w = widths[i];
        var lines = cellLines[i];
        var lst = isHead ? PFS.cellH : st;
        var startY = top + padY;
        for (var j = 0; j < lines.length; j++) {
          var fm = fmOf(lst.f);
          let base = startY + (lst.lh - (fm.asc + fm.desc)) / 2 + fm.asc;
          var ln = lines[j];
          var cellDir = (spec.cells && spec.cells.dirs && spec.cells.dirs[i]) || dir;
          (function (ln, base, cx, w, cellDir) {
            self.add(function (ctx) {
              var pad2 = pad;
              if (cellDir === 'rtl') drawLine(ctx, ln, cx - pad2, base, 'rtl', 'end', lst.c);
              else drawLine(ctx, ln, cx - w + pad2, base, 'ltr', 'start', lst.c);
            });
          })(ln, base, cx, w, cellDir);
          startY += lst.lh;
        }
        if (i < cellLines.length - 1) {
          var vx = dir === 'rtl' ? cx - w : cx + w;
          (function (vx, top, hgt) {
            self.add(function (ctx) {
              ctx.strokeStyle = '#dcdcdc'; ctx.lineWidth = 0.7;
              ctx.beginPath(); ctx.moveTo(vx, top); ctx.lineTo(vx, top + hgt); ctx.stroke();
            });
          })(vx, top, hgt);
        }
        cx = dir === 'rtl' ? cx - w : cx + w;
      }
    }

    var headLines = spec.head ? rowCells(spec.head, true) : null;
    var headH = headLines ? rowH(headLines, true) : 0;
    var firstH = spec.rows.length ? rowH(rowCells(spec.rows[0], false), false) : 0;
    var capH = caption ? PFS.small.lh + 16 : 0;

    /* جدول طلب إنه يفضل كامل (spec.keep): لو مش هيدخل في المساحة الفاضلة،
       وبيدخل في صفحة جديدة لوحده، ينزل لصفحة جديدة بدل ما يتقطع نصين. */
    if (spec.keep) {
      var allH = capH + headH;
      for (var q = 0; q < spec.rows.length; q++) allH += rowH(rowCells(spec.rows[q], false), false);
      if (allH < (this.bottom - this.m - 20) && this.room() < allH + 12) this.newPage();
    }

    this.need(capH + headH + Math.min(firstH, 120) + 12);
    if (caption) {
      this.par([{ t: caption }], PFS.small, { before: 10, after: 6, keep: true, color: '#3f3f3f' });
    }
    var top = this.y;
    if (headLines) { drawRow(headLines, true, top, headH); top += headH; }
    for (var r2 = 0; r2 < spec.rows.length; r2++) {
      var cl = rowCells(spec.rows[r2], false);
      var h = rowH(cl, false);
      if (top + h > this.bottom) {
        this.y = top;
        this.newPage();
        top = this.y;
        if (headLines) { drawRow(headLines, true, top, headH); top += headH; }
      }
      drawRow(cl, false, top, h);
      top += h;
    }
    this.y = top + 14;
  };

  /* ---- بلوك المصدر ---- */
  Doc.prototype.src = function (b) {
    var self = this;
    var pad = 8;
    var numW = 26;
    var innerW = this.cw - numW - 6;
    var blocks = [];
    if (b.apa.length) blocks.push({ runs: b.apa, st: PFS.body, dir: b.dir });
    if (b.url) blocks.push({ runs: [{ t: b.url }], st: PFS.url, dir: 'ltr' });
    if (b.meta.length) blocks.push({ runs: [{ t: b.meta.join('  ·  ') }], st: PFS.tiny, dir: 'rtl' });
    if (b.snippet.length) blocks.push({ runs: b.snippet, st: PFS.tiny, dir: b.sdir });
    var total = 0, i;
    var laid = blocks.map(function (bl) {
      var lines = wrap(bl.runs, bl.st, innerW);
      total += lines.length * bl.st.lh;
      return { lines: lines, st: bl.st, dir: bl.dir };
    });
    total += pad * 2;
    if (total < this.h - this.m * 2 - 80) this.need(total);
    var top = this.y;
    var num = b.num;
    this.add(function (ctx) {
      ctx.fillStyle = '#e9e9e9';
      ctx.fillRect(self.w - self.m - 22, top + 2, 22, 22);
      ctx.fillStyle = '#3a3a3a';
      ctx.font = PFS.num.f;
      ctx.direction = 'rtl';
      ctx.textAlign = 'center';
      ctx.fillText(num, self.w - self.m - 11, top + 17);
    });
    var y = top;
    laid.forEach(function (bl) {
      for (var j = 0; j < bl.lines.length; j++) {
        var fm = fmOf(bl.st.f);
        let base = y + (bl.st.lh - (fm.asc + fm.desc)) / 2 + fm.asc;
        var ln = bl.lines[j];
        (function (ln, base, bl) {
          self.add(function (ctx) {
            if (bl.dir === 'ltr') drawLine(ctx, ln, self.m, base, 'ltr', 'start', bl.st.c);
            else drawLine(ctx, ln, self.w - self.m - numW - 4, base, 'rtl', 'end', bl.st.c);
          });
        })(ln, base, bl);
        y += bl.st.lh;
      }
    });
    this.y = y + pad;
    this.hr({ color: '#e4e4e4', after: 8 });
  };

  /* ---- بلوك محور/بحث ---- */
  Doc.prototype.res = function (b) {
    var self = this;
    this.need(120);
    this.y += 6;
    var rightX = this.w - this.m;
    if (b.num) {
      this.par([{ t: b.num }], PFS.h3, { after: 0, color: '#7a7a7a' });
    }
    this.par([{ t: b.title, b: true }], PFS.h2, { after: 2, keep: true });
    if (b.years) this.par([{ t: b.years }], PFS.tiny, { after: 6 });
    if (b.q && b.q.length) this.quoteBox(b.q);
    (b.points || []).forEach(function (pt, i) {
      self.item(pt, { marker: '•', indent: 6, after: 0 });
    });
    this.y += 10;
  };

  /* ---- الخريطة الزمنية ---- */
  Doc.prototype.timeline = function (items) {
    var self = this;
    items.forEach(function (it) {
      self.need(PFS.h2.lh + (it.tasks.length || 1) * PFS.body.lh + 16);
      var top = self.y;
      self.add(function (ctx) {
        ctx.fillStyle = '#b3b3b3';
        ctx.beginPath();
        ctx.arc(self.w - self.m - 5, top + 12, 3.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#dcdcdc';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(self.w - self.m - 5, top + 18);
        ctx.lineTo(self.w - self.m - 5, top + 60);
        ctx.stroke();
      });
      self.par([{ t: it.period, b: true }], PFS.h2, { indent: 18, after: 2, keep: true });
      it.tasks.forEach(function (t) {
        self.item(t, { marker: '–', indent: 18, markerW: 16, st: PFS.body, after: 0 });
      });
      self.y += 8;
    });
  };

  /* ---- الغلاف ---- */
  function drawCover(doc, plan) {
    var cover = coverData();
    var style = orgStyleFor(cover.school);
    var rank = rankById(cover.rank);
    var subj = subjectLabel(plan.subjectKey);
    var cx = doc.w / 2;
    var W = doc.cw - 24;
    var fmv = {};
    try { fmv = readFollow() || {}; } catch (e) { fmv = state.follow || {}; }
    var due = '';
    var mDue = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(fmv.due || ''));
    if (mDue) due = mDue[3] + '/' + mDue[2] + '/' + mDue[1];

    var names = [cover.student, cover.student2, cover.student3, cover.student4, cover.student5]
      .map(function (n) { return (n || '').trim(); })
      .filter(function (n) { return !!n; });

    function flow(items, startY, dry) {
      var y = startY;
      items.forEach(function (it) {
        if (it.gap) { y += it.gap; return; }
        if (it.rule) {
          if (!dry) {
            var ry = y + 10;
            doc.add(function (ctx) {
              ctx.fillStyle = '#1a1a1a';
              ctx.fillRect(doc.m + 60, ry, doc.cw - 120, 1.4);
            });
          }
          y += 26;
          return;
        }
        var lines = wrap(it.runs, it.st, it.w || W);
        lines.forEach(function (ln) {
          if (!dry) {
            var fm = fmOf(it.st.f);
            let base = y + (it.st.lh - (fm.asc + fm.desc)) / 2 + fm.asc;
            doc.add(function (ctx) { drawLine(ctx, ln, cx, base, 'rtl', 'center', it.color || it.st.c); });
          }
          y += it.st.lh;
        });
        if (it.after) y += it.after;
      });
      return y;
    }

    var topItems = [];
    if (style === 'school') {
      topItems.push({ runs: [{ t: 'وزارة التربية والتعليم' }], st: PFS.coverM });
      if (cover.edu) topItems.push({ runs: [{ t: 'الإدارة التعليمية: ' + cover.edu }], st: PFS.coverS });
      if (cover.school) topItems.push({ runs: [{ t: cover.school }], st: PFS.coverI, after: 4 });
      topItems.push({ rule: true });
    } else if (style === 'university') {
      if (cover.school) topItems.push({ runs: [{ t: cover.school }], st: PFS.coverI });
      topItems.push({ rule: true });
    } else if (style === 'azhar') {
      topItems.push({ runs: [{ t: 'الأزهر الشريف' }], st: PFS.coverH });
      if (cover.school) topItems.push({ runs: [{ t: cover.school }], st: PFS.coverI });
      topItems.push({ rule: true });
    } else if (cover.school) {
      topItems.push({ runs: [{ t: cover.school }], st: PFS.coverI, after: 14 });
    }

    var midItems = [];
    if (style !== 'other') midItems.push({ runs: [{ t: 'بحث بعنوان' }], st: PFS.coverM, after: 2 });
    midItems.push({ runs: [{ t: plan.title || '' }], st: PFS.coverT, after: 12 });
    if (plan.methodology && plan.methodology.approach) {
      midItems.push({ runs: [{ t: 'نوع الدراسة: ' + plan.methodology.approach }], st: PFS.coverS });
    }
    if (plan.mainQuestion) {
      midItems.push({ runs: [{ t: 'السؤال البحثي الرئيسي: ' + plan.mainQuestion }], st: PFS.coverS });
    }

    var bot = [];
    if (names.length === 1) {
      bot.push({ runs: [{ t: rank.prefix + ': ' + names[0] + ' (قائد الفريق)' }], st: PFS.coverH, after: 4 });
    } else if (names.length > 1) {
      bot.push({ runs: [{ t: rank.plural + ':' }], st: PFS.coverH, after: 2 });
      names.forEach(function (n, i) {
        bot.push({ runs: [{ t: arNum(i + 1) + '. ' + n + (i === 0 ? ' (قائد الفريق)' : '') }], st: PFS.coverH });
      });
      bot.push({ gap: 4 });
    } else {
      bot.push({ runs: [{ t: 'عدد الطلاب: ' + arNum(parseInt(cover.count, 10) || 1) }], st: PFS.coverH, after: 4 });
    }
    if (rank.degree) bot.push({ runs: [{ t: rank.degree }], st: PFS.coverS });
    if (plan.grade) {
      bot.push({ runs: [{ t: (rank.id === 'student' ? 'الصف / السنة' : 'الفرقة / السنة') + ': ' + plan.grade }], st: PFS.coverS });
    }
    bot.push({ runs: [{ t: 'المادة: ' + subj }], st: PFS.coverS });
    if (cover.supervisor) bot.push({ runs: [{ t: 'تحت إشراف: ' + cover.supervisor }], st: PFS.coverS });
    if (cover.year) bot.push({ runs: [{ t: (style === 'university' ? 'العام الجامعي: ' : 'العام الدراسي: ') + ltrRun(cover.year) }], st: PFS.coverS });
    if (due) bot.push({ runs: [{ t: 'تاريخ التسليم: ' + due }], st: PFS.coverS });

    var topH = flow(topItems, 0, true);
    var midH = flow(midItems, 0, true);
    var botH = flow(bot, 0, true);
    var free = (doc.h - 104 - 92) - (topH + midH + botH);
    if (!(free > 40)) free = 40;
    flow(topItems, 92, false);
    var yMid = 92 + topH + free * 0.40;
    flow(midItems, yMid, false);
    var yBot = yMid + midH + free * 0.60;
    flow(bot, Math.max(yBot, doc.h - 104 - botH), false);
  }

  /* ---- غلاف الاستمارة الوزارية ---- */
  function drawOfficialCover(doc, plan) {
    var cover = officialCover();
    var form = {};
    try { form = currentFollowData() || {}; } catch (e) { form = {}; }
    var team = officialTeamFrom(plan, form, cover);
    var names = team.map(function (s) { return s.name; }).filter(Boolean);
    var subj = form.subject || subjectLabel(plan.subjectKey);
    var cx = doc.w / 2;
    var W = doc.cw - 24;

    function flow(items, startY, dry) {
      var y = startY;
      items.forEach(function (it) {
        if (it.gap) { y += it.gap; return; }
        if (it.rule) {
          if (!dry) {
            var ry = y + 10;
            doc.add(function (ctx) {
              ctx.fillStyle = '#1a1a1a';
              ctx.fillRect(doc.m + 60, ry, doc.cw - 120, 1.4);
            });
          }
          y += 26;
          return;
        }
        var lines = wrap(it.runs, it.st, it.w || W);
        lines.forEach(function (ln) {
          if (!dry) {
            var fm = fmOf(it.st.f);
            let base = y + (it.st.lh - (fm.asc + fm.desc)) / 2 + fm.asc;
            doc.add(function (ctx) { drawLine(ctx, ln, cx, base, 'rtl', 'center', it.color || it.st.c); });
          }
          y += it.st.lh;
        });
        if (it.after) y += it.after;
      });
      return y;
    }

    var topItems = [
      { runs: [{ t: 'وزارة التربية والتعليم والتعليم الفني' }], st: PFS.coverM },
      { runs: [{ t: 'نظام البكالوريا المصرية' }], st: PFS.coverI },
      { runs: [{ t: OFFICIAL_LINE }], st: PFS.coverS },
      { runs: [{ t: 'النشاط التعليمي: «المشروع البحثي»' }], st: PFS.coverS, after: 4 },
      { rule: true }
    ];

    var midItems = [
      { runs: [{ t: 'عنوان المشروع' }], st: PFS.coverM, after: 2 },
      { runs: [{ t: plan.title || FILL_LINE }], st: PFS.coverT, after: 12 },
      { runs: [{ t: 'المادة: ' + fillLine(subj) }], st: PFS.coverS }
    ];

    var bot = [];
    if (names.length) {
      bot.push({ runs: [{ t: 'أسماء الطلاب:' }], st: PFS.coverH, after: 2 });
      names.forEach(function (n, i) {
        bot.push({ runs: [{ t: arNum(i + 1) + '. ' + n + (i === 0 ? ' (قائد الفريق)' : '') }], st: PFS.coverH });
      });
      bot.push({ gap: 4 });
    } else {
      bot.push({ runs: [{ t: 'أسماء الطلاب: ' + FILL_LINE }], st: PFS.coverH, after: 4 });
    }
    bot.push({ runs: [{ t: 'إشراف: ' + fillLine(form.supervisor || cover.supervisor) }], st: PFS.coverS });
    var oSchool = String(form.school || cover.school || '').trim();
    var oEdu = String(form.edu || cover.edu || '').trim();
    var schoolLine = (oSchool && oEdu) ? (oSchool + ' — ' + oEdu) : (oSchool || oEdu || FILL_LINE);
    bot.push({ runs: [{ t: 'المدرسة والإدارة التعليمية: ' + schoolLine }], st: PFS.coverS });
    bot.push({ runs: [{ t: 'العام الدراسي: ' + ltrRun(fillLine(cover.year)) }], st: PFS.coverS });

    var topH = flow(topItems, 0, true);
    var midH = flow(midItems, 0, true);
    var botH = flow(bot, 0, true);
    var free = (doc.h - 104 - 92) - (topH + midH + botH);
    if (!(free > 40)) free = 40;
    flow(topItems, 92, false);
    var yMid = 92 + topH + free * 0.34;
    flow(midItems, yMid, false);
    var yBot = yMid + midH + free * 0.66;
    flow(bot, Math.max(yBot, doc.h - 104 - botH), false);
  }

  /* ---- تحويل الورقة لبلوكات ---- */
  function hasCls(el, c) { return !!(el && el.classList && el.classList.contains(c)); }

  function cellsOf(tr) {
    var out = [];
    for (var i = 0; i < tr.cells.length; i++) {
      var c = tr.cells[i];
      if (hasCls(c, 'pt-del-col') || isHidden(c)) continue;
      out.push({ runs: runsOf(c), head: c.tagName === 'TH' });
    }
    return out;
  }

  function tableBlock(tbl) {
    var headRow = tbl.tHead && tbl.tHead.rows[0];
    var body = tbl.tBodies && tbl.tBodies[0];
    var head = headRow ? cellsOf(headRow) : null;
    var rows = [], i;
    if (body) for (i = 0; i < body.rows.length; i++) rows.push(cellsOf(body.rows[i]));
    var cols = head ? head.length : (rows[0] ? rows[0].length : 0);
    if (!cols) return null;
    function fix(r) { while (r.length < cols) r.push({ runs: [] }); return r.slice(0, cols); }
    if (head) fix(head);
    rows = rows.map(fix);
    return { t: 'table', spec: { head: head, rows: rows, cols: cols, dir: 'rtl', keep: hasCls(tbl, 'pt-stages') } };
  }

  function srcBlock(el) {
    var idx = el.querySelector('.src-idx');
    var apa = el.querySelector('.src-apa');
    var url = el.querySelector('.src-title');
    var meta = el.querySelector('.src-meta');
    var snip = el.querySelector('.src-snippet');
    var metaBits = [];
    if (meta) {
      for (var i = 0; i < meta.children.length; i++) {
        var t = textOf(meta.children[i]);
        if (t) metaBits.push(t);
      }
    }
    return {
      t: 'src',
      num: idx ? textOf(idx) : '',
      apa: apa ? runsOf(apa) : [],
      dir: hasCls(apa, 'ltr') ? 'ltr' : 'rtl',
      url: url ? textOf(url) : '',
      meta: metaBits,
      snippet: snip ? runsOf(snip) : [],
      sdir: hasCls(snip, 'ltr') ? 'ltr' : 'rtl'
    };
  }

  function resBlock(el) {
    var head = el.querySelector('.res-head');
    var num = head && head.querySelector('.res-num');
    var title = head && head.querySelector('.res-title');
    var years = head && head.querySelector('.res-years');
    var q = el.querySelector('.res-q');
    var pts = el.querySelector('.res-points');
    var out = {
      t: 'res',
      num: num ? textOf(num) : '',
      title: title ? textOf(title) : '',
      years: years ? textOf(years) : '',
      q: q ? runsOf(q) : [],
      points: []
    };
    if (pts) {
      for (var i = 0; i < pts.children.length; i++) {
        if (pts.children[i].tagName === 'LI') out.points.push(runsOf(pts.children[i]));
      }
    }
    return out;
  }

  function tocRows(listEl) {
    var rows = [];
    for (var i = 0; i < listEl.children.length; i++) {
      var row = listEl.children[i];
      if (hasCls(row, 'idx-ai') && document.documentElement.classList.contains('ai-form-off')) continue;
      var b = row.querySelector('b'), s = row.querySelector('span'), it = row.querySelector('i');
      rows.push({
        num: b ? textOf(b) : '',
        title: s ? textOf(s) : '',
        val: it ? textOf(it) : ''
      });
    }
    return rows;
  }

  function nodeBlocks(el, out) {
    if (!el || el.nodeType !== 1) return;
    if (isHidden(el)) return;
    if (el.tagName === 'BUTTON' || el.tagName === 'SCRIPT' || el.tagName === 'STYLE') return;
    if (hasCls(el, 'pt-actions') || hasCls(el, 'link-btn') || hasCls(el, 'src-state') ||
        hasCls(el, 'empty') || hasCls(el, 'share-banner')) return;

    if (hasCls(el, 'mini-head')) { out.push({ t: 'h2', text: textOf(el) }); return; }
    if (hasCls(el, 'index-list')) { out.push({ t: 'toc', rows: tocRows(el) }); return; }
    if (hasCls(el, 'abstract-text')) { out.push({ t: 'abstract', runs: runsOf(el) }); return; }
    if (hasCls(el, 'kw-row')) {
      var lab = el.querySelector('.kw-label');
      var items = [];
      for (var i = 0; i < el.children.length; i++) {
        if (hasCls(el.children[i], 'kw')) items.push(textOf(el.children[i]));
      }
      if (lab && items.length) {
        out.push({ t: 'p', runs: [{ t: textOf(lab) + ' ', b: true }, { t: items.join(' · ') }] });
      }
      return;
    }
    if (hasCls(el, 'main-q')) { out.push({ t: 'quote', runs: runsOf(el) }); return; }
    if (hasCls(el, 'scope-note')) { out.push({ t: 'note', runs: runsOf(el) }); return; }
    if (hasCls(el, 'method-line') || hasCls(el, 'para') || hasCls(el, 'abstract')) {
      out.push({ t: 'p', runs: runsOf(el) });
      return;
    }
    if (hasCls(el, 't-src')) { out.push({ t: 'note', runs: runsOf(el), tsrc: true }); return; }
    if (hasCls(el, 't-para')) { out.push({ t: 'p', runs: runsOf(el), tpara: true }); return; }
    if (hasCls(el, 'pt-note')) { out.push({ t: 'note', runs: runsOf(el) }); return; }
    if (hasCls(el, 'pt-cap')) { out.push({ t: 'note', runs: runsOf(el), cap: true }); return; }
    if (el.tagName === 'P') { out.push({ t: 'p', runs: runsOf(el) }); return; }
    if (hasCls(el, 'pt-block')) {
      var cap = el.querySelector('.pt-cap');
      var tbl = el.querySelector('table');
      if (tbl) {
        var spec = tableBlock(tbl);
        if (spec) {
          spec.caption = cap ? textOf(cap) : '';
          out.push(spec);
        }
      }
      return;
    }
    if (el.tagName === 'TABLE') {
      var spec2 = tableBlock(el);
      if (spec2) out.push(spec2);
      return;
    }
    if (hasCls(el, 'res-block')) { out.push(resBlock(el)); return; }
    if (hasCls(el, 'src')) { out.push(srcBlock(el)); return; }
    if (hasCls(el, 'timeline')) {
      var items2 = [];
      for (var k = 0; k < el.children.length; k++) {
        var li2 = el.children[k];
        if (li2.tagName !== 'LI') continue;
        var per = li2.querySelector('.tl-period');
        var tasks = li2.querySelector('.tl-tasks');
        var arr = [];
        if (tasks) {
          for (var m = 0; m < tasks.children.length; m++) arr.push(runsOf(tasks.children[m]));
        }
        items2.push({ period: per ? textOf(per) : '', tasks: arr });
      }
      out.push({ t: 'timeline', items: items2 });
      return;
    }
    if (el.tagName === 'UL' || el.tagName === 'OL' || hasCls(el, 'mini-list') || hasCls(el, 'res-points')) {
      var n = 0;
      for (var j = 0; j < el.children.length; j++) {
        var li = el.children[j];
        if (li.tagName !== 'LI' || isHidden(li)) continue;
        n++;
        out.push({ t: 'li', runs: runsOf(li), marker: el.tagName === 'OL' ? arNum(n) + '.' : '•' });
      }
      return;
    }
    /* أي حاوية تانية: ننزل جواها */
    for (var c = el.firstChild; c; c = c.nextSibling) {
      if (c.nodeType === 1) nodeBlocks(c, out);
      else if (c.nodeType === 3) {
        var tx = c.nodeValue.replace(/\s+/g, ' ').trim();
        if (tx) out.push({ t: 'p', runs: [{ t: tx }] });
      }
    }
  }

  function docBlocks(kind) {
    var root = kind === 'research' ? el.researchBody : el.sheetBody;
    var out = [];
    if (!root) return out;
    for (var i = 0; i < root.children.length; i++) {
      var sec = root.children[i];
      if (isHidden(sec) || !hasCls(sec, 'sec')) continue;
      var head = sec.querySelector('.sec-head');
      if (hasCls(sec, 'sec-break') && out.length) out.push({ t: 'pagebreak' });
      if (head) {
        var num = head.querySelector('.sec-num');
        var h3 = head.querySelector('h3');
        var tag = head.querySelector('.sec-tag');
        out.push({
          t: 'h1',
          num: num ? textOf(num) : '',
          title: h3 ? textOf(h3) : '',
          tag: tag ? textOf(tag) : ''
        });
      }
      for (var j = 0; j < sec.children.length; j++) {
        var ch = sec.children[j];
        if (ch === head) continue;
        nodeBlocks(ch, out);
      }
    }
    return out;
  }

  function renderBlocks(doc, blocks) {
    blocks.forEach(function (b) {
      switch (b.t) {
        case 'h1': doc.h1(b.num, b.title, b.tag); break;
        case 'pagebreak': doc.newPage(); break;
        case 'h2': doc.h2(b.text); break;
        case 'p': doc.par(b.runs, b.tpara ? PFS.tBody : PFS.body, { after: 8 }); break;
        case 'abstract': doc.abstractBox(b.runs); break;
        case 'quote': doc.quoteBox(b.runs); break;
        case 'note': doc.par(b.runs, b.tsrc ? PFS.tSrc : PFS.tiny, { before: 4, after: 8 }); break;
        case 'li': doc.item(b.runs, { marker: b.marker || '•' }); break;
        case 'toc': doc.toc(b.rows); doc.y += 8; break;
        case 'table': doc.table(b.spec, b.caption); break;
        case 'src': doc.src(b); break;
        case 'res': doc.res(b); break;
        case 'timeline': doc.timeline(b.items); break;
      }
    });
  }

  /* ---- رسم صفحة على كانفس ---- */
  function renderPage(doc, idx) {
    var cv = document.createElement('canvas');
    var s = A4.scale;
    cv.width = Math.round(doc.w * s);
    cv.height = Math.round(doc.h * s);
    var ctx = cv.getContext('2d');
    ctx.scale(s, s);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, doc.w, doc.h);
    ctx.textBaseline = 'alphabetic';
    var ops = doc.pages[idx];
    for (var i = 0; i < ops.length; i++) ops[i](ctx);
    return cv;
  }

  function addFooters(doc) {
    var title = String(doc.title || '');
    if (title.length > 62) title = title.slice(0, 60) + '…';
    for (var i = 1; i < doc.pages.length; i++) {
      (function (i) {
        var ops = doc.pages[i];
        var num = arNum(i);
        ops.push(function (ctx) {
          ctx.fillStyle = '#d8d8d8';
          ctx.fillRect(doc.m, doc.h - doc.m - 26, doc.cw, 0.7);
          if (title) {
            ctx.font = PFS.tiny.f;
            ctx.direction = 'rtl';
            ctx.textAlign = 'center';
            ctx.fillStyle = '#7d7d7d';
            ctx.fillText(title, doc.w / 2, doc.h - doc.m - 8);
          }
          ctx.font = PFS.small.f;
          ctx.direction = 'rtl';
          ctx.textAlign = 'center';
          ctx.fillStyle = '#5a5a5a';
          ctx.fillText(num, doc.w / 2, doc.h - doc.m + 13);
        });
      })(i);
    }
  }

  /* ---- تجهيز الخطوط قبل الرسم ---- */
  function ensureDocFonts() {
    if (!document.fonts || !document.fonts.load) return Promise.resolve();
    var specs = [
      '400 15px Amiri', '700 15px Amiri', '400 15.5px Amiri', '700 15.5px Amiri',
      '700 23px Amiri', '400 12px Amiri', '700 12px Amiri',
      '400 11.5px "IBM Plex Sans Arabic"', '600 14px "IBM Plex Sans Arabic"',
      '600 12.5px "IBM Plex Sans Arabic"', '700 11.5px "IBM Plex Sans Arabic"',
      '400 10.5px "IBM Plex Sans Arabic"', '600 12px "IBM Plex Sans Arabic"',
      '700 20px "IBM Plex Sans Arabic"', '600 16px "IBM Plex Sans Arabic"',
      '400 13px "IBM Plex Sans Arabic"', '400 11px "IBM Plex Sans Arabic"',
      '700 31px Amiri'
    ];
    var ps = specs.map(function (s) {
      try { return document.fonts.load(s, 'أبجدهوز'); } catch (e) { return Promise.resolve(); }
    });
    return Promise.all(ps).then(function () {
      return document.fonts.ready;
    }).catch(function () {});
  }

  function tick() { return new Promise(function (r) { setTimeout(r, 0); }); }

  /* ---- صور رمادية + ضغط ---- */
  function grayBytes(cv) {
    var ctx = cv.getContext('2d');
    var img = ctx.getImageData(0, 0, cv.width, cv.height).data;
    var n = cv.width * cv.height;
    var out = new Uint8Array(n);
    for (var i = 0, j = 0; i < n; i++, j += 4) {
      out[i] = (img[j] * 77 + img[j + 1] * 151 + img[j + 2] * 28) >> 8;
    }
    return out;
  }

  function deflateBytes(u8) {
    if (typeof CompressionStream === 'undefined') return Promise.resolve(null);
    try {
      var stream = new Blob([u8]).stream().pipeThrough(new CompressionStream('deflate'));
      return new Response(stream).arrayBuffer().then(function (b) { return new Uint8Array(b); });
    } catch (e) {
      return Promise.resolve(null);
    }
  }

  function canvasJpeg(cv) {
    return new Promise(function (res) {
      if (!cv.toBlob) return res(null);
      cv.toBlob(function (b) {
        if (!b) return res(null);
        var fr = new FileReader();
        fr.onload = function () { res(new Uint8Array(fr.result)); };
        fr.onerror = function () { res(null); };
        fr.readAsArrayBuffer(b);
      }, 'image/jpeg', 0.94);
    });
  }

  function canvasPng(cv) {
    return new Promise(function (res, rej) {
      if (!cv.toBlob) return rej(new Error('png'));
      cv.toBlob(function (b) { b ? res(b) : rej(new Error('png')); }, 'image/png');
    });
  }

  function utf16hex(s) {
    var out = 'FEFF', str = String(s || '');
    for (var i = 0; i < str.length; i++) {
      out += ('0000' + str.charCodeAt(i).toString(16).toUpperCase()).slice(-4);
    }
    return out;
  }

  function assemblePdf(pages, title) {
    var enc = new TextEncoder();
    var parts = [], total = 0, offs = {};
    function w(x) {
      var b = (typeof x === 'string') ? enc.encode(x) : x;
      parts.push(b);
      total += b.length;
    }
    var n = pages.length;
    w('%PDF-1.4\n');
    w(new Uint8Array([0x25, 0xE2, 0xE3, 0xCF, 0xD3, 0x0A]));
    offs[1] = total; w('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
    var kids = [];
    for (var i = 0; i < n; i++) kids.push((3 + i * 3) + ' 0 R');
    offs[2] = total;
    w('2 0 obj\n<< /Type /Pages /Count ' + n + ' /Kids [ ' + kids.join(' ') + ' ] >>\nendobj\n');
    for (var p = 0; p < n; p++) {
      var pg = 3 + p * 3, cn = pg + 1, im = pg + 2, d = pages[p];
      offs[pg] = total;
      w(pg + ' 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [ 0 0 595.28 841.89 ]' +
        ' /Resources << /XObject << /Im0 ' + im + ' 0 R >> >> /Contents ' + cn + ' 0 R >>\nendobj\n');
      var content = 'q 595.28 0 0 841.89 0 0 cm /Im0 Do Q';
      offs[cn] = total;
      w(cn + ' 0 obj\n<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream\nendobj\n');
      offs[im] = total;
      w(im + ' 0 obj\n<< /Type /XObject /Subtype /Image /Width ' + d.w + ' /Height ' + d.h +
        ' /ColorSpace /' + d.cs + ' /BitsPerComponent 8 /Filter /' + d.filter +
        ' /Length ' + d.data.length + ' >>\nstream\n');
      w(d.data);
      w('\nendstream\nendobj\n');
    }
    var info = 3 + n * 3;
    offs[info] = total;
    w(info + ' 0 obj\n<< /Title <' + utf16hex(title) + '> /Producer <' + utf16hex('مِحبرة') + '> >>\nendobj\n');
    var xref = total;
    var count = info + 1;
    var x = 'xref\n0 ' + count + '\n0000000000 65535 f\r\n';
    for (var k = 1; k < count; k++) {
      x += ('0000000000' + (offs[k] || 0)).slice(-10) + ' 00000 n\r\n';
    }
    w(x);
    w('trailer\n<< /Size ' + count + ' /Root 1 0 R /Info ' + info + ' 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
    return new Blob(parts, { type: 'application/pdf' });
  }

  async function pdfFromDoc(doc, onStep) {
    var pages = [];
    for (var i = 0; i < doc.pages.length; i++) {
      var cv = renderPage(doc, i);
      var gray = grayBytes(cv);
      var comp = await deflateBytes(gray);
      if (comp && comp.length) {
        pages.push({ w: cv.width, h: cv.height, cs: 'DeviceGray', filter: 'FlateDecode', data: comp });
      } else {
        var jpg = await canvasJpeg(cv);
        if (!jpg) throw new Error('jpeg');
        pages.push({ w: cv.width, h: cv.height, cs: 'DeviceRGB', filter: 'DCTDecode', data: jpg });
      }
      cv.width = cv.height = 0;
      if (onStep) onStep(i + 1, doc.pages.length);
      await tick();
    }
    return assemblePdf(pages, doc.title);
  }

  async function pngFilesFromDoc(doc, onStep) {
    var files = [];
    for (var i = 0; i < doc.pages.length; i++) {
      var cv = renderPage(doc, i);
      var blob = await canvasPng(cv);
      var buf = new Uint8Array(await blob.arrayBuffer());
      files.push({ name: 'صفحة ' + (i + 1 < 10 ? '0' : '') + (i + 1) + '.png', data: buf });
      cv.width = cv.height = 0;
      if (onStep) onStep(i + 1, doc.pages.length);
      await tick();
    }
    return files;
  }

  function buildSheet(kind) {
    var plan = ensurePlanShape(state.plan);
    var official = kind === 'research' && officialMode();
    function make(pageMap) {
      var doc = new Doc({ title: plan.title || state.topic || '', pageMap: pageMap || null });
      var coverInBlocks = kind === 'research' && (teacherMode() || thesisMode());
      if (official) drawOfficialCover(doc, plan);
      else if (!coverInBlocks) drawCover(doc, plan);
      if (!coverInBlocks) doc.newPage();   /* الغلاف جوه الأقسام = من غير صفحة فاضية في الأول */
      renderBlocks(doc, docBlocks(kind));
      addFooters(doc);
      return doc;
    }
    var first = make(null);
    var map = first.headPages || {};
    if (!Object.keys(map).length) return first;
    return make(map);
  }

  var exporting = false;
  function exportSheet(kind, fmt) {
    kind = kind === 'research' ? 'research' : 'plan';
    if (!state.plan) { toast('ابني خطة الأول.', true); return; }
    if (exporting) { toast('التصدير شغّال… استنى ثانية.'); return; }
    exporting = true;
    var label = kind === 'research' ? (officialMode() ? 'استمارة' : (bookletMode() ? 'كراسة' : (teacherMode() ? 'ورقة' : 'بحث'))) : 'خطة';
    let base = 'مِحبرة - ' + label + ' - ' + safeFileName(state.plan.title);
    var isPdf = fmt === 'pdf';
    toast(isPdf ? 'بنجهّز ملف الـPDF…' : 'بنجهّز صور الصفحات…');
    ensureDocFonts().then(function () {
      var doc = buildSheet(kind);
      if (isPdf) {
        return pdfFromDoc(doc, function (i, n) {
          toast('بنرسم صفحة ' + arNum(i) + ' من ' + arNum(n) + '…');
        }).then(function (blob) {
          downloadBlob(blob, base + '.pdf');
          toast('الـPDF نزل — ' + arNum(doc.pages.length) + ' صفحة A4.');
        });
      }
      return pngFilesFromDoc(doc, function (i, n) {
        toast('بنجهّز صورة صفحة ' + arNum(i) + ' من ' + arNum(n) + '…');
      }).then(function (files) {
        if (files.length === 1) {
          downloadBlob(new Blob([files[0].data], { type: 'image/png' }), base + '.png');
          toast('الصورة نزلت.');
        } else {
          var zip = zipStore(files);
          downloadBlob(new Blob([zip], { type: 'application/zip' }), base + ' - صور.zip');
          toast('الصور نزلت في ملف ZIP — ' + arNum(files.length) + ' صفحة.');
        }
      });
    }).catch(function (e) {
      if (window.console) console.error('mihbara export', e);
      toast('مقدرتش أطلع الملف. جرّب تاني.', true);
    }).then(function () {
      exporting = false;
    });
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
  /* طول البحث اللي المستخدم بيختاره. الافتراضي هو ضوابط الوزارة: 3,000–5,000 كلمة. */
  var WORD_TARGETS = {
    '1500-2500': [1500, 2500],
    '2500-3500': [2500, 3500],
    '3000-5000': [3000, 5000],
    '5000-7000': [5000, 7000]
  };
  var WORD_TARGET_DEFAULT = '3000-5000';

  function wordTarget() {
    /* ورقة المعلم ٢–٣ صفحات محتوى، مش ٣٠٠٠–٥٠٠٠ كلمة. */
    if (teacherMode()) return { min: 500, max: 900, key: 'teacher' };
    if (thesisMode()) {
      var tk = thesisKind();
      if (tk === 'full') return { min: 3750, max: 6250, key: 'thesis' };
      if (tk === 'mid') return { min: 2500, max: 3500, key: 'thesisMid' };
      return { min: 1250, max: 2000, key: 'thesisLite' };
    }
    var v = el.wordsTarget ? String(el.wordsTarget.value || '') : '';
    return {
      min: (WORD_TARGETS[v] || WORD_TARGETS[WORD_TARGET_DEFAULT])[0],
      max: (WORD_TARGETS[v] || WORD_TARGETS[WORD_TARGET_DEFAULT])[1],
      key: WORD_TARGETS[v] ? v : WORD_TARGET_DEFAULT
    };
  }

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

  function syncTrackField(quiet) {
    var sys = systemInfo();
    var isBac = sys.id === 'bac';
    if (el.trackWrap) el.trackWrap.hidden = !isBac;
    var before = el.subject.value;
    renderSubjectOptions();
    if (!quiet && isBac && before && el.subject.value !== before) {
      toast('المادة اتغيرت عشان تبقى من المسار الجديد — اختار مادتك من جديد.');
    }
  }

  function readMeta() {
    var sys = systemInfo();
    return {
      system: sys.id,
      systemLabel: sys.label,
      shape: shapeMode(),
      track: (trackInfo() || {}).id || '',
      trackLabel: (trackInfo() || {}).label || '',
      trackAdvanced: (trackInfo() || {}).advanced || '',
      systemOther: el.sysOther ? el.sysOther.value.trim() : '',
      subject: el.subject.value,
      grade: el.grade.value.trim(),
      pages: String(pageTarget()),
      words: wordTarget().key,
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
    if (f.shape && SHAPES[f.shape] && el.shape) el.shape.value = f.shape;
    renderSubjectOptions();
    if (f.subject && SUBJECTS[f.subject]) el.subject.value = f.subject;
    if (f.grade) el.grade.value = f.grade;
    if (f.pages) el.pages.value = f.pages;
    if (f.words && WORD_TARGETS[f.words] && el.wordsTarget) el.wordsTarget.value = f.words;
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
      if (!demoPlan) await expandResearches(plan, meta);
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
    syncShapeLabels(shapeMode());
  }
  el.system.addEventListener('change', function () {
    syncSystemFields();
    syncTrackField(false);
    /* شكل المخرج الافتراضي بيتحدد من النظام: بكالوريا = استمارة الوزارة، غيرها = بحث أكاديمي. */
    if (el.shape) el.shape.value = shapeDefaultFor(systemInfo().id);
    syncShapeLabels(shapeMode());
    persistForm();
  });
  if (el.track) el.track.addEventListener('change', function () {
    syncTrackField(false);
    persistForm();
  });
  if (el.sysOther) el.sysOther.addEventListener('input', persistForm);
  var teacherSel = $('teacherStudent');
  if (teacherSel) teacherSel.addEventListener('change', function () {
    state.teacherStudent = teacherSel.value === '' ? '' : Number(teacherSel.value);
    if (state.plan && teacherMode()) paint(state.plan, { sources: state.sources });
  });
  if (el.shape) el.shape.addEventListener('change', function () {
    persistForm();
    syncShapeLabels(shapeMode());
    if (state.plan && !state.readOnly) paint(state.plan, { sources: state.sources });
  });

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
    if (DEMO.meta.track && el.track) el.track.value = DEMO.meta.track;
    if (el.shape) el.shape.value = shapeDefaultFor(el.system.value);
    syncSystemFields();
    syncTrackField(true);
    el.subject.value = DEMO.meta.subject;
    el.grade.value = DEMO.meta.grade;
    el.pages.value = DEMO.meta.pages;
    el.lang.value = 'ar';
    runPlan(DEMO.topic, DEMO.meta, JSON.parse(JSON.stringify(DEMO.plan)));
  }

  function openSettings() {
    el.geminiKey.value = geminiKey();
    el.tavilyKey.value = tavilyKey();
    el.model.value = modelId();
    if (el.aiFormToggle) el.aiFormToggle.checked = aiFormEnabled();
    if (el.srcUnderToggle) el.srcUnderToggle.checked = srcUnderEnabled();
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
    el.coverRank.value = c.rank;
    el.coverEdu.value = c.edu || '';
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
    store.set(LS_AI_FORM, (el.aiFormToggle && el.aiFormToggle.checked) ? '1' : '0');
    store.set(LS_SRC_UNDER, (el.srcUnderToggle && el.srcUnderToggle.checked) ? '1' : '0');
    applyAiFormClass();
    if (state.plan && teacherMode()) paint(state.plan, { sources: state.sources });
    store.set(LS_COVER, JSON.stringify({
      student: el.coverStudent.value.trim(),
      count: el.coverCount.value.trim() || '1',
      student2: el.coverStudent2.value.trim(),
      student3: el.coverStudent3.value.trim(),
      student4: el.coverStudent4.value.trim(),
      student5: el.coverStudent5.value.trim(),
      school: el.coverSchool.value.trim() || COVER_DEFAULTS.school,
      supervisor: el.coverSupervisor.value.trim() || COVER_DEFAULTS.supervisor,
      year: el.coverYear.value.trim() || COVER_DEFAULTS.year,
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
  el.tabResearch = $('tabResearch');
  el.tabCheck = $('tabCheck');
  el.researchBody = $('researchBody');
  el.checkerPanel = $('checkerPanel');
  el.checkText = $('checkText');
  el.btnCheck = $('btnCheck');
  el.btnCheckClear = $('btnCheckClear');
  el.checkNote = $('checkNote');
  el.checkResult = $('checkResult');
  el.btnQA = $('btnQA');

  function showTab(which) {
    var isPlan = which === 'plan', isResearch = which === 'research';
    var isCheck = which === 'check', isForm = which === 'form';
    var isSheet = isPlan || isResearch;
    el.tabPlan.classList.toggle('is-active', isPlan);
    el.tabCheck.classList.toggle('is-active', isCheck);
    if (el.tabResearch) el.tabResearch.classList.toggle('is-active', isResearch);
    if (el.tabForm) el.tabForm.classList.toggle('is-active', isForm);
    el.tabPlan.setAttribute('aria-selected', isPlan ? 'true' : 'false');
    el.tabCheck.setAttribute('aria-selected', isCheck ? 'true' : 'false');
    if (el.tabResearch) el.tabResearch.setAttribute('aria-selected', isResearch ? 'true' : 'false');
    if (el.tabForm) el.tabForm.setAttribute('aria-selected', isForm ? 'true' : 'false');
    el.sheet.hidden = !isSheet;
    el.sheetBody.hidden = !isPlan;
    if (el.researchBody) el.researchBody.hidden = !isResearch;
    el.sheetTools.hidden = isCheck ? true : !state.plan;
    el.checkerPanel.hidden = !isCheck;
    if (el.formPanel) el.formPanel.hidden = !isForm;
    if (!isSheet && window.matchMedia('(max-width: 1000px)').matches) {
      var target = isForm ? el.formPanel : el.checkerPanel;
      if (target) target.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' });
    }
  }

  el.tabPlan.addEventListener('click', function () { showTab('plan'); });
  if (el.tabResearch) el.tabResearch.addEventListener('click', function () { showTab('research'); });
  el.tabCheck.addEventListener('click', function () { showTab('check'); });

  /* ---------- المدقّق: كل الحساب في المتصفح ---------- */
  var CHECK_TARGET = { wordsMin: 3000, wordsMax: 5000, pagesMin: 15, pagesMax: 16, wordsPerPage: 250 };

  // ضوابط المدقق بتتبع النظام المختار. البكالوريا ضوابطها معروفة، وغيرها المستخدم بيكتبها.
  function checkTargets() {
    var sys = systemInfo();
    var tgt = wordTarget();
    var base = (sys.known && sys.rules) ? sys.rules : null;
    var raw = el.checkRules ? el.checkRules.value : '';
    var pg = /(\d{1,2})\s*[-–—]\s*(\d{1,2})\s*(?:صفحة|صفحه|page)/.exec(raw);
    return {
      wordsMin: tgt.min,
      wordsMax: tgt.max,
      pagesMin: pg ? parseInt(pg[1], 10) : (base ? base.pagesMin : 0),
      pagesMax: pg ? parseInt(pg[2], 10) : (base ? base.pagesMax : 0),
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
    /* في وضع الاستمارة عدد الصفحات الحقيقي هو عدد صفحات ملف التصدير نفسه،
       مش قسمة الكلمات على 250 — الاستمارة فيها جداول وصفحات طلاب. */
    var exactPages = 0;
    if (officialMode() && state.plan) {
      try { exactPages = buildSheet('research').pages.length; } catch (e) { exactPages = 0; }
    }
    var pages = exactPages || Math.max(1, Math.round(words / CHECK_TARGET.wordsPerPage));
    var head = t.slice(0, 700);
    /* نوع المستند: في وضع الاستمارة الاستمارة بأرقامها، وفي باقي الأوضاع البحث العادي بحدوده
       (3000–5000 كلمة وعدد الصفحات). الاعتماد على الوضع مش على كلمات في النص،
       لأن ورقة الاستمارة وورقة البحث فيهم نفس العناوين. */
    var isForm = !!(officialMode() && state.plan);
    var rows = [];

    function push(title, value, status, fix) { rows.push({ title: title, value: value, status: status, fix: fix }); }

    var T = checkTargets();
    if (T.pagesMin) {
      var want = pageTarget();
      T.pagesMin = want;
      T.pagesMax = want;
    }

    if (isForm) {
      push('عدد الكلمات', num(words) + ' كلمة · الاستمارة مش مربوطة بعدد كلمات', 'ok',
        'حدود ٣٠٠٠–٥٠٠٠ كلمة بتاعة البحث العادي. الاستمارة بتتقاس بشكلها وصفحاتها، مش بعدد الكلمات.');
    } else if (T.wordsMin && T.wordsMax) {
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

    if (isForm) {
      push(exactPages ? 'عدد الصفحات (من ملف التصدير)' : 'عدد الصفحات (تقديري)',
        (exactPages ? '' : '≈ ') + pages + ' صفحة · عدد صفحات الاستمارة نفسها',
        exactPages ? 'ok' : 'warn',
        exactPages
          ? 'الرقم ده عدد صفحات ملف الاستمارة نفسه وقت التصدير، مش تقدير من عدد الكلمات.'
          : 'ده تقدير من عدد الكلمات. افتح وضع الاستمارة ونزّل الملف عشان الرقم يبقى صفحات الملف نفسه.');
    } else if (T.pagesMin && T.pagesMax) {
      var exact = T.pagesMin === T.pagesMax;
      var wantTxt = exact ? (num(T.pagesMin) + ' صفحة') : (num(T.pagesMin) + '–' + num(T.pagesMax));
      var ps = exact
        ? ((pages >= T.pagesMin - 1 && pages <= T.pagesMin + 1) ? 'ok' : ((pages >= T.pagesMin - 3 && pages <= T.pagesMin + 3) ? 'warn' : 'bad'))
        : ((pages >= T.pagesMin && pages <= T.pagesMax) ? 'ok' : ((pages >= T.pagesMin - 2 && pages <= T.pagesMax + 3) ? 'warn' : 'bad'));
      push(exactPages ? 'عدد الصفحات (من ملف التصدير)' : 'عدد الصفحات (تقديري)',
        (exactPages ? '' : '≈ ') + pages + ' صفحة · المطلوب ' + wantTxt, ps,
        exactPages
          ? 'ده عدد صفحات ملف الاستمارة نفسه وقت التصدير. لو عدّلت النص بعده، نزّل الملف تاني عشان الرقم يتحدّث.'
          : 'التقدير على 250 كلمة للصفحة. لو النص مظبوط فعلاً ظبط المسافات والخط في Word، ولو ناقص ضيف صفحات للأقسام الأقصر.');
    } else {
      push('عدد الصفحات (تقديري)', '≈ ' + pages + ' صفحة · المطلوب مش محدد', 'warn',
        'التقدير على 250 كلمة للصفحة. اكتب عدد الصفحات المطلوب في خانة «ضوابط نظامك» فوق عشان المدقّق يقيس عليه.');
    }

    /* الغلاف: بيقبل شكل الاستمارة (المدرسة والإدارة التعليمية / تحت إشراف / العام الدراسي / إعداد الطالب). */
    var coverRe = /إعداد\s*(الطالب|الطالبة)?|تحت إشراف|العام الدراسي|العام الجامعي|اسم المدرسة|المدرسة والإدارة|اسم الطالب|اسم الطالبة|الصف|الفصل/;
    var hasCover = coverRe.test(isForm ? t : head);
    if (hasCover) {
      push('الغلاف (المدرسة · الطالب · المشرف · العام)', isForm ? 'موجود' : 'موجود في أول النص', 'ok', '');
    } else if (isForm) {
      /* ورقة الاستمارة على الشاشة بتبدأ بالسؤال الرئيسي، وسطر الغلاف بيتحط في ملف الـWord والطباعة. */
      push('الغلاف (المدرسة · الطالب · المشرف · العام)', 'بيطلع مع ملف الاستمارة', 'ok',
        'سطر الغلاف (المدرسة والإدارة التعليمية · إشراف · العام الدراسي) بيتحط في ملف الـWord والطباعة، مش في نص الورقة اللي على الشاشة. لو المدرسة/الإدارة سايبينها فاضية، املاها من الإعدادات.');
    } else {
      push('الغلاف (المدرسة · الطالب · المشرف · العام)', 'مش لاقيه في أول النص', 'bad',
        'ضيف صفحة غلاف في الأول: اسم المدرسة، عنوان البحث، إعداد الطالب، الصف، المادة، تحت إشراف، العام الدراسي. أو نزّل ملف Word من مِحبرة وهو بيطلع بالغلاف جاهز.');
    }

    var hasIndex = /الفهرس|فهرس المحتويات|فهرس البحث/.test(t);
    push('الفهرس', hasIndex ? 'موجود' : 'ناقص', hasIndex ? 'ok' : 'bad',
      'ضيف صفحة فهرس بعد الغلاف بعناوين الأقسام وترتيبها، وسيب أرقام الصفحات تتحدّث بعد التنسيق.');

    var hasIntro = /المقدمة|مقدمة البحث|مقدمة\s*:/.test(t);
    push('المقدمة', hasIntro ? 'موجودة' : 'ناقصة', hasIntro ? 'ok' : 'bad',
      'ضيف مقدمة صفحة واحدة: المشكلة، ليه الموضوع مهم، والسؤال اللي البحث بيجاوب عليه.');

    var resCount = ['الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس'].filter(function (w) {
      return new RegExp('(البحث|القسم|المحور|المرحلة)\\s*' + w).test(t);
    }).length;
    push('الأبحاث الخمسة الفردية', resCount + ' من 5', resCount >= 5 ? 'ok' : (resCount >= 3 ? 'warn' : 'bad'),
      'لازم خمس أبحاث أو أقسام معنونة «البحث الأول» … «البحث الخامس» أو «القسم الأول» … «القسم الخامس»، كل واحد لطالب مختلف وصفحتين على الأقل.');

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
    meta: { system: 'bac', track: 'eng', subject: 'programming', grade: 'الثاني الثانوي', pages: '16', lang: 'ar' },
    plan: {
      title: 'أثر الذكاء الاصطناعي على سوق العمل في مصر',
      mainQuestion: 'إزاي بيغيّر الذكاء الاصطناعي شكل الوظائف المطلوبة في السوق المصري، وإيه اللي الطالب يقدر يعمله عشان يلحق التغيير ده؟',
      scopeNote: 'البحث بيركّز على الوظائف المكتبية والخدمية في مصر خلال آخر خمس سنين، ومش بيتناول الجانب التشريعي ولا العسكري.',
      abstract: 'البحث بيتناول التغيير اللي بيدخله الذكاء الاصطناعي على شكل الوظائف في السوق المصري، وبيسأل عن المهارات الجديدة اللي بقت مطلوبة. اتبعنا المنهج الوصفي التحليلي الوثائقي على تقارير ومقالات منشورة، وقسّمنا الموضوع على خمسة محاور. أهم نتيجة إن الأدوات بتشيل المهام المتكررة أكتر من إنها بتشيل الوظيفة نفسها، وإن الفرق الحقيقي بقى في مهارة استخدام الأداة وقراءة نتيجتها. وبيوصي البحث بتدريب عملي ومشروع حقيقي قبل التخرج.',
      introduction: [
        'الذكاء الاصطناعي بقى جزء من شغل الشركات والمكاتب في مصر، مش حاجة في الأفلام.',
        'البحث بيسأل: إيه الوظائف اللي بتتغير فعلاً، وإيه المهارات الجديدة اللي السوق بيطلبها.',
        'بيركّز على خمس زوايا: الوظائف المعرضة للتغيير، المهارات الجديدة، فرق بين الخريج والموظف القديم، القطاع الخاص مقابل الحكومي، والمبادرات الرسمية.',
        'منهج البحث: قراءة مصادر منشورة ومقارنة تقارير، من غير استبيان ميداني.',
        'الهدف: خطة عملية للطالب يعرف يذاكر إيه في السنتين الجايين.'
      ],
      problem: 'الطالب بيدخل سوق العمل وهو مش عارف إيه المهارات اللي السوق بقى بيطلبها بعد دخول أدوات الذكاء الاصطناعي، والمناهج بتتحرك أبطأ من السوق.',
      importance: [
        'بيساعد الطالب يختار مهارة يبني عليها بدل ما يجمع كورسات.',
        'بيوضّح للمعلم إيه اللي المفروض يتغيّر في المشروعات العملية.',
        'بيربط بين كلام التقارير الرسمية واللي بيحصل في الوظائف اليومية.'
      ],
      questions: [
        'إيه أكتر الوظائف اللي اتأثرت بالذكاء الاصطناعي في السوق المصري؟',
        'إيه المهارات الجديدة اللي بقت مطلوبة في نفس الوظائف؟',
        'مين أكتر اللي بيتأثر: الخريج الجديد ولا الموظف صاحب الخبرة؟',
        'إيه الفرق بين القطاع الخاص والحكومي في سرعة التبني؟',
        'إيه اللي الطالب يقدر يعمله من دلوقتي عشان يلحق التغيير؟'
      ],
      objectives: [
        'رصد الوظائف اللي اتغيّر شكلها في مصر بعد دخول أدوات الذكاء الاصطناعي.',
        'تحديد المهارات الجديدة المطلوبة في الإعلانات والتقارير المنشورة.',
        'مقارنة أثر التغيير على الخريج الجديد والموظف صاحب الخبرة.',
        'اقتراح خطة تدريب عملية للطالب قبل التخرج.'
      ],
      hypotheses: [
        'الوظائف اللي بتعتمد على مهام متكررة هي الأكتر عرضة للتغيير.',
        'المهارات الإنسانية والتحليلية بتفرق أكتر من سرعة الكتابة أو الحفظ.',
        'القطاع الخاص بيتبنى الأدوات أسرع من القطاع الحكومي.'
      ],
      researches: [
        {
          title: 'الوظائف اللي الذكاء الاصطناعي بيغيّرها فعلاً في مصر',
          question: 'إيه أكتر الوظائف اللي اتأثرت في السوق المصري، وإزاي اتغير شكلها؟',
          years: '2020-2025',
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
          years: '2021-2025',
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
          years: '2019-2025',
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
          years: '2020-2025',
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
          years: '2021-2026',
          points: [
            'برامج تدريب مجانية في وزارة الاتصالات ومراكز الإبداع.',
            'تحديث مناهج بعض الكليات لإدخال أساسيات البيانات والذكاء الاصطناعي.',
            'مسابقات ومبادرات للطلاب بتدي شهادة وخبرة عملية مش مجرد كورس.',
            'خطة الطالب: مهارة تقنية واحدة + مهارة إنسانية واحدة + مشروع حقيقي في السنة.',
            'قياس التقدم كل ثلاثة شهور بملف أعمال، مش بعدد الكورسات.'
          ]
        }
      ],
      methodology: {
        approach: 'المنهج الوصفي التحليلي الوثائقي',
        tools: ['تحليل الوثائق والتقارير المنشورة', 'مقارنة المحتوى بين المصادر', 'بطاقة تفريغ للمحاور الخمسة'],
        sample: 'عينة مقصودة من التقارير والمقالات المنشورة عن سوق العمل المصري من 2020 لـ 2025، من غير استبيان ميداني.',
        ethics: [
          'كل مصدر مكتوب في قائمة المراجع بالرابط اللي اتقرأ منه.',
          'مفيش نقل حرفي من غير علامات اقتباس وتوثيق.',
          'أي أداة ذكاء اصطناعي اتستخدمت في التخطيط أو الصياغة مذكورة في استمارة الإفصاح.',
          'أي رأي شخصي للفريق مكتوب على إنه رأي، مش نتيجة بحث.'
        ]
      },
      results: [
        'التغيير الأكبر في المهام المتكررة جوه الوظيفة، مش في اختفاء الوظيفة نفسها.',
        'المهارات اللي بقت مطلوبة أكتر: تحليل النتائج، التعامل مع العميل، واستخدام الأداة بثقة.',
        'الخريج الجديد أكتر تأثراً في أول سنتين، والموظف صاحب الخبرة أكتر حماية.',
        'القطاع الخاص أسرع في التبني، والحكومي أبطأ بس أوسع في التدريب المجاني.',
        'الشركات بتدوّر على ملف أعمال، مش على عدد الكورسات.'
      ],
      resultsMatrix: [
        { axis: 'الوظائف اللي الذكاء الاصطناعي بيغيّرها', finding: 'المهام المتكررة هي اللي بتتأتمت الأول، والوظيفة بتفضل بس بشكل مختلف.', evidence: 'تقارير منشورة ومقالات تحليلية عن سوق العمل' },
        { axis: 'المهارات الجديدة المطلوبة', finding: 'التحليل واستخدام الأدوات والمهارات الإنسانية بقت شرط في نفس الوظيفة.', evidence: 'إعلانات وظائف وصفية وتقارير تدريب' },
        { axis: 'الخريج الجديد مقابل صاحب الخبرة', finding: 'الخريج أكتر تأثراً في المهام البسيطة، والخبرة بتحمي صاحبها في القرار.', evidence: 'مقالات ودراسات حالة منشورة' },
        { axis: 'القطاع الخاص والحكومي', finding: 'الخاص أسرع في التجربة، والحكومي أوسع في التدريب المجاني.', evidence: 'إعلانات مبادرات رسمية وتقارير مؤسسات' },
        { axis: 'المبادرات الرسمية وخطة الطالب', finding: 'المبادرات موجودة، والمشكلة في وصول الطالب ليها ومعرفته بترتيب أولوياته.', evidence: 'صفحات مبادرات رسمية وتقارير جامعات' }
      ],
      discussion: [
        'النتائج متوافقة مع الفرضية الأولى: التغيير جوه المهمة مش في الوظيفة.',
        'الفرق بين الخريج والموظف مش في الشهادة، في إن الموظف عنده قرارات جاهزة.',
        'الشركات الصغيرة مش بتدرّب لأن الوقت هو التكلفة الحقيقية، مش الفلوس.',
        'المبادرات الرسمية كويسة، بس محتاجة حد يوصّلها للطالب في الوقت الصح.',
        'التغيير في مصر أهدى من كلام السوشيال ميديا، بس مستمر ومش هيرجع.'
      ],
      conclusion: [
        'الذكاء الاصطناعي مش بيشيل الوظائف كلها، بيشيل المهام المتكررة جواها.',
        'السوق المصري بيتحرك في الخدمات والمكاتب أسرع من الصناعة والقطاعات الحكومية.',
        'المهارة اللي بتفرق: إنك تستخدم الأداة وتفهم نتيجتها، مش إنك تحفظ خطواتها.',
        'الشهادة لوحدها بقت أضعف من ملف أعمال حقيقي.'
      ],
      recommendations: [
        'تدريب عملي ومشروع حقيقي قبل التخرج، حتى لو صغير.',
        'مهارة تقنية واحدة + مهارة إنسانية واحدة كل سنة، وقياس التقدم بملف أعمال.',
        'المدرسة تطلب بيان الإفصاح عن استخدام الأدوات مع كل بحث.',
        'توصيل المبادرات الرسمية للطلبة عن طريق المدرسة، مش بالبحث في النت.'
      ],
      reflection: {
        lessons: [
          'تقسيم الموضوع على خمسة محاور خلّى كل واحد يعرف يكتب في وقته.',
          'المصادر المنشورة أسهل في التوثيق من الكلام الشفهي.',
          'المراجعة الأسبوعية وفّرت وقت كبير في الآخر.'
        ],
        strengths: [
          'كل محور كان مرتبط بسؤال فرعي واضح.',
          'الفريق استخدم أدوات الذكاء الاصطناعي في التخطيط وذكرها في الإفصاح.',
          'المراجع مكتوبة بروابط تقدر ترجع لها.'
        ],
        improvements: [
          'نضيف استبيان صغير على شركات في محافظة واحدة في بحث قادم.',
          'نبدأ تجميع المصادر من الأسبوع الأول بدل التالت.',
          'نعمل جدول مقارنة أوسع بين القطاعين.'
        ]
      },
      keywords: ['الذكاء الاصطناعي', 'سوق العمل'],
      searchQueries: [
        'أثر الذكاء الاصطناعي على الوظائف في مصر',
        'مستقبل سوق العمل المصري 2026',
        'AI impact on labour market Egypt',
        'skills demanded artificial intelligence jobs Egypt'
      ],
      timeline: [
        { period: 'اليوم 1-2', tasks: ['تثبيت السؤال الرئيسي وحدود البحث', 'تجميع 8 مصادر أولية'] },
        { period: 'الأسبوع الأول', tasks: ['كتابة المقدمة', 'المحور الأول والتاني'] },
        { period: 'الأسبوع التاني', tasks: ['المحور التالت والرابع', 'مراجعة المصادر وتوثيق اللينكات'] },
        { period: 'الأسبوع التالت', tasks: ['المحور الخامس والاستنتاج', 'تجهيز الفهرس والغلاف'] },
        { period: 'الأسبوع الرابع', tasks: ['مراجعة اللغة والتنسيق', 'تدقيق الضوابط قبل التسليم'] }
      ]
    }
  };

  /* ------------------------------------ 8ب. حزمة الفريق (ZIP) */
  function currentModel(extra) {
    var model = { plan: ensurePlanShape(state.plan), cover: coverData(), sources: state.sources, form: null, lang: (el.lang && el.lang.value) || 'ar' };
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
      /* حزمة الفريق بتاخد نفس شكل المخرج المختار: الاستمارة أو البحث الأكاديمي. */
      var bundleKind = officialMode() ? 'official' : 'research';
      var fullModel = currentModel({ docKind: bundleKind });
      var files = [{ name: 'بحث ' + base + ' - ' + (bundleKind === 'official' ? 'الاستمارة الكاملة' : 'البحث الكامل') + '.docx', blob: buildDocxBlob(fullModel) }];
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

  /* ------------------------------------ 8ج. العرض التقديمي (PPTX) */
  function cut(text, max) {
    var t = bidiText(String(text || '')).replace(/\s+/g, ' ').trim();
    if (t.length <= max) return t;
    var slice = t.slice(0, max);
    var lastSpace = slice.lastIndexOf(' ');
    if (lastSpace > max * 0.6) slice = slice.slice(0, lastSpace);
    return slice + '…';
  }

  function buildDeckData() {
    var plan = ensurePlanShape(state.plan) || {};
    var form = {};
    try { form = readFollow(); } catch (e) { form = state.follow || {}; }
    var cover = coverData();
    var names = (form.students || []).map(function (st) { return (st && st.name || '').trim(); }).filter(Boolean);
    if (!names.length) names = [cover.student, cover.student2, cover.student3, cover.student4, cover.student5]
      .map(function (n) { return (n || '').trim(); }).filter(Boolean);
    var tools = [];
    (form.students || []).forEach(function (st) {
      (st.tools || []).forEach(function (t) { if (tools.indexOf(t) < 0) tools.push(t); });
    });
    return {
      plan: plan,
      form: form,
      names: names,
      school: form.school || cover.school || '',
      supervisor: form.supervisor || cover.supervisor || '',
      subject: form.subject || subjectLabel(plan.subjectKey || el.subject.value),
      tools: tools,
      sample: (form.students || []).map(function (st) { return (st.sample || '').trim(); }).filter(Boolean)[0] || '',
      sources: (state.sources && state.sources.items) || []
    };
  }

  async function exportSlides() {
    if (!state.plan) return;
    if (el.btnSlides) el.btnSlides.disabled = true;
    try {
      await loadScript(CDN.pptx);
      if (!window.PptxGenJS) throw new Error('pptx');
      var d = buildDeckData();
      var plan = d.plan;
      var INK = '17140F', RED = 'B03A2B', CREAM = 'F6EFE0', MUTED = '6B6459';
      var FONT = 'Arial';

      var pptx = new window.PptxGenJS();
      pptx.layout = 'LAYOUT_16x9';
      try { pptx.rtlMode = true; } catch (e) {}
      pptx.author = d.names.join('، ') || 'مِحبرة';
      pptx.title = plan.title || state.topic;

      function baseSlide(bg) {
        var sl = pptx.addSlide();
        sl.background = { color: bg || CREAM };
        return sl;
      }
      function head(sl, kicker, title) {
        if (kicker) {
          sl.addText(kicker, { x: 0.5, y: 0.32, w: 9, h: 0.32, fontSize: 11, color: RED, bold: true, align: 'right', fontFace: FONT, rtlMode: true, charSpacing: 1 });
        }
        sl.addText(cut(title, 90), { x: 0.5, y: 0.62, w: 9, h: 0.8, fontSize: 26, bold: true, color: INK, align: 'right', fontFace: FONT, rtlMode: true });
        sl.addShape(pptx.ShapeType.rect, { x: 8.3, y: 1.46, w: 1.2, h: 0.05, fill: { color: RED } });
      }
      function bullets(sl, items, opts) {
        opts = opts || {};
        var list = items.filter(function (t) { return !!t; }).slice(0, opts.max || 5).map(function (t) {
          return { text: '▪ ' + cut(t, opts.len || 150), options: { breakLine: true } };
        });
        if (!list.length) list = [{ text: '—', options: { breakLine: true } }];
        sl.addText(list, {
          x: 0.6, y: opts.y || 1.8, w: 8.8, h: opts.h || 3.6,
          fontSize: opts.size || 15, color: '2A2620', align: 'right', fontFace: FONT,
          rtlMode: true, lineSpacingMultiple: 1.35, valign: 'top', paraSpaceAfter: 10
        });
      }

      /* ١) الغلاف */
      var s1 = baseSlide(INK);
      s1.addText(cut(plan.title || state.topic, 110), { x: 0.7, y: 1.5, w: 8.6, h: 1.9, fontSize: 34, bold: true, color: CREAM, align: 'center', fontFace: FONT, rtlMode: true, valign: 'middle' });
      s1.addShape(pptx.ShapeType.rect, { x: 4.2, y: 3.55, w: 1.6, h: 0.05, fill: { color: RED } });
      s1.addText(d.names.length ? d.names.join(' · ') : '', { x: 0.7, y: 3.85, w: 8.6, h: 0.5, fontSize: 17, bold: true, color: CREAM, align: 'center', fontFace: FONT, rtlMode: true });
      s1.addText([d.school, d.subject, d.supervisor ? ('إشراف: ' + d.supervisor) : ''].filter(Boolean).join('  ·  '),
        { x: 0.7, y: 4.4, w: 8.6, h: 0.6, fontSize: 12, color: 'C9C0AE', align: 'center', fontFace: FONT, rtlMode: true });

      /* ٢) السؤال الرئيسي */
      var s2 = baseSlide();
      head(s2, 'السؤال الرئيسي', 'إيه اللي بنجاوب عليه؟');
      s2.addText(cut(plan.mainQuestion || '', 260), { x: 0.8, y: 1.9, w: 8.4, h: 2.6, fontSize: 24, bold: true, color: INK, align: 'right', fontFace: FONT, rtlMode: true, valign: 'middle', lineSpacingMultiple: 1.4 });
      if (plan.scopeNote) s2.addText(cut(plan.scopeNote, 200), { x: 0.8, y: 4.6, w: 8.4, h: 0.8, fontSize: 12, color: MUTED, align: 'right', fontFace: FONT, rtlMode: true });

      /* ٣) ليه الموضوع مهم */
      var s3 = baseSlide();
      head(s3, 'المشكلة وأهميتها', 'ليه الموضوع ده مهم؟');
      bullets(s3, plan.introduction || [], { max: 4, len: 140 });

      /* ٤) المنهجية والأدوات */
      var s4 = baseSlide();
      head(s4, 'المنهجية', 'إزاي جمعنا المادة؟');
      var methodItems = [];
      if (d.tools.length) methodItems.push('أدوات جمع البيانات: ' + d.tools.join(' · '));
      if (d.sample) methodItems.push('العينة أو الفترة: ' + d.sample);
      var primary = (d.form.students || []).map(function (st) { return (st.sources || '').trim(); }).filter(Boolean)[0];
      if (primary) methodItems.push('المصادر الأولية: ' + primary);
      methodItems.push('المصادر المنشورة: ' + (d.sources.length ? d.sources.length + ' مصدر بينهم ' + (d.sources[0].site || d.sources[0].domain || '') : 'مصادر أكاديمية وموسوعية'));
      bullets(s4, methodItems, { max: 4, len: 130 });

      /* ٥–٧) أهم النتائج */
      var resPoints = [];
      (plan.researches || []).forEach(function (r) {
        (r.points || []).slice(0, 2).forEach(function (pt) { resPoints.push(pt); });
      });
      var chunks = [];
      for (var i = 0; i < resPoints.length && chunks.length < 3; i += 4) chunks.push(resPoints.slice(i, i + 4));
      chunks.forEach(function (ch, idx) {
        var sl = baseSlide();
        head(sl, 'النتائج', idx === 0 ? 'أهم اللي طلعنا بيه' : 'نتائج (تكملة)');
        bullets(sl, ch, { max: 4, len: 130 });
      });

      /* ٨) التوصيات */
      var s8 = baseSlide(INK);
      s8.addText('التوصيات', { x: 0.5, y: 0.55, w: 9, h: 0.6, fontSize: 26, bold: true, color: CREAM, align: 'right', fontFace: FONT, rtlMode: true });
      s8.addShape(pptx.ShapeType.rect, { x: 8.3, y: 1.2, w: 1.2, h: 0.05, fill: { color: RED } });
      var recs = (plan.conclusion || []).slice(0, 4);
      if (!recs.length) recs = ['نوصي بمتابعة الموضوع وتوسيع العينة في بحث لاحق.'];
      s8.addText(recs.map(function (t) { return { text: '▪ ' + cut(t, 140), options: { breakLine: true } }; }),
        { x: 0.6, y: 1.55, w: 8.8, h: 3.5, fontSize: 15, color: 'EDE7DA', align: 'right', fontFace: FONT, rtlMode: true, lineSpacingMultiple: 1.4, valign: 'top', paraSpaceAfter: 10 });

      /* ٩) الخريطة الزمنية */
      var stages = (d.form.stages || []).slice(0, 6);
      if (stages.length) {
        var s9 = baseSlide();
        head(s9, 'الخطة الزمنية', 'المراحل الست');
        var rows = [[{ text: 'المرحلة', options: { bold: true } }, { text: 'من', options: { bold: true } }, { text: 'إلى', options: { bold: true } }, { text: 'الحالة', options: { bold: true } }]];
        stages.forEach(function (sg, i) {
          rows.push([{ text: cut(arNum(i + 1) + '. ' + sg.name, 46) }, { text: sg.start || '—' }, { text: sg.due || '—' }, { text: sg.state || '—' }]);
        });
        s9.addTable(rows, {
          x: 0.6, y: 1.8, w: 8.8, colW: [4.4, 1.6, 1.6, 1.2],
          fontSize: 11, fontFace: FONT, color: '2A2620', align: 'right', valign: 'middle',
          border: { type: 'solid', color: 'D9D1C0', pt: 1 }, rtlMode: true, autoPage: false
        });
      }

      /* ١٠) المصادر */
      var s10 = baseSlide();
      head(s10, 'المصادر', 'اللي اعتمدنا عليه');
      var srcItems = d.sources.slice(0, 5).map(function (s) {
        var site = s.site || s.domain || '';
        return cut(s.title, 95) + (site ? ' — ' + site : '');
      });
      bullets(s10, srcItems, { max: 5, len: 120, size: 13 });
      if (d.sources.length > 5) {
        s10.addText('+ ' + arNum(d.sources.length - 5) + ' مصادر تانية في ملف البحث الكامل',
          { x: 0.6, y: 5.0, w: 8.8, h: 0.4, fontSize: 11, color: MUTED, align: 'right', fontFace: FONT, rtlMode: true });
      }

      /* ١١) شكرًا */
      var s11 = baseSlide(INK);
      s11.addText('شكرًا', { x: 0.7, y: 1.9, w: 8.6, h: 1, fontSize: 40, bold: true, color: CREAM, align: 'center', fontFace: FONT, rtlMode: true });
      s11.addText('أسئلتكم وتوصياتكم', { x: 0.7, y: 3.0, w: 8.6, h: 0.6, fontSize: 16, color: 'C9C0AE', align: 'center', fontFace: FONT, rtlMode: true });
      s11.addText(d.names.join(' · '), { x: 0.7, y: 3.7, w: 8.6, h: 0.5, fontSize: 13, color: '8F8878', align: 'center', fontFace: FONT, rtlMode: true });

      var fname = 'عرض ' + shortTitle(plan.title || state.topic) + '.pptx';
      await pptx.writeFile({ fileName: fname });
      toast('العرض نزل — ' + arNum(pptx.slides.length) + ' شريحة.');
    } catch (e) {
      toast('مقدرتش أعمل العرض — اتأكد من النت (مكتبة العرض بتتحمّل أول مرة) وجرّب تاني.', true);
    } finally {
      if (el.btnSlides) el.btnSlides.disabled = false;
    }
  }

  if (el.btnSlides) el.btnSlides.addEventListener('click', exportSlides);

  /* ------------------------------------ 8د. رابط المشاركة (Hash) */
  var SHARE_MAX = 9000;

  function sharePayload(full, anon) {
    var plan = state.plan || {};
    var cover = coverData();
    var form = state.follow || {};
    var meta = readMeta();
    var base = {
      v: 1,
      t: plan.title || state.topic,
      m: { system: meta.system, systemLabel: meta.systemLabel, track: meta.track, trackLabel: meta.trackLabel, subject: plan.subjectKey || meta.subject, grade: plan.grade || meta.grade, pages: plan.pages || meta.pages },
      s: anon ? '' : (form.school || cover.school || ''),
      e: anon ? '' : (form.edu || cover.edu || ''),
      sp: anon ? '' : (form.supervisor || cover.supervisor || ''),
      sd: form.start || '',
      dd: form.due || '',
      gr: anon ? '' : (form.group || ''),
      an: anon ? 1 : 0,
      n: anon ? [] : (form.students || []).map(function (st) { return (st.name || '').trim(); }).filter(Boolean),
      mq: plan.mainQuestion || '',
      sub: (plan.researches || []).map(function (r) { return { t: r.title, q: r.question || '' }; }),
      tl: (form.stages || []).map(function (sg) { return { n: sg.name, k: sg.tasks || '', a: sg.start || '', b: sg.due || '', st: sg.state || '' }; }),
      src: ((state.sources && state.sources.items) || []).slice(0, 6).map(function (x) {
        return { t: x.title, u: x.url, s: x.site || x.domain || '', y: x.year || '' };
      })
    };
    if (!full) { base.b = 1; return base; }
    base.full = {
      scope: plan.scopeNote || '',
      ab: plan.abstract || '',
      intro: plan.introduction || [],
      prob: plan.problem || '',
      imp: plan.importance || [],
      qs: plan.questions || [],
      obj: plan.objectives || [],
      hyp: plan.hypotheses || [],
      res: plan.researches || [],
      meth: plan.methodology || {},
      r2: plan.results || [],
      mat: plan.resultsMatrix || [],
      disc: plan.discussion || [],
      conc: plan.conclusion || [],
      rec: plan.recommendations || [],
      refl: plan.reflection || {},
      f: {
        reasons: form.reasons || [],
        outcomes: form.outcomes || [],
        students: (form.students || []).map(function (st, si) {
          return {
            name: anon ? '' : st.name,
            role: st.role,
            group: st.group,
            subQ: st.subQ,
            tools: st.tools || [],
            idx: si
          };
        }),
        aiRows: form.aiRows || [],
        reviewNotes: form.reviewNotes || '',
        reviewFixes: form.reviewFixes || ''
      }
    };
    return base;
  }

  function shareUrl(payload) {
    var packed = window.LZString.compressToEncodedURIComponent(JSON.stringify(payload));
    return location.origin + location.pathname + '#plan=' + packed;
  }

  function shareConfirm(show) {
    if (el.shareConfirm) el.shareConfirm.hidden = !show;
  }

  async function copyShareLink(anon) {
    if (!state.plan) return;
    shareConfirm(false);
    if (el.btnShare) el.btnShare.disabled = true;
    try {
      await loadScript(CDN.lz);
      if (!window.LZString) throw new Error('lz');
      var full = shareUrl(sharePayload(true, anon));
      var url = full, summary = false;
      if (full.length > SHARE_MAX) {
        url = shareUrl(sharePayload(false, anon));
        summary = true;
      }
      var ok = false;
      try {
        await navigator.clipboard.writeText(url);
        ok = true;
      } catch (e) {
        var ta = document.createElement('textarea');
        ta.value = url;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        try { ok = document.execCommand('copy'); } catch (e2) { ok = false; }
        ta.remove();
      }
      if (!ok) {
        window.prompt('انسخ الرابط ده:', url);
        return;
      }
      var anonNote = anon ? ' (من غير أسماء الطلبة والمدرسة والإدارة)' : '';
      toast(summary
        ? 'الرابط اتنسخ — بس دي نسخة ملخصة (العنوان والسؤال والأسئلة الفرعية والمراحل والمصادر) لأن الخطة الكاملة أطول من إنها تتحط في رابط.' + anonNote
        : 'الرابط اتنسخ' + anonNote + '. أي حد معاه الرابط يقدر يقرأ الخطة والاستمارة ويبعته لغيره — قراءة بس، ومن غير مفتاح.');
    } catch (e) {
      toast('مقدرتش أعمل رابط المشاركة — اتأكد من النت وجرّب تاني.', true);
    } finally {
      if (el.btnShare) el.btnShare.disabled = false;
    }
  }
  if (el.btnShare) el.btnShare.addEventListener('click', function () {
    if (!state.plan) return;
    if (el.shareConfirm) { el.shareConfirm.hidden = false; el.shareConfirm.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
    else copyShareLink(false);
  });
  if (el.btnWord) el.btnWord.addEventListener('click', function () { exportWord('plan'); });
  if (el.btnWordResearch) el.btnWordResearch.addEventListener('click', function () { exportWord('research'); });

  /* قوايم صيغ التنزيل: Word / PDF / PNG */
  function closeDlMenus(except) {
    [['menuPlan', 'btnPlanMore'], ['menuResearch', 'btnResearchMore']].forEach(function (p) {
      var m = $(p[0]), b = $(p[1]);
      if (!m || m === except) return;
      m.hidden = true;
      if (b) b.setAttribute('aria-expanded', 'false');
    });
  }
  function wireDlMenu(menuId, caretId, kind) {
    var menu = $(menuId), caret = $(caretId);
    if (!menu || !caret) return;
    caret.addEventListener('click', function (e) {
      e.stopPropagation();
      var willOpen = menu.hidden;
      closeDlMenus(menu);
      menu.hidden = !willOpen;
      caret.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
      if (willOpen) {
        menu.classList.remove('is-up');
        var box = menu.getBoundingClientRect();
        if (box.bottom > window.innerHeight - 10) menu.classList.add('is-up');
      }
    });
    menu.addEventListener('click', function (e) {
      var btn = e.target && e.target.closest ? e.target.closest('[data-fmt]') : null;
      if (!btn) return;
      var fmt = btn.getAttribute('data-fmt');
      menu.hidden = true;
      caret.setAttribute('aria-expanded', 'false');
      if (fmt === 'docx') exportWord(kind);
      else exportSheet(kind, fmt);
    });
    menu.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { menu.hidden = true; caret.focus(); }
    });
  }
  wireDlMenu('menuPlan', 'btnPlanMore', 'plan');
  wireDlMenu('menuResearch', 'btnResearchMore', 'research');
  document.addEventListener('click', function () { closeDlMenus(null); });
  if (el.btnShareNames) el.btnShareNames.addEventListener('click', function () { copyShareLink(false); });
  if (el.btnShareAnon) el.btnShareAnon.addEventListener('click', function () { copyShareLink(true); });
  if (el.btnShareCancel) el.btnShareCancel.addEventListener('click', function () { shareConfirm(false); });

  function readShareHash() {
    var m = /#plan=([^&]+)/.exec(location.hash || '');
    if (!m) return null;
    try {
      if (!window.LZString) return { error: true };
      var json = window.LZString.decompressFromEncodedURIComponent(m[1]);
      if (!json) return { error: true };
      return JSON.parse(json);
    } catch (e) { return { error: true }; }
  }

  function planFromShare(data) {
    var built;
    if (data.full) {
      built = normalizePlan({
        title: data.t,
        mainQuestion: data.mq,
        scopeNote: data.full.scope,
        abstract: data.full.ab,
        introduction: data.full.intro,
        problem: data.full.prob,
        importance: data.full.imp,
        questions: data.full.qs,
        objectives: data.full.obj,
        hypotheses: data.full.hyp,
        researches: data.full.res,
        methodology: data.full.meth,
        results: data.full.r2,
        resultsMatrix: data.full.mat,
        discussion: data.full.disc,
        conclusion: data.full.conc,
        recommendations: data.full.rec,
        reflection: data.full.refl
      });
    } else {
      built = normalizePlan({
        title: data.t,
        mainQuestion: data.mq,
        introduction: [],
        researches: (data.sub || []).map(function (x) { return { title: x.t, question: x.q, points: [] }; }),
        conclusion: []
      });
    }
    var m = data.m || {};
    built.subjectKey = m.subject || 'general';
    built.grade = m.grade || '';
    built.pages = m.pages || '';
    if (m.track && TRACKS[m.track] && el.track) el.track.value = m.track;
    if (m.system && SYSTEMS[m.system]) el.system.value = m.system;
    return built;
  }

  function formFromShare(data) {
    var st = (data.full && data.full.f) || {};
    var students = (data.sub || []).map(function (x, i) {
      var fs = (st.students || [])[i] || {};
      return {
        name: (data.n || [])[i] || fs.name || '',
        role: fs.role || (i === 0 ? 'قائد الفريق' : 'عضو فريق'),
        group: fs.group || '',
        mainQ: data.mq,
        subQ: fs.subQ || x.q || '',
        tools: fs.tools || [],
        why: fs.why || '',
        sample: fs.sample || '',
        sources: fs.sources || '',
        challenges: fs.challenges || ''
      };
    });
    return {
      title: data.t,
      subject: subjectLabel((data.m && data.m.subject) || 'general'),
      supervisor: data.sp || '',
      teamCount: String((data.n || []).length || 1),
      school: data.s || '',
      edu: data.e || '',
      start: data.sd || '',
      due: data.dd || '',
      group: data.gr || '',
      mainQ: data.mq || '',
      reasons: pad5(st.reasons || []),
      outcomes: pad5(st.outcomes || []),
      students: students,
      stages: (data.tl || []).map(function (x) { return { name: x.n, tasks: x.k || '', start: x.a, due: x.b, state: x.st }; }),
      stageTasks: (data.tl || []).map(function (x) { return x.k || ''; }),
      aiRows: (st.aiRows && st.aiRows.length) ? st.aiRows : defaultAiRows(),
      reviewNotes: st.reviewNotes || '',
      reviewFixes: st.reviewFixes || ''
    };
  }

  async function startShareView(data) {
    state.readOnly = true;
    document.body.classList.add('share-mode');
    if (el.shareBanner) {
      el.shareBanner.hidden = false;
      if (el.shareBannerNote && data.b) {
        el.shareBannerNote.textContent = 'دي نسخة ملخصة من الخطة (العنوان والسؤال والأسئلة الفرعية والمراحل والمصادر) — النسخة الكاملة أطول من إنها تتحط في رابط.';
      }
      if (el.shareBannerNote && data.an) {
        el.shareBannerNote.textContent = 'نسخة من غير أسماء الطلبة والمدرسة والإدارة. الخطة والاستمارة للقراءة بس، وأي حد معاه الرابط يقدر يبعته لغيره.';
      }
    }
    var plan = planFromShare(data);
    state.plan = plan;
    state.topic = data.t || '';
    state.demo = false;
    state.sources = { status: 'ok', provider: 'share', items: (data.src || []).map(function (x) {
      return { title: x.t, url: x.u, site: x.s, domain: x.s, year: x.y };
    }), note: 'المصادر دي محفوظة مع الخطة وقت المشاركة.' };
    state.sharedForm = formFromShare(data);
    setTitle(plan.title);
    setMeta(plan, 'نسخة مشاركة');
    await paint(plan, { sources: state.sources, instant: true });
    setMeta(plan, 'نسخة مشاركة');
    if (el.tabForm) el.tabForm.hidden = false;
    if (state.sharedForm) renderFollow(false);
    lockFormFields();
  }

  function lockFormFields() {
    if (!el.formPanel) return;
    el.formPanel.querySelectorAll('input, textarea, select').forEach(function (f) { f.readOnly = true; f.disabled = false; f.setAttribute('tabindex', '-1'); });
    el.formPanel.querySelectorAll('.f-chip').forEach(function (c) { c.disabled = true; });
    if (el.btnFormReset) el.btnFormReset.hidden = true;
  }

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

  /* ============ مسودات خطة الطالب (الحقول الأربعة) ============
     مبررات الأدوات والعينة والمصادر الأولية والتحديات بتتكتب لكل طالب
     حسب أداته وسؤاله الفرعي، مش سطر واحد متكرر للخمسة. كلها قابلة للتعديل،
     ولو الطالب غيّر أداته والمسودة لسه ما اتعدلتش بتتغير معاها. */
  var TOOL_DRAFTS = {
    survey: [
      {
        why: 'الاستبيان مناسب للسؤال الفرعي «{q}» لأنه محتاج إجابات من عدد كبير في وقت قصير، مش رأي شخص واحد.',
        sample: 'عينة بشرية من طلاب ومعلمي المدرسة تُختار من الصفوف المتاحة، والعدد النهائي يتحدد بعد التجربة الأولية للاستبيان.',
        sources: 'إجابات الاستبيان نفسها + أسئلة مبنية على «{t}».',
        challenges: 'أخطر ما في «{t}» هو جدية الإجابات وحجم العينة. الحل: أسئلة قصيرة، وتجربة أولية على مجموعة صغيرة، وتفريغ النتائج أولًا بأول.'
      },
      {
        why: 'الاستبيان يحوّل «{q}» إلى عبارات محددة تُقاس، فالنتيجة تبقى أرقامًا قابلة للمقارنة.',
        sample: 'عينة بشرية من داخل المدرسة تغطي الفئات المرتبطة بالسؤال، وتُوزّع الاستمارة خلال فترة تنفيذ المشروع.',
        sources: 'نتائج الاستبيان + دراسات منشورة عن «{t}» لمقارنة الإجابات بها.',
        challenges: 'تحيّز الإجابات عند التوزيع على الزملاء في «{t}». الحل: توزيع مجهول الهوية، وتجربة أولية قبل التوزيع.'
      }
    ],
    data: [
      {
        why: 'تحليل البيانات يناسب «{q}» لأنه محتاج أرقامًا ومؤشرات، مش وصفًا عامًا.',
        sample: 'أرقام وإحصاءات منشورة تغطي الفترة {y}، من تقارير رسمية وقواعد بيانات مفتوحة.',
        sources: 'تقارير رسمية وقواعد بيانات مفتوحة عن «{t}» خلال {y}.',
        challenges: 'دقة الأرقام واختلاف سنة النشر في «{t}». الحل: مصدر رسمي واحد لكل مؤشر، وذكر سنة كل رقم.'
      },
      {
        why: 'السؤال «{q}» إجابته رقم مقارن، فتحليل البيانات هو الأداة المباشرة له.',
        sample: 'سلسلة زمنية من الأرقام المنشورة عن الفترة {y}، مع جدول مستقل لكل مؤشر.',
        sources: 'جداول الإحصاءات المنشورة + تقارير عن «{t}» خلال {y}.',
        challenges: 'تعارض الأرقام بين المصادر في «{t}». الحل: تثبيت مصدر أساسي، وذكر المصدر البديل عند الاختلاف.'
      }
    ],
    docs: [
      {
        why: 'تحليل الوثائق يناسب «{q}» لأنه يسأل عن مضمون نصوص ومقارنتها، لا عن رأي أشخاص.',
        sample: 'نصوص ووثائق منشورة عن «{t}» تغطي الفترة {y}.',
        sources: 'تقارير ومقالات منشورة عن «{t}»، مع رابط لكل وثيقة.',
        challenges: 'اختلاف مستوى الوثائق والترجمة والنقل الحرفي في «{t}». الحل: النص الأصلي، وتوثيق كل اقتباس بعلامات تنصيص.'
      },
      {
        why: 'الوثائق المنشورة أقرب دليل مباشر على «{q}»، وتسمح بالمقارنة بين أكثر من مصدر.',
        sample: 'مجموعة وثائق ومقالات عن «{t}» خلال {y}، مختارة بحسب قربها من السؤال.',
        sources: 'أرشيف المقالات والتقارير المنشورة عن «{t}» خلال {y}.',
        challenges: 'الاعتماد على ملخصات بدل النص الكامل في «{t}». الحل: الرجوع للأصل عند كل رقم أو اقتباس.'
      }
    ],
    interview: [
      {
        why: 'المقابلة تعطي إجابة مباشرة على «{q}» من شخص داخل الموضوع، وتكشف ما لا تكتبه المصادر.',
        sample: 'عدد محدود من المقابلات مع معلمين أو مختصين مرتبطين بـ«{t}» خلال فترة المشروع.',
        sources: 'نصوص المقابلات + مصادر منشورة عن «{t}» للتحقق من كلام المشاركين.',
        challenges: 'تأثر إجابات المشاركين بصيغة السؤال في «{t}». الحل: أسئلة مفتوحة، وبنفس الترتيب لكل مشارك.'
      }
    ],
    observation: [
      {
        why: 'الملاحظة تسجل ما يحدث فعلًا في «{q}» بدل الاعتماد على وصف الآخرين.',
        sample: 'ملاحظة ميدانية في المكان المرتبط بـ«{t}» على أكثر من جلسة خلال فترة المشروع.',
        sources: 'سجل الملاحظات اليومي + مصادر منشورة عن «{t}» لمقارنة ما لوحظ.',
        challenges: 'تأثير وجود الملاحظ على السلوك في «{t}». الحل: أكثر من جلسة، وتسجيل الوصف منفصلًا عن التفسير.'
      }
    ],
    lab: [
      {
        why: 'التجربة تعطي نتيجة مقاسة على «{q}» يمكن تكرارها والتحقق منها.',
        sample: 'عدد من التجارب المتكررة على المتغيرات المرتبطة بـ«{t}» خلال فترة المشروع.',
        sources: 'نتائج التجارب المسجلة + مصادر منشورة عن «{t}».',
        challenges: 'تغير الظروف بين تجربة وأخرى في «{t}». الحل: تثبيت المتغيرات، وتكرار كل تجربة أكثر من مرة.'
      }
    ],
    sim: [
      {
        why: 'المحاكاة تسمح باختبار «{q}» في ظروف متغيرة من غير تكلفة أو خطر.',
        sample: 'عدد من جلسات المحاكاة على السيناريوهات المرتبطة بـ«{t}» خلال فترة المشروع.',
        sources: 'مخرجات المحاكاة المسجلة + مصادر منشورة عن «{t}».',
        challenges: 'اختلاف نتائج المحاكاة عن الواقع في «{t}». الحل: مقارنة كل نتيجة بمصدر واقعي، وتكرار السيناريو أكثر من مرة.'
      }
    ]
  };

  function draftGuideKey(tools, plan) {
    var list = (tools && tools.length) ? tools : ((plan && plan.methodology && plan.methodology.tools) || []);
    var t = list.join(' · ');
    if (!t) return 'docs';
    if (/استبيان/.test(t)) return 'survey';
    if (/مقابل/.test(t)) return 'interview';
    if (/ملاحظ/.test(t)) return 'observation';
    if (/معمل|تجرب/.test(t)) return 'lab';
    if (/محاكاة/.test(t)) return 'sim';
    if (/بيانات|إحصا|أرقام/.test(t)) return 'data';
    return 'docs';
  }

  function studentDraft(plan, st, i) {
    plan = plan || {};
    st = st || {};
    var key = draftGuideKey(st.tools, plan);
    var variants = TOOL_DRAFTS[key] || TOOL_DRAFTS.docs;
    var v = variants[Math.abs(i) % variants.length];
    var r = (plan.researches || [])[i] || {};
    var q = st.subQ || r.question || '';
    var t = r.title || plan.title || '';
    var y = r.years || '';
    function fill(x) {
      return String(x || '')
        .replace(/\{q\}/g, q)
        .replace(/\{t\}/g, t)
        .replace(/\{y\}/g, y || 'فترة تنفيذ المشروع');
    }
    return { why: fill(v.why), sample: fill(v.sample), sources: fill(v.sources), challenges: fill(v.challenges) };
  }

  function defaultFollow() {
    var plan = state.plan || {};
    var cover = coverData();
    var names = [cover.student, cover.student2, cover.student3, cover.student4, cover.student5]
      .map(function (n) { return (n || '').trim(); }).filter(function (n) { return !!n; });
    /* مفيش تواريخ افتراضية: بداية المشروع والتسليم والمراحل بتسيب فاضية لحد ما المستخدم يكتبها. */
    var researches = plan.researches || [];
    /* عدد الأعضاء: الأسماء اللي في الإعدادات، وإلا العدد اللي اتحدد، وإلا خمسة لأن الخطة خمسة أبحاث. */
    var teamN = names.length;
    if (!teamN) {
      var covN = parseInt(cover.count, 10) || 0;
      teamN = covN > 1 ? covN : (researches.length || 5);
    }
    var students = [];
    for (var i = 0; i < 5; i++) {
      var st0 = {
        name: names[i] || '',
        role: i === 0 ? 'قائد الفريق' : 'عضو فريق',
        group: '',
        mainQ: plan.mainQuestion || '',
        subQ: (researches[i] && researches[i].question) || '',
        tools: []
      };
      /* مسودة لكل طالب من سؤاله الفرعي وأداته — بتتعدل من الاستمارة. */
      var draft = studentDraft(plan, st0, i);
      st0.why = draft.why;
      st0.sample = draft.sample;
      st0.sources = draft.sources;
      st0.challenges = draft.challenges;
      st0.auto = draft;
      students.push(st0);
    }
    var stages = STAGES.map(function (name) {
      return { name: name, tasks: '', start: '', due: '', state: STAGE_STATES[0] };
    });
    /* مهام المراحل: اللي في الخريطة الزمنية للخطة، وبتتعدّل في الاستمارة. */
    var stageTasks = STAGES.map(function (name, i) {
      var t = (plan.timeline || [])[i];
      return (t && t.tasks && t.tasks.length) ? t.tasks.join(' · ') : '';
    });
    return {
      title: plan.title || state.topic || '',
      subject: subjectLabel(plan.subjectKey || el.subject.value),
      supervisor: cover.supervisor,
      klass: '',
      teamCount: String(teamN),
      school: cover.school,
      edu: cover.edu || '',
      group: '',
      start: '',
      due: '',
      mainQ: plan.mainQuestion || '',
      reasons: pad5(plan.formReasons),
      outcomes: pad5(plan.formOutcomes),
      students: students,
      stages: stages,
      stageTasks: stageTasks,
      aiRows: defaultAiRows(),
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
    var data = (!force && (state.sharedForm || loadFollow())) || defaultFollow();
    state.follow = data;

    el.fTitle.value = data.title;
    el.fSubject.value = data.subject;
    el.fSupervisor.value = data.supervisor;
    el.fTeamCount.value = data.teamCount;
    el.fSchool.value = data.school;
    el.fEdu.value = data.edu;
    if (el.fClass) el.fClass.value = data.klass || '';
    el.fStart.value = data.start;
    el.fDue.value = data.due;
    el.fMainQ.value = data.mainQ;
    if (el.fGroup) el.fGroup.value = data.group || '';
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
    ['المرحلة', 'المهام والأنشطة', 'موعد البدء', 'موعد التسليم', 'حالة التنفيذ'].forEach(function (t) {
      head.appendChild(mk('span', 'f-stage-head', t));
    });
    el.fTimeline.appendChild(head);
    data.stages.forEach(function (sg, i) {
      var row = mk('div', 'f-stage');
      row.appendChild(mk('span', 'f-stage-name', arNum(i + 1) + '. ' + sg.name));
      var tk = mk('input');
      tk.type = 'text';
      tk.id = 'fStageTasks' + (i + 1);
      tk.className = 'f-stage-tasks';
      tk.maxLength = 200;
      tk.placeholder = 'المهام والأنشطة';
      tk.value = (sg.tasks != null && sg.tasks !== '') ? sg.tasks : ((data.stageTasks || [])[i] || '');
      row.appendChild(tk);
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

  /* أدوات الطالب اتغيرت: المسودة اللي لسه ما اتعدلتش بتتكتب من جديد على الأدوات الجديدة. */
  function refreshStudentDraft(i) {
    var data = state.follow;
    if (!data || !data.students || !data.students[i]) return;
    var st = data.students[i];
    var block = document.querySelectorAll('#fIndividual .f-student')[i];
    if (!block) return;
    var tools = [];
    block.querySelectorAll('.f-chip').forEach(function (c) {
      if (c.getAttribute('aria-pressed') === 'true') tools.push(c.dataset.tool);
    });
    st.tools = tools;
    var draft = studentDraft(state.plan || {}, st, i);
    var prev = st.auto || {};
    var ids = { why: 'fStWhy', sample: 'fStSample', sources: 'fStSources', challenges: 'fStChallenges' };
    Object.keys(ids).forEach(function (k) {
      var f = $(ids[k] + (i + 1));
      if (!f) return;
      var cur = String(f.value || '').trim();
      if (!cur || cur === String(prev[k] || '').trim()) {
        f.value = draft[k];
        st[k] = draft[k];
      }
    });
    st.auto = draft;
  }

  function studentBlock(st, i) {
    var box = mk('div', 'f-student');
    var head = mk('button', 'f-student-head');
    head.type = 'button';
    head.appendChild(mk('b', null, 'الطالب ' + studentNo(i)));
    head.appendChild(mk('span', null, st.name || 'من غير اسم'));
    var chev = mk('i', null, '▾');
    head.appendChild(chev);
    box.appendChild(head);

    var body = mk('div', 'f-student-body');
    body.hidden = i !== 0;

    body.appendChild(fieldRow('fStRole' + (i + 1), st.role || (i === 0 ? 'قائد الفريق' : 'عضو فريق'), 'الدور في الفريق'));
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
      refreshStudentDraft(i);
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
    data.klass = el.fClass ? el.fClass.value.trim() : (data.klass || '');
    data.start = el.fStart.value;
    data.due = el.fDue.value;
    data.mainQ = el.fMainQ.value.trim();
    data.group = el.fGroup ? el.fGroup.value.trim() : (data.group || '');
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
        role: val('fStRole' + n) || st.role || (i === 0 ? 'قائد الفريق' : 'عضو فريق'),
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
        tasks: val('fStageTasks' + n),
        start: val('fStageStart' + n),
        due: val('fStageDue' + n),
        state: val('fStageState' + n) || STAGE_STATES[0]
      };
    });
    data.stageTasks = data.stages.map(function (sg) { return sg.tasks || ''; });

    state.follow = data;
    return data;
  }

  function refreshTeamTable() {
    var host = document.getElementById('teamTable');
    if (!host || !state.plan) return;
    var rows = teamRows();
    var tbody = host.querySelector('tbody');
    if (!tbody || !rows.length) return;
    tbody.innerHTML = '';
    rows.forEach(function (r) {
      var tr = document.createElement('tr');
      r.forEach(function (c) { tr.appendChild(mk('td', null, c)); });
      tbody.appendChild(tr);
    });
  }

  /* ورقة الاستمارة بتتري من بيانات الاستمارة، فأي تعديل فيها لازم يبان عليها فورًا. */
  function refreshOfficialSheet() {
    if (!state.plan || state.readOnly || !el.researchBody || !officialMode()) return;
    try {
      var nodes = officialFormNodes(state.plan);
      el.researchBody.innerHTML = '';
      nodes.forEach(function (n) { el.researchBody.appendChild(n); n.classList.add('on'); });
    } catch (e) {
      if (window.console) console.warn('mihbara official', e);
    }
  }

  var followTimer = null;
  function scheduleFollowSave() {
    if (followTimer) clearTimeout(followTimer);
    followTimer = setTimeout(function () {
      if (!state.plan || state.readOnly) return;
      saveFollow(readFollow());
      refreshTeamTable();
      refreshOfficialSheet();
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
  applyAiFormClass();
  restoreForm();
  syncSystemFields();
  syncTrackField(true);
  bindEmptyState();
  renderPlansCount();
  prepareSources();

  if (/#plan=/.test(location.hash || '')) {
    /* رابط مشاركة: قراءة بس، من غير أي مفتاح ومن غير أي مكالمة للـAPI */
    loadScript(CDN.lz).then(function () {
      var data = readShareHash();
      if (!data || data.error) { toast('رابط المشاركة ناقص أو تالف — اتأكد إنه اتنسخ كامل.', true); return; }
      startShareView(data);
    }).catch(function () {
      toast('محتاج نت أول مرة عشان نفتح رابط المشاركة.', true);
    });
  } else {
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
  }
})();
