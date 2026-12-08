/* =====================================================================
   Phòng chơi đồng bộ cả lớp – dùng chung cho các mini game (games/*.html)
   Cô mở phòng (mã 4 số) và điều khiển từng câu; học viên vào phòng trên máy mình, cùng xem phim, cùng trả lời.
   Game khai báo window.LIVEGAME = {
     id, title, sets: { khoá: [câu…] }, names: { khoá: "tên" }, def: "khoá mặc định",
     setup(q, host)   – dựng cảnh + vẽ phần trả lời vào #qa (học viên gọi LV.send(ans, ok) khi trả lời)
     play(q, tok)     – chạy phim của câu
     show(q, v)       – chữ ngắn mô tả câu trả lời v (cho bảng của cô)
     explain(q, v)    – lời giải thích khi sai
     reveal(q, host)  – hiệu ứng khi công bố đáp án (mũi tên…)
     full(q)          – [câu chữ Hán, pinyin, nghĩa]
     summary()        – (tuỳ chọn) bảng tổng kết cuối giờ
   }
   Cần có sẵn trong trang: $, sleep, G (token, py, mute), topbar, bindTop, SND, say, home.
   ===================================================================== */
(function(){
const API = "https://script.google.com/macros/s/AKfycbzKTOv7Vi0zpXuJhf3lJGDxlEaUaDoeySDbylBSFOjl0FHiu8oUaYMMW2txh9BV_SLm/exec";
const QS = new URLSearchParams(location.search), DEMO = QS.has("demo");
const ss = { get(k){ try{ return sessionStorage.getItem(k); }catch(e){ return null; } }, set(k, v){ try{ sessionStorage.setItem(k, v); }catch(e){} } };
const AUTH = DEMO ? { u: ss.get("lv_demo_u") || (() => { const u = "demo" + Math.floor(Math.random() * 1e6); ss.set("lv_demo_u", u); return u; })(), token: "demo" }
  : (() => { try{ return JSON.parse(localStorage.getItem("ww_auth") || "null"); }catch(e){ return null; } })();
const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const GM = () => window.LIVEGAME;

document.head.insertAdjacentHTML("beforeend", `<style>
.lv-pl{display:flex;flex-wrap:wrap;gap:8px;justify-content:center;margin:16px 0}
.lv-chip{background:#fff;border:3px solid var(--ink);padding:6px 12px;font-weight:700;box-shadow:3px 3px 0 rgba(23,51,42,.2)}
.lv-hst{display:grid;gap:6px;margin:12px 0}
.lv-row{display:grid;grid-template-columns:1fr auto 52px;gap:8px;align-items:center;background:#fff;border:3px solid var(--line);padding:6px 10px;text-align:left}
.lv-row.done{border-color:#FDE68A;background:#FFFBEA}.lv-row.ok{border-color:var(--good);background:#EAF7EE}.lv-row.no{border-color:var(--bad);background:#FCEDEA}
.lv-row.me{border-color:var(--accent);background:#E4F3DC}
.lv-row em{font-style:normal;font-weight:900;color:var(--accent);text-align:right}
.lv-row .han{font-size:18px}
.lv-board{display:grid;gap:8px;max-width:560px;margin:16px auto;font-size:18px}
.lv-in{font-family:var(--body);font-size:18px;padding:8px;width:100%;border:4px solid var(--ink);background:#fff}
.lv-big{display:grid;grid-template-columns:1fr 1fr;gap:16px;max-width:720px;margin:18px auto}
.lv-big button{padding:22px 16px;background:#fff;border:4px solid var(--ink);box-shadow:5px 5px 0 var(--ink);text-align:center}
.lv-big button b{display:block;font-size:22px;margin:6px 0}
.lv-big button small{color:var(--muted)}
.lv-big button span{font-size:44px}
@media (max-width:640px){.lv-big{grid-template-columns:1fr}}
</style>`);

/* ---- chế độ thử (?demo): giả lập máy chủ trong trình duyệt – mở nhiều tab trên cùng máy ---- */
function demoApi(a, b){
  const K = "lv_demo_room", load = () => { try{ return JSON.parse(localStorage.getItem(K)) || null; }catch(e){ return null; } }, save = v => localStorage.setItem(K, JSON.stringify(v)), now = Date.now();
  let R = load();
  if(a === "roomCreate"){ R = { st: { code: String(1000 + Math.floor(Math.random() * 9000)), game: b.game, set: b.set, q: -1, phase: "lobby", t0: 0, rev: 1, rp: 0 }, pl: {}, ans: {}, sc: {} }; save(R); return { ok: true, state: R.st, now }; }
  if(!R || R.st.code !== String(b.code)) return { ok: false, error: "no_room" };
  if(a === "roomJoin"){ const u = String(b.u).toLowerCase(); let n = ss.get("lv_demo_name"); if(!n){ n = "Học viên thử " + (1 + Math.floor(Math.random() * 90)); ss.set("lv_demo_name", n); }
    R.pl[u] = { name: n, sid: "demo" }; save(R); return { ok: true, sid: "demo", name: n, state: R.st, now }; }
  const ansOf = q => { const o = {}; Object.keys(R.pl).forEach(u => { if(R.ans[q + ":" + u]) o[u] = R.ans[q + ":" + u]; }); return o; };
  if(a === "roomState"){ const out = { ok: true, state: R.st, now, players: Object.keys(R.pl).map(u => ({ u, name: R.pl[u].name })), scores: R.sc };
    out.answers = b.key || R.st.phase !== "play" ? ansOf(R.st.q) : Object.fromEntries(Object.entries(ansOf(R.st.q)).filter(([u]) => u === String(b.u).toLowerCase())); return out; }
  if(a === "roomAnswer"){ const k = R.st.q + ":" + String(b.u).toLowerCase(); if(R.st.phase !== "play" || +b.q !== R.st.q) return { ok: false, error: "closed" };
    if(!R.ans[k]) R.ans[k] = { ans: JSON.stringify(b.ans), ok: !!b.ok, ms: b.ms }; save(R); return { ok: true }; }
  if(a === "roomCtl"){ const s0 = R.st, c = b.cmd;
    if(c === "start" || c === "next"){ s0.q = c === "start" ? 0 : s0.q + 1; s0.phase = "play"; s0.t0 = now + 2500; s0.rp = 0; }
    else if(c === "replay"){ s0.rp++; s0.t0 = now + 1800; }
    else if(c === "reveal" && s0.phase === "play"){ const A = ansOf(s0.q); Object.keys(A).forEach(u => { const x = R.sc[u] || { p: 0, ok: 0, n: 0 }; x.n++; if(A[u].ok){ x.ok++; x.p += 100 + Math.max(0, Math.round(50 - A[u].ms / 600)); } R.sc[u] = x; }); s0.phase = "reveal"; }
    else if(c === "end") s0.phase = "end"; else return { ok: false, error: "bad_cmd" };
    s0.rev++; save(R); return { ok: true, state: s0, now }; }
  return { ok: false, error: "unknown_action" };
}
async function api(action, body, ms = 15000){
  if(DEMO){ await sleep(120); return demoApi(action, body); }
  const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), ms);
  try{ const r = await fetch(API, { method: "POST", body: JSON.stringify({ action, ...body }), signal: ctl.signal, redirect: "follow" }); return await r.json(); }
  catch(e){ return { ok: false, error: "network" }; } finally{ clearTimeout(tm); }
}

let L = null;   /* trạng thái phòng hiện tại */
const tkey = () => DEMO ? "demo" : (ss.get("ww_tkey") || "");
const qs = () => GM().sets[L.st.set] || GM().sets[GM().def];
const pyToggle = () => { const f = $("#fullP"); if(f) f.hidden = !G.py; document.querySelectorAll(".pyl").forEach(e => e.hidden = !G.py); };
function stop(){ if(L){ clearTimeout(L.timer); L.stop = true; } L = null; }
function back(){ G.token++; stop(); QS.has("lop") ? entry() : home(); }

/* màn hình chọn vai: cô mở phòng / học viên vào phòng */
function entry(){
  G.token++; stop();
  $("#app").innerHTML = topbar("") + `<div class="px home"><div style="font-size:18px;color:var(--muted)">薇薇中文 · Chơi cả lớp</div><h2 class="han">${esc(GM().title)}</h2>
    <p>Cô mở phòng và điều khiển từng câu. Học viên vào phòng trên máy của mình, cùng xem phim và trả lời.</p>
    <div class="lv-big"><button id="lvJ"><span>👥</span><b>Học viên: vào phòng</b><small>Nhập mã phòng 4 số cô đưa</small></button>
      <button id="lvH"><span>🧑‍🏫</span><b>Giáo viên: mở phòng</b><small>Cần mật khẩu giáo viên</small></button></div>
    ${QS.has("lop") ? `<p style="font-size:14px"><a href="${location.pathname}" style="color:var(--accent)">Tự chơi một mình →</a></p>` : `<p><button class="pbtn" id="lvB" style="font-size:13px;padding:5px 10px">← Quay lại</button></p>`}</div>`;
  bindTop(entry); $("#lvJ").onclick = join; $("#lvH").onclick = host; const b = $("#lvB"); if(b) b.onclick = back;
}
function host(){
  const g = GM(), keys = Object.keys(g.names);
  $("#app").innerHTML = topbar("") + `<div class="px home" style="max-width:640px;margin:0 auto"><h2 style="font-size:36px">Mở phòng chơi</h2>
    <p>Cả lớp vào cùng một phòng. Cô điều khiển từng câu, các bạn trả lời trên máy mình, cô thấy ngay ai đúng ai sai.</p>
    <div style="text-align:left;display:grid;gap:12px;max-width:420px;margin:0 auto">
      ${tkey() ? "" : `<label><b>Mật khẩu giáo viên</b><br><input id="lvK" type="password" class="lv-in" autocomplete="current-password"></label>`}
      <label><b>Chơi phần nào?</b><br><select id="lvS" class="lv-in">${keys.map(k => `<option value="${k}" ${k === g.def ? "selected" : ""}>${esc(g.names[k])}</option>`).join("")}</select></label>
      <button class="pbtn pri" id="lvGo">Tạo phòng ▶</button><p class="fb no" id="lvM"></p></div>
    <p><button class="pbtn" id="lvB" style="font-size:13px;padding:5px 10px">← Quay lại</button></p></div>`;
  bindTop(host); $("#lvB").onclick = entry;
  $("#lvGo").onclick = async () => { const key = tkey() || ($("#lvK") ? $("#lvK").value.trim() : ""), set = $("#lvS").value; if(!key){ $("#lvM").textContent = "Nhập mật khẩu giáo viên."; return; }
    $("#lvGo").disabled = true; $("#lvM").textContent = "Đang tạo phòng…";
    const r = await api("roomCreate", { key, game: g.id, set, title: g.title + " · " + g.names[set], n: g.sets[set].length });
    $("#lvGo").disabled = false;
    if(!r.ok){ $("#lvM").textContent = r.error === "unauthorized" ? "Mật khẩu giáo viên chưa đúng." : r.error === "unknown_action" ? "Máy chủ chưa có phòng chơi – cô cần cập nhật Apps Script." : "Chưa kết nối được máy chủ."; return; }
    if(!DEMO) ss.set("ww_tkey", key);
    L = { role: "host", key, code: r.state.code, skew: r.now - Date.now(), rev: 0, st: null, players: [], answers: {}, scores: {} }; poll(); };
}
function join(){
  if(!AUTH || !AUTH.u){ $("#app").innerHTML = topbar("") + `<div class="px home"><h2 style="font-size:34px">Vào phòng chơi</h2><p>Bạn cần đăng nhập tài khoản trên trang học trước.</p>
    <a class="pbtn pri" href="../" target="_top" style="text-decoration:none;display:inline-block">Về trang học để đăng nhập</a> <button class="pbtn" id="lvB">← Quay lại</button></div>`; bindTop(join); $("#lvB").onclick = entry; return; }
  const pre = (QS.get("room") || "").replace(/\D/g, "").slice(0, 4);
  $("#app").innerHTML = topbar("") + `<div class="px home" style="max-width:560px;margin:0 auto"><h2 style="font-size:36px">Vào phòng chơi</h2><p>Nhập <b>mã phòng 4 số</b> cô đưa:</p>
    <input id="lvC" inputmode="numeric" maxlength="4" value="${pre}" class="lv-in" style="font-size:40px;width:220px;text-align:center;letter-spacing:10px" autocomplete="off">
    <p><button class="pbtn pri" id="lvGo">Vào phòng ▶</button></p><p class="fb no" id="lvM"></p><p><button class="pbtn" id="lvB" style="font-size:13px;padding:5px 10px">← Quay lại</button></p></div>`;
  bindTop(join); $("#lvB").onclick = entry; $("#lvC").focus();
  const go = async () => { const code = $("#lvC").value.replace(/\D/g, ""); if(code.length !== 4){ $("#lvM").textContent = "Mã phòng gồm 4 số."; return; }
    $("#lvGo").disabled = true; $("#lvM").textContent = "Đang vào phòng…";
    const r = await api("roomJoin", { code, u: AUTH.u, token: AUTH.token }); $("#lvGo").disabled = false;
    if(!r.ok){ $("#lvM").textContent = r.error === "no_room" ? "Không tìm thấy phòng – kiểm tra lại mã." : r.error === "auth" ? "Phiên đăng nhập đã hết – đăng nhập lại trên trang học." : r.error === "unknown_action" ? "Máy chủ chưa có phòng chơi." : "Chưa kết nối được máy chủ."; return; }
    if(r.state && r.state.game && r.state.game !== GM().id){ $("#lvM").textContent = "Mã này là phòng của trò chơi khác – kiểm tra lại link cô gửi."; return; }
    L = { role: "player", code, sid: r.sid, name: r.name, skew: r.now - Date.now(), rev: 0, st: null }; poll(); };
  $("#lvGo").onclick = go; $("#lvC").onkeydown = e => { if(e.key === "Enter") go(); };
}
async function poll(){
  if(!L || L.stop) return; const me = L, t0 = Date.now();
  const r = await api("roomState", me.role === "host" ? { code: me.code, key: me.key } : { code: me.code, u: AUTH.u, sid: me.sid }, 8000);
  if(L !== me || me.stop) return;
  if(r.ok){ const rtt = Date.now() - t0, sk = r.now - (t0 + rtt / 2); me.skew = me.skew ? me.skew * .7 + sk * .3 : sk;
    me.players = r.players || []; me.answers = r.answers || {}; me.scores = r.scores || {}; me.err = 0;
    if(r.state.rev !== me.rev){ const prev = me.st; me.st = r.state; me.rev = r.state.rev; apply(prev); } else refresh(); }
  else { me.err = (me.err || 0) + 1;
    if(r.error === "no_room"){ stop(); $("#app").innerHTML = topbar("") + `<div class="px home"><h2 style="font-size:32px">Phòng đã đóng</h2><button class="pbtn pri" id="lvB">Về màn hình chính</button></div>`; bindTop(() => {}); $("#lvB").onclick = back; return; }
    refresh(); }
  me.timer = setTimeout(poll, 1000);
}
const wait = async (tok) => { const w = L.st.t0 - (Date.now() + L.skew); if(w > 0) await sleep(w); return tok === G.token; };
function apply(prev){
  const st = L.st;
  if(st.phase === "lobby") return lobby();
  if(st.phase === "end") return end();
  const q = qs()[st.q]; if(!q) return;
  if(st.phase === "play"){
    if(!prev || prev.q !== st.q || prev.phase !== "play" || !$("#stage")) return question(q);
    if(prev.rp !== st.rp){ const tok = ++G.token; (async () => { if(await wait(tok)) GM().play(q, tok); })(); }
  }
  if(st.phase === "reveal"){ if(!$("#stage") || !prev || prev.q !== st.q) question(q, true); else reveal(q); }
}
function lobby(){
  G.token++; const h = L.role === "host", link = location.origin + location.pathname + "?room=" + L.code;
  $("#app").innerHTML = topbar("Phòng chơi " + L.code) + `<div class="px home">
    ${h && DEMO ? `<div style="background:#FFF7D6;border:3px dashed #E8B52A;padding:10px;margin-bottom:12px">🧪 <b>Chế độ thử</b> (không cần máy chủ): mở thêm vài tab học viên rồi vào mã bên dưới.<br><a class="pbtn" style="display:inline-block;margin-top:8px;text-decoration:none" href="${location.pathname}?demo&room=${L.code}" target="_blank">➕ Mở một tab học viên</a></div>` : ""}
    ${h ? `<p style="margin:0">Các bạn mở trò chơi, bấm <b>“Chơi cả lớp” → “Học viên: vào phòng”</b> và nhập mã:</p><div style="font-size:84px;font-weight:900;letter-spacing:14px;color:var(--accent)">${L.code}</div>
      <p style="color:var(--muted);font-size:14px">hoặc mở link: ${esc(link)}</p><p style="font-weight:700">${esc(GM().names[L.st.set] || "")}</p>`
    : `<h2 style="font-size:34px">Chào ${esc(L.name)}!</h2><p>Đã vào phòng <b>${L.code}</b>. Chờ cô bắt đầu nhé…</p>`}
    <div id="lvPl" class="lv-pl"></div>
    ${h ? `<p><button class="pbtn pri" id="lvStart" style="font-size:20px">Bắt đầu ▶</button></p>` : ""}</div>`;
  bindTop(pyToggle); refresh();
  if(h) $("#lvStart").onclick = () => ctl("start");
}
function refresh(){
  const pl = $("#lvPl"); if(pl) pl.innerHTML = L.players.length ? L.players.map(p => `<span class="lv-chip">👤 ${esc(p.name)}</span>`).join("") : `<span style="color:var(--muted)">Chưa có bạn nào vào phòng…</span>`;
  if(L.role === "host") hostStatus();
  const n = $("#lvNet"); if(n) n.hidden = !(L.err > 2);
}
async function ctl(cmd){
  const b = document.querySelectorAll(".lv-ctl button"); b.forEach(x => x.disabled = true);
  const r = await api("roomCtl", { key: L.key, code: L.code, cmd }); b.forEach(x => x.disabled = false);
  if(r.ok && r.state.rev !== L.rev){ const prev = L.st; L.st = r.state; L.rev = r.state.rev; L.skew = r.now - Date.now();
    if(cmd === "reveal"){ const s = await api("roomState", { code: L.code, key: L.key }); if(s.ok){ L.answers = s.answers || {}; L.scores = s.scores || {}; } }
    apply(prev); }
  else if(!r.ok) alert("Chưa điều khiển được: " + r.error);
}
async function question(q, revealNow){
  const st = L.st, h = L.role === "host", tok = ++G.token, n = qs().length; L.sent = false; G.done = false;
  $("#app").innerHTML = topbar(`Phòng ${L.code} · Câu ${st.q + 1}/${n}`) + `<div class="play"><div class="px stbox"><div class="stage" id="stage"></div></div>
    <div class="px panel"><div class="qhead"><span>Câu ${st.q + 1} / ${n}</span><span id="lvNet" hidden style="color:var(--bad)">Mạng chập chờn…</span></div>
    <div id="qa"></div><div class="fb" id="fb"></div>
    <div class="full" id="full"><div class="han" id="fullH"></div><div class="py" id="fullP" ${G.py ? "" : "hidden"}></div><div class="vi" id="fullV"></div></div>
    <button id="next" hidden></button><button id="sayB" hidden></button><button id="rep" hidden></button>
    ${h ? `<div id="lvHst" class="lv-hst"></div><div class="acts lv-ctl" style="flex-wrap:wrap"><button class="pbtn" id="lvRep">▶ Phát lại</button><button class="pbtn" id="lvRev">Công bố đáp án</button>
      ${st.q + 1 < n ? `<button class="pbtn pri" id="lvNext">Câu tiếp ▶</button>` : `<button class="pbtn pri" id="lvEnd">Kết thúc · xem điểm</button>`}</div>` : `<div id="lvMy"></div>`}</div></div>`;
  bindTop(pyToggle);
  if(h){ $("#lvRep").onclick = () => ctl("replay"); $("#lvRev").onclick = () => ctl("reveal");
    const nx = $("#lvNext"); if(nx) nx.onclick = () => ctl("next"); const en = $("#lvEnd"); if(en) en.onclick = () => ctl("end"); }
  GM().setup(q, h);
  if(h){ $("#qa").querySelectorAll("button").forEach(b => { if(!b.dataset.pv) b.disabled = true; }); hostStatus(); }
  else $("#fb").textContent = "";
  if(revealNow) return reveal(q);
  if(await wait(tok)) GM().play(q, tok);
}
/* học viên gửi câu trả lời (game gọi) */
async function send(ans, ok){
  if(!L || L.role !== "player" || L.sent || L.st.phase !== "play") return; L.sent = true; G.done = true;
  document.querySelectorAll("#qa button").forEach(b => { if(!b.dataset.pv) b.disabled = true; });
  const fb = $("#fb"); fb.className = "fb"; fb.textContent = "Đã gửi ✓ – chờ cô công bố đáp án…";
  const r = await api("roomAnswer", { code: L.code, u: AUTH.u, sid: L.sid, q: L.st.q, ans, ok, ms: Math.max(0, Date.now() + L.skew - L.st.t0) });
  if(!r.ok && r.error === "closed") fb.textContent = "Hết giờ trả lời câu này rồi.";
}
function hostStatus(){
  const box = $("#lvHst"); if(!box) return; const q = qs()[L.st.q], rev = L.st.phase === "reveal";
  box.innerHTML = L.players.map(p => { const a = L.answers[p.u]; let txt = "⏳ đang làm…", cls = "";
    if(a){ let v = {}; try{ v = JSON.parse(a.ans); }catch(e){}
      txt = rev ? `${a.ok ? "✅" : "❌"} <span class="han">${esc(GM().show(q, v))}</span> <small>${(a.ms / 1000).toFixed(1)}s</small>` : `✔ đã trả lời <small>${(a.ms / 1000).toFixed(1)}s</small>`; cls = rev ? (a.ok ? "ok" : "no") : "done"; }
    return `<div class="lv-row ${cls}"><b>${esc(p.name)}</b><span>${txt}</span><em>${(L.scores[p.u] || {}).p || 0}</em></div>`; }).join("") || `<p style="color:var(--muted)">Chưa có bạn nào trong phòng.</p>`;
}
function reveal(q){
  G.token++; G.done = true; const h = L.role === "host", [hz, py, vi] = GM().full(q);
  $("#fullH").textContent = hz; $("#fullP").textContent = py; $("#fullV").textContent = vi; $("#full").style.display = "block";
  document.querySelectorAll("#qa button").forEach(b => { if(!b.dataset.pv) b.disabled = true; });
  if(h){ hostStatus(); say(hz.replace(/[。！，？]/g, "")); }
  else { const u = AUTH.u.toLowerCase(), a = L.answers[u], sc = (L.scores[u] || {}).p || 0, fb = $("#fb");
    if(!a){ fb.className = "fb no"; fb.textContent = "Bạn chưa trả lời câu này."; }
    else if(a.ok){ SND.ok(); fb.className = "fb ok"; fb.textContent = "Đúng rồi! 太棒了！"; }
    else { SND.no(); let v = {}; try{ v = JSON.parse(a.ans); }catch(e){} fb.className = "fb no"; fb.textContent = "Chưa đúng: " + GM().explain(q, v); }
    $("#lvMy").innerHTML = `<p style="margin-top:8px;font-weight:700">Điểm của bạn: <span style="color:var(--accent);font-size:22px">${sc}</span></p>`; }
  GM().reveal(q, h);
}
function end(){
  G.token++; const h = L.role === "host", me = (AUTH && AUTH.u || "").toLowerCase();
  const rows = L.players.map(p => ({ ...p, ...(L.scores[p.u] || { p: 0, ok: 0, n: 0 }) })).sort((a, b) => b.p - a.p);
  SND.win();
  $("#app").innerHTML = topbar("Phòng " + L.code + " · Kết quả") + `<div class="px home"><h2 style="font-size:40px">🏆 Bảng điểm</h2>
    <div class="lv-board">${rows.map((r, i) => `<div class="lv-row ${r.u === me ? "me" : ""}"><b>${["🥇", "🥈", "🥉"][i] || i + 1 + "."} ${esc(r.name)}</b><span>${r.ok}/${qs().length} câu đúng</span><em>${r.p}</em></div>`).join("")}</div>
    ${GM().summary ? GM().summary() : ""}
    ${h ? `<p style="color:var(--muted);font-size:14px">Kết quả đã lưu vào Google Sheet (trang tính “PhongChoi”).</p><button class="pbtn pri" id="lvB">Mở phòng mới</button>` : `<button class="pbtn pri" id="lvB">Về màn hình chính</button>`}</div>`;
  bindTop(pyToggle); $("#lvB").onclick = () => { stop(); h ? host() : back(); };
  if(L){ clearTimeout(L.timer); L.stop = true; }
}
/* nút trên màn hình chính của game: vào chế độ cả lớp */
const homeBtn = () => `<button class="pbtn" id="lvHome" style="background:#FFF7D6;margin:6px 0 10px">👥 Chơi cả lớp (cô mở phòng · học viên vào phòng)</button>`;
const bindHome = () => { const b = $("#lvHome"); if(b) b.onclick = entry; };
/* mở thẳng chế độ cả lớp khi link có ?lop hoặc ?room=… */
const boot = () => QS.get("room") ? (join(), true) : QS.has("lop") ? (entry(), true) : false;
window.LV = { send, stop, entry, homeBtn, bindHome, boot, active: () => !!L, DEMO };
})();
