export const hulls = ['sloop', 'brigantine', 'galleon']
export const cameras = ['chase', 'helm', 'broadside', 'overview']
export const sizes = [
  [390, 844],
  [320, 568],
  [844, 390],
] as const
export const scenarios = ['open-sea', 'upwind-tack', 'squall-waves', 'cove-lee', 'sandbar']
export const hours = [12, 22]
export const header =
  'hull,hour,width,height,scenario,camera,tick,delta8,delta24,delta48,largest24,boxWidth,boxHeight,repeatNoise'
export function parse(csv: string, series: 'main' | 'repeat' | 'control' = 'main') {
  const [names, ...lines] = csv.trim().split(/\r?\n/)
  if (names !== header) throw new Error('Unexpected study schema')
  const keys = new Set<string>()
  const rows = lines.map((line) => {
    const data = line.split(',')
    const [hull = '', , , , scenario = '', camera = ''] = data
    const [
      hour = 0,
      width = 0,
      height = 0,
      tick = 0,
      delta8 = 0,
      delta24 = 0,
      delta48 = 0,
      largest24 = 0,
      boxWidth = 0,
      boxHeight = 0,
      repeatNoise = 0,
    ] = [...data.slice(1, 4), ...data.slice(6)].map(Number)
    const key = [hull, hour, width, height, scenario, camera].join('/')
    if (
      data.length !== 14 ||
      keys.has(key) ||
      !hulls.includes(hull) ||
      (series !== 'main' && hull !== 'brigantine') ||
      (series === 'control' && hour !== 12) ||
      !hours.includes(hour) ||
      !sizes.some(([w, h]) => w === width && h === height) ||
      !scenarios.includes(scenario) ||
      !cameras.includes(camera) ||
      tick !== 1 ||
      [...data.slice(1, 4), ...data.slice(6)].some((v) => !/^(0|[1-9]\d*)$/.test(v)) ||
      repeatNoise + delta8 > width * height ||
      delta48 > delta24 ||
      delta24 > delta8 ||
      largest24 > delta24 ||
      (largest24 === 0) !== (delta24 === 0) ||
      boxWidth > width ||
      boxHeight > height ||
      largest24 > boxWidth * boxHeight ||
      Math.max(boxWidth, boxHeight) > largest24
    )
      throw new Error(`Invalid study observation ${line}`)
    keys.add(key)
    return {
      hull,
      hour,
      width,
      height,
      scenario,
      camera,
      delta8,
      delta24,
      delta48,
      largest24,
      boxWidth,
      boxHeight,
      repeatNoise,
    }
  })
  const perPage = sizes.length * scenarios.length * cameras.length
  const expected = { main: hulls.length * hours.length * perPage, repeat: 116, control: perPage }
  if (keys.size !== expected[series])
    throw new Error(`Incomplete study (${keys.size} observations)`)
  return rows
}
export type Observation = ReturnType<typeof parse>[number]
export function median(values: number[]) {
  if (!values.length) throw new Error('Empty sample')
  const xs = [...values].sort((a, b) => a - b)
  return (
    ((xs[Math.floor((xs.length - 1) / 2)] as number) + (xs[Math.floor(xs.length / 2)] as number)) /
    2
  )
}
