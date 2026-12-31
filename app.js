/* Trang điện thoại: Báo cáo công đoạn + Theo dõi đơn hàng (dùng chung CSDL với phần mềm trên máy tính). */
{
  const C = window.QLG_CONFIG || {};
  const sb = window.supabase.createClient(C.supabaseUrl, C.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true } });
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nf = (v, d = 2) => (v === null || v === undefined || v === '' ? '' : Number(v).toLocaleString('vi-VN', { maximumFractionDigits: d }));
  const dvn = (v) => { if (!v) return ''; const [y, m, d] = String(v).slice(0, 10).split('-'); return `${d}/${m}/${y}`; };
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  let tt;
  const toast = (m, k = '') => { const t = $('toast'); t.textContent = m; t.className = `toast ${k}`; t.style.display = 'block'; clearTimeout(tt); tt = setTimeout(() => { t.style.display = 'none'; }, 4500); };

  const DEPTS = { TAO_HINH: 'Tạo hình', SAY_NUNG: 'Sấy nung', KHI_HOA_THAN: 'Khí hóa than', PHAN_LOAI: 'Phân loại' };
  const KIND = { ngay: 'Báo cáo ngày', hoan_thanh: 'Hoàn thành', su_co: 'Sự cố' };
  const KILN = { binh_thuong: 'Bình thường', giam_toc: 'Giảm tốc', dung: 'Dừng lò' };
  const ISSUE = ['Thiết bị, máy móc', 'Thiếu NVL / vỏ hộp', 'Thiếu khí / nhiên liệu', 'Chất lượng sản phẩm', 'Nhân lực', 'Điện', 'Khác'];
  const LEADER = ['admin', 'pho_tong_gd', 'giam_doc_nm', 'truong_ban_kt', 'truong_ban_kinh_te'];
  const st = { profile: null, myDept: '', dept: '', kind: 'ngay', lines: [], prodLines: [], track: [] };

  async function rpc(name, args) {
    const { data, error } = await sb.rpc(name, args);
    if (error) { toast(error.message, 'bad'); return null; }
    return data;
  }

  // ---------- đăng nhập ----------
  async function boot() {
    const { data } = await sb.auth.getSession();
    if (!data?.session) return showLogin();
    const { data: prof } = await sb.from('profiles').select('id, full_name, role, is_active').eq('id', data.session.user.id).single();
    if (!prof?.is_active) { await sb.auth.signOut(); toast('Tài khoản chưa được kích hoạt.', 'bad'); return showLogin(); }
    st.profile = prof;
    const { data: dc } = await sb.rpc('my_dept_code');
    st.myDept = DEPTS[dc] ? dc : '';
    $('vLogin').classList.add('hide');
    $('vApp').classList.remove('hide');
    $('hUser').textContent = prof.full_name || '';
    $('meInfo').innerHTML = `<b>${esc(prof.full_name)}</b><div class="mut">${esc(data.session.user.email)}${st.myDept ? ` · ${esc(DEPTS[st.myDept])}` : ''}</div>`;
    const opts = LEADER.includes(prof.role) || !st.myDept ? Object.keys(DEPTS) : [st.myDept];
    $('rDept').innerHTML = opts.map((k) => `<option value="${k}">${esc(DEPTS[k])}</option>`).join('');
    $('rDept').value = st.myDept || opts[0];
    $('rDate').value = today();
    $('rKinds').innerHTML = Object.entries(KIND).map(([k, v]) => `<button data-k="${k}">${esc(v)}</button>`).join('');
    await loadReport();
    go(fromHash());
    loadTasks();
    setInterval(() => { if (!document.hidden) loadTasks(); }, 120000);
  }
  function showLogin() { $('vApp').classList.add('hide'); $('vLogin').classList.remove('hide'); }
  $('fLogin').addEventListener('submit', async (e) => {
    e.preventDefault();
    const raw = $('lUser').value.trim().toLowerCase();
    const email = raw.includes('@') ? raw : `${raw}@${C.loginDomain || 'cotto.vn'}`;
    $('bLogin').disabled = true;
    const { error } = await sb.auth.signInWithPassword({ email, password: $('lPass').value });
    $('bLogin').disabled = false;
    if (error) return toast('Sai tên đăng nhập hoặc mật khẩu.', 'bad');
    $('lPass').value = '';
    boot();
  });
  $('bLogout').addEventListener('click', async () => { await sb.auth.signOut(); showLogin(); });

  // ---------- báo cáo ----------
  async function loadReport() {
    st.dept = $('rDept').value;
    const [lines, pl] = await Promise.all([
      rpc('stage_open_lines', { p_dept: st.dept }),
      sb.from('production_lines').select('id, code, name').eq('is_active', true).order('code')
    ]);
    st.lines = lines || [];
    st.prodLines = pl.data || [];
    st.pl = st.dept === 'PHAN_LOAI' ? (await rpc('pl_pending')) || [] : [];
    const cur = $('rOrder').value;
    const orders = [...new Map(st.lines.filter((x) => x.order_no).map((x) => [x.order_no, x.customer || ''])).entries()];
    $('rOrder').innerHTML = `<option value="">Tất cả đơn (${orders.length})</option>${orders.map(([o, c]) => `<option value="${esc(o)}">${esc(o)}${c ? ` – ${esc(c)}` : ''}</option>`).join('')}`;
    if (orders.some(([o]) => o === cur)) $('rOrder').value = cur;
    renderForm();
    loadList();
  }
  const lineOpts = () => `<option value="">— Chọn lò / dây chuyền —</option>${st.prodLines.map((l) => `<option value="${esc(l.id)}">${esc(l.name || l.code)}</option>`).join('')}`;
  const num = (f, label, u) => `<label>${esc(label)}${u ? ` (${esc(u)})` : ''}<input type="number" inputmode="decimal" step="any" min="0" data-f="${f}" /></label>`;
  const txt = (f, label, v = '', cls = '') => `<label class="${cls}">${esc(label)}<input data-f="${f}" value="${esc(v || '')}" /></label>`;
  function card(x, body) {
    const pct = Number(x.ke_hoach) > 0 ? Math.min(100, (Number(x.da_bao) / Number(x.ke_hoach)) * 100) : 0;
    return `<div class="card prod" data-poi="${esc(x.po_item_id)}" data-order="${esc(x.order_no || '')}" data-kh="${Number(x.ke_hoach) || 0}"><b>${esc(x.name || x.code)}</b> <span class="mut">${esc(x.code)}</span>
      <div class="mut">${esc(x.lsx_no || '')} · ${esc(x.ma_dong || '')} · ${esc(x.line || '')}</div>
      <div class="mut">Kế hoạch <b>${nf(x.ke_hoach)}</b> ${esc(x.unit || '')} · đã báo <b>${nf(x.da_bao)}</b> · ${dvn(x.start_date)} → ${dvn(x.end_date)}</div>
      <div class="bar"><i style="width:${pct.toFixed(0)}%"></i></div><div class="grid">${body(x)}</div></div>`;
  }
  const empty = '<div class="card mut">Không có lệnh sản xuất nào đang chạy.</div>';
  function renderForm() {
    document.querySelectorAll('#rKinds button').forEach((b) => b.classList.toggle('on', b.dataset.k === st.kind));
    const d = st.dept; let h = '';
    if (st.kind === 'su_co') {
      h = `<div class="card" id="fIssue"><div class="grid">
        <label class="full">Lò / dây chuyền<select data-f="line_id">${lineOpts()}</select></label>
        <label class="full">Sản phẩm bị ảnh hưởng<select data-f="po_item_id"><option value="">— Không gắn sản phẩm —</option>${st.lines.map((x) => `<option value="${esc(x.po_item_id)}">${esc(x.order_no || '')} · ${esc(x.code)} · ${esc(x.lsx_no || '')}</option>`).join('')}</select></label>
        <label class="${d === 'SAY_NUNG' ? '' : 'full'}">Loại sự cố<select data-f="issue_type">${ISSUE.map((t) => `<option>${esc(t)}</option>`).join('')}</select></label>
        ${d === 'SAY_NUNG' ? `<label>Tình trạng lò<select data-f="kiln_state"><option value="">—</option><option value="giam_toc">Giảm tốc</option><option value="dung">Dừng lò</option></select></label>` : ''}
        <label class="full">Dự kiến xử lý xong<input type="datetime-local" data-f="expect_resume" /></label>
        <label class="full">Nội dung: nguyên nhân, ảnh hưởng, đề xuất *<textarea rows="4" data-f="issue_text"></textarea></label></div>
        <p class="mut">Gửi xong: đơn bị ảnh hưởng chuyển "Có vướng mắc", Ban KT, Ban Kinh tế, GĐNM nhận thông báo.</p></div>`;
    } else if (st.kind === 'hoan_thanh') {
      h = st.lines.length ? st.lines.map((x) => card(x, () => `${txt('note', 'Ghi chú, số cuối cùng', '', 'full')}<button class="btn ok full" data-done="${esc(x.po_item_id)}">Báo hoàn thành</button>`)).join('') : empty;
    } else if (d === 'TAO_HINH') {
      h = (st.lines.length ? st.lines.map((x) => card(x, (y) => `${num('qty_ok', 'Mộc đạt', y.unit)}${num('qty_fail', 'Mộc hỏng', y.unit)}${txt('khuon', 'Khuôn', y.khuon)}${txt('phoi_lieu', 'Bài phối liệu', y.phoi_lieu)}`)).join('') : empty)
        + `<div class="card" id="fDown"><b>Dừng máy trong ngày</b><div class="grid"><label class="full">Dây chuyền<select data-f="line_id">${lineOpts()}</select></label>${num('downtime_min', 'Thời gian dừng', 'phút')}${txt('note', 'Nguyên nhân')}</div></div>`;
    } else if (d === 'PHAN_LOAI') {
      h = st.lines.length ? st.lines.map((x) => card(x, (y) => `${num('qty_in', 'BTP vào chọn', y.unit)}${num('qty_a1', 'A1', y.unit)}${num('qty_a', 'A', y.unit)}${num('qty_fail', 'Phế phẩm khâu chọn', y.unit)}${num('qty_to_kho', 'Đóng hộp chuyển kho', y.unit)}${txt('note', 'Vỏ hộp / ghi chú')}`)).join('') : empty;
    } else if (d === 'SAY_NUNG') {
      h = '<div class="card mut">Sản lượng ra lò vẫn gửi file Excel như cũ. Ở đây báo tình trạng từng lò.</div>'
        + st.prodLines.map((l) => `<div class="card" data-line="${esc(l.id)}"><b>${esc(l.name || l.code)}</b><div class="grid">
          <label class="full">Tình trạng lò<select data-f="kiln_state">${Object.entries(KILN).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select></label>
          <label class="full">Dự kiến chạy lại bình thường<input type="datetime-local" data-f="expect_resume" /></label>${txt('issue_text', 'Lý do / ghi chú', '', 'full')}</div></div>`).join('');
    } else if (d === 'KHI_HOA_THAN') {
      h = `<div class="card" id="fKht"><div class="grid">${num('than_tan', 'Than đã dùng', 'tấn')}${txt('note', 'Ghi chú')}</div></div>`
        + st.prodLines.map((l) => `<div class="card" data-line="${esc(l.id)}"><b>Cấp khí cho ${esc(l.name || l.code)}</b><div class="grid">
          <label>Khí cấp<select data-f="khi"><option value="du">Đủ</option><option value="thieu">Thiếu</option><option value="ngung">Ngừng cấp</option></select></label>
          <label>Dự kiến cấp đủ<input type="datetime-local" data-f="expect_resume" /></label>${txt('issue_text', 'Lý do', '', 'full')}</div></div>`).join('');
    }
    $('rForm').innerHTML = (st.kind === 'ngay' ? plHtml(st.pl) : '') + (d === 'SAY_NUNG' && st.kind === 'hoan_thanh' ? '<div class="card mut">Báo hoàn thành = chốt ngày xong nung. Tấm ốp, gạch thẻ: Phân loại được nhắc hẹn ngày đóng gói, nhập kho.</div>' : '') + h;
    $('bSend').classList.toggle('hide', st.kind === 'hoan_thanh');
    applyFilter();
  }
  function plHtml(list) {
    if (!(list || []).length) return '';
    return `<div class="card" style="border-color:var(--warn)"><b>Đã xong nung – hẹn ngày hoàn thành đóng gói, nhập kho</b>${list.map((x) => `<div data-pl="${esc(x.po_item_id)}" style="border-top:1px solid var(--line);margin-top:8px;padding-top:8px;">
      <b>${esc(x.order_no)}</b> · ${esc(x.code)}<div class="mut">${x.nung_xong ? `Xong nung ${dvn(x.nung_xong)}` : 'Lấy từ BTP'} · đã nhập ${nf(x.da_nhap)}/${nf(x.can_nhap)} ${esc(x.unit || '')} · hạn giao ${dvn(x.han_giao)}</div>
      ${x.pl_hen ? `<div class="${x.con_ngay < 0 || x.tre_han_giao ? 'warn' : 'mut'}">Đã hẹn ${dvn(x.pl_hen)} (${x.con_ngay < 0 ? `quá ${-x.con_ngay} ngày` : `còn ${x.con_ngay} ngày`})</div>` : '<div class="warn">Chưa hẹn</div>'}
      <div class="grid"><label>Còn bao nhiêu ngày<input type="number" inputmode="numeric" min="0" max="120" data-pl-days value="${x.con_ngay !== null && x.con_ngay >= 0 ? x.con_ngay : ''}" /></label>
        <label>Ghi chú<input data-pl-note value="${esc(x.pl_hen_note || '')}" /></label>
        <button class="btn full" data-pl-save>${x.pl_hen ? 'Cập nhật hẹn' : 'Gửi hẹn'}</button></div></div>`).join('')}</div>`;
  }
  function applyFilter() {
    const o = $('rOrder').value; const zero = $('rZero').checked;
    $('rForm').querySelectorAll('[data-poi]').forEach((c) => {
      const ok = (!o || c.dataset.order === o) && (zero || Number(c.dataset.kh) > 0 || st.kind === 'hoan_thanh');
      c.style.display = ok ? '' : 'none';
    });
  }
  const val = (root, f) => root?.querySelector(`[data-f="${f}"]`)?.value?.trim() || '';
  const iso = (v) => (v ? new Date(v).toISOString() : '');

  async function send() {
    const base = { dept_code: st.dept, report_date: $('rDate').value || today(), shift: $('rShift').value, kind: st.kind };
    const f = $('rForm'); const list = [];
    if (st.kind === 'su_co') {
      const c = $('fIssue');
      const r = { ...base, line_id: val(c, 'line_id'), po_item_id: val(c, 'po_item_id'), issue_type: val(c, 'issue_type'), kiln_state: val(c, 'kiln_state'), expect_resume: iso(val(c, 'expect_resume')), issue_text: val(c, 'issue_text'), affects_progress: true };
      if (!r.issue_text) return toast('Nhập nội dung sự cố.', 'bad');
      list.push(r);
    } else if (st.dept === 'TAO_HINH' || st.dept === 'PHAN_LOAI') {
      f.querySelectorAll('[data-poi]').forEach((c) => {
        const r = { ...base, po_item_id: c.dataset.poi };
        ['qty_in', 'qty_ok', 'qty_a1', 'qty_a', 'qty_fail', 'qty_to_kho', 'khuon', 'phoi_lieu', 'note'].forEach((k) => { r[k] = val(c, k); });
        if (['qty_in', 'qty_ok', 'qty_a1', 'qty_a', 'qty_fail', 'qty_to_kho'].some((k) => r[k] !== '')) list.push(r);
      });
      const dn = $('fDown');
      if (dn && val(dn, 'downtime_min')) list.push({ ...base, line_id: val(dn, 'line_id'), downtime_min: val(dn, 'downtime_min'), note: val(dn, 'note') });
    } else if (st.dept === 'SAY_NUNG') {
      f.querySelectorAll('[data-line]').forEach((c) => {
        const ks = val(c, 'kiln_state');
        list.push({ ...base, line_id: c.dataset.line, kiln_state: ks, issue_text: val(c, 'issue_text'), expect_resume: iso(val(c, 'expect_resume')), issue_type: ks === 'binh_thuong' ? '' : 'Tình trạng lò' });
      });
      if (list.some((r) => r.kiln_state !== 'binh_thuong' && !r.issue_text)) return toast('Lò giảm tốc / dừng: nhập lý do.', 'bad');
    } else if (st.dept === 'KHI_HOA_THAN') {
      const k = $('fKht');
      const ls = [...f.querySelectorAll('[data-line]')].map((c) => ({ line: c.dataset.line, khi: val(c, 'khi'), text: val(c, 'issue_text'), er: iso(val(c, 'expect_resume')) }));
      list.push({ ...base, note: val(k, 'note'), extra: { than_tan: val(k, 'than_tan'), khi: ls.map((x) => ({ line_id: x.line, khi: x.khi })) } });
      ls.filter((x) => x.khi !== 'du').forEach((x) => list.push({ ...base, kind: 'su_co', line_id: x.line, issue_type: 'Thiếu khí / nhiên liệu', affects_progress: true, expect_resume: x.er, issue_text: `${x.khi === 'ngung' ? 'Ngừng cấp khí' : 'Thiếu khí'}${x.text ? `: ${x.text}` : ''}` }));
    }
    if (!list.length) return toast('Chưa nhập số liệu nào.', 'bad');
    $('bSend').disabled = true; let ok = 0; const aff = new Set();
    for (const r of list) { const res = await rpc('submit_stage_report', { p: r }); if (res) { ok += 1; (res.orders_affected || []).forEach((o) => aff.add(o)); } }
    $('bSend').disabled = false;
    if (ok) { toast(`Đã gửi ${ok} báo cáo${aff.size ? `. Đơn ảnh hưởng: ${[...aff].join(', ')}` : ''}.`, 'ok'); loadReport(); }
  }

  async function loadList() {
    const d = $('rDate').value || today();
    const { data } = await sb.from('stage_reports').select('*, products(code), production_lines(name)').eq('report_date', d).order('created_at', { ascending: false });
    const rows = data || []; const done = new Set(rows.map((r) => r.dept_code));
    $('rStatus').innerHTML = Object.entries(DEPTS).map(([k, v]) => `<span class="chip ${done.has(k) ? 'ok' : ''}">${esc(v)}: ${done.has(k) ? 'đã báo' : 'chưa báo'}</span>`).join('');
    $('rList').innerHTML = rows.length ? rows.map((r) => {
      const q = [['Mộc đạt', r.qty_ok], ['Hỏng/phế phẩm', r.qty_fail], ['Vào chọn', r.qty_in], ['A1', r.qty_a1], ['A', r.qty_a], ['Chuyển kho', r.qty_to_kho], ['Dừng', r.downtime_min]].filter(([, v]) => v !== null && v !== undefined).map(([k, v]) => `${k} ${nf(v)}`).join(' · ');
      const mine = r.created_by === st.profile?.id || st.profile?.role === 'admin';
      return `<div class="card"><b>${esc(DEPTS[r.dept_code] || '')}</b> ${r.kind === 'su_co' ? '<span class="chip bad">Sự cố</span>' : r.kind === 'hoan_thanh' ? '<span class="chip ok">Hoàn thành</span>' : ''}
        <div class="mut">${esc(r.products?.code || '')} ${esc(r.production_lines?.name || '')} · ${esc(r.created_by_name || '')} ${new Date(r.created_at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}</div>
        <div>${esc(q)}${r.extra?.than_tan ? ` · Than ${nf(r.extra.than_tan)} tấn` : ''} ${r.unit ? `<span class="mut">(${esc(r.unit)})</span>` : ''}${r.kiln_state && r.kiln_state !== 'binh_thuong' ? ` <b style="color:var(--bad)">${esc(KILN[r.kiln_state])}</b>` : ''}</div>
        ${r.issue_text ? `<div class="warn">${esc(r.issue_text)}</div>` : ''}${r.note ? `<div class="mut">${esc(r.note)}</div>` : ''}
        ${mine ? `<button class="btn sec" style="margin-top:8px;min-height:40px;padding:8px;" data-del="${esc(r.id)}">Xóa báo cáo này</button>` : ''}</div>`;
    }).join('') : '<div class="card mut">Chưa có báo cáo trong ngày.</div>';
  }

  // ---------- việc cần làm + thông báo ----------
  const dt = (v) => (v ? new Date(v).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }) : '');
  async function loadTasks() {
    const tasks = (await rpc('my_tasks')) || [];
    const pl = st.myDept === 'PHAN_LOAI' ? (await rpc('pl_pending')) || [] : [];
    const plWait = pl.filter((x) => !x.pl_hen || x.con_ngay < 0).length;
    $('tBadge').textContent = tasks.length + plWait; $('tBadge').classList.toggle('hide', !(tasks.length + plWait));
    $('tList').innerHTML = plHtml(pl) + (tasks.length ? tasks.map((t) => `<div class="card"><b>${esc(t.order_no)}</b> <span class="mut">${esc(t.customer || '')}</span>
      <div>Bước ${esc(t.step_no)}: <b>${esc(t.step)}</b></div><div class="mut">${esc(t.resp || '')}</div>
      ${t.due_at ? `<div class="${t.overdue ? 'warn' : 'mut'}">Hạn ${esc(dt(t.due_at))}${t.overdue ? ' – QUÁ HẠN' : ''}</div>` : ''}
      ${t.status === 'vuong_mac' ? `<div class="warn">Vướng mắc: ${esc(t.issue || '')}</div>` : ''}
      <div class="chips">${(t.conditions || []).map((c) => `<span class="chip ${c.ok ? 'ok' : ''}">${c.ok ? '✓' : '○'} ${esc(c.t)}</span>`).join('')}</div></div>`).join('')
      : (pl.length ? '' : '<div class="card mut">Không có việc nào đang đến lượt bạn.</div>'));
    const { data } = await sb.from('notifications').select('title, body, created_at, is_read').order('created_at', { ascending: false }).limit(20);
    $('nList').innerHTML = (data || []).map((n) => `<div class="card"><b>${esc(n.title)}</b><div class="mut">${esc(dt(n.created_at))}</div><div style="font-size:14px;">${esc(n.body || '')}</div></div>`).join('') || '<div class="card mut">Chưa có thông báo.</div>';
    pushUi();
  }

  // ---------- thông báo đẩy ----------
  const pushOk = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  function b64u(s) { const p = '='.repeat((4 - (s.length % 4)) % 4); const r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(r, (c) => c.charCodeAt(0)); }
  async function pushUi() {
    let txt = ''; let ask = false;
    if (!pushOk()) { txt = isIos && !standalone ? 'Trên iPhone: bấm nút Chia sẻ → "Thêm vào MH chính", mở từ biểu tượng rồi bật thông báo.' : 'Trình duyệt này chưa hỗ trợ thông báo.'; ask = isIos && !standalone; }
    else if (Notification.permission === 'denied') txt = 'Thông báo đang bị chặn – mở cài đặt trình duyệt/trang để cho phép.';
    else {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = reg && (await reg.pushManager.getSubscription());
      txt = sub ? 'Đã bật trên máy này.' : 'Chưa bật trên máy này.'; ask = !sub;
    }
    $('pushState').textContent = txt; $('pushHint').textContent = ask && !pushOk() ? txt : 'Nhận báo ngay khi có việc đến lượt bạn, sự cố lò, đơn bị vướng mắc.';
    $('pushAsk').classList.toggle('hide', !ask); $('bPush').classList.toggle('hide', !pushOk()); $('bPush2').classList.toggle('hide', !pushOk() || txt.startsWith('Đã bật'));
  }
  async function enablePush() {
    try {
      if ((await Notification.requestPermission()) !== 'granted') { toast('Bạn chưa cho phép thông báo.', 'bad'); return pushUi(); }
      const reg = await navigator.serviceWorker.register('sw.js'); await navigator.serviceWorker.ready;
      const pub = await rpc('get_vapid_public');
      if (!pub) { toast('Máy chủ chưa sẵn sàng gửi thông báo.', 'bad'); return pushUi(); }
      const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(pub) }));
      const j = sub.toJSON();
      if (await rpc('save_push_subscription', { p: { endpoint: j.endpoint, keys: j.keys, device: navigator.userAgent } })) toast('Đã bật thông báo trên máy này.', 'ok');
    } catch (e) { toast(`Không bật được: ${e.message}`, 'bad'); }
    pushUi();
  }

  // ---------- đơn hàng ----------
  async function loadOrders() { st.track = (await rpc('order_tracking', { p_open_only: true })) || []; renderOrders(); }
  function renderOrders() {
    const q = $('oSearch').value.trim().toLowerCase(); const w = $('oWarn').checked;
    const rows = st.track.filter((r) => (!q || `${r.order_no} ${r.ma_sp} ${r.ten_sp} ${r.khach_hang} ${r.lsx_no}`.toLowerCase().includes(q)) && (!w || r.canh_bao));
    $('oSum').textContent = `${new Set(st.track.map((r) => r.order_no)).size} đơn · ${st.track.length} dòng · ${st.track.filter((r) => r.canh_bao).length} dòng có cảnh báo`;
    $('oList').innerHTML = rows.map((r) => {
      const c = r.pct >= 100 ? 'var(--ok)' : r.canh_bao ? 'var(--bad)' : 'var(--ink)';
      return `<div class="card"><b>${esc(r.ma_dong)}</b> <span class="mut">${esc(r.khach_hang || '')}</span>
        <div><b>${esc(r.ma_sp || '')}</b> <span class="mut">${esc(r.ten_sp || '')}</span></div>
        <div class="bar"><i style="width:${Math.min(100, Number(r.pct || 0))}%;background:${c}"></i></div>
        <div class="kv"><span>Đặt</span><span>${nf(r.so_luong)} ${esc(r.dvt || '')} · hạn ${dvn(r.han_giao)}</span>
          <span>LSX</span><span>${esc(r.lsx_no || '—')} ${r.tu_ngay ? `${dvn(r.tu_ngay)} → ${dvn(r.den_ngay)}` : ''}</span>
          <span>Tạo hình</span><span>${nf(r.tao_hinh)}</span><span>Ra lò</span><span>${nf(r.ra_lo)} / ${nf(r.can_xu_ly)}</span>
          <span>Nhập kho</span><span>${nf(Number(r.nhap_kho || 0) + Number(r.phan_loai || 0))}</span>
          <span>Đã giao</span><span class="pct" style="color:${c}">${nf(r.da_giao)} (${nf(r.pct, 1)}%)</span>
          <span>Bước</span><span>${esc(r.buoc || (r.pct >= 100 ? 'Đã giao đủ' : ''))}</span></div>
        ${r.canh_bao ? `<div class="warn">${esc(r.canh_bao)}</div>` : ''}</div>`;
    }).join('') || '<div class="card mut">Không có dòng đơn nào.</div>';
  }

  // ---------- sự kiện ----------
  document.addEventListener('click', async (e) => {
    const nb = e.target.closest('nav button');
    if (nb) {
      document.querySelectorAll('nav button').forEach((b) => b.classList.toggle('on', b === nb));
      go(nb.dataset.p);
      return;
    }
    const k = e.target.closest('#rKinds button');
    if (k) { st.kind = k.dataset.k; renderForm(); return; }
    if (e.target.id === 'bSend') return send();
    if (e.target.id === 'bPush' || e.target.id === 'bPush2') return enablePush();
    if (e.target.id === 'bReload') { await loadReport(); toast('Đã tải lại.', 'ok'); return; }
    const pls = e.target.closest('[data-pl-save]');
    if (pls) {
      const row = pls.closest('[data-pl]'); const days = row.querySelector('[data-pl-days]').value;
      if (days === '') return toast('Nhập số ngày còn lại.', 'bad');
      const res = await rpc('pl_set_commit', { p_po_item: row.dataset.pl, p_days: Number(days), p_note: row.querySelector('[data-pl-note]').value });
      if (res) { toast(`Đã hẹn ${dvn(res.pl_hen)}${res.tre ? ' – trễ hạn giao, Ban Kinh tế đã được báo' : ''}.`, res.tre ? '' : 'ok'); loadReport(); loadTasks(); }
      return;
    }
    const dn = e.target.closest('[data-done]');
    if (dn) {
      const res = await rpc('submit_stage_report', { p: { dept_code: st.dept, report_date: $('rDate').value || today(), kind: 'hoan_thanh', po_item_id: dn.dataset.done, note: val(dn.closest('[data-poi]'), 'note') } });
      if (res) { toast('Đã báo hoàn thành công đoạn.', 'ok'); loadList(); }
      return;
    }
    const del = e.target.closest('[data-del]');
    if (del) {
      if (del.dataset.sure !== '1') { del.dataset.sure = '1'; del.textContent = 'Bấm lần nữa để xóa'; return; }
      if (await rpc('delete_stage_report', { p_id: del.dataset.del })) { toast('Đã xóa.', 'ok'); loadList(); }
    }
  });
  const HASH = { pReport: 'bao-cao', pTasks: 'viec', pOrders: 'don-hang', pMe: 'tai-khoan' };
  function go(p) {
    document.querySelectorAll('nav button').forEach((b) => b.classList.toggle('on', b.dataset.p === p));
    Object.keys(HASH).forEach((k) => $(k).classList.toggle('hide', k !== p));
    $('hTitle').textContent = { pReport: 'Báo cáo công đoạn', pTasks: 'Việc cần làm', pOrders: 'Theo dõi đơn hàng', pMe: 'Tài khoản' }[p];
    if (location.hash !== `#${HASH[p]}`) history.replaceState(null, '', `#${HASH[p]}`);
    if (p === 'pOrders') loadOrders();
    if (p === 'pTasks' || p === 'pMe') loadTasks();
    window.scrollTo(0, 0);
  }
  const fromHash = () => Object.keys(HASH).find((k) => `#${HASH[k]}` === location.hash) || 'pReport';
  window.addEventListener('hashchange', () => { if (st.profile) go(fromHash()); });
  $('rDept').addEventListener('change', loadReport);
  $('rOrder').addEventListener('change', applyFilter);
  $('rZero').addEventListener('change', applyFilter);
  $('rDate').addEventListener('change', loadList);
  $('oSearch').addEventListener('input', renderOrders);
  $('oWarn').addEventListener('change', renderOrders);

  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  boot();
}
