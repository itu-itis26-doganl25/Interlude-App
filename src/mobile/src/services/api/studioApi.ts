/** The logged-in musician's figures and song uploads. */
import type { Metric, SongUpload, StudioRange, StudioService } from '../studioService';
import { toId } from './adapters';
import type { ArtistNames } from './artistNames';
import { toAlbum, toSong, type AlbumDto, type SongDto } from './catalogAdapters';
import type { HttpClient } from './httpClient';

const PAGE_SIZE = 100;
/** A large song on a slow connection takes far longer than other requests. */
export const UPLOAD_TIMEOUT_MS = 10 * 60_000;

interface MetricDto {
  value: number | null;
  previous: number | null;
}

interface FiguresDto {
  range: { start: string; end: string };
  plays: Metric;
  unique_listeners: Metric;
  likes: Metric;
  room_plays: Metric;
  completion_rate: MetricDto;
  new_followers?: Metric;
}

interface DashboardDto {
  tracks: { song_id: number; plays: number }[];
  plays_over_time: { period: string; plays: number }[];
}

type OwnSongDto = SongDto & { album_title?: string | null };

export function createApiStudioService({
  http,
  names,
  readFile,
}: {
  http: HttpClient;
  names: ArtistNames;
  /** Turns a local file address into what can be uploaded. */
  readFile: (uri: string) => Blob;
}): StudioService {
  const mine = async <T>(path: string): Promise<T[]> => {
    const all: T[] = [];
    for (let page = 1; ; page++) {
      const body = await http.request<{ next: string | null; results: T[] }>(path, {
        query: { page, page_size: PAGE_SIZE },
      });
      all.push(...body.results);
      if (!body.next) return all;
    }
  };

  /** The server picks the days, so both requests cover the same ones. */
  const figuresAndDashboard = async (range: StudioRange) => {
    const figures = await http.request<FiguresDto>('analytics/studio/', { query: { range } });
    const { start, end } = figures.range;
    const dashboard = await http.request<DashboardDto>('analytics/dashboard/', {
      query: { start, end },
    });
    return { figures, dashboard };
  };

  return {
    async getAnalytics(range) {
      const [{ figures, dashboard }, songs, albums] = await Promise.all([
        figuresAndDashboard(range),
        mine<OwnSongDto>('catalogue/songs/mine/'),
        mine<AlbumDto>('catalogue/albums/mine/'),
      ]);
      const artists = await names.resolve([...songs, ...albums].map((item) => item.artist));

      const played = new Map(dashboard.tracks.map((track) => [track.song_id, track.plays]));
      const albumPlays = new Map<number, number>();
      songs.forEach((song) => {
        if (song.album === null) return;
        albumPlays.set(song.album, (albumPlays.get(song.album) ?? 0) + (played.get(song.id) ?? 0));
      });
      const ranked = <T extends { plays: number }>(list: T[]) =>
        list.filter((item) => item.plays > 0).sort((a, b) => b.plays - a.plays);

      const { value, previous } = figures.completion_rate;
      return {
        range,
        totalPlays: figures.plays,
        totalLikes: figures.likes,
        uniqueListeners: figures.unique_listeners,
        roomPlays: figures.room_plays,
        ...(value !== null && { completionRate: { value, previous: previous ?? 0 } }),
        ...(figures.new_followers && { newFollowers: figures.new_followers }),
        playsOverTime: dashboard.plays_over_time.map((p) => ({ date: p.period, plays: p.plays })),
        topSongs: ranked(
          songs.map((song) => ({ song: toSong(song, artists), plays: played.get(song.id) ?? 0 })),
        ),
        albumPerformance: ranked(
          albums.map((album) => ({
            album: toAlbum(album, artists),
            plays: albumPlays.get(album.id) ?? 0,
          })),
        ),
      };
    },

    async getSummary() {
      const { dashboard } = await figuresAndDashboard('30d');
      const daily = dashboard.plays_over_time.map((p) => p.plays);
      return {
        totalPlays: daily.reduce((sum, plays) => sum + plays, 0),
        last7Days: daily.slice(-7),
      };
    },

    async getUploadOptions() {
      const [albums, genres] = await Promise.all([
        mine<AlbumDto>('catalogue/albums/mine/'),
        // The form works without them.
        http.request<{ name: string }[]>('catalogue/genres/').catch(() => []),
      ]);
      return {
        albums: albums.map((album) => ({ id: toId(album.id), title: album.title })),
        genres: genres.map((genre) => genre.name),
      };
    },

    async uploadSong(input: SongUpload) {
      const form = new FormData();
      form.append('title', input.title.trim());
      // '' means none.
      form.append('album', input.albumId ?? '');
      form.append(
        'track_number',
        input.albumId && input.trackNumber ? String(input.trackNumber) : '',
      );
      // A list in a form is the same key repeated.
      input.genres.forEach((name) => form.append('genres', name));
      form.append('rights_confirmed', String(input.rightsConfirmed));
      form.append('is_published', String(input.publish));
      form.append('audio_file', readFile(input.audio.uri));
      if (input.cover) form.append('cover', readFile(input.cover.uri));
      await http.request('catalogue/songs/', {
        method: 'POST',
        body: form,
        timeoutMs: UPLOAD_TIMEOUT_MS,
      });
    },
  };
}
