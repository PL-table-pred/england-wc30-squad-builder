const ADMIN_UNLOCK_KEY = 'england-wc30-admin-unlocked'
const ADMIN_SECRET_KEY = 'england-wc30-admin-secret'

export function isAdminMode(): boolean {
  if (typeof window === 'undefined') return false
  const params = new URLSearchParams(window.location.search)
  return params.get('admin') === '1' || hasAdminSecretSession()
}

// Keep the current tab usable even when browser storage is blocked.
let activeSecret: string | undefined

export function hasAdminSecretSession(): boolean {
  return Boolean(getStoredAdminSecret())
}

export function getStoredAdminSecret(): string {
  if (typeof window === 'undefined') return ''
  if (activeSecret !== undefined) return activeSecret
  try {
    return sessionStorage.getItem(ADMIN_UNLOCK_KEY) === '1'
      ? sessionStorage.getItem(ADMIN_SECRET_KEY) ?? ''
      : ''
  } catch {
    return ''
  }
}

export function saveAdminSecretSession(secret: string): void {
  if (typeof window === 'undefined') return
  activeSecret = secret
  try {
    sessionStorage.setItem(ADMIN_SECRET_KEY, secret)
    sessionStorage.setItem(ADMIN_UNLOCK_KEY, '1')
  } catch {
    // Unlock lasts until reload or logout.
  }
}

export function clearAdminSecretSession(): void {
  activeSecret = ''
  for (const key of [ADMIN_SECRET_KEY, ADMIN_UNLOCK_KEY]) {
    try {
      sessionStorage.removeItem(key)
    } catch {
      // The in-memory override still prevents reuse in this page.
    }
  }
}

/** Admin UI + RPCs: logged-in admin role OR valid secret session (?admin=1 flow). */
export function canUseAdminTools(isProfileAdmin: boolean): boolean {
  return isProfileAdmin || hasAdminSecretSession()
}

/** Secret passed to admin RPCs (profile admins omit the secret). */
export function resolveAdminSecret(typedSecret?: string): string | undefined {
  const trimmed = typedSecret?.trim()
  if (trimmed) return trimmed
  const stored = getStoredAdminSecret()
  return stored || undefined
}
