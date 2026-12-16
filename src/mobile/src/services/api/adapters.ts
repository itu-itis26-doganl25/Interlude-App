/** Server shapes (snake_case, numeric ids) to app models. All conversion happens here. */
import type { User } from '@/types/models';

export interface UserDto {
  id: number;
  username: string;
  email: string;
  role: string;
  display_name: string;
  avatar_url: string | null;
  created_at: string;
}

export const toId = (id: number): string => String(id);

export const toUser = (dto: UserDto): User => ({
  id: toId(dto.id),
  email: dto.email,
  displayName: dto.display_name || dto.username,
  avatarUrl: dto.avatar_url,
  // Admins use the app as listeners.
  role: dto.role === 'musician' ? 'musician' : 'listener',
  createdAt: dto.created_at,
});
