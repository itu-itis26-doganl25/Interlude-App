import type { ConnectionStatus, RoomConnection, RoomEvent } from '@/services/roomConnection';

export function createFakeRoomConnection() {
  const eventListeners = new Set<(event: RoomEvent) => void>();
  const statusListeners = new Set<(status: ConnectionStatus) => void>();

  const connection = {
    connect: jest.fn(),
    send: jest.fn(),
    disconnect: jest.fn(),
    onEvent: jest.fn((listener: (event: RoomEvent) => void) => {
      eventListeners.add(listener);
      return () => {
        eventListeners.delete(listener);
      };
    }),
    onStatus: jest.fn((listener: (status: ConnectionStatus) => void) => {
      statusListeners.add(listener);
      return () => {
        statusListeners.delete(listener);
      };
    }),
    emit: (event: RoomEvent) => eventListeners.forEach((listener) => listener(event)),
    emitStatus: (status: ConnectionStatus) =>
      statusListeners.forEach((listener) => listener(status)),
  };

  return connection satisfies RoomConnection & Record<string, unknown>;
}

export type FakeRoomConnection = ReturnType<typeof createFakeRoomConnection>;