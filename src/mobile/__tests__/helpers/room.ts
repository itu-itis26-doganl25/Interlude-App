import { useRoom } from '@/hooks/use-room';
import { makeRoomState } from './roomFixtures';

/** For test files that do `jest.mock('@/hooks/use-room')`. The user is listener `u1`. */
export function mockUseRoom(overrides: Record<string, unknown> = {}) {
  const state = makeRoomState();
  const value = {
    status: 'live',
    errorCode: null,
    commandError: null,
    historyError: false,
    room: state.room,
    features: { whisper: true, moderation: true, position: true },
    members: state.members,
    queue: [],
    playback: state.playback,
    positionMs: 30_000,
    messages: [],
    joinRequests: [],
    isHost: false,
    sendChat: jest.fn(() => true),
    whisper: jest.fn(() => true),
    requestSong: jest.fn(),
    resolveRequest: jest.fn(),
    addSong: jest.fn(),
    playPause: jest.fn(),
    skip: jest.fn(),
    kick: jest.fn(),
    ban: jest.fn(),
    resolveJoin: jest.fn(),
    getInviteLink: jest.fn().mockResolvedValue(null),
    clearCommandError: jest.fn(),
    leave: jest.fn(),
    retry: jest.fn(),
    ...overrides,
  };
  (useRoom as jest.Mock).mockReturnValue(value);
  return value;
}
