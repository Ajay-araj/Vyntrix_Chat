import { useId, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, Globe2 } from 'lucide-react'

export const CHAT_LANGUAGES = [
  { code: 'en-IN', label: 'English' },
  { code: 'kn-IN', label: 'Kannada (ಕನ್ನಡ)' },
  { code: 'hi-IN', label: 'Hindi (हिन्दी)' },
  { code: 'ta-IN', label: 'Tamil (தமிழ்)' },
  { code: 'te-IN', label: 'Telugu (తెలుగు)' },
  { code: 'mr-IN', label: 'Marathi (मराठी)' },
  { code: 'ml-IN', label: 'Malayalam (മലയാളം)' },
]

const LABEL = 'Select voice and chat language'
const VIEWPORT_MARGIN = 8

export function ChatLanguageSelect({ value, onChange }: { value: string; onChange: (code: string) => void }) {
  const listId = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const selectedIndex = Math.max(0, CHAT_LANGUAGES.findIndex((language) => language.code === value))
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(selectedIndex)
  const [position, setPosition] = useState<CSSProperties>()

  useLayoutEffect(() => {
    if (!open) return

    function positionList() {
      if (!trigger.current || !list.current) return
      const anchor = trigger.current.getBoundingClientRect()
      const above = anchor.top - VIEWPORT_MARGIN
      const below = window.innerHeight - anchor.bottom - VIEWPORT_MARGIN
      const fullHeight = list.current.scrollHeight + 2
      const opensAbove = above >= fullHeight || above >= below
      const width = Math.min(anchor.width, window.innerWidth - VIEWPORT_MARGIN * 2)
      setPosition({
        left: Math.max(VIEWPORT_MARGIN, Math.min(anchor.left, window.innerWidth - width - VIEWPORT_MARGIN)),
        width,
        maxHeight: Math.max(0, opensAbove ? above : below),
        ...(opensAbove ? { bottom: window.innerHeight - anchor.top } : { top: anchor.bottom }),
      })
    }

    function closeOutside(event: PointerEvent) {
      if (event.target instanceof Node && !trigger.current?.contains(event.target) && !list.current?.contains(event.target)) {
        setOpen(false)
      }
    }

    positionList()
    window.addEventListener('resize', positionList)
    window.addEventListener('scroll', positionList, true)
    document.addEventListener('pointerdown', closeOutside)
    return () => {
      window.removeEventListener('resize', positionList)
      window.removeEventListener('scroll', positionList, true)
      document.removeEventListener('pointerdown', closeOutside)
    }
  }, [open])

  useLayoutEffect(() => {
    if (open) list.current?.children[activeIndex]?.scrollIntoView({ block: 'nearest' })
  }, [open, activeIndex, position?.maxHeight])

  function choose(index: number) {
    const next = CHAT_LANGUAGES[index].code
    setOpen(false)
    if (next !== value) onChange(next)
  }

  function handleKeys(event: KeyboardEvent<HTMLButtonElement>) {
    const last = CHAT_LANGUAGES.length - 1
    const current = open ? activeIndex : selectedIndex
    let next: number

    switch (event.key) {
      case 'Escape':
        if (open) {
          event.preventDefault()
          setOpen(false)
        }
        return
      case 'Enter':
      case ' ':
        if (open) {
          event.preventDefault()
          choose(current)
        }
        return
      case 'ArrowDown':
        next = open ? Math.min(current + 1, last) : current
        break
      case 'ArrowUp':
        next = open ? Math.max(current - 1, 0) : current
        break
      case 'Home':
      case 'PageUp':
        next = 0
        break
      case 'End':
      case 'PageDown':
        next = last
        break
      default: {
        if (event.ctrlKey || event.metaKey || event.altKey || !/^[a-z]$/i.test(event.key)) return
        const letter = event.key.toLowerCase()
        const offset = CHAT_LANGUAGES.findIndex((_, index) =>
          CHAT_LANGUAGES[(current + index + 1) % CHAT_LANGUAGES.length].label.toLowerCase().startsWith(letter),
        )
        if (offset < 0) return
        next = (current + offset + 1) % CHAT_LANGUAGES.length
      }
    }

    event.preventDefault()
    setActiveIndex(next)
    setOpen(true)
  }

  return (
    <div className="inline-flex min-w-0 items-center gap-1.5 rounded-xl border border-[#202020] bg-black px-2.5 py-1">
      <Globe2 aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-[#F2F2ED]" />
      <button
        ref={trigger}
        type="button"
        role="combobox"
        aria-label={LABEL}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? `${listId}-${activeIndex}` : undefined}
        onClick={() => {
          setActiveIndex(selectedIndex)
          setOpen(!open)
        }}
        onKeyDown={handleKeys}
        onBlur={() => setOpen(false)}
        className="flex min-h-9 w-56 max-w-[calc(100vw-7rem)] items-center justify-between gap-2 rounded-xl border border-[#202020] px-3 text-left text-sm text-[#F2F2ED] focus-visible:outline focus-visible:outline-[#898989]"
      >
        <span className="truncate">{CHAT_LANGUAGES[selectedIndex].label}</span>
        <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0" />
      </button>
      {open && createPortal(
        <ul
          id={listId}
          ref={list}
          role="listbox"
          aria-label={LABEL}
          style={position ?? { visibility: 'hidden' }}
          onMouseDown={(event) => event.preventDefault()}
          className="fixed z-[80] overflow-y-auto border border-[#767676] bg-black font-[Arial,sans-serif] text-base text-white"
        >
          {CHAT_LANGUAGES.map((language, index) => (
            <li
              id={`${listId}-${index}`}
              key={language.code}
              role="option"
              aria-selected={index === selectedIndex}
              onMouseMove={() => setActiveIndex(index)}
              onClick={() => choose(index)}
              className={`min-h-[31px] cursor-pointer px-[22px] py-1 leading-[23px] ${index === activeIndex ? 'bg-[#99c8ff] text-[#080808]' : ''}`}
            >
              {language.label}
            </li>
          ))}
        </ul>,
        document.body,
      )}
    </div>
  )
}
