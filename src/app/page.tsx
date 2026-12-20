"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import Link from "next/link";

function getYoutubeVideoId(value: string) {
  try {
    const url = new URL(value);
    if (url.hostname === "youtu.be") {
      return url.pathname.slice(1).split("/")[0] || null;
    }

    if (url.hostname.endsWith("youtube.com")) {
      if (url.pathname === "/watch") return url.searchParams.get("v");
      const match = url.pathname.match(/^\/(?:embed|shorts)\/([^/]+)/);
      return match?.[1] ?? null;
    }
  } catch {
    return null;
  }

  return null;
}

type SongKeyData = {
  videoTitle: string;
  songTitle: string;
  artist: string;
  key: string;
  mode: "major" | "minor";
  tempo: number | null;
};

export default function Home() {
  const [query, setQuery] = useState("");
  const [videoId, setVideoId] = useState<string | null>(null);
  const [searchMessage, setSearchMessage] = useState("");
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [micMessage, setMicMessage] = useState("");
  const [micLevel, setMicLevel] = useState(0);
  const [songKey, setSongKey] = useState<SongKeyData | null>(null);
  const [keyLoading, setKeyLoading] = useState(false);
  const [keyError, setKeyError] = useState("");
  const [manualTitle, setManualTitle] = useState("");
  const [manualSearchAllowed, setManualSearchAllowed] = useState(false);
  const videoRef = useRef<HTMLDivElement>(null);
  const keyLookupController = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!stream) return;

    const audioContext = new AudioContext();
    const analyser = audioContext.createAnalyser();
    analyser.fftSize = 256;
    const source = audioContext.createMediaStreamSource(stream);
    source.connect(analyser);
    const samples = new Uint8Array(analyser.frequencyBinCount);
    let frameId = 0;

    const updateLevel = () => {
      analyser.getByteTimeDomainData(samples);
      const volume =
        samples.reduce((sum, sample) => sum + (sample - 128) ** 2, 0) /
        samples.length;
      setMicLevel(Math.min(100, Math.round(Math.sqrt(volume) * 2.2)));
      frameId = requestAnimationFrame(updateLevel);
    };

    updateLevel();

    return () => {
      cancelAnimationFrame(frameId);
      source.disconnect();
      analyser.disconnect();
      void audioContext.close();
    };
  }, [stream]);

  useEffect(
    () => () => {
      stream?.getTracks().forEach((track) => track.stop());
    },
    [stream],
  );

  useEffect(
    () => () => keyLookupController.current?.abort(),
    [],
  );

  async function lookupSongKey(id: string, title?: string) {
    keyLookupController.current?.abort();
    const controller = new AbortController();
    keyLookupController.current = controller;
    setSongKey(null);
    setKeyError("");
    setManualSearchAllowed(false);
    setKeyLoading(true);

    try {
      const params = new URLSearchParams({ videoId: id });
      if (title?.trim()) params.set("title", title.trim());
      const response = await fetch(
        `/api/soundcharts/key?${params}`,
        { signal: controller.signal },
      );
      const data = (await response.json()) as
        | SongKeyData
        | { error?: string; manualSearchAllowed?: boolean };
      if (!response.ok) {
        setKeyError(
          "error" in data && data.error
            ? data.error
            : "Impossible de détecter la tonalité.",
        );
        setManualSearchAllowed(
          "manualSearchAllowed" in data && data.manualSearchAllowed === true,
        );
        return;
      }

      setSongKey(data as SongKeyData);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setManualSearchAllowed(false);
      setKeyError(
        error instanceof Error
          ? error.message
          : "Impossible de détecter la tonalité.",
      );
    } finally {
      if (keyLookupController.current === controller) {
        setKeyLoading(false);
      }
    }
  }

  function handleManualSongSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!videoId || !manualTitle.trim()) return;
    void lookupSongKey(videoId, manualTitle);
  }

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedQuery = query.trim();
    if (!trimmedQuery) return;

    const matchedVideoId = getYoutubeVideoId(trimmedQuery);
    setVideoId(matchedVideoId);

    if (matchedVideoId) {
      void lookupSongKey(matchedVideoId);
      setSearchMessage("Vidéo prête. Autorisez le micro pour commencer.");
      requestAnimationFrame(() =>
        videoRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
      );
      return;
    }

    keyLookupController.current?.abort();
    setSongKey(null);
    setKeyError("");
    setManualSearchAllowed(false);
    setKeyLoading(false);
    const searchUrl = new URL("https://www.youtube.com/results");
    searchUrl.searchParams.set("search_query", `${trimmedQuery} karaoke`);
    window.open(searchUrl.toString(), "_blank", "noopener,noreferrer");
    setSearchMessage(
      "Choisissez une vidéo sur YouTube, puis collez son lien ici pour l’intégrer.",
    );
  }

  async function toggleMicrophone() {
    if (stream) {
      stream.getTracks().forEach((track) => track.stop());
      setStream(null);
      setMicLevel(0);
      setMicMessage("");
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setMicMessage("L’accès au micro nécessite un navigateur compatible et HTTPS.");
      return;
    }

    try {
      const microphoneStream = await navigator.mediaDevices.getUserMedia({
        audio: true,
      });
      setStream(microphoneStream);
      setMicMessage("Micro actif — le signal est capté localement.");
    } catch (error) {
      if (error instanceof DOMException && error.name === "NotAllowedError") {
        setMicMessage("Accès au micro refusé. Autorisez-le dans les réglages du navigateur.");
        return;
      }

      setMicMessage("Impossible d’accéder au micro. Vérifiez qu’il est connecté.");
    }
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <Link className="wordmark" href="/" aria-label="Autune, accueil">
          <span className="wordmark-icon" aria-hidden="true">
            <span />
            <span />
            <span />
            <span />
            <span />
          </span>
          autune
        </Link>
        <span className="topbar-note">LE KARAOKÉ À VOTRE TONALITÉ</span>
      </header>

      <section className="hero" aria-labelledby="page-title">
        <div className="hero-content">
          <div className="eyebrow">
            <span className="eyebrow-dot" />
            CHANTEZ DANS VOTRE TON
          </div>
          <h1 id="page-title">
            Votre voix.
            <br />
            <span>Votre tonalité.</span>
          </h1>
          <p className="intro">
            Trouvez votre karaoké, on s’occupe de l’accorder à votre voix.
          </p>

          <form className="search-form" onSubmit={handleSearch}>
            <svg
              aria-hidden="true"
              className="search-icon"
              viewBox="0 0 24 24"
              fill="none"
            >
              <circle cx="10.8" cy="10.8" r="6.8" />
              <path d="m16 16 4.2 4.2" />
            </svg>
            <input
              aria-label="Rechercher un morceau de karaoké sur YouTube"
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Un titre, un artiste ou un lien YouTube…"
              type="search"
              value={query}
            />
            <button type="submit" disabled={!query.trim()}>
              Rechercher
              <span aria-hidden="true">↗</span>
            </button>
          </form>

          <div className="search-hint">
            <span>Essayez</span>
            <button
              className="example-query"
              onClick={() => setQuery("Adele Someone Like You")}
              type="button"
            >
              Adele — Someone Like You
            </button>
            <span className="hint-divider">·</span>
            <span>ou collez un lien YouTube</span>
          </div>

          {searchMessage && (
            <p className="search-message" role="status">
              {searchMessage}
            </p>
          )}
        </div>

        <div className="service-note">
          <span className="service-icon" aria-hidden="true">
            ♪
          </span>
          <span>
            <strong>Le bon ton, sans effort.</strong>
            <small>Recherche YouTube · tonalité · voix en direct</small>
          </span>
        </div>
      </section>

      {videoId && (
        <section className="studio" ref={videoRef} aria-label="Studio karaoké">
          <div className="studio-heading">
            <div>
              <p className="section-kicker">VOTRE SESSION</p>
              <h2>Prêt·e à chanter ?</h2>
            </div>
            <a
              className="youtube-link"
              href={`https://www.youtube.com/watch?v=${videoId}`}
              target="_blank"
              rel="noreferrer"
            >
              Ouvrir sur YouTube <span aria-hidden="true">↗</span>
            </a>
          </div>

          <div className="studio-grid">
            <div className="video-frame">
              <iframe
                title="Vidéo karaoké YouTube"
                src={`https://www.youtube-nocookie.com/embed/${videoId}`}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                referrerPolicy="strict-origin-when-cross-origin"
                allowFullScreen
              />
            </div>

            <aside className="voice-panel">
              <div className="panel-label">VOTRE VOIX</div>
              <div className="pitch-card">
                <div className="pitch-orbit" aria-hidden="true">
                  <span>♪</span>
                </div>
                <div>
                  <span className="muted-label">TONALITÉ DU MORCEAU</span>
                  <strong className="pitch-value">
                    {keyLoading
                      ? "Recherche…"
                      : songKey
                        ? `${songKey.key} ${songKey.mode === "major" ? "majeur" : "mineur"}`
                        : keyError
                          ? "Indisponible"
                          : "À détecter"}
                  </strong>
                  <span className="integration-label">
                    {songKey
                      ? `${songKey.songTitle}${songKey.tempo ? ` · ${Math.round(songKey.tempo)} BPM` : ""}`
                      : "Analyse Soundcharts"}
                  </span>
                </div>
              </div>
              {songKey?.artist && (
                <p className="matched-artist">{songKey.artist}</p>
              )}
              {keyError && (
                <p className="key-message" role="status">
                  {keyError}
                </p>
              )}
              {manualSearchAllowed && videoId && (
                <form
                  className="manual-song-search"
                  onSubmit={handleManualSongSearch}
                >
                  <label htmlFor="manual-song-title">
                    Saisissez le titre et l’artiste :
                  </label>
                  <input
                    id="manual-song-title"
                    onChange={(event) => setManualTitle(event.target.value)}
                    placeholder="Ex. Adele — Someone Like You"
                    value={manualTitle}
                  />
                  <button disabled={!manualTitle.trim() || keyLoading} type="submit">
                    {keyLoading ? "Recherche…" : "Rechercher le morceau"}
                  </button>
                </form>
              )}

              <button
                className={`mic-button${stream ? " is-active" : ""}`}
                onClick={toggleMicrophone}
                type="button"
              >
                <span className="mic-button-icon" aria-hidden="true">
                  {stream ? "■" : "●"}
                </span>
                {stream ? "Arrêter le micro" : "Activer mon micro"}
              </button>

              {micMessage && (
                <p className="mic-message" role="status">
                  {micMessage}
                </p>
              )}

              <div className="level-meter" aria-label={`Niveau du micro : ${micLevel} %`}>
                {Array.from({ length: 20 }, (_, index) => (
                  <span
                    className={index < Math.round(micLevel / 5) ? "lit" : ""}
                    key={index}
                  />
                ))}
              </div>
              <div className="correction-status">
                <span className="status-dot" />
                <span>Correction vocale</span>
                <span className="status-soon">API à connecter</span>
              </div>
              <p className="integration-footnote">
                Le micro est capté sur cet appareil. La tonalité provient de la
                fiche du morceau correspondant chez Soundcharts.
              </p>
            </aside>
          </div>
        </section>
      )}

      <footer className="footer">
        <span>FAIT POUR CHANTER, PAS POUR FORCER.</span>
        <span>Prototype · Le micro reste sur votre appareil</span>
        <span>
          Données musicales fournies par{" "}
          <a href="https://soundcharts.com/" target="_blank" rel="noreferrer">
            Soundcharts
          </a>
        </span>
      </footer>
    </main>
  );
}
