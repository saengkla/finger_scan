if (requireAuth()) {
  renderNav('report');
  const sp = new URLSearchParams(location.search);
  const pcode = sp.get('pcode');
  const from = document.getElementById('from'), to = document.getElementById('to');
  from.value = sp.get('from') || today().slice(0, 7) + '-01';
  to.value = sp.get('to') || today();

  const dd = (label, val) => `<dt class="col-5 col-md-2 fw-normal text-secondary">${label}</dt><dd class="col-7 col-md-4 mb-2">${esc(val || '-')}</dd>`;

  async function load() {
    const tb = document.getElementById('tbody');
    try {
      const r = await api(`/staff/${encodeURIComponent(pcode)}?` + qs({ from: from.value, to: to.value }));
      const s = r.staff;
      document.getElementById('name').textContent = s.fullName;
      document.getElementById('meta').textContent = `รหัสเจ้าหน้าที่ ${s.pcode}`;
      document.getElementById('info').innerHTML =
        dd('หน่วยงาน', s.dprtmname) + dd('ตำแหน่ง', s.positionname) + dd('HN', s.hn) +
        dd('วันที่เริ่มงาน', s.startDate && !s.startDate.startsWith('0000') ? thaiDate(s.startDate, true) : '-');
      document.getElementById('kDays').textContent = nf(r.summary.days);
      document.getElementById('kScans').textContent = nf(r.summary.scans);
      const n = (official, st) => r.days.filter((d) => d.isOfficial === official && d.status === st).length;
      document.getElementById('kOn').textContent = nf(n(true, 'ontime'));
      document.getElementById('kLate').textContent = nf(n(true, 'late'));
      document.getElementById('kOff').textContent = `${nf(n(false, 'ontime'))} / ${nf(n(false, 'late'))}`;
      document.getElementById('tableTitle').textContent = `ประวัติการสแกน ${thaiDate(r.range.from, true)} – ${thaiDate(r.range.to, true)}`;
      document.title = `${s.fullName} | รายงานลงเวลา`;
      tb.innerHTML = r.days.length
        ? r.days.map((x) => `<tr>
            <td class="text-nowrap">${thaiDate(x.scanDate)} <span class="text-secondary small">(${thaiDow(x.scanDate)})</span>${holidayBadge(x)}</td>
            <td class="time t-in">${esc(x.firstIn || '-')}</td>
            <td class="time ${x.lastOut ? 't-out' : 't-miss'}">${x.lastOut ? esc(x.lastOut) : 'ไม่มีเวลาออก'}</td>
            <td class="text-center"><span class="badge badge-count num">${x.scanCount}</span></td>
            <td>${statusHtml(x)}</td>
            <td>${timeChips(x.scanTimes)}</td></tr>`).join('')
        : `<tr><td colspan="6" class="empty">ไม่พบการสแกนในช่วงวันที่ที่เลือก</td></tr>`;
    } catch (e) {
      document.getElementById('name').textContent = 'ไม่พบข้อมูล';
      tb.innerHTML = `<tr><td colspan="6" class="empty text-danger">${esc(e.message)}</td></tr>`;
      toast(e.message);
    }
  }

  document.getElementById('range').addEventListener('submit', (e) => { e.preventDefault(); load(); });
  document.getElementById('back').addEventListener('click', (e) => {
    e.preventDefault();
    const q = sp.get('from') === sp.get('to') ? { type: 'day', value: sp.get('from') } : {};
    location.href = '/report.html' + (q.type ? '?' + qs(q) : '');
  });
  pcode ? load() : (location.href = '/report.html');
}
