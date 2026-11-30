import { MfeDefinition } from '../manifest/manifest';
import { MfeLoaderService } from './mfe-loader.service';

const definition: MfeDefinition = {
  id: 'remote',
  display: { name: 'Remote', initials: 'R', color: '#000' },
  type: 'module-federation',
  customElement: 'test-remote-el',
  remoteEntry: 'https://example.test/remoteEntry.js',
  remoteName: 'testRemote',
  exposedModule: './bootstrap',
};

/** A loader whose remote container runs `bootstrap`; script tags are skipped. */
function loaderWith(bootstrap: () => Promise<void>): MfeLoaderService {
  (window as any).testRemote = { get: async () => () => ({ default: bootstrap }) };
  const loader = new MfeLoaderService();
  jest.spyOn(loader as any, 'loadScript').mockResolvedValue(undefined);
  return loader;
}

describe('MfeLoaderService module federation bootstrap', () => {
  afterEach(() => {
    delete (window as any).testRemote;
    jest.useRealTimers();
  });

  it('reports the bootstrap error right away', async () => {
    const loader = loaderWith(() => Promise.reject(new Error('createApplication failed')));
    await expect(loader.loadMfe(definition)).rejects.toThrow('createApplication failed');
  });

  it('still times out when the bootstrap never settles', async () => {
    jest.useFakeTimers();
    const loader = loaderWith(() => new Promise<void>(() => undefined));
    const loading = loader.loadMfe(definition);
    const result = expect(loading).rejects.toThrow('Custom element test-remote-el not defined in time');
    await jest.advanceTimersByTimeAsync(8000);
    await result;
  });
});
