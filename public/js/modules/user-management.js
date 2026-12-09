// /js/modules/user-management.js
import { supabase } from '../services/supabaseClient.js'
import { showToast } from '../ui/toast.js'
import { formatUserName, initialsForUserName } from '../utils/name-format.js'

let allUsers = []
let filteredUsers = []
let currentPage = 1
const PER_PAGE = 10
const DATA_PAGE_SIZE = 1000

const AV_COLORS = ['av-blue', 'av-green', 'av-yellow', 'av-purple', 'av-red', 'av-orange']
const val = id => (document.getElementById(id)?.value || '').trim()
const setText = (id, value) => {
  const el = document.getElementById(id)
  if (el) el.textContent = value
}
const initials = initialsForUserName
const avColor = name => {
  let sum = 0
  for (const char of (name || '')) sum += char.charCodeAt(0)
  return AV_COLORS[sum % AV_COLORS.length]
}
const escapeHtml = value => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;')

function usernameFor(user) {
  return user.username || (user.email || '').split('@')[0] || 'unassigned'
}

function userIdentifierFor(user) {
  const identifier = ({
    WEB_ADMIN: user.id,
    SCHOOL_ADMIN: user.id,
    STUDENT: user.student_id,
    TEACHER: user.teacher_id,
    PARENT: user.parent_id,
  })[user.role]
  return identifier || (['WEB_ADMIN', 'SCHOOL_ADMIN', 'SCANNER'].includes(user.role) ? user.id : '-')
}

function roleLabel(role) {
  return ({
    WEB_ADMIN: 'Web Admin',
    SCHOOL_ADMIN: 'School Administration',
    STUDENT: 'Student',
    TEACHER: 'Teacher',
    PARENT: 'Parent',
    SCANNER: 'Scanner',
  })[role] || role || 'Unassigned'
}

function rolePill(role) {
  return ({
    WEB_ADMIN: 'pill-purple',
    SCHOOL_ADMIN: 'pill-blue',
    STUDENT: 'pill-blue',
    TEACHER: 'pill-orange',
    PARENT: 'pill-green',
    SCANNER: 'pill-yellow',
  })[role] || 'pill-grey'
}

const ROLES = [
  ['WEB_ADMIN', 'Web Admin'],
  ['SCHOOL_ADMIN', 'School Administration'],
  ['TEACHER', 'Teacher'],
  ['STUDENT', 'Student'],
  ['PARENT', 'Parent'],
  ['SCANNER', 'Scanner'],
]

function normalizeStatus(status) {
  return (status || 'active').toLowerCase()
}

async function fetchAllUsers() {
  const users = []
  for (let offset = 0; ; offset += DATA_PAGE_SIZE) {
    const { data, error } = await supabase
      .from('profiles')
      .select('id,name,email,role,status,student_id,teacher_id,parent_id')
      .or('status.is.null,status.neq.archived')
      .order('name', { ascending: true })
      .order('id', { ascending: true })
      .range(offset, offset + DATA_PAGE_SIZE - 1)

    if (error) return { data: null, error }
    users.push(...(data || []))
    if (!data || data.length < DATA_PAGE_SIZE) return { data: users, error: null }
  }
}

async function loadUserManagementPrintBranding() {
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

function userManagementPrintFilters() {
  const query = val('userManagementSearch')
  const role = document.getElementById('userManagementRoleFilter')?.value || ''
  const status = document.getElementById('userManagementStatusFilter')?.value || ''
  const sort = document.getElementById('userManagementSort')?.value || 'asc'
  return [
    `Search: ${query || 'All users'}`,
    `Role: ${role ? roleLabel(role) : 'All roles'}`,
    `Status: ${status ? status.charAt(0).toUpperCase() + status.slice(1) : 'All statuses'}`,
    `Sort: ${sort === 'desc' ? 'Name Z-A' : 'Name A-Z'}`,
  ]
}

async function printUserManagement() {
  try {
    const branding = await loadUserManagementPrintBranding()
    const printRoot = document.getElementById('userManagementPrintRoot') || document.createElement('main')
    printRoot.id = 'userManagementPrintRoot'
    printRoot.className = 'user-management-print-root'
    if (!printRoot.isConnected) document.body.appendChild(printRoot)

    const generated = new Date().toLocaleString()
    printRoot.innerHTML = `
      <header class="user-management-print-header">
        <img class="user-management-print-logo" src="${escapeHtml(branding.logo)}" alt="School logo">
        <div class="user-management-print-school"><h1>${escapeHtml(branding.name)}</h1><p>${escapeHtml(branding.address || 'School address not configured')}</p></div>
      </header>
      <section class="user-management-print-heading">
        <h2>User Management</h2>
        <div class="user-management-print-details">
          ${userManagementPrintFilters().map(filter => `<p>${escapeHtml(filter)}</p>`).join('')}
          <p><strong>Total users:</strong> ${filteredUsers.length}</p>
          <p><strong>Date generated:</strong> ${escapeHtml(generated)}</p>
        </div>
      </section>
      <div class="user-management-print-content">
        <table>
          <thead><tr><th>ID</th><th>Name</th><th>Username</th><th>Email</th><th>Role</th><th>Status</th></tr></thead>
          <tbody>${filteredUsers.map(user => `
            <tr>
              <td>${escapeHtml(userIdentifierFor(user))}</td>
              <td>${escapeHtml(formatUserName(user.name) || 'Unnamed User')}</td>
              <td>${escapeHtml(usernameFor(user))}</td>
              <td>${escapeHtml(user.email || '—')}</td>
              <td>${escapeHtml(roleLabel(user.role))}</td>
              <td>${escapeHtml(normalizeStatus(user.status).replace(/^./, char => char.toUpperCase()))}</td>
            </tr>
          `).join('') || '<tr><td colspan="6">No users match the selected filters.</td></tr>'}</tbody>
        </table>
      </div>
      <footer class="user-management-print-footer">
        <span>${escapeHtml(branding.name)} · Official Report</span>
        <span>Page <span class="user-management-print-page"></span></span>
      </footer>`
    document.body.dataset.printDocument = 'user-management'
    window.addEventListener('afterprint', () => {
      if (document.body.dataset.printDocument === 'user-management') delete document.body.dataset.printDocument
    }, { once: true })
    window.print()
  } catch (error) {
    if (document.body.dataset.printDocument === 'user-management') delete document.body.dataset.printDocument
    console.error('User management print preparation failed:', error)
    showToast('Print not ready', error.message || 'The user list could not be prepared for printing.', 'error')
  }
}

export async function loadUserManagement() {
  const printButton = document.getElementById('printUserManagementBtn')
  if (printButton) printButton.disabled = true
  const tbody = document.getElementById('userManagementTableBody')
  if (tbody) tbody.innerHTML = '<tr><td colspan="7"><div class="loader"><div class="spinner"></div></div></td></tr>'
  setText('userManagementCount', 'Loading...')
  setText('userManagementTotal', 'Loading users...')

  const result = await fetchAllUsers()

  if (result.error) {
    if (tbody) {
      tbody.innerHTML = `<tr><td colspan="7"><div class="empty-state"><div class="empty-title">Could not load users</div><div class="empty-sub">${escapeHtml(result.error.message)}</div></div></td></tr>`
    }
    setText('userManagementCount', 'Unable to load users')
    setText('userManagementTotal', '0 users')
    showToast('DB Error', result.error.message, 'error')
    return
  }

  allUsers = result.data || []
  if (printButton) printButton.disabled = false
  applyUserManagementFilters()
}

export function applyUserManagementFilters() {
  const query = val('userManagementSearch').toLowerCase()
  const role = document.getElementById('userManagementRoleFilter')?.value || ''
  const status = document.getElementById('userManagementStatusFilter')?.value || ''
  const direction = document.getElementById('userManagementSort')?.value || 'asc'

  filteredUsers = allUsers
    .filter(user => {
      const userStatus = normalizeStatus(user.status)
      const haystack = [
        formatUserName(user.name),
        userIdentifierFor(user),
        user.email,
        usernameFor(user),
        roleLabel(user.role),
        user.role,
      ].join(' ').toLowerCase()

      return (!query || haystack.includes(query)) &&
        (!role || user.role === role) &&
        (!status || userStatus === status)
    })
    .sort((a, b) => {
      const left = formatUserName(a.name).localeCompare(formatUserName(b.name), undefined, { sensitivity: 'base' })
      return direction === 'desc' ? -left : left
    })

  currentPage = 1
  renderUsers()
}

function renderUsers() {
  const tbody = document.getElementById('userManagementTableBody')
  const countEl = document.getElementById('userManagementCount')
  const totalEl = document.getElementById('userManagementTotal')
  if (!tbody) return

  const total = filteredUsers.length
  const allTotal = allUsers.length
  if (totalEl) totalEl.textContent = `${allTotal} registered user${allTotal === 1 ? '' : 's'}`

  if (!total) {
    tbody.innerHTML = '<tr><td colspan="7"><div class="empty-state"><div class="empty-title">No users found</div><div class="empty-sub">Adjust your search, role, status, or sort controls.</div></div></td></tr>'
    if (countEl) countEl.textContent = '0 users'
    const pagination = document.getElementById('userManagementPagination')
    if (pagination) pagination.innerHTML = ''
    return
  }

  const start = (currentPage - 1) * PER_PAGE
  const slice = filteredUsers.slice(start, start + PER_PAGE)
  const pages = Math.ceil(total / PER_PAGE)

  tbody.innerHTML = slice.map(user => {
    const status = normalizeStatus(user.status)
    const statusLabel = status.charAt(0).toUpperCase() + status.slice(1)
    const name = formatUserName(user.name) || 'Unnamed User'
    const username = usernameFor(user)
    const userId = userIdentifierFor(user)

    return `
      <tr>
        <td data-label="ID">${escapeHtml(userId)}</td>
        <td data-label="Full Name">
          <div class="ent-row">
            <div class="av ${avColor(name)}">${escapeHtml(initials(name))}</div>
            <div>
              <div class="ent-name">${escapeHtml(name)}</div>
            </div>
          </div>
        </td>
        <td data-label="Username"><code class="user-management-username">${escapeHtml(username)}</code></td>
        <td data-label="Email">${escapeHtml(user.email || '-')}</td>
        <td data-label="Role"><span class="pill ${rolePill(user.role)}">${escapeHtml(roleLabel(user.role))}</span></td>
        <td data-label="Status"><span class="pill ${status === 'active' ? 'pill-green' : 'pill-grey'}">${escapeHtml(statusLabel)}</span></td>
        <td data-label="Actions">
          <div class="user-management-row-actions">
            ${document.body.dataset.role === 'WEB_ADMIN' ? `
              <select class="filter-select" aria-label="Role for ${escapeHtml(name)}" data-user-role="${escapeHtml(user.id)}" ${user.id === window.currentUserId ? 'disabled' : ''}>
                ${ROLES.map(([role, label]) => `<option value="${role}" ${user.role === role ? 'selected' : ''}>${label}</option>`).join('')}
              </select>
              <button class="btn btn-secondary btn-sm" type="button" data-user-action="change-role" data-user-id="${escapeHtml(user.id)}" data-user-name="${escapeHtml(name)}" ${user.id === window.currentUserId ? 'disabled' : ''}>Save Role</button>
              <button class="btn btn-secondary btn-sm" type="button" onclick="openChangeUserPasswordModal('${escapeHtml(user.id)}')">Reset Password</button>
              <button class="btn btn-secondary btn-sm" type="button" data-archive-account="${escapeHtml(user.id)}" data-account-role="${escapeHtml(user.role)}" data-account-name="${escapeHtml(name)}" ${user.id === window.currentUserId ? 'disabled' : ''}>Archive</button>
            ` : ''}
            ${document.body.dataset.role === 'WEB_ADMIN' && user.id === window.currentUserId
              ? '<span class="ent-sub">Your role cannot be changed here.</span>'
              : ''}
          </div>
        </td>
      </tr>
    `
  }).join('')

  if (countEl) countEl.textContent = `Showing ${start + 1}-${Math.min(start + PER_PAGE, total)} of ${total} users`
  renderPages('userManagementPagination', currentPage, pages, page => {
    currentPage = page
    renderUsers()
  })
}

async function changeUserRole(userId, name) {
  if (document.body.dataset.role !== 'WEB_ADMIN') {
    return showToast('Not authorized', 'Only a Web Admin can change user roles.', 'error')
  }
  if (userId === window.currentUserId) {
    return showToast('Role not changed', 'You cannot change your own role.', 'warning')
  }
  const select = document.querySelector(`[data-user-role="${CSS.escape(userId)}"]`)
  const role = select?.value
  if (!ROLES.some(([supportedRole]) => supportedRole === role)) {
    return showToast('Role not changed', 'Select a supported role.', 'warning')
  }
  const currentUser = allUsers.find(user => user.id === userId)
  if (!currentUser || currentUser.role === role) return
  if (!window.confirm(`Change ${name}'s role from ${roleLabel(currentUser.role)} to ${roleLabel(role)}?`)) return

  try {
    const { error } = await supabase.functions.invoke('change-user-role', {
      body: { userId, role },
    })
    if (error) throw error
    showToast('Role updated', `${name}'s role is now ${roleLabel(role)}.`, 'success')
    await loadUserManagement()
  } catch (error) {
    showToast('Role not changed', await functionErrorMessage(error), 'error')
  }
}

export function openChangeUserPasswordModal(userId) {
  const user = allUsers.find(item => item.id === userId)
  if (!user) return showToast('User not found', 'Refresh the user list and try again.', 'warning')

  const name = formatUserName(user.name) || 'Unnamed User'
  document.getElementById('changePasswordUserId').value = user.id
  setText('changePasswordName', name)
  setText('changePasswordEmail', user.email || usernameFor(user))
  setText('changePasswordInitials', initials(name))
  document.getElementById('changePasswordNew').value = ''
  document.getElementById('changePasswordConfirm').value = ''
  updatePasswordRules()
  document.getElementById('changeUserPasswordModal')?.classList.remove('hidden')
  document.getElementById('changePasswordNew')?.focus()
}

function passwordValidation(password, confirm) {
  return {
    length: password.length >= 8,
    uppercase: /[A-Z]/.test(password),
    number: /\d/.test(password),
    match: password.length > 0 && password === confirm,
  }
}

function updatePasswordRules() {
  const password = val('changePasswordNew')
  const confirm = val('changePasswordConfirm')
  const checks = passwordValidation(password, confirm)

  document.querySelectorAll('#changePasswordRules [data-rule]').forEach(rule => {
    const passed = Boolean(checks[rule.dataset.rule])
    rule.classList.toggle('passed', passed)
  })

  return Object.values(checks).every(Boolean)
}

export async function submitChangeUserPassword() {
  const userId = val('changePasswordUserId')
  const password = val('changePasswordNew')
  const confirmPassword = val('changePasswordConfirm')
  const user = allUsers.find(item => item.id === userId)

  if (!user) return showToast('User not found', 'Refresh the user list and try again.', 'warning')
  if (!updatePasswordRules()) {
    return showToast('Invalid password', 'Use 8 characters, one uppercase letter, one number, and matching confirmation.', 'warning')
  }

  if (!window.confirm(`Change password for ${formatUserName(user.name) || user.email || 'this user'}?`)) return

  const saveBtn = document.getElementById('saveUserPasswordBtn')
  const originalText = saveBtn?.textContent || 'Save Password'
  if (saveBtn) {
    saveBtn.disabled = true
    saveBtn.textContent = 'Saving...'
  }

  try {
    const { error } = await supabase.functions.invoke('change-user-password', {
      body: { userId, password, confirmPassword },
    })

    if (error) throw error

    showToast('Password updated', `${formatUserName(user.name) || user.email}'s password was changed successfully.`, 'success')
    document.getElementById('changeUserPasswordModal')?.classList.add('hidden')
    document.getElementById('changeUserPasswordForm')?.reset()
  } catch (error) {
    showToast('Password update failed', await functionErrorMessage(error), 'error')
  } finally {
    if (saveBtn) {
      saveBtn.disabled = false
      saveBtn.textContent = originalText
    }
  }
}

async function functionErrorMessage(error) {
  if (error?.context?.json) {
    try {
      const body = await error.context.json()
      if (body?.error) return body.error
    } catch {
      // Fall through to the generic message below.
    }
  }

  return error?.message || 'Could not change the password.'
}

export function initUserManagementSection() {
  document.getElementById('printUserManagementBtn')?.addEventListener('click', printUserManagement)
  document.getElementById('userManagementSearch')?.addEventListener('input', applyUserManagementFilters)
  document.getElementById('userManagementRoleFilter')?.addEventListener('change', applyUserManagementFilters)
  document.getElementById('userManagementStatusFilter')?.addEventListener('change', applyUserManagementFilters)
  document.getElementById('userManagementSort')?.addEventListener('change', applyUserManagementFilters)
  document.getElementById('changePasswordNew')?.addEventListener('input', updatePasswordRules)
  document.getElementById('changePasswordConfirm')?.addEventListener('input', updatePasswordRules)
  document.getElementById('userManagementTableBody')?.addEventListener('click', event => {
    const button = event.target.closest('[data-user-action]')
    if (!button) return
    if (button.dataset.userAction === 'change-role') {
      changeUserRole(button.dataset.userId, button.dataset.userName)
    }
  })
  loadUserManagement()
}

function renderPages(id, cur, total, onChange) {
  const el = document.getElementById(id)
  if (!el || total <= 1) {
    if (el) el.innerHTML = ''
    return
  }

  const pages = []
  if (cur > 1) pages.push({ label: '&lt;', page: cur - 1 })

  for (let i = 1; i <= total; i += 1) {
    if (i === 1 || i === total || Math.abs(i - cur) <= 1) {
      pages.push({ label: i, page: i, active: i === cur })
    } else if (pages[pages.length - 1]?.label !== '...') {
      pages.push({ label: '...', page: null })
    }
  }

  if (cur < total) pages.push({ label: '&gt;', page: cur + 1 })

  el.innerHTML = pages.map(page => `
    <button class="page-btn ${page.active ? 'active' : ''}" data-page="${page.page || ''}" ${page.page === null ? 'disabled' : ''}>
      ${page.label}
    </button>
  `).join('')

  el.onclick = event => {
    const button = event.target.closest('.page-btn')
    if (!button) return
    const page = Number(button.dataset.page)
    if (!Number.isNaN(page) && page !== cur) onChange(page)
  }
}

window.openChangeUserPasswordModal = openChangeUserPasswordModal
window.submitChangeUserPassword = submitChangeUserPassword
