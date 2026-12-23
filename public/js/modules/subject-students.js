import { supabase } from '../services/supabaseClient.js'
import { showToast } from '../ui/toast.js'
import { formatUserName } from '../utils/name-format.js'

let activeSubject = null
let activeSectionId = ''
let canManageBackSubjects = true
let assignedStudents = []
let sectionNames = new Map()
let eligibleSections = []
let candidateStudents = []
let selectedCandidateId = ''
let candidatePage = 1
let refreshTimer = null
let requestId = 0
let realtimeChannel = null

const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
})[character])

const escapeAttr = value => escapeHtml(value).replace(/`/g, '&#96;')
const byId = id => document.getElementById(id)
const gradeLabel = value => value === null || value === undefined || value === ''
  ? '—'
  : `Grade ${String(value).replace(/^grade\s*/i, '')}`
const normalizedGrade = value => String(value ?? '').replace(/^grade\s*/i, '').trim()

function ensureModal() {
  if (byId('subjectStudentsModal')) return
  const modal = document.createElement('div')
  modal.id = 'subjectStudentsModal'
  modal.className = 'modal-overlay hidden'
  modal.setAttribute('role', 'dialog')
  modal.setAttribute('aria-modal', 'true')
  modal.setAttribute('aria-labelledby', 'subjectStudentsTitle')
  modal.innerHTML = `
    <div class="modal-box x-wide subject-students-modal">
      <div class="modal-head">
        <h2 id="subjectStudentsTitle">Subject Student List</h2>
        <button class="modal-close" type="button" data-close-subject-students aria-label="Close">&times;</button>
      </div>
      <div class="modal-body subject-students-body">
        <div class="subject-students-info" id="subjectStudentsInfo"></div>
        <div class="subject-students-toolbar">
          <label>
            <span>Search by student name or LRN</span>
            <input id="subjectStudentsSearch" class="filter-select" type="search" placeholder="Enter a name or LRN" />
          </label>
          <label>
            <span>Grade Level</span>
            <select id="subjectStudentsGrade" class="filter-select"><option value="">All Grades</option></select>
          </label>
          <label>
            <span>Section</span>
            <select id="subjectStudentsSection" class="filter-select"><option value="">All Sections</option></select>
          </label>
        </div>
        <div class="subject-students-actions" role="group" aria-label="Subject student list actions">
          <button class="btn btn-primary" type="button" id="addSubjectStudent">+ Add Student</button>
          <button class="btn btn-secondary" type="button" id="exportSubjectStudents">⬇ Export CSV</button>
          <button class="btn btn-secondary" type="button" id="printSubjectStudents">🖨 Print Student List</button>
        </div>
        <p class="subject-students-count" id="subjectStudentsCount" aria-live="polite"></p>
        <div id="subjectStudentsError" class="subject-students-error hidden" role="alert"></div>
        <div class="table-wrap subject-students-table-wrap">
          <table class="data-table">
            <thead><tr><th>LRN Number</th><th>Student Name</th><th>Grade Level</th><th>Assigned Section</th><th>Enrollment</th><th>Gender</th><th>Actions</th></tr></thead>
            <tbody id="subjectStudentsTableBody"></tbody>
          </table>
        </div>
      </div>
      <div class="modal-foot">
        <button class="btn btn-secondary" type="button" data-close-subject-students>Close</button>
      </div>
    </div>`
  document.body.appendChild(modal)
  injectStyles()

  modal.querySelectorAll('[data-close-subject-students]').forEach(button => {
    button.addEventListener('click', closeSubjectStudents)
  })
  modal.addEventListener('click', event => {
    if (event.target === modal) closeSubjectStudents()
  })
  byId('subjectStudentsSearch').addEventListener('input', renderStudents)
  byId('subjectStudentsGrade').addEventListener('change', renderStudents)
  byId('subjectStudentsSection').addEventListener('change', renderStudents)
  byId('subjectStudentsTableBody').addEventListener('click', event => {
    const button = event.target.closest('[data-remove-back-enrollment]')
    if (button) removeBackSubjectStudent(button.dataset.studentId, button.dataset.sectionId, button)
  })
  byId('addSubjectStudent').addEventListener('click', openAddStudentModal)
  byId('exportSubjectStudents').addEventListener('click', exportSubjectStudents)
  byId('printSubjectStudents').addEventListener('click', printSubjectStudents)
  ensureAddStudentModal()
}

function ensureAddStudentModal() {
  if (byId('addBackSubjectStudentModal')) return
  const modal = document.createElement('div')
  modal.id = 'addBackSubjectStudentModal'
  modal.className = 'modal-overlay hidden'
  modal.setAttribute('role', 'dialog')
  modal.setAttribute('aria-modal', 'true')
  modal.setAttribute('aria-labelledby', 'addBackSubjectStudentTitle')
  modal.innerHTML = `
    <div class="modal-box x-wide subject-students-modal">
      <div class="modal-head">
        <h2 id="addBackSubjectStudentTitle">Add Student</h2>
        <button class="modal-close" type="button" data-close-add-back-student aria-label="Close">&times;</button>
      </div>
      <div class="modal-body subject-students-body">
        <p id="addBackSubjectStudentInfo" class="subject-students-count"></p>
        <label class="subject-students-search">
          <span>Search by student name or LRN</span>
          <input id="addBackSubjectStudentSearch" class="filter-select" type="search" placeholder="Enter a name or LRN">
        </label>
        <p id="addBackSubjectStudentStatus" class="subject-students-count" role="status" aria-live="polite"></p>
        <div class="table-wrap subject-students-table-wrap">
          <table class="data-table">
            <thead><tr><th>Select</th><th>LRN Number</th><th>Student Name</th><th>Current Grade</th><th>Current Section</th></tr></thead>
            <tbody id="addBackSubjectStudentRows"></tbody>
          </table>
        </div>
        <div class="subject-students-assign">
          <label for="addBackSubjectSection">Section for this back subject</label>
          <select id="addBackSubjectSection" class="filter-select"></select>
        </div>
        <p id="addBackSubjectStudentError" class="subject-students-error hidden" role="alert"></p>
      </div>
      <div class="modal-foot">
        <button class="btn btn-secondary" type="button" data-close-add-back-student>Cancel</button>
        <button class="btn btn-primary" type="button" id="saveBackSubjectStudent">Add to Subject</button>
      </div>
    </div>`
  document.body.appendChild(modal)
  modal.querySelectorAll('[data-close-add-back-student]').forEach(button => {
    button.addEventListener('click', closeAddStudentModal)
  })
  modal.addEventListener('click', event => {
    if (event.target === modal) closeAddStudentModal()
  })
  byId('addBackSubjectStudentSearch').addEventListener('input', () => {
    candidatePage = 1
    renderCandidateStudents()
  })
  byId('addBackSubjectStudentRows').addEventListener('change', event => {
    if (event.target.matches('[name="backSubjectStudent"]')) {
      selectedCandidateId = event.target.value
    }
  })
  byId('saveBackSubjectStudent').addEventListener('click', saveBackSubjectStudent)
}

function injectStyles() {
  if (byId('subjectStudentsStyles')) return
  const style = document.createElement('style')
  style.id = 'subjectStudentsStyles'
  style.textContent = `
    .subject-students-modal{max-width:1000px}
    .subject-students-body{max-height:80vh}
    .subject-students-info{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;margin-bottom:18px}
    .subject-students-info > div{padding:10px 12px;border:1px solid var(--border);border-radius:9px}
    .subject-students-info span,.subject-students-toolbar label span{display:block;color:var(--text3);font-size:.72rem}
    .subject-students-info strong{display:block;color:var(--text);font-size:.88rem;overflow-wrap:anywhere}
    .subject-students-toolbar{display:grid;grid-template-columns:minmax(0,2fr) repeat(2,minmax(0,1fr));gap:14px;align-items:end}
    .subject-students-toolbar label{display:block;min-width:0;color:var(--text2);font-size:.76rem;font-weight:700}
    .subject-students-toolbar .filter-select{width:100%;margin-top:5px}
    .subject-students-actions{display:flex;justify-content:flex-end;align-items:center;flex-wrap:wrap;gap:10px;margin:14px 0 16px}
    .subject-students-actions .btn{min-height:38px;min-width:120px;justify-content:center}
    .subject-students-search{display:block;color:var(--text2);font-size:.76rem;font-weight:700}
    .subject-students-search span{display:block;color:var(--text3);font-size:.72rem}
    .subject-students-search .filter-select{width:100%;margin-top:5px}
    .subject-students-assign{display:grid;grid-template-columns:minmax(180px,1fr) minmax(180px,2fr);gap:12px;align-items:center;margin-top:12px;color:var(--text2);font-size:.8rem;font-weight:700}
    .subject-students-assign .filter-select{width:100%}
    .subject-students-page{display:flex;justify-content:space-between;align-items:center;margin-top:8px;color:var(--text2);font-size:.78rem}
    .subject-students-count{margin:14px 0 8px;color:var(--text2);font-weight:700}
    .subject-students-error{margin:12px 0;padding:12px;border:1px solid var(--red);border-radius:8px;color:var(--red)}
    .subject-students-table-wrap{max-height:44vh;overflow:auto}
    .subject-detail-link{padding:0;border:0;background:none;color:var(--primary);font:inherit;font-weight:700;text-align:left;cursor:pointer}
    .subject-detail-link:hover{text-decoration:underline}
    .subject-students-print-root{display:none}
    @media(max-width:760px){
      .subject-students-info{grid-template-columns:repeat(2,minmax(0,1fr))}
      .subject-students-toolbar{grid-template-columns:repeat(2,minmax(0,1fr))}
      .subject-students-toolbar label:first-child{grid-column:1/-1}
      .subject-students-actions{justify-content:stretch}
      .subject-students-actions .btn{flex:1 1 150px}
      .subject-students-assign{grid-template-columns:1fr}
      .subject-students-table-wrap{max-height:50vh}
    }
    @media print{
      @page{size:landscape;margin:12mm 12mm 18mm}
      body[data-print-document="subject-students"] *{visibility:hidden!important}
      body[data-print-document="subject-students"]>:not(#subjectStudentsPrintRoot){display:none!important}
      body[data-print-document="subject-students"] #subjectStudentsPrintRoot{display:block!important;position:relative;width:100%;padding-bottom:10mm;background:#fff;color:#111827;font:10pt/1.4 Arial,sans-serif}
      body[data-print-document="subject-students"] #subjectStudentsPrintRoot *{visibility:visible!important}
      .subject-students-print-header{display:flex;align-items:center;gap:18px;border-bottom:2px solid #1e3a5f;padding:0 0 12px;margin-bottom:18px}
      .subject-students-print-logo{width:72px;height:72px;object-fit:contain}
      .subject-students-print-school h1{font-size:17pt;margin:0 0 4px;color:#17365d}
      .subject-students-print-school p,.subject-students-print-heading p{font-size:9pt;margin:0;color:#4b5563}
      .subject-students-print-heading{text-align:center;margin:16px 0 20px}
      .subject-students-print-heading h2{font-size:14pt;margin:0 0 4px}
      .subject-students-print-details{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px 18px;margin-top:8px;text-align:left}
      .subject-students-print-details p{font-size:8.5pt!important}
      .subject-students-print-content table{width:100%;border-collapse:collapse;table-layout:auto;font-size:8.5pt}
      #subjectStudentsPrintRoot thead{display:table-header-group}
      .subject-students-print-content th,.subject-students-print-content td{border:1px solid #9ca3af;padding:5px 7px;text-align:left;vertical-align:top;overflow-wrap:anywhere}
      .subject-students-print-content th{background:#e8eef5!important;color:#111827;font-weight:700;print-color-adjust:exact;-webkit-print-color-adjust:exact}
      .subject-students-print-content tr{break-inside:avoid;page-break-inside:avoid}
      .subject-students-print-footer{position:fixed;left:0;right:0;bottom:-14mm;border-top:1px solid #9ca3af;padding-top:4px;display:flex;justify-content:space-between;font-size:8pt;color:#4b5563}
      .subject-students-print-page:after{content:counter(page)}
    }`
  document.head.appendChild(style)
}

function renderSubjectInfo() {
  const subject = activeSubject
  const selectedSection = activeSectionId || byId('subjectStudentsSection')?.value || ''
  const selectedGrade = byId('subjectStudentsGrade')?.value || ''
  const section = selectedSection ? sectionNames.get(String(selectedSection)) : ''
  byId('subjectStudentsInfo').innerHTML = `
    <div><span>Subject</span><strong>${escapeHtml(subject?.name || '—')}</strong></div>
    <div><span>Subject Code</span><strong>${escapeHtml(subject?.code || '—')}</strong></div>
    <div><span>Units</span><strong>${escapeHtml(subject?.units ?? '—')}</strong></div>`
}

function fillFilters() {
  const gradeSelect = byId('subjectStudentsGrade')
  const sectionSelect = byId('subjectStudentsSection')
  const gradeValue = gradeSelect.value
  const sectionValue = sectionSelect.value
  const grades = [...new Set(assignedStudents.map(student => normalizedGrade(student.grade_level)).filter(Boolean))]
    .sort((left, right) => (Number(left) || 0) - (Number(right) || 0))
  const sections = [...new Set(assignedStudents.map(student => String(student.assignedSectionId || '')).filter(Boolean))]
    .sort((left, right) => (sectionNames.get(left) || left).localeCompare(sectionNames.get(right) || right))

  gradeSelect.innerHTML = '<option value="">All Grades</option>' + grades.map(grade =>
    `<option value="${escapeAttr(grade)}">${escapeHtml(gradeLabel(grade))}</option>`
  ).join('')
  sectionSelect.innerHTML = '<option value="">All Sections</option>' + sections.map(sectionId =>
    `<option value="${escapeAttr(sectionId)}">${escapeHtml(sectionNames.get(sectionId) || `Section ${sectionId}`)}</option>`
  ).join('')

  gradeSelect.value = grades.includes(gradeValue) ? gradeValue : ''
  sectionSelect.value = sections.includes(sectionValue) ? sectionValue : (activeSectionId || '')
}

function getFilteredStudents() {
  const query = (byId('subjectStudentsSearch')?.value || '').trim().toLocaleLowerCase()
  const grade = byId('subjectStudentsGrade')?.value || ''
  const section = byId('subjectStudentsSection')?.value || ''
  return assignedStudents.filter(student => {
    const name = formatUserName(student.name)
    const searchMatches = !query || `${name} ${student.student_id || ''}`.toLocaleLowerCase().includes(query)
    return searchMatches &&
      (!grade || normalizedGrade(student.grade_level) === grade) &&
      (!section || String(student.assignedSectionId || '') === section)
  })
}

function renderStudents() {
  const tbody = byId('subjectStudentsTableBody')
  if (!tbody) return
  const filtered = getFilteredStudents()
  const total = assignedStudents.length
  byId('subjectStudentsCount').textContent = `${total} ${total === 1 ? 'Student' : 'Students'} assigned · ${filtered.length} shown`
  renderSubjectInfo()

  if (!total) {
    tbody.innerHTML = '<tr><td colspan="7"><div class="empty-state"><div class="empty-title">0 Students</div><div class="empty-sub">No active students are assigned to this subject through its scheduled sections or back-subject enrollments.</div></div></td></tr>'
    return
  }
  if (!filtered.length) {
    tbody.innerHTML = '<tr><td colspan="7"><div class="empty-state"><div class="empty-title">No matching students</div><div class="empty-sub">Adjust your search or filters.</div></div></td></tr>'
    return
  }

  tbody.innerHTML = filtered.map(student => `
    <tr>
      <td><code>${escapeHtml(student.student_id || '—')}</code></td>
      <td>${escapeHtml(formatUserName(student.name) || 'Unnamed Student')}</td>
      <td>${escapeHtml(gradeLabel(student.grade_level))}</td>
      <td>${escapeHtml(sectionNames.get(String(student.assignedSectionId)) || '—')}</td>
      <td>${escapeHtml(student.enrollmentType === 'back' ? 'Back subject' : 'Regular')}</td>
      <td>${escapeHtml(student.gender || '—')}</td>
      <td>${student.enrollmentType === 'back' && canManageBackSubjects
        ? `<button class="btn btn-secondary btn-sm" type="button" data-remove-back-enrollment data-student-id="${escapeAttr(student.id)}" data-section-id="${escapeAttr(student.assignedSectionId)}" aria-label="Remove ${escapeAttr(formatUserName(student.name) || 'student')} from this subject">Remove</button>`
        : '—'}</td>
    </tr>
  `).join('')
}

function subjectMatchesSchedule(subject, schedule) {
  const normalizeSubject = value => String(value || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase()
  const scheduledSubject = normalizeSubject(schedule.subject)
  const subjectValues = [subject.name, subject.code]
    .map(normalizeSubject)
    .filter(Boolean)
  return Boolean(scheduledSubject && subjectValues.includes(scheduledSubject))
}

async function fetchAllStudentRows(sectionIds, id) {
  const result = []
  const pageSize = 1000
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase.from('profiles')
      .select('id,name,student_id,grade_level,section_id,gender,status')
      .eq('role', 'STUDENT')
      .in('section_id', sectionIds)
      .order('name', { ascending: true })
      .range(offset, offset + pageSize - 1)
    if (id !== requestId) return []
    if (error) throw error
    result.push(...(data || []))
    if (!data || data.length < pageSize) return result
  }
}

async function fetchAllActiveStudents() {
  const result = []
  const pageSize = 1000
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase.from('profiles')
      .select('id,name,student_id,grade_level,section_id,gender,status')
      .eq('role', 'STUDENT')
      .order('name', { ascending: true })
      .range(offset, offset + pageSize - 1)
    if (error) throw error
    result.push(...(data || []))
    if (!data || data.length < pageSize) {
      return result.filter(student =>
        !['inactive', 'archived', 'deleted'].includes(String(student.status || 'active').toLowerCase())
      )
    }
  }
}

async function loadAssignedStudents() {
  const id = ++requestId
  const tbody = byId('subjectStudentsTableBody')
  const errorBox = byId('subjectStudentsError')
  errorBox.classList.add('hidden')
  errorBox.textContent = ''
  byId('subjectStudentsCount').textContent = 'Loading assigned students…'
  tbody.innerHTML = '<tr><td colspan="7"><div class="loader"><div class="spinner"></div></div></td></tr>'

  try {
    const { data: schedules, error: scheduleError } = await supabase
      .from('schedules')
      .select('id,section_id,subject_id,subject')
    if (scheduleError) throw scheduleError

    const hasSubjectId = activeSubject.id !== null && activeSubject.id !== undefined && activeSubject.id !== ''
    const matchingSchedules = (schedules || []).filter(schedule =>
      (hasSubjectId && String(schedule.subject_id || '') === String(activeSubject.id)) ||
      (!schedule.subject_id && subjectMatchesSchedule(activeSubject, schedule))
    )
    const regularSchedules = activeSectionId
      ? matchingSchedules.filter(schedule => String(schedule.section_id || '') === String(activeSectionId))
      : matchingSchedules

    let enrollments = []
    if (hasSubjectId) {
      const { data, error } = await supabase
        .from('student_back_subject_enrollments')
        .select('student_id,section_id')
        .eq('subject_id', activeSubject.id)
      if (error) throw error
      enrollments = data || []
    }

    const sectionIds = [...new Set([
      ...matchingSchedules.map(schedule => schedule.section_id),
      ...(enrollments || []).map(enrollment => enrollment.section_id),
    ].filter(Boolean).map(String))]
    let sections = []
    if (sectionIds.length) {
      const { data, error } = await supabase.from('sections').select('id,name,grade_level').in('id', sectionIds)
      if (error) throw error
      sections = data || []
    }
    if (id !== requestId) return
    sectionNames = new Map(sections.map(section => [String(section.id), section.name || `Section ${section.id}`]))

    const regularSectionIds = [...new Set(regularSchedules.map(schedule => String(schedule.section_id || '')).filter(Boolean))]
    const backEnrollments = activeSectionId
      ? (enrollments || []).filter(enrollment => String(enrollment.section_id) === String(activeSectionId))
      : enrollments || []
    let students = regularSectionIds.length ? await fetchAllStudentRows(regularSectionIds, id) : []
    if (id !== requestId) return
    const regularStudents = students.filter(student => {
      const status = String(student.status || 'active').toLowerCase()
      return !['inactive', 'archived', 'deleted'].includes(status)
    }).map(student => ({ ...student, assignedSectionId: student.section_id, enrollmentType: 'regular' }))

    const backStudentIds = [...new Set(backEnrollments.map(enrollment => String(enrollment.student_id)))]
    let backStudents = []
    if (backStudentIds.length) {
      const { data, error } = await supabase.from('profiles')
        .select('id,name,student_id,grade_level,section_id,gender,status')
        .in('id', backStudentIds)
        .eq('role', 'STUDENT')
      if (error) throw error
      if (id !== requestId) return
      const backStudentsById = new Map((data || []).map(student => [String(student.id), student]))
      backStudents = backEnrollments.flatMap(enrollment => {
        const student = backStudentsById.get(String(enrollment.student_id))
        if (!student || ['inactive', 'archived', 'deleted'].includes(String(student.status || 'active').toLowerCase())) return []
        return [{ ...student, assignedSectionId: enrollment.section_id, enrollmentType: 'back' }]
      })
    }

    const assignedKeys = new Set()
    assignedStudents = [...regularStudents, ...backStudents].filter(student => {
      const key = `${student.id}:${student.assignedSectionId}:${student.enrollmentType}`
      if (assignedKeys.has(key)) return false
      assignedKeys.add(key)
      return true
    })
    eligibleSections = sections.filter(section =>
      matchingSchedules.some(schedule =>
        String(schedule.section_id) === String(section.id) &&
        String(schedule.subject_id || '') === String(activeSubject.id)
      )
    )
    fillFilters()
    renderSubjectInfo()
    renderStudents()
    renderCandidateStudents()
  } catch (error) {
    if (id !== requestId) return
    assignedStudents = []
    byId('subjectStudentsCount').textContent = 'Student count unavailable'
    tbody.innerHTML = '<tr><td colspan="7"><div class="empty-state"><div class="empty-title">Could not load assigned students</div><div class="empty-sub">See the error above, then retry or contact an administrator.</div></div></td></tr>'
    errorBox.textContent = `Assigned students could not be loaded: ${error.message || 'Unknown error.'}`
    errorBox.classList.remove('hidden')
    showToast('Subject students unavailable', error.message || 'Unable to load assigned students.', 'error')
  }
}

async function removeBackSubjectStudent(studentId, sectionId, button) {
  const student = assignedStudents.find(item =>
    String(item.id) === String(studentId) &&
    String(item.assignedSectionId) === String(sectionId) &&
    item.enrollmentType === 'back'
  )
  if (!canManageBackSubjects || !activeSubject?.id || !student || button.disabled) return
  const name = formatUserName(student.name) || 'this student'
  if (!window.confirm(`Remove ${name} from this back subject? Their student profile and section assignment will not be changed.`)) return

  button.disabled = true
  button.textContent = 'Removing…'
  try {
    const { data, error } = await supabase.from('student_back_subject_enrollments')
      .delete()
      .eq('student_id', student.id)
      .eq('subject_id', activeSubject.id)
      .eq('section_id', sectionId)
      .select('student_id')
      .maybeSingle()
    if (error) throw error
    if (!data) {
      showToast('Enrollment not found', 'This student may already have been removed from the subject.', 'warning')
      await loadAssignedStudents()
      return
    }

    showToast('Student removed', `${name} was removed from this back subject.`, 'success')
    await loadAssignedStudents()
  } catch (error) {
    showToast('Student not removed', error.message || 'Could not remove this student from the subject.', 'error')
    button.disabled = false
    button.textContent = 'Remove'
  }
}

function startRealtimeRefresh() {
  if (realtimeChannel) supabase.removeChannel(realtimeChannel)
  realtimeChannel = supabase.channel(`subject-students-${Date.now()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, scheduleRealtimeRefresh)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'schedules' }, scheduleRealtimeRefresh)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'student_back_subject_enrollments' }, scheduleRealtimeRefresh)
    .subscribe()
}

function scheduleRealtimeRefresh() {
  clearTimeout(refreshTimer)
  refreshTimer = setTimeout(loadAssignedStudents, 250)
}

function getFilteredCandidates() {
  const query = (byId('addBackSubjectStudentSearch')?.value || '').trim().toLocaleLowerCase()
  return candidateStudents.filter(student =>
    !query || `${formatUserName(student.name)} ${student.student_id || ''}`.toLocaleLowerCase().includes(query)
  )
}

function renderCandidateStudents() {
  const tbody = byId('addBackSubjectStudentRows')
  if (!tbody || byId('addBackSubjectStudentModal')?.classList.contains('hidden')) return

  const filtered = getFilteredCandidates()
  const pageSize = 50
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  candidatePage = Math.min(candidatePage, totalPages)
  const pageRows = filtered.slice((candidatePage - 1) * pageSize, candidatePage * pageSize)

  if (!filtered.length) {
    tbody.innerHTML = '<tr><td colspan="5"><div class="empty-state"><div class="empty-title">No students found</div><div class="empty-sub">Try another name or LRN.</div></div></td></tr>'
  } else {
    tbody.innerHTML = pageRows.map(student => {
      const alreadyAssigned = assignedStudents.some(item => String(item.id) === String(student.id))
      return `<tr>
        <td><input type="radio" name="backSubjectStudent" value="${escapeAttr(student.id)}" aria-label="Select ${escapeAttr(formatUserName(student.name))}" ${String(student.id) === selectedCandidateId ? 'checked' : ''} ${alreadyAssigned ? 'disabled' : ''}></td>
        <td><code>${escapeHtml(student.student_id || '—')}</code></td>
        <td>${escapeHtml(formatUserName(student.name) || 'Unnamed Student')}</td>
        <td>${escapeHtml(gradeLabel(student.grade_level))}</td>
        <td>${escapeHtml(sectionNames.get(String(student.section_id)) || '—')}</td>
      </tr>`
    }).join('')
  }

  const status = byId('addBackSubjectStudentStatus')
  status.innerHTML = `${filtered.length} active students found${filtered.length ? ` · page ${candidatePage} of ${totalPages}` : ''}` +
    (filtered.length > pageSize
      ? `<span class="subject-students-page"><button class="btn btn-secondary" type="button" data-candidate-page="previous" ${candidatePage <= 1 ? 'disabled' : ''}>Previous</button><button class="btn btn-secondary" type="button" data-candidate-page="next" ${candidatePage >= totalPages ? 'disabled' : ''}>Next</button></span>`
      : '')
  status.querySelector('[data-candidate-page="previous"]')?.addEventListener('click', () => {
    candidatePage -= 1
    renderCandidateStudents()
  })
  status.querySelector('[data-candidate-page="next"]')?.addEventListener('click', () => {
    candidatePage += 1
    renderCandidateStudents()
  })
}

async function openAddStudentModal() {
  if (!canManageBackSubjects) return
  ensureAddStudentModal()
  selectedCandidateId = ''
  candidatePage = 1
  byId('addBackSubjectStudentSearch').value = ''
  byId('addBackSubjectStudentError').classList.add('hidden')
  byId('addBackSubjectStudentError').textContent = ''
  byId('addBackSubjectStudentInfo').textContent = `Subject: ${activeSubject.name || activeSubject.code || '—'} · Grade ${normalizedGrade(activeSubject.grade_level) || '—'}`
  const sectionSelect = byId('addBackSubjectSection')
  sectionSelect.innerHTML = '<option value="">Select section…</option>' + eligibleSections.map(section =>
    `<option value="${escapeAttr(section.id)}">${escapeHtml(`${section.name || `Section ${section.id}`} (${gradeLabel(section.grade_level)})`)}</option>`
  ).join('')

  byId('addBackSubjectStudentRows').innerHTML = '<tr><td colspan="5"><div class="loader"><div class="spinner"></div></div></td></tr>'
  byId('addBackSubjectStudentStatus').textContent = 'Loading active students…'
  byId('saveBackSubjectStudent').disabled = true
  byId('addBackSubjectStudentModal').classList.remove('hidden')
  byId('addBackSubjectStudentSearch').focus()

  try {
    candidateStudents = await fetchAllActiveStudents()
    const candidateSectionIds = [...new Set(candidateStudents.map(student => String(student.section_id || '')).filter(Boolean))]
    if (candidateSectionIds.length) {
      const { data, error } = await supabase.from('sections')
        .select('id,name')
        .in('id', candidateSectionIds)
      if (error) throw error
      for (const section of data || []) {
        sectionNames.set(String(section.id), section.name || `Section ${section.id}`)
      }
    }
    renderCandidateStudents()
    if (!eligibleSections.length) {
      byId('addBackSubjectStudentError').textContent = 'No section has a schedule for this subject yet. Add the subject schedule before assigning back-subject students.'
      byId('addBackSubjectStudentError').classList.remove('hidden')
    }
    byId('saveBackSubjectStudent').disabled = !eligibleSections.length
  } catch (error) {
    candidateStudents = []
    byId('addBackSubjectStudentStatus').textContent = 'Student list unavailable.'
    byId('addBackSubjectStudentError').textContent = `Students could not be loaded: ${error.message || 'Unknown error.'}`
    byId('addBackSubjectStudentError').classList.remove('hidden')
  }
}

async function saveBackSubjectStudent() {
  const student = candidateStudents.find(item => String(item.id) === selectedCandidateId)
  const sectionId = byId('addBackSubjectSection').value
  const errorBox = byId('addBackSubjectStudentError')
  const button = byId('saveBackSubjectStudent')
  errorBox.classList.add('hidden')
  errorBox.textContent = ''

  if (!student || !sectionId) {
    errorBox.textContent = 'Select one student and the section assigned to this back subject.'
    errorBox.classList.remove('hidden')
    return
  }
  if (assignedStudents.some(item => String(item.id) === String(student.id))) {
    errorBox.textContent = 'This student is already assigned to this subject.'
    errorBox.classList.remove('hidden')
    return
  }

  button.disabled = true
  button.textContent = 'Adding…'
  try {
    const { error } = await supabase.from('student_back_subject_enrollments').insert({
      student_id: student.id,
      subject_id: activeSubject.id,
      section_id: sectionId,
    })
    if (error) throw error

    showToast('Student added', `${formatUserName(student.name)} was added to this back subject.`, 'success')
    closeAddStudentModal()
    await loadAssignedStudents()
  } catch (error) {
    const message = error.code === '23505'
      ? 'This student is already enrolled in this subject.'
      : error.message || 'Could not add this student to the subject.'
    errorBox.textContent = message
    errorBox.classList.remove('hidden')
    showToast('Student not added', message, 'error')
  } finally {
    button.disabled = false
    button.textContent = 'Add to Subject'
  }
}

function closeAddStudentModal() {
  byId('addBackSubjectStudentModal')?.classList.add('hidden')
  selectedCandidateId = ''
}

function exportSubjectStudents() {
  const filtered = getFilteredStudents()
  if (!filtered.length) {
    showToast('Nothing to export', 'No students match the selected filters.', 'warning')
    return
  }

  const escapeCsv = value => `"${String(value ?? '').replace(/"/g, '""')}"`
  const rows = [
    ['LRN Number', 'Student Name', 'Grade Level', 'Assigned Section', 'Enrollment', 'Gender'],
    ...filtered.map(student => [
      student.student_id || '',
      formatUserName(student.name) || 'Unnamed Student',
      gradeLabel(student.grade_level),
      sectionNames.get(String(student.assignedSectionId)) || '',
      student.enrollmentType === 'back' ? 'Back subject' : 'Regular',
      student.gender || ''
    ])
  ]
  const csv = `\uFEFF${rows.map(row => row.map(escapeCsv).join(',')).join('\r\n')}`
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  const subjectName = String(activeSubject?.code || activeSubject?.name || 'subject')
    .replace(/[^a-z0-9_-]+/gi, '-')
    .replace(/^-|-$/g, '')
  link.href = url
  link.download = `${subjectName || 'subject'}-students.csv`
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

async function loadBranding() {
  const { data, error } = await supabase.rpc('get_public_school_branding')
  if (error) throw error
  const settings = Object.fromEntries((data || []).map(row => [row.key, row.value]))
  const fallbackLogo = document.querySelector('[data-school-logo]:not(link), .sidebar-logo')?.src || 'logo.png'
  return {
    name: String(settings.school_name || 'Eastern Porac National High School').trim(),
    address: String(settings.school_address || '').trim(),
    logo: String(settings.school_logo_url || fallbackLogo).trim(),
  }
}

async function printSubjectStudents() {
  try {
    const branding = await loadBranding()
    const filtered = getFilteredStudents()
    let printRoot = byId('subjectStudentsPrintRoot')
    if (!printRoot) {
      printRoot = document.createElement('main')
      printRoot.id = 'subjectStudentsPrintRoot'
      printRoot.className = 'subject-students-print-root'
      document.body.appendChild(printRoot)
    }

    const generated = new Date().toLocaleString()
    const section = activeSectionId || byId('subjectStudentsSection').value
    const grade = byId('subjectStudentsGrade').value
    printRoot.innerHTML = `
      <header class="subject-students-print-header">
        <img class="subject-students-print-logo" src="${escapeAttr(branding.logo)}" alt="School logo">
        <div class="subject-students-print-school"><h1>${escapeHtml(branding.name)}</h1><p>${escapeHtml(branding.address || 'School address not configured')}</p></div>
      </header>
      <section class="subject-students-print-heading">
        <h2>Subject Student List</h2>
        <div class="subject-students-print-details">
          <p><strong>Subject:</strong> ${escapeHtml(activeSubject.name || '—')}</p>
          <p><strong>Subject Code:</strong> ${escapeHtml(activeSubject.code || '—')}</p>
          <p><strong>Grade Level:</strong> ${escapeHtml(gradeLabel(grade || activeSubject.grade_level))}</p>
          <p><strong>Section:</strong> ${escapeHtml(sectionNames.get(section) || (section ? `Section ${section}` : 'All assigned sections'))}</p>
          <p><strong>Total assigned:</strong> ${assignedStudents.length} · <strong>Shown:</strong> ${filtered.length}</p>
          <p><strong>Date generated:</strong> ${escapeHtml(generated)}</p>
        </div>
      </section>
      <div class="subject-students-print-content">
        <table><thead><tr><th>LRN Number</th><th>Student Name</th><th>Grade Level</th><th>Assigned Section</th><th>Enrollment</th><th>Gender</th></tr></thead>
          <tbody>${filtered.map(student => `<tr><td>${escapeHtml(student.student_id || '—')}</td><td>${escapeHtml(formatUserName(student.name) || 'Unnamed Student')}</td><td>${escapeHtml(gradeLabel(student.grade_level))}</td><td>${escapeHtml(sectionNames.get(String(student.assignedSectionId)) || '—')}</td><td>${escapeHtml(student.enrollmentType === 'back' ? 'Back subject' : 'Regular')}</td><td>${escapeHtml(student.gender || '—')}</td></tr>`).join('') || '<tr><td colspan="6">No students match the selected filters.</td></tr>'}</tbody>
        </table>
      </div>
      <footer class="subject-students-print-footer">
        <span>${escapeHtml(branding.name)} · Official Report</span>
        <span>Page <span class="subject-students-print-page"></span></span>
      </footer>`
    document.body.dataset.printDocument = 'subject-students'
    window.addEventListener('afterprint', () => {
      if (document.body.dataset.printDocument === 'subject-students') delete document.body.dataset.printDocument
    }, { once: true })
    window.print()
  } catch (error) {
    if (document.body.dataset.printDocument === 'subject-students') delete document.body.dataset.printDocument
    showToast('Print not ready', error.message || 'The subject student list could not be prepared for printing.', 'error')
  }
}

export function openSubjectStudentList(subject, { sectionId = '', canManage = true } = {}) {
  if (!subject?.id && !subject?.name && !subject?.code) {
    showToast('Subject unavailable', 'The selected subject could not be identified.', 'error')
    return
  }
  ensureModal()
  activeSubject = { ...subject }
  activeSectionId = sectionId ? String(sectionId) : ''
  canManageBackSubjects = canManage
  assignedStudents = []
  eligibleSections = []
  candidateStudents = []
  byId('subjectStudentsSearch').value = ''
  byId('subjectStudentsGrade').innerHTML = '<option value="">All Grades</option>'
  byId('subjectStudentsSection').innerHTML = '<option value="">All Sections</option>'
  byId('subjectStudentsSection').disabled = Boolean(activeSectionId)
  byId('addSubjectStudent').classList.toggle('hidden', !canManageBackSubjects)
  renderSubjectInfo()
  byId('subjectStudentsModal').classList.remove('hidden')
  loadAssignedStudents()
  startRealtimeRefresh()
}

function closeSubjectStudents() {
  requestId += 1
  clearTimeout(refreshTimer)
  closeAddStudentModal()
  if (realtimeChannel) {
    supabase.removeChannel(realtimeChannel)
    realtimeChannel = null
  }
  byId('subjectStudentsModal')?.classList.add('hidden')
  byId('subjectStudentsPrintRoot')?.replaceChildren()
  activeSubject = null
  activeSectionId = ''
}

window.addEventListener('afterprint', () => {
  byId('subjectStudentsPrintRoot')?.replaceChildren()
})
