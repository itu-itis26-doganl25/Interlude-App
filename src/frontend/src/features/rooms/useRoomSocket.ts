// Owner: B (Lara Doğan). Room WebSocket integration (WBS-9.4).

import { useCallback, useEffect, useRef, useState } from 'react';

export interface RoomSocketMessage {
  type: string;
  payload: Record<string, unknown>;
}

export type RoomSocketStatus =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'closed';

interface RoomSocketOptions {
  roomId: string;
  enabled: boolean;
  onMessage: (message: RoomSocketMessage) => void;
  onClose: (code: number) => void;
}

const HEARTBEAT_INTERVAL = 25_000;
const MAX_RECONNECT_DELAY = 10_000;
const TERMINAL_CLOSE_CODES = [4401, 4403, 4404];

export function getRoomSocketUrl(roomId: string): string {
  const protocol = window.location.protocol === 'https:'
    ? 'wss:'
    : 'ws:';

  return `${protocol}//${window.location.host}/ws/rooms/${encodeURIComponent(roomId)}/`;
}

export function useRoomSocket({
  roomId,
  enabled,
  onMessage,
  onClose,
}: RoomSocketOptions) {
  const socketRef = useRef<WebSocket | null>(null);
  const handlersRef = useRef({ onMessage, onClose });

  const [status, setStatus] =
    useState<RoomSocketStatus>('idle');

  useEffect(() => {
    handlersRef.current = { onMessage, onClose };
  }, [onMessage, onClose]);

  useEffect(() => {
    if (!enabled) {
      setStatus('idle');
      return;
    }

    let active = true;
    let attempts = 0;
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    let reconnect: ReturnType<typeof setTimeout> | undefined;

    function stopHeartbeat() {
      if (heartbeat !== undefined) {
        clearInterval(heartbeat);
        heartbeat = undefined;
      }
    }

    function connect() {
      if (!active) return;

      setStatus(attempts === 0 ? 'connecting' : 'reconnecting');

      const socket = new WebSocket(getRoomSocketUrl(roomId));
      socketRef.current = socket;

      socket.onopen = () => {
        if (!active || socketRef.current !== socket) return;

        attempts = 0;
        setStatus('connected');

        stopHeartbeat();

        heartbeat = setInterval(() => {
          if (socket.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify({
              type: 'ping',
              payload: {},
            }));
          }
        }, HEARTBEAT_INTERVAL);
      };

      socket.onmessage = (event) => {
        if (!active || socketRef.current !== socket) return;

        let message: unknown;

        try {
          message = JSON.parse(String(event.data));
        } catch {
          return;
        }

        if (
          message === null ||
          typeof message !== 'object' ||
          !('type' in message) ||
          typeof message.type !== 'string' ||
          !('payload' in message) ||
          message.payload === null ||
          typeof message.payload !== 'object' ||
          Array.isArray(message.payload)
        ) {
          return;
        }

        handlersRef.current.onMessage({
          type: message.type,
          payload: message.payload as Record<string, unknown>,
        });
      };

      socket.onclose = (event) => {
        if (!active || socketRef.current !== socket) return;

        stopHeartbeat();
        socketRef.current = null;

        if (TERMINAL_CLOSE_CODES.includes(event.code)) {
          setStatus('closed');
          handlersRef.current.onClose(event.code);
          return;
        }

        setStatus('reconnecting');

        const delay = Math.min(
          1000 * 2 ** Math.min(attempts, 4),
          MAX_RECONNECT_DELAY,
        );

        attempts += 1;
        reconnect = setTimeout(connect, delay);
      };
    }

    connect();

    return () => {
      active = false;
      stopHeartbeat();

      if (reconnect !== undefined) {
        clearTimeout(reconnect);
      }

      const socket = socketRef.current;
      socketRef.current = null;

      if (socket) {
        socket.onopen = null;
        socket.onmessage = null;
        socket.onclose = null;

        if (
          socket.readyState === WebSocket.OPEN ||
          socket.readyState === WebSocket.CONNECTING
        ) {
          socket.close();
        }
      }
    };
  }, [roomId, enabled]);

  const send = useCallback((
    type: string,
    payload: Record<string, unknown> = {},
  ): boolean => {
    const socket = socketRef.current;

    if (!socket || socket.readyState !== WebSocket.OPEN) {
      return false;
    }

    socket.send(JSON.stringify({ type, payload }));
    return true;
  }, []);

  return { status, send };
}
