import {ui} from './coreMessages'
import { useState, type ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
export function Icon({
  i: I,
  title,
  click,
  active,
  disabled,
  children,
}: {
  i: LucideIcon
  title: string
  click: () => void
  active?: boolean
  disabled?: boolean
  children?: ReactNode
}) {
  return (
    <button
      type="button"
      title={ui(title)}
      aria-label={ui(title)}
      className={active ? 'on' : ''}
      onClick={click}
      disabled={disabled}
    >
      <I />
      {children}
    </button>
  )
}
export function Check({
  text,
  value,
  set,
}: {
  text: string
  value: boolean
  set: (v: boolean) => void
}) {
  return (
    <label className="row">
      {ui(text)}
      <input type="checkbox" checked={value} onChange={(e) => set(e.target.checked)} />
    </label>
  )
}
export function Field({
  label,
  n,
  min = 0,
  max = 100,
  step = 1,
  set,
  suffix = '',
  slider = false,
}: {
  label: string
  n: number
  min?: number
  max?: number
  step?: number
  set: (v: number) => void
  suffix?: string
  slider?: boolean
}) {
  const [temp, change] = useState<string>()
  return (
    <label className="field">
      <span>{ui(label)}</span>
      {slider && (
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={n}
          onChange={(e) => set(Number(e.target.value))}
        />
      )}
      <div>
        <input
          type="number"
          aria-label={ui(label)}
          value={temp ?? Number(n.toFixed(3))}
          min={min}
          max={max}
          step={step}
          onChange={(e) => {
            change(e.target.value)
            const v = e.target.valueAsNumber
            if (v >= min && v <= max) set(v)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
          }}
          onBlur={() => change(undefined)}
        />
        {ui(suffix)}
      </div>
    </label>
  )
}
export function Options<T extends string>({
  label,
  value,
  set,
  choices,
}: {
  label: string
  value: T
  set: (v: T) => void
  choices: Record<T, string>
}) {
  return (
    <label className="row">
      {ui(label)}
      <select aria-label={ui(label)} value={value} onChange={(e) => set(e.target.value as T)}>
        {Object.entries(choices).map(([v, t]) => (
          <option key={v} value={v}>
            {ui(String(t))}
          </option>
        ))}
      </select>
    </label>
  )
}
export function download(obj: unknown, name: string) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(obj)], { type: 'application/json' })),
    a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
