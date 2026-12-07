/**
 * 薇薇中文 – Máy chủ tài khoản học viên & theo dõi tiến độ (Google Apps Script)
 *
 * CÁCH CÀI (làm 1 lần):
 * 1. Tạo một Google Sheet mới, đặt tên ví dụ "Weiwei - Học viên".
 * 2. Menu Tiện ích mở rộng (Extensions) → Apps Script. Xoá hết mã mẫu, dán toàn bộ file này vào, bấm Lưu.
 * 3. Bên trái chọn Cài đặt dự án (Project Settings) → Thuộc tính tập lệnh (Script properties)
 *    → Thêm thuộc tính: Tên = TEACHER_KEY, Giá trị = mật khẩu giáo viên của bạn. Lưu.
 * 4. Bấm Triển khai (Deploy) → Tùy chọn triển khai mới (New deployment) → loại "Ứng dụng web" (Web app):
 *      - Thực thi dưới dạng (Execute as): Tôi (Me)
 *      - Người có quyền truy cập (Who has access): Bất kỳ ai (Anyone)
 *    Bấm Triển khai, cấp quyền, rồi sao chép "URL ứng dụng web" (kết thúc bằng /exec) gửi cho Claude.
 *
 * File nghe của bài đọc được lưu trong thư mục Google Drive "Weiwei - File nghe bài đọc" (tự tạo).
 * Lần đầu dùng: chọn hàm capQuyenDrive ở thanh trên cùng → bấm Chạy (Run) → cấp quyền truy cập Drive.
 *
 * Khi sửa mã này về sau: Triển khai → Quản lý các bản triển khai → biểu tượng bút chì → Phiên bản: "Phiên bản mới" → Triển khai.
 * (Làm như vậy để giữ nguyên URL.)
 *
 * Trang tính được tạo tự động:
 *   Accounts – mỗi học viên một dòng (tên đăng nhập, SĐT, họ tên, lớp, trình độ, mật khẩu đã mã hoá, dữ liệu học tập).
 *   Events   – nhật ký hoạt động học tập (dùng cho bảng theo dõi của giáo viên).
 *   Tests, TestAttempts, TestEvents – bài kiểm tra (đề + mật khẩu, bài làm của học viên, nhật ký cảnh báo gian lận).
 *   Readings – các bài đọc giáo viên soạn trên trang web (chỉ giáo viên có mật khẩu mới thêm/sửa/xoá được).
 * Mật khẩu KHÔNG được lưu dạng chữ thường, chỉ lưu bản mã hoá (SHA-256 + muối).
 *
 * MÃ LỚP HỌC (bắt buộc khi đăng ký tài khoản mới):
 *   Cài đặt dự án → Thuộc tính tập lệnh → thêm:
 *     CLASS_CODE = mã lớp bạn đưa cho học viên, VD: WEIWEI2026
 *                  (nhiều lớp thì cách nhau bằng dấu phẩy, VD: HSK2026,GIAOTIEP26; không phân biệt hoa/thường)
 *   Học viên đã có tài khoản vẫn đăng nhập bình thường, không cần mã.
 *   Muốn đổi mã: sửa giá trị CLASS_CODE rồi Lưu (không cần triển khai lại).
 *
 * LUYỆN HỘI THOẠI VỚI AI (tuỳ chọn – lớp Giao tiếp, tab "Hội thoại" → "Trò chuyện với AI"):
 *   Cài đặt dự án → Thuộc tính tập lệnh → thêm:
 *     AI_API_KEY      = API key của Anthropic (Claude), dạng sk-ant-...   ← KHÔNG dán key vào mã
 *     AI_MODEL        = (không bắt buộc) mặc định claude-haiku-5-5
 *     AI_DAILY_LIMIT  = (không bắt buộc) số lượt AI mỗi học viên mỗi ngày, mặc định 120
 *   Sau đó Triển khai → Quản lý các bản triển khai → bút chì → Phiên bản mới → Triển khai.
 *   Chưa có AI_API_KEY thì chế độ AI tự tắt, học viên vẫn luyện được hội thoại theo kịch bản.
 */
const EVENTS = 'Events', ACCOUNTS = 'Accounts', EVENTS_ARCHIVE = 'Events_LuuTru';
const EV_HEAD = ['Thời gian', 'Mã sự kiện', 'Mã học viên', 'Họ tên', 'Lớp', 'Trình độ', 'Loại', 'Bài', 'Chi tiết (JSON)'];
const AC_HEAD = ['Tên đăng nhập', 'Số điện thoại', 'Họ tên', 'Lớp', 'Trình độ', 'Muối', 'Mật khẩu (mã hoá)', 'Phiên đăng nhập', 'Ngày đăng ký', 'Đăng nhập gần nhất', 'Cập nhật dữ liệu', 'Dữ liệu học tập (JSON)'];
const C = { user: 1, phone: 2, name: 3, cls: 4, level: 5, salt: 6, hash: 7, tokens: 8, created: 9, last: 10, upd: 11, data: 12 };
const READINGS = 'Readings';
const RD_HEAD = ['Mã', 'Cấp', 'Bài', 'Tiêu đề', 'Cập nhật', 'Nội dung (JSON)'];
const MAX_DATA = 48000; // giới hạn 1 ô Google Sheet là 50.000 ký tự

function sheet_(name, head) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.appendRow(head); sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, head.length).setFontWeight('bold');
    if (name === ACCOUNTS) sh.getRange('A:B').setNumberFormat('@'); // giữ số 0 đầu SĐT
  }
  return sh;
}
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function str_(v, n) { return String(v == null ? '' : v).slice(0, n); }
function hash_(salt, pw) {
  const raw = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + '|' + pw, Utilities.Charset.UTF_8);
  return raw.map(b => ('0' + (b & 255).toString(16)).slice(-2)).join('');
}
function teacherOk_(key) { const k = PropertiesService.getScriptProperties().getProperty('TEACHER_KEY'); return !!k && key === k; }
function classOk_(code) {
  const list = String(PropertiesService.getScriptProperties().getProperty('CLASS_CODE') || '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean);
  return list.length > 0 && list.indexOf(String(code || '').trim().toLowerCase()) >= 0;
}
function normPhone_(p) { p = String(p || '').replace(/[^\d+]/g, ''); if (p.indexOf('+84') === 0) p = '0' + p.slice(3); return p; }
/* tìm dòng theo tên đăng nhập hoặc số điện thoại; trả về số dòng (bắt đầu từ 2) hoặc 0 */
function findRow_(sh, id) {
  const n = sh.getLastRow() - 1; if (n < 1) return 0;
  const vals = sh.getRange(2, 1, n, 2).getDisplayValues();
  const u = String(id || '').trim().toLowerCase(), ph = normPhone_(id);
  for (let i = 0; i < vals.length; i++) {
    if (vals[i][0].toLowerCase() === u) return i + 2;
    if (ph.length >= 9 && normPhone_(vals[i][1]) === ph) return i + 2;
  }
  return 0;
}
function row_(sh, r) { return sh.getRange(r, 1, 1, AC_HEAD.length).getValues()[0]; }
function tokens_(v) { try { return JSON.parse(v || '[]'); } catch (e) { return []; } }
function authRow_(sh, u, token) {
  const r = findRow_(sh, u); if (!r) return 0;
  return tokens_(sh.getRange(r, C.tokens).getValue()).indexOf(token) >= 0 ? r : 0;
}
function newToken_(sh, r) {
  const t = Utilities.getUuid();
  const list = tokens_(sh.getRange(r, C.tokens).getValue()); list.push(t);
  sh.getRange(r, C.tokens).setValue(JSON.stringify(list.slice(-8))); // tối đa 8 thiết bị đăng nhập cùng lúc
  sh.getRange(r, C.last).setValue(new Date());
  return t;
}
function profileOf_(row) {
  return { username: String(row[C.user - 1]), phone: String(row[C.phone - 1]), name: String(row[C.name - 1]), cls: String(row[C.cls - 1]), level: String(row[C.level - 1]) };
}
function dataOf_(row) { try { return JSON.parse(row[C.data - 1] || '{}'); } catch (e) { return {}; } }

function doPost(e) {
  try { const b0 = JSON.parse(e.postData.contents || '{}'); if (b0.action === 'chat') return json_(chat_(b0));
    /* trang giáo viên chỉ đọc dữ liệu: không xếp hàng chờ khoá, để học viên lưu bài không bị chậm theo */
    if (b0.action === 'teacher') { try { return json_(teacherData_(b0)); } catch (err) { return json_({ ok: false, error: String(err) }); } }
    /* đăng nhập: kiểm tra mật khẩu không cần chờ ai, chỉ xếp hàng đúng lúc ghi phiên đăng nhập */
    if (b0.action === 'login') { try { return json_(login_(b0)); } catch (err) { return json_({ ok: false, error: String(err) }); } }
    /* Luyện ngữ âm: chạy song song, chỉ khoá lúc ghi vào Sheet (tải file lên/xuống Drive không phải chờ nhau) */
    /* phòng chơi trên lớp (game đồng bộ): chỉ dùng bộ nhớ đệm, không chờ khoá chung */
    if (String(b0.action || '').indexOf('room') === 0) { try { return json_(roomAction_(b0.action, b0) || { ok: false, error: 'unknown_action' }); } catch (err) { return json_({ ok: false, error: String(err) }); } }
    if (String(b0.action || '').indexOf('hskk') === 0) { try { return json_(hskkAction_(b0.action, b0) || { ok: false, error: 'unknown_action' }); } catch (err) { return json_({ ok: false, error: String(err) }); } }
    if (String(b0.action || '').indexOf('pron') === 0) { try { return json_(pronAction_(b0.action, b0, sheet_(ACCOUNTS, AC_HEAD)) || { ok: false, error: 'unknown_action' }); } catch (err) { return json_({ ok: false, error: String(err) }); } }
  } catch (err) { return json_({ ok: false, error: 'bad_request' }); }
  /* các thao tác chỉ đọc (tải dữ liệu, danh sách bài, file nghe, bảng theo dõi bài kiểm tra) không phải xếp hàng */
  let act0 = ''; try { act0 = String(JSON.parse(e.postData.contents || '{}').action || ''); } catch (err) {}
  const READ_ONLY = { load: 1, readings: 1, audio: 1, testList: 1, testAdmin: 1, hwList: 1, hwAdmin: 1 };
  const lock = READ_ONLY[act0] ? null : LockService.getScriptLock();
  if (lock) lock.waitLock(20000);
  try {
    const b = JSON.parse(e.postData.contents || '{}');
    const act = b.action || (b.events ? 'events' : '');
    const ac = sheet_(ACCOUNTS, AC_HEAD);

    if (act === 'events') {
      const events = (Array.isArray(b.events) ? b.events : []).slice(0, 100), sh = sheet_(EVENTS, EV_HEAD);
      const rows = events.map(x => [new Date(x.t || Date.now()), str_(x.eid, 40), str_(x.sid, 40), str_(x.name, 60), str_(x.cls, 10),
        str_(x.level, 10), str_(x.type, 20), str_(x.lesson, 20), str_(JSON.stringify(x.data || {}), 4000)]);
      if (rows.length) sh.getRange(sh.getLastRow() + 1, 1, rows.length, EV_HEAD.length).setValues(rows);
      return json_({ ok: true, saved: rows.length });
    }

    if (act === 'register') {
      const u = String(b.username || '').trim().toLowerCase(), ph = normPhone_(b.phone), pw = String(b.password || '');
      if (!/^[a-z0-9_.]{3,20}$/.test(u)) return json_({ ok: false, error: 'bad_username' });
      if (!/^0\d{9}$/.test(ph)) return json_({ ok: false, error: 'bad_phone' });
      if (pw.length < 6) return json_({ ok: false, error: 'bad_password' });
      if (!PropertiesService.getScriptProperties().getProperty('CLASS_CODE')) return json_({ ok: false, error: 'no_class_code' });
      if (!classOk_(b.classCode)) return json_({ ok: false, error: 'bad_class_code' });
      if (findRow_(ac, u)) return json_({ ok: false, error: 'user_taken' });
      if (findRow_(ac, ph)) return json_({ ok: false, error: 'phone_taken' });
      const data = JSON.stringify(b.data || {});
      if (data.length > MAX_DATA) return json_({ ok: false, error: 'too_large' });
      const salt = Utilities.getUuid(), now = new Date();
      ac.appendRow([u, ph, str_(b.name, 60), str_(b.cls, 10), str_(b.level, 10), salt, hash_(salt, pw), '[]', now, now, now, data]);
      const r = ac.getLastRow(); ac.getRange(r, 1, 1, 2).setNumberFormat('@').setValues([[u, ph]]);
      return json_({ ok: true, token: newToken_(ac, r), profile: profileOf_(row_(ac, r)), updatedAt: now.getTime() });
    }

    if (act === 'login') {
      const r = findRow_(ac, b.id); if (!r) return json_({ ok: false, error: 'no_user' });
      const row = row_(ac, r);
      if (hash_(row[C.salt - 1], String(b.password || '')) !== row[C.hash - 1]) return json_({ ok: false, error: 'wrong_password' });
      const t = newToken_(ac, r);
      return json_({ ok: true, token: t, profile: profileOf_(row), data: dataOf_(row), updatedAt: new Date(row[C.upd - 1]).getTime() || 0 });
    }

    if (act === 'load') {
      const r = authRow_(ac, b.u, b.token); if (!r) return json_({ ok: false, error: 'auth' });
      const row = row_(ac, r);
      return json_({ ok: true, profile: profileOf_(row), data: dataOf_(row), updatedAt: new Date(row[C.upd - 1]).getTime() || 0 });
    }

    if (act === 'save') {
      const r = authRow_(ac, b.u, b.token); if (!r) return json_({ ok: false, error: 'auth' });
      const data = JSON.stringify(b.data || {});
      if (data.length > MAX_DATA) return json_({ ok: false, error: 'too_large' });
      const now = new Date(), p = (b.data && b.data.ww_profile) || {};
      if (p.name) ac.getRange(r, C.name, 1, 3).setValues([[str_(p.name, 60), str_(p.cls, 10), str_(p.level, 10)]]);
      ac.getRange(r, C.upd, 1, 2).setValues([[now, data]]);
      return json_({ ok: true, updatedAt: now.getTime() });
    }

    if (act === 'logout') {
      const r = authRow_(ac, b.u, b.token);
      if (r) ac.getRange(r, C.tokens).setValue(JSON.stringify(tokens_(ac.getRange(r, C.tokens).getValue()).filter(x => x !== b.token)));
      return json_({ ok: true });
    }

    if (act === 'changepw') {
      const r = authRow_(ac, b.u, b.token); if (!r) return json_({ ok: false, error: 'auth' });
      const row = row_(ac, r);
      if (hash_(row[C.salt - 1], String(b.old || '')) !== row[C.hash - 1]) return json_({ ok: false, error: 'wrong_password' });
      if (String(b.password || '').length < 6) return json_({ ok: false, error: 'bad_password' });
      const salt = Utilities.getUuid();
      ac.getRange(r, C.salt, 1, 3).setValues([[salt, hash_(salt, String(b.password)), JSON.stringify([b.token])]]);
      return json_({ ok: true });
    }

    /* ---------- giáo viên: lưu trữ nhật ký cũ sang sheet khác cho trang giáo viên nhẹ hơn ---------- */
    if (act === 'archiveEvents') {
      if (!teacherOk_(b.key)) return json_({ ok: false, error: 'unauthorized' });
      const days = Math.max(30, Number(b.days) || 180), cut = Date.now() - days * 86400000;
      const ev = sheet_(EVENTS, EV_HEAD), n = ev.getLastRow() - 1; if (n < 1) return json_({ ok: true, moved: 0 });
      const ts = ev.getRange(2, 1, n, 1).getValues(); let k = 0;
      while (k < n && timeOf_(ts[k][0]) < cut) k++;          /* các dòng cũ liên tiếp ở đầu sheet */
      if (!k) return json_({ ok: true, moved: 0 });
      const rows = ev.getRange(2, 1, k, EV_HEAD.length).getValues(), ar = sheet_(EVENTS_ARCHIVE, EV_HEAD);
      ar.getRange(ar.getLastRow() + 1, 1, k, EV_HEAD.length).setValues(rows);
      ev.deleteRows(2, k);
      return json_({ ok: true, moved: k });
    }

    /* xoá dữ liệu một học viên: nhật ký hoạt động (và tuỳ chọn cả tài khoản, bài kiểm tra) */
    if (act === 'deleteStudent') {
      if (!teacherOk_(b.key)) return json_({ ok: false, error: 'unauthorized' });
      const sid = String(b.sid || '').toLowerCase(); if (!sid) return json_({ ok: false, error: 'missing' });
      let removed = filterRows_(sheet_(EVENTS, EV_HEAD), EV_HEAD.length, r => String(r[2]).toLowerCase() !== sid);
      if (b.account) {
        const r = findRow_(ac, sid); if (r) ac.deleteRow(r);
        removed += filterRows_(sheet_(ATT, A_HEAD), A_HEAD.length, r => String(r[2]).toLowerCase() !== sid);
        removed += filterRows_(sheet_(TEV, E_HEAD), E_HEAD.length, r => String(r[2]).toLowerCase() !== sid);
      }
      return json_({ ok: true, removed: removed });
    }

    if (act === 'resetpw') {
      if (!teacherOk_(b.key)) return json_({ ok: false, error: 'unauthorized' });
      const r = findRow_(ac, b.u); if (!r) return json_({ ok: false, error: 'no_user' });
      if (String(b.password || '').length < 6) return json_({ ok: false, error: 'bad_password' });
      const salt = Utilities.getUuid();
      ac.getRange(r, C.salt, 1, 3).setValues([[salt, hash_(salt, String(b.password)), '[]']]); // đăng xuất mọi thiết bị
      return json_({ ok: true });
    }

    /* ---- Bài đọc: ai cũng đọc được; chỉ giáo viên (TEACHER_KEY) được thêm / sửa / xoá ---- */
    if (act === 'readings') {
      const sh = sheet_(READINGS, RD_HEAD), n = sh.getLastRow() - 1;
      const list = n < 1 ? [] : sh.getRange(2, 1, n, RD_HEAD.length).getValues().map(r => { try { return JSON.parse(r[5]); } catch (err) { return null; } }).filter(Boolean);
      return json_({ ok: true, readings: list });
    }
    if (act === 'saveReading') {
      if (!teacherOk_(b.key)) return json_({ ok: false, error: 'unauthorized' });
      const rd = b.reading || {};
      if (!rd.title || !rd.text) return json_({ ok: false, error: 'missing' });
      rd.id = rd.id ? str_(rd.id, 40) : Utilities.getUuid().slice(0, 12);
      rd.updated = Date.now();
      const js = JSON.stringify(rd);
      if (js.length > MAX_DATA) return json_({ ok: false, error: 'too_large' });
      const sh = sheet_(READINGS, RD_HEAD), n = sh.getLastRow() - 1;
      const ids = n < 1 ? [] : sh.getRange(2, 1, n, 1).getValues().map(r => String(r[0]));
      const row = [rd.id, str_(rd.level, 10), Number(rd.lesson) || 0, str_(rd.title, 200), new Date(), js];
      const i = ids.indexOf(rd.id);
      if (i >= 0) sh.getRange(i + 2, 1, 1, RD_HEAD.length).setValues([row]); else sh.appendRow(row);
      return json_({ ok: true, reading: rd });
    }
    if (act === 'deleteReading') {
      if (!teacherOk_(b.key)) return json_({ ok: false, error: 'unauthorized' });
      const sh = sheet_(READINGS, RD_HEAD), n = sh.getLastRow() - 1;
      const ids = n < 1 ? [] : sh.getRange(2, 1, n, 1).getValues().map(r => String(r[0]));
      const i = ids.indexOf(String(b.id || ''));
      if (i >= 0) sh.deleteRow(i + 2);
      return json_({ ok: true });
    }

    /* ---- File nghe bài đọc (Google Drive) ---- */
    if (act === 'uploadAudio') {
      if (!teacherOk_(b.key)) return json_({ ok: false, error: 'unauthorized' });
      if (!b.data) return json_({ ok: false, error: 'missing' });
      const blob = Utilities.newBlob(Utilities.base64Decode(b.data), str_(b.mime, 60) || 'audio/mpeg', str_(b.name, 120) || 'bai-doc.mp3');
      const f = audioFolder_().createFile(blob);
      try { f.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (err) {}
      return json_({ ok: true, id: f.getId(), url: f.getUrl() });
    }
    if (act === 'audio') {
      try {
        const f = DriveApp.getFileById(String(b.id || ''));
        if (f.getParents().hasNext() && f.getParents().next().getName() !== AUDIO_FOLDER) return json_({ ok: false, error: 'forbidden' });
        const bl = f.getBlob();
        return json_({ ok: true, mime: bl.getContentType(), data: Utilities.base64Encode(bl.getBytes()) });
      } catch (err) { return json_({ ok: false, error: 'not_found' }); }
    }

    /* ---- Bài kiểm tra ---- */
    if (act.indexOf('test') === 0) { const out = testAction_(act, b, ac); if (out) return json_(out); }
    if (act.indexOf('hw') === 0) { const out = hwAction_(act, b, ac); if (out) return json_(out); }

    return json_({ ok: false, error: 'unknown_action' });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  } finally {
    if (lock) lock.releaseLock();
  }
}
function login_(b) {
  const ac = sheet_(ACCOUNTS, AC_HEAD), r = findRow_(ac, b.id); if (!r) return { ok: false, error: 'no_user' };
  const row = row_(ac, r);
  if (hash_(row[C.salt - 1], String(b.password || '')) !== row[C.hash - 1]) return { ok: false, error: 'wrong_password' };
  const t = locked_(() => findRow_(ac, b.id) === r ? newToken_(ac, r) : null);
  if (!t) return { ok: false, error: 'busy' };
  return { ok: true, token: t, profile: profileOf_(row), data: dataOf_(row), updatedAt: new Date(row[C.upd - 1]).getTime() || 0 };
}

const AUDIO_FOLDER = 'Weiwei - File nghe bài đọc';
function audioFolder_() {
  const it = DriveApp.getFoldersByName(AUDIO_FOLDER);
  return it.hasNext() ? it.next() : DriveApp.createFolder(AUDIO_FOLDER);
}
/* Chạy hàm này 1 lần trong trình soạn Apps Script để cấp quyền Google Drive (lưu file nghe bài đọc) */
function capQuyenDrive() { audioFolder_(); }

/* Bản cũ của bảng giáo viên đọc qua GET – vẫn giữ để tương thích */
function doGet(e) {
  if (!teacherOk_(e.parameter.key || '')) return json_({ ok: false, error: 'unauthorized' });
  return doPost({ postData: { contents: JSON.stringify({ action: 'teacher', key: e.parameter.key }) } });
}


/* ======================= BÀI KIỂM TRA =======================
   Đề (kèm đáp án) chỉ nằm ở Google Sheet này, không nằm trong mã trang web, nên học viên không xem trước được.
   Học viên phải đăng nhập + nhập đúng mật khẩu bài kiểm tra mới nhận được đề (đã bỏ đáp án). */
const TESTS = 'Tests', ATT = 'TestAttempts', TEV = 'TestEvents';
const T_HEAD = ['Mã', 'Tên bài kiểm tra', 'Đang mở', 'Công bố điểm', 'Mật khẩu', 'Cập nhật', 'Đề (JSON)'];
const A_HEAD = ['Khoá', 'Mã bài', 'Tên đăng nhập', 'Họ tên', 'Bắt đầu', 'Lưu gần nhất', 'Nộp bài', 'Bài làm (JSON)', 'Máy chấm (JSON)', 'GV chấm (JSON)', 'Tổng điểm', 'Nộp muộn', 'Số cảnh báo'];
const E_HEAD = ['Thời gian', 'Mã bài', 'Tên đăng nhập', 'Họ tên', 'Loại', 'Chi tiết'];
/* giữ lại các dòng thoả điều kiện, ghi lại một lượt (nhanh hơn xoá từng dòng); trả về số dòng đã xoá */
function filterRows_(sh, n, keep) {
  const rows = rowsOf_(sh, n); if (!rows.length) return 0;
  const kept = rows.filter(keep); if (kept.length === rows.length) return 0;
  sh.getRange(2, 1, rows.length, n).clearContent();
  if (kept.length) sh.getRange(2, 1, kept.length, n).setValues(kept);
  if (sh.getMaxRows() > kept.length + 50) sh.deleteRows(kept.length + 2, sh.getMaxRows() - kept.length - 1);
  return rows.length - kept.length;
}
function timeOf_(v) { return v instanceof Date ? v.getTime() : (new Date(v).getTime() || 0); }
/* dữ liệu cho trang giáo viên: chỉ nhật ký trong `days` ngày gần nhất (0 = tất cả);
   dữ liệu đồng bộ của học viên chỉ gửi phần trang giáo viên dùng (tiến độ thẻ từ, phát âm, bài tập) */
function teacherData_(b) {
  if (!teacherOk_(b.key)) return { ok: false, error: PropertiesService.getScriptProperties().getProperty('TEACHER_KEY') ? 'unauthorized' : 'no_key' };
  const ev = sheet_(EVENTS, EV_HEAD), n = Math.max(0, ev.getLastRow() - 1), days = Number(b.days) || 0;
  let events = [];
  if (n > 0) {
    let from = 0, cut = 0;
    if (days > 0) { cut = Date.now() - days * 86400000; const ts = ev.getRange(2, 1, n, 1).getValues(); from = ts.findIndex(r => timeOf_(r[0]) >= cut); if (from < 0) from = n; }
    if (from < n) events = ev.getRange(2 + from, 1, n - from, EV_HEAD.length).getValues().filter(r => !cut || timeOf_(r[0]) >= cut).map(r => {
      let data = {}; try { data = JSON.parse(r[8] || '{}'); } catch (err) {}
      return { t: r[0] instanceof Date ? r[0].toISOString() : String(r[0]), eid: r[1], sid: r[2], name: r[3], cls: r[4], level: r[5], type: r[6], lesson: r[7], data: data };
    });
  }
  const ac = sheet_(ACCOUNTS, AC_HEAD), m = ac.getLastRow() - 1, KEEP = /^ww_(known|speak_first|exam|hw)_/;
  const accounts = m < 1 ? [] : ac.getRange(2, 1, m, AC_HEAD.length).getValues().map(row => {
    const p = profileOf_(row), d = dataOf_(row), slim = {};
    Object.keys(d).forEach(k => { if (KEEP.test(k)) slim[k] = d[k]; });
    p.created = new Date(row[C.created - 1]).getTime() || 0; p.lastLogin = new Date(row[C.last - 1]).getTime() || 0; p.updatedAt = new Date(row[C.upd - 1]).getTime() || 0;
    p.data = slim; return p;
  });
  return { ok: true, events: events, accounts: accounts, total: n, days: days };
}
function rowsOf_(sh, n) { const m = sh.getLastRow() - 1; return m < 1 ? [] : sh.getRange(2, 1, m, n).getValues(); }
function testRow_(id) { const sh = sheet_(TESTS, T_HEAD), rows = rowsOf_(sh, T_HEAD.length);
  for (let i = 0; i < rows.length; i++) if (String(rows[i][0]) === String(id)) return { sh: sh, r: i + 2, row: rows[i] }; return { sh: sh, r: 0, row: null }; }
function testDef_(row) { try { return JSON.parse(row[6]); } catch (e) { return null; } }
function attRow_(id, u) { const sh = sheet_(ATT, A_HEAD), rows = rowsOf_(sh, A_HEAD.length), k = id + '|' + String(u).toLowerCase();
  for (let i = 0; i < rows.length; i++) if (rows[i][0] === k) return { sh: sh, r: i + 2, row: rows[i] }; return { sh: sh, r: 0, row: null, key: k }; }
function pj_(v, d) { try { return v ? JSON.parse(v) : d; } catch (e) { return d; } }
function eachQ_(T, fn) { (T.sections || []).forEach(sec => (sec.parts || []).forEach(p => (p.qs || []).forEach(q => fn(q, p, sec)))); }
function normZh_(s) { return String(s || '').replace(/[\s，。？！、,.?!：:；;“”"'（）()]/g, '').replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 65248)); }
/* máy chấm: trắc nghiệm & sắp xếp chấm hẳn; dịch đúng mẫu thì cho đủ điểm, sai để trống chờ giáo viên; đặt câu chờ giáo viên */
function gradeTest_(T, ans) {
  const auto = {}; let max = 0;
  eachQ_(T, (q, p) => { const pts = Number(p.pts) || 1, a = ans[q.n]; max += pts;
    if (p.type === 'order') auto[q.n] = a && [q.ans].concat(q.alt || []).some(x => normZh_(x) === normZh_(a)) ? pts : 0;
    else if (p.type === 'translate') auto[q.n] = a && (q.ans || []).some(x => normZh_(x) === normZh_(a)) ? pts : null;
    else if (p.type === 'compose' || p.type === 'essay') auto[q.n] = null;
    else if (p.type === 'hanzi') auto[q.n] = a && normZh_(a) === normZh_(q.ans) ? pts : 0;
    else auto[q.n] = a === q.ans ? pts : 0; });
  return { auto: auto, max: Math.round(max * 100) / 100 };
}
/* đề chia giờ theo phần: phần đã hết giờ (quá 60 giây) thì giữ nguyên đáp án đã lưu, không nhận sửa nữa */
function secWins_(T, start, adv) { let t = start; adv = adv || {};
  return (T.sections || []).map((sec, i) => { const s = t, nom = s + (Number(sec.minutes) || 0) * 60000, a = Number(adv[i]); const e = a > 0 && a < nom ? Math.max(s, a) : nom; t = e; return { s: s, e: e }; }); }
function lockTimed_(T, start, old, ans, now) {
  if (!T.timed) return ans;
  const oa = old._adv || {}, na = ans._adv || {}, adv = {};
  Object.keys(oa).concat(Object.keys(na)).forEach(k => { const v = [oa[k], na[k]].map(Number).filter(x => x > 0).map(x => Math.min(x, now)); if (v.length) adv[k] = Math.min.apply(null, v); });
  const w = secWins_(T, start, adv), out = Object.assign({}, ans);
  if (Object.keys(adv).length) out._adv = adv; else delete out._adv;
  (T.sections || []).forEach((sec, i) => { if (now <= w[i].e + 60000) return;
    (sec.parts || []).forEach(p => (p.qs || []).forEach(q => [String(q.n), 'o' + q.n].forEach(k => { if (k in old) out[k] = old[k]; else delete out[k]; })));
    if ('sa_' + i in old) out['sa_' + i] = old['sa_' + i]; });
  return out;
}
function totalOf_(auto, manual) { let t = 0; Object.keys(auto).forEach(n => { const m = manual[n]; t += Number(m != null && m !== '' ? m : (auto[n] || 0)) || 0; }); return Math.round(t * 10) / 10; }
function publicTest_(T) { const c = JSON.parse(JSON.stringify(T)); eachQ_(c, q => { delete q.ans; delete q.alt; delete q.sample; }); return c; }
function testAction_(act, b, ac) {
  const now = new Date();
  if (act === 'testList') {
    const user = b.u && b.token ? (authRow_(ac, b.u, b.token) ? String(b.u).toLowerCase() : '') : '';
    const allAtt = rowsOf_(sheet_(ATT, A_HEAD), A_HEAD.length);
    const atts = user ? allAtt.filter(r => String(r[2]).toLowerCase() === user) : [];
    /* bảng vinh danh: chỉ bài đã công bố điểm, chỉ học viên điểm cao nhất (đồng hạng thì hiện cả) */
    let accRows = null; const avOf_ = u => { /* nhân vật học viên tự tạo (lưu trong dữ liệu đồng bộ) */
      if (!accRows) accRows = rowsOf_(ac, C.data); u = String(u).toLowerCase();
      for (let i = 0; i < accRows.length; i++) if (String(accRows[i][C.user - 1]).toLowerCase() === u) { const d = dataOf_(accRows[i]), pf = d.ww_profile || {}; return pf.avatar || null; }
      return null; };
    const honor_ = (id, T) => { let best = -1, who = [], at = 0;
      allAtt.forEach(x => { if (x[1] !== id || !x[6] || x[10] === '' || x[10] == null) return; const t = Number(x[10]); if (isNaN(t)) return;
        const p = { name: String(x[3] || x[2]), u: String(x[2]) };
        if (t > best) { best = t; who = [p]; } else if (t === best) who.push(p); at = Math.max(at, new Date(x[6]).getTime()); });
      if (best < 0) return null;
      return { names: who.map(p => p.name), people: who.map(p => ({ name: p.name, av: avOf_(p.u) })), score: best, max: gradeTest_(T, {}).max, at: at }; };
    return { ok: true, tests: rowsOf_(sheet_(TESTS, T_HEAD), T_HEAD.length).map(r => { const T = testDef_(r) || {}, a = atts.filter(x => x[1] === r[0])[0];
      return { id: r[0], title: r[1], open: r[2] === true, released: r[3] === true, minutes: T.minutes || 60, level: T.level || '',
        honor: r[3] === true && T.honor !== false ? honor_(r[0], T) : null,
        mine: a ? { started: a[4] ? new Date(a[4]).getTime() : 0, submitted: a[6] ? new Date(a[6]).getTime() : 0 } : null }; }) };
  }
  if (act === 'testStart' || act === 'testSave' || act === 'testSubmit' || act === 'testEvent' || act === 'testResult') {
    const r = authRow_(ac, b.u, b.token); if (!r) return { ok: false, error: 'auth' };
    const name = String(ac.getRange(r, C.name).getValue()), u = String(ac.getRange(r, C.user).getValue()).toLowerCase();
    const tr = testRow_(b.id); if (!tr.r) return { ok: false, error: 'no_test' };
    const T = testDef_(tr.row), mins = T.timed ? (T.sections || []).reduce((t, x) => t + (Number(x.minutes) || 0), 0) || Number(T.minutes) || 60 : Number(T.minutes) || 60; let at = attRow_(b.id, u);
    if (act === 'testEvent') {
      const ev = (Array.isArray(b.events) ? b.events : []).slice(0, 30), sh = sheet_(TEV, E_HEAD);
      if (ev.length) sh.getRange(sh.getLastRow() + 1, 1, ev.length, E_HEAD.length).setValues(ev.map(x => [new Date(x.t || now), b.id, u, name, str_(x.type, 30), str_(x.detail, 300)]));
      if (at.r) at.sh.getRange(at.r, 13).setValue((Number(at.row[12]) || 0) + ev.length);
      return { ok: true };
    }
    if (act === 'testResult') {
      if (!at.r || !at.row[6]) return { ok: false, error: 'not_submitted' };
      if (tr.row[3] !== true) return { ok: true, released: false };
      const auto = pj_(at.row[8], {}), manual = pj_(at.row[9], {});
      return { ok: true, released: true, test: T, answers: pj_(at.row[7], {}), auto: auto, manual: manual, total: at.row[10], max: gradeTest_(T, {}).max };
    }
    if (act === 'testStart') {
      if (at.r && at.row[6]) return { ok: true, submitted: true, released: tr.row[3] === true };
      if (!at.r) {
        if (tr.row[2] !== true) return { ok: false, error: 'closed' };
        if (String(b.pass || '').trim() !== String(tr.row[4]).trim() || !String(tr.row[4]).trim()) return { ok: false, error: 'bad_pass' };
        at.sh.appendRow([at.key, b.id, u, name, now, now, '', '{}', '', '', '', '', 0]); at = attRow_(b.id, u);
        sheet_(TEV, E_HEAD).appendRow([now, b.id, u, name, 'start', 'Bắt đầu làm bài']);
      } else sheet_(TEV, E_HEAD).appendRow([now, b.id, u, name, 'resume', 'Mở lại bài đang làm']);
      const start = new Date(at.row[4]).getTime();
      return { ok: true, test: publicTest_(T), answers: pj_(at.row[7], {}), start: start, now: now.getTime(), endsAt: start + mins * 60000 };
    }
    if (!at.r) return { ok: false, error: 'not_started' };
    if (at.row[6]) return { ok: false, error: 'submitted' };
    const ans = lockTimed_(T, new Date(at.row[4]).getTime(), pj_(at.row[7], {}), b.answers && typeof b.answers === 'object' ? b.answers : {}, now.getTime()), js = JSON.stringify(ans);
    if (js.length > MAX_DATA) return { ok: false, error: 'too_large' };
    const late = now.getTime() > new Date(at.row[4]).getTime() + mins * 60000 + 90000;
    if (act === 'testSave') { if (late) return { ok: false, error: 'time_up' }; at.sh.getRange(at.r, 6, 1, 3).setValues([[now, '', js]]); return { ok: true }; }
    const g = gradeTest_(T, ans);
    at.sh.getRange(at.r, 6, 1, 7).setValues([[now, now, js, JSON.stringify(g.auto), '{}', totalOf_(g.auto, {}), late ? 'Có' : '']]);
    sheet_(TEV, E_HEAD).appendRow([now, b.id, u, name, 'submit', late ? 'Nộp bài (muộn)' : (b.auto ? 'Hết giờ – tự nộp' : 'Nộp bài')]);
    return { ok: true, submitted: true };
  }
  /* ---- phần giáo viên ---- */
  if (!teacherOk_(b.key)) return { ok: false, error: 'unauthorized' };
  if (act === 'testAdmin') {
    const ev = rowsOf_(sheet_(TEV, E_HEAD), E_HEAD.length);
    return { ok: true, now: now.getTime(),
      tests: rowsOf_(sheet_(TESTS, T_HEAD), T_HEAD.length).map(r => ({ id: r[0], title: r[1], open: r[2] === true, released: r[3] === true, pass: String(r[4]), test: testDef_(r) })),
      attempts: rowsOf_(sheet_(ATT, A_HEAD), A_HEAD.length).map(r => ({ id: r[1], u: r[2], name: r[3], start: r[4] ? new Date(r[4]).getTime() : 0, last: r[5] ? new Date(r[5]).getTime() : 0,
        submit: r[6] ? new Date(r[6]).getTime() : 0, answers: pj_(r[7], {}), auto: pj_(r[8], {}), manual: pj_(r[9], {}), total: r[10], late: r[11] === 'Có', warns: Number(r[12]) || 0 })),
      events: ev.slice(-600).map(r => ({ t: new Date(r[0]).getTime(), id: r[1], u: r[2], name: r[3], type: r[4], detail: r[5] })) };
  }
  if (act === 'testDef') {
    const T = b.test || {}; if (!T.id || !T.sections) return { ok: false, error: 'missing' };
    const js = JSON.stringify(T); if (js.length > MAX_DATA) return { ok: false, error: 'too_large' };
    const tr = testRow_(T.id);
    if (tr.r) tr.sh.getRange(tr.r, 2).setValue(str_(T.title, 200)), tr.sh.getRange(tr.r, 6, 1, 2).setValues([[now, js]]);
    else tr.sh.appendRow([T.id, str_(T.title, 200), false, false, '', now, js]);
    return { ok: true };
  }
  if (act === 'testMeta') {
    const tr = testRow_(b.id); if (!tr.r) return { ok: false, error: 'no_test' };
    if (b.open != null) tr.sh.getRange(tr.r, 3).setValue(!!b.open);
    if (b.released != null) tr.sh.getRange(tr.r, 4).setValue(!!b.released);
    if (b.pass != null) tr.sh.getRange(tr.r, 5).setValue(str_(b.pass, 40));
    return { ok: true };
  }
  if (act === 'testDelete') {
    const tr = testRow_(b.id); if (!tr.r) return { ok: false, error: 'no_test' };
    const T = testDef_(tr.row) || {}, files = [];
    (T.sections || []).forEach(sec => { [sec.file].concat((sec.parts || []).map(p => p.audio)).forEach(f => { const m = String(f || '').match(/^drive:(.+)$/); if (m) files.push(m[1]); }); });
    tr.sh.deleteRow(tr.r);
    const others = JSON.stringify(rowsOf_(sheet_(TESTS, T_HEAD), T_HEAD.length).map(r => r[6]));
    files.forEach(id => { if (others.indexOf(id) < 0) trash_(id); });          /* file nghe chỉ bỏ vào thùng rác Drive nếu đề khác không dùng */
    const att = filterRows_(sheet_(ATT, A_HEAD), A_HEAD.length, r => String(r[1]) !== String(b.id));
    filterRows_(sheet_(TEV, E_HEAD), E_HEAD.length, r => String(r[1]) !== String(b.id));
    return { ok: true, attempts: att };
  }
  if (act === 'testClearEvents') {
    const removed = filterRows_(sheet_(TEV, E_HEAD), E_HEAD.length, r => r[1] !== b.id);
    const sh = sheet_(ATT, A_HEAD), rows = rowsOf_(sh, A_HEAD.length);
    rows.forEach((r, i) => { if (r[1] === b.id && r[12]) sh.getRange(i + 2, 13).setValue(0); });
    return { ok: true, removed: removed };
  }
  if (act === 'testGrade' || act === 'testReset') {
    const at = attRow_(b.id, b.user); if (!at.r) return { ok: false, error: 'no_attempt' };
    if (act === 'testReset') { at.sh.deleteRow(at.r);
      filterRows_(sheet_(TEV, E_HEAD), E_HEAD.length, r => !(r[1] === b.id && String(r[2]).toLowerCase() === String(b.user).toLowerCase())); return { ok: true }; }
    const manual = b.manual || {}, auto = pj_(at.row[8], {});
    at.sh.getRange(at.r, 10, 1, 2).setValues([[JSON.stringify(manual), totalOf_(auto, manual)]]);
    return { ok: true, total: totalOf_(auto, manual) };
  }
  return null;
}


/* ================== LUYỆN HỘI THOẠI VỚI AI (Claude) ==================
   b = { action:'chat', u, token, mode:'talk'|'review'|'ping', topic, level, lesson, messages:[{role,content}] } */
function chat_(b) {
  const P = PropertiesService.getScriptProperties(), key = P.getProperty('AI_API_KEY');
  if (!key) return { ok: false, error: 'no_ai' };
  if (b.mode === 'ping') return { ok: true };
  const ac = sheet_(ACCOUNTS, AC_HEAD);
  if (!authRow_(ac, b.u, b.token)) return { ok: false, error: 'auth' };
  const limit = +(P.getProperty('AI_DAILY_LIMIT') || 120), cache = CacheService.getScriptCache();
  const ck = 'ai:' + String(b.u).toLowerCase() + ':' + Utilities.formatDate(new Date(), 'Asia/Ho_Chi_Minh', 'yyyyMMdd');
  const used = +(cache.get(ck) || 0); if (used >= limit) return { ok: false, error: 'limit' };
  cache.put(ck, String(used + 1), 6 * 3600);
  const topic = str_(b.topic, 200), msgs = (Array.isArray(b.messages) ? b.messages : []).slice(-24)
    .map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: str_(m.content, 600) }));
  const base = 'Bạn là "Tiểu Ngữ" (小语), bạn luyện nói tiếng Trung thân thiện cho học viên Việt Nam trình độ sơ cấp (giáo trình 发展汉语·初级综合, khoảng bài ' + str_(b.lesson, 10) + '). Chủ đề hội thoại: ' + topic + '. ';
  let system, messages;
  if (b.mode === 'review') {
    system = base + 'Nhiệm vụ: chấm từng câu học viên đã nói (đã chuyển giọng nói thành chữ nên có thể có lỗi nhận dạng đồng âm – bỏ qua lỗi chỉ do đồng âm). Với mỗi câu: ok=true nếu đúng ngữ pháp và tự nhiên; nếu sai, đưa câu sửa đúng ngắn gọn ở trình độ sơ cấp. Chỉ trả về JSON hợp lệ, không thêm chữ nào khác: {"items":[{"said":"...","ok":true|false,"fix":"câu đúng (chữ Hán)","py":"pinyin của câu đúng","vi":"nghĩa tiếng Việt","note":"giải thích lỗi bằng tiếng Việt, 1 câu"}],"summary":"nhận xét chung bằng tiếng Việt, 1-2 câu, khích lệ"}';
    messages = [{ role: 'user', content: 'Hội thoại:\n' + msgs.map(m => (m.role === 'assistant' ? 'Tiểu Ngữ: ' : 'Học viên: ') + m.content).join('\n') }];
  } else {
    system = base + 'Chỉ dùng từ vựng và ngữ pháp đơn giản. Mỗi lượt nói tối đa 2 câu ngắn bằng chữ Hán giản thể và luôn kết thúc bằng một câu hỏi để học viên trả lời, giữ đúng chủ đề. KHÔNG sửa lỗi trong lúc nói chuyện (cuối buổi mới sửa). Chỉ trả về JSON hợp lệ: {"say":"câu tiếng Trung","py":"pinyin có dấu","vi":"dịch tiếng Việt"}';
    messages = msgs.length ? msgs : [{ role: 'user', content: '(Bắt đầu cuộc trò chuyện: hãy chào và hỏi câu đầu tiên.)' }];
    if (messages[0].role === 'assistant') messages.unshift({ role: 'user', content: '(Bắt đầu)' });
  }
  const res = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
    payload: JSON.stringify({ model: P.getProperty('AI_MODEL') || 'claude-haiku-5-5', max_tokens: b.mode === 'review' ? 1500 : 300, system: system, messages: messages })
  });
  if (res.getResponseCode() !== 200) return { ok: false, error: 'ai_http_' + res.getResponseCode() };
  const text = (JSON.parse(res.getContentText()).content || []).map(c => c.text || '').join('');
  const m = text.match(/\{[\s\S]*\}/);
  try { return { ok: true, data: JSON.parse(m ? m[0] : text) }; } catch (err) { return { ok: true, data: b.mode === 'review' ? { items: [], summary: text } : { say: text, py: '', vi: '' } }; }
}


/* ======================= LUYỆN NGỮ ÂM =======================
   - Audio mẫu: giáo viên ghi âm từng từ / câu, lưu ở thư mục "Weiwei - File nghe bài đọc" (ai có link cũng nghe được).
   - Bài ghi âm của học viên: lưu ở thư mục riêng "Weiwei - Ghi âm học viên" (KHÔNG chia sẻ); chỉ chính học viên đó
     và giáo viên (TEACHER_KEY) nghe được qua Apps Script. Mỗi học viên giữ 1 bản mới nhất cho mỗi từ / câu. */
const PREF = 'PronRef', PSUB = 'PronSubs';
const PR_HEAD = ['Khoá mục', 'Cấp', 'Bài', 'Mục', 'Drive id', 'Cập nhật'];
const PS_HEAD = ['Khoá', 'Tên đăng nhập', 'Họ tên', 'Cấp', 'Bài', 'Mục', 'Nội dung', 'Drive id', 'Nộp lúc', 'Nhận xét', 'Nhận xét lúc', 'Học viên đã xem'];
const REC_FOLDER = 'Weiwei - Ghi âm học viên';
const MAX_REC = 2500000; // ~1,8 MB âm thanh (base64)
function recFolder_() { const it = DriveApp.getFoldersByName(REC_FOLDER); return it.hasNext() ? it.next() : DriveApp.createFolder(REC_FOLDER); }
function trash_(id) { try { if (id) DriveApp.getFileById(String(id)).setTrashed(true); } catch (e) {} }
function findKey_(sh, n, key) { const rows = rowsOf_(sh, n); for (let i = 0; i < rows.length; i++) if (String(rows[i][0]) === key) return { r: i + 2, row: rows[i] }; return { r: 0, row: null }; }
function ms_(v) { return v ? new Date(v).getTime() : 0; }
function locked_(fn) { const l = LockService.getScriptLock(); l.waitLock(25000); try { return fn(); } finally { l.releaseLock(); } }
function pronAction_(act, b, ac) {
  const lv = str_(b.level, 10), les = Number(b.lesson) || 0, item = str_(b.item, 120);
  if (act === 'pronRef') {   // ai cũng xem được audio mẫu
    const refs = {};
    rowsOf_(sheet_(PREF, PR_HEAD), PR_HEAD.length).forEach(r => { if (String(r[1]) === lv && Number(r[2]) === les) refs[String(r[3])] = String(r[4]); });
    if (!b.data) return { ok: true, refs: refs };
    /* gửi kèm luôn dữ liệu các file audio mẫu của bài (vài chục file nhỏ) để học viên bấm là nghe ngay */
    const audio = {}; let tot = 0;
    Object.keys(refs).forEach(it => { if (tot > 6000000) return; try { const bl = DriveApp.getFileById(refs[it]).getBlob(), d = Utilities.base64Encode(bl.getBytes()); tot += d.length; audio[it] = { mime: bl.getContentType(), data: d }; } catch (e) {} });
    return { ok: true, refs: refs, audio: audio };
  }
  if (act === 'pronSubmit' || act === 'pronMine' || act === 'pronMyAudio' || act === 'pronSeen') {
    const r = authRow_(ac, b.u, b.token); if (!r) return { ok: false, error: 'auth' };
    const u = String(ac.getRange(r, C.user).getValue()).toLowerCase(), name = String(ac.getRange(r, C.name).getValue());
    const sh = sheet_(PSUB, PS_HEAD);
    if (act === 'pronMine') {
      const out = {};
      rowsOf_(sh, PS_HEAD.length).forEach(x => { if (String(x[1]).toLowerCase() === u && String(x[3]) === lv && Number(x[4]) === les)
        out[String(x[5])] = { id: String(x[7]), at: ms_(x[8]), comment: String(x[9] || ''), cAt: ms_(x[10]), seen: ms_(x[11]) }; });
      return { ok: true, mine: out };
    }
    if (act === 'pronSeen') return locked_(() => {
      const rows = rowsOf_(sh, PS_HEAD.length), now = new Date();
      rows.forEach((x, i) => { if (String(x[1]).toLowerCase() === u && String(x[3]) === lv && Number(x[4]) === les && x[9] && !x[11]) sh.getRange(i + 2, 12).setValue(now); });
      return { ok: true };
    });
    if (act === 'pronMyAudio') {
      const f = findKey_(sh, PS_HEAD.length, [u, lv, les, item].join('|'));
      if (!f.r) return { ok: false, error: 'not_found' };
      try { const bl = DriveApp.getFileById(String(f.row[7])).getBlob(); return { ok: true, mime: bl.getContentType(), data: Utilities.base64Encode(bl.getBytes()) }; }
      catch (e) { return { ok: false, error: 'not_found' }; }
    }
    /* pronSubmit */
    if (!lv || !les || !item || !b.data) return { ok: false, error: 'missing' };
    if (String(b.data).length > MAX_REC) return { ok: false, error: 'too_large' };
    const mime = str_(b.mime, 60) || 'audio/webm', ext = mime.indexOf('mp4') >= 0 ? 'm4a' : mime.indexOf('ogg') >= 0 ? 'ogg' : 'webm';
    const file = recFolder_().createFile(Utilities.newBlob(Utilities.base64Decode(b.data), mime, [u, lv, 'bai' + les, item.replace(/[^\w一-鿿]+/g, '_')].join('-') + '.' + ext));
    const key = [u, lv, les, item].join('|'), now = new Date();
    const row = [key, u, name, lv, les, item, str_(b.text, 200), file.getId(), now, '', '', ''];
    const old = locked_(() => { const f = findKey_(sh, PS_HEAD.length, key); if (f.r) sh.getRange(f.r, 1, 1, PS_HEAD.length).setValues([row]); else sh.appendRow(row); return f.r ? f.row[7] : ''; });
    trash_(old);
    return { ok: true, id: file.getId(), at: now.getTime() };
  }
  /* ---- phần giáo viên ---- */
  if (!teacherOk_(b.key)) return { ok: false, error: 'unauthorized' };
  if (act === 'pronRefSet') {
    if (!lv || !les || !item || !b.data) return { ok: false, error: 'missing' };
    const f0 = audioFolder_().createFile(Utilities.newBlob(Utilities.base64Decode(b.data), str_(b.mime, 60) || 'audio/mpeg', ['mau', lv, 'bai' + les, item.replace(/[^\w一-鿿]+/g, '_')].join('-') + (str_(b.ext, 6) ? '.' + str_(b.ext, 6) : '')));
    try { f0.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (err) {}
    const sh = sheet_(PREF, PR_HEAD), key = [lv, les, item].join('|'), row = [key, lv, les, item, f0.getId(), new Date()];
    const old = locked_(() => { const f = findKey_(sh, PR_HEAD.length, key); if (f.r) sh.getRange(f.r, 1, 1, PR_HEAD.length).setValues([row]); else sh.appendRow(row); return f.r ? f.row[4] : ''; });
    trash_(old);
    return { ok: true, id: f0.getId() };
  }
  if (act === 'pronRefDel') {
    const sh = sheet_(PREF, PR_HEAD);
    const old = locked_(() => { const f = findKey_(sh, PR_HEAD.length, [lv, les, item].join('|')); if (f.r) sh.deleteRow(f.r); return f.r ? f.row[4] : ''; });
    trash_(old);
    return { ok: true };
  }
  if (act === 'pronSubs') {
    return { ok: true, subs: rowsOf_(sheet_(PSUB, PS_HEAD), PS_HEAD.length).map(x => ({ k: String(x[0]), u: String(x[1]), name: String(x[2]), level: String(x[3]), lesson: Number(x[4]),
      item: String(x[5]), text: String(x[6]), id: String(x[7]), at: ms_(x[8]), comment: String(x[9] || ''), cAt: ms_(x[10]), seen: ms_(x[11]) })) };
  }
  if (act === 'pronAudio') {
    const f = findKey_(sheet_(PSUB, PS_HEAD), PS_HEAD.length, str_(b.k, 200));
    if (!f.r) return { ok: false, error: 'not_found' };
    try { const bl = DriveApp.getFileById(String(f.row[7])).getBlob(); return { ok: true, mime: bl.getContentType(), data: Utilities.base64Encode(bl.getBytes()) }; }
    catch (e) { return { ok: false, error: 'not_found' }; }
  }
  if (act === 'pronComment') {
    const sh = sheet_(PSUB, PS_HEAD), c = str_(b.comment, 1000), now = new Date();
    return locked_(() => { const f = findKey_(sh, PS_HEAD.length, str_(b.k, 200));
      if (!f.r) return { ok: false, error: 'not_found' };
      sh.getRange(f.r, 10, 1, 3).setValues([[c, c ? now : '', '']]);
      return { ok: true, cAt: c ? now.getTime() : 0 }; });
  }
  return null;
}


/* ======================= BÀI TẬP VỀ NHÀ =======================
   Mỗi dòng: Mã | Tiêu đề | Cập nhật | Nội dung (JSON: hạn nộp, giao cho lớp/học viên nào, các bài + hoạt động cần làm).
   Web tự xét học viên đã làm xong chưa từ tiến độ học (không cần nộp riêng). */
const HW = 'BaiTapVeNha', HW_HEAD = ['Mã', 'Tiêu đề', 'Cập nhật', 'Nội dung (JSON)'];
function hwAll_() { return rowsOf_(sheet_(HW, HW_HEAD), HW_HEAD.length).map(r => { try { return JSON.parse(r[3]); } catch (e) { return null; } }).filter(Boolean); }
function hwAction_(act, b, ac) {
  if (act === 'hwList') {
    const r = authRow_(ac, b.u, b.token); if (!r) return { ok: false, error: 'auth' };
    const p = profileOf_(row_(ac, r)), u = p.username.toLowerCase(), g = p.cls + '|' + p.level;
    const list = hwAll_().filter(h => (h.students || []).map(x => String(x).toLowerCase()).indexOf(u) >= 0 || (h.groups || []).indexOf(g) >= 0);
    return { ok: true, now: Date.now(), homework: list };
  }
  if (!teacherOk_(b.key)) return { ok: false, error: 'unauthorized' };
  if (act === 'hwAdmin') return { ok: true, now: Date.now(), homework: hwAll_() };
  const sh = sheet_(HW, HW_HEAD), rows = rowsOf_(sh, HW_HEAD.length);
  if (act === 'hwSave') {
    const H = b.hw || {}; if (!H.id || !Array.isArray(H.items)) return { ok: false, error: 'missing' };
    const js = JSON.stringify(H); if (js.length > MAX_DATA) return { ok: false, error: 'too_large' };
    const i = rows.findIndex(x => String(x[0]) === String(H.id));
    if (i >= 0) sh.getRange(i + 2, 2, 1, 3).setValues([[str_(H.title, 200), new Date(), js]]);
    else sh.appendRow([H.id, str_(H.title, 200), new Date(), js]);
    return { ok: true };
  }
  if (act === 'hwDelete') {
    const i = rows.findIndex(x => String(x[0]) === String(b.id)); if (i >= 0) sh.deleteRow(i + 2);
    return { ok: true };
  }
  return null;
}


/* ======================= THI NÓI (HSKK) =======================
   Trang hskk.html: học viên thi nói, mỗi câu ghi âm xong gửi ngay lên Google Drive (thư mục "Weiwei - Thi nói HSKK").
   Sheet HSKK: mỗi dòng là một lượt thi. Các thao tác chạy ngoài khoá chung; chỉ khoá đúng lúc ghi sheet. */
const HK = 'HSKK', HK_HEAD = ['Mã lượt', 'Tài khoản', 'Họ tên', 'Đề', 'Bắt đầu', 'Nộp lúc', 'Bài làm (JSON)', 'Điểm', 'Nhận xét (JSON)', 'Công bố'];
const HK_FOLDER = 'Weiwei - Thi nói HSKK', HK_MAX = 4000000;
function hkFolder_() { const it = DriveApp.getFoldersByName(HK_FOLDER); return it.hasNext() ? it.next() : DriveApp.createFolder(HK_FOLDER); }
function hkOpen_() { try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('HSKK_OPEN') || '{}'); } catch (e) { return {}; } }
function hkRow_(row) { let data = {}, note = {}; try { data = JSON.parse(row[6] || '{}'); } catch (e) {} try { note = JSON.parse(row[8] || '{}'); } catch (e) {}
  return { id: String(row[0]), u: String(row[1]), name: String(row[2]), exam: String(row[3]), start: ms_(row[4]), submitted: ms_(row[5]), data: data, score: row[7] === '' ? null : Number(row[7]), note: note, released: row[9] === true || row[9] === 'TRUE' }; }
function hkFind_(sh, id) { return findKey_(sh, HK_HEAD.length, String(id)); }
function hkStudent_(b) { const ac = sheet_(ACCOUNTS, AC_HEAD), r = authRow_(ac, b.u, b.token); return r ? profileOf_(row_(ac, r)) : null; }
function hkPublic_(a, withGrade) { const o = { id: a.id, exam: a.exam, start: a.start, submitted: a.submitted, sbd: a.data.sbd || '', items: Object.keys(a.data.items || {}), released: a.released };
  if (withGrade && a.released) { o.score = a.score; o.note = a.note; o.rec = a.data.items || {}; } return o; }
function hskkAction_(act, b) {
  const sh = sheet_(HK, HK_HEAD);
  /* ---------- học viên ---------- */
  if (act === 'hskkList') { const p = hkStudent_(b); if (!p) return { ok: false, error: 'auth' };
    const mine = rowsOf_(sh, HK_HEAD.length).map(hkRow_).filter(a => a.u.toLowerCase() === p.username.toLowerCase());
    return { ok: true, open: hkOpen_(), attempts: mine.map(a => hkPublic_(a, true)) }; }
  if (act === 'hskkStart') { const p = hkStudent_(b); if (!p) return { ok: false, error: 'auth' };
    const ex = String(b.exam || ''); if (!hkOpen_()[ex]) return { ok: false, error: 'closed' };
    return locked_(() => {
      const rows = rowsOf_(sh, HK_HEAD.length).map(hkRow_), old = rows.find(a => a.u.toLowerCase() === p.username.toLowerCase() && a.exam === ex);
      if (old) return { ok: true, attempt: hkPublic_(old, true) };
      const id = 'hk' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), data = { sbd: str_(b.sbd, 40), items: {}, drafts: {} };
      sh.appendRow([id, p.username, p.name, ex, new Date(), '', JSON.stringify(data), '', '{}', false]);
      return { ok: true, attempt: { id: id, exam: ex, start: Date.now(), submitted: 0, sbd: data.sbd, items: [], released: false } };
    }); }
  if (act === 'hskkUp') { const p = hkStudent_(b); if (!p) return { ok: false, error: 'auth' };
    if (!b.data || String(b.data).length > HK_MAX) return { ok: false, error: 'too_large' };
    const f0 = hkFind_(sh, b.attempt); if (!f0.row) return { ok: false, error: 'not_found' }; const a0 = hkRow_(f0.row);
    if (a0.u.toLowerCase() !== p.username.toLowerCase()) return { ok: false, error: 'forbidden' };
    if (a0.submitted) return { ok: false, error: 'submitted' };
    const item = str_(b.item, 20), ext = /mp4|aac|m4a/.test(String(b.mime)) ? 'm4a' : 'webm';
    const file = hkFolder_().createFile(Utilities.newBlob(Utilities.base64Decode(b.data), str_(b.mime, 60) || 'audio/webm', `${a0.exam}_${p.username}_${item}.${ext}`));
    return locked_(() => { const f = hkFind_(sh, b.attempt), a = hkRow_(f.row), old = (a.data.items || {})[item];
      a.data.items = a.data.items || {}; a.data.items[item] = { id: file.getId(), sec: Number(b.sec) || 0, at: Date.now() };
      sh.getRange(f.r, 7).setValue(JSON.stringify(a.data)); if (old && old.id) trash_(old.id);
      return { ok: true, item: item }; }); }
  if (act === 'hskkSubmit') { const p = hkStudent_(b); if (!p) return { ok: false, error: 'auth' };
    return locked_(() => { const f = hkFind_(sh, b.attempt); if (!f.row) return { ok: false, error: 'not_found' }; const a = hkRow_(f.row);
      if (a.u.toLowerCase() !== p.username.toLowerCase()) return { ok: false, error: 'forbidden' };
      if (!a.submitted) { a.data.drafts = b.drafts && typeof b.drafts === 'object' ? b.drafts : {}; a.data.early = !!b.early;
        sh.getRange(f.r, 6, 1, 2).setValues([[new Date(), JSON.stringify(a.data)]]); }
      return { ok: true }; }); }
  if (act === 'hskkAudio') {   /* giáo viên nghe mọi bài; học viên chỉ nghe bài của mình sau khi cô công bố */
    const f = hkFind_(sh, b.attempt); if (!f.row) return { ok: false, error: 'not_found' }; const a = hkRow_(f.row), it = (a.data.items || {})[str_(b.item, 20)];
    if (!teacherOk_(b.key)) { const p = hkStudent_(b); if (!p || p.username.toLowerCase() !== a.u.toLowerCase() || !a.released) return { ok: false, error: 'forbidden' }; }
    if (!it) return { ok: false, error: 'no_audio' };
    try { const bl = DriveApp.getFileById(it.id).getBlob(); return { ok: true, mime: bl.getContentType(), data: Utilities.base64Encode(bl.getBytes()) }; } catch (e) { return { ok: false, error: 'not_found' }; } }
  /* ---------- giáo viên ---------- */
  if (!teacherOk_(b.key)) return { ok: false, error: 'unauthorized' };
  if (act === 'hskkAdmin') return { ok: true, open: hkOpen_(), attempts: rowsOf_(sh, HK_HEAD.length).map(hkRow_) };
  if (act === 'hskkOpen') return locked_(() => { const o = hkOpen_(); if (b.open) o[str_(b.exam, 40)] = true; else delete o[str_(b.exam, 40)];
    PropertiesService.getScriptProperties().setProperty('HSKK_OPEN', JSON.stringify(o)); return { ok: true, open: o }; });
  if (act === 'hskkGrade') return locked_(() => { const f = hkFind_(sh, b.attempt); if (!f.row) return { ok: false, error: 'not_found' };
    const sc = b.score === '' || b.score == null ? '' : Number(b.score);
    sh.getRange(f.r, 8, 1, 3).setValues([[sc, JSON.stringify(b.note && typeof b.note === 'object' ? b.note : {}), !!b.release]]); return { ok: true }; });
  if (act === 'hskkDelete') return locked_(() => { const f = hkFind_(sh, b.attempt); if (!f.row) return { ok: true };
    const a = hkRow_(f.row); Object.values(a.data.items || {}).forEach(x => trash_(x.id)); sh.deleteRow(f.r); return { ok: true }; });
  return null;
}


/* ================== PHÒNG CHƠI TRÊN LỚP (game đồng bộ) ==================
   Trạng thái phòng giữ trong CacheService (tối đa 6 giờ), không ghi Sheet trừ lúc kết thúc (lưu điểm vào sheet "PhongChoi").
   - roomCreate  (key, game, set, title)        → giáo viên tạo phòng, nhận mã 4 số
   - roomJoin    (u, token, code)               → học viên vào phòng, nhận sid
   - roomState   (code, [key] | [u, sid])       → trạng thái + người chơi (+ câu trả lời khi giáo viên hỏi hoặc đã công bố)
   - roomAnswer  (code, u, sid, q, ans, ok, ms) → học viên nộp câu trả lời (mỗi câu một lần)
   - roomCtl     (key, code, cmd[, q])          → start | next | goto | replay | reveal | end
*/
const RM_TTL = 21600, RM_HEAD = ['Thời gian', 'Mã phòng', 'Game', 'Tài khoản', 'Họ tên', 'Điểm', 'Số câu đúng', 'Số câu đã trả lời'];
function rmGet_(k, d) { const v = CacheService.getScriptCache().get(k); if (!v) return d; try { return JSON.parse(v); } catch (e) { return d; } }
function rmPut_(k, v) { CacheService.getScriptCache().put(k, JSON.stringify(v), RM_TTL); }
function rmLock_(fn) { const l = LockService.getScriptLock(); l.waitLock(10000); try { return fn(); } finally { l.releaseLock(); } }
function roomAction_(act, b) {
  const now = Date.now(), code = String(b.code || '').replace(/\D/g, '').slice(0, 4), K = 'R:' + code;
  if (act === 'roomCreate') {
    if (!teacherOk_(b.key)) return { ok: false, error: 'unauthorized' };
    let c = ''; for (let i = 0; i < 30; i++) { c = String(1000 + Math.floor(Math.random() * 9000)); if (!rmGet_('R:' + c, null)) break; }
    const st = { code: c, game: str_(b.game, 30), set: str_(b.set, 20), title: str_(b.title, 80), n: Math.max(0, Math.min(200, +b.n || 0)), q: -1, phase: 'lobby', t0: 0, rev: 1, rp: 0, created: now };
    rmPut_('R:' + c, st); rmPut_('R:' + c + ':pl', {}); rmPut_('R:' + c + ':sc', {});
    return { ok: true, state: st, now: now };
  }
  const st = rmGet_(K, null); if (!st) return { ok: false, error: 'no_room' };
  const pl = rmGet_(K + ':pl', {}), isT = !!b.key && teacherOk_(b.key);
  const ansKeys = q => Object.keys(pl).map(u => K + ':a:' + q + ':' + u);
  const answers = q => { if (q < 0) return {}; const all = CacheService.getScriptCache().getAll(ansKeys(q)), out = {};
    Object.keys(all).forEach(k => { try { out[k.split(':').pop()] = JSON.parse(all[k]); } catch (e) {} }); return out; };
  if (act === 'roomJoin') {
    const ac = sheet_(ACCOUNTS, AC_HEAD), r = authRow_(ac, b.u, b.token); if (!r) return { ok: false, error: 'auth' };
    const u = String(b.u).toLowerCase(), name = String(ac.getRange(r, C.name).getValue() || u);
    return rmLock_(() => { const p = rmGet_(K + ':pl', {}); const sid = (p[u] && p[u].sid) || Utilities.getUuid().slice(0, 12);
      p[u] = { name: str_(name, 60), sid: sid, j: now }; rmPut_(K + ':pl', p); return { ok: true, sid: sid, name: name, state: st, now: now }; });
  }
  if (act === 'roomState') {
    const u = String(b.u || '').toLowerCase(), me = pl[u] && pl[u].sid === b.sid ? u : '';
    const out = { ok: true, state: st, now: now, players: Object.keys(pl).map(k => ({ u: k, name: pl[k].name })), scores: rmGet_(K + ':sc', {}) };
    if (isT || st.phase === 'reveal' || st.phase === 'end') out.answers = answers(st.q);
    else if (me) { const a = rmGet_(K + ':a:' + st.q + ':' + me, null); out.answers = a ? { [me]: a } : {}; }
    return out;
  }
  if (act === 'roomAnswer') {
    const u = String(b.u || '').toLowerCase(); if (!pl[u] || pl[u].sid !== b.sid) return { ok: false, error: 'auth' };
    if (st.phase !== 'play' || +b.q !== st.q) return { ok: false, error: 'closed' };
    const k = K + ':a:' + st.q + ':' + u; if (rmGet_(k, null)) return { ok: true, dup: true };
    rmPut_(k, { ans: str_(JSON.stringify(b.ans || ''), 300), ok: !!b.ok, ms: Math.max(0, Math.min(600000, +b.ms || 0)), at: now });
    return { ok: true };
  }
  if (act === 'roomCtl') {
    if (!isT) return { ok: false, error: 'unauthorized' };
    return rmLock_(() => {
      const s = rmGet_(K, st), cmd = String(b.cmd || '');
      if (cmd === 'start' || cmd === 'next' || cmd === 'goto') {
        s.q = cmd === 'start' ? 0 : cmd === 'next' ? s.q + 1 : Math.max(0, +b.q || 0);
        s.phase = 'play'; s.t0 = now + 2500; s.rp = 0;
      } else if (cmd === 'replay') { s.rp++; s.t0 = now + 1800; }
      else if (cmd === 'reveal' && s.phase === 'play') {
        const a = answers(s.q), sc = rmGet_(K + ':sc', {});
        Object.keys(a).forEach(u => { const x = sc[u] || { p: 0, ok: 0, n: 0 }; x.n++;
          if (a[u].ok){ x.ok++; x.p += 100 + Math.max(0, Math.round(50 - a[u].ms / 600)); } sc[u] = x; });
        rmPut_(K + ':sc', sc); s.phase = 'reveal';
      } else if (cmd === 'end') {
        s.phase = 'end'; const sc = rmGet_(K + ':sc', {}), rows = Object.keys(pl).map(u => [new Date(), s.code, s.game + (s.set ? ' · ' + s.set : ''), u, pl[u].name, (sc[u] || {}).p || 0, (sc[u] || {}).ok || 0, (sc[u] || {}).n || 0]);
        if (rows.length) { const sh = sheet_('PhongChoi', RM_HEAD); sh.getRange(sh.getLastRow() + 1, 1, rows.length, RM_HEAD.length).setValues(rows); }
      } else return { ok: false, error: 'bad_cmd' };
      s.rev++; rmPut_(K, s); return { ok: true, state: s, now: now };
    });
  }
  return null;
}
