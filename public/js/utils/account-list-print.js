import { supabase } from '../services/supabaseClient.js'

const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}))

async function loadPrintBranding() {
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

function printPreparedDocument() {
  document.body.dataset.printDocument = 'account-list'
  window.addEventListener('afterprint', () => {
    if (document.body.dataset.printDocument === 'account-list') delete document.body.dataset.printDocument
  }, { once: true })
  try {
    window.print()
  } catch (error) {
    if (document.body.dataset.printDocument === 'account-list') delete document.body.dataset.printDocument
    throw error
  }
}

export async function printAccountList({ title, columns, rows, filters }) {
  const branding = await loadPrintBranding()
  const printRoot = document.getElementById('accountListPrintRoot') || document.createElement('main')
  printRoot.id = 'accountListPrintRoot'
  printRoot.className = 'account-list-print-root'
  if (!printRoot.isConnected) document.body.appendChild(printRoot)

  printRoot.innerHTML = `
    <header class="account-list-print-header">
      <img class="account-list-print-logo" src="${escapeHtml(branding.logo)}" alt="School logo">
      <div class="account-list-print-school"><h1>${escapeHtml(branding.name)}</h1><p>${escapeHtml(branding.address || 'School address not configured')}</p></div>
    </header>
    <section class="account-list-print-heading">
      <h2>${escapeHtml(title)}</h2>
      <div class="account-list-print-details">
        ${filters.map(filter => `<p>${escapeHtml(filter)}</p>`).join('')}
        <p><strong>Total records:</strong> ${rows.length}</p>
        <p><strong>Date generated:</strong> ${escapeHtml(new Date().toLocaleString())}</p>
      </div>
    </section>
    <div class="account-list-print-content">
      <table>
        <thead><tr>${columns.map(column => `<th>${escapeHtml(column)}</th>`).join('')}</tr></thead>
        <tbody>${rows.length
          ? rows.map(row => `<tr>${row.map(value => `<td>${escapeHtml(value === '' || value === null || value === undefined ? '—' : value)}</td>`).join('')}</tr>`).join('')
          : `<tr><td colspan="${columns.length}">No records match the selected filters.</td></tr>`}</tbody>
      </table>
    </div>
    <footer class="account-list-print-footer">
      <span>${escapeHtml(branding.name)} · Official Report</span>
      <span>Page <span class="account-list-print-page"></span></span>
    </footer>`

  printPreparedDocument()
}

export async function printAccountDetails({ title, details, content }) {
  if (!content) throw new Error('The student profile is not available.')
  const branding = await loadPrintBranding()
  const printRoot = document.getElementById('accountListPrintRoot') || document.createElement('main')
  printRoot.id = 'accountListPrintRoot'
  printRoot.className = 'account-list-print-root'
  if (!printRoot.isConnected) document.body.appendChild(printRoot)

  printRoot.innerHTML = `
    <header class="account-list-print-header">
      <img class="account-list-print-logo" src="${escapeHtml(branding.logo)}" alt="School logo">
      <div class="account-list-print-school"><h1>${escapeHtml(branding.name)}</h1><p>${escapeHtml(branding.address || 'School address not configured')}</p></div>
    </header>
    <section class="account-list-print-heading">
      <h2>${escapeHtml(title)}</h2>
      <div class="account-list-print-details">
        ${details.map(detail => `<p><strong>${escapeHtml(detail.label)}:</strong> ${escapeHtml(detail.value || '—')}</p>`).join('')}
        <p><strong>Date generated:</strong> ${escapeHtml(new Date().toLocaleString())}</p>
      </div>
    </section>
    <div class="account-list-print-content account-detail-print-content"></div>
    <footer class="account-list-print-footer">
      <span>${escapeHtml(branding.name)} · Official Report</span>
      <span>Page <span class="account-list-print-page"></span></span>
    </footer>`
  printRoot.querySelector('.account-detail-print-content').append(content.cloneNode(true))
  printPreparedDocument()
}
