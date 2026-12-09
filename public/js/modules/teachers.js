// /js/modules/teachers.js
import { supabase } from '../services/supabaseClient.js'
import { showToast } from '../ui/toast.js'
import { createAccount, setAccountStatus } from '../services/auth.js'
import { renderPagination } from '../ui/pagination.js';
import { formatUserName, initialsForUserName, isLastFirstName } from '../utils/name-format.js'
import { fetchAllPages } from '../utils/fetch-all-pages.js'
import { printAccountList } from '../utils/account-list-print.js'
import { initAccountPasswordToggles } from '../utils/account-password-toggle.js'

let allTeachers = []
let filtered    = []
let assignedTeacherIds = new Set()
let currentPage = 1
const PER_PAGE  = 10
const DATA_PAGE_SIZE = 1000

const AV_COLORS = ['av-blue','av-green','av-yellow','av-purple','av-red','av-orange']
const initials  = initialsForUserName
const avColor   = n => { let s=0;for(const c of(n||''))s+=c.charCodeAt(0);return AV_COLORS[s%AV_COLORS.length] }
const val       = id => (document.getElementById(id)?.value||'').trim()
const openM     = id => document.getElementById(id)?.classList.remove('hidden')
const closeM    = id => document.getElementById(id)?.classList.add('hidden')
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character])

const assignmentTeacherKeys = [
  'teacher_id', 'teacherId', 'teacher_profile_id', 'assigned_teacher_id',
  'instructor_id', 'teacher', 'teacher_name', 'instructor', 'instructor_name'
]

function rowBelongsToTeacher(row, teacher) {
  const teacherValues = [teacher.id, teacher.teacher_id, teacher.name]
    .filter(Boolean)
    .map(value => String(value).toLowerCase())

  return assignmentTeacherKeys.some(key => {
    const value = row?.[key]
    if (!value || typeof value === 'object') return false
    return teacherValues.includes(String(value).toLowerCase())
  })
}

async function loadTeacherAssignments(teachers) {
  const [sectionsResult, schedulesResult] = await Promise.all([
    supabase.from('sections').select('*'),
    supabase.from('schedules').select('*')
  ])

  const sections = sectionsResult.error ? [] : (sectionsResult.data || [])
  const schedules = schedulesResult.error ? [] : (schedulesResult.data || [])
  assignedTeacherIds = new Set(
    teachers
      .filter(teacher => sections.some(row => rowBelongsToTeacher(row, teacher)) || schedules.some(row => rowBelongsToTeacher(row, teacher)))
      .map(teacher => String(teacher.id))
  )
}

function teacherAssignmentStatus(teacher) {
  return assignedTeacherIds.has(String(teacher.id)) ? 'assigned' : 'unassigned'
}

// ── Load ─────────────────────────────────────────────────────
export async function loadTeachers() {
  const printButton = document.getElementById('printTeachersBtn')
  if (printButton) printButton.disabled = true
  const tbody = document.getElementById('teachersTableBody')
  if (tbody) tbody.innerHTML = `<tr><td colspan="6"><div class="loader"><div class="spinner"></div></div></td></tr>`

  const { data, error } = await fetchAllPages((from, to) => supabase
    .from('profiles')
    .select('id,name,email,contact,teacher_id,department,status')
    .eq('role','TEACHER')
    .or('status.is.null,status.neq.archived')
    .order('name',{ascending:true})
    .order('id',{ascending:true})
    .range(from, to), DATA_PAGE_SIZE)

  if (error) { showToast('DB Error', error.message, 'error'); return }
  allTeachers = data || []
  await loadTeacherAssignments(allTeachers)
  applyFilters()
  if (printButton) printButton.disabled = false
}

// ── Filter ────────────────────────────────────────────────────
export function applyFilters() {
  const q  = val('teacherSearch').toLowerCase()
  const tc = document.getElementById('TeacherstatusFilter')?.value || ''

  filtered = allTeachers.filter(t =>
    (t.status || '').toLowerCase() !== 'archived' &&
    (!q ||
      (t.name || '').toLowerCase().includes(q) ||
      (t.teacher_id || '').toLowerCase().includes(q) ||
      (t.email || '').toLowerCase().includes(q)
    ) &&

    (!tc || teacherAssignmentStatus(t) === tc.toLowerCase())
  )

  currentPage = 1
  render()
}

// ── Render ────────────────────────────────────────────────────
function render() {
  const tbody   = document.getElementById('teachersTableBody')
  const countEl = document.getElementById('teachersCount')
  const total   = filtered.length
  if (!tbody) return

  if (!total) {
    tbody.innerHTML = `<tr><td colspan="6"><div class="empty-state"><div class="empty-icon">🧑‍🏫</div><div class="empty-title">No teachers found</div><div class="empty-sub">Adjust your search or add a new teacher.</div></div></td></tr>`
    if(countEl) countEl.textContent = '0 teachers'
    document.getElementById('teachersPagination').innerHTML = ''
    return
  }

  const start = (currentPage-1)*PER_PAGE
  const slice = filtered.slice(start, start+PER_PAGE)
  const pages = Math.ceil(total/PER_PAGE)

  tbody.innerHTML = slice.map(t => {
    const assignmentStatus = teacherAssignmentStatus(t)
    const pillCls  = assignmentStatus === 'assigned' ? 'pill-green' : 'pill-grey'
    const pillLbl  = assignmentStatus === 'assigned' ? 'Assigned' : 'Unassigned'

    return `
    <tr>
      <td class="cb-cell"><input type="checkbox"/></td>
      <td><code style="font-size:.78rem;color:var(--text3)">${escapeHtml(t.teacher_id || '—')}</code></td>
      <td><div class="ent-row">
        <div class="av ${avColor(t.name)}">${initials(t.name)}</div>
        <div><div class="ent-name">${escapeHtml(formatUserName(t.name)||'—')}</div><div class="ent-sub">${escapeHtml(t.email||'—')}</div></div>
      </div></td>
      <td>${t.contact||'—'}</td>
      <td><span class="pill ${pillCls}">${pillLbl}</span></td>
      <td><div class="row-acts">
        <button class="act-btn" title="Edit"   onclick="openEditTeacherModal('${t.id}')">✏️</button>
        ${document.body.dataset.role === 'SCHOOL_ADMIN'
          ? `<button class="btn btn-secondary btn-sm" onclick="setTeacherStatus('${t.id}','${(t.status || 'active') === 'active' ? 'inactive' : 'active'}')">${(t.status || 'active') === 'active' ? 'Deactivate' : 'Reactivate'}</button>`
          : ''}
        <button class="btn btn-secondary btn-sm" type="button" data-archive-account="${escapeHtml(t.id)}" data-account-role="TEACHER" data-account-name="${escapeHtml(formatUserName(t.name) || 'Teacher')}">Archive</button>
      </div></td>
    </tr>`
  }).join('')

  if(countEl) countEl.textContent = `Showing ${start+1}–${Math.min(start+PER_PAGE,total)} of ${total} teachers`
  renderPages('teachersPagination', currentPage, pages, p => { currentPage=p; render() })
}

function printTeachers() {
  const statusFilter = document.getElementById('TeacherstatusFilter')
  const filters = [
    `Search: ${val('teacherSearch') || 'All teachers'}`,
    `Assignment: ${statusFilter?.selectedOptions?.[0]?.textContent.trim() || 'All assignment statuses'}`,
  ]
  const rows = filtered.map(teacher => [
    teacher.teacher_id,
    formatUserName(teacher.name) || 'Unnamed Teacher',
    teacher.email,
    teacher.contact,
    teacherAssignmentStatus(teacher) === 'assigned' ? 'Assigned' : 'Unassigned',
  ])
  printAccountList({
    title: 'Teacher Accounts',
    columns: ['Teacher ID', 'Name', 'Email', 'Contact', 'Assignment Status'],
    rows,
    filters,
  }).catch(error => {
    console.error('Teacher print preparation failed:', error)
    showToast('Print not ready', error.message || 'The teacher list could not be prepared for printing.', 'error')
  })
}

// ── ID gen ────────────────────────────────────────────────────
export function generateTeacherId() {
  const el = document.getElementById('teacherId')
  if (el) el.value = 'TCH-'+Math.random().toString(36).slice(2,10).toUpperCase()
}

// ── Add ───────────────────────────────────────────────────────
export async function submitAddTeacher() {
  const name     = val('teacherName')
  const email    = val('teacherEmail')
  const password = val('teacherPassword')
  const passwordConfirm = val('teacherPasswordConfirm')
  const tid      = val('teacherId')
  const dept     = val('teacherDept')
  const contact  = val('teacherContact')

  if (!name||!email||!password||!tid)
    return showToast('Missing fields','Fill all required fields','warning')
  if (!passwordConfirm)
    return showToast('Missing confirmation', 'Confirm the teacher password before creating the account.', 'warning')
  if (password !== passwordConfirm)
    return showToast('Passwords do not match', 'Enter the same password in both password fields.', 'warning')
  if (!isLastFirstName(name))
    return showToast('Name format required', 'Enter the teacher name as Last Name, First Name.', 'warning')
  try {
    await createAccount('TEACHER', {
      name: formatUserName(name), email, password,
      teacher_id : tid,
      department : dept||null,
      contact    : contact||null,
    })
    showToast('Teacher Added',`${formatUserName(name)} added successfully`,'success')
    closeM('addTeacherModal')
    document.getElementById('addTeacherForm').reset()
    loadTeachers()
  } catch(e) { showToast('Error',e.message,'error') }
}

window.setTeacherStatus = async function(id, status) {
  try {
    await setAccountStatus(id, 'TEACHER', status)
    showToast('Account updated', `Teacher account ${status === 'active' ? 'reactivated' : 'deactivated'}.`, 'success')
    await loadTeachers()
  } catch (error) {
    showToast('Account not updated', error.message || 'Could not update this teacher account.', 'error')
  }
}

// ── Edit ──────────────────────────────────────────────────────
export async function openEditTeacherModal(id) {
  const {data:t,error} = await supabase.from('profiles').select('*').eq('id',id).single()
  if(error) return showToast('Error','Could not load teacher','error')
  document.getElementById('editTeacherId').value      = t.id
  document.getElementById('editTeacherName').value = formatUserName(t.name)||''
  document.getElementById('editTeacherEmail').value   = t.email||''
  document.getElementById('editTeacherContact').value = t.contact||''
  document.getElementById('editTeacherDept').value    = t.department||''
  document.getElementById('editTeacherGender').value  = t.gender||''
  const statusField = document.getElementById('editTeacherStatus')
  statusField.value = t.status || ''
  statusField.disabled = document.body.dataset.role === 'SCHOOL_ADMIN'
  openM('editTeacherModal')
}

export async function submitEditTeacher() {
  const id   = val('editTeacherId')
  const name = val('editTeacherName')
  const email= val('editTeacherEmail')
  if(!name||!email) return showToast('Missing fields','Name and email required','warning')
  if (!isLastFirstName(name))
    return showToast('Name format required', 'Enter the teacher name as Last Name, First Name.', 'warning')

  const updates = {
    name: formatUserName(name), email,
    contact    : val('editTeacherContact')||null,
    department : val('editTeacherDept')||null,
    gender     : val('editTeacherGender')||null,
  }
  if (document.body.dataset.role !== 'SCHOOL_ADMIN') {
    updates.status = val('editTeacherStatus') || null
  }
  const {count, error} = await supabase.from('profiles')
    .update(updates, { count: 'exact' })
    .eq('id', id)

  if(error) return showToast('Error',error.message,'error')
  if (count === 0) return showToast('Error', 'Teacher profile was not updated. Check your access and try again.', 'error')
  showToast('Saved',`${formatUserName(name)} updated`,'success')
  closeM('editTeacherModal')
  loadTeachers()
}

// ── Export ────────────────────────────────────────────────────
function exportCSV() {
  if(!allTeachers.length) return showToast('Empty','Nothing to export','warning')
  const h = ['Teacher ID','Name','Email','Department','Contact']
  const r = allTeachers.map(t=>[t.teacher_id,formatUserName(t.name),t.email,t.department,t.contact].map(x=>`"${String(x||'').replace(/"/g,'""')}"`).join(','))
  const a = Object.assign(document.createElement('a'),{
    href:URL.createObjectURL(new Blob([[h,...r].join('\n')],{type:'text/csv'})),download:'teachers.csv'
  }); a.click()
}

// ── Init ──────────────────────────────────────────────────────
export function initTeachersSection() {
  initAccountPasswordToggles()
  document.getElementById('printTeachersBtn')?.addEventListener('click', printTeachers)
  // Listeners for buttons and inputs
  document.getElementById('addTeacherBtn')?.addEventListener('click',()=>{ openM('addTeacherModal'); generateTeacherId() })
  document.getElementById('teacherSearch')?.addEventListener('input', applyFilters)
  document.getElementById('TeacherstatusFilter')?.addEventListener('change', applyFilters)
  document.getElementById('exportTeachersBtn')?.addEventListener('click', exportCSV)
  loadTeachers()
}

// ── Pagination util ───────────────────────────────────────────
function renderPages(id, cur, total, onChange) {
  const el = document.getElementById(id);

  if (!el || total <= 1) {
    if (el) el.innerHTML = '';
    return;
  }

  const pages = [];

  // Previous
  if (cur > 1) {
    pages.push({ label: '‹', page: cur - 1 });
  }

  // Numbers
  for (let i = 1; i <= total; i++) {
    if (i === 1 || i === total || Math.abs(i - cur) <= 1) {
      pages.push({
        label: i,
        page: i,
        active: i === cur
      });
    } else if (pages[pages.length - 1]?.label !== '…') {
      pages.push({
        label: '…',
        page: null
      });
    }
  }

  // Next
  if (cur < total) {
    pages.push({ label: '›', page: cur + 1 });
  }

  // Render buttons
  el.innerHTML = pages.map(p => `
    <button
      class="page-btn ${p.active ? 'active' : ''}"
      data-page="${p.page || ''}"
      ${p.page === null ? 'disabled' : ''}
    >
      ${p.label}
    </button>
  `).join('');

  // Click handler
  el.onclick = (e) => {
    const btn = e.target.closest('.page-btn');

    if (!btn) return;

    const page = Number(btn.dataset.page);

    if (!isNaN(page) && page !== cur) {
      onChange(page);
    }
  };
}

window.openEditTeacherModal = openEditTeacherModal