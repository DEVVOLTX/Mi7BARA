/* ==========================================================================
   مِحبرة — app.js
   --------------------------------------------------------------------------
   1. التخزين (المفاتيح في localStorage)
   2. الـ API بتاع Gemini
   3. بناء الـ prompt والـ schema
   4. الرسم على الورقة (خطوة بخطوة)
   5. الأحداث والإعدادات
   ========================================================================== */
(function () {
  'use strict';

  /* --------------------------------------------------------- 0. ثوابت */
  var LS_KEY = 'mihbara.geminiKey';
  var LS_TAVILY = 'mihbara.tavilyKey';
  var LS_MODEL = 'mihbara.model';
  var DEFAULT_MODEL = 'gemini-4-hydrogen';
  var API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models/';

  var $ = function (id) { return document.getElementById(id); };

  var el = {
    topic: $('topic'),
    charCount: $('charCount'),
    form: $('planForm'),
    buildBtn: $('buildBtn'),
    subject: $('subject'),
    grade: $('grade'),
    pages: $('pages'),
    lang: $('lang'),
    steps: $('steps'),
    sheet: $('sheet'),
    sheetTitle: $('sheetTitle'),
    sheetMeta: $('sheetMeta'),
    sheetBody: $('sheetBody'),
    sheetTools: $('sheetTools'),
    emptyState: $('emptyState'),
    btnDemo: $('btnDemo'),
    btnPrint: $('btnPrint'),
    btnAgain: $('btnAgain'),
    btnReset: $('btnReset'),
    btnSettings: $('btnSettings'),
    keyDot: $('keyDot'),
    modal: $('settingsModal'),
    geminiKey: $('geminiKey'),
    tavilyKey: $('tavilyKey'),
    model: $('model'),
    btnSaveSettings: $('btnSaveSettings'),
    btnCloseSettings: $('btnCloseSettings'),
    btnClearGemini: $('btnClearGemini'),
    btnClearTavily: $('btnClearTavily'),
    saveState: $('saveState'),
    toast: $('toast')
  };

  var state = { busy: false, plan: null, topic: '', demo: false };

  /* ------------------------------------------------------- 1. التخزين */
  var store = {
    get: function (k, d) { try { var v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
    del: function (k) { try { localStorage.removeItem(k); } catch (e) {} }
  };

  function geminiKey() { return (store.get(LS_KEY, '') || '').trim(); }
  function tavilyKey() { return (store.get(LS_TAVILY, '') || '').trim(); }
  function modelId() { return store.get(LS_MODEL, '') || DEFAULT_MODEL; }

  function syncKeyDot() {
    if (el.keyDot) el.keyDot.hidden = !geminiKey();
  }

  /* ------------------------------------------------------ 2. Gemini API */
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
      var schemaErr = new AppError('مشكلة في شكل الطلب. جرّب تاني.', msg);
      schemaErr.schemaIssue = true;
      return schemaErr;
    }
    if (status === 400 && /SAFETY|blocked/i.test(msg)) {
      return new AppError('الموضوع اترفض من فلتر المحتوى عند جوجل. جرّب صياغة تانية.', msg);
    }
    if (status === 403) {
      return new AppError('المفتاح مش عنده صلاحية على الموديل ده. جرّب موديل تاني من الإعدادات.', msg);
    }
    if (status === 404) {
      return new AppError('الموديل مش متاح للمفتاح ده. اختار موديل تاني من الإعدادات.', msg);
    }
    if (status === 429) {
      return new AppError('خلصت الحصة المجانية دلوقتي. استنى دقيقة وجرّب تاني، أو جرّب الموديل الأسرع من الإعدادات.', msg);
    }
    if (status >= 500) {
      return new AppError('خدمة جوجل مشغولة دلوقتي. جرّب تاني بعد لحظة.', msg);
    }
    if (status === 400) {
      return new AppError('جوجل رفضت الطلب. جرّب تصيغ الموضوع بشكل تاني.', msg);
    }
    return new AppError('حصل خطأ غير متوقع (' + status + '). جرّب تاني.', msg);
  }

  function postGemini(body, model) {
    var url = API_BASE + encodeURIComponent(model) + ':generateContent';
    var key = geminiKey();
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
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
    if (cand.finishReason === 'MAX_TOKENS') {
      throw new AppError('الرد اتقطع قبل ما يخلص. جرّب موضوع أقصر أو موديل أسرع.');
    }
    if (cand.finishReason === 'SAFETY') {
      throw new AppError('الموضوع اترفض من فلتر المحتوى عند جوجل. جرّب صياغة تانية.');
    }
    var parts = (cand.content && cand.content.parts) || [];
    var text = parts.filter(function (p) { return p && typeof p.text === 'string' && !p.thought; })
      .map(function (p) { return p.text; }).join('');
    if (!text) throw new AppError('مفيش نص في رد جوجل. جرّب تاني.');

    var cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '');
    var first = cleaned.indexOf('{');
    var last = cleaned.lastIndexOf('}');
    if (first > 0 || last < cleaned.length - 1) cleaned = cleaned.slice(first, last + 1);
    try {
      return JSON.parse(cleaned);
    } catch (e) {
      throw new AppError('الرد مش JSON سليم. جرّب تاني.');
    }
  }

  /* ------------------------------------------- 3. الـ schema والـ prompt */
  var SCHEMA = {
    type: 'object',
    properties: {
      title: { type: 'string', description: 'عنوان البحث بصيغة أكاديمية قصيرة' },
      mainQuestion: { type: 'string', description: 'سؤال البحث الرئيسي، سؤال واحد قابل للبحث' },
      scopeNote: { type: 'string', description: 'سطر واحد يحدد حدود البحث وما لا يشمله' },
      subQuestions: { type: 'array', items: { type: 'string' }, description: '5 إلى 7 أسئلة فرعية' },
      sections: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            points: { type: 'array', items: { type: 'string' } }
          },
          required: ['title', 'points']
        }
      },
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
      },
      keywords: { type: 'array', items: { type: 'string' }, description: '2 إلى 4 مصطلحات قصيرة للموضوع' },
      searchQueries: { type: 'array', items: { type: 'string' }, description: 'استعلامات بحث قصيرة لمصادر حقيقية' }
    },
    required: ['title', 'mainQuestion', 'subQuestions', 'sections', 'timeline', 'searchQueries']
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

  var SYSTEM_PROMPT = [
    'أنت «مِحبرة»، مساعد بحث أكاديمي. وظيفتك تبني خطة بحث واقعية قابلة للتنفيذ، مش تكتب البحث نفسه.',
    'قواعد:',
    '- اكتب بعربية فصحى واضحة ومباشرة، من غير مقدمات ولا اعتذارات ولا خاتمة.',
    '- السؤال الرئيسي: سؤال واحد محدد قابل للبحث، مش عنوان.',
    '- الأسئلة الفرعية: 5 إلى 7 أسئلة حقيقية بتتفرّع من السؤال الرئيسي، وكل واحد يفتح مسار بحث مختلف.',
    '- هيكل الأقسام: 4 إلى 7 أقسام بترتيب منطقي، وتحت كل قسم 3 إلى 5 نقاط محددة.',
    '- الخريطة الزمنية: 4 إلى 6 مراحل بفترات واقعية (اليوم 1-2، الأسبوع الأول…) ومهام كل مرحلة.',
    '- keywords: من 2 إلى 4 مصطلحات قصيرة (كلمتين لكل واحد بالكتير) بتوصف الموضوع، تصلح كعناوين موسوعية.',
    '- searchQueries: استعلامات بحث قصيرة (2 إلى 5 كلمات) تنفع تتدفع لمحرك بحث أو قاعدة أكاديمية. لو الموضوع عربي اكتب اتنين عربي واتنين إنجليزي.',
    '- متخترعش أرقام ولا إحصاءات ولا أسماء مصادر. الخطة أسئلة وهيكل، مش وقائع.',
    '- كل النصوص من غير Markdown ولا نجوم ولا شرطات في أول السطر.'
  ].join('\n');

  function buildPrompt(topic, meta) {
    var langLine = meta.lang === 'en' ? 'الإنجليزية' : 'العربية';
    var lines = [
      'الموضوع: ' + topic,
      'المادة: ' + (meta.subject || 'غير محددة'),
      'الصف/السنة: ' + (meta.grade || 'غير محدد'),
      'عدد الصفحات المطلوب: ' + meta.pages,
      'لغة البحث: ' + langLine,
      '',
      'ابني خطة بحث بالحقول المطلوبة. لو عدد الصفحات كبير، وسّع الهيكل والأسئلة شوية.'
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
      subQuestions: strs(p.subQuestions),
      sections: arr(p.sections).map(function (s) {
        return { title: String((s && s.title) || '').trim(), points: strs(s && s.points) };
      }).filter(function (s) { return s.title; }),
      timeline: arr(p.timeline).map(function (t) {
        return { period: String((t && t.period) || '').trim(), tasks: strs(t && t.tasks) };
      }).filter(function (t) { return t.period || t.tasks.length; }),
      keywords: strs(p.keywords),
      searchQueries: strs(p.searchQueries)
    };
  }

  function requestPlan(topic, meta) {
    var payload = {
      systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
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
        plain.contents[0].parts[0].text += '\n\nرجّع JSON بس بالحقول دي: title, mainQuestion, scopeNote, subQuestions, sections[{title, points}], timeline[{period, tasks}], keywords, searchQueries.';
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

  /* ------------------------------------------------------- 4. الرسم */
  function reduceMotion() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  function wait(ms) {
    return new Promise(function (r) { setTimeout(r, reduceMotion() ? 0 : ms); });
  }

  function mk(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function clearBody() {
    el.sheetBody.innerHTML = '';
  }

  function setTitle(text, opts) {
    el.sheetTitle.innerHTML = '';
    if (!text) {
      el.sheetTitle.appendChild(mk('span', 'title-ph', 'موضوع البحث'));
      return;
    }
    el.sheetTitle.appendChild(document.createTextNode(text));
    if (opts && opts.caret) el.sheetTitle.appendChild(mk('span', 'caret'));
  }

  function setMeta(plan) {
    el.sheetMeta.innerHTML = '';
    var bits = [];
    if (plan && plan.subject) bits.push(plan.subject);
    if (plan && plan.grade) bits.push(plan.grade);
    if (plan && plan.pages) bits.push(plan.pages + ' صفحات');
    bits.push(new Date().toLocaleDateString('ar-EG', { day: 'numeric', month: 'long', year: 'numeric' }));
    bits.forEach(function (b) { el.sheetMeta.appendChild(mk('span', null, b)); });
    if (plan && plan.demo) {
      var tag = mk('span', null, 'مثال للعرض');
      tag.style.color = 'var(--red)';
      el.sheetMeta.appendChild(tag);
    }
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

  function subsNode(plan) {
    var ol = mk('ol', 'subs');
    plan.subQuestions.forEach(function (q) { ol.appendChild(mk('li', null, q)); });
    return ol;
  }

  function structNode(plan) {
    var box = mk('div', 'struct');
    plan.sections.forEach(function (s, i) {
      var item = mk('div', 'struct-item');
      var h = mk('h4');
      h.appendChild(mk('em', null, pad2(i + 1)));
      h.appendChild(document.createTextNode(s.title));
      item.appendChild(h);
      if (s.points.length) {
        var ul = mk('ul');
        s.points.forEach(function (p) { ul.appendChild(mk('li', null, p)); });
        item.appendChild(ul);
      }
      box.appendChild(item);
    });
    return box;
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
    a.href = item.url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    row.appendChild(a);

    var meta = mk('div', 'src-meta');
    if (item.domain) meta.appendChild(mk('span', 'src-domain', item.domain));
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
    Array.prototype.forEach.call(el.steps.querySelectorAll('li'), function (li) {
      li.classList.remove('active', 'done');
    });
  }
  function setStep(name, cls) {
    var li = el.steps.querySelector('li[data-step="' + name + '"]');
    if (!li) return;
    li.classList.remove('active', 'done');
    if (cls) li.classList.add(cls);
  }

  function on(node) {
    void node.offsetWidth;
    node.classList.add('on');
  }

  function showSkeleton() {
    clearBody();
    var sk = mk('div', 'skeleton');
    for (var i = 0; i < 4; i++) sk.appendChild(mk('i'));
    el.sheetBody.appendChild(sk);
  }

  async function paint(plan) {
    clearBody();
    setTitle(plan.title || state.topic);
    setMeta(plan);
    el.sheetTools.hidden = true;

    var sourcesBox = mk('div');
    sourcesBox.appendChild(srcStateNode('busy', 'بيدوّر على مصادر حقيقية…'));

    var secQ = sectionNode(1, 'السؤال الرئيسي', mainQuestionNode(plan));
    var secS = sectionNode(2, 'الأسئلة الفرعية', subsNode(plan), plan.subQuestions.length + ' أسئلة');
    var secT = sectionNode(3, 'هيكل الأقسام', structNode(plan), plan.sections.length + ' أقسام');
    var secSrc = sectionNode(4, 'المصادر', sourcesBox);
    var secTime = sectionNode(5, 'الخريطة الزمنية', timelineNode(plan), plan.timeline.length + ' مراحل');

    [secQ, secS, secT, secSrc, secTime].forEach(function (s) { el.sheetBody.appendChild(s); });

    setStep('read', 'done');
    setStep('question', 'active');
    await wait(160);
    on(secQ);
    setStep('question', 'done');
    setStep('subs', 'active');

    await wait(420);
    on(secS);
    setStep('subs', 'done');
    setStep('struct', 'active');

    await wait(460);
    on(secT);
    setStep('struct', 'done');
    setStep('sources', 'active');

    on(secSrc);

    var sourcesPromise = window.MihbaraSources
      ? window.MihbaraSources.getSources(state.topic, plan)
      : Promise.resolve({ status: 'error', items: [], note: 'طبقة المصادر مش محمّلة.' });

    var sourcesSettled = sourcesPromise.then(function (res) {
      renderSources(sourcesBox, res);
      setStep('sources', 'done');
      return res;
    }).catch(function () {
      renderSources(sourcesBox, { status: 'error', note: 'حصلت مشكلة وأنا بجيب المصادر. الخطة زي ما هي.' });
      setStep('sources', 'done');
      return null;
    });

    await wait(520);
    on(secTime);
    setStep('time', 'done');

    await sourcesSettled;
    el.sheetTools.hidden = false;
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

  /* ------------------------------------------------------ 5. الأحداث */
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

  function readMeta() {
    return {
      subject: el.subject.value.trim(),
      grade: el.grade.value.trim(),
      pages: el.pages.value,
      lang: el.lang.value
    };
  }

  function prepareSources() {
    if (window.MihbaraSources) {
      window.MihbaraSources.configure({ tavilyKey: tavilyKey(), lang: el.lang.value });
    }
  }

  async function runPlan(topic, meta, demoPlan) {
    if (state.busy) return;
    state.topic = topic;
    state.demo = !!demoPlan;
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
      state.plan = plan;
      plan.demo = !!demoPlan;
      plan.subject = meta.subject;
      plan.grade = meta.grade;
      plan.pages = meta.pages;
      await paint(plan);
    } catch (err) {
      var msg = err && err.userMessage ? err.userMessage : 'حصل خطأ غير متوقع. جرّب تاني.';
      showError(msg);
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
    if (!topic) {
      el.topic.focus();
      toast('اكتب موضوع البحث الأول.', true);
      return;
    }
    if (!geminiKey()) {
      openSettings();
      toast('محتاج مفتاح Gemini الأول — من الإعدادات.', true);
      return;
    }
    runPlan(topic, readMeta());
  });

  var typeTimer = null;
  el.topic.addEventListener('input', function () {
    var v = el.topic.value;
    el.charCount.textContent = v.length + ' / 300';
    if (state.busy) return;
    // لو فيه خطة معروضة، الكتابة مش بتمسحها — لازم «خطة تانية» الأول
    if (state.plan) return;
    clearTimeout(typeTimer);
    typeTimer = setTimeout(function () {
      var t = v.trim();
      if (state.busy) return;
      if (!t) { setTitle(''); return; }
      setTitle(t.length > 90 ? t.slice(0, 90) + '…' : t, { caret: true });
      if (el.emptyState && el.emptyState.parentNode) el.emptyState.parentNode.removeChild(el.emptyState);
      if (!el.sheetBody.querySelector('.skeleton')) showSkeleton();
    }, 180);
  });

  el.topic.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      el.form.dispatchEvent(new Event('submit', { cancelable: true }));
    }
  });

  el.btnReset.addEventListener('click', function () {
    if (state.busy) return;
    state.plan = null;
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
    el.topic.focus();
    el.topic.select();
    window.scrollTo({ top: 0, behavior: reduceMotion() ? 'auto' : 'smooth' });
  });

  el.btnPrint.addEventListener('click', function () { window.print(); });

  function buildEmptyState() {
    var box = mk('div', 'empty');
    box.id = 'emptyState';
    var nib = mk('div', 'empty-nib');
    nib.innerHTML = '<svg viewBox="0 0 64 64" fill="none"><path d="M32 6c7 8.4 11.5 14.6 11.5 20a11.5 11.5 0 1 1-23 0C20.5 20.6 25 14.4 32 6Z" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/><path d="M32 30v18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path d="M25 52h14" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';
    box.appendChild(nib);
    box.appendChild(mk('p', 'empty-line', 'الورقة لسه فاضية.'));
    box.appendChild(mk('p', 'empty-hint', 'اكتب موضوعك في اللوحة، وهتبدأ تتكتب هنا سطر بسطر: السؤال، الأسئلة الفرعية، الهيكل، المصادر، والخريطة الزمنية.'));
    var b = mk('button', 'link-btn', 'شوف مثال جاهز');
    b.type = 'button';
    b.id = 'btnDemo';
    box.appendChild(b);

    var ghosts = mk('div', 'ghost-list');
    ghosts.setAttribute('aria-hidden', 'true');
    ['السؤال الرئيسي', 'الأسئلة الفرعية', 'هيكل الأقسام', 'المصادر', 'الخريطة الزمنية'].forEach(function (label, i) {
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
    el.btnDemo.addEventListener('click', function () {
      el.topic.value = DEMO_PLAN.topic;
      el.charCount.textContent = el.topic.value.length + ' / 300';
      el.subject.value = DEMO_PLAN.subject;
      el.grade.value = DEMO_PLAN.grade;
      el.pages.value = DEMO_PLAN.pages;
      el.lang.value = 'ar';
      runPlan(DEMO_PLAN.topic, { subject: DEMO_PLAN.subject, grade: DEMO_PLAN.grade, pages: DEMO_PLAN.pages, lang: 'ar' }, DEMO_PLAN.plan);
    });
  }
  bindEmptyState();

  /* ------------------------------------------------------- الإعدادات */
  function openSettings() {
    el.geminiKey.value = geminiKey();
    el.tavilyKey.value = tavilyKey();
    el.model.value = modelId();
    el.saveState.textContent = '';
    el.modal.hidden = false;
    setTimeout(function () { el.geminiKey.focus(); }, 60);
  }
  function closeSettings() {
    el.modal.hidden = true;
    el.btnSettings.focus();
  }

  el.btnSettings.addEventListener('click', openSettings);
  el.btnCloseSettings.addEventListener('click', closeSettings);
  el.modal.addEventListener('click', function (e) { if (e.target === el.modal) closeSettings(); });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !el.modal.hidden) closeSettings();
  });

  el.btnSaveSettings.addEventListener('click', function () {
    var g = el.geminiKey.value.trim();
    var t = el.tavilyKey.value.trim();
    if (g) store.set(LS_KEY, g); else store.del(LS_KEY);
    if (t) store.set(LS_TAVILY, t); else store.del(LS_TAVILY);
    store.set(LS_MODEL, el.model.value);
    syncKeyDot();
    prepareSources();
    el.saveState.textContent = 'اتحفظ ✓';
    toast('الإعدادات اتحفظت على الجهاز ده.');
    setTimeout(closeSettings, 620);
  });

  el.btnClearGemini.addEventListener('click', function () {
    el.geminiKey.value = '';
    store.del(LS_KEY);
    syncKeyDot();
    el.saveState.textContent = 'مفتاح Gemini اتمسح';
  });

  el.btnClearTavily.addEventListener('click', function () {
    el.tavilyKey.value = '';
    store.del(LS_TAVILY);
    prepareSources();
    el.saveState.textContent = 'مفتاح Tavily اتمسح';
  });

  /* --------------------------------------------------------- مثال جاهز */
  var DEMO_PLAN = {
    topic: 'أثر الذكاء الاصطناعي على سوق العمل في مصر',
    subject: 'اقتصاد',
    grade: 'الثالث الثانوي',
    pages: '10',
    plan: {
      title: 'أثر الذكاء الاصطناعي على سوق العمل في مصر',
      mainQuestion: 'إزاي بيغيّر الذكاء الاصطناعي شكل الوظائف المطلوبة في السوق المصري، ومين أكتر الفئات اللي هتتأثر؟',
      scopeNote: 'البحث بيركّز على الوظائف المكتبية والخدمية في مصر خلال آخر خمس سنين، ومش بيتناول الجانب العسكري ولا التشريعي.',
      subQuestions: [
        'إيه الوظائف اللي بدأ الذكاء الاصطناعي يستبدل جزء منها فعلاً في السوق المصري؟',
        'إيه المهارات الجديدة اللي بقت الشركات بتطلبها في نفس الوظائف؟',
        'إزاي بيتأثر خريج الجامعة حديثاً مقارنة بالموظف اللي عنده خبرة؟',
        'إيه الفرق بين القطاع الخاص والقطاع الحكومي في سرعة التبني؟',
        'إيه اللي بتعمله الحكومة والجامعات عشان تقلّل الفجوة؟',
        'هل فيه وظائف جديدة ظهرت بسبب الذكاء الاصطناعي نفسه؟'
      ],
      sections: [
        { title: 'مقدمة: ليه الموضوع مهم دلوقتي', points: ['تعريف مختصر للذكاء الاصطناعي التوليدي', 'حجم سوق العمل المصري', 'السؤال اللي البحث هيجاوب عليه'] },
        { title: 'الوظائف الأكتر عرضة للتغيير', points: ['خدمة العملاء والدعم الفني', 'الترجمة والتحرير والمحتوى', 'المحاسبة وإدخال البيانات', 'التصميم والتصوير'] },
        { title: 'المهارات المطلوبة الجديدة', points: ['التعامل مع أدوات الذكاء الاصطناعي نفسها', 'التحليل واتخاذ القرار', 'المهارات الإنسانية: إدارة وبيع وتفاوض'] },
        { title: 'القطاعات والمحافظات: مقارنة', points: ['القاهرة والإسكندرية مقابل الصعيد', 'الشركات الناشئة والشركات الكبيرة', 'القطاع الحكومي'] },
        { title: 'السياسات والمبادرات', points: ['برامج وزارة الاتصالات', 'تحديث مناهج الجامعات', 'مراكز التدريب المجاني'] },
        { title: 'النتائج والتوصيات', points: ['أكتر فئة محتاجة دعم', 'توصيات للطالب نفسه', 'توصيات لصاحب العمل'] }
      ],
      timeline: [
        { period: 'اليوم 1-2', tasks: ['تحديد السؤال الرئيسي وحدود البحث', 'جمع 6 مصادر أولية'] },
        { period: 'الأسبوع الأول', tasks: ['قراءة المصادر وتلخيص كل واحد في 5 سطور', 'بناء هيكل الأقسام'] },
        { period: 'الأسبوع التاني', tasks: ['كتابة المقدمة والوظائف الأكتر عرضة للتغيير', 'جمع مثالين واقعيين'] },
        { period: 'الأسبوع التالت', tasks: ['كتابة المهارات والسياسات', 'مقارنة القطاعات'] },
        { period: 'الأسبوع الرابع', tasks: ['كتابة النتائج والتوصيات', 'مراجعة اللغة والتنسيق', 'تجهيز قائمة المصادر'] }
      ],
      keywords: ['الذكاء الاصطناعي', 'سوق العمل'],
      searchQueries: [
        'أثر الذكاء الاصطناعي على الوظائف في مصر',
        'مستقبل سوق العمل المصري 2026',
        'AI impact on labour market Egypt',
        'skills demanded artificial intelligence jobs Egypt'
      ]
    }
  };

  /* ------------------------------------------------------------ إقلاع */
  syncKeyDot();
  // ?demo=1 بيفتح المثال على طول (لينك عرض سريع)
  if (/[?&]settings(=1)?(&|$)/.test(location.search)) {
    setTimeout(openSettings, 400);
  }
  if (/[?&]demo(=1)?(&|$)/.test(location.search)) {
    setTimeout(function () {
      var b = $('btnDemo');
      if (b) b.click();
    }, 350);
  }
  if (!geminiKey()) {
    setTimeout(function () {
      if (!geminiKey()) toast('ابدأ بمفتاح Gemini من الإعدادات — بيتحفظ على جهازك بس.');
    }, 1400);
  }
})();
