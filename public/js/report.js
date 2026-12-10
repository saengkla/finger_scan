if (requireAuth()) {
  renderNav('report');
  const $ = (id) => document.getElementById(id);
  const state = { page: 1, range: null };
  const thisYear = new Date().getFullYear();

  // ตัวเลือกปี (แสดง พ.ศ. ส่งค่า ค.ศ.)
  for (let y = thisYear; y >= thisYear - 15; y--) $('vYear').insertAdjacentHTML('beforeend', `<option value="${y}">${y + 543}</option>`);

  const getType = () => document.querySelector('input[name=type]:checked').value;
  const getValue = () => ({ day: $('vDay').value, month: $('vMonth').value, year: $('vYear').value, range: rangeValue() })[getType()];

  function syncInputs() {
    const t = getType();
    $('vDay').classList.toggle('d-none', t !== 'day');
    $('vMonth').classList.toggle('d-none', t !== 'month');
    $('vYear').classList.toggle('d-none', t !== 'year');
    $('vRange').classList.toggle('d-none', t !== 'range');
    $('periodCol').className = t === 'range' ? 'col-12 col-lg-5' : $('periodCol').dataset.base;
    $('periodLabel').textContent = { day: 'เลือกวันที่', month: 'เลือกเดือน', year: 'เลือกปี (พ.ศ.)', range: 'เลือกช่วงวันที่ (ตั้งแต่ – ถึง)' }[t];
  }
  const params = (extra = {}) => ({ type: getType(), value: getValue(), dept: $('dept').value, q: $('q').value.trim(), dayType: $('dayType').value, ...extra });

  async function load(page = 1) {
    state.page = page;
    if (!getValue()) { toast('กรุณาเลือกวันที่ให้ครบทั้ง “ตั้งแต่” และ “ถึง”'); return; }
    const tb = $('tbody');
    tb.innerHTML = `<tr><td colspan="10" class="empty"><div class="spinner-border spinner-border-sm me-2"></div>กำลังโหลดข้อมูล...</td></tr>`;
    try {
      const r = await api('/report?' + qs(params({ page, pageSize: $('pageSize').value, counts: page === 1 ? 1 : '' })));
      state.range = r.range;
      $('title').textContent = 'รายงานผลลงเวลา ' + periodTitle(getType(), getValue());
      $('kStaff').textContent = nf(r.summary.staff); $('kRecords').textContent = nf(r.summary.records); $('kScans').textContent = nf(r.summary.scans);
      if (r.summary.ontime !== undefined) { const f = (v) => (v == null ? '-' : nf(v)); $('kOn').textContent = f(r.summary.ontime); $('kLate').textContent = f(r.summary.late); $('kOff').textContent = r.summary.offOntime == null ? '-' : `${nf(r.summary.offOntime)} / ${nf(r.summary.offLate)}`; }
      const p = r.pagination, offset = (p.page - 1) * p.pageSize;
      if (!r.rows.length) {
        tb.innerHTML = `<tr><td colspan="10" class="empty"><i class="bi bi-inbox fs-3 d-block mb-2"></i>ไม่พบข้อมูลการสแกนตามเงื่อนไขที่เลือก ลองเปลี่ยนวันที่หรือล้างตัวกรอง</td></tr>`;
      } else {
        tb.innerHTML = r.rows.map((x, i) => `
          <tr class="clickable" data-pcode="${esc(x.pcode)}">
            <td class="text-center text-secondary num">${offset + i + 1}</td>
            <td class="num">${esc(x.pcode)}</td>
            <td class="fw-medium">${esc(x.fullName)}</td>
            <td>${esc(x.dprtmname)}</td>
            <td class="text-nowrap">${thaiDate(x.scanDate)}${holidayBadge(x)}</td>
            <td class="time t-in">${esc(x.firstIn || '-')}</td>
            <td class="time ${x.lastOut ? 't-out' : 't-miss'}">${x.lastOut ? esc(x.lastOut) : 'ไม่มีเวลาออก'}</td>
            <td class="text-center"><span class="badge badge-count num">${x.scanCount}</span></td>
            <td>${statusHtml(x)}</td>
            <td>${timeChips(x.scanTimes)}</td>
          </tr>`).join('');
      }
      $('pageInfo').textContent = p.total ? `แสดง ${nf(offset + 1)}–${nf(Math.min(offset + p.pageSize, p.total))} จาก ${nf(p.total)} รายการ` : '';
      renderPager(p);
    } catch (e) {
      tb.innerHTML = `<tr><td colspan="10" class="empty text-danger">${esc(e.message)}</td></tr>`;
      toast(e.message);
    }
  }

  function renderPager({ page, totalPages }) {
    const nums = new Set([1, totalPages, page - 2, page - 1, page, page + 1, page + 2]);
    const list = [...nums].filter((n) => n >= 1 && n <= totalPages).sort((a, b) => a - b);
    let html = `<li class="page-item ${page === 1 ? 'disabled' : ''}"><a class="page-link" href="#" data-p="${page - 1}">ก่อนหน้า</a></li>`;
    list.forEach((n, i) => {
      if (i && n - list[i - 1] > 1) html += `<li class="page-item disabled"><span class="page-link">…</span></li>`;
      html += `<li class="page-item ${n === page ? 'active' : ''}"><a class="page-link" href="#" data-p="${n}">${n}</a></li>`;
    });
    html += `<li class="page-item ${page === totalPages ? 'disabled' : ''}"><a class="page-link" href="#" data-p="${page + 1}">ถัดไป</a></li>`;
    $('pager').innerHTML = html;
  }

  async function exportFile(format) {
    try {
      const res = await api('/report/export?' + qs(params({ format })), { raw: true });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).message || 'ส่งออกไม่สำเร็จ');
      const blob = await res.blob();
      const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '')?.[1] || `attendance.${format}`;
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
      document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(a.href);
    } catch (e) { toast(e.message); }
  }

  async function printReport() {
    try {
      const r = await api('/report/export?' + qs(params({ format: 'json' })));
      const dept = $('dept').selectedOptions[0].textContent;
      $('printArea').innerHTML = `
        <h1>รายงานผลลงเวลาเจ้าหน้าที่ ${esc(periodTitle(getType(), getValue()))}</h1>
        <div class="sub">หน่วยงาน: ${esc(dept)} · ทั้งหมด ${nf(r.rows.length)} รายการ · พิมพ์เมื่อ ${thaiDate(today(), true)}</div>
        <table><thead><tr><th>ลำดับ</th><th>รหัส</th><th>ชื่อ-นามสกุล</th><th>หน่วยงาน</th><th>วันที่</th><th>เข้าแรก</th><th>ออกล่าสุด</th><th>ครั้ง</th><th>สถานะ / เวร</th><th>ประเภทวัน</th><th>เวลาสแกนทั้งหมด</th></tr></thead>
        <tbody>${r.rows.map((x, i) => `<tr><td>${i + 1}</td><td>${esc(x.pcode)}</td><td>${esc(x.fullName)}</td><td>${esc(x.dprtmname)}</td><td>${thaiDate(x.scanDate)}</td><td>${esc(x.firstIn || '-')}</td><td>${esc(x.lastOut || '-')}</td><td>${x.scanCount}</td><td>${printDuties(x)}</td><td>${esc(x.dayTypeText || '')}</td><td>${esc(x.scanTimes.join(', '))}</td></tr>`).join('')}</tbody></table>`;
      window.print();
    } catch (e) { toast(e.message); }
  }

  // ---------- events ----------
  $('filters').addEventListener('submit', (e) => { e.preventDefault(); load(1); });
  document.querySelectorAll('input[name=type]').forEach((r) => r.addEventListener('change', () => { syncInputs(); load(1); }));
  ['vDay', 'vMonth', 'vYear', 'vFrom', 'vTo', 'dept', 'dayType', 'pageSize'].forEach((id) => $(id).addEventListener('change', () => load(1)));
  $('q').addEventListener('input', debounce(() => load(1)));
  $('btnReset').onclick = () => { $('dept').value = ''; $('dayType').value = ''; $('q').value = ''; $('vDay').value = today(); $('vMonth').value = today().slice(0, 7); $('vYear').value = thisYear; $('vFrom').value = monthStart(); $('vTo').value = today(); $('tDay').checked = true; syncInputs(); load(1); };
  $('pager').addEventListener('click', (e) => { const a = e.target.closest('a[data-p]'); if (!a) return; e.preventDefault(); if (!a.parentElement.classList.contains('disabled')) { load(+a.dataset.p); window.scrollTo({ top: 0, behavior: 'smooth' }); } });
  $('tbody').addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-pcode]'); if (!tr || !state.range) return;
    location.href = `/staff.html?${qs({ pcode: tr.dataset.pcode, from: state.range.from, to: state.range.to })}`;
  });
  document.querySelectorAll('[data-export]').forEach((b) => (b.onclick = () => exportFile(b.dataset.export)));
  $('btnPrint').onclick = printReport;

  // ---------- init (รองรับลิงก์จากหน้าภาพรวม ?type=day&value=...) ----------
  (async () => {
    const sp = new URLSearchParams(location.search);
    $('vDay').value = today(); $('vMonth').value = today().slice(0, 7); $('vYear').value = thisYear;
    $('vFrom').value = monthStart(); $('vTo').value = today();
    const t = sp.get('type'), v = sp.get('value');
    if (t === 'day' && v) $('vDay').value = v;
    if (t === 'month' && v) { $('tMonth').checked = true; $('vMonth').value = v; }
    if (t === 'year' && v) { $('tYear').checked = true; $('vYear').value = v; }
    if (t === 'range' && v && v.includes('_')) { $('tRange').checked = true; [$('vFrom').value, $('vTo').value] = v.split('_'); }
    const dt = sp.get('dayType'); if (['official', 'off'].includes(dt)) $('dayType').value = dt;
    syncInputs();
    try {
      const deps = await api('/departments');
      $('dept').insertAdjacentHTML('beforeend', deps.map((d) => `<option value="${esc(d.code)}">${esc(d.name)}</option>`).join(''));
    } catch (e) { toast(e.message); }
    load(1);
  })();
}
