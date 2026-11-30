import { Injectable, OnDestroy, computed, inject, signal } from '@angular/core';
import {
  Message,
  PeerInfo,
  ReplyPayload,
  connect,
} from '@stavgian/mfe-communication';
import { Subject } from 'rxjs';
import { MfeLoaderService } from '../mfe-loader/mfe-loader.service';
import { PORTAL, PORTAL_ID, Participant, participantForMfe, unknownParticipant } from '../participants/participants';

export type FeedKind = 'event' | 'request' | 'reply' | 'joined' | 'left';

export interface FeedMessage {
  /** Envelope id from the library. */
  id: string;
  kind: FeedKind;
  type: string;
  /** One-line, human-readable description of the payload. */
  summary: string;
  sender: Participant;
  /** Set when the message was addressed to one app. */
  target?: Participant;
  /** Replies: whether the request succeeded, what it asked, and how long it took. */
  ok?: boolean;
  requestType?: string;
  latencyMs?: number;
  receivedAt: Date;
  envelope: Message;
}

const MAX_MESSAGES = 200;
const MAX_TOASTS = 3;
const TOAST_MS = 4500;

/** The portal's single connection to the shared message channel. */
@Injectable({ providedIn: 'root' })
export class MessageFeedService implements OnDestroy {
  /** The portal's connection, shared with the services that speak for the shell (e.g. the context). */
  readonly connection = connect({
    id: PORTAL_ID,
    name: 'Portal',
    version: '1.0.0',
  });
  private readonly loader = inject(MfeLoaderService);
  /** Who is who, as described by the manifest. Apps only talk after the manifest has loaded them. */
  private readonly participants = new Map<string, Participant>([[PORTAL_ID, PORTAL]]);
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
  /** Request id → when and what was asked, to label replies. */
  private readonly requests = new Map<string, { type: string; at: number }>();

  /** Everything the portal heard, oldest first (a log). */
  readonly messages = signal<FeedMessage[]>([]);
  readonly toasts = signal<FeedMessage[]>([]);
  /** How many app messages arrived so far (presence changes excluded). */
  readonly messageCount = signal(0);
  /** Every event, request and reply as it arrives. Unlike `latest`, none are skipped when several arrive at once. */
  readonly arrivals = new Subject<FeedMessage>();
  /** Newest event, request or reply (presence changes excluded). */
  readonly latest = signal<FeedMessage | undefined>(undefined);
  /** Apps currently connected, with what they told the channel about themselves. */
  readonly peers = signal<PeerInfo[]>([]);
  readonly connectedIds = computed<ReadonlySet<string>>(
    () => new Set(this.peers().map((p) => p.id))
  );
  /** Framework each app reports at runtime, e.g. "Angular 22.2.6". The shell is never told at build time. */
  readonly frameworks = computed(
    () => new Map(this.peers().map((p) => [p.id, p.meta?.['framework']]))
  );
  /** How each app turns itself into a web component, e.g. "Angular Elements". Also reported by the app. */
  readonly elements = computed(
    () => new Map(this.peers().map((p) => [p.id, p.meta?.['element']]))
  );
  /** Last ping round trip per app id, in ms, or 'timeout'. */
  readonly pings = signal<ReadonlyMap<string, number | 'timeout'>>(new Map());

  constructor() {
    // The portal watches all traffic, including messages addressed to one app.
    this.connection.subscribe('*', (message) => this.add(message), {
      observeAll: true,
    });
    this.connection.onPeersChange((peers) => this.peers.set(peers));
    this.loader
      .getManifest()
      .then((manifest) => manifest.mfes.forEach((mfe) => this.participants.set(mfe.id, participantForMfe(mfe))))
      .catch(() => undefined); // The page reports a failed manifest; senders then show as unknown.
  }

  /** Request/response health check: asks every connected app to answer. */
  async pingAll(): Promise<void> {
    const results = await Promise.all(
      this.connection
        .peers()
        .map(async (peer): Promise<[string, number | 'timeout']> => {
          try {
            return [peer.id, await this.connection.ping(peer.id, { timeout: 2000 })];
          } catch {
            return [peer.id, 'timeout'];
          }
        })
    );
    this.pings.set(new Map(results));
  }

  clear(): void {
    this.messages.set([]);
  }

  dismissToast(id: string): void {
    this.toasts.update((list) => list.filter((t) => t.id !== id));
  }

  ngOnDestroy(): void {
    this.connection.disconnect();
    this.timers.forEach(clearTimeout);
  }

  private participantOf(id: string | undefined): Participant {
    return (id && this.participants.get(id)) || unknownParticipant(id);
  }

  private add(envelope: Message): void {
    const kind = kindOf(envelope);
    if (!kind) return;

    const entry: FeedMessage = {
      id: envelope.id,
      kind,
      type: envelope.type,
      // Presence speaks for itself ("Checkout connected"); its payload is only shown in the details.
      summary:
        kind === 'joined' || kind === 'left' ? '' : summarize(envelope.payload),
      sender: this.participantOf(envelope.source),
      target: envelope.to ? this.participantOf(envelope.to) : undefined,
      receivedAt: new Date(),
      envelope,
    };

    if (kind === 'request') {
      this.requests.set(envelope.id, {
        type: envelope.type,
        at: performance.now(),
      });
      // Requests nobody answers are never removed by a reply: forget the oldest (Maps keep insertion order).
      if (this.requests.size > MAX_MESSAGES) this.requests.delete(this.requests.keys().next().value!);
    }
    if (kind === 'reply') {
      const reply = envelope.payload as ReplyPayload;
      const request = envelope.inReplyTo
        ? this.requests.get(envelope.inReplyTo)
        : undefined;
      this.requests.delete(envelope.inReplyTo ?? '');
      entry.ok = reply.ok;
      entry.summary = !reply.ok
        ? reply.error
        : request?.type === 'system:ping'
        ? ''
        : summarize(reply.value);
      entry.requestType = request?.type;
      entry.latencyMs = request
        ? Math.round(performance.now() - request.at)
        : undefined;
    }

    this.messages.update((list) => [...list, entry].slice(-MAX_MESSAGES));
    if (kind === 'joined' || kind === 'left') return;

    this.latest.set(entry);
    this.arrivals.next(entry);
    this.messageCount.update((n) => n + 1);
    // The shell's own announcements (the context) are not news to the person who just navigated.
    if (kind === 'event' && entry.sender.id !== PORTAL_ID) this.showToast(entry);
  }

  private showToast(entry: FeedMessage): void {
    this.toasts.update((list) => [entry, ...list].slice(0, MAX_TOASTS));
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      this.dismissToast(entry.id);
    }, TOAST_MS);
    this.timers.add(timer);
  }
}

/** Whether `appId` receives `message`: its target if it was addressed, otherwise everyone but the sender. */
export function isRecipient(
  message: FeedMessage | undefined,
  appId: string
): boolean {
  if (!message || message.sender.id === appId) return false;
  return message.target ? message.target.id === appId : true;
}

/** Which feed entry a message becomes. `system:present` replies only feed the peer list. */
function kindOf(message: Message): FeedKind | undefined {
  if (message.type === 'system:ready') return 'joined';
  if (message.type === 'system:left') return 'left';
  if (message.type === 'system:reply') return 'reply';
  if (message.expectsReply) return 'request';
  if (message.type.startsWith('system:')) return undefined;
  return 'event';
}

/** Short, readable payload text: `text` if there is one, otherwise compact JSON. */
function summarize(payload: unknown): string {
  if (payload === undefined || payload === null) return '';
  const text = (payload as { text?: unknown }).text;
  if (typeof text === 'string') return text;
  const json = JSON.stringify(payload);
  return json === '{}'
    ? ''
    : json.length > 120
    ? `${json.slice(0, 117)}…`
    : json;
}
