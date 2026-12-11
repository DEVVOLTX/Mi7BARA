/* ==========================================================================
   مِحبرة — طبقة المصادر (sources.js)
   --------------------------------------------------------------------------
   كل حاجة بتحصل هنا في المتصفح، من غير أي سيرفر.

   الواجهة:
     MihbaraSources.configure({ tavilyKey, lang })
     MihbaraSources.getSources(topic, plan)  ->  {
        status : 'ok' | 'partial' | 'empty' | 'error',
        provider: 'tavily' | 'academic' | 'mixed' | 'none',
        items  : [{ title, url, domain, site, year, snippet, kind, meta }],
        note   : نص عربي جاهز للعرض
     }

   المصادر (كلها APIs عامة، مفيش أي مصدر مؤلَّف):
     1) ويكيبيديا العربية/الإنجليزية — موسوعي، من غير مفتاح.
     2) OpenAlex — أوراق أكاديمية، من غير مفتاح.
     3) Crossref — أوراق أكاديمية بالـDOI، من غير مفتاح (بيرجّع عربي كتير).
     4) Tavily — بحث ويب عام (اختياري، بمفتاح المستخدم).

   لو الموضوع عربي، المصادر العربية بتطلع الأول والإنجليزي يبقى إضافة.
   أي فشل بيرجع حالة واضحة، ومش بيرمي exception عشان الخطة تكمل عادي.
   ========================================================================== */
(function () {
  'use strict';

  var CFG = { tavilyKey: '', lang: 'ar' };

  var TAVILY_URL = 'https://api.tavily.com/search';
  var OPENALEX_URL = 'https://api.openalex.org/works';
  var CROSSREF_URL = 'https://api.crossref.org/works';
  var TIMEOUT_MS = 12000;

  /* ---------------------------------------------------------------- utils */
  function clean(str) {
    return String(str == null ? '' : str).replace(/\s+/g, ' ').trim();
  }

  function stripTags(html) {
    var d = document.createElement('div');
    d.innerHTML = String(html || '');
    return clean(d.textContent || '');
  }

  function domainOf(url) {
    try { return new URL(url).hostname.replace(/^www\./, ''); } catch (e) { return ''; }
  }

  function clip(str, n) {
    var s = clean(str);
    if (s.length <= n) return s;
    return s.slice(0, n).replace(/[،,\s]+\S*$/, '') + '…';
  }

  function hasArabic(str) { return /[\u0600-\u06FF]/.test(String(str || '')); }

  function uniqByUrl(items) {
    var seen = Object.create(null), out = [];
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it || !it.url) continue;
      var key = it.url.replace(/[#?].*$/, '').replace(/\/+$/, '').toLowerCase();
      if (seen[key]) continue;
      seen[key] = 1;
      out.push(it);
    }
    return out;
  }

  var STOP = {
    'في':1,'من':1,'على':1,'عن':1,'إلى':1,'الى':1,'اللي':1,'التي':1,'الذي':1,'هو':1,'هي':1,'ما':1,'هل':1,
    'إزاي':1,'ايه':1,'إيه':1,'بين':1,'مع':1,'كل':1,'بعد':1,'قبل':1,'عشان':1,'the':1,'and':1,'for':1,'with':1,
    'that':1,'this':1,'from':1,'into':1,'about':1,'are':1,'was':1,'its':1,'how':1,'what':1
  };

  function tokens(str) {
    return String(str || '').toLowerCase().split(/[^\w\u0600-\u06FF]+/)
      .filter(function (t) { return t.length > 2 && !STOP[t]; });
  }

  function fetchJSON(url, opts) {
    opts = opts || {};
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, TIMEOUT_MS);
    return fetch(url, {
      method: opts.method || 'GET',
      headers: opts.headers || {},
      body: opts.body,
      signal: ctrl.signal,
      mode: 'cors'
    }).then(function (res) {
      clearTimeout(timer);
      return res.text().then(function (txt) {
        var data = null;
        try { data = txt ? JSON.parse(txt) : null; } catch (e) { data = null; }
        if (!res.ok) {
          var err = new Error('HTTP ' + res.status);
          err.status = res.status; err.data = data; throw err;
        }
        if (data === null) { var bad = new Error('BAD_JSON'); bad.status = res.status; throw bad; }
        return data;
      });
    }, function (e) {
      clearTimeout(timer);
      var err = new Error(e && e.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK');
      err.network = true;
      throw err;
    });
  }

  /* --------------------------------------------------------------- Tavily */
  function tavilyQuery(query, maxResults) {
    return fetchJSON(TAVILY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + CFG.tavilyKey },
      body: JSON.stringify({
        query: query,
        search_depth: 'basic',
        max_results: maxResults || 5,
        include_answer: false,
        include_raw_content: false,
        include_images: false,
        include_favicon: false,
        topic: 'general'
      })
    }).then(function (data) {
      var list = (data && data.results) || [];
      return list.map(function (r) {
        var url = r.url || '';
        var dom = domainOf(url);
        return {
          title: clean(r.title) || dom || 'مصدر',
          url: url,
          domain: dom,
          site: dom,
          year: r.published_date ? String(r.published_date).slice(0, 4) : '',
          snippet: clip(r.content || '', 230),
          kind: 'web'
        };
      });
    });
  }

  /* ------------------------------------------------------------ Wikipedia */
  function wikiQuery(query, lang, limit) {
    var code = lang === 'en' ? 'en' : 'ar';
    var host = 'https://' + code + '.wikipedia.org';
    var url = host + '/w/api.php?action=query&list=search&format=json&origin=*' +
      '&srlimit=' + (limit || 3) + '&srsearch=' + encodeURIComponent(query);
    return fetchJSON(url).then(function (data) {
      var rows = (data && data.query && data.query.search) || [];
      var toks = tokens(query);
      var mapped = rows.map(function (r) {
        var title = r.title || '';
        var link = r.pageid ? (host + '/?curid=' + r.pageid)
          : (host + '/wiki/' + encodeURIComponent(String(title).replace(/ /g, '_')));
        return {
          title: title,
          url: link,
          domain: code + '.wikipedia.org',
          site: code === 'ar' ? 'ويكيبيديا العربية' : 'Wikipedia (EN)',
          year: '',
          snippet: clip(stripTags(r.snippet || ''), 200),
          kind: 'wiki'
        };
      });
      var scored = mapped.map(function (it) {
        var hay = (it.title + ' ' + it.snippet).toLowerCase();
        var score = 0;
        toks.forEach(function (t) { if (hay.indexOf(t) !== -1) score++; });
        return { it: it, score: score };
      }).filter(function (x) {
        return x.score >= Math.min(2, toks.length);
      }).sort(function (a, b) { return b.score - a.score; });
      var kept = scored.map(function (x) { return x.it; }).slice(0, 3);
      return kept.length ? kept : mapped.slice(0, 1);
    });
  }

  /* -------------------------------------------------------------- OpenAlex */
  function abstractFromIndex(inv) {
    if (!inv) return '';
    var slots = [];
    Object.keys(inv).forEach(function (word) {
      var positions = inv[word] || [];
      for (var i = 0; i < positions.length; i++) slots[positions[i]] = word;
    });
    return clean(slots.join(' '));
  }

  function openAlexQuery(query, limit) {
    var url = OPENALEX_URL + '?search=' + encodeURIComponent(query) +
      '&per-page=' + (limit || 4) +
      '&select=id,doi,display_name,publication_year,type,primary_location,best_oa_location,authorships,abstract_inverted_index';
    return fetchJSON(url).then(function (data) {
      var rows = (data && data.results) || [];
      return rows.map(function (w) {
        var land = (w.primary_location && w.primary_location.landing_page_url) || w.doi || w.id || '';
        var authors = (w.authorships || []).map(function (a) {
          return a && a.author ? a.author.display_name : '';
        }).filter(Boolean);
        var authorLine = authors.length > 2 ? authors.slice(0, 2).join('، ') + ' وآخرون' : authors.join('، ');
        return {
          title: clean(w.display_name) || 'ورقة بحثية',
          url: land,
          domain: domainOf(land) || 'openalex.org',
          site: 'OpenAlex',
          year: w.publication_year ? String(w.publication_year) : '',
          snippet: clip(abstractFromIndex(w.abstract_inverted_index), 220),
          kind: 'paper',
          meta: authorLine
        };
      }).filter(function (it) { return !!it.url; });
    });
  }

  /* -------------------------------------------------------------- Crossref */
  function crossrefQuery(query, limit) {
    var url = CROSSREF_URL + '?query=' + encodeURIComponent(query) +
      '&rows=' + (limit || 4) +
      '&select=title,DOI,issued,container-title,author,type';
    return fetchJSON(url).then(function (data) {
      var rows = (data && data.message && data.message.items) || [];
      return rows.map(function (it) {
        var title = clean((it.title || [''])[0]);
        var doi = it.DOI || '';
        if (!title || !doi) return null;
        var parts = (it.issued && it.issued['date-parts'] && it.issued['date-parts'][0]) || [];
        var authors = (it.author || []).map(function (a) {
          return [a.given, a.family].filter(Boolean).join(' ');
        }).filter(Boolean);
        return {
          title: title,
          url: 'https://doi.org/' + doi,
          domain: 'doi.org',
          site: 'Crossref',
          year: parts[0] ? String(parts[0]) : '',
          snippet: clip(clean((it['container-title'] || [''])[0]), 160),
          kind: 'paper',
          meta: authors.length > 2 ? authors.slice(0, 2).join('، ') + ' وآخرون' : authors.join('، ')
        };
      }).filter(Boolean);
    });
  }

  /* ------------------------------------------------------------- pipeline */
  function queriesFrom(topic, plan) {
    var list = [];
    if (plan && Array.isArray(plan.searchQueries)) list = plan.searchQueries.map(clean).filter(Boolean);
    if (!list.length) list = [clean(topic)];
    return list;
  }

  function latinQuery(queries, topic) {
    for (var i = 0; i < queries.length; i++) {
      if (/[a-z]{4}/i.test(queries[i])) return queries[i];
    }
    return clean(topic);
  }

  // العربي الأول لو الموضوع عربي، والإنجليزي إضافة
  function orderByLanguage(items, arabicFirst) {
    if (!arabicFirst) return items;
    var ar = [], other = [];
    items.forEach(function (it) {
      var isAr = hasArabic(it.title) || /^ar\./.test(it.domain || '') || /\.eg$/.test(it.domain || '');
      (isAr ? ar : other).push(it);
    });
    return ar.concat(other);
  }

  function academicSources(topic, plan, failures) {
    failures = failures || [];
    var queries = queriesFrom(topic, plan);
    var arabicTopic = hasArabic(topic);
    var lang = arabicTopic ? 'ar' : (CFG.lang === 'en' ? 'en' : 'ar');

    var kws = (plan && Array.isArray(plan.keywords) && plan.keywords.length)
      ? plan.keywords.map(clean).filter(Boolean).slice(0, 2)
      : [queries[0] || clean(topic)];

    var wikiJobs = kws.map(function (k) {
      return wikiQuery(k, lang, 3).catch(function () { failures.push('wiki'); return []; });
    });

    var papers = openAlexQuery(arabicTopic ? (latinQuery(queries, topic)) : queries[0] || topic, 4)
      .catch(function () { failures.push('openalex'); return []; });

    var cr = crossrefQuery(queries[0] || clean(topic), 4)
      .catch(function () { failures.push('crossref'); return []; });

    return Promise.all(wikiJobs.concat([papers, cr])).then(function (res) {
      var wikiItems = [];
      for (var i = 0; i < res.length - 2; i++) wikiItems = wikiItems.concat(res[i]);
      var merged = wikiItems.concat(res[res.length - 2], res[res.length - 1]);
      var items = uniqByUrl(merged);
      items = orderByLanguage(items, arabicTopic).slice(0, 10);

      if (!items.length) {
        return {
          status: 'error', provider: 'none', items: [],
          note: 'مقدرتش أوصل لمصادر دلوقتي (يمكن الشبكة أو الخدمة واقفة). الخطة زي ما هي، وجرّب تدوس «خطة تانية» بعد شوية.'
        };
      }
      return {
        status: failures.length ? 'partial' : 'ok',
        provider: 'academic',
        items: items,
        note: 'مصادر موسوعية وأكاديمية (ويكيبيديا و OpenAlex و Crossref) من غير أي مفتاح. لو عايز بحث ويب أوسع — مقالات وتقارير ومواقع أخبار — ضيف مفتاح Tavily المجاني من الإعدادات.'
      };
    });
  }

  function getSources(topic, plan) {
    topic = clean(topic);
    var queries = queriesFrom(topic, plan);
    var arabicTopic = hasArabic(topic);

    if (!CFG.tavilyKey) return academicSources(topic, plan);

    var picks = queries.slice(0, 2);
    var jobs = picks.map(function (q) { return tavilyQuery(q, 5); });

    var academic = academicSources(topic, plan).catch(function () {
      return { status: 'error', provider: 'none', items: [], note: '' };
    });

    return Promise.all([Promise.all(jobs).catch(function (err) { return err; }), academic]).then(function (out) {
      var web = out[0];
      var acad = out[1] || { items: [] };

      if (web instanceof Error || !Array.isArray(web)) {
        var err = web;
        var note = 'بحث الويب (Tavily) مش متاح دلوقتي، فجبنالك المصادر الأكاديمية والموسوعية.';
        if (err && err.status === 401) note = 'مفتاح Tavily مرفوض. اتأكد منه في الإعدادات — وجبنالك المصادر الأكاديمية بداله.';
        else if (err && err.status === 429) note = 'خلصت حصة Tavily الشهرية. جبنالك المصادر الأكاديمية والموسوعية بدالها.';
        else if (err && err.network) note = 'مقدرناش نوصل ل Tavily (شبكة أو مانع إعلانات). جبنالك المصادر الأكاديمية بداله.';
        if (!acad.items.length) {
          return { status: 'error', provider: 'none', items: [], note: note };
        }
        acad.status = 'partial'; acad.provider = 'mixed'; acad.note = note;
        return acad;
      }

      var items = uniqByUrl([].concat.apply([], web).concat(acad.items || []));
      items = orderByLanguage(items, arabicTopic).slice(0, 12);
      if (!items.length) {
        return { status: 'empty', provider: 'tavily', items: [], note: 'بحث الويب رجع فاضي للموضوع ده. جرّب تصيغ الموضوع بشكل أوسع.' };
      }
      return { status: 'ok', provider: 'mixed', items: items, note: '' };
    }).catch(function () {
      return {
        status: 'error', provider: 'none', items: [],
        note: 'حصلت مشكلة وأنا بجيب المصادر. الخطة زي ما هي — جرّب «خطة تانية» بعد شوية.'
      };
    });
  }

  window.MihbaraSources = {
    configure: function (opts) {
      opts = opts || {};
      if (typeof opts.tavilyKey === 'string') CFG.tavilyKey = opts.tavilyKey.trim();
      if (typeof opts.lang === 'string') CFG.lang = opts.lang;
      return CFG;
    },
    getSources: getSources,
    hasTavily: function () { return !!CFG.tavilyKey; },
    domainOf: domainOf
  };
})();
