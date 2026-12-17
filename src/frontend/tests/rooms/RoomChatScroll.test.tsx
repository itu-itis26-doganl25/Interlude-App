// The chat follows new messages by scrolling its own list, never the page.

import {
  fireEvent,
  render as rtlRender,
  screen,
} from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import type { ChatMessage } from '../../src/features/rooms/api';
import { RoomChat } from '../../src/features/rooms/RoomChat';
import type { PendingChatMessage } from '../../src/features/rooms/RoomChat';

// People and songs are links now, so everything renders inside a router.
const render = (ui: ReactElement) => rtlRender(ui, { wrapper: MemoryRouter });

const author = { id: 9, username: 'mert' };

function message(id: number): ChatMessage {
  return {
    id,
    kind: 'text',
    author,
    recipient: null,
    text: `message ${id}`,
    song: null,
    request_status: null,
    created_at: new Date(Date.UTC(2026, 11, 17, 10, 0, id)).toISOString(),
  } as ChatMessage;
}

function chat(messages: ChatMessage[], pending: PendingChatMessage[] = []) {
  return (
    <RoomChat
      messages={messages}
      pending={pending}
      joinRequests={[]}
      userId="7"
      connected
      draft=""
      notice=""
      canLoadEarlier={false}
      loadingEarlier={false}
      canApprove
      deciding={false}
      onDraftChange={vi.fn()}
      onSend={vi.fn()}
      onLoadEarlier={vi.fn()}
      onDecide={vi.fn()}
    />
  );
}

/** Gives the jsdom log a size: 1000px of messages in a 200px box. */
function sized(log: HTMLElement) {
  Object.defineProperty(log, 'scrollHeight', { configurable: true, value: 1000 });
  Object.defineProperty(log, 'clientHeight', { configurable: true, value: 200 });
  return log;
}

function scrollTo(log: HTMLElement, top: number) {
  log.scrollTop = top;
  fireEvent.scroll(log);
}

afterEach(() => vi.restoreAllMocks());

describe('Chat scrolling', () => {
  it('scrolls the message list, not the page, when a message arrives', () => {
    const scrollIntoView = vi.fn();
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrollIntoView;
    onTestFinished(() => {
      Element.prototype.scrollIntoView = original;
    });
    const { rerender } = render(chat([message(1)]));
    const log = sized(screen.getByRole('log', { name: 'Room chat' }));

    rerender(chat([message(1), message(2)]));
    expect(log.scrollTop).toBe(1000);
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('leaves you where you are while you read older messages', () => {
    const { rerender } = render(chat([message(1)]));
    const log = sized(screen.getByRole('log', { name: 'Room chat' }));
    scrollTo(log, 800); // at the bottom
    scrollTo(log, 100); // then up, to read

    rerender(chat([message(1), message(2)]));
    expect(log.scrollTop).toBe(100);
  });

  it('keeps following while the smooth scroll is still on its way down', () => {
    const { rerender } = render(chat([message(1)]));
    const log = sized(screen.getByRole('log', { name: 'Room chat' }));
    // Positions reported part-way through the glide to the bottom.
    scrollTo(log, 300);
    scrollTo(log, 600);

    rerender(chat([message(1), message(2)]));
    expect(log.scrollTop).toBe(1000);
  });

  it('always shows your own message once you send it', () => {
    const { rerender } = render(chat([message(1)]));
    const log = sized(screen.getByRole('log', { name: 'Room chat' }));
    scrollTo(log, 800);
    scrollTo(log, 100);

    rerender(chat([message(1)], [{ clientId: 'c1', text: 'hi' }]));
    expect(log.scrollTop).toBe(1000);
  });
});

describe('Arriving messages', () => {
  it('slide in only when they arrive, not when the chat first fills', () => {
    const { rerender } = render(chat([message(1), message(2)]));
    expect(screen.getByText('message 1').closest('li')).not.toHaveClass('room-chat-new');

    rerender(chat([message(1), message(2), message(3)]));
    expect(screen.getByText('message 3').closest('li')).toHaveClass('room-chat-new');
    expect(screen.getByText('message 2').closest('li')).not.toHaveClass('room-chat-new');
  });

  it('do not animate older messages loaded from history', () => {
    const { rerender } = render(chat([message(5)]));
    rerender(chat([message(1), message(5)]));
    expect(screen.getByText('message 1').closest('li')).not.toHaveClass('room-chat-new');
  });

  it('animate your own message once, while it is being sent', () => {
    const { rerender } = render(chat([message(1)]));
    rerender(chat([message(1)], [{ clientId: 'c1', text: 'hi there' }]));
    expect(screen.getByText('hi there').closest('li')).toHaveClass('room-chat-new');

    const mine = { ...message(2), author: { id: 7, username: 'listener' }, text: 'hi there' };
    rerender(chat([message(1), mine]));
    expect(screen.getByText('hi there').closest('li')).not.toHaveClass('room-chat-new');
  });
});

describe('Go to the latest message', () => {
  it('appears only after you scroll up', () => {
    render(chat([message(1), message(2)]));
    const log = sized(screen.getByRole('log', { name: 'Room chat' }));
    expect(screen.queryByRole('button', { name: /latest/ })).not.toBeInTheDocument();

    scrollTo(log, 800);
    scrollTo(log, 100);
    expect(screen.getByRole('button', { name: 'Go to the latest message' })).toBeInTheDocument();

    scrollTo(log, 790); // back at the bottom yourself
    expect(screen.queryByRole('button', { name: /latest/ })).not.toBeInTheDocument();
  });

  it('counts messages that arrive while you are up, and takes you down', () => {
    const { rerender } = render(chat([message(1)]));
    const log = sized(screen.getByRole('log', { name: 'Room chat' }));
    scrollTo(log, 800);
    scrollTo(log, 100);

    rerender(chat([message(1), message(2)]));
    rerender(chat([message(1), message(2), message(3)]));
    const jump = screen.getByRole('button', { name: '2 new messages, go to the latest' });
    expect(jump).toHaveTextContent('2 new messages');
    expect(log.scrollTop).toBe(100);

    fireEvent.click(jump);
    expect(log.scrollTop).toBe(1000);
    expect(screen.queryByRole('button', { name: /latest/ })).not.toBeInTheDocument();
  });
});

describe('Links in the chat', () => {
  it("link the author's name and a requested song", () => {
    const request = {
      ...message(2),
      kind: 'request',
      text: '',
      song: { id: 4, title: 'Midnight' },
      request_status: 'pending',
    } as ChatMessage;
    render(chat([message(1), request]));

    expect(screen.getAllByRole('link', { name: 'mert' })[0]).toHaveAttribute('href', '/users/9');
    expect(screen.getByRole('link', { name: 'Midnight' })).toHaveAttribute('href', '/tracks/4');
  });
});
