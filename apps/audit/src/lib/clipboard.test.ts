import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { copyTextToClipboard } from './clipboard';

interface FakeTextarea {
  value: string;
  style: Record<string, string>;
  attributes: Record<string, string>;
  selectCount: number;
  removed: boolean;
  setAttribute(name: string, value: string): void;
  select(): void;
  remove(): void;
}

interface FakeDocument {
  createElement(tag: string): FakeTextarea;
  body: { appendChild(el: FakeTextarea): void };
  execCommand(command: string): boolean;
}

function createFakeTextarea(): FakeTextarea {
  return {
    value: '',
    style: {},
    attributes: {},
    selectCount: 0,
    removed: false,
    setAttribute(name, value) {
      this.attributes[name] = value;
    },
    select() {
      this.selectCount += 1;
    },
    remove() {
      this.removed = true;
    },
  };
}

function createFakeDocument(execCommand: (command: string) => boolean): FakeDocument {
  const appended: FakeTextarea[] = [];
  const textarea = createFakeTextarea();
  return {
    createElement(tag) {
      if (tag !== 'textarea') throw new Error(`unexpected element: ${tag}`);
      return textarea;
    },
    body: {
      appendChild(el) {
        appended.push(el);
      },
    },
    execCommand: vi.fn(execCommand),
  };
}

const originalNavigator = globalThis.navigator;
const originalDocument = (globalThis as { document?: unknown }).document;

function stubNavigator(value: unknown) {
  Object.defineProperty(globalThis, 'navigator', {
    value,
    configurable: true,
    writable: true,
  });
}

function stubDocument(value: unknown) {
  Object.defineProperty(globalThis, 'document', {
    value,
    configurable: true,
    writable: true,
  });
}

beforeEach(() => {
  vi.restoreAllMocks();
});

afterEach(() => {
  stubNavigator(originalNavigator);
  stubDocument(originalDocument);
});

describe('copyTextToClipboard', () => {
  it('writes through the Clipboard API when it is available', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    stubNavigator({ clipboard: { writeText } });
    const doc = createFakeDocument(() => true);
    stubDocument(doc);

    await expect(copyTextToClipboard('abc123')).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith('abc123');
    expect(doc.execCommand).not.toHaveBeenCalled();
  });

  it('falls back to textarea selection when the Clipboard API rejects', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('denied'));
    stubNavigator({ clipboard: { writeText } });
    const doc = createFakeDocument((command) => {
      expect(command).toBe('copy');
      return true;
    });
    stubDocument(doc);

    await expect(copyTextToClipboard('abc123')).resolves.toBe(true);
    expect(doc.execCommand).toHaveBeenCalledWith('copy');
  });

  it('falls back when the Clipboard API is missing entirely', async () => {
    stubNavigator({});
    const doc = createFakeDocument(() => true);
    stubDocument(doc);

    await expect(copyTextToClipboard('abc123')).resolves.toBe(true);
    expect(doc.execCommand).toHaveBeenCalledWith('copy');
  });

  it('selects and cleans up the fallback textarea', async () => {
    stubNavigator({});
    const appended: unknown[] = [];
    const textarea = createFakeTextarea();
    const doc: FakeDocument = {
      createElement: () => textarea,
      body: {
        appendChild(el) {
          appended.push(el);
        },
      },
      execCommand: () => true,
    };
    stubDocument(doc);

    await copyTextToClipboard('abc123');
    expect(textarea.value).toBe('abc123');
    expect(textarea.attributes.readonly).toBe('');
    expect(textarea.selectCount).toBe(1);
    expect(textarea.removed).toBe(true);
    expect(appended).toHaveLength(1);
  });

  it('returns false when the Clipboard API rejects and execCommand fails', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('denied'));
    stubNavigator({ clipboard: { writeText } });
    stubDocument(createFakeDocument(() => false));

    await expect(copyTextToClipboard('abc123')).resolves.toBe(false);
  });

  it('returns false when the fallback throws', async () => {
    stubNavigator({});
    stubDocument(
      createFakeDocument(() => {
        throw new Error('execCommand blocked');
      }),
    );

    await expect(copyTextToClipboard('abc123')).resolves.toBe(false);
  });

  it('returns false when neither the Clipboard API nor a document exists', async () => {
    stubNavigator({});
    stubDocument(undefined);

    await expect(copyTextToClipboard('abc123')).resolves.toBe(false);
  });
});