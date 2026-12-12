if (requireAuth()) {
  renderNav('dashboard');
  const $ = (id) => document.getElementById(id);
  const thisYear = new Date().getFullYear();
  const G = '#15803d', R = '#dc2626';
  const state = { data: null, tab: 'dept', page: 1, q: '', mode: 'count' };
  const charts = {};

  for (let y = thisYear; y >= thisYear - 15; y--) $('vYear').insertAdjacentHTML('beforeend', `<option value="${y}">${y + 543}</option>`);

  const getType = () => document.querySelector('input[name=type]:checked').value;
  const getValue = () => ({ day: $('vDay').value, month: $('vMonth').value, year: $('vYear').value, range: rangeValue() })[getType()];
  const pc = (v) => (v == null ? '-' : Number(v).toFixed(1) + '%');
  const MONTH_S = MONTHS_S;

  function syncInputs() {
    const t = getType();
    $('vDay').classList.toggle('d-none', t !== 'day');
    $('vMonth').classList.toggle('d-none', t !== 'month');
    $('vYear').classList.toggle('d-none', t !== 'year');
    $('vRange').classList.toggle('d-none', t !== 'range');
    $('periodCol').className = t === 'range' ? 'col-12 col-lg-5' : $('periodCol').dataset.base;
    $('periodLabel').textContent = { day: 'เลือกวันที่', month: 'เลือกเดือน', year: 'เลือกปี (พ.ศ.)', range: 'เลือกช่วงวันที่ (ตั้งแต่ – ถึง)' }[t];
  }

  async function load() {
    if (!getValue()) { toast('กรุณาเลือกวันที่ให้ครบทั้ง “ตั้งแต่” และ “ถึง”'); return; }
    $('title').textContent = 'กำลังประมวลผล...' + (getType() === 'year' ? ' (รายปีอาจใช้เวลาสักครู่)' : '');
    document.querySelectorAll('#filters button[type=submit]').forEach((b) => (b.disabled = true));
    try {
      const d = await api('/dashboard?' + qs({ type: getType(), value: getValue(), dayType: $('dayType').value }));
      state.data = d; state.page = 1;
      render(d);
    } catch (e) { $('title').textContent = 'โหลดข้อมูลไม่สำเร็จ'; toast(e.message); }
    finally { document.querySelectorAll('#filters button[type=submit]').forEach((b) => (b.disabled = false)); }
  }

  function render(d) {
    const s = d.summary;
    $('title').textContent = 'สรุป' + periodTitle(d.type, d.value);
    $('scopeNote').textContent = { official: 'นับเฉพาะวันราชการ', off: 'เฉพาะวันหยุด/นอกเวลาราชการ', all: 'ทุกวัน (รวมวันราชการและวันหยุด)' }[d.dayType] + ` · นับรายเวร: ทันเวลา ${nf(d.summary.dutyOntime)} / สาย ${nf(d.summary.dutyLate)}`;
    $('toReport').href = '/report.html?' + qs({ type: d.type, value: d.value, dayType: d.dayType === 'all' ? '' : d.dayType });

    $('kStaff').textContent = nf(s.staff);
    $('kOn').textContent = nf(s.ontime); $('kOnPct').textContent = pc(s.pctOn);
    $('kLate').textContent = nf(s.late); $('kLatePct').textContent = pc(s.pctLate);
    $('kExit').textContent = nf(s.exit);
    $('kOff').textContent = `${nf(s.off.ontime)} / ${nf(s.off.late)}`;
    $('missCol').classList.toggle('d-none', s.notScanned == null);
    if (s.notScanned != null) $('kMiss').textContent = nf(s.notScanned);

    const alerts = [];
    if (d.dayInfo && d.dayInfo.dayType !== 'official')
      alerts.push(['warning', `<i class="bi bi-calendar-event me-1"></i>${d.dayInfo.holiday ? 'วันหยุด: <b>' + esc(d.dayInfo.holiday) + '</b>' : '<b>เสาร์-อาทิตย์</b>'} — ไม่นับเป็นวันราชการ${d.dayType === 'official' ? ' (เลือก “เฉพาะวันหยุด/นอกเวลาราชการ” หรือ “ทุกวัน” เพื่อดูข้อมูลของวันนี้)' : ''}`]);
    else if (!s.records) alerts.push(['info', 'ไม่พบข้อมูลการสแกนตามเงื่อนไขที่เลือก']);
    if (d.truncated) alerts.push(['danger', 'ข้อมูลมากเกินกว่าที่ประมวลผลได้ครบในบางเดือน ตัวเลขอาจไม่ครบ กรุณาเลือกช่วงที่สั้นลง']);
    $('alertBox').innerHTML = alerts.map(([t, m]) => `<div class="alert alert-${t} py-2">${m}</div>`).join('');

    drawDonut(s); drawTrend(d); drawDept(d); renderTable();
  }

  const mk = (id, cfg) => { charts[id]?.destroy(); charts[id] = new Chart($(id), cfg); };
  Chart.defaults.font.family = "'IBM Plex Sans Thai', sans-serif";

  function drawDonut(s) {
    $('donutEmpty').classList.toggle('d-none', s.evaluated > 0);
    mk('cDonut', {
      type: 'doughnut',
      data: { labels: [`ทันเวลา ${nf(s.ontime)} (${pc(s.pctOn)})`, `สาย ${nf(s.late)} (${pc(s.pctLate)})`], datasets: [{ data: [s.ontime, s.late], backgroundColor: [G, R], borderWidth: 2 }] },
      options: { maintainAspectRatio: false, cutout: '62%', plugins: { legend: { position: 'bottom' } } },
    });
  }

  function drawTrend(d) {
    let labels, rows, title;
    if (d.type === 'day') {
      title = 'เปรียบเทียบรายเวร'; rows = d.byShift; labels = rows.map((x) => x.name);
    } else if (d.trendUnit === 'month') { // รายปี หรือช่วงวันที่ยาวเกิน ~2 เดือน
      title = 'แนวโน้มรายเดือน'; rows = d.trend;
      labels = rows.map((x) => MONTH_S[+x.key.slice(5) - 1] + (d.type === 'year' ? '' : ' ' + String((+x.key.slice(0, 4) + 543) % 100)));
    } else {
      title = 'แนวโน้มรายวัน'; rows = d.trend;
      labels = rows.map((x) => (d.type === 'month' ? String(+x.key.slice(8)) : `${+x.key.slice(8)}/${+x.key.slice(5, 7)}`));
    }
    $('trendTitle').textContent = title + ' (ทันเวลา เทียบ สาย)';
    mk('cTrend', {
      type: 'bar',
      data: { labels, datasets: [
        { label: 'ทันเวลา', data: rows.map((x) => x.ontime), backgroundColor: G, borderRadius: 3 },
        { label: 'สาย', data: rows.map((x) => x.late), backgroundColor: R, borderRadius: 3 },
      ] },
      options: { maintainAspectRatio: false, scales: { x: { stacked: true }, y: { stacked: true, beginAtZero: true, ticks: { precision: 0 } } },
        plugins: { tooltip: { callbacks: { afterBody: (it) => { const x = rows[it[0].dataIndex]; return `ทันเวลา ${pc(x.pctOn)} · สาย ${pc(x.pctLate)}`; } } } } },
    });
  }

  function drawDept(d) {
    const rows = d.byDept, pctMode = state.mode === 'pct';
    $('deptBox').style.height = Math.max(240, rows.length * 30 + 80) + 'px';
    mk('cDept', {
      type: 'bar',
      data: { labels: rows.map((x) => x.dprtmname), datasets: [
        { label: 'ทันเวลา', data: rows.map((x) => (pctMode ? x.pctOn || 0 : x.ontime)), backgroundColor: G },
        { label: 'สาย', data: rows.map((x) => (pctMode ? x.pctLate || 0 : x.late)), backgroundColor: R },
      ] },
      options: { indexAxis: 'y', maintainAspectRatio: false,
        scales: { x: { stacked: true, beginAtZero: true, max: pctMode ? 100 : undefined, ticks: { precision: 0, callback: (v) => (pctMode ? v + '%' : v) } }, y: { stacked: true } },
        plugins: { tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${pctMode ? c.parsed.x + '%' : nf(c.parsed.x)}` } } } },
    });
  }

  // ---------- ตารางรายละเอียด ----------
  const bar = (r) => (r.evaluated ? `<div class="pbar" title="ทันเวลา ${pc(r.pctOn)} / สาย ${pc(r.pctLate)}"><span class="g" style="width:${r.pctOn}%"></span><span class="r" style="width:${100 - r.pctOn}%"></span></div>` : '<span class="text-secondary">-</span>');
  const nums = (r) => `<td class="text-end num st-ontime">${nf(r.ontime)}</td><td class="text-end num">${pc(r.pctOn)}</td>
    <td class="text-end num st-late">${nf(r.late)}</td><td class="text-end num">${pc(r.pctLate)}</td>
    <td class="text-end num text-secondary">${nf(r.exit)}</td><td>${bar(r)}</td>`;
  const numHead = '<th class="text-end">ทันเวลา</th><th class="text-end">% ทันเวลา</th><th class="text-end">สาย</th><th class="text-end">% สาย</th><th class="text-end">ไม่ประเมิน</th><th>สัดส่วน</th>';

  function renderTable() {
    const d = state.data; if (!d) return;
    const tab = state.tab;
    $('peopleTools').classList.toggle('d-none', tab !== 'people');
    $('pagerBox').classList.toggle('d-none', tab !== 'people');
    $('tfoot').innerHTML = '';
    const empty = (n) => `<tr><td colspan="${n}" class="empty">${tab === 'people' && d.peopleScoped ? 'ไม่มีข้อมูลบุคลากรในหน่วยงานของคุณในช่วงที่เลือก' : 'ไม่มีข้อมูล'}</td></tr>`;

    if (tab === 'people') {
      const q = state.q.toLowerCase();
      const list = d.people.filter((p) => !q || `${p.pcode} ${p.fullName} ${p.dprtmname}`.toLowerCase().includes(q));
      const size = 25, pages = Math.max(1, Math.ceil(list.length / size));
      state.page = Math.min(state.page, pages);
      $('peopleNote').textContent = d.peopleScoped ? 'แสดงเฉพาะบุคลากรในหน่วยงานที่คุณมีสิทธิ์ดู — รายบุคคลของหน่วยงานอื่นดูได้เฉพาะ Admin / Supervisor หรือผู้ที่ได้รับสิทธิ์ (กราฟและตัวเลขรวมแสดงทั้งหมด)' : '';
      const off = (state.page - 1) * size;
      $('thead').innerHTML = `<tr><th class="text-center">#</th><th>รหัส</th><th>ชื่อ-นามสกุล</th><th>หน่วยงาน</th><th class="text-end">วัน</th>${numHead}</tr>`;
      $('tbody').innerHTML = list.slice(off, off + size).map((p, i) => `<tr class="clickable" data-pcode="${esc(p.pcode)}">
        <td class="text-center text-secondary num">${off + i + 1}</td><td class="num">${esc(p.pcode)}</td><td class="fw-medium">${esc(p.fullName)}</td>
        <td>${esc(p.dprtmname)}</td><td class="text-end num">${nf(p.records)}</td>${nums(p)}</tr>`).join('') || empty(12);
      $('pageInfo').textContent = list.length ? `แสดง ${nf(off + 1)}–${nf(Math.min(off + size, list.length))} จาก ${nf(list.length)} คน${d.peopleScoped ? '' : ' (เรียงตามจำนวนครั้งที่สาย)'}` : '';
      renderPager(state.page, pages);
      return;
    }

    const rows = tab === 'dept' ? d.byDept : d.byShift;
    const first = tab === 'dept' ? 'หน่วยงาน' : 'เวร';
    $('thead').innerHTML = `<tr><th>${first}</th>${tab === 'dept' ? '<th class="text-end">คน</th>' : ''}<th class="text-end">${tab === 'dept' ? 'รายการ (คน-วัน)' : 'จำนวนเวร'}</th>${numHead}</tr>`;
    $('tbody').innerHTML = rows.map((r) => `<tr><td class="fw-medium">${esc(r.dprtmname || r.name)}</td>${tab === 'dept' ? `<td class="text-end num">${nf(r.staff)}</td>` : ''}<td class="text-end num">${nf(r.records)}</td>${nums(r)}</tr>`).join('') || empty(9);
    if (rows.length) {
      const t = d.summary;
      $('tfoot').innerHTML = `<tr><td>รวมทั้งหมด</td>${tab === 'dept' ? `<td class="text-end num">${nf(t.staff)}</td>` : ''}<td class="text-end num">${nf(t.records)}</td>${nums(t)}</tr>`;
    }
  }

  function renderPager(page, pages) {
    const set = new Set([1, pages, page - 1, page, page + 1]);
    const list = [...set].filter((n) => n >= 1 && n <= pages).sort((a, b) => a - b);
    let h = `<li class="page-item ${page === 1 ? 'disabled' : ''}"><a class="page-link" href="#" data-p="${page - 1}">ก่อนหน้า</a></li>`;
    list.forEach((n, i) => {
      if (i && n - list[i - 1] > 1) h += '<li class="page-item disabled"><span class="page-link">…</span></li>';
      h += `<li class="page-item ${n === page ? 'active' : ''}"><a class="page-link" href="#" data-p="${n}">${n}</a></li>`;
    });
    $('pager').innerHTML = h + `<li class="page-item ${page === pages ? 'disabled' : ''}"><a class="page-link" href="#" data-p="${page + 1}">ถัดไป</a></li>`;
  }

  // ---------- events ----------
  $('filters').addEventListener('submit', (e) => { e.preventDefault(); load(); });
  document.querySelectorAll('input[name=type]').forEach((r) => r.addEventListener('change', () => { syncInputs(); load(); }));
  ['vDay', 'vMonth', 'vYear', 'vFrom', 'vTo', 'dayType'].forEach((id) => $(id).addEventListener('change', load));
  document.querySelectorAll('input[name=cmode]').forEach((r) => r.addEventListener('change', () => { state.mode = r.value; if (state.data) drawDept(state.data); }));
  $('tabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]'); if (!b) return;
    document.querySelectorAll('#tabs .nav-link').forEach((x) => x.classList.toggle('active', x === b));
    state.tab = b.dataset.tab; state.page = 1; renderTable();
  });
  $('pq').addEventListener('input', debounce(() => { state.q = $('pq').value.trim(); state.page = 1; renderTable(); }, 250));
  $('pager').addEventListener('click', (e) => {
    const a = e.target.closest('a[data-p]'); if (!a) return; e.preventDefault();
    if (!a.parentElement.classList.contains('disabled')) { state.page = +a.dataset.p; renderTable(); }
  });
  $('tbody').addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-pcode]'); if (!tr || !state.data) return;
    location.href = `/staff.html?${qs({ pcode: tr.dataset.pcode, from: state.data.range.from, to: state.data.range.to })}`;
  });

  // ---------- init (รองรับ ?type=&value=) ----------
  const sp = new URLSearchParams(location.search);
  $('vDay').value = today(); $('vMonth').value = today().slice(0, 7); $('vYear').value = thisYear;
  $('vFrom').value = monthStart(); $('vTo').value = today();
  const t = sp.get('type'), v = sp.get('value');
  if (t === 'day' && v) $('vDay').value = v;
  if (t === 'month' && v) { $('tMonth').checked = true; $('vMonth').value = v; }
  if (t === 'year' && v) { $('tYear').checked = true; $('vYear').value = v; }
  if (t === 'range' && v && v.includes('_')) { $('tRange').checked = true; [$('vFrom').value, $('vTo').value] = v.split('_'); }
  syncInputs();
  load();
}
