// /js/modules/parents.js
import { supabase } from '../services/supabaseClient.js'
import { showToast } from '../ui/toast.js'
import { renderPagination } from '../ui/pagination.js';
import { createAccount, setAccountStatus } from '../services/auth.js'
import { formatUserName, initialsForUserName, isLastFirstName } from '../utils/name-format.js'
import { fetchAllPages } from '../utils/fetch-all-pages.js'
import { printAccountList } from '../utils/account-list-print.js'
import { initAccountPasswordToggles } from '../utils/account-password-toggle.js'

let allParents  = []
let allStudents = []   // for dropdowns
let filtered    = []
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

const RELATION_PILL = {
  'Father'      : 'pill-blue',
  'Mother'      : 'pill-purple',
  'Guardian'    : 'pill-yellow',
  'Grandparent' : 'pill-green',
  'Sibling'     : 'pill-orange',
  'Other'       : 'pill-grey',
}

// ── Fetch students list (for dropdowns) ───────────────────────
async function fetchParents() {
  const { data } = await supabase
    .from('profiles')
    .select('id,name,student_id,grade_level')
    .eq('role','STUDENT')
    .or('status.is.null,status.neq.archived')
    .order('name',{ascending:true})
  allStudents = data || []
}

// ── Populate student dropdowns ────────────────────────────────
function populateStudentDropdowns() {
  const opts = `<option value="">None / Unlinked</option>` +
    allStudents.map(s=>`<option value="${escapeHtml(s.id)}">${escapeHtml(formatUserName(s.name))} (${escapeHtml(s.student_id||'—')})</option>`).join('')
  ;['parentLinkedStudent','editParentLinkedStudent','gradeStudent'].forEach(id=>{
    const el = document.getElementById(id)
    if(el) el.innerHTML = opts
  })
}

// ── Load ──────────────────────────────────────────────────────
export async function loadParents() {
  const printButton = document.getElementById('printParentsBtn')
  if (printButton) printButton.disabled = true
  const tbody = document.getElementById('parentsTableBody')
  if (tbody) tbody.innerHTML = `<tr><td colspan="9"><div class="loader">...</div></td></tr>`

  // Fix: Changed fetchStudents() to fetchParents() to match your definition
  await fetchParents() 
  populateStudentDropdowns()

  const { data, error } = await fetchAllPages((from, to) => supabase
    .from('profiles')
    .select('*')
    .eq('role', 'PARENT') // This matches the role we set in submitAddParent
    .or('status.is.null,status.neq.archived')
    .order('name', { ascending: true })
    .order('id', { ascending: true })
    .range(from, to), DATA_PAGE_SIZE)

  if (error) {
    console.error('Fetch error:', error.message)
    allParents = []
    showToast('Parents unavailable', error.message, 'error')
    applyFilters()
    return
  } else {
    allParents = data || []
  }

  applyFilters()
  if (printButton) printButton.disabled = false
}

// ── Filter ────────────────────────────────────────────────────
export function applyFilters() {
  const q  = val('parentSearch').toLowerCase()
  const rl = document.getElementById('relationFilter')?.value || ''
  filtered = allParents.filter(p =>
    (p.status || '').toLowerCase() !== 'archived' &&
    (!q  || (p.name||'').toLowerCase().includes(q)||(p.parent_id||'').toLowerCase().includes(q)||(p.email||'').toLowerCase().includes(q)) &&
    (!rl || p.relation===rl)
  )
  currentPage = 1
  render()
}

// ── Render ────────────────────────────────────────────────────
function render() {
  const tbody   = document.getElementById('parentsTableBody')
  const countEl = document.getElementById('parentsCount')
  const total   = filtered.length
  if (!tbody) return

  if (!total) {
    tbody.innerHTML = `<tr><td colspan="9"><div class="empty-state"><div class="empty-icon">👨‍👩‍👧</div><div class="empty-title">No parents found</div><div class="empty-sub">Add a parent or guardian to get started.</div></div></td></tr>`
    if(countEl) countEl.textContent = '0 parents'
    document.getElementById('parentsPagination').innerHTML = ''
    return
  }

  const start = (currentPage-1)*PER_PAGE
  const slice = filtered.slice(start, start+PER_PAGE)
  const pages = Math.ceil(total/PER_PAGE)

  tbody.innerHTML = slice.map(p => {
    const rel      = p.relation || 'Other'
    const pillCls  = RELATION_PILL[rel] || 'pill-grey'
    const student  = allStudents.find(s=>s.id===p.linked_student_id)
    const studentDisplay = student
      ? `<div class="ent-row"><div class="av av-blue" style="width:26px;height:26px;font-size:.65rem">${initials(formatUserName(student.name))}</div><div><div style="font-size:.82rem;font-weight:600;color:var(--text)">${escapeHtml(formatUserName(student.name))}</div><div style="font-size:.72rem;color:var(--text3)">${escapeHtml(student.grade_level||'')}</div></div></div>`
      : '<span style="color:var(--text3)">—</span>'

    return `
    <tr>
      <td class="cb-cell"><input type="checkbox"/></td>
      <td><code style="font-size:.78rem;color:var(--text3)">${escapeHtml(p.parent_id || '—')}</code></td>
      <td><div class="ent-row">
        <div class="av ${avColor(p.name)}">${initials(p.name)}</div>
        <div><div class="ent-name">${escapeHtml(formatUserName(p.name)||'—')}</div>
      </div></td>
      <td><code style="font-size:.78rem;color:var(--text3)">${p.address||'—'}</code></td>
      <td><span class="pill ${pillCls}">${rel}</span></td>
      <td>${p.contact||'—'}</td>
      <td>${studentDisplay}</td>
      <td style="font-size:.82rem">${p.email||'—'}</td>
      <td><div class="row-acts">
        <button class="act-btn" title="Edit"   onclick="openEditParentModal('${p.id}')">✏️</button>
        ${document.body.dataset.role === 'SCHOOL_ADMIN'
          ? `<button class="btn btn-secondary btn-sm" onclick="setParentStatus('${p.id}','${(p.status || 'active') === 'active' ? 'inactive' : 'active'}')">${(p.status || 'active') === 'active' ? 'Deactivate' : 'Reactivate'}</button>`
          : ''}
        <button class="btn btn-secondary btn-sm" type="button" data-archive-account="${escapeHtml(p.id)}" data-account-role="PARENT" data-account-name="${escapeHtml(formatUserName(p.name) || 'Parent / Guardian')}">Archive</button>
      </div></td>
    </tr>`
  }).join('')

  if(countEl) countEl.textContent = `Showing ${start+1}–${Math.min(start+PER_PAGE,total)} of ${total} parents`
  renderPages('parentsPagination', currentPage, pages, p => { currentPage=p; render() })
}

function printParents() {
  const relationFilter = document.getElementById('relationFilter')
  const filters = [
    `Search: ${val('parentSearch') || 'All parents'}`,
    `Relation: ${relationFilter?.selectedOptions?.[0]?.textContent.trim() || 'All relations'}`,
  ]
  const rows = filtered.map(parent => {
    const linkedStudent = allStudents.find(student => student.id === parent.linked_student_id)
    const linkedStudentLabel = linkedStudent
      ? `${formatUserName(linkedStudent.name)}${linkedStudent.grade_level ? ` (Grade ${String(linkedStudent.grade_level).replace(/^grade\s*/i, '')})` : ''}`
      : ''
    return [
      parent.parent_id,
      formatUserName(parent.name) || 'Unnamed Parent',
      parent.address,
      parent.relation || 'Other',
      parent.contact,
      linkedStudentLabel,
      parent.email,
    ]
  })
  printAccountList({
    title: 'Parent / Guardian Accounts',
    columns: ['Parent ID', 'Name', 'Address', 'Relation', 'Contact', 'Linked Student', 'Email'],
    rows,
    filters,
  }).catch(error => {
    console.error('Parent print preparation failed:', error)
    showToast('Print not ready', error.message || 'The parent list could not be prepared for printing.', 'error')
  })
}

// ── ID gen ────────────────────────────────────────────────────
export function generateParentId() {
  const el = document.getElementById('parentId')
  if(el) el.value = 'PAR-'+Math.random().toString(36).slice(2,10).toUpperCase()
}

// ── Add ───────────────────────────────────────────────────────
export async function submitAddParent() {
  const name       = val('parentName')
  const email      = val('parentEmail')
  const password   = val('parentPassword')
  const passwordConfirm = val('parentPasswordConfirm')
  const parent_id  = val('parentId')
  const relation   = val('parentRelation')
  const contact    = val('parentContact')
  const address    = val('parentAddress')
  const linked_student_id = val('parentLinkedStudent') || null
  if (!name || !email || !password || !parent_id || !relation)
    return showToast('Missing fields', 'Name, email, password, parent ID, and relation are required.', 'warning')
  if (!passwordConfirm)
    return showToast('Missing confirmation', 'Confirm the parent password before creating the account.', 'warning')
  if (password !== passwordConfirm)
    return showToast('Passwords do not match', 'Enter the same password in both password fields.', 'warning')
  if (linked_student_id && !allStudents.some(student => String(student.id) === linked_student_id))
    return showToast('Invalid linked student', 'Select an active student from the list.', 'warning')

  try {
    await createAccount('PARENT', {
      name: formatUserName(name),
      email, 
      password,
      parent_id,
      relation,
      contact: contact || null,
      address: address || null,
      linked_student_id,
    })

    showToast('Parent Added', `${formatUserName(name)} registered`, 'success')
    closeM('addParentModal')
    document.getElementById('addParentForm').reset()
    
    // Refresh the list
    await loadParents() 
    
  } catch (e) { 
    showToast('Error', e.message, 'error') 
  }
}

window.setParentStatus = async function(id, status) {
  try {
    await setAccountStatus(id, 'PARENT', status)
    showToast('Account updated', `Parent account ${status === 'active' ? 'reactivated' : 'deactivated'}.`, 'success')
    await loadParents()
  } catch (error) {
    showToast('Account not updated', error.message || 'Could not update this parent account.', 'error')
  }
}

// ── Edit ──────────────────────────────────────────────────────
export async function openEditParentModal(id) {
  const {data:p,error} = await supabase.from('profiles').select('*').eq('id',id).single()
  if(error) return showToast('Error','Could not load parent','error')

  document.getElementById('editParentId').value             = p.id
  document.getElementById('editParentName').value            = formatUserName(p.name)||''
  document.getElementById('editParentEmail').value           = p.email||''
  document.getElementById('editParentRelation').value        = p.relation||''
  document.getElementById('editParentContact').value         = p.contact||''
  document.getElementById('editParentAddress').value         = p.address||''
  document.getElementById('editParentLinkedStudent').value   = p.linked_student_id||''
  openM('editParentModal')
}

export async function submitEditParent() {
  const id   = val('editParentId')
  const name = val('editParentName')
  const email= val('editParentEmail')
  if(!name||!email) return showToast('Missing fields','Name and email required','warning')
  if (!isLastFirstName(name))
    return showToast('Name format required', 'Enter the parent/guardian name as Last Name, First Name.', 'warning')
  const linkedStudentId = val('editParentLinkedStudent')
  if (linkedStudentId && !allStudents.some(student => String(student.id) === linkedStudentId))
    return showToast('Invalid linked student', 'Select an active student from the list.', 'warning')

  const {count, error} = await supabase.from('profiles')
    .update({
      name: formatUserName(name), email,
      relation           : val('editParentRelation')||null,
      contact            : val('editParentContact')||null,
      address            : val('editParentAddress')||null,
      linked_student_id  : linkedStudentId || null,
    }, { count: 'exact' })
    .eq('id', id)

  if(error) return showToast('Error',error.message,'error')
  if (count === 0) return showToast('Error', 'Parent profile was not updated. Check your access and try again.', 'error')
  showToast('Saved',`${formatUserName(name)} updated`,'success')
  closeM('editParentModal')
  loadParents()
}

// ── Export ────────────────────────────────────────────────────
function exportCSV() {
  if(!allParents.length) return showToast('Empty','Nothing to export','warning')
  const h = ['Parent ID','Name','Email','Relation','Contact','Address']
  const r = allParents.map(p=>[p.parent_id,formatUserName(p.name),p.email,p.relation,p.contact,p.address].map(x=>`"${String(x||'').replace(/"/g,'""')}"`).join(','))
  const a = Object.assign(document.createElement('a'),{
    href:URL.createObjectURL(new Blob([[h,...r].join('\n')],{type:'text/csv'})),download:'parents.csv'
  }); a.click()
}

// ── Public getter (for other modules) ────────────────────────
export function getStudentsList() { return allStudents }

// ── Init ──────────────────────────────────────────────────────
export function initParentsSection() {
  initAccountPasswordToggles()
  document.getElementById('printParentsBtn')?.addEventListener('click', printParents)
  document.getElementById('addParentBtn')?.addEventListener('click',()=>{ openM('addParentModal'); generateParentId() })
  document.getElementById('parentSearch')?.addEventListener('input', applyFilters)
  document.getElementById('relationFilter')?.addEventListener('change', applyFilters)
  document.getElementById('exportParentsBtn')?.addEventListener('click', exportCSV)
  loadParents()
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

window.openEditParentModal = openEditParentModal