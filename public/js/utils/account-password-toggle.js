export function initAccountPasswordToggles() {
  document.querySelectorAll('[data-account-password-toggle]').forEach(button => {
    if (button.dataset.passwordToggleInitialized) return
    const input = document.getElementById(button.dataset.accountPasswordToggle)
    if (!input) return

    button.dataset.passwordToggleInitialized = 'true'
    const setVisibility = visible => {
      input.type = visible ? 'text' : 'password'
      button.textContent = visible ? 'Hide' : 'Show'
      button.setAttribute('aria-label', `${visible ? 'Hide' : 'Show'} ${button.dataset.passwordDescription || 'password'}`)
      button.setAttribute('aria-pressed', String(visible))
    }

    button.addEventListener('click', () => setVisibility(input.type === 'password'))
    input.form?.addEventListener('reset', () => setVisibility(false))
  })
}
