import { MfeDefinition } from '../manifest/manifest';
import { ScenarioApp, appsForContextType } from './scenario';

const mfe = (id: string): MfeDefinition => ({
  id,
  display: { name: id, initials: id.slice(0, 2), color: '#000' },
  type: 'script',
  customElement: id,
});
const app = (id: string, contextTypes: string[]): ScenarioApp => ({ id, department: '', responsibility: '', contextTypes });

describe('appsForContextType', () => {
  const apps = [app('b', ['claim', 'case']), app('a', ['case']), app('missing', ['claim'])];
  const mfes = [mfe('a'), mfe('b'), mfe('c')];

  it('keeps only the apps for that context type, in scenario order, that the manifest knows', () => {
    expect(appsForContextType(apps, mfes, 'case').map((x) => x.mfe.id)).toEqual(['b', 'a']);
    expect(appsForContextType(apps, mfes, 'claim').map((x) => x.mfe.id)).toEqual(['b']);
  });

  it('returns nothing without a context type', () => {
    expect(appsForContextType(apps, mfes, undefined)).toEqual([]);
  });
});
