if (requireAuth()) {
  renderNav('admin');
  const $ = (id) => document.getElementById(id);
  const ROLE = { admin: 'Admin', supervisor: 'Supervisor', viewer: 'ผู้ใช้ทั่วไป' };
  const ROLE_CLS = { admin: 'danger', supervisor: 'warning', viewer: 'secondary' };
  let data = { rules: [], departments: [] }, modal, editing = null, picked = null;

  const chips = (arr) => (arr.length ? arr.map((d) => `<span class="badge bg-light text-dark border fw-normal me-1 mb-1">${esc(d.name)}</span>`).join('') : '<span class="text-secondary">-</span>');
  const fail = (e) => toast(e.message);

  // ---------- แท็บ ----------
  const loaded = {};
  $('tabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]'); if (!b) return;
    document.querySelectorAll('#tabs .nav-link').forEach((x) => x.classList.toggle('active', x === b));
    ['Rules', 'Modes', 'Check'].forEach((t) => $('tab' + t).classList.toggle('d-none', t !== b.dataset.tab));
    if (b.dataset.tab === 'Modes' && !loaded.modes) { loaded.modes = true; loadModes(); }
  });

  // ---------- สิทธิ์การเข้าถึง ----------
  async function loadRules() {
    try {
      data = await api('/admin/rules');
      $('envNote').innerHTML = [
        data.envAdmins.length ? `Admin จาก .env: <b>${esc(data.envAdmins.join(', '))}</b>` : '',
        data.envSupervisors.length ? `Supervisor จาก .env: <b>${esc(data.envSupervisors.join(', '))}</b>` : '',
      ].filter(Boolean).join(' · ');
      $('tbodyRules').innerHTML = data.rules.length ? data.rules.map((r) => `<tr>
        <td><div class="fw-medium">${esc(r.name || '-')}</div><div class="small text-secondary">${esc(r.loginname)}</div></td>
        <td><span class="badge text-bg-${ROLE_CLS[r.role]}">${ROLE[r.role]}</span></td>
        <td>${r.role !== 'viewer' ? '<span class="text-secondary">ทุกหน่วยงาน</span>' : r.includeOwn ? chips(r.own) : '<span class="text-secondary">ไม่รวม</span>'}</td>
        <td>${r.role !== 'viewer' ? '<span class="text-secondary">-</span>' : chips(r.depts)}</td>
        <td class="small text-secondary">${esc(r.updatedBy || '')}</td>
        <td class="text-end text-nowrap"><button class="btn btn-sm btn-outline-secondary" data-edit="${esc(r.loginname)}">แก้ไข</button>
          <button class="btn btn-sm btn-outline-danger" data-del="${esc(r.loginname)}">ลบ</button></td></tr>`).join('')
        : '<tr><td colspan="6" class="empty">ยังไม่มีการกำหนดสิทธิ์ — ผู้ใช้ทุกคนเห็นรายการของหน่วยงานตนเอง (Admin/Supervisor จาก .env เห็นทั้งหมด)</td></tr>';
    } catch (e) { $('tbodyRules').innerHTML = `<tr><td colspan="6" class="empty text-danger">${esc(e.message)}</td></tr>`; }
  }

  function drawDepts(selected) {
    const q = $('dq').value.trim().toLowerCase();
    $('dlist').innerHTML = data.departments.filter((d) => !q || d.name.toLowerCase().includes(q) || d.code.includes(q)).map((d) => `
      <div class="form-check"><input class="form-check-input dchk" type="checkbox" id="d_${esc(d.code)}" value="${esc(d.code)}" ${selected.has(d.code) ? 'checked' : ''}>
      <label class="form-check-label" for="d_${esc(d.code)}">${esc(d.name)} <span class="text-secondary small">(${esc(d.code)})</span></label></div>`).join('') || '<div class="text-secondary small">ไม่พบหน่วยงาน</div>';
  }
  const selected = new Set();
  const syncRole = () => $('viewerOpts').classList.toggle('d-none', $('role').value !== 'viewer');

  function openModal(rule) {
    editing = rule || null; picked = rule ? rule.loginname : null;
    $('mTitle').textContent = rule ? 'แก้ไขสิทธิ์' : 'เพิ่มสิทธิ์';
    $('uq').value = ''; $('uq').disabled = !!rule; $('ulist').classList.add('d-none');
    $('uSel').textContent = rule ? `${rule.name || ''} (${rule.loginname})` : 'ยังไม่ได้เลือกผู้ใช้';
    $('role').value = rule ? rule.role : 'viewer';
    $('own').checked = rule ? rule.includeOwn : true;
    $('dq').value = '';
    selected.clear(); (rule ? rule.depts : []).forEach((d) => selected.add(d.code));
    drawDepts(selected); syncRole(); modal.show();
  }

  $('btnAdd').onclick = () => openModal(null);
  $('role').onchange = syncRole;
  $('dq').addEventListener('input', () => drawDepts(selected));
  $('dlist').addEventListener('change', (e) => { if (e.target.classList.contains('dchk')) e.target.checked ? selected.add(e.target.value) : selected.delete(e.target.value); });
  $('tbodyRules').addEventListener('click', async (e) => {
    const ed = e.target.closest('[data-edit]'), del = e.target.closest('[data-del]');
    if (ed) openModal(data.rules.find((r) => r.loginname === ed.dataset.edit));
    if (del && confirm(`ลบสิทธิ์ของ ${del.dataset.del} ?\n(ผู้ใช้จะกลับไปเห็นเฉพาะหน่วยงานของตนเอง)`)) {
      try { await api('/admin/rules/' + encodeURIComponent(del.dataset.del), { method: 'DELETE' }); toast('ลบแล้ว', 'success'); loadRules(); } catch (x) { fail(x); }
    }
  });

  // ค้นหาผู้ใช้ HOSxP
  $('uq').addEventListener('input', debounce(async () => {
    const q = $('uq').value.trim(); const box = $('ulist');
    if (q.length < 2) return box.classList.add('d-none');
    try {
      const list = await api('/admin/users?q=' + encodeURIComponent(q));
      box.innerHTML = list.length ? list.map((u) => `<button type="button" class="list-group-item list-group-item-action ${u.disabled ? 'text-secondary' : ''}" data-login="${esc(u.loginname)}" data-name="${esc(u.name || '')}">
        <b>${esc(u.name || '-')}</b> <span class="text-secondary small">${esc(u.loginname)}${u.groupname ? ' · ' + esc(u.groupname) : ''}${u.disabled ? ' · ถูกระงับ' : ''}</span></button>`).join('')
        : '<div class="list-group-item text-secondary">ไม่พบผู้ใช้</div>';
      box.classList.remove('d-none');
    } catch (x) { fail(x); }
  }, 300));
  $('ulist').addEventListener('click', (e) => {
    const b = e.target.closest('[data-login]'); if (!b) return;
    picked = b.dataset.login; $('uSel').textContent = `${b.dataset.name} (${picked})`; $('uq').value = ''; $('ulist').classList.add('d-none');
  });

  $('btnSave').onclick = async () => {
    if (!picked) return toast('กรุณาเลือกผู้ใช้');
    $('btnSave').disabled = true;
    try {
      await api('/admin/rules/' + encodeURIComponent(picked), { method: 'PUT', body: { role: $('role').value, includeOwn: $('own').checked, depts: [...selected] } });
      modal.hide(); toast('บันทึกสิทธิ์แล้ว', 'success'); loadRules();
    } catch (x) { fail(x); } finally { $('btnSave').disabled = false; }
  };

  // ---------- รูปแบบการประเมิน (หน่วยงาน / ตำแหน่ง / รายบุคคล) ----------
  const MODE_OPT = [['shift', 'เวร 3 ผลัด'], ['office', 'แพทย์ / On-call (ประเมินเฉพาะเข้างานเช้า)']];
  const modeSelect = (attrs, cur, inherit) => `<select class="form-select form-select-sm" ${attrs}>${(inherit ? [['inherit', inherit]] : []).concat(MODE_OPT)
    .map(([v, t]) => `<option value="${v}" ${cur === v ? 'selected' : ''}>${t}</option>`).join('')}</select>`;
  const saved = () => toast('บันทึกแล้ว (มีผลกับรายงานทันที)', 'success');
  let modes = [], poss = [], persons = [];

  const drawModes = () => {
    const q = $('mq').value.trim().toLowerCase();
    $('tbodyModes').innerHTML = modes.filter((d) => !q || d.name.toLowerCase().includes(q) || d.code.includes(q)).map((d) => `<tr>
      <td class="num">${esc(d.code)}</td><td class="fw-medium">${esc(d.name)}</td><td>${modeSelect(`data-code="${esc(d.code)}"`, d.mode)}</td></tr>`).join('')
      || '<tr><td colspan="3" class="empty">ไม่พบหน่วยงาน</td></tr>';
  };
  const drawPos = () => {
    const q = $('pq').value.trim().toLowerCase();
    $('tbodyPos').innerHTML = poss.filter((d) => !q || d.name.toLowerCase().includes(q) || d.code.includes(q)).map((d) => `<tr>
      <td class="num">${esc(d.code)}</td><td class="fw-medium">${esc(d.name)}</td><td class="text-end num">${nf(d.staff)}</td>
      <td>${modeSelect(`data-pos="${esc(d.code)}"`, d.mode, 'ตามหน่วยงาน (ค่าเริ่มต้น)')}</td></tr>`).join('')
      || '<tr><td colspan="4" class="empty">ไม่พบตำแหน่ง</td></tr>';
  };
  const drawPersons = () => {
    $('tbodyPerson').innerHTML = persons.map((p) => `<tr>
      <td><div class="fw-medium">${esc(p.name)}</div><div class="small text-secondary">${esc(p.pcode)}</div></td><td>${esc(p.dept)}</td><td>${esc(p.position)}</td>
      <td>${modeSelect(`data-psn="${esc(p.pcode)}"`, p.mode, 'ยกเลิก (ตามตำแหน่ง/หน่วยงาน)')}</td></tr>`).join('')
      || '<tr><td colspan="4" class="empty">ยังไม่มีการกำหนดรายบุคคล — ค้นหาบุคลากรด้านบนเพื่อเพิ่ม</td></tr>';
  };
  const failRows = (id, n) => (e) => { $(id).innerHTML = `<tr><td colspan="${n}" class="empty text-danger">${esc(e.message)}</td></tr>`; };
  const loadModes = () => api('/admin/dept-modes').then((r) => { modes = r; drawModes(); }).catch(failRows('tbodyModes', 3));
  const loadPos = () => api('/admin/pos-modes').then((r) => { poss = r; drawPos(); }).catch(failRows('tbodyPos', 4));
  const loadPersons = () => api('/admin/person-modes').then((r) => { persons = r; drawPersons(); }).catch(failRows('tbodyPerson', 4));

  $('mq').addEventListener('input', drawModes);
  $('pq').addEventListener('input', drawPos);
  $('subTabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-sub]'); if (!b) return;
    document.querySelectorAll('#subTabs .nav-link').forEach((x) => x.classList.toggle('active', x === b));
    ['Dept', 'Pos', 'Person'].forEach((t) => $('sub' + t).classList.toggle('d-none', t !== b.dataset.sub));
    if (b.dataset.sub === 'Pos' && !loaded.pos) { loaded.pos = true; loadPos(); }
    if (b.dataset.sub === 'Person' && !loaded.person) { loaded.person = true; loadPersons(); }
  });
  const put = async (url, mode, onDone) => { try { await api(url, { method: 'PUT', body: { mode } }); saved(); if (onDone) onDone(); } catch (x) { fail(x); } };
  $('tbodyModes').addEventListener('change', (e) => { const s = e.target.closest('select[data-code]'); if (s) put('/admin/dept-modes/' + encodeURIComponent(s.dataset.code), s.value).then(() => { modes.find((d) => d.code === s.dataset.code).mode = s.value; }); });
  $('tbodyPos').addEventListener('change', (e) => { const s = e.target.closest('select[data-pos]'); if (s) put('/admin/pos-modes/' + encodeURIComponent(s.dataset.pos), s.value, () => { poss.find((d) => d.code === s.dataset.pos).mode = s.value; }); });
  $('tbodyPerson').addEventListener('change', (e) => { const s = e.target.closest('select[data-psn]'); if (s) put('/admin/person-modes/' + encodeURIComponent(s.dataset.psn), s.value, loadPersons); });
  $('sq').addEventListener('input', debounce(async () => {
    const q = $('sq').value.trim(), box = $('slist');
    if (q.length < 2) return box.classList.add('d-none');
    try {
      const list = await api('/admin/staff?q=' + encodeURIComponent(q));
      box.innerHTML = list.length ? list.map((p) => `<button type="button" class="list-group-item list-group-item-action" data-pcode="${esc(p.pcode)}"><b>${esc(p.name)}</b> <span class="text-secondary small">${esc(p.pcode)} · ${esc(p.dept)} · ${esc(p.position)}</span></button>`).join('')
        : '<div class="list-group-item text-secondary">ไม่พบบุคลากร</div>';
      box.classList.remove('d-none');
    } catch (x) { fail(x); }
  }, 300));
  $('slist').addEventListener('click', (e) => {
    const b = e.target.closest('[data-pcode]'); if (!b) return;
    $('slist').classList.add('d-none'); $('sq').value = '';
    put('/admin/person-modes/' + encodeURIComponent(b.dataset.pcode), $('sMode').value, loadPersons);
  });

  // ---------- ตรวจสอบสิทธิ์ ----------
  $('chkForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const r = await api('/admin/effective/' + encodeURIComponent($('cq').value.trim()));
      $('chkOut').innerHTML = `<div class="panel p-3"><div class="fw-semibold">${esc(r.name || '-')} <span class="text-secondary small">(${esc(r.loginname)})</span></div>
        <div class="mt-2">บทบาท: <span class="badge text-bg-${ROLE_CLS[r.role]}">${ROLE[r.role]}</span> ${r.hasRule ? '' : '<span class="small text-secondary">(ไม่ได้ตั้งค่า — ใช้ค่าเริ่มต้น)</span>'}</div>
        <div class="mt-2">ระดับการเห็นข้อมูล: <b>${r.kind === 'all' ? 'ทุกคนทุกหน่วยงาน' : r.isDefault ? 'รายการของหน่วยงานตนเอง (ค่าเริ่มต้น) + กราฟภาพรวมทั้งหมด' : 'รายการของหน่วยงานที่กำหนด + กราฟภาพรวมทั้งหมด'}</b></div>
        <div class="mt-2">บุคลากรของผู้ใช้ (จับคู่อัตโนมัติ): ${r.pcodes && r.pcodes.length ? '<b>' + esc(r.pcodes.join(', ')) + '</b>' : '<span class="text-danger">ไม่พบ — ตรวจว่า opduser.cid ตรงกับ p_psn.pop_id (ผู้ใช้จะไม่เห็นรายการของตนเอง)</span>'}</div>
        <div class="mt-2">หน่วยงานของตนเอง: ${r.own.length ? chips(r.own) : '<span class="text-secondary">-</span>'}</div>
        ${r.kind === 'dept' ? `<div class="mt-2">หน่วยงานที่เห็นรายการได้: ${r.depts.length ? chips(r.depts) : '<span class="text-danger">ไม่มี — ผู้ใช้จะไม่เห็นรายการใดเลย</span>'}</div>` : ''}</div>`;
    } catch (x) { $('chkOut').innerHTML = `<div class="text-danger">${esc(x.message)}</div>`; }
  });

  modal = new bootstrap.Modal($('ruleModal'));
  loadRules();
}
