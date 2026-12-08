import {
  newMessagesTemplate,
  snippet,
  SNIPPET_MAX_LENGTH,
  type NewMessagesThread,
} from './new-messages.template';

const thread = (
  overrides: Partial<NewMessagesThread> = {},
): NewMessagesThread => ({
  senderName: 'Sam',
  petName: 'Biscuit',
  count: 1,
  latestBody: 'Is Biscuit still looking for a home?',
  url: 'https://petpod.test/chat/c1',
  ...overrides,
});

const render = (threads: NewMessagesThread[]) =>
  newMessagesTemplate({
    recipientName: 'Alex',
    threads,
    inboxUrl: 'https://petpod.test/chat',
    settingsUrl: 'https://petpod.test/settings/account',
  });

describe('newMessagesTemplate', () => {
  it('names the sender and pet for a single conversation', () => {
    expect(render([thread()]).subject).toBe(
      'Sam sent you a message about Biscuit',
    );
    expect(render([thread({ count: 3 })]).subject).toBe(
      'Sam sent you 3 messages about Biscuit',
    );
    expect(render([thread({ petName: null })]).subject).toBe(
      'Sam sent you a message on Pet Pod',
    );
  });

  it('summarises several conversations and links to the inbox', () => {
    const { subject, html } = render([
      thread(),
      thread({ senderName: 'Kim', url: 'https://petpod.test/chat/c2' }),
    ]);
    expect(subject).toBe('You have new messages in 2 conversations on Pet Pod');
    expect(html).toContain('href="https://petpod.test/chat"');
    expect(html).toContain('href="https://petpod.test/chat/c1"');
    expect(html).toContain('href="https://petpod.test/chat/c2"');
  });

  it('links a single conversation straight to the chat', () => {
    const { html } = render([thread()]);
    expect(html).toContain('href="https://petpod.test/chat/c1"');
    expect(html).not.toContain('href="https://petpod.test/chat"');
    expect(html).toContain('href="https://petpod.test/settings/account"');
  });

  it('escapes user-provided text', () => {
    const { html } = render([
      thread({
        senderName: '<b>Sam</b>',
        petName: 'Bis"cuit',
        latestBody: '<script>alert(1)</script> & <img src=x>',
      }),
    ]);
    for (const raw of ['<script', '<img', '<b>Sam']) {
      expect(html).not.toContain(raw);
    }
    expect(html).toContain('&lt;b&gt;Sam&lt;/b&gt;');
    expect(html).toContain('Bis&quot;cuit');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt; &amp;');
  });
});

describe('snippet', () => {
  it('flattens whitespace', () => {
    expect(snippet('  Hi!\n\n  Are you\tthere? ')).toBe('Hi! Are you there?');
  });

  it('cuts long messages at a word boundary', () => {
    const long = 'word '.repeat(100);
    const out = snippet(long);
    expect(out.length).toBeLessThanOrEqual(SNIPPET_MAX_LENGTH);
    expect(out).toMatch(/word…$/);
  });

  it('hard-cuts text without spaces', () => {
    const out = snippet('x'.repeat(500));
    expect(out).toHaveLength(SNIPPET_MAX_LENGTH);
    expect(out.endsWith('…')).toBe(true);
  });
});
