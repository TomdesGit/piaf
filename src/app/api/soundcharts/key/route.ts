import { NextResponse } from "next/server";

const SOUNDCHARTS_API = "https://customer.api.soundcharts.com";
const YOUTUBE_OEMBED_API = "https://www.youtube.com/oembed";
const PITCH_CLASSES = [
  "C",
  "C♯",
  "D",
  "D♯",
  "E",
  "F",
  "F♯",
  "G",
  "G♯",
  "A",
  "A♯",
  "B",
];
const IGNORED_TITLE_WORDS = new Set([
  "a",
  "an",
  "and",
  "backing",
  "cover",
  "karaoke",
  "lyrics",
  "male",
  "female",
  "official",
  "original",
  "sing",
  "along",
  "track",
  "version",
  "video",
  "with",
]);

type VideoMetadata = {
  title: string;
  author_name: string;
};

type SongSearchResponse = {
  items?: Array<{
    uuid?: string;
    name?: string;
    creditName?: string;
  }>;
};

type SongDetailsResponse = {
  object?: {
    name?: string;
    creditName?: string;
    artists?: Array<{ name?: string }>;
    audio?: {
      key?: number;
      mode?: number;
      tempo?: number;
    };
  };
};

type AccessTokenResponse = {
  access_token?: string;
  expires_in?: number;
};

let cachedToken: { value: string; expiresAt: number } | null = null;

function jsonError(
  status: number,
  error: string,
  manualSearchAllowed = false,
) {
  return NextResponse.json({ error, manualSearchAllowed }, { status });
}

function normalizedWords(value: string) {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((word) => word && !IGNORED_TITLE_WORDS.has(word));
}

function similarity(videoTitle: string, song: { name?: string; creditName?: string }) {
  const videoWords = new Set(normalizedWords(videoTitle));
  const candidateWords = new Set(
    normalizedWords(`${song.name ?? ""} ${song.creditName ?? ""}`),
  );
  if (!videoWords.size || !candidateWords.size) return 0;

  const overlap = [...videoWords].filter((word) => candidateWords.has(word)).length;
  return (2 * overlap) / (videoWords.size + candidateWords.size);
}

async function getAccessToken() {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 30_000) {
    return cachedToken.value;
  }

  const clientId = process.env.SOUNDCHARTS_CLIENT_ID;
  const clientSecret = process.env.SOUNDCHARTS_CLIENT_SECRET;
  if (!clientId || !clientSecret) return null;

  const body = new URLSearchParams({ grant_type: "client_credentials" });
  if (process.env.SOUNDCHARTS_TEAM_ID) {
    body.set("team_id", process.env.SOUNDCHARTS_TEAM_ID);
  }

  const response = await fetch("https://account.soundcharts.com/oauth/token", {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    throw new Error("Soundcharts authentication failed");
  }

  const data = (await response.json()) as AccessTokenResponse;
  if (!data.access_token) {
    throw new Error("Soundcharts returned an invalid access token");
  }

  cachedToken = {
    value: data.access_token,
    expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
  };
  return cachedToken.value;
}

async function soundchartsFetch<T>(path: string, token: string): Promise<T> {
  const response = await fetch(`${SOUNDCHARTS_API}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    throw new Error(`Soundcharts request failed (${response.status})`);
  }
  return (await response.json()) as T;
}

export async function GET(request: Request) {
  const searchParams = new URL(request.url).searchParams;
  const videoId = searchParams.get("videoId");
  const titleOverride = searchParams.get("title")?.trim().slice(0, 200);
  if (!videoId || !/^[\w-]{11}$/.test(videoId)) {
    return jsonError(400, "Lien YouTube invalide.");
  }

  try {
    const token = await getAccessToken();
    if (!token) {
      return jsonError(
        503,
        "Soundcharts n’est pas configuré. Ajoutez ses identifiants dans les variables d’environnement.",
      );
    }

    const oembedUrl = new URL(YOUTUBE_OEMBED_API);
    oembedUrl.searchParams.set(
      "url",
      `https://www.youtube.com/watch?v=${videoId}`,
    );
    oembedUrl.searchParams.set("format", "json");
    const videoResponse = await fetch(oembedUrl, {
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    let video: VideoMetadata | null = null;
    if (videoResponse.ok) {
      video = (await videoResponse.json()) as VideoMetadata;
    }
    const videoTitle = titleOverride || video?.title;
    if (!videoTitle) {
      return jsonError(
        422,
        "YouTube ne fournit pas le titre de cette vidéo. Saisissez le titre et l’artiste ; si la lecture intégrée est bloquée, choisissez une autre vidéo.",
        true,
      );
    }

    const searchPath = `/api/v2/song/search/${encodeURIComponent(videoTitle)}?limit=10`;
    const search = await soundchartsFetch<SongSearchResponse>(searchPath, token);
    const candidates = (search.items ?? [])
      .filter((song): song is { uuid: string; name?: string; creditName?: string } =>
        Boolean(song.uuid),
      )
      .map((song) => ({ ...song, score: similarity(videoTitle, song) }))
      .sort((left, right) => right.score - left.score)
      .slice(0, 3);

    if (!candidates.length || candidates[0].score < 0.55) {
      return jsonError(
        404,
        `Aucun morceau Soundcharts assez proche du titre « ${videoTitle} » n’a été trouvé.`,
        true,
      );
    }

    const songs = await Promise.all(
      candidates.map(async (candidate) => {
        const details = await soundchartsFetch<SongDetailsResponse>(
          `/api/v2.55/song/${encodeURIComponent(candidate.uuid)}`,
          token,
        );
        return { candidate, song: details.object };
      }),
    );
    const match = songs.find(
      ({ candidate, song }) =>
        candidate.score >= 0.55 &&
        Number.isInteger(song?.audio?.key) &&
        Number.isInteger(song?.audio?.mode) &&
        song!.audio!.key! >= 0 &&
        song!.audio!.key! <= 11,
    );

    if (!match?.song?.audio) {
      return jsonError(
        404,
        `Le morceau « ${videoTitle} » a été trouvé, mais Soundcharts ne fournit pas sa tonalité.`,
      );
    }

    const { key, mode } = match.song.audio;
    return NextResponse.json({
      videoTitle,
      videoAuthor: video?.author_name ?? "",
      songTitle: match.song.name ?? match.candidate.name ?? videoTitle,
      artist:
        match.song.artists?.map((artist) => artist.name).filter(Boolean).join(", ") ||
        match.song.creditName ||
        match.candidate.creditName ||
        "",
      key: PITCH_CLASSES[key!],
      mode: mode === 1 ? "major" : "minor",
      tempo: match.song.audio.tempo ?? null,
      source: "Soundcharts",
    });
  } catch (error) {
    console.error("Soundcharts key lookup failed:", error);
    return jsonError(
      502,
      "La recherche de tonalité a échoué. Vérifiez la configuration Soundcharts et réessayez.",
    );
  }
}
