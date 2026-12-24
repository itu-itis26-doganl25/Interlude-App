import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { PlayerContext } from '../features/player/PlayerContext';
import { PlayerControls } from '../features/player/PlayerControls';
import { useRoomPlayback } from '../features/rooms/roomPlayback';
import { Icon } from './Icon';

const MOBILE_WIDTH = 620;

/** The mobile view expands the existing controls, not a second audio player. */
export function PlayerBar({ children }: { children?: ReactNode }) {
  const player = useContext(PlayerContext);
  const room = useRoomPlayback();
  const active = !children && Boolean(player && (player.track || room));
  const [mobile, setMobile] = useState(() => window.innerWidth <= MOBILE_WIDTH);
  const [requested, setRequested] = useState(false);
  const expanded = active && mobile && requested;
  const barRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const wasExpanded = useRef(false);

  useEffect(() => {
    const resize = () => {
      const narrow = window.innerWidth <= MOBILE_WIDTH;
      setMobile(narrow);
      if (!narrow) setRequested(false);
    };
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);

  useEffect(() => {
    if (!active) setRequested(false);
  }, [active]);

  useLayoutEffect(() => {
    if (expanded) closeRef.current?.focus({ preventScroll: true });
    else if (wasExpanded.current && mobile) {
      barRef.current?.querySelector<HTMLButtonElement>('.player-track-open')?.focus({ preventScroll: true });
    }
    wasExpanded.current = expanded;
  }, [expanded, mobile]);

  useEffect(() => {
    if (!expanded) return;
    // Keep the page behind the player out of the focus order, but leave the
    // queue and playlist dialogs (portalled to body) available and interactive.
    const background = Array.from(document.querySelectorAll<HTMLElement>(
      '.app-shell > .sidebar, .app-shell > .skip-link, .app-shell > .sidebar-backdrop, .workspace > .topbar, .workspace > .main-content',
    ));
    const previous = background.map((node) => node.inert);
    background.forEach((node) => { node.inert = true; });
    const oldOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      // Escape belongs to the foremost dialog, if one is open.
      if (document.querySelector('.player-queue-popup, .playlist-dialog-backdrop')) return;
      if (event.key === 'Escape') {
        setRequested(false);
      } else if (event.key === 'Tab') {
        const items = Array.from(barRef.current?.querySelectorAll<HTMLElement>(
          'button:not(:disabled), a[href], input:not(:disabled), [tabindex="0"]',
        ) ?? []).filter((node) => node.getClientRects().length > 0);
        const first = items[0];
        const last = items[items.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      background.forEach((node, i) => { node.inert = previous[i]; });
      document.body.style.overflow = oldOverflow;
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [expanded]);

  const open = mobile && active && !expanded ? () => setRequested(true) : undefined;

  return (
    <section
      ref={barRef}
      className={`player-bar${expanded ? ' player-bar-expanded' : ''}`}
      role={expanded ? 'dialog' : undefined}
      aria-modal={expanded || undefined}
      aria-label={expanded ? 'Full-screen music player' : 'Music player'}
      onClick={(event) => {
        const target = event.target;
        if (!(target instanceof Element) || !event.currentTarget.contains(target)) return;
        if (expanded && target.closest('a')) setRequested(false);
        else if (open && !target.closest('button, a, input, label, [role="button"]')) open();
      }}
    >
      {expanded && (
        <header className="player-expanded-header">
          <button ref={closeRef} type="button" className="round-button" aria-label="Minimize player"
            onClick={() => setRequested(false)}>
            <Icon name="chevron-down" />
          </button>
          <span>Now playing</span>
        </header>
      )}
      {children ?? (player ? <PlayerControls onExpand={open} /> : (
        <>
          <span className="player-art" aria-hidden="true"><Icon name="disc" /></span>
          <div className="player-message"><strong>Nothing playing yet</strong><span>Choose a track to start listening.</span></div>
          <span className="player-label">PLAYER · COMING WITH STREAMING</span>
        </>
      ))}
    </section>
  );
}
