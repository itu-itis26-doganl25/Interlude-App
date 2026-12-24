import { useCallback, useRef, useState } from 'react';
import { ROOM_NAME_MIN, RoomError, roomService, type CreateRoomInput } from '@/services';
import type { Room } from '@/types/models';

export function useCreateRoom() {
  const [submitting, setSubmitting] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  /** A ref, so two taps in the same frame cannot create two rooms. */
  const busyRef = useRef(false);

  /** Resolves with the new room, or null when nothing was created. */
  const submit = useCallback(
    async ({ name, visibility, autoApprove }: CreateRoomInput): Promise<Room | null> => {
      if (busyRef.current) return null;

      const trimmed = name.trim();
      setFormError(null);
      if (trimmed.length < ROOM_NAME_MIN) {
        setNameError(`Room name must be at least ${ROOM_NAME_MIN} characters.`);
        return null;
      }
      setNameError(null);

      busyRef.current = true;
      setSubmitting(true);
      try {
        return await roomService.createRoom({
          name: trimmed,
          visibility,
          autoApprove: visibility === 'public' ? true : autoApprove,
        });
      } catch (error) {
        if (error instanceof RoomError && error.code === 'invalid_name') {
          setNameError(error.message);
        } else {
          setFormError('Could not create the room. Please try again.');
        }
        return null;
      } finally {
        busyRef.current = false;
        setSubmitting(false);
      }
    },
    [],
  );

  const clearNameError = useCallback(() => setNameError(null), []);

  return { submit, submitting, nameError, formError, clearNameError };
}