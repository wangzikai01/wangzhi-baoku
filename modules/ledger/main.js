  var KEY = 'ledger-records-v1';
  var KEY_HIDE = 'ledger-hide-amount';

  var CAT_ICON = {
    '餐饮': '🍜', '交通': '🚇', '购物': '🛍️', '居家': '🏠',
    '娱乐': '🎮', '医疗': '💊', '学习': '📚', '其他': '📦',
    '工资': '💰', '奖金': '🎁', '红包': '🧧', '理财': '📈'
  };

  // 可以选的分类（修改记录时用）
  var CAT_LIST = {
    expense: ['餐饮', '交通', '购物', '居家', '娱乐', '医疗', '学习', '其他'],
    income: ['工资', '奖金', '红包', '理财', '其他']
  };

  var SVG_EYE = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
  var SVG_EYE_OFF = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';

  // ---------- 状态 ----------
  var period = 'month';
  var anchor = new Date();
  var searchQuery = '';
  var searchField = 'all';
  var flowFilter = 'all';          // all | expense | income
  var hideAmount = localStorage.getItem(KEY_HIDE) === '1';

  var pkYear = anchor.getFullYear();
  var pkMonth = anchor.getMonth();

  var pendingDelete = null;

  // ---------- 数据读写 ----------
  function load() {
    try { return JSON.parse(localStorage.getItem(KEY) || '[]'); }
    catch (e) { return []; }
  }
  function save(list) { localStorage.setItem(KEY, JSON.stringify(list)); }

  // ---------- 日期工具 ----------
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function todayStr() { return ymd(new Date()); }
  function parseYmd(s) {
    var p = String(s).split('-');
    return new Date(parseInt(p[0], 10), parseInt(p[1], 10) - 1, parseInt(p[2], 10));
  }

  function computeRange(date, p) {
    var a = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    var s, e;
    if (p === 'day') {
      s = new Date(a); e = new Date(a);
    } else if (p === 'week') {
      var dow = (a.getDay() + 6) % 7;
      s = new Date(a); s.setDate(a.getDate() - dow);
      e = new Date(s); e.setDate(s.getDate() + 6);
    } else if (p === 'year') {
      s = new Date(a.getFullYear(), 0, 1);
      e = new Date(a.getFullYear(), 11, 31);
    } else {
      s = new Date(a.getFullYear(), a.getMonth(), 1);
      e = new Date(a.getFullYear(), a.getMonth() + 1, 0);
    }
    return { start: ymd(s), end: ymd(e), s: s, e: e };
  }
  function getRange() { return computeRange(anchor, period); }

  function periodText(r) {
    if (period === 'day') {
      if (ymd(r.s) === todayStr()) return '今天';
      return (r.s.getMonth() + 1) + '月' + r.s.getDate() + '日';
    }
    if (period === 'week') {
      return (r.s.getMonth() + 1) + '月' + r.s.getDate() + '日 - '
           + (r.e.getMonth() + 1) + '月' + r.e.getDate() + '日';
    }
    if (period === 'year') return r.s.getFullYear() + '年';
    return r.s.getFullYear() + '年' + (r.s.getMonth() + 1) + '月';
  }

  // 汇总卡标题的前缀：今日 / 本周 / 本月 / 本年（翻到过去的期间就是"当日/该周/该月/该年"）
  function periodBase() {
    var r = getRange();
    if (period === 'day') return ymd(r.s) === todayStr() ? '今日' : '当日';
    if (period === 'week') return computeRange(new Date(), 'week').start === r.start ? '本周' : '该周';
    if (period === 'year') return computeRange(new Date(), 'year').start === r.start ? '本年' : '该年';
    return computeRange(new Date(), 'month').start === r.start ? '本月' : '该月';
  }

  function money(n) {
    var s = Math.abs(n).toFixed(2);
    var parts = s.split('.');
    return parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '.' + parts[1];
  }
  // 带符号的金额（结余可能是负的）
  function moneySigned(n) {
    return (n < 0 ? '-' : '') + money(n);
  }
  function dateLabel(dateStr) {
    var t = todayStr();
    if (dateStr === t) return '今天';
    var y = new Date(); y.setDate(y.getDate() - 1);
    if (dateStr === ymd(y)) return '昨天';
    var p = dateStr.split('-');
    return parseInt(p[1], 10) + '月' + parseInt(p[2], 10) + '日';
  }
  function iconOf(cat) { return CAT_ICON[cat] || '📦'; }

  // 列表每一行显示什么：
  //   上（大字）= 名称 —— 优先"交易对方"，没有就用"备注"，再没有就用"分类"
  //   下（小字）= 分类，后面跟备注（如果备注没被用到上面）
  function rowTitle(r) {
    if (r.peer) return r.peer;
    if (r.note) return r.note;
    return r.cat || '—';
  }
  function rowSub(r) {
    var parts = [];
    if (r.cat) parts.push(r.cat);
    if (r.peer && r.note) parts.push(r.note);
    return parts.join(' · ');
  }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // ---------- 分类自动判断 ----------
  // 用备注/商品说明里的关键词猜分类，手动记账和导入账单共用同一套规则
  var CAT_RULES = [
    ['餐饮', /餐|饭|外卖|奶茶|咖啡|食堂|美食|食品|饮料|烧烤|火锅|小吃|面包|蛋糕|水果|零食|酒|茶/],
    ['交通', /交通|地铁|公交|打车|单车|出行|加油|停车|高铁|火车|机票|出租|滴滴|高德|哈啰|车费|ETC/],
    ['购物', /购物|百货|超市|服饰|数码|电器|家居|商城|淘宝|天猫|京东|拼多多|便利店|文具|日用/],
    ['居家', /房租|水费|电费|燃气|物业|居家|家具|装修|宽带|话费|通讯/],
    ['娱乐', /娱乐|游戏|电影|视频|音乐|休闲|会员|月卡|点券|皮肤|充值|直播|演出/],
    ['医疗', /医疗|药店|医院|诊所|健康|体检|挂号/],
    ['学习', /学习|图书|课程|教育|培训|书籍|考试/]
  ];

  function guessCat(text, isIncome) {
    var t = String(text == null ? '' : text);
    if (isIncome) {
      if (/工资|薪|代发|劳务/.test(t)) return '工资';
      if (/奖金|奖励|绩效|报销/.test(t)) return '奖金';
      if (/红包|转账|收到/.test(t)) return '红包';
      if (/理财|基金|收益|利息|余额宝|零钱通/.test(t)) return '理财';
      return '其他';
    }
    for (var i = 0; i < CAT_RULES.length; i++) {
      if (CAT_RULES[i][1].test(t)) return CAT_RULES[i][0];
    }
    return '其他';
  }

  // ---------- 筛选 ----------
  function inRange(rec, r) { return rec.date >= r.start && rec.date <= r.end; }

  // 金额一律按「大于等于」筛选：
  //   输入 100 → 找出所有金额 ≥ 100 的记录
  //   输入 2.8 → 能命中 2.80（留了 0.005 的误差容限）
  // 名称（分类+备注）用「包含」匹配，因为文字本来就是模糊找。
  function matchAmount(rec, s) {
    var want = parseFloat(s);
    if (isNaN(want)) return false;
    return rec.amount >= want - 0.005;
  }

  function matchQuery(rec, q, field) {
    if (!q) return true;
    var s = q.trim().toLowerCase();
    if (!s) return true;

    var name = (String(rec.cat) + ' ' + String(rec.note || '')).toLowerCase();

    if (field === 'amount') return matchAmount(rec, s);
    if (field === 'name') return name.indexOf(s) >= 0;

    // 全部：输入的是纯数字，就当金额筛选（≥）；输入的是文字，就按名称模糊找。
    // 否则搜 "20" 会因为备注里的日期 "2026-09-23" 命中一大堆，等于没用。
    if (/^\d+(\.\d+)?$/.test(s)) return matchAmount(rec, s);
    return name.indexOf(s) >= 0;
  }

  function visibleRecords() {
    var r = getRange();
    var list = load();
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      if (!inRange(it, r)) continue;
      if (flowFilter !== 'all' && it.type !== flowFilter) continue;   // 收支筛选
      if (!matchQuery(it, searchQuery, searchField)) continue;
      out.push(it);
    }
    return out;
  }

  function recordDateSet() {
    var list = load(), set = {};
    for (var i = 0; i < list.length; i++) set[list[i].date] = true;
    return set;
  }

  // ---------- 渲染 ----------
  function renderSummary() {
    var r = getRange();
    var list = load();
    var exp = 0, inc = 0;
    for (var i = 0; i < list.length; i++) {
      if (list[i].counted === false || !inRange(list[i], r)) continue;
      if (list[i].type === 'income') inc += list[i].amount;
      else exp += list[i].amount;
    }

    var bal = inc - exp;            // 结余 = 收入 − 支出
    var base = periodBase();

    // 大数字跟着收支筛选走：选"全部"看结余、选"支出"看支出、选"收入"看收入；
    // 下面小字显示另外两项。
    var bigName, bigValue, rest;
    if (flowFilter === 'expense') {
      bigName = '支出'; bigValue = money(exp);
      rest = [['收入', money(inc)], ['结余', moneySigned(bal)]];
    } else if (flowFilter === 'income') {
      bigName = '收入'; bigValue = money(inc);
      rest = [['支出', money(exp)], ['结余', moneySigned(bal)]];
    } else {
      bigName = '结余'; bigValue = moneySigned(bal);
      rest = [['支出', money(exp)], ['收入', money(inc)]];
    }

    document.getElementById('sumLabel').textContent = base + bigName;
    document.getElementById('periodExpense').textContent = bigValue;

    var row = '';
    for (var k = 0; k < rest.length; k++) {
      row += '<span>' + rest[k][0] + '<b>' + rest[k][1] + '</b></span>';
    }
    document.getElementById('sumRow').innerHTML = row;

    document.getElementById('sumCard').classList.toggle('hide-amount', hideAmount);

    var btn = document.getElementById('toggleHide');
    btn.classList.toggle('on', hideAmount);
    btn.innerHTML = hideAmount
      ? SVG_EYE + '<span>显示</span>'
      : SVG_EYE_OFF + '<span>隐藏</span>';
  }

  function renderFilters() {
    var r = getRange();
    var txt = periodText(r);

    // 记录页和统计页各有一套筛选条，全部一起更新
    var spans = document.querySelectorAll('.js-ptext');
    for (var i = 0; i < spans.length; i++) spans[i].textContent = txt;

    var btns = document.querySelectorAll('.js-period button');
    for (var j = 0; j < btns.length; j++) {
      btns[j].classList.toggle('on', btns[j].getAttribute('data-period') === period);
    }

    var fbtns = document.querySelectorAll('.js-flow button');
    for (var k = 0; k < fbtns.length; k++) {
      fbtns[k].classList.toggle('on', fbtns[k].getAttribute('data-flow') === flowFilter);
    }

    var nexts = document.querySelectorAll('.js-next');
    for (var m = 0; m < nexts.length; m++) nexts[m].disabled = !canGoNext();
  }

  function renderList() {
    var list = visibleRecords();
    var wrap = document.getElementById('listWrap');

    if (!list.length) {
      var all = load();
      var msg = all.length
        ? '这个期间没有符合条件的记录<br>换个时间范围或清空搜索试试'
        : '还没有账目，点上面的「＋ 记一笔」<br>或者用右上角「导入」导入账单';
      wrap.innerHTML = '<div class="empty">' + msg + '</div>';
      return;
    }

    var groups = [], index = {};
    for (var i = 0; i < list.length; i++) {
      var rec = list[i];
      if (!index[rec.date]) {
        index[rec.date] = { date: rec.date, items: [], exp: 0, inc: 0 };
        groups.push(index[rec.date]);
      }
      index[rec.date].items.push(rec);
      if (rec.counted === false) continue;
      if (rec.type === 'income') index[rec.date].inc += rec.amount;
      else index[rec.date].exp += rec.amount;
    }

    var html = '';
    for (var g = 0; g < groups.length; g++) {
      var grp = groups[g];
      var sums = [];
      if (flowFilter !== 'income') sums.push('支出 ' + money(grp.exp));
      if (flowFilter !== 'expense' && grp.inc > 0) sums.push('收入 ' + money(grp.inc));
      html += '<div class="group">';
      html +=   '<div class="group-head"><span>' + dateLabel(grp.date) + '</span>'
             + '<b>' + sums.join('　') + '</b></div>';
      html +=   '<div class="group-card">';
      for (var j = 0; j < grp.items.length; j++) {
        var it = grp.items[j];
        var isIncome = it.type === 'income';
        var pend = pendingDelete === it.id;
        var subtitle = pend ? '再点一次就删除' : (rowSub(it) || '—');
        html += '<div class="rec' + (pend ? ' pending' : '') + '" data-id="' + it.id + '">'
              +   '<div class="rec-ico">' + iconOf(it.cat) + '</div>'
              +   '<div class="rec-mid">'
              +     '<div class="rec-name">' + esc(rowTitle(it)) + '</div>'
              +     '<div class="rec-sub">' + (it.counted === false ? '<strong class="skipped">不计统计</strong>' : '') + esc(subtitle) + '</div>'
              +   '</div>'
              +   '<div class="rec-amt' + (isIncome ? ' income' : '') + '">'
              +     (isIncome ? '+' : '-') + money(it.amount)
              +   '</div>'
              +   '<button class="rec-del" data-del="' + it.id + '">' + (pend ? '!' : '×') + '</button>'
              + '</div>';
      }
      html +=   '</div></div>';
    }
    wrap.innerHTML = html;
  }

  // ---------- 统计页 ----------
  var STAT_COLORS = ['#00BFA5', '#3B82F6', '#F59E0B', '#EF4444', '#8B5CF6',
                     '#10B981', '#EC4899', '#6366F1', '#14B8A6', '#F97316'];

  // "全部"时统计支出视角；选了"收入"就切成收入视角
  function statDirection() {
    return flowFilter === 'income' ? 'income' : 'expense';
  }

  function renderStats() {
    var r = getRange();
    var list = load();
    var want = statDirection();
    var isIncome = (want === 'income');
    var word = isIncome ? '收入' : '支出';

    var exp = 0, inc = 0;
    var byCat = {}, byPeer = {}, byDay = {}, byMonth = {}, tops = [];

    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      if (it.counted === false || !inRange(it, r)) continue;
      if (it.type === 'income') inc += it.amount; else exp += it.amount;
      if (it.type !== want) continue;

      byCat[it.cat] = (byCat[it.cat] || 0) + it.amount;
      var pn = it.peer || it.note || it.cat || '（无名称）';
      byPeer[pn] = (byPeer[pn] || 0) + it.amount;
      byDay[it.date] = (byDay[it.date] || 0) + it.amount;
      var mk = it.date.slice(0, 7);
      byMonth[mk] = (byMonth[mk] || 0) + it.amount;
      tops.push(it);
    }

    // ① 收支总览
    document.getElementById('ovExpense').textContent = money(exp);
    document.getElementById('ovIncome').textContent = money(inc);
    document.getElementById('ovBalance').textContent = moneySigned(inc - exp);

    // ② 分类占比
    var cats = [];
    for (var ck in byCat) if (byCat.hasOwnProperty(ck)) cats.push({ name: ck, value: byCat[ck] });
    cats.sort(function (a, b) { return b.value - a.value; });

    var total = 0;
    for (var ci = 0; ci < cats.length; ci++) total += cats[ci].value;

    document.getElementById('donutTitle').textContent = word + '分类占比';
    document.getElementById('donutSub').textContent = '总' + word;
    document.getElementById('donutTotal').textContent = money(total);

    var R = 44, CIRC = 2 * Math.PI * R, off = 0, arcs = '';
    if (total > 0) {
      for (var d = 0; d < cats.length; d++) {
        var len = cats[d].value / total * CIRC;
        arcs += '<circle cx="60" cy="60" r="' + R + '" fill="none"'
              + ' stroke="' + STAT_COLORS[d % STAT_COLORS.length] + '"'
              + ' stroke-width="17"'
              + ' stroke-dasharray="' + len.toFixed(2) + ' ' + (CIRC - len).toFixed(2) + '"'
              + ' stroke-dashoffset="' + (-off).toFixed(2) + '"></circle>';
        off += len;
      }
    } else {
      arcs = '<circle cx="60" cy="60" r="' + R + '" fill="none" stroke="#EFEFF3" stroke-width="17"></circle>';
    }
    document.getElementById('donutSvg').innerHTML =
      '<svg class="donut-svg" viewBox="0 0 120 120"><g transform="rotate(-90 60 60)">' + arcs + '</g></svg>';

    var lg = '';
    if (!cats.length) {
      lg = '<div class="stat-empty">这个期间没有' + word + '记录</div>';
    } else {
      for (var l = 0; l < cats.length; l++) {
        lg += '<div class="legend-row">'
            +   '<i class="legend-dot" style="background:' + STAT_COLORS[l % STAT_COLORS.length] + '"></i>'
            +   '<span class="legend-name">' + esc(cats[l].name) + '</span>'
            +   '<span class="legend-pct">' + (cats[l].value / total * 100).toFixed(1) + '%</span>'
            +   '<span class="legend-amt">' + money(cats[l].value) + '</span>'
            + '</div>';
      }
    }
    document.getElementById('catLegend').innerHTML = lg;

    // ③ 对方排行 Top 5
    var peers = [];
    for (var pk in byPeer) if (byPeer.hasOwnProperty(pk)) peers.push({ name: pk, value: byPeer[pk] });
    peers.sort(function (a, b) { return b.value - a.value; });
    peers = peers.slice(0, 5);

    document.getElementById('peerTitle').textContent =
      (isIncome ? '收入来源' : '花钱最多的对方') + ' Top 5';

    var pr = '';
    if (!peers.length) {
      pr = '<div class="stat-empty">没有数据</div>';
    } else {
      var maxP = peers[0].value || 1;
      for (var q = 0; q < peers.length; q++) {
        var w = Math.max(3, Math.round(peers[q].value / maxP * 100));
        pr += '<div class="rank-row">'
            +   '<div class="rank-top"><span class="rank-name">' + esc(peers[q].name) + '</span>'
            +   '<span class="rank-amt">' + money(peers[q].value) + '</span></div>'
            +   '<div class="rank-bar"><i style="width:' + w + '%"></i></div>'
            + '</div>';
      }
    }
    document.getElementById('peerRank').innerHTML = pr;

    // ④ 趋势（日视图不显示，一天看不出趋势）
    var bars = [];
    if (period === 'year') {
      for (var m = 0; m < 12; m++) {
        bars.push({ label: (m + 1), value: byMonth[r.s.getFullYear() + '-' + pad(m + 1)] || 0 });
      }
    } else if (period === 'week' || period === 'month') {
      var cur = new Date(r.s);
      while (ymd(cur) <= r.end) {
        bars.push({ label: cur.getDate(), value: byDay[ymd(cur)] || 0 });
        cur.setDate(cur.getDate() + 1);
      }
    }

    var tcard = document.getElementById('trendCard');
    if (!bars.length) {
      tcard.style.display = 'none';
    } else {
      tcard.style.display = '';
      document.getElementById('trendTitle').textContent =
        word + '趋势（' + (period === 'year' ? '按月' : '按天') + '）';

      var maxB = 0;
      for (var b = 0; b < bars.length; b++) if (bars[b].value > maxB) maxB = bars[b].value;

      var th = '';
      for (var t = 0; t < bars.length; t++) {
        var hh = maxB > 0 ? Math.round(bars[t].value / maxB * 100) : 0;
        th += '<div class="trend-col">'
            +   '<div class="trend-bar-wrap"><div class="trend-bar" style="height:' + hh + '%"></div></div>'
            +   '<span>' + bars[t].label + '</span>'
            + '</div>';
      }
      document.getElementById('trendChart').innerHTML = th;
    }

    // ⑤ 最大单笔 Top 5
    tops.sort(function (a, b) { return b.amount - a.amount; });
    tops = tops.slice(0, 5);

    var tl = '';
    if (!tops.length) {
      tl = '<div class="stat-empty">没有数据</div>';
    } else {
      for (var z = 0; z < tops.length; z++) {
        var tt = tops[z];
        tl += '<div class="top-row">'
            +   '<div class="top-idx">' + (z + 1) + '</div>'
            +   '<div class="top-mid">'
            +     '<div class="top-name">' + esc(rowTitle(tt)) + '</div>'
            +     '<div class="top-sub">' + esc(rowSub(tt) || '—') + ' · ' + dateLabel(tt.date) + '</div>'
            +   '</div>'
            +   '<div class="top-amt">' + (isIncome ? '+' : '-') + money(tt.amount) + '</div>'
            + '</div>';
      }
    }
    document.getElementById('topList').innerHTML = tl;
  }

  function render() {
    renderSummary();
    renderFilters();
    renderList();
    renderStats();
    renderBackupInfo();
  }

  // ---------- 提示条 ----------
  var toastTimer = null;
  function toast(msg, ms) {
    var el = document.getElementById('toast');
    el.innerHTML = msg;
    el.classList.add('on');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('on'); }, ms || 2800);
  }

  // ============================================================
  //  账单导入
  // ============================================================

  // ---- 编码识别 ----
  // 工行的 csv 是 UTF-8（带 BOM），支付宝的是 GBK。
  // 先用严格 UTF-8 试；解不出来就说明是 GBK。
  function decodeBytes(bytes) {
    if (bytes.length >= 3 && bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) {
      return new TextDecoder('utf-8').decode(bytes.subarray(3));
    }
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch (e) {
      try { return new TextDecoder('gbk').decode(bytes); }
      catch (e2) { return new TextDecoder('utf-8').decode(bytes); }
    }
  }

  // ---- CSV ----
  function splitCsvLine(line) {
    var out = [], cur = '', inQ = false;
    for (var i = 0; i < line.length; i++) {
      var c = line.charAt(i);
      if (inQ) {
        if (c === '"') {
          if (line.charAt(i + 1) === '"') { cur += '"'; i++; }
          else { inQ = false; }
        } else { cur += c; }
      } else {
        if (c === '"') { inQ = true; }
        else if (c === ',') { out.push(cur); cur = ''; }
        else { cur += c; }
      }
    }
    out.push(cur);
    return out;
  }

  function toRows(text) {
    var lines = String(text).split(/\r?\n/);
    var rows = [];
    for (var i = 0; i < lines.length; i++) {
      if (!lines[i].replace(/\s/g, '')) continue;
      rows.push(splitCsvLine(lines[i]));
    }
    return rows;
  }

  // 找表头在第几行
  function findHeader(rows, mustHave) {
    for (var i = 0; i < rows.length; i++) {
      var joined = rows[i].join('|');
      var ok = true;
      for (var k = 0; k < mustHave.length; k++) {
        if (joined.indexOf(mustHave[k]) < 0) { ok = false; break; }
      }
      if (ok) return i;
    }
    return -1;
  }

  function colIndex(head, key) {
    for (var i = 0; i < head.length; i++) {
      if (String(head[i]).replace(/\s/g, '').indexOf(key) >= 0) return i;
    }
    return -1;
  }

  function num(s) {
    var v = parseFloat(String(s == null ? '' : s).replace(/[¥￥,,\s元]/g, ''));
    return isNaN(v) ? 0 : Math.round(v * 100) / 100;
  }

  function isIncomeText(io) {
    var t = String(io || '');
    return t.indexOf('收') >= 0 && t.indexOf('支') < 0;
  }

  // Excel 把日期存成"从 1900-01-01 起的天数"（比如 46289.72 = 2026-09-24 17:16）。
  // xlsx 里的时间列几乎都是这个格式，必须转换，否则整列读不出来。
  function excelDateToYmd(v) {
    var n = parseFloat(v);
    if (isNaN(n) || n <= 0 || n > 200000) return '';
    var days = Math.floor(n);
    var d = new Date(Date.UTC(1899, 11, 30) + days * 86400000);
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
  }

  // 时间列可能是 'YYYY-MM-DD HH:mm:ss' 字符串，也可能是 Excel 序列号，两种都认
  function toYmd(v) {
    var s = String(v == null ? '' : v).trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    if (/^\d+(\.\d+)?$/.test(s)) return excelDateToYmd(s);
    return '';
  }

  // Excel 序列号的小数部分就是"当天的几点"
  function excelSerialToTime(v) {
    var n = parseFloat(v);
    if (isNaN(n)) return '';
    var secs = Math.round((n - Math.floor(n)) * 86400);
    if (secs >= 86400) secs = 86399;
    return pad(Math.floor(secs / 3600)) + ':' + pad(Math.floor((secs % 3600) / 60)) + ':' + pad(secs % 60);
  }

  // 时间列 → 'HH:mm:ss'。三种来源格式各不相同，统一在这里处理。
  function toClock(v) {
    var s = String(v == null ? '' : v).trim();
    var m = s.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
    if (m) return pad(parseInt(m[1], 10)) + ':' + m[2] + ':' + (m[3] || '00');
    if (/^\d+(\.\d+)?$/.test(s)) return excelSerialToTime(s);
    return '';
  }

  function nowClock() {
    var d = new Date();
    return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
  }

  // 记录 → 精确到毫秒的时间戳（用来判断"1 分钟内"）
  function recordMs(rec) {
    if (!rec || !rec.date) return null;
    var t = rec.time || '';
    if (!/^\d{2}:\d{2}/.test(t)) return null;
    var d = parseYmd(rec.date);
    d.setHours(parseInt(t.slice(0, 2), 10), parseInt(t.slice(3, 5), 10),
               parseInt(t.slice(6, 8), 10) || 0, 0);
    return d.getTime();
  }

  function recTimeText(rec) {
    var s = rec.date ? dateLabel(rec.date) : '';
    if (rec.time) s += ' ' + rec.time.slice(0, 5);
    return s;
  }

  // ---- 工商银行 ----
  // 表头: 序号,交易日期,交易时间,收/支,金额（元）
  function parseIcbc(rows) {
    var hi = findHeader(rows, ['交易日期', '交易时间']);
    if (hi < 0) throw new Error('没找到工行表头（应有「交易日期、交易时间」）');
    var head = rows[hi];
    var iDate = colIndex(head, '交易日期'), iTime = colIndex(head, '交易时间');
    var iIO = colIndex(head, '收'), iAmt = colIndex(head, '金额');
    if (iDate < 0 || iAmt < 0) throw new Error('工行表头列名对不上');

    var out = [];
    for (var i = hi + 1; i < rows.length; i++) {
      var r = rows[i];
      var date = String(r[iDate] || '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      var amt = num(r[iAmt]);
      if (amt <= 0) continue;
      var inc = isIncomeText(r[iIO]);
      out.push({
        type: inc ? 'income' : 'expense',
        amount: amt,
        date: date,
        time: toClock(r[iTime]),
        peer: '',                    // 工行流水没有"交易对方"这一列
        note: '工商银行',
        cat: guessCat('工商银行', inc)
      });
    }
    return out;
  }

  // ---- 支付宝 ----
  // 表头: 交易时间,交易分类,交易对方,对方账号,商品说明,收/支,金额,...
  function parseAlipay(rows) {
    var hi = findHeader(rows, ['交易时间', '商品说明', '收/支']);
    if (hi < 0) throw new Error('没找到支付宝表头（应有「交易时间、商品说明、收/支」）');
    var head = rows[hi];
    var iTime = colIndex(head, '交易时间'), iCat = colIndex(head, '交易分类');
    var iTo = colIndex(head, '交易对方'), iDesc = colIndex(head, '商品说明');
    var iIO = colIndex(head, '收/支'), iAmt = colIndex(head, '金额');

    var out = [];
    for (var i = hi + 1; i < rows.length; i++) {
      var r = rows[i];
      if (r.length < 7) continue;
      var io = String(r[iIO] || '').trim();
      if (io === '' || io === '不计收支' || io === '/') continue;
      var amt = num(r[iAmt]);
      if (amt <= 0) continue;
      var t = toYmd(r[iTime]);
      if (!t) continue;
      var inc = isIncomeText(io);
      var desc = String(r[iDesc] || '').trim();
      out.push({
        type: inc ? 'income' : 'expense',
        amount: amt,
        date: t,
        time: toClock(r[iTime]),
        peer: String(r[iTo] || '').trim(),        // 交易对方
        note: desc,
        cat: guessCat(String(r[iCat] || '') + ' ' + String(r[iTo] || '') + ' ' + desc, inc)
      });
    }
    return out;
  }

  // ---- 微信 ----
  // 表头: 交易时间,交易类型,交易对方,商品,收/支,金额(元),...
  function parseWechat(rows) {
    var hi = findHeader(rows, ['交易时间', '商品', '收/支']);
    if (hi < 0) throw new Error('没找到微信表头（应有「交易时间、商品、收/支」）');
    var head = rows[hi];
    var iTime = colIndex(head, '交易时间'), iType = colIndex(head, '交易类型');
    var iTo = colIndex(head, '交易对方'), iGoods = colIndex(head, '商品');
    var iIO = colIndex(head, '收/支'), iAmt = colIndex(head, '金额');

    var out = [];
    for (var i = hi + 1; i < rows.length; i++) {
      var r = rows[i];
      if (!r || r.length < 6) continue;
      var io = String(r[iIO] || '').trim();
      if (io === '' || io === '中性交易' || io === '/') continue;
      var amt = num(r[iAmt]);
      if (amt <= 0) continue;
      var t = toYmd(r[iTime]);          // 微信的是 Excel 序列号，要转换
      if (!t) continue;
      var inc = isIncomeText(io);
      var goods = String(r[iGoods] || '').trim();
      if (!goods || goods === '/') goods = String(r[iTo] || '').trim();
      out.push({
        type: inc ? 'income' : 'expense',
        amount: amt,
        date: t,
        time: toClock(r[iTime]),
        peer: String(r[iTo] || '').trim(),        // 交易对方
        note: goods,
        cat: guessCat(String(r[iType] || '') + ' ' + goods + ' ' + String(r[iTo] || ''), inc)
      });
    }
    return out;
  }

  // ---- xlsx 解压读取 ----
  // xlsx 本质是个 zip。用浏览器自带的 DecompressionStream 解 deflate，
  // 不需要任何第三方库。
  function colToIndex(letters) {
    var n = 0;
    for (var i = 0; i < letters.length; i++) {
      n = n * 26 + (letters.charCodeAt(i) - 64);
    }
    return n - 1;
  }

  function readZipEntry(bytes, wantName) {
    var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

    // 从尾部找 ZIP 中央目录结束标记
    var eocd = -1;
    var lowest = Math.max(0, bytes.length - 66000);
    for (var i = bytes.length - 22; i >= lowest; i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) return Promise.reject(new Error('这不是标准的 xlsx 文件'));

    var count = dv.getUint16(eocd + 10, true);
    var p = dv.getUint32(eocd + 16, true);

    for (var k = 0; k < count; k++) {
      if (p + 46 > bytes.length) break;
      if (dv.getUint32(p, true) !== 0x02014b50) break;

      var method = dv.getUint16(p + 10, true);
      var compSize = dv.getUint32(p + 20, true);
      var nameLen = dv.getUint16(p + 28, true);
      var extraLen = dv.getUint16(p + 30, true);
      var cmtLen = dv.getUint16(p + 32, true);
      var localOff = dv.getUint32(p + 42, true);
      var entryName = new TextDecoder('utf-8').decode(bytes.subarray(p + 46, p + 46 + nameLen));

      if (entryName === wantName) {
        var lNameLen = dv.getUint16(localOff + 26, true);
        var lExtraLen = dv.getUint16(localOff + 28, true);
        var start = localOff + 30 + lNameLen + lExtraLen;
        var data = bytes.subarray(start, start + compSize);

        if (method === 0) {
          return Promise.resolve(new TextDecoder('utf-8').decode(data));
        }
        var stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
        return new Response(stream).arrayBuffer().then(function (buf) {
          return new TextDecoder('utf-8').decode(new Uint8Array(buf));
        });
      }
      p += 46 + nameLen + extraLen + cmtLen;
    }
    return Promise.resolve(null);
  }

  function readXlsxRows(bytes) {
    return Promise.all([
      readZipEntry(bytes, 'xl/sharedStrings.xml'),
      readZipEntry(bytes, 'xl/worksheets/sheet1.xml')
    ]).then(function (res) {
      var sharedXml = res[0], sheetXml = res[1];
      if (!sheetXml) throw new Error('xlsx 里找不到工作表');

      var shared = [];
      if (sharedXml) {
        var sdoc = new DOMParser().parseFromString(sharedXml, 'application/xml');
        var sis = sdoc.getElementsByTagName('si');
        for (var i = 0; i < sis.length; i++) shared.push(sis[i].textContent || '');
      }

      var doc = new DOMParser().parseFromString(sheetXml, 'application/xml');
      var rowNodes = doc.getElementsByTagName('row');
      var rows = [];
      for (var r = 0; r < rowNodes.length; r++) {
        var cells = rowNodes[r].getElementsByTagName('c');
        var line = [];
        for (var c = 0; c < cells.length; c++) {
          var cell = cells[c];
          var ref = cell.getAttribute('r') || '';
          var letters = ref.replace(/[^A-Za-z]/g, '').toUpperCase();
          var ci = letters ? colToIndex(letters) : c;
          var type = cell.getAttribute('t');
          var vNode = cell.getElementsByTagName('v')[0];
          var val = '';
          if (type === 's' && vNode) val = shared[parseInt(vNode.textContent, 10)] || '';
          else if (vNode) val = vNode.textContent || '';
          if (ci >= 0) line[ci] = val;
        }
        rows.push(line);
      }
      return rows;
    });
  }

  // ---- 导入落地 ----
  // 三层去重：
  //   ① 日期+金额+备注 完全相同  → 直接跳过，不用问
  //   ② 金额相同 + 时间相差 1 分钟内 → 弹窗让用户定夺
  //      （跨来源重复：比如用支付宝绑工行卡付款，两边都会记一笔）
  //   ③ 其余 → 直接导入

  function makeRecord(r) {
    var rec = {
      id: newId(),
      type: r.type,
      counted: r.counted !== false,
      amount: r.amount,
      cat: r.cat,
      peer: r.peer || '',          // 交易对方
      note: r.note || '',
      date: r.date,
      time: r.time || ''
    };
    rec.ts = recordMs(rec) || Date.now();
    return rec;
  }

  // id 必须绝对唯一。之前只用 时间戳+随机数，批量导入时偶尔会撞车，
  // 一撞车「删除」「押金配对」就会按 id 误伤到另一条记录。
  var idSeq = 0;
  function newId() {
    idSeq++;
    return 'r' + Date.now().toString(36) + idSeq.toString(36)
         + Math.floor(Math.random() * 100000).toString(36);
  }

  function sortList(list) {
    list.sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      return (recordMs(b) || b.ts || 0) - (recordMs(a) || a.ts || 0);
    });
  }

  // 在已有记录里找"金额相同 + 时间在 1 分钟内"的那条
  function findConflict(list, rec) {
    var ms = recordMs(rec);
    if (ms == null) return null;                  // 新记录没有时间，不做时间判断
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (e.type !== rec.type) continue;
      if (Math.abs(e.amount - rec.amount) > 0.001) continue;
      var ems = recordMs(e);
      if (ems == null) continue;                  // 老记录没有时间，跳过
      if (Math.abs(ms - ems) <= 60000) return e;  // 1 分钟内
    }
    return null;
  }

  var dupQueue = [];
  var dupStat = { added: 0, skipped: 0, keptOld: 0, droppedOld: 0, keptBoth: 0, deposits: 0 };

  function resetDupStat() {
    dupStat = { added: 0, skipped: 0, keptOld: 0, droppedOld: 0, keptBoth: 0, deposits: 0 };
    dupQueue = [];
  }

  // ---- 押金 / 退款识别 ----
  // 两种典型情况：
  //   押金：租东西先付押金，当天原路退回
  //   退款：下单付了钱，过一两天商家退回来（比如订票失败自动退）
  // 共同特征：同一个「交易对方」、同样金额、一收一支。
  // 注意：不能要求"备注也一样" —— 退款那笔的备注经常不同
  //       （比如付款是"12306消费"，退款是"中铁网络"）。
  // 规则：同对方 + 同金额 + 一收一支 + 日期相差不超过 7 天 → 两条都去掉。
  var REFUND_WINDOW_DAYS = 7;

  function removeDepositPairs(list) {
    var used = {};
    var removed = [];
    var win = REFUND_WINDOW_DAYS * 86400000;

    for (var i = 0; i < list.length; i++) {
      var a = list[i];
      if (used[a.id]) continue;
      if (!a.peer) continue;                        // 没有交易对方就不判断
      var ams = recordMs(a);

      for (var j = i + 1; j < list.length; j++) {
        var b = list[j];
        if (used[b.id]) continue;
        if (b.peer !== a.peer) continue;            // 必须是同一个交易对方
        if (b.type === a.type) continue;            // 必须一收一支
        if (Math.abs(b.amount - a.amount) > 0.005) continue;

        var bms = recordMs(b);
        if (ams != null && bms != null && Math.abs(ams - bms) > win) continue;

        used[a.id] = true;
        used[b.id] = true;
        removed.push({ peer: a.peer, amount: a.amount, d1: a.date, d2: b.date });
        break;
      }
    }

    if (!removed.length) return { list: list, removed: [] };
    var out = [];
    for (var k = 0; k < list.length; k++) {
      if (!used[list[k].id]) out.push(list[k]);
    }
    return { list: out, removed: removed };
  }

  function importRecords(recs) {
    var list = load();

    // ① 完全相同的直接跳过（日期+时间+金额+备注 四项全一样）
    //    注意：时间也要算进去。否则"同一天、同金额、同备注、但时间不同"
    //    的两笔会被误判成同一笔。
    function exactKey(o) {
      return o.date + '|' + (o.time || '') + '|' + o.amount + '|' + (o.note || '');
    }

    var exact = {};
    for (var i = 0; i < list.length; i++) {
      exact[exactKey(list[i])] = true;
    }

    var fresh = [], conflicts = [];
    for (var j = 0; j < recs.length; j++) {
      var r = recs[j];
      var key = exactKey(r);
      if (exact[key]) { dupStat.skipped++; continue; }
      exact[key] = true;

      var hit = findConflict(list, r);             // ② 金额相同 + 时间在 1 分钟内
      if (hit) conflicts.push({ oldRec: hit, newRec: r });
      else fresh.push(r);
    }

    // 不冲突的先入库
    for (var k = 0; k < fresh.length; k++) list.push(makeRecord(fresh[k]));
    dupStat.added = fresh.length;

    // 押金配对：同一天 + 同对方 + 同金额 的一收一支 → 两条都去掉
    var dep = removeDepositPairs(list);
    list = dep.list;
    dupStat.deposits = dep.removed.length;

    sortList(list);
    save(list);
    render();

    // ③ 冲突的一条一条问
    dupQueue = conflicts;
    if (conflicts.length) showNextDup();
    else finishImport();
  }

  // ---- 疑似重复确认弹窗 ----
  function showNextDup() {
    if (!dupQueue.length) {
      document.getElementById('dupMask').classList.remove('on');
      finishImport();
      return;
    }

    var c = dupQueue[0];
    var o = c.oldRec, n = c.newRec;
    function sign(r) { return (r.type === 'income' ? '+' : '-') + money(r.amount); }

    document.getElementById('dupCount').textContent = '还有 ' + dupQueue.length + ' 条待确认';

    document.getElementById('dupOldAmt').textContent = sign(o);
    document.getElementById('dupOldTime').textContent = recTimeText(o);
    document.getElementById('dupOldNote').textContent = o.note || '（没有名称）';
    document.getElementById('dupOldNote').className = 'dup-note' + (o.note ? '' : ' empty');

    document.getElementById('dupNewAmt').textContent = sign(n);
    document.getElementById('dupNewTime').textContent = recTimeText(n);
    document.getElementById('dupNewNote').textContent = n.note || '（没有名称）';
    document.getElementById('dupNewNote').className = 'dup-note' + (n.note ? '' : ' empty');

    document.getElementById('dupMask').classList.add('on');

    // 弹窗出现时把"正在解析…"的提示条收掉，免得两个叠在一起
    document.getElementById('toast').classList.remove('on');
    if (toastTimer) { clearTimeout(toastTimer); toastTimer = null; }
  }

  function resolveDup(action) {
    var c = dupQueue.shift();
    if (!c) { showNextDup(); return; }

    var list = load();

    if (action === 'keepOld') {
      // 保留原本的 → 新导入的这条丢掉
      dupStat.keptOld++;

    } else if (action === 'dropOld') {
      // 删除原本的 → 用新导入的这条替换
      var next = [];
      for (var i = 0; i < list.length; i++) {
        if (list[i].id !== c.oldRec.id) next.push(list[i]);
      }
      next.push(makeRecord(c.newRec));
      sortList(next);
      save(next);
      dupStat.droppedOld++;

    } else {
      // 全部保留
      list.push(makeRecord(c.newRec));
      sortList(list);
      save(list);
      dupStat.keptBoth++;
    }

    render();
    showNextDup();
  }

  function finishImport() {
    var lines = [];

    if (dupStat.added) lines.push('新增 <b>' + dupStat.added + '</b> 条');
    if (dupStat.skipped) {
      lines.push('已有 <b>' + dupStat.skipped + '</b> 条完全一样（日期+时间+金额+备注），未重复记账');
    }
    if (dupStat.keptOld) lines.push('保留原本的 ' + dupStat.keptOld + ' 条');
    if (dupStat.droppedOld) lines.push('换成新导入的 ' + dupStat.droppedOld + ' 条');
    if (dupStat.keptBoth) lines.push('两条都留 ' + dupStat.keptBoth + ' 条');
    if (dupStat.deposits) {
      lines.push('识别为押金/退款，成对去除 <b>' + dupStat.deposits + '</b> 对（' + (dupStat.deposits * 2) + ' 条）');
    }

    if (!lines.length) lines.push('没有可以导入的记录');

    toast('导入结果<br>' + lines.join('<br>'), 5200);
    resetDupStat();
  }

  // ---- 文件选择与解析 ----
  var pendingSource = null;
  var pickerTarget = 'period';     // period | edit —— 日期选择器选完之后给谁
  var editing = null;              // 正在修改的记录（工作副本）

  function pickFileFor(source) {
    pendingSource = source;
    var input = document.getElementById('fileInput');
    input.value = '';
    input.click();
  }

  function handleFile(source, file) {
    toast('正在解析「' + esc(file.name) + '」…', 30000);

    return file.arrayBuffer().then(function (buf) {
      var bytes = new Uint8Array(buf);
      var isZip = bytes.length > 2 && bytes[0] === 0x50 && bytes[1] === 0x4B;

      if (source === 'icbc') {
        return parseIcbc(toRows(decodeBytes(bytes)));

      } else if (source === 'alipay') {
        return parseAlipay(toRows(decodeBytes(bytes)));

      } else {
        // 微信：可能是 xlsx，也可能是 csv，两种都认
        if (isZip) return readXlsxRows(bytes).then(parseWechat);
        return Promise.resolve(parseWechat(toRows(decodeBytes(bytes))));
      }
    }).then(function (recs) {
      if (!recs || !recs.length) {
        toast('没解析出记录<br>确认一下是不是这个来源的账单文件');
        return;
      }
      resetDupStat();
      importRecords(recs);
    }).catch(function (e) {
      toast('导入失败：' + esc((e && e.message) ? e.message : e));
    });
  }

  // ---------- 日期选择器 ----------
  function pickerPeriod() { return pickerTarget === 'period' ? period : 'day'; }
  function pickerCanNext() {
    var now = new Date();
    if (pickerPeriod() === 'month' || pickerPeriod() === 'year') return pkYear < now.getFullYear();
    return pkYear < now.getFullYear() || (pkYear === now.getFullYear() && pkMonth < now.getMonth());
  }

  function renderPicker() {
    var body = document.getElementById('pickerBody');
    var title = document.getElementById('pkTitle');
    var today = todayStr();
    var has = recordDateSet();
    var isYear = (pickerPeriod() === 'year');
    // 修改记录时，高亮的是那条记录的日期；记账时高亮的是 addDate；平时高亮的是当前筛选期间
    var selDate = (pickerTarget === 'edit' && editing) ? editing.date
              : (pickerTarget === 'add') ? addDate
              : null;
    var selRange = selDate ? computeRange(parseYmd(selDate), pickerPeriod()) : getRange();

    title.textContent = isYear
      ? '选择年份'
      : (pickerPeriod() === 'month' ? pkYear + '年' : pkYear + '年' + (pkMonth + 1) + '月');
    document.getElementById('pkPrev').disabled = isYear;
    document.getElementById('pkNext').disabled = isYear || !pickerCanNext();

    // 年：只列年份（最近 12 年）
    if (isYear) {
      var nowY = new Date().getFullYear();
      var curY = selRange.s.getFullYear();
      var hy = '<div class="month-grid">';
      for (var y = nowY; y > nowY - 12; y--) {
        var cy = 'month-cell';
        if (y === curY) cy += ' sel';
        var hasY = false;
        for (var ky in has) {
          if (has.hasOwnProperty(ky) && ky.slice(0, 4) === String(y)) { hasY = true; break; }
        }
        hy += '<div class="' + cy + '" data-year="' + y + '">' + y + '年'
            + (hasY ? '<i class="dot"></i>' : '') + '</div>';
      }
      hy += '</div>';
      body.innerHTML = hy;
      return;
    }

    // 天：完整日历
    if (pickerPeriod() === 'day') {
      var first = new Date(pkYear, pkMonth, 1);
      var startDow = first.getDay();
      var days = new Date(pkYear, pkMonth + 1, 0).getDate();
      var wd = ['日', '一', '二', '三', '四', '五', '六'];

      var h = '<div class="cal-grid">';
      for (var w = 0; w < 7; w++) h += '<div class="cal-wd">' + wd[w] + '</div>';
      for (var b = 0; b < startDow; b++) h += '<div class="cal-cell blank"></div>';
      for (var d = 1; d <= days; d++) {
        var ds = pkYear + '-' + pad(pkMonth + 1) + '-' + pad(d);
        var cls = 'cal-cell';
        if (ds > today) cls += ' future';
        if (ds === today) cls += ' today';
        if (ds === (selDate || ymd(anchor))) cls += ' sel';
        h += '<div class="' + cls + '" data-day="' + ds + '">' + d
           + (has[ds] ? '<i class="dot"></i>' : '') + '</div>';
      }
      h += '</div>';
      body.innerHTML = h;
      return;
    }

    // 周：一周一行
    if (pickerPeriod() === 'week') {
      var f2 = new Date(pkYear, pkMonth, 1);
      var dow2 = (f2.getDay() + 6) % 7;
      var cur = new Date(f2); cur.setDate(f2.getDate() - dow2);
      var lastDay = new Date(pkYear, pkMonth + 1, 0);
      var curStart = selRange.start;

      var h2 = '';
      while (cur <= lastDay) {
        var we = new Date(cur); we.setDate(we.getDate() + 6);
        var ws = ymd(cur);
        var cls2 = 'week-row';
        if (ws > today) cls2 += ' future';
        if (ws === curStart) cls2 += ' sel';

        var hasRec = false;
        for (var t = new Date(cur); t <= we; t.setDate(t.getDate() + 1)) {
          if (has[ymd(t)]) { hasRec = true; break; }
        }

        h2 += '<div class="' + cls2 + '" data-week="' + ws + '">'
            +   (cur.getMonth() + 1) + '月' + cur.getDate() + '日 - '
            +   (we.getMonth() + 1) + '月' + we.getDate() + '日'
            +   (hasRec ? '<i class="dot"></i>' : '') + '</div>';
        cur.setDate(cur.getDate() + 7);
      }
      body.innerHTML = h2;
      return;
    }

    // 月：12 个月
    var curYM = today.slice(0, 7);
    var curM = selRange.start.slice(0, 7);
    var h3 = '<div class="month-grid">';
    for (var m = 0; m < 12; m++) {
      var ym = pkYear + '-' + pad(m + 1);
      var cls3 = 'month-cell';
      if (ym > curYM) cls3 += ' future';
      if (ym === curM) cls3 += ' sel';

      var hasM = false;
      for (var key in has) {
        if (has.hasOwnProperty(key) && key.slice(0, 7) === ym) { hasM = true; break; }
      }
      h3 += '<div class="' + cls3 + '" data-month="' + m + '">' + (m + 1) + '月'
          + (hasM ? '<i class="dot"></i>' : '') + '</div>';
    }
    h3 += '</div>';
    body.innerHTML = h3;
  }

  function openPicker() {
    var base = (pickerTarget === 'edit' && editing) ? parseYmd(editing.date)
             : (pickerTarget === 'add') ? parseYmd(addDate)
             : anchor;
    pkYear = base.getFullYear();
    pkMonth = base.getMonth();
    renderPicker();
    document.getElementById('pickerMask').classList.add('on');
  }
  function closePicker() {
    document.getElementById('pickerMask').classList.remove('on');
    pickerTarget = 'period';
  }

  // ---------- 记账弹层 ----------
  var curType = 'expense';
  var addDate = todayStr();     // 记账时选择的日期，默认今天

  function openSheet() {
    document.getElementById('addCount').checked = true;
    addDate = todayStr();       // 每次打开都重置为今天
    document.getElementById('amount').value = '';
    document.getElementById('note').value = '';
    document.getElementById('addDate').textContent = addDate;
    document.getElementById('tip').textContent = '';
    document.getElementById('mask').classList.add('on');
  }
  function closeSheet() {
    document.getElementById('mask').classList.remove('on');
  }

  // ---------- 修改记录 ----------
  function openEdit(rec) {
    editing = {
      id: rec.id, type: rec.type, amount: rec.amount, cat: rec.cat,
      peer: rec.peer || '', note: rec.note || '',
      date: rec.date, time: rec.time || ''
    };
    document.getElementById('editAmount').value = Number(rec.amount).toFixed(2);
    document.getElementById('editPeer').value = rec.peer || '';
    document.getElementById('editNote').value = rec.note || '';
    document.getElementById('editCount').checked = rec.counted !== false;
    document.getElementById('editDate').textContent = rec.date;
    document.getElementById('editTip').textContent = '';
    renderEditSeg();
    renderEditCats();
    document.getElementById('editMask').classList.add('on');
  }

  function renderEditSeg() {
    var btns = document.querySelectorAll('#editSeg button');
    for (var i = 0; i < btns.length; i++) {
      btns[i].classList.toggle('on', btns[i].getAttribute('data-type') === editing.type);
    }
  }

  function renderEditCats() {
    var arr = (CAT_LIST[editing.type] || CAT_LIST.expense).slice();
    if (editing.cat && arr.indexOf(editing.cat) < 0) arr.push(editing.cat);
    var html = '';
    for (var i = 0; i < arr.length; i++) {
      html += '<button class="cat' + (arr[i] === editing.cat ? ' on' : '') + '" data-cat="' + arr[i] + '">'
            + iconOf(arr[i]) + ' ' + arr[i] + '</button>';
    }
    document.getElementById('editCats').innerHTML = html;
  }

  function closeEdit() {
    document.getElementById('editMask').classList.remove('on');
    editing = null;
  }

  function saveEdit() {
    if (!editing) return;
    var raw = (document.getElementById('editAmount').value || '').trim();
    var amt = parseFloat(raw);
    var tip = document.getElementById('editTip');

    if (!raw || isNaN(amt) || amt <= 0) { tip.textContent = '请输入大于 0 的金额'; return; }
    if (amt > 99999999) { tip.textContent = '金额太大了'; return; }

    var list = load();
    var found = null;
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === editing.id) {
        list[i].counted = document.getElementById('editCount').checked;
        list[i].type = editing.type;
        list[i].amount = Math.round(amt * 100) / 100;
        list[i].cat = editing.cat;
        list[i].peer = (document.getElementById('editPeer').value || '').trim();
        list[i].note = (document.getElementById('editNote').value || '').trim();
        list[i].date = editing.date;
        found = list[i];
        break;
      }
    }
    if (!found) { closeEdit(); return; }

    sortList(list);
    save(list);
    closeEdit();
    render();
    toast('已保存修改');
  }

  function deleteEditing() {
    if (!editing) return;
    var label = editing.peer || editing.note || editing.cat || '这条记录';
    var list = load();
    var next = [];
    for (var i = 0; i < list.length; i++) { if (list[i].id !== editing.id) next.push(list[i]); }
    save(next);
    closeEdit();
    render();
    toast('已删除「' + esc(label) + '」');
  }

  // ---------- 事件 ----------
  document.querySelector('.tabs').onclick = function (e) {
    var btn = e.target.closest ? e.target.closest('.tab') : null;
    if (!btn) return;
    var tabs = document.querySelectorAll('.tab');
    for (var i = 0; i < tabs.length; i++) { tabs[i].classList.remove('on'); }
    btn.classList.add('on');
    var pages = document.querySelectorAll('.page');
    for (var j = 0; j < pages.length; j++) { pages[j].classList.remove('on'); }
    document.getElementById('page-' + btn.getAttribute('data-tab')).classList.add('on');
  };

  // 时间粒度切换（记录页和统计页各有一套）
  var periodSegs = document.querySelectorAll('.js-period');
  for (var ps = 0; ps < periodSegs.length; ps++) {
    periodSegs[ps].onclick = function (e) {
      var btn = e.target.closest ? e.target.closest('button') : null;
      if (!btn) return;
      period = btn.getAttribute('data-period');
      anchor = new Date();
      render();
    };
  }

  // 收支筛选：全部 / 只支出 / 只收入
  var flowSegs = document.querySelectorAll('.js-flow');
  for (var fs = 0; fs < flowSegs.length; fs++) {
    flowSegs[fs].onclick = function (e) {
      var btn = e.target.closest ? e.target.closest('button') : null;
      if (!btn) return;
      flowFilter = btn.getAttribute('data-flow');
      render();
    };
  }

  function shiftAnchorDate(delta) {
    var a = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate());
    if (period === 'day') a.setDate(a.getDate() + delta);
    else if (period === 'week') a.setDate(a.getDate() + delta * 7);
    else if (period === 'year') a.setFullYear(a.getFullYear() + delta, 0, 1);
    else a.setMonth(a.getMonth() + delta, 1);
    return a;
  }
  function canGoNext() { return ymd(shiftAnchorDate(1)) <= todayStr(); }

  var prevs = document.querySelectorAll('.js-prev');
  for (var pv = 0; pv < prevs.length; pv++) {
    prevs[pv].onclick = function () { anchor = shiftAnchorDate(-1); render(); };
  }

  var nexts = document.querySelectorAll('.js-next');
  for (var nx = 0; nx < nexts.length; nx++) {
    nexts[nx].onclick = function () {
      if (!canGoNext()) return;
      anchor = shiftAnchorDate(1);
      render();
    };
  }

  var pickers = document.querySelectorAll('.js-picker');
  for (var pk = 0; pk < pickers.length; pk++) {
    pickers[pk].onclick = openPicker;
  }

  document.getElementById('pkPrev').onclick = function () {
    if (pickerPeriod() === 'month') { pkYear -= 1; }
    else { pkMonth -= 1; if (pkMonth < 0) { pkMonth = 11; pkYear -= 1; } }
    renderPicker();
  };
  document.getElementById('pkNext').onclick = function () {
    if (!pickerCanNext()) return;
    if (pickerPeriod() === 'month') { pkYear += 1; }
    else { pkMonth += 1; if (pkMonth > 11) { pkMonth = 0; pkYear += 1; } }
    renderPicker();
  };
  document.getElementById('pickerToday').onclick = function () {
    applyDate(todayStr());
  };

  document.getElementById('pickerBody').onclick = function (e) {
    var el = e.target.closest ? e.target.closest('[data-day],[data-week],[data-month],[data-year]') : null;
    if (!el) return;
    var today = todayStr();
    var picked = '';

    if (el.hasAttribute('data-day')) {
      var ds = el.getAttribute('data-day');
      if (ds > today) return;
      picked = ds;

    } else if (el.hasAttribute('data-week')) {
      var ws = el.getAttribute('data-week');
      if (ws > today) return;
      picked = ws;

    } else if (el.hasAttribute('data-year')) {
      var y = parseInt(el.getAttribute('data-year'), 10);
      if (y > parseInt(today.slice(0, 4), 10)) return;
      picked = y + '-01-01';

    } else {
      var m = parseInt(el.getAttribute('data-month'), 10);
      if ((pkYear + '-' + pad(m + 1)) > today.slice(0, 7)) return;
      picked = pkYear + '-' + pad(m + 1) + '-01';
    }

    applyDate(picked);
  };

  function applyDate(picked) {
    // 从"修改记录"进来的 → 只改那条记录的日期
    if (pickerTarget === 'edit' && editing) {
      editing.date = picked;
      document.getElementById('editDate').textContent = picked;
      closePicker();
      return;
    }

    // 从"记一笔"进来的 → 只改记账的日期
    if (pickerTarget === 'add') {
      addDate = picked;
      document.getElementById('addDate').textContent = picked;
      closePicker();
      return;
    }

    // 平时 → 切换筛选期间
    anchor = parseYmd(picked);
    closePicker();
    render();
  };

  document.getElementById('pickerMask').onclick = function (e) {
    if (e.target === document.getElementById('pickerMask')) closePicker();
  };

  // 搜索
  document.getElementById('searchInput').oninput = function () {
    searchQuery = this.value;
    renderList();
  };

  function renderFieldSelect() {
    var names = { all: '全部', amount: '金额', name: '名称' };
    var places = {
      all: '搜名称，或输入金额（≥）',
      amount: '输入金额，找出 ≥ 它的记录',
      name: '搜分类或备注'
    };
    document.getElementById('fsLabel').textContent = names[searchField] || '全部';
    document.getElementById('searchInput').placeholder = places[searchField] || '搜索';
    var items = document.querySelectorAll('#fsMenu .fs-item');
    for (var i = 0; i < items.length; i++) {
      items[i].classList.toggle('on', items[i].getAttribute('data-field') === searchField);
    }
  }

  document.getElementById('fsBtn').onclick = function () {
    document.getElementById('fieldSelect').classList.toggle('open');
  };
  document.getElementById('fsMenu').onclick = function (e) {
    var it = e.target.closest ? e.target.closest('.fs-item') : null;
    if (!it) return;
    searchField = it.getAttribute('data-field');
    document.getElementById('fieldSelect').classList.remove('open');
    renderFieldSelect();
    renderList();
  };

  // 导入
  document.getElementById('importBtn').onclick = function () {
    document.getElementById('importSelect').classList.toggle('open');
  };
  document.getElementById('importMenu').onclick = function (e) {
    var it = e.target.closest ? e.target.closest('.fs-item') : null;
    if (!it) return;
    var src = it.getAttribute('data-src');
    document.getElementById('importSelect').classList.remove('open');
    pickFileFor(src);
  };

  document.getElementById('fileInput').onchange = function () {
    var f = this.files && this.files[0];
    if (!f || !pendingSource) return;
    var src = pendingSource;
    pendingSource = null;
    handleFile(src, f);
  };

  // 疑似重复弹窗的三个选择
  document.getElementById('dupKeepOld').onclick = function () { resolveDup('keepOld'); };
  document.getElementById('dupDropOld').onclick = function () { resolveDup('dropOld'); };
  document.getElementById('dupKeepBoth').onclick = function () { resolveDup('keepBoth'); };

  // 点别的地方收起所有下拉菜单
  document.addEventListener('click', function (e) {
    var boxes = document.querySelectorAll('.field-select');
    for (var i = 0; i < boxes.length; i++) {
      if (!boxes[i].contains(e.target)) boxes[i].classList.remove('open');
    }
  });

  // 隐藏 / 显示金额
  document.getElementById('toggleHide').onclick = function () {
    hideAmount = !hideAmount;
    localStorage.setItem(KEY_HIDE, hideAmount ? '1' : '0');
    renderSummary();
  };

  // 支出 / 收入 切换
  document.querySelector('.seg').onclick = function (e) {
    var btn = e.target.closest ? e.target.closest('button') : null;
    if (!btn) return;
    var all = document.querySelectorAll('.seg button');
    for (var i = 0; i < all.length; i++) { all[i].classList.remove('on'); }
    btn.classList.add('on');
    curType = btn.getAttribute('data-type');
  };

  document.getElementById('openAdd').onclick = openSheet;
  document.getElementById('addDate').onclick = function () {
    pickerTarget = 'add';       // 标记这是记账弹层的日期选择
    openPicker();
  };
  document.getElementById('mask').onclick = function (e) {
    if (e.target === document.getElementById('mask')) closeSheet();
  };

  // 保存（分类按备注自动判断，不再手选）
  document.getElementById('save').onclick = function () {
    var raw = (document.getElementById('amount').value || '').trim();
    var amount = parseFloat(raw);
    var tip = document.getElementById('tip');

    if (!raw || isNaN(amount) || amount <= 0) { tip.textContent = '请输入大于 0 的金额'; return; }
    if (amount > 99999999) { tip.textContent = '金额太大了'; return; }

    var note = (document.getElementById('note').value || '').trim();
    var isIncome = curType === 'income';

    var list = load();
    list.unshift(makeRecord({
      type: curType,
      counted: document.getElementById('addCount').checked,
      amount: Math.round(amount * 100) / 100,
      cat: guessCat(note, isIncome),
      note: note,
      date: addDate,        // 用用户选择的日期，而不是今天的日期
      time: nowClock()
    }));
    save(list);
    closeSheet();
    render();
  };

  // 删除（两段确认）
  document.getElementById('listWrap').onclick = function (e) {
    // 点右边的 × → 两段确认删除
    var btn = e.target.closest ? e.target.closest('.rec-del') : null;
    if (btn) {
      var id = btn.getAttribute('data-del');
      if (pendingDelete === id) {
        var list = load();
        var next = [];
        for (var i = 0; i < list.length; i++) { if (list[i].id !== id) next.push(list[i]); }
        save(next);
        pendingDelete = null;
        render();
        return;
      }
      pendingDelete = id;
      render();
      setTimeout(function () {
        if (pendingDelete === id) { pendingDelete = null; render(); }
      }, 3000);
      return;
    }

    // 点整行 → 打开"修改记录"弹窗
    var row = e.target.closest ? e.target.closest('.rec') : null;
    if (!row) return;
    var rid = row.getAttribute('data-id');
    var all = load();
    for (var k = 0; k < all.length; k++) {
      if (all[k].id === rid) { openEdit(all[k]); return; }
    }
  };

  // ---------- 修改记录弹层的事件 ----------
  document.getElementById('editSeg').onclick = function (e) {
    var btn = e.target.closest ? e.target.closest('button') : null;
    if (!btn || !editing) return;
    editing.type = btn.getAttribute('data-type');
    var arr = CAT_LIST[editing.type] || [];
    if (arr.indexOf(editing.cat) < 0) editing.cat = arr[0];
    renderEditSeg();
    renderEditCats();
  };

  document.getElementById('editCats').onclick = function (e) {
    var btn = e.target.closest ? e.target.closest('.cat') : null;
    if (!btn || !editing) return;
    editing.cat = btn.getAttribute('data-cat');
    renderEditCats();
  };

  document.getElementById('editDate').onclick = function () {
    if (!editing) return;
    pickerTarget = 'edit';
    openPicker();
  };

  document.getElementById('editMask').onclick = function (e) {
    if (e.target === document.getElementById('editMask')) closeEdit();
  };

  document.getElementById('editSave').onclick = saveEdit;

  document.getElementById('editDelete').onclick = function () {
    var b = this;
    if (b.getAttribute('data-ok') === '1') {
      b.removeAttribute('data-ok');
      b.textContent = '删除这条';
      deleteEditing();
      return;
    }
    b.setAttribute('data-ok', '1');
    b.textContent = '再点一次删除';
    setTimeout(function () {
      if (b.getAttribute('data-ok') === '1') {
        b.removeAttribute('data-ok');
        b.textContent = '删除这条';
      }
    }, 3000);
  };

  // ============================================================
  //  与「应用箱」的桥接 + 备份 / 恢复 / 清空
  //
  //  WebView 里的网页碰不到手机的文件系统，所以这里通过 postMessage
  //  请应用箱帮忙，做完再把结果注入回 window.__hostResult()。
  // ============================================================

  var hostReqSeq = 0;
  var hostPending = {};

  function hostCall(payload) {
    return new Promise(function (resolve) {
      if (!window.ReactNativeWebView) {
        resolve({ ok: false, error: '当前不在王之宝库里运行，没法读写手机文件' });
        return;
      }
      var id = 'h' + (++hostReqSeq);
      hostPending[id] = resolve;
      payload.id = id;
      window.ReactNativeWebView.postMessage(JSON.stringify(payload));
    });
  }

  window.__hostResult = function (res) {
    if (!res || !res.id) return;
    var cb = hostPending[res.id];
    if (cb) { delete hostPending[res.id]; cb(res); }
  };

  function fileStamp() {
    var d = new Date();
    return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate())
         + '-' + pad(d.getHours()) + pad(d.getMinutes());
  }

  function renderBackupInfo() {
    var l = load();
    var ds = l.map(function (r) { return r.date; }).sort();
    document.getElementById('backupInfo').innerHTML =
      '当前共 <b>' + l.length + '</b> 条记录<br>时间范围：'
      + (ds.length ? (ds[0] + ' ~ ' + ds[ds.length - 1]) : '暂无记录');
  }

  var pendingRestore = null;

  function doExport() {
    var list = load();
    if (!list.length) { toast('还没有记录，不用备份'); return; }

    var payload = {
      app: '王之宝库·账本',
      version: 1,
      exportedAt: new Date().toISOString(),
      count: list.length,
      settings: { hideAmount: hideAmount },
      records: list
    };
    var name = '账本备份-' + fileStamp() + '.json';

    toast('正在导出…', 30000);
    hostCall({
      type: 'saveFile',
      name: name,
      content: JSON.stringify(payload, null, 2)
    }).then(function (res) {
      if (res && res.ok) {
        var msg = '已导出 <b>' + list.length + '</b> 条记录<br>保存到：'
                + (res.saved || []).join('、');
        if (res.canceled) msg += '<br>（你取消了文件夹选择，只留下 App 里那份）';
        if (res.error2) msg += '<br>存到你选的文件夹失败：' + res.error2;
        toast(msg, 9000);
      } else {
        toast('导出失败：' + ((res && res.error) || '未知原因'), 9000);
      }
    });
  }

  function doPickBackup() {
    toast('请选择备份文件…', 30000);
    hostCall({ type: 'pickTextFile' }).then(function (res) {
      if (!res || res.canceled) { toast('已取消'); return; }
      if (!res.ok) { toast('读取失败：' + (res.error || ''), 7000); return; }

      var data = null;
      try { data = JSON.parse(res.text); } catch (e) { data = null; }
      if (!data || !data.records || !data.records.length) {
        toast('这个文件里没有可恢复的记录');
        return;
      }

      pendingRestore = data.records;
      var btn = document.getElementById('btnImport');
      btn.setAttribute('data-ok', '1');
      btn.textContent = '确认恢复 ' + data.records.length + ' 条（覆盖现在的）';
      toast('读到了 <b>' + data.records.length + '</b> 条记录<br>再点一次「确认恢复」才会覆盖', 8000);
    });
  }

  function doRestore() {
    var recs = pendingRestore || [];
    var list = [];
    for (var i = 0; i < recs.length; i++) {
      var r = recs[i];
      if (!r || !r.date || typeof r.amount !== 'number') continue;
      list.push(makeRecord(r));
    }
    sortList(list);
    save(list);

    pendingRestore = null;
    var btn = document.getElementById('btnImport');
    btn.removeAttribute('data-ok');
    btn.textContent = '从备份恢复';

    render();
    toast('已恢复 <b>' + list.length + '</b> 条记录');
  }

  document.getElementById('btnExport').onclick = doExport;

  document.getElementById('btnImport').onclick = function () {
    if (pendingRestore) { doRestore(); return; }
    doPickBackup();
  };

  document.getElementById('btnClear').onclick = function () {
    var b = this;
    if (b.getAttribute('data-ok') === '1') {
      save([]);
      b.removeAttribute('data-ok');
      b.textContent = '清空所有账目';
      render();
      toast('已清空全部账目');
      return;
    }
    b.setAttribute('data-ok', '1');
    b.textContent = '再点一次，确认清空全部';
    setTimeout(function () {
      if (b.getAttribute('data-ok') === '1') {
        b.removeAttribute('data-ok');
        b.textContent = '清空所有账目';
      }
    }, 4000);
  };

  // ---------- 启动 ----------
  renderFieldSelect();
  render();
