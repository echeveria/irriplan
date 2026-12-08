import { LANGUAGES, setLanguage, useLanguage, useT, type Language } from './i18n.ts'

// A list rather than a toggle, so a third language is one more line in it.
export function LanguagePicker() {
  const language = useLanguage()
  const t = useT()
  return (
    <select className="language" aria-label={t.language} title={t.language} value={language} onChange={event => setLanguage(event.target.value as Language)}>
      {(Object.keys(LANGUAGES) as Language[]).map(code => <option key={code} value={code}>{LANGUAGES[code].languageName}</option>)}
    </select>
  )
}
