import type { Project, Effects } from './schema'
export function definitions(p: Project) {
  const f = p.effects
  return {
    wd_clock: ['시계 표시', 'Show clock', { type: 'bool', value: f.clock }],
    wd_caption: ['문구', 'Caption', { type: 'textinput', value: f.caption }],
    wd_color: [
      '효과 색상',
      'Effect color',
      {
        type: 'color',
        value: f.tint
          .slice(1)
          .match(/../g)!
          .map((n) => parseInt(n, 16) / 255)
          .join(' '),
      },
    ],
    wd_weather: [
      '파티클',
      'Particles',
      {
        type: 'combo',
        value: f.weather,
        options: ['off', 'stars', 'rain', 'snow'].map((value) => ({ label: value, value })),
      },
    ],
    wd_amount: [
      '파티클 개수',
      'Particle count',
      { type: 'slider', value: f.count, min: 1, max: 600, fraction: false },
    ],
    wd_speed: [
      '속도',
      'Speed',
      { type: 'slider', value: f.speed, min: 0.1, max: 4, fraction: true, precision: 2, step: 0.1 },
    ],
    wd_opacity: [
      '맨 앞 레이어 불투명도',
      'Front layer opacity',
      { type: 'slider', value: 100, min: 0, max: 100, fraction: false },
    ],
    wd_folder: [
      '배경 폴더',
      'Background directory',
      { type: 'directory', mode: 'ondemand', fileType: 'image', value: '' },
    ],
    wd_background: ['배경 이미지', 'Background image', { type: 'file', fileType: 'image', value: '' }],
  } as const
}
export function propertyGuide(p: Project) {
  const lang: Record<string, Record<string, string>> = { 'ko-kr': {}, 'en-us': {} }
  const properties = Object.fromEntries(
    p.properties.map((key, i) => {
      const [ko, en, fields] = definitions(p)[key],
        text = 'user_' + key
      lang['ko-kr'][text] = ko
      lang['en-us'][text] = en
      return [
        key,
        {
          ...fields,
          order: i + 100,
          text,
          ...((key === 'wd_amount' || key === 'wd_speed') && p.properties.includes('wd_weather')
            ? { condition: "wd_weather.value != 'off'" }
            : {}),
        },
      ]
    }),
  )
  return { properties, localization: lang }
}
export type Values = Record<string, { value: unknown }>
export function merge(
  p: Project,
  props: Values,
  setImage: (url: string) => void,
  setOpacity?: (opacity: number) => void,
) {
  const f: Effects = p.effects
  for (const key of p.properties) {
    const value = props[key]?.value
    if (key === 'wd_opacity' && typeof value === 'number' && Number.isFinite(value))
      setOpacity?.(Math.max(0, Math.min(1, value / 100)))
    if (key === 'wd_clock' && typeof value === 'boolean') f.clock = value
    if (key === 'wd_caption' && typeof value === 'string') f.caption = value.slice(0, 80)
    if (key === 'wd_amount' && typeof value === 'number' && Number.isFinite(value))
      f.count = Math.max(1, Math.min(600, Math.round(value)))
    if (key === 'wd_speed' && typeof value === 'number' && Number.isFinite(value))
      f.speed = Math.max(0.1, Math.min(4, value))
    if (
      key === 'wd_weather' &&
      (value === 'off' || value === 'rain' || value === 'snow' || value === 'stars')
    )
      f.weather = value
    if (key === 'wd_color' && typeof value === 'string') {
      const rgb = value.trim().split(/\s+/).map(Number)
      if (rgb.length === 3 && rgb.every((n) => n >= 0 && n <= 1))
        f.tint =
          '#' +
          rgb
            .map((n) =>
              Math.ceil(255 * n)
                .toString(16)
                .padStart(2, '0'),
            )
            .join('')
    }
    if (key === 'wd_background' && typeof value === 'string')
      setImage(/^[a-z]%3a\//i.test(value) ? 'file:///' + value : '')
  }
}
