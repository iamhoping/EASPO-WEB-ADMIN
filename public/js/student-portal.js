import { supabase } from './services/supabaseClient.js'
import { logout } from './services/auth.js'
import { loadSchoolBranding } from './modules/school-branding.js'
import { formatUserName } from './utils/name-format.js'
import { formatScheduleTimeRange, formatTime12Hour } from './utils/time-format.js'

loadSchoolBranding()

const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character])
const gradeKey = value => String(value || '').replace(/^grade\s*/i, '').trim()
const gradeLabel = value => value ? `Grade ${gradeKey(value)}` : '—'
const portalStatus = document.getElementById('portalStatus')
const portalContent = document.getElementById('portalContent')
let qrCountdownTimer = null
let qrGeneration = 0

function showStatus(message, error = false) {
  portalStatus.classList.remove('hidden')
  portalStatus.innerHTML = `<p class="${error ? 'student-portal-error' : ''}">${escapeHtml(message)}</p>`
}

function field(label, value) {
  if (value === null || value === undefined || String(value).trim() === '') return ''
  return `<div class="student-profile-field"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`
}

function section(title, content, emptyMessage = 'No records available.') {
  return `<section class="student-profile-section"><h2>${escapeHtml(title)}</h2>${content || `<p class="student-profile-empty">${escapeHtml(emptyMessage)}</p>`}</section>`
}

function startStudentQr() {
  const status = document.getElementById('studentQrStatus')
  const codeLabel = document.getElementById('studentQrCode')
  const expiryLabel = document.getElementById('studentQrExpiry')
  const qrTarget = document.getElementById('studentQrImage')
  if (!status || !codeLabel || !expiryLabel || !qrTarget) return

  if (typeof window.QRCode !== 'function') {
    status.textContent = 'QR display is unavailable. Refresh the page or contact the school administrator.'
    status.classList.add('student-portal-error')
    return
  }

  const refresh = async () => {
    const requestId = ++qrGeneration
    const requestStartedAt = performance.now()
    status.textContent = 'Generating a secure attendance QR code...'
    codeLabel.textContent = ''
    expiryLabel.textContent = ''
    qrTarget.replaceChildren()

    const { data, error } = await supabase.rpc('generate_student_qr_session')
    if (requestId !== qrGeneration) return
    if (error) {
      status.textContent = 'Unable to generate your QR code. Please refresh the page or contact the school administrator.'
      status.classList.add('student-portal-error')
      console.error('Student QR generation failed:', error)
      return
    }

    const code = String(data?.session_code || '')
    const createdAt = new Date(data?.created_at || '')
    const expiresAt = new Date(data?.expires_at || '')
    if (!/^[A-Z0-9]{6}$/.test(code) ||
        Number.isNaN(createdAt.getTime()) || Number.isNaN(expiresAt.getTime())) {
      status.textContent = 'The server returned an invalid QR session. Please refresh the page.'
      status.classList.add('student-portal-error')
      console.error('Student QR generation returned an invalid session.')
      return
    }
    const expiresAtLocal = Date.now() + Math.max(
      0,
      expiresAt.getTime() - createdAt.getTime() - (performance.now() - requestStartedAt),
    )

    try {
      new window.QRCode(qrTarget, {
        text: `EASPO-QR:${code}`,
        width: 240,
        height: 240,
        correctLevel: window.QRCode.CorrectLevel.M,
      })
    } catch (renderError) {
      status.textContent = 'Unable to display your QR code. Please refresh the page.'
      status.classList.add('student-portal-error')
      console.error('Student QR rendering failed:', renderError)
      return
    }

    status.classList.remove('student-portal-error')
    status.textContent = 'Show this QR code to the attendance scanner.'
    codeLabel.textContent = `Code: ${code}`
    const updateCountdown = () => {
      const remainingSeconds = Math.max(0, Math.ceil((expiresAtLocal - Date.now()) / 1000))
      expiryLabel.textContent = `Refreshes in ${remainingSeconds} seconds`
      if (remainingSeconds === 0) {
        clearInterval(qrCountdownTimer)
        refresh().catch(refreshError => {
          console.error('Student QR refresh failed:', refreshError)
          status.textContent = 'Unable to refresh your QR code. Please refresh the page.'
          status.classList.add('student-portal-error')
        })
      }
      return remainingSeconds
    }

    clearInterval(qrCountdownTimer)
    if (updateCountdown() > 0) qrCountdownTimer = setInterval(updateCountdown, 1000)
  }

  refresh().catch(error => {
    console.error('Student QR generation failed:', error)
    status.textContent = 'Unable to generate your QR code. Please refresh the page or contact the school administrator.'
    status.classList.add('student-portal-error')
  })
}

async function fetchAllRows(buildQuery) {
  const rows = []
  for (let start = 0; ; start += 1000) {
    const { data, error } = await buildQuery().range(start, start + 999)
    if (error) return { data: null, error }
    rows.push(...(data || []))
    if (!data || data.length < 1000) return { data: rows, error: null }
  }
}

function formatDate(value) {
  if (!value) return '—'
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00`)
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString()
}

async function loadStudentPortal() {
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) {
    window.location.replace('index.html')
    return
  }

  const { data: account, error: accountError } = await supabase.from('profiles')
    .select('id,name,email,role,status,linked_student_id,relation,contact')
    .eq('id', user.id)
    .single()
  if (accountError || !account || !['STUDENT', 'PARENT'].includes(account.role) ||
      ['inactive', 'archived', 'deleted'].includes(String(account.status || '').toLowerCase())) {
    await supabase.auth.signOut()
    window.location.replace('index.html')
    return
  }

  const isParent = account.role === 'PARENT'
  document.getElementById('portalHeading').textContent = isParent ? 'Parent / Guardian Portal' : 'Student Portal'
  document.getElementById('portalSubheading').textContent = isParent
    ? 'View information for your linked child.'
    : 'Your personal, attendance, academic, and class information.'

  const studentId = isParent ? account.linked_student_id : account.id
  if (!studentId) {
    portalContent.classList.remove('hidden')
    portalStatus.classList.add('hidden')
    portalContent.innerHTML = section('Linked Student', '', 'No student is linked to this parent account. Contact your school administrator.')
    return
  }

  const { data: student, error: studentError } = await supabase.from('profiles')
    .select('id,name,email,contact,address,student_id,gender,date_of_birth,guardian_email,grade_level,section_id,status')
    .eq('id', studentId)
    .eq('role', 'STUDENT')
    .single()
  if (studentError || !student) {
    showStatus(studentError?.message || 'The linked student profile could not be loaded.', true)
    return
  }

  showStatus('Loading attendance, academic, and class records...')
  const [attendanceResult, gradesResult, schedulesResult, backEnrollmentsResult, sectionResult, teacherResult] = await Promise.all([
    fetchAllRows(() => supabase.from('attendance')
      .select('id,attendance_date,status,time_in,time_out,schedule_id,is_late')
      .eq('student_id', student.id)
      .order('attendance_date', { ascending: false })),
    fetchAllRows(() => supabase.from('grades')
      .select('id,teacher_id,subject_id,subject,quarter,score,remarks,created_at')
      .eq('student_id', student.id)
      .order('created_at', { ascending: false })),
    student.section_id
      ? fetchAllRows(() => supabase.from('schedules')
        .select('id,day,start_time,end_time,room,teacher_id,subject_id,subject')
        .eq('section_id', student.section_id)
        .order('day', { ascending: true })
        .order('start_time', { ascending: true }))
      : Promise.resolve({ data: [], error: null }),
    fetchAllRows(() => supabase.from('student_back_subject_enrollments')
      .select('subject_id,section_id')
      .eq('student_id', student.id)),
    student.section_id
      ? supabase.from('sections').select('id,name,grade_level').eq('id', student.section_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    supabase.rpc('get_student_portal_teacher_names', { p_student_id: student.id }),
  ])

  const attendance = attendanceResult.data
  const grades = gradesResult.data
  const regularSchedules = schedulesResult.data || []
  const backEnrollments = backEnrollmentsResult.data || []
  const sectionRecord = sectionResult.data
  const failedSections = []
  if (attendanceResult.error) failedSections.push('attendance')
  if (gradesResult.error) failedSections.push('academic')
  if (schedulesResult.error) failedSections.push('class schedule')
  if (backEnrollmentsResult.error) failedSections.push('back subject enrollment')
  if (sectionResult.error) failedSections.push('section')
  if (teacherResult.error) failedSections.push('teacher names')

  let backSchedules = []
  let backSectionRecords = []
  let backSchedulesError = null
  let backSectionsError = null
  if (!backEnrollmentsResult.error && backEnrollments.length) {
    const sectionIds = [...new Set(backEnrollments.map(enrollment => String(enrollment.section_id)))]
    const subjectIds = [...new Set(backEnrollments.map(enrollment => String(enrollment.subject_id)))]
    const [backScheduleResult, backSectionResult] = await Promise.all([
      fetchAllRows(() => supabase.from('schedules')
        .select('id,section_id,day,start_time,end_time,room,teacher_id,subject_id,subject')
        .in('section_id', sectionIds)
        .in('subject_id', subjectIds)
        .order('day', { ascending: true })
        .order('start_time', { ascending: true })),
      fetchAllRows(() => supabase.from('sections')
        .select('id,name,grade_level')
        .in('id', sectionIds)),
    ])
    backSchedulesError = backScheduleResult.error
    backSectionsError = backSectionResult.error
    const enrollmentPairs = new Set(backEnrollments.map(enrollment =>
      `${String(enrollment.section_id)}:${String(enrollment.subject_id)}`
    ))
    backSchedules = (backScheduleResult.data || [])
      .filter(schedule => enrollmentPairs.has(`${String(schedule.section_id)}:${String(schedule.subject_id)}`))
      .map(schedule => ({ ...schedule, scheduleType: 'back' }))
    backSectionRecords = backSectionResult.data || []
    if (backSchedulesError) failedSections.push('back subject schedule')
    if (backSectionsError) failedSections.push('back subject section')
  }
  const schedules = [
    ...regularSchedules.map(schedule => ({ ...schedule, scheduleType: 'regular' })),
    ...backSchedules,
  ]

  const uniqueAttendance = []
  const seen = new Set()
  for (const record of attendance || []) {
    const key = record.schedule_id
      ? `${record.attendance_date}:${record.schedule_id}`
      : `${record.attendance_date}:no-schedule:${record.status}:${record.time_in || ''}:${record.time_out || ''}`
    if (seen.has(key)) continue
    seen.add(key)
    uniqueAttendance.push(record)
  }
  const counts = { present: 0, absent: 0, late: 0, excused: 0 }
  for (const record of uniqueAttendance) {
    const status = String(record.status || '').toLowerCase()
    if (status === 'late' || (status === 'present' && record.is_late)) counts.late += 1
    else if (status === 'present') counts.present += 1
    else if (status === 'absent') counts.absent += 1
    else if (status === 'excused') counts.excused += 1
  }
  const countable = Object.values(counts).reduce((sum, count) => sum + count, 0)
  const attendanceRate = countable
    ? `${Math.round(((counts.present + counts.late) / countable) * 100)}%`
    : '—'
  const attendanceSummary = `<div class="student-profile-fields">${[
    field('Total Present', counts.present),
    field('Total Absent', counts.absent),
    field('Total Late', counts.late),
    field('Total Excused', counts.excused),
    field('Total Attendance Records', uniqueAttendance.length),
    field('Attendance Percentage', attendanceRate),
  ].join('')}</div>`

  const scheduleById = new Map((schedules || []).map(schedule => [String(schedule.id), schedule]))
  const [subjectsResult, parentResult] = await Promise.all([
    supabase.from('subjects').select('id,name,code').order('name', { ascending: true }),
    supabase.rpc('get_student_portal_guardians', { p_student_id: student.id }),
  ])
  if (subjectsResult.error) failedSections.push('subject names')
  if (parentResult.error) failedSections.push('guardian information')
  const subjectNames = new Map((subjectsResult.data || []).map(subject => [
    String(subject.id), subject.name || subject.code || `Subject ${subject.id}`,
  ]))
  const teacherNames = new Map((teacherResult.data || []).map(teacher => [
    String(teacher.id), formatUserName(teacher.name),
  ]))
  const backSectionNames = new Map(backSectionRecords.map(section => [
    String(section.id), `${section.grade_level ? gradeLabel(section.grade_level) : ''}${section.name ? `${section.grade_level ? ' · ' : ''}${section.name}` : ''}`,
  ]))

  const personal = `<div class="student-profile-fields">${[
    field('LRN Number', student.student_id),
    field('Full Name', formatUserName(student.name)),
    field('Gender', student.gender),
    field('Date of Birth', formatDate(student.date_of_birth)),
    field('Address', student.address),
    field('Contact Number', student.contact),
    field('Email Address', student.email),
    field('Grade Level', student.grade_level ? gradeLabel(student.grade_level) : ''),
    field('Section', sectionRecord?.name),
    field('Student Status', student.status || 'active'),
  ].join('')}</div>`
  const attendanceRows = uniqueAttendance.map(record => {
    const schedule = scheduleById.get(String(record.schedule_id))
    const subjectName = schedule?.subject || subjectNames.get(String(schedule?.subject_id)) || '—'
    const status = record.is_late && String(record.status).toLowerCase() === 'present' ? 'Late' : record.status || '—'
    return `<tr><td>${escapeHtml(formatDate(record.attendance_date))}</td><td>${escapeHtml(subjectName)}</td><td>${escapeHtml(schedule?.day || '—')}</td><td>${escapeHtml(schedule ? formatScheduleTimeRange(schedule.start_time, schedule.end_time) : '—')}</td><td>${escapeHtml(schedule?.room || '—')}</td><td>${escapeHtml(formatTime12Hour(record.time_in))}</td><td>${escapeHtml(formatTime12Hour(record.time_out))}</td><td>${escapeHtml(status)}</td></tr>`
  }).join('')
  const attendanceContent = `${attendanceSummary}<div class="table-wrap"><table><thead><tr><th>Date</th><th>Subject</th><th>Day</th><th>Schedule</th><th>Room</th><th>Time In</th><th>Time Out</th><th>Status</th></tr></thead><tbody>${attendanceRows || '<tr><td colspan="8">No attendance records.</td></tr>'}</tbody></table></div>`

  const recordedAverage = grades?.length
    ? (grades.reduce((sum, grade) => sum + Number(grade.score || 0), 0) / grades.length).toFixed(1)
    : '—'
  const gradeRows = (grades || []).map(grade => `<tr><td>${escapeHtml(grade.subject || subjectNames.get(String(grade.subject_id)) || '—')}</td><td>${escapeHtml(grade.quarter || '—')}</td><td>${escapeHtml(grade.score ?? '—')}</td><td>${escapeHtml(teacherNames.get(String(grade.teacher_id)) || '—')}</td><td>${escapeHtml(formatDate(grade.created_at))}</td></tr>`).join('')
  const academicContent = `${field('Average of recorded grades', recordedAverage)}<div class="table-wrap"><table><thead><tr><th>Subject</th><th>Quarter</th><th>Grade</th><th>Teacher</th><th>Date</th></tr></thead><tbody>${gradeRows || '<tr><td colspan="5">No grade records.</td></tr>'}</tbody></table></div>`

  const scheduleRows = schedules.map(schedule => {
    const isBackSubject = schedule.scheduleType === 'back'
    const assignedSection = isBackSubject
      ? backSectionNames.get(String(schedule.section_id)) || 'Assigned back-subject section'
      : `${student.grade_level ? gradeLabel(student.grade_level) : ''}${sectionRecord?.name ? `${student.grade_level ? ' · ' : ''}${sectionRecord.name}` : ''}`
    const subjectName = schedule.subject || subjectNames.get(String(schedule.subject_id)) || '—'
    return `<tr><td>${escapeHtml(isBackSubject ? 'Back subject' : 'Regular')}</td><td>${escapeHtml(subjectName)}<small class="student-profile-schedule-section">${escapeHtml(assignedSection || '—')}</small></td><td>${escapeHtml(schedule.day || '—')}</td><td>${escapeHtml(formatScheduleTimeRange(schedule.start_time, schedule.end_time))}</td><td>${escapeHtml(schedule.room || '—')}</td><td>${escapeHtml(teacherNames.get(String(schedule.teacher_id)) || '—')}</td></tr>`
  }).join('')
  const scheduleContent = `<div class="student-profile-fields">${field('Current Grade and Section', `${student.grade_level ? gradeLabel(student.grade_level) : ''}${sectionRecord?.name ? `${student.grade_level ? ' · ' : ''}${sectionRecord.name}` : ''}`)}</div><div class="table-wrap"><table><thead><tr><th>Schedule Type</th><th>Subject / Enrolled Section</th><th>Day</th><th>Time</th><th>Room</th><th>Teacher</th></tr></thead><tbody>${scheduleRows || '<tr><td colspan="6">No class schedules available.</td></tr>'}</tbody></table></div>`
  const parentContent = (parentResult.data || []).map(parent => `<div class="student-profile-fields">${field('Guardian Email', formatUserName(parent.name))}${field('Relationship', parent.relation)}${field('Contact Number', parent.contact)}${field('Email Address', parent.email)}</div>`).join('') ||
    (student.guardian_email ? field('Guardian Email', student.guardian_email) : '')

  portalStatus.classList.add('hidden')
  portalContent.classList.remove('hidden')
  portalContent.innerHTML = `
    <h2 class="student-profile-title">${escapeHtml(formatUserName(student.name))}</h2>
    ${failedSections.length ? `<p class="student-profile-notice">Some information could not be loaded: ${escapeHtml([...new Set(failedSections)].join(', '))}. Refresh or contact the school administrator.</p>` : ''}
    ${section('Personal Information', personal)}
    ${section('Attendance Summary and History', attendanceResult.error ? '' : attendanceContent, attendanceResult.error?.message || 'No attendance records are recorded.')}
    ${section('Academic Performance', gradesResult.error ? '' : academicContent, gradesResult.error?.message || 'No grade records are recorded.')}
    ${section('Enrollment and Class Information', schedulesResult.error ? '' : scheduleContent, schedulesResult.error?.message || 'No class schedules are assigned.')}
    ${section('Parent/Guardian Information', parentContent, parentResult.error?.message || 'No guardian details are recorded.')}
    ${account.role === 'STUDENT' && !['inactive', 'archived', 'deleted'].includes(String(student.status || '').toLowerCase())
      ? section('Dynamic Attendance QR Code', '<div class="student-qr"><div id="studentQrImage" class="student-qr-image" aria-label="Your current attendance QR code"></div><div><p id="studentQrStatus" role="status" aria-live="polite">Preparing your secure QR code...</p><p id="studentQrCode" class="student-qr-code"></p><p id="studentQrExpiry" class="student-qr-expiry">Codes refresh automatically and expire after 30 seconds.</p></div></div>')
      : ''}`

  if (account.role === 'STUDENT' && !['inactive', 'archived', 'deleted'].includes(String(student.status || '').toLowerCase())) {
    startStudentQr()
  }
}

document.getElementById('portalLogout')?.addEventListener('click', logout)
loadStudentPortal().catch(error => {
  console.error('Student portal load failed:', error)
  showStatus(error.message || 'The student profile could not be loaded.', true)
})
