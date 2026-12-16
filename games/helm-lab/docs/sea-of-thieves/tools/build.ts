import { join, resolve } from 'node:path'
import { buildAtlas } from '../../research/build.ts'
import { parse } from './study-data.ts'
import './check-collection.ts'

const source = resolve(import.meta.dir, '..')
const read = (path: string) => Bun.file(join(source, path)).text()
const results = parse(await read('data/pennants.csv'))
parse(await read('data/brigantine-repeat.csv'), 'repeat')
parse(await read('data/stowed-control.csv'), 'control')

await buildAtlas({
  source,
  title: 'Sea of Thieves',
  footer: 'SEA OF THIEVES',
  name: 'Helm-Lab-Sea-of-Thieves',
  destination: 'helm-lab-sea-of-thieves',
  csv: 'Helm-Lab-Sea-of-Thieves-Features.csv',
  bundle: 'Helm-Lab-Sea-of-Thieves.zip',
  downloads: { '#export-sources': 'Helm-Lab-Sea-of-Thieves-Sources.csv' },
  extras: {
    'Pennant-study.csv': 'data/pennants.csv',
    'Repeatability.csv': 'data/brigantine-repeat.csv',
    'Stowed-control.csv': 'data/stowed-control.csv',
  },
  features: 150,
  hints: 'Try “outfit”, “safer seas”, “survey”, “1h21m” or “recovery”.',
  group: (n) =>
    n < 2
      ? 'The sea'
      : n < 6
        ? 'Progression'
        : n < 8
          ? 'Cooperation and risk'
          : n < 11
            ? 'Exploration'
            : n < 13
              ? 'Encounters'
              : n < 15
                ? 'Experience'
                : n < 17
                  ? 'Observations'
                  : n < 20
                    ? 'Helm Lab'
                    : 'Reference',
  results,
})
