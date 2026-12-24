import type { ReactNode, SVGProps } from 'react';

export type IconName =
  | 'home'
  | 'search'
  | 'music'
  | 'rooms'
  | 'chart'
  | 'user'
  | 'menu'
  | 'close'
  | 'chevron-up'
  | 'chevron-down'
  | 'arrow'
  | 'headphones'
  | 'disc'
  | 'play'
  | 'pause'
  | 'skip-previous'
  | 'skip-next'
  | 'repeat'
  | 'shuffle'
  | 'repeat-one'
  | 'volume'
  | 'volume-off'
  | 'queue'
  | 'playlist-add'
  | 'bookmark'
  | 'refresh'
  | 'link'
  | 'edit'
  | 'trash'
  | 'globe'
  | 'plus'
  | 'upload'
  | 'leave'
  | 'settings'
  | 'library'
  | 'pulse'
  | 'friends'
  | 'reply';

const shapes: Record<IconName, ReactNode> = {
  home: <><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z" /></>,
  search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></>,
  music: <><path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" /></>,
  // Headphones around a listener: rooms are about listening together.
  rooms: <><path d="M3.5 12a8.5 8.5 0 0 1 17 0" /><rect x="2.5" y="11.5" width="3.5" height="6.5" rx="1.5" /><rect x="18" y="11.5" width="3.5" height="6.5" rx="1.5" /><circle cx="12" cy="11" r="2" /><path d="M8.8 19.5c.4-2 1.7-3.2 3.2-3.2s2.8 1.2 3.2 3.2" /></>,
  chart: <><path d="M4 20V11m6 9V5m6 15v-7m5 7H3" /></>,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 3-7 8-7s8 3 8 7" /></>,
  menu: <><path d="M4 7h16M4 12h16M4 17h16" /></>,
  close: <><path d="m5 5 14 14M19 5 5 19" /></>,
  'chevron-up': <path d="m5 15 7-7 7 7" />,
  'chevron-down': <path d="m5 9 7 7 7-7" />,
  arrow: <><path d="M5 12h14m-6-6 6 6-6 6" /></>,
  headphones: <><path d="M4 13v-2a8 8 0 0 1 16 0v2M4 13h3v7H5a2 2 0 0 1-2-2v-3a2 2 0 0 1 1-2Zm16 0h-3v7h2a2 2 0 0 0 2-2v-3a2 2 0 0 0-1-2Z" /></>,
  disc: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="2" /><path d="M6 6c1-1 3-2 5-2" /></>,
  play: <><path d="M8 5v14l11-7z" /></>,
  pause: <><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></>,
  'skip-previous': <><path d="M19 5v14L9 12z" /><path d="M5 5v14" /></>,
  'skip-next': <><path d="M5 5v14l10-7z" /><path d="M19 5v14" /></>,
  repeat: <><path d="m17 2 4 4-4 4" /><path d="M3 11V9a3 3 0 0 1 3-3h15" /><path d="m7 22-4-4 4-4" /><path d="M21 13v2a3 3 0 0 1-3 3H3" /></>,
  shuffle: <><path d="M2 18h1.4c1.3 0 2.5-.6 3.3-1.7l6.1-8.6A4 4 0 0 1 16.1 6H22" /><path d="m18 2 4 4-4 4" /><path d="M2 6h1.9c1.5 0 2.9.9 3.6 2.2" /><path d="M22 18h-5.9c-1.3 0-2.6-.7-3.3-1.8l-.5-.8" /><path d="m18 14 4 4-4 4" /></>,
  'repeat-one': <><path d="m17 2 4 4-4 4" /><path d="M3 11V9a3 3 0 0 1 3-3h15" /><path d="m7 22-4-4 4-4" /><path d="M21 13v2a3 3 0 0 1-3 3H3" /><path d="M11 10h1v4" /></>,
  volume: <><path d="M11 5 6 9H3v6h3l5 4z" /><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" /></>,
  'volume-off': <><path d="M11 5 6 9H3v6h3l5 4z" /><path d="m16 9 6 6m0-6-6 6" /></>,
  // Up next: a stack of songs, the front one about to play.
  queue: <><rect x="3" y="13" width="18" height="8" rx="2" /><path d="M5.5 9h13M8 5h8" /><path d="m10.5 15 3.5 2-3.5 2z" /></>,
  // Save to a playlist: a note with a plus.
  'playlist-add': <><path d="M8 18V6l8-2v4" /><circle cx="5.5" cy="18" r="2.5" /><path d="M18 13v8m-4-4h8" /></>,
  bookmark: <><path d="M6 3h12v18l-6-4-6 4z" /></>,
  refresh: <><path d="M20 11a8 8 0 0 0-14.6-4.5M4 4v4h4M4 13a8 8 0 0 0 14.6 4.5M20 20v-4h-4" /></>,
  link: <><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></>,
  edit: <><path d="M4 20h4L19 9l-4-4L4 16z" /><path d="m13.5 6.5 4 4" /></>,
  trash: <><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></>,
  upload: <><path d="M12 15V4m-5 5 5-5 5 5" /><path d="M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4" /></>,
  plus: <><path d="M12 5v14M5 12h14" /></>,
  leave: <><path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4" /><path d="M10 8l-4 4 4 4M6 12h10" /></>,
  settings: <><path d="M10.4 2.5h3.2l.5 2.6 1.6.7 2.2-1.5 2.3 2.3-1.5 2.2.7 1.6 2.6.5v3.2l-2.6.5-.7 1.6 1.5 2.2-2.3 2.3-2.2-1.5-1.6.7-.5 2.6h-3.2l-.5-2.6-1.6-.7-2.2 1.5-2.3-2.3 1.5-2.2-.7-1.6-2.6-.5v-3.2l2.6-.5.7-1.6-1.5-2.2 2.3-2.3 2.2 1.5 1.6-.7z" /><circle cx="12" cy="12" r="3" /></>,
  // Records on a shelf, one leaning.
  library: <><path d="M4 4v16M8 4v16M12 4v16" /><path d="m15.5 4.5 4.5 15" /></>,
  // Two people, one behind the other.
  friends: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6" /><path d="M15.5 4.7a3.5 3.5 0 0 1 0 6.6M17.5 14.4c2.3.8 4 2.9 4 5.6" /></>,
  // A heartbeat line: listening over time.
  reply: <><path d="M9 14 4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></>,
  pulse: <><path d="M2 12h4l2.5-7 4.5 14 3-9 1.5 2H22" /></>,
  globe: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9c-2.5-2.5-3.8-5.5-3.8-9S9.5 5.5 12 3Z" /></>,
};

export function Icon({ name, ...props }: SVGProps<SVGSVGElement> & { name: IconName }) {
  return (
    <svg
      aria-hidden="true"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      {shapes[name]}
    </svg>
  );
}
