import { useCallback, useEffect, useRef, useState } from 'react';
import { roomService, type CreateRoomInput } from '@/services';
import type { Room } from '@/types/models';

/** 'silent' is a background reload: no spinner, and a failure is ignored. */
type LoadMode = 'initial' | 'refresh' | 'silent';

export function useRooms() {
  const [rooms, setRooms] = useState<Room[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestRef = useRef(0);
  /** Newest request whose rooms are on screen; older answers are dropped. */
  const appliedRef = useRef(0);

  const load = useCallback(async (mode: LoadMode) => {
    const request = ++requestRef.current;
    if (mode === 'initial') setLoading(true);
    if (mode === 'refresh') setRefreshing(true);
    try {
      const result = await roomService.listRooms();
      if (request > appliedRef.current) {
        appliedRef.current = request;
        setRooms(result);
        setError(null);
      }
    } catch {
      if (mode !== 'silent' && request > appliedRef.current) {
        setError('Could not load rooms. Please try again.');
      }
    } finally {
      if (mode === 'initial') setLoading(false);
      if (mode === 'refresh') setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load('initial');
  }, [load]);

  const retry = useCallback(() => load('initial'), [load]);
  const refresh = useCallback(() => load('refresh'), [load]);
  const revalidate = useCallback(() => load('silent'), [load]);
  const create = useCallback((input: CreateRoomInput) => roomService.createRoom(input), []);

  return { rooms, loading, refreshing, error, retry, refresh, revalidate, create };
}