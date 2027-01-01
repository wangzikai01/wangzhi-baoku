  var BANK_RAW = /*EXAM_BANK*/null;

  // ============================================================
  //  题库
  // ============================================================
  var QS = [];          // 全部题目
  var BY_NO = {};       // 题号 → 题目

  function parseBank() {
    var out = [];
    if (!BANK_RAW) return out;
    var lines = BANK_RAW.split('\n');
    for (var i = 0; i < lines.length; i++) {
      var p = lines[i].split('\u0001');
      if (p.length < 5) continue;
      var raw = p[2].split('\u0002');
      var opts = [];
      for (var j = 0; j < raw.length; j++) {
        if (raw[j].length < 2) continue;
        opts.push({ k: raw[j].charAt(0), text: raw[j].slice(2) });
      }
      if (opts.length < 2) continue;
      out.push({
        ord: out.length + 1,        // 第几题（1 开始，跳过的不算）
        no: parseInt(p[0], 10),     // 原文档里的题号
        stem: p[1],
        opts: opts,
        ans: p[3].charAt(0),
        exp: p[4] || ''
      });
    }
    return out;
  }

  // ============================================================
  //  存储
  // ============================================================
  var KEY_HIST = 'kg-hist-v1';
  var hist = {};        // { 题号: [选了哪个, 对不对(0/1), 时间戳] }

  function loadHist() {
    try { hist = JSON.parse(localStorage.getItem(KEY_HIST) || '{}') || {}; }
    catch (e) { hist = {}; }
  }
  function saveHist() {
    try { localStorage.setItem(KEY_HIST, JSON.stringify(hist)); } catch (e) {}
  }

  function answeredCount() {
    var n = 0;
    for (var k in hist) if (hist.hasOwnProperty(k)) n++;
    return n;
  }
  function rightCount() {
    var n = 0;
    for (var k in hist) if (hist.hasOwnProperty(k) && hist[k][1]) n++;
    return n;
  }
  function wrongNos() {
    var out = [];
    for (var k in hist) if (hist.hasOwnProperty(k) && !hist[k][1]) out.push(parseInt(k, 10));
    out.sort(function (a, b) { return b - a; });
    return out;
  }
  function histNos() {
    var out = [];
    for (var k in hist) if (hist.hasOwnProperty(k)) out.push(parseInt(k, 10));
    out.sort(function (a, b) { return hist[b][2] - hist[a][2]; });
    return out;
  }

  // ============================================================
  //  状态
  // ============================================================
  var curQ = null;        // 当前题
  var picked = '';        // 当前题选了什么（没答就空）
  var reviewing = false;  // true = 从历史点进来回顾（这时候可以点「重做这道」）
  var mode = 'all';       // all 顺序答 | wrong 只做错题
  var wrongQueue = [];    // 错题模式的队列
  var wrongIdx = 0;

  // ---- 每轮答题 ----
  var PER_ROUND = 20;     // 每轮答多少题（0 = 全部）
  var sessionOn = false;  // 是不是在"每轮 N 题"模式里
  var sessionOver = false;// 本轮答完了
  var sessionStart = 0;   // 从 QS 的哪个下标开始
  var sessionTotal = 0;   // 本轮一共几题
  var sessionPos = 0;     // 本轮第几题（0 开始）

  // 本轮的统计（直接按历史算，避免重复计数）
  function roundStats() {
    var done = 0, right = 0;
    for (var i = 0; i < sessionTotal; i++) {
      var q = QS[sessionStart + i];
      if (!q) continue;
      var r = hist[q.no];
      if (r !== undefined) { done++; if (r[1]) right++; }
    }
    return { done: done, right: right, wrong: done - right };
  }

  function startSession(i) {
    if (!QS.length) return;
    if (isNaN(i) || i < 0) i = 0;
    if (i >= QS.length) i = 0;
    sessionOn = true;
    sessionOver = false;
    sessionStart = i;
    sessionTotal = PER_ROUND ? Math.min(PER_ROUND, QS.length - i) : (QS.length - i);
    if (sessionTotal < 1) sessionTotal = 1;
    sessionPos = 0;
    mode = 'all';
    reviewing = false;
    curQ = QS[i];
    picked = '';
    show('quiz');
    renderQuiz();
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
  function pct(a, b) { return b ? Math.round(a / b * 100) : 0; }

  function show(name) {
    var all = document.querySelectorAll('.screen');
    for (var i = 0; i < all.length; i++) all[i].classList.remove('on');
    document.getElementById('scr-' + name).classList.add('on');
    window.scrollTo(0, 0);
  }

  // 下一道"没答过"的题（按题号顺序）
  function nextUnanswered(fromNo) {
    var start = 0;
    for (var i = 0; i < QS.length; i++) {
      if (QS[i].no > fromNo) { start = i; break; }
      start = i + 1;
    }
    for (var j = start; j < QS.length; j++) {
      if (hist[QS[j].no] === undefined) return QS[j];
    }
    for (var k = 0; k < QS.length; k++) {
      if (hist[QS[k].no] === undefined) return QS[k];
    }
    return null;
  }

  function firstUnanswered() {
    for (var i = 0; i < QS.length; i++) {
      if (hist[QS[i].no] === undefined) return QS[i];
    }
    return null;
  }

  // ============================================================
  //  答题页
  // ============================================================
  function renderQuiz() {
    var done = answeredCount(), right = rightCount();
    document.getElementById('quizBadge').innerHTML =
      '已答 <b>' + done + '</b>' + (done ? ' · 正确率 <b>' + pct(right, done) + '%</b>' : '');

    var box = document.getElementById('quizBody');

    if (!QS.length) {
      box.innerHTML = '<div class="empty"><span class="big">📄</span>题库是空的</div>';
      return;
    }

    // 本轮答完了 → 小结
    if (sessionOver) {
      var rs = roundStats();
      var pr = sessionTotal ? Math.round(rs.right / sessionTotal * 100) : 0;
      box.innerHTML = '<div class="card"><div class="round-box">'
        + '<div class="em">' + (pr >= 80 ? '🎉' : pr >= 60 ? '👍' : '💪') + '</div>'
        + '<div class="tt">本轮完成</div>'
        + '<div class="sc">这一轮从第 <b>' + QS[sessionStart].ord + '</b> 题开始，共 ' + sessionTotal + ' 题<br>'
        +   '答对 <b>' + rs.right + '</b> 题 · 答错 <b class="red">' + rs.wrong + '</b> 题<br>'
        +   '正确率 <b>' + pr + '%</b></div>'
        + '</div>'
        + '<button class="big-btn" id="btnNextRound">再 来 一 轮</button>'
        + '<button class="big-btn ghost" id="btnBackToc" style="margin-top:10px;height:46px;font-size:14px">回 目 录 选 题</button>'
        + '</div>';
      document.getElementById('btnNextRound').onclick = function () {
        var n = sessionStart + sessionTotal;
        if (n >= QS.length) {
          var fu = firstUnanswered();
          n = fu ? QS.indexOf(fu) : 0;
        }
        startSession(n);
      };
      document.getElementById('btnBackToc').onclick = function () { show('toc'); renderToc(); };
      return;
    }

    if (!curQ) {
      var t = answeredCount();
      box.innerHTML = '<div class="card" style="text-align:center">'
        + '<div style="font-size:44px">🎉</div>'
        + '<div style="font-size:19px;font-weight:800;margin-top:10px">全部答完了</div>'
        + '<div style="font-size:13px;color:#8A8A8E;margin-top:10px;line-height:1.9">'
        +   '共 ' + QS.length + ' 题，答对 ' + rightCount() + ' 题（' + pct(rightCount(), t) + '%）'
        +   (wrongNos().length ? '<br>还有 ' + wrongNos().length + ' 道错题可以重做' : '')
        + '</div>'
        + '<button class="big-btn" id="btnRedoWrong" style="margin-top:20px">只重做错题</button>'
        + '<button class="big-btn ghost" id="btnRestart" style="margin-top:10px">从头再来一遍</button>'
        + '</div>';
      var rw = document.getElementById('btnRedoWrong');
      if (rw) rw.onclick = startWrongMode;
      var rs = document.getElementById('btnRestart');
      if (rs) rs.onclick = function () { curQ = QS[0]; picked = ''; reviewing = false; renderQuiz(); };
      return;
    }

    var q = curQ;
    var rec = hist[q.no];
    var answered = picked !== '';
    var isRight = answered && picked === q.ans;

    var html = '';

    var headText;
    if (mode === 'wrong') {
      headText = '错题 <b>' + (wrongIdx + 1) + '</b> / ' + wrongQueue.length;
    } else if (sessionOn) {
      headText = '本轮 <b>' + (sessionPos + 1) + '</b> / ' + sessionTotal
               + '　<span style="color:#C0C0C6">第 ' + q.ord + ' 题</span>';
    } else {
      headText = '第 <b>' + q.ord + '</b> 题';
    }

    html += '<div class="card">';
    html += '<div class="q-head">'
          +   '<span>' + headText + '</span>'
          +   '<span class="sp"></span>'
          +   (rec !== undefined && !answered ? '<span>之前答过</span>' : '')
          +   (answered ? '<span class="chip">' + (isRight ? '答对了' : '答错了') + '</span>' : '')
          + '</div>';
    html += '<div class="stem">' + esc(q.stem) + '</div>';

    for (var i = 0; i < q.opts.length; i++) {
      var o = q.opts[i];
      var cls = 'opt';
      if (answered) {
        if (o.k === q.ans) cls += ' right';
        else if (o.k === picked) cls += ' wrong';
        else cls += ' locked';
      }
      html += '<button class="' + cls + '" data-k="' + o.k + '">'
            +   '<span class="letter">' + o.k + '</span>'
            +   '<span class="otext">' + esc(o.text) + '</span>'
            + '</button>';
    }

    if (answered) {
      html += '<div class="verdict ' + (isRight ? 'ok' : 'no') + '">'
            +   '<span class="big">' + (isRight ? '✓' : '✗') + '</span>'
            +   (isRight ? '答对了！' : '答错了，正确答案是 ' + q.ans)
            + '</div>';
      if (q.exp) {
        html += '<div class="exp-title"><span class="ln"></span>解 析<span class="ln"></span></div>'
              + '<div class="exp">' + esc(q.exp) + '</div>';
      }
      html += '<button class="big-btn" id="btnNext">下 一 题</button>';
      html += '<button class="big-btn ghost" id="btnPrev" style="margin-top:10px;height:46px;font-size:14px">看上一题</button>';
      if (reviewing) {
        html += '<button class="big-btn ghost" id="btnRedo" style="margin-top:10px;height:46px;font-size:14px">重 做 这 道</button>';
      }
      html += '</div>';
      box.innerHTML = html;
      document.getElementById('btnNext').onclick = goNext;
      document.getElementById('btnPrev').onclick = goPrev;
      var rb = document.getElementById('btnRedo');
      if (rb) rb.onclick = function () { reviewing = false; picked = ''; renderQuiz(); };
      return;
    }

    html += '</div>';
    box.innerHTML = html;
  }

  function pickOption(k) {
    if (!curQ || picked !== '') return;
    var q = curQ;
    var ok = (k === q.ans);
    picked = k;
    reviewing = false;
    hist[q.no] = [k, ok ? 1 : 0, Date.now()];
    saveHist();
    renderQuiz();
    // 答完自动滚到解析那里
    setTimeout(function () {
      var el = document.querySelector('.verdict');
      if (el) window.scrollTo(0, Math.max(0, el.offsetTop - 120));
    }, 60);
  }

  function goNext() {
    reviewing = false;
    if (mode === 'wrong') {      wrongIdx++;
      if (wrongIdx >= wrongQueue.length) {
        toast('错题都做完了');
        mode = 'all';
        curQ = nextUnanswered(0);
        picked = '';
        renderQuiz();
        return;
      }
      curQ = BY_NO[wrongQueue[wrongIdx]];
      picked = '';
      renderQuiz();
      return;
    }
    // 每轮模式：答满本轮就收尾
    if (sessionOn) {
      if (sessionPos + 1 >= sessionTotal) { sessionOver = true; renderQuiz(); return; }
      sessionPos++;
      curQ = QS[sessionStart + sessionPos];
      picked = '';
      renderQuiz();
      return;
    }
    var n = nextUnanswered(curQ ? curQ.no : 0);
    curQ = n;
    picked = '';
    renderQuiz();
  }

  function goPrev() {
    if (!curQ) return;
    reviewing = false;
    if (sessionOn) {
      if (sessionPos > 0) {
        sessionPos--;
        curQ = QS[sessionStart + sessionPos];
        picked = '';
        renderQuiz();
      }
      return;
    }
    var i = QS.indexOf(curQ);
    if (i > 0) { curQ = QS[i - 1]; picked = ''; renderQuiz(); }
  }

  function startWrongMode() {
    var w = wrongNos();
    if (!w.length) { toast('没有错题'); return; }
    wrongQueue = w;
    wrongIdx = 0;
    mode = 'wrong';
    reviewing = false;
    curQ = BY_NO[w[0]];
    picked = '';
    show('quiz');
    renderQuiz();
  }

  // ============================================================
  //  历史页
  // ============================================================
  function renderHist() {
    var done = answeredCount(), right = rightCount();
    document.getElementById('histBadge').innerHTML = '共 <b>' + QS.length + '</b> 题';

    var box = document.getElementById('histBody');
    if (!done) {
      box.innerHTML = '<div class="empty"><span class="big">📝</span>还没有答过题<br>去「答题」开始吧</div>';
      return;
    }

    var html = '<div class="stats">'
      + '<div><div class="n">' + done + '</div><div class="l">已答</div></div>'
      + '<div><div class="n">' + right + '</div><div class="l">答对</div></div>'
      + '<div><div class="n red">' + (done - right) + '</div><div class="l">答错</div></div>'
      + '<div><div class="n gray">' + pct(right, done) + '%</div><div class="l">正确率</div></div>'
      + '</div>';

    html += '<div class="list-title"><span>从新到旧</span><span class="sp"></span>'
          + '<button class="mini red" id="btnClearHist">清除历史</button></div>';

    var nos = histNos();
    for (var i = 0; i < nos.length; i++) {
      var no = nos[i], r = hist[no], q = BY_NO[no];
      if (!q) continue;
      var ok = !!r[1];
      html += '<button class="row" data-no="' + no + '">'
            +   '<span class="badge ' + (ok ? 'ok' : 'no') + '">' + (ok ? '✓' : '✗') + '</span>'
            +   '<span class="mid">'
            +     '<span class="t1">第 ' + q.ord + ' 题</span>'
            +     '<span class="t2">' + esc(q.stem.replace(/^\d+\.\s*/, '').substring(0, 40))
            +       (ok ? '　<span class="good">你选 ' + r[0] + '</span>'
                   : '　<span class="bad">你选 ' + r[0] + '，正确 ' + q.ans + '</span>')
            +     '</span>'
            +   '</span>'
            + '</button>';
    }
    box.innerHTML = html;

    document.getElementById('btnClearHist').onclick = function () {
      var b = this;
      if (b.getAttribute('data-ok') === '1') {
        hist = {}; saveHist(); mode = 'all'; curQ = firstUnanswered(); picked = '';
        renderHist(); renderQuiz();
        toast('历史已清除');
        return;
      }
      b.setAttribute('data-ok', '1');
      b.textContent = '再点一次确认';
      setTimeout(function () {
        if (b.getAttribute('data-ok') === '1') { b.removeAttribute('data-ok'); b.textContent = '清除历史'; }
      }, 4000);
    };
  }

  // ============================================================
  //  错题页
  // ============================================================
  function renderWrong() {
    var w = wrongNos();
    document.getElementById('wrongBadge').innerHTML = '错题 <b>' + w.length + '</b> 道';

    var box = document.getElementById('wrongBody');
    if (!w.length) {
      box.innerHTML = '<div class="empty"><span class="big">✨</span>还没有错题<br>继续保持</div>';
      return;
    }

    var html = '<button class="big-btn" id="btnStartWrong" style="margin:0 0 16px">开 始 重 做 错 题</button>';
    for (var i = 0; i < w.length; i++) {
      var no = w[i], q = BY_NO[no];
      if (!q) continue;
      html += '<button class="row" data-no="' + no + '">'
            +   '<span class="badge no">✗</span>'
            +   '<span class="mid">'
            +     '<span class="t1">第 ' + q.ord + ' 题</span>'
            +     '<span class="t2">' + esc(q.stem.replace(/^\d+\.\s*/, '').substring(0, 40))
            +       '　<span class="bad">你选 ' + hist[no][0] + '，正确 ' + q.ans + '</span></span>'
            +   '</span>'
            + '</button>';
    }
    box.innerHTML = html;
    document.getElementById('btnStartWrong').onclick = startWrongMode;
  }

  // ============================================================
  //  目录页
  // ============================================================
  var GROUPS = [];       // [{name, list}]  按"地区/考试"分组

  // 从题干开头的（2024 深圳 16）里取出"地区/考试"和年份
  function srcOf(stem) {
    var m = String(stem).match(/^\d+\.\s*[（(]([^）)]+)[）)]/);
    return m ? m[1].trim() : '';
  }
  function srcRegion(stem) {
    var s = srcOf(stem);
    if (!s) return '未标注来源';
    var r = s.replace(/^(19|20)\d{2}\s*/, '').replace(/\s*\d+\s*$/, '').trim();
    return r || '未标注来源';
  }

  function buildGroups() {
    var map = {};
    for (var i = 0; i < QS.length; i++) {
      var r = srcRegion(QS[i].stem);
      if (!map[r]) map[r] = [];
      map[r].push(QS[i]);
    }
    GROUPS = [];
    for (var k in map) if (map.hasOwnProperty(k)) GROUPS.push({ name: k, list: map[k] });
    GROUPS.sort(function (a, b) { return b.list.length - a.list.length; });
  }

  function doneIn(list) {
    var n = 0;
    for (var i = 0; i < list.length; i++) if (hist[list[i].no] !== undefined) n++;
    return n;
  }
  // 一组题里，第一道还没答过的（都答过就回到第一道）
  function firstUnansweredIn(list) {
    for (var i = 0; i < list.length; i++) if (hist[list[i].no] === undefined) return list[i];
    return list[0];
  }

  function jumpTo(q) {
    if (!q) return;
    mode = 'all';
    reviewing = false;
    curQ = q;
    picked = '';
    show('quiz');
    renderQuiz();
  }

  function renderToc() {
    var total = QS.length;
    document.getElementById('tocBadge').innerHTML = '共 <b>' + total + '</b> 题';

    var html = '';

    // ① 按题号（每 100 题一段）
    html += '<div class="toc-h">按题号<span class="ln"></span></div><div class="chips">';
    for (var s = 0; s < total; s += 100) {
      var e = Math.min(s + 100, total);
      var part = QS.slice(s, e);
      var d = doneIn(part);
      html += '<button class="chip' + (d >= part.length ? ' full' : '') + '"'
            +   ' data-range="' + s + '-' + e + '">'
            +   '第 ' + (s + 1) + '-' + e + ' 题'
            +   '<small>' + d + '/' + part.length + '　' + Math.round(d / part.length * 100) + '%</small>'
            + '</button>';
    }
    html += '</div>';

    // ② 每轮答多少题
    html += '<div class="toc-h">每轮答多少题<span class="ln"></span></div>'
          + '<div class="chips nowrap">';
    var OPTS = [10, 20, 50, 100, 0];
    for (var k = 0; k < OPTS.length; k++) {
      var v = OPTS[k];
      html += '<button class="chip' + (PER_ROUND === v ? ' full' : '') + '" data-per="' + v + '">'
            + (v ? v + ' 题' : '全部') + '</button>';
    }
    html += '</div>';

    // ③ 从第几题开始（绿=答对 红=答错 白=没答）
    html += '<div class="toc-h">从第几题开始<span class="ln"></span>点一下就从那题开始</div>';
    html += '<div class="numgrid">';
    for (var i = 0; i < total; i++) {
      var q = QS[i];
      var rec = hist[q.no];
      var st = rec === undefined ? '' : (rec[1] ? ' ok' : ' no');
      html += '<button class="numcell' + st + '" data-start="' + i + '">' + q.ord + '</button>';
    }
    html += '</div>';

    document.getElementById('tocBody').innerHTML = html;
  }
  var toastTimer = null;
  function toast(text) {
    var el = document.getElementById('toast');
    el.textContent = text;
    el.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('on'); }, 2400);
  }

  // ============================================================
  //  事件
  // ============================================================
  document.addEventListener('click', function (e) {
    var t = e.target;

    var tab = t.closest ? t.closest('.tab') : null;
    if (tab) {
      var g = tab.getAttribute('data-go');
      show(g);
      if (g === 'hist') renderHist();
      if (g === 'wrong') renderWrong();
      if (g === 'quiz') renderQuiz();
      if (g === 'toc') renderToc();
      return;
    }

    // 目录：每轮答多少题
    var chip = t.closest ? t.closest('.chip') : null;
    if (chip) {
      var per = chip.getAttribute('data-per');
      if (per !== null && per !== undefined) {
        PER_ROUND = parseInt(per, 10) || 0;
        renderToc();
        return;
      }
      // 目录：题号区间 → 从这一段里第一道没答过的开始
      var rng = (chip.getAttribute('data-range') || '').split('-');
      var a = parseInt(rng[0], 10), b = parseInt(rng[1], 10);
      if (!isNaN(a) && !isNaN(b)) {
        var first = firstUnansweredIn(QS.slice(a, b));
        startSession(QS.indexOf(first));
      }
      return;
    }

    // 目录：题号格 → 从这一题开始
    var cell = t.closest ? t.closest('.numcell') : null;
    if (cell) {
      startSession(parseInt(cell.getAttribute('data-start'), 10));
      return;
    }

    var opt = t.closest ? t.closest('.opt') : null;
    if (opt) { pickOption(opt.getAttribute('data-k')); return; }

    var row = t.closest ? t.closest('.row') : null;
    if (row) {
      var no = parseInt(row.getAttribute('data-no'), 10);
      mode = 'all';
      curQ = BY_NO[no];
      // 从历史/错题点进来：先把上次的作答显示出来给你回顾，
      // 想重新做就点下面的「重做这道」
      if (hist[no]) { picked = hist[no][0]; reviewing = true; }
      else { picked = ''; reviewing = false; }
      show('quiz');
      renderQuiz();
      return;
    }
  });

  // ---------- 启动 ----------
  QS = parseBank();
  for (var i = 0; i < QS.length; i++) BY_NO[QS[i].no] = QS[i];
  buildGroups();
  loadHist();
  curQ = firstUnanswered();
  if (!curQ) curQ = QS.length ? QS[0] : null;
  renderQuiz();
