// Owner: B (Lara Doğan). Centralized route definitions (WBS-1.5).

/** Shared URL contract. Keep routes stable as feature teams replace placeholders. */
export const paths = {
  home: '/',
  catalogue: '/catalogue',
  search: '/search',
  track: '/tracks/:trackId',
  album: '/albums/:albumId',
  playlists: '/playlists',
  likedSongs: '/playlists/liked',
  playlist: '/playlists/:playlistId',
  rooms: '/rooms',
  friends: '/friends',
  room: '/rooms/:roomId',
  login: '/login',
  register: '/register',
  profile: '/profile',
  editProfile: '/profile/edit',
  settings: '/settings',
  followers: '/profile/followers',
  following: '/profile/following',
  userFollowers: '/users/:userId/followers',
  userFollowing: '/users/:userId/following',
  user: '/users/:userId',
  musician: '/musicians/:musicianId',
  musicianSongs: '/musicians/:musicianId/songs',
  reportMusician: '/musicians/:musicianId/report',
  stats: '/stats',
  dashboard: '/dashboard',
  studio: '/studio',
  studioUpload: '/studio/upload',
  studioEditSong: '/studio/songs/:songId/edit',
  adminReports: '/admin/reports',
} as const;

export const links = {
  track: (id: string) => `/tracks/${encodeURIComponent(id)}`,
  album: (id: string) => `/albums/${encodeURIComponent(id)}`,
  playlist: (id: string) => `/playlists/${encodeURIComponent(id)}`,
  room: (id: string) => `/rooms/${encodeURIComponent(id)}`,
  user: (id: string) => `/users/${encodeURIComponent(id)}`,
  musician: (id: string) => `/musicians/${encodeURIComponent(id)}`,
  userFollowers: (id: string) => `/users/${encodeURIComponent(id)}/followers`,
  userFollowing: (id: string) => `/users/${encodeURIComponent(id)}/following`,
  /** "All about <artist>": every published song of a musician. */
  musicianSongs: (id: string) => `/musicians/${encodeURIComponent(id)}/songs`,
  reportMusician: (id: string) => `/musicians/${encodeURIComponent(id)}/report`,
  search: (query: string) => `/search?q=${encodeURIComponent(query)}`,
  /** The catalogue's song list filtered by one genre. */
  genre: (name: string) => `/catalogue?${new URLSearchParams({ genre: name })}`,
  studioEditSong: (id: string) => `/studio/songs/${encodeURIComponent(id)}/edit`,
};
