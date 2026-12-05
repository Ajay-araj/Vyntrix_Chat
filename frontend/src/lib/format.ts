const decimalFormat = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

const currencyFormats = new Map<string, Intl.NumberFormat>()

const shortDate = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  timeZone: 'Asia/Kolkata',
})

const shopCalendar = new Intl.DateTimeFormat('en-IN', {
  year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Asia/Kolkata',
})

export function shopDateKey(date = new Date()): string {
  const parts = Object.fromEntries(shopCalendar.formatToParts(date).map(({ type, value }) => [type, value]))
  return `${parts.year}-${parts.month}-${parts.day}`
}

const fullDate = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Kolkata',
})

export function formatPrice(value: string | number, currency?: string): string {
  const num = Number(value)
  if (!Number.isFinite(num)) return String(value)
  if (!currency) return decimalFormat.format(num)
  let formatter = currencyFormats.get(currency)
  if (!formatter) {
    formatter = new Intl.NumberFormat('en-IN', { style: 'currency', currency })
    currencyFormats.set(currency, formatter)
  }
  return formatter.format(num)
}

export function formatDate(value: string): string {
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? value : shortDate.format(d)
}

export function formatDateTime(value: string): string {
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? value : fullDate.format(d)
}

export function formatLabel(value: string): string {
  return value
    .toLowerCase()
    .replaceAll('_', ' ')
    .replace(/^\w/, (letter) => letter.toUpperCase())
}

export function formatLanguageName(value: string): string {
  return (
    {
      en: 'English',
      hi: 'Hindi',
      kn: 'Kannada',
      ta: 'Tamil',
      te: 'Telugu',
      mr: 'Marathi',
      mixed: 'Mixed language',
    }[value] ?? 'Language pending'
  )
}

export function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60)
  const secs = Math.floor(seconds % 60)
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

export function getInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0] ?? '')
    .join('')
    .toUpperCase() || 'VC'
}
