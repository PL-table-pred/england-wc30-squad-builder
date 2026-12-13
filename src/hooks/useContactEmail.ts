import { useSiteFeatures } from '../contexts/SiteFeaturesContext'
import { resolveContactEmail } from '../lib/siteSettings'

export function useContactEmail(): string {
  return resolveContactEmail(useSiteFeatures().settings.contact_email)
}
