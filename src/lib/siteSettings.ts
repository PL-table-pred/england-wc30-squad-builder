import { getContactEmail as getEnvContactEmail } from './siteMeta'

/** Resolved contact email: database (admin) → env → default. */
export function resolveContactEmail(fromDatabase?: string | null): string {
  const trimmed = fromDatabase?.trim()
  if (trimmed) return trimmed
  return getEnvContactEmail()
}
