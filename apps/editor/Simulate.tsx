import {ui} from './coreMessages'
import {localeNames,useLocale,type Locale} from './locale'
import { useEffect, useState } from 'react'
import { Check, Field, Options } from './controls'
import { definitions, merge, defaultView, rgbToHex, hexToRgb, type Values } from '../../packages/properties'
import type { Studio } from './studio'

export function Simulate({ s }: { s: Studio }) {
  const locale = useLocale()
  const { p, renderer } = s
  const [values, change] = useState<Values>({}),
    [lang, set] = useState<Locale>()
  const props = definitions(p,lang??locale)
  useEffect(() => {
    const r = renderer.current!
    const temp = { ...p, effects: { ...p.effects } }
    const view=defaultView()
    merge(temp, values, () => {}, r.opacity,view)
    r.view(view)
    r.update(temp)
    return () => {
      r.opacity(1)
      r.view(defaultView())
      r.update(s.data.current)
    }
  }, [values, p])
  return (
    <details>
      <summary>{ui("속성 동작 테스트")}</summary>
      <p>{ui("편집기에서만 임시로 적용됩니다. 다른 탭으로 이동하면 초기화됩니다.")}</p>
      <Options label={ui("언어")} value={lang??locale} choices={localeNames} set={set} />
      {p.properties.map((key) => {
        const [label, , f] = props[key]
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
              choices={Object.fromEntries(f.options.map(o=>[o.value,o.label]))}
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
                value={rgbToHex(value)??'#ffffff'}
                onChange={(e) =>
                  update(
                    hexToRgb(e.target.value),
                  )
                }
              />
            </label>
          )
        return <p key={key}>{label} · Wallpaper Engine에서 확인</p>
      })}
      <button className="wide" onClick={() => change({})}>
        {ui("테스트 초기화")}
      </button>
    </details>
  )
}
