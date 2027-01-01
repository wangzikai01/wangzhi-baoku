  // ============================================================
  //  存储：文字在 localStorage，图片在 IndexedDB
  // ============================================================
  var KEY_META = 'zz-meta-v1';
  var RECS = [];
  var pending = [];
  var cameraOk = false;   // 相机权限有没有拿到

  var DB_NAME = 'zz-img', STORE = 'imgs', DB = null;

  function openDB(cb) {
    if (DB) { cb(DB); return; }
    try {
      var rq = indexedDB.open(DB_NAME, 1);
      rq.onupgradeneeded = function (e) {
        var db = e.target.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      };
      rq.onsuccess = function (e) { DB = e.target.result; cb(DB); };
      rq.onerror = function () { cb(null); };
    } catch (e) { cb(null); }
  }
  function putImg(id, blob, cb) {
    openDB(function (db) {
      if (!db) { cb(false); return; }
      try {
        var tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put(blob, id);
        tx.oncomplete = function () { cb(true); };
        tx.onerror = function () { cb(false); };
      } catch (e) { cb(false); }
    });
  }
  function getImg(id, cb) {
    openDB(function (db) {
      if (!db) { cb(null); return; }
      try {
        var g = db.transaction(STORE, 'readonly').objectStore(STORE).get(id);
        g.onsuccess = function () { cb(g.result || null); };
        g.onerror = function () { cb(null); };
      } catch (e) { cb(null); }
    });
  }
  function delImg(id) {
    openDB(function (db) {
      if (!db) return;
      try { db.transaction(STORE, 'readwrite').objectStore(STORE).delete(id); } catch (e) {}
    });
  }

  function loadMeta() {
    try { RECS = JSON.parse(localStorage.getItem(KEY_META) || '[]') || []; }
    catch (e) { RECS = []; }
  }
  function saveMeta(next) {
    try { localStorage.setItem(KEY_META, JSON.stringify(next)); }
    catch { throw new Error('存储空间不足，请先导出备份'); }
    RECS = next;
  }

  // ============================================================
  //  小工具
  // ============================================================
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
  function newId() { return 'z' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function today() {
    var d = new Date();
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }
  function show(name) {
    var all = document.querySelectorAll('.screen');
    for (var i = 0; i < all.length; i++) all[i].classList.remove('on');
    document.getElementById('scr-' + name).classList.add('on');
    window.scrollTo(0, 0);
  }
  var toastTimer = null;
  function toast(t) {
    var el = document.getElementById('toast');
    el.textContent = t;
    el.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('on'); }, 3200);
  }
  function busy(on, text) {
    document.getElementById('maskText').textContent = text || '处理中…';
    document.getElementById('mask').classList.toggle('on', !!on);
  }

  // ============================================================
  //  选图 → 压缩
  // ============================================================
  function dataURLtoBlob(d) {
    var i = d.indexOf(',');
    var head = d.slice(0, i), body = d.slice(i + 1);
    var mime = (head.match(/:(.*?);/) || [])[1] || 'image/jpeg';
    var bin = atob(body);
    var u8 = new Uint8Array(bin.length);
    for (var k = 0; k < bin.length; k++) u8[k] = bin.charCodeAt(k);
    return new Blob([u8], { type: mime });
  }
  function drawScaled(img, maxW, quality) {
    var scale = Math.min(1, maxW / img.naturalWidth);
    var w = Math.max(1, Math.round(img.naturalWidth * scale));
    var h = Math.max(1, Math.round(img.naturalHeight * scale));
    var c = document.createElement('canvas');
    c.width = w; c.height = h;
    var ctx = c.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return { data: c.toDataURL('image/jpeg', quality), w: w, h: h };
  }

  // 旧记录的图片主键就是记录 id。新记录每张图有独立的主键。
  function photos(rec) {
    return rec.photos || [{ id: rec.id, w: rec.w, h: rec.h }];
  }

  async function preparePhoto(file, original = false) {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const thumb = drawScaled(img, 260, 0.62).data;
      if (original) return { big: file, thumb, w: img.naturalWidth, h: img.naturalHeight };
      const big = drawScaled(img, 1500, 0.82);
      return { big: dataURLtoBlob(big.data), thumb, w: big.w, h: big.h };
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function renderPending() {
    const box = document.getElementById('picker');
    box.classList.toggle('has', pending.length > 0);
    box.innerHTML = pending.length ? pending.map((photo, i) =>
      '<div class="photo"><img src="' + photo.thumb + '" alt="图片 ' + (i + 1) + '">' +
      '<button data-remove="' + i + '" aria-label="移除第' + (i + 1) + '张">×</button></div>'
    ).join('') : '可一次选择多张图片，也可以继续添加';
  }

  document.getElementById('picker').onclick = function (event) {
    const button = event.target.closest('[data-remove]');
    if (!button) return;
    pending.splice(Number(button.dataset.remove), 1);
    renderPending();
  };

  async function selectPhotos(event) {
    const files = Array.from(event.target.files);
    event.target.value = '';
    let failed = 0;
    try {
      for (const [i, file] of files.entries()) {
        busy(true, '处理图片 ' + (i + 1) + ' / ' + files.length);
        try { pending.push(await preparePhoto(file)); }
        catch { failed++; }
      }
      renderPending();
      toast('已选 ' + pending.length + ' 张' + (failed ? '，无法读取 ' + failed + ' 张' : ''));
    } finally { busy(false); }
  }

  function readImage(id) {
    return new Promise(resolve => getImg(id, resolve));
  }

  // 先写图片，再一次性更新记录列表。空间不足时清理本批次的图片。
  async function appendRecords(rows) {
    const added = [], written = [];
    try {
      for (const row of rows) {
        const rec = { id: newId(), name: row.name, date: row.date, added: Date.now(),
          thumb: row.images[0].thumb, photos: [] };
        for (const img of row.images) {
          const id = newId();
          const ok = await new Promise(resolve => putImg(id, img.big, resolve));
          if (!ok) throw new Error('图片保存失败，请检查可用空间');
          written.push(id);
          rec.photos.push({ id, w: img.w, h: img.h });
        }
        added.push(rec);
      }
      saveMeta(added.concat(RECS));
    } catch (error) {
      written.forEach(delImg);
      throw error;
    }
    renderAdd();
    renderList();
  }

  async function saveRec() {
    const input = document.getElementById('fName');
    const name = input.value.trim(), date = document.getElementById('fDate').value;
    if (!name) { toast('请填名称'); input.focus(); return; }
    if (!date || !pending.length) { toast('请选择时间和至少一张图片'); return; }
    busy(true, '正在保存…');
    try {
      await appendRecords([{ name, date, images: pending }]);
      pending = [];
      input.value = '';
      renderPending();
      toast('已保存「' + name + '」');
    } catch (error) { toast(error.message); }
    finally { busy(false); }
  }

  async function togglePhotos(rec, box) {
    if (box.hasChildNodes()) { box.replaceChildren(); return; }
    for (const photo of photos(rec)) {
      const blob = await readImage(photo.id);
      if (!blob) { toast('部分图片无法读取'); continue; }
      const img = new Image();
      const url = URL.createObjectURL(blob);
      img.onload = img.onerror = () => URL.revokeObjectURL(url);
      img.src = url;
      box.appendChild(img);
    }
  }

  function renderAdd() {
    document.getElementById('addBadge').innerHTML = '已记录 <b>' + RECS.length + '</b> 条';
  }

  // ============================================================
  //  记录页
  // ============================================================
  function renderList() {
    document.getElementById('listBadge').innerHTML = '共 <b>' + RECS.length + '</b> 条';
    var box = document.getElementById('listBody');

    if (!RECS.length) {
      box.innerHTML = '<div class="empty"><span class="big">📋</span>还没有记录<br>去「添加」登记第一条吧</div>';
      return;
    }

    var html = '<div class="list-head"><span>共 ' + RECS.length + ' 条</span><span class="sp"></span>'
             + '<button class="mini" id="btnExport">导出 Word</button>'
             + '<button class="mini red" id="btnClear">全部删除</button></div>';

    for (var i = 0; i < RECS.length; i++) {
      var r = RECS[i];
      html += '<div class="rec" data-id="' + r.id + '">'
            +   '<img class="thumb" src="' + r.thumb + '">'
            +   '<div class="mid">'
            +     '<div class="nm">' + esc(r.name) + '</div>'
            +     '<div class="dt">' + esc(r.date) + '</div>'
            +     '<div class="no">第 ' + (i + 1) + ' 条 · ' + photos(r).length + ' 张图 · 点按查看</div>'
            +   '</div>'
            +   '<button class="del" data-del="' + r.id + '">×</button>'
            + '</div><div class="gallery"></div>';
    }
    box.innerHTML = html;

    document.getElementById('btnExport').onclick = doExport;
    document.getElementById('btnClear').onclick = function () {
      var b = this;
      if (b.getAttribute('data-ok') === '1') {
        const old = RECS;
        try { saveMeta([]); } catch (error) { toast(error.message); return; }
        old.forEach(rec => photos(rec).forEach(photo => delImg(photo.id)));
        renderList(); renderAdd();
        toast('全部删掉了');
        return;
      }
      b.setAttribute('data-ok', '1');
      b.textContent = '再点一次确认';
      setTimeout(function () {
        if (b.getAttribute('data-ok') === '1') { b.removeAttribute('data-ok'); b.textContent = '全部删除'; }
      }, 4000);
    };
  }

  function deleteRec(id) {
    const rec = RECS.find(r => r.id === id);
    if (!rec) return;
    try { saveMeta(RECS.filter(r => r.id !== id)); }
    catch (error) { toast(error.message); return; }
    photos(rec).forEach(photo => delImg(photo.id));
    renderList(); renderAdd();
    toast('已删除一条');
  }

  // ============================================================
  //  生成 Word（.docx）
  // ============================================================
  var CRC_T = null;
  function crcTable() {
    if (CRC_T) return CRC_T;
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    CRC_T = t;
    return t;
  }
  function crc32(u8) {
    var t = crcTable(), c = 0xFFFFFFFF;
    for (var i = 0; i < u8.length; i++) c = t[(c ^ u8[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  function utf8(s) { return new TextEncoder().encode(s); }
  // 只做"存储"不压缩的 zip
  function makeZip(files) {
    var parts = [], central = [], offset = 0;
    for (var i = 0; i < files.length; i++) {
      var nm = utf8(files[i].name);
      var data = files[i].data;
      var crc = crc32(data);

      var lh = new Uint8Array(30 + nm.length);
      var dv = new DataView(lh.buffer);
      dv.setUint32(0, 0x04034b50, true);
      dv.setUint16(4, 20, true);
      dv.setUint16(6, 0x0800, true);
      dv.setUint16(8, 0, true);
      dv.setUint16(10, 0, true);
      dv.setUint16(12, 0x21, true);
      dv.setUint32(14, crc, true);
      dv.setUint32(18, data.length, true);
      dv.setUint32(22, data.length, true);
      dv.setUint16(26, nm.length, true);
      dv.setUint16(28, 0, true);
      lh.set(nm, 30);
      parts.push(lh, data);

      var ch = new Uint8Array(46 + nm.length);
      var cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, data.length, true);
      cv.setUint32(24, data.length, true);
      cv.setUint16(28, nm.length, true);
      cv.setUint32(42, offset, true);
      ch.set(nm, 46);
      central.push(ch);

      offset += lh.length + data.length;
    }
    var cdSize = 0;
    for (var j = 0; j < central.length; j++) cdSize += central[j].length;
    var eocd = new Uint8Array(22);
    var ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, cdSize, true);
    ev.setUint32(16, offset, true);

    var all = parts.concat(central, [eocd]);
    var total = 0;
    for (var m = 0; m < all.length; m++) total += all[m].length;
    var out = new Uint8Array(total);
    var pos = 0;
    for (var q = 0; q < all.length; q++) { out.set(all[q], pos); pos += all[q].length; }
    return out;
  }
  function u8b64(u8) {
    var CH = 0x8000, s = '';
    for (var i = 0; i < u8.length; i += CH) {
      s += String.fromCharCode.apply(null, u8.subarray(i, Math.min(i + CH, u8.length)));
    }
    return btoa(s);
  }

  var W_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" '
           + 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
           + 'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" '
           + 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
           + 'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';

  // 一行文字
  function pText(s, bold, size) {
    return '<w:p><w:pPr><w:spacing w:before="120" w:after="120"/></w:pPr><w:r><w:rPr>'
      + '<w:rFonts w:ascii="Times New Roman" w:eastAsia="宋体" w:hAnsi="Times New Roman"/>'
      + (bold ? '<w:b/>' : '')
      + '<w:sz w:val="' + (size || 24) + '"/><w:szCs w:val="' + (size || 24) + '"/>'
      + '</w:rPr><w:t xml:space="preserve">' + s + '</w:t></w:r></w:p>';
  }
  // 一行图片
  function pImage(rid, pid, cx, cy, fname) {
    return '<w:p><w:pPr><w:spacing w:before="0" w:after="240"/><w:jc w:val="left"/></w:pPr>'
      + '<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">'
      + '<wp:extent cx="' + cx + '" cy="' + cy + '"/>'
      + '<wp:effectExtent l="0" t="0" r="0" b="0"/>'
      + '<wp:docPr id="' + pid + '" name="Picture ' + pid + '"/>'
      + '<wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>'
      + '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">'
      + '<pic:pic>'
      + '<pic:nvPicPr><pic:cNvPr id="' + pid + '" name="' + fname + '"/><pic:cNvPicPr/></pic:nvPicPr>'
      + '<pic:blipFill><a:blip r:embed="' + rid + '"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>'
      + '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="' + cx + '" cy="' + cy + '"/></a:xfrm>'
      + '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>'
      + '</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>';
  }

  var EMU_MAXW = 5486400;   // A4 正文宽度约 6 英寸

  async function doExport() {
    if (!RECS.length) return;
    busy(true, '正在读取图片…');
    try {
      const blobs = {};
      for (const rec of RECS) {
        for (const photo of photos(rec)) {
          const blob = await readImage(photo.id);
          if (!blob) throw new Error('「' + rec.name + '」缺少图片，已停止导出');
          blobs[photo.id] = new Uint8Array(await blob.arrayBuffer());
        }
      }
      busy(true, '正在生成 Word…');
      packDocx(blobs);
    } catch (error) { busy(false); toast(error.message); }
  }

  function packDocx(blobs) {
    var media = [], rels = [], body = '', pid = 1;
    for (const rec of RECS) {
      body += pText(esc(rec.name) + '　　' + esc(rec.date), true, 28);
      for (const photo of photos(rec)) {
        const fname = 'image' + pid + '.jpg', rid = 'rId' + pid;
        media.push({ name: 'word/media/' + fname, data: blobs[photo.id] });
        rels.push('<Relationship Id="' + rid + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/' + fname + '"/>');
        const scale = Math.min(9525, EMU_MAXW / photo.w, 8000000 / photo.h);
        body += pImage(rid, pid++, Math.round(photo.w * scale), Math.round(photo.h * scale), fname);
      }
      body += '<w:p/>';
    }

    var contentTypes = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
      + '<Default Extension="xml" ContentType="application/xml"/>'
      + '<Default Extension="jpg" ContentType="image/jpeg"/>'
      + '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
      + '</Types>';

    var rootRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
      + '</Relationships>';

    var docRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + rels.join('') + '</Relationships>';

    var documentXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<w:document ' + W_NS + '><w:body>' + body
      + '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/>'
      + '<w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="851" w:footer="992" w:gutter="0"/>'
      + '</w:sectPr></w:body></w:document>';

    var files = [
      { name: '[Content_Types].xml', data: utf8(contentTypes) },
      { name: '_rels/.rels', data: utf8(rootRels) },
      { name: 'word/document.xml', data: utf8(documentXml) },
      { name: 'word/_rels/document.xml.rels', data: utf8(docRels) }
    ].concat(media);

    var zipBytes;
    try {
      zipBytes = makeZip(files);
    } catch (e) {
      busy(false);
      toast('生成失败：' + e);
      return;
    }

    var b64 = u8b64(zipBytes);
    var name = '综测记录-' + today() + '.docx';
    busy(true, '正在保存文件…');
    hostCall({
      type: 'saveBinaryFile',
      name: name,
      base64: b64,
      mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    }, function (res) {
      busy(false);
      if (!res || !res.ok) {
        if (res && res.canceled) { toast('已取消'); return; }
        toast('保存失败：' + ((res && (res.error2 || res.error)) || '未知原因'));
        return;
      }
      var mb = (zipBytes.length / 1048576).toFixed(1);
      toast('导出成功！' + media.length + ' 张图，' + mb + 'MB\n存到了：' + (res.saved || []).join(' + '));
    });
  }

  // ============================================================
  //  宿主桥接
  // ============================================================
  var hostSeq = 0, hostPending = {};
  function hostCall(payload, cb) {
    var id = 'h' + (++hostSeq);
    hostPending[id] = cb;
    payload.id = id;
    try {
      window.ReactNativeWebView.postMessage(JSON.stringify(payload));
    } catch (e) {
      delete hostPending[id];
      if (cb) cb({ ok: false, error: '和 App 的连接断了' });
    }
  }
  window.__hostResult = function (res) {
    if (!res || !res.id) return;
    var cb = hostPending[res.id];
    delete hostPending[res.id];
    if (cb) cb(res);
  };

  // ============================================================
  //  事件
  // ============================================================
  // 只读本模块新旧版本生成的未压缩 DOCX，不执行文档内容或访问外部链接。
  function readDocx(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const u32 = offset => view.getUint32(offset, true);
    const u16 = offset => view.getUint16(offset, true);
    const decoder = new TextDecoder();
    const files = new Map();
    const invalid = () => { throw new Error('请选择综测记录直接导出的完整 Word 文件'); };
    const end = bytes.length - 22;
    if (end < 0 || u32(end) !== 0x06054b50) invalid();
    let pos = 0;
    while (pos < u32(end + 16)) {
      if (pos + 30 > end || u32(pos) !== 0x04034b50 || u16(pos + 8) !== 0) invalid();
      const start = pos + 30;
      const name = decoder.decode(bytes.subarray(start, start + u16(pos + 26)));
      const data = start + u16(pos + 26) + u16(pos + 28);
      const next = data + u32(pos + 18);
      if (next > end || files.has(name)) invalid();
      const content = bytes.subarray(data, next);
      if (crc32(content) !== u32(pos + 14)) invalid();
      files.set(name, content);
      pos = next;
    }
    if (pos !== u32(end + 16) || files.size !== u16(end + 10)) invalid();
    function xml(path) {
      const source = decoder.decode(files.get(path));
      if (/<!DOCTYPE/i.test(source)) invalid();
      const doc = new DOMParser().parseFromString(source, 'application/xml');
      if (doc.querySelector('parsererror')) invalid();
      return doc;
    }
    const links = new Map();
    for (const rel of xml('word/_rels/document.xml.rels').getElementsByTagName('Relationship')) {
      links.set(rel.getAttribute('Id'), 'word/' + rel.getAttribute('Target'));
    }
    const rows = [];
    let row;
    for (const p of xml('word/document.xml').getElementsByTagNameNS('*', 'p')) {
      const text = p.textContent.trim();
      if (text) {
        const match = text.match(/^(.+?)\s+(\d{4}-\d{2}-\d{2})$/);
        if (!match || !Number.isFinite(Date.parse(match[2])) ||
            new Date(match[2]).toISOString().slice(0, 10) !== match[2]) invalid();
        row = { name: match[1], date: match[2], files: [] };
        rows.push(row);
      }
      for (const ref of p.getElementsByTagNameNS('*', 'blip')) {
        const path = links.get(ref.getAttribute('r:embed'));
        const image = files.get(path);
        if (!row || !image || image[0] !== 255 || image[1] !== 216) invalid();
        row.files.push(new Blob([image], { type: 'image/jpeg' }));
        files.delete(path);
      }
    }
    if (!rows.length || rows.some(row => !row.files.length)) invalid();
    return rows;
  }

  async function fingerprint(name, date, blobs) {
    const parts = [name, date];
    for (const blob of blobs) {
      if (!blob) return null;
      parts.push(blob.size, crc32(new Uint8Array(await blob.arrayBuffer())));
    }
    return JSON.stringify(parts);
  }

  async function importWord(event) {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    busy(true, '正在核对 Word 记录…');
    try {
      const rows = readDocx(new Uint8Array(await file.arrayBuffer()));
      const seen = new Set(), fresh = [];
      for (const rec of RECS) {
        if (!rows.some(r => r.name === rec.name && r.date === rec.date)) continue;
        const blobs = await Promise.all(photos(rec).map(photo => readImage(photo.id)));
        seen.add(await fingerprint(rec.name, rec.date, blobs));
      }
      for (const row of rows) {
        const key = await fingerprint(row.name, row.date, row.files);
        if (seen.has(key)) continue;
        seen.add(key);
        row.images = [];
        for (const blob of row.files) row.images.push(await preparePhoto(blob, true));
        fresh.push(row);
      }
      if (fresh.length) await appendRecords(fresh);
      toast('导入 ' + fresh.length + ' 条，跳过重复 ' + (rows.length - fresh.length) + ' 条');
    } catch (error) { toast('导入失败：' + error.message); }
    finally { busy(false); }
  }

  document.getElementById('wordFile').onchange = importWord;
  document.getElementById('fileCamera').onchange = selectPhotos;
  document.getElementById('fileGallery').onchange = selectPhotos;
  document.getElementById('btnSave').onclick = saveRec;

  document.addEventListener('click', function (e) {
    var t = e.target;
    var tab = t.closest ? t.closest('.tab') : null;
    if (tab) {
      var g = tab.getAttribute('data-go');
      show(g);
      if (g === 'list') renderList();
      if (g === 'add') renderAdd();
      return;
    }
    var del = t.closest ? t.closest('[data-del]') : null;
    if (del) { deleteRec(del.getAttribute('data-del')); return; }
    const card = t.closest('.rec');
    if (card) togglePhotos(RECS.find(r => r.id === card.dataset.id), card.nextElementSibling);
  });

  // ---------- 启动 ----------
  loadMeta();
  document.getElementById('fDate').value = today();
  renderAdd();
  renderList();
  openDB(function () {});

  // 相机权限要**提前**申请好：
  // Android 的 WebView 是在点 file input 的那一刻同步检查权限的，
  // 没授权就直接静默失败（只打一行 log），根本来不及临时申请。
  cameraOk = false;
  hostCall({ type: 'requestCamera' }, function (res) {
    cameraOk = !!(res && res.granted);
    var btn = document.getElementById('camHint');
    if (btn) {
      btn.textContent = cameraOk ? '📷 拍照' : '📷 拍照（没相机权限）';
      btn.style.color = cameraOk ? '' : '#B5B5BC';
    }
    if (!cameraOk) {
      // 没权限就干脆把"拍照"这半边藏掉，免得点了没反应让人困惑
      var w = document.getElementById('wrapCamera');
      if (w) w.style.display = 'none';
    }
  });
