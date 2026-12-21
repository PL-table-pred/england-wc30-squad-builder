import { EXAMPLE_COUNTRIES, isExampleCountry } from '../lib/exampleTypes'

export function CountryLabel({ code }: { code: string | null | undefined }) {
  if (!isExampleCountry(code)) return <span>Country not set</span>
  return <span className="inline-flex items-center gap-1.5">
    <img src={'/flags/' + code.toLowerCase() + '.svg'} alt="" aria-hidden="true" width={24} height={18}
      className="h-[18px] w-6 rounded-sm object-cover ring-1 ring-black/10" loading="lazy" />
    <span>{EXAMPLE_COUNTRIES[code]}</span>
  </span>
}
