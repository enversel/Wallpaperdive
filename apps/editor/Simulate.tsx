import { useEffect, useState } from 'react'
import { Check, Field, Options } from './controls'
import { definitions, merge, type Values } from '../../packages/properties'
import type { Studio } from './studio'

export function Simulate({ s }: { s: Studio }) {
  const { p, renderer } = s
  const [values, change] = useState<Values>({}),
    [lang, set] = useState<'ko-kr' | 'en-us'>('ko-kr')
  const props = definitions(p)
  useEffect(() => {
    const r = renderer.current!
    const temp = { ...p, effects: { ...p.effects } }
    merge(temp, values, () => {}, r.opacity)
    r.update(temp)
    return () => {
      r.opacity(1)
      r.update(s.data.current)
    }
  }, [values, p])
  return (
    <details>
      <summary>속성 동작 테스트</summary>
      <p>편집기에서만 임시로 적용됩니다. 다른 탭으로 이동하면 초기화됩니다.</p>
      <Options label="언어" value={lang} choices={{ 'ko-kr': '한국어', 'en-us': 'English' }} set={set} />
      {p.properties.map((key) => {
        const [ko, en, f] = props[key],
          label = lang === 'ko-kr' ? ko : en
        const value = values[key]?.value ?? f.value
        const update = (v: unknown) => change({ ...values, [key]: { value: v } })
        if (f.type === 'bool') return <Check key={key} text={label} value={!!value} set={update} />
        if (f.type === 'slider')
          return (
            <Field
              key={key}
              label={label}
              min={f.min}
              max={f.max}
              n={Number(value)}
              set={update}
              slider
              step={f.fraction ? 0.1 : 1}
            />
          )
        if (f.type === 'combo')
          return (
            <Options
              key={key}
              label={label}
              choices={{ off: 'Off', rain: 'Rain', snow: 'Snow', stars: 'Stars' }}
              value={String(value)}
              set={update}
            />
          )
        if (f.type === 'textinput')
          return (
            <label key={key}>
              {label}
              <input value={String(value)} onChange={(e) => update(e.target.value)} />
            </label>
          )
        if (f.type === 'color')
          return (
            <label className="row" key={key}>
              {label}
              <input
                type="color"
                defaultValue={p.effects.tint}
                onChange={(e) =>
                  update(
                    e.target.value
                      .slice(1)
                      .match(/../g)!
                      .map((v) => parseInt(v, 16) / 255)
                      .join(' '),
                  )
                }
              />
            </label>
          )
        return <p key={key}>{label} · Wallpaper Engine에서 확인</p>
      })}
      <button className="wide" onClick={() => change({})}>
        테스트 초기화
      </button>
    </details>
  )
}
