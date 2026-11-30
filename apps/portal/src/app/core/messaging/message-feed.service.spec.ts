import { TestBed } from '@angular/core/testing';
import { connect } from '@stavgian/mfe-communication';
import { MfeLoaderService } from '../mfe-loader/mfe-loader.service';
import { MessageFeedService } from './message-feed.service';

describe('MessageFeedService', () => {
  it('forgets the oldest unanswered requests instead of keeping them all', () => {
    TestBed.configureTestingModule({
      providers: [{ provide: MfeLoaderService, useValue: { getManifest: () => Promise.resolve({ version: '1', mfes: [] }) } }],
    });
    const feed = TestBed.inject(MessageFeedService);
    const asker = connect({ id: 'asker' });

    for (let i = 0; i < 250; i++) asker.request('nobody:home', undefined, { timeout: 60_000 }).catch(() => undefined);

    expect((feed as unknown as { requests: Map<string, unknown> }).requests.size).toBe(200);
    asker.disconnect();
    feed.ngOnDestroy();
  });
});
