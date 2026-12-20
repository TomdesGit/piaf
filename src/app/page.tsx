"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useVocalCorrection } from "@/lib/audio/use-vocal-correction";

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
  const [songKey, setSongKey] = useState<SongKeyData | null>(null);
  const [keyLoading, setKeyLoading] = useState(false);
  const [keyError, setKeyError] = useState("");
  const [manualTitle, setManualTitle] = useState("");
  const [manualSearchAllowed, setManualSearchAllowed] = useState(false);
  const videoRef = useRef<HTMLDivElement>(null);
  const keyLookupController = useRef<AbortController | null>(null);

  const voice = useVocalCorrection(songKey);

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
    if (!matchedVideoId) voice.stop();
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
                className={`mic-button${voice.active ? " is-active" : ""}`}
                onClick={voice.toggleMicrophone}
                disabled={voice.starting}
                type="button"
              >
                <span className="mic-button-icon" aria-hidden="true">
                  {voice.active ? "■" : "●"}
                </span>
                {voice.starting ? "Préparation audio…" : voice.active ? "Arrêter le micro" : "Activer mon micro"}
              </button>

              {voice.message && (
                <p className="mic-message" role="status">
                  {voice.message}
                </p>
              )}

              <div className="level-meter" aria-label={`Niveau du micro : ${voice.level} %`}>
                {Array.from({ length: 20 }, (_, index) => (
                  <span
                    className={index < Math.round(voice.level / 5) ? "lit" : ""}
                    key={index}
                  />
                ))}
              </div>
              <div className="correction-status">
                <span className="status-dot" />
                <span>Correction vocale</span>
                <span className="status-soon">{!songKey ? "En attente de tonalité" : !voice.active ? "Micro inactif" : voice.enabled ? "Active" : "Désactivée"}</span>
              </div>
              <div className="vocal-controls">
                <div className="note-readout" aria-live="off">
                  <span>
                    Note chantée <strong>{voice.detected}</strong>
                    {voice.pitchDetails && (
                      <small>
                        {voice.pitchDetails.frequency.toFixed(1)} Hz · {Math.round(voice.pitchDetails.cents) > 0 ? "+" : ""}{Math.round(voice.pitchDetails.cents)} cents
                      </small>
                    )}
                  </span>
                  <span aria-hidden="true">→</span>
                  <span>
                    Note cible <strong>{voice.target}</strong>
                    {voice.pitchDetails?.targetFrequency != null && (
                      <small>{voice.pitchDetails.targetFrequency.toFixed(1)} Hz</small>
                    )}
                  </span>
                </div>
                <p className="pitch-explanation">
                  {voice.pitchDetails && (
                    <span>Correction : {Math.round(voice.pitchDetails.correctionCents) > 0 ? "+" : ""}{Math.round(voice.pitchDetails.correctionCents)} cents. </span>
                  )}
                  Une même note peut être chantée trop haut ou trop bas : 100 cents correspondent à un demi-ton.
                </p>
                <label className="vocal-toggle">
                  <input type="checkbox" checked={voice.enabled} onChange={(event) => voice.setEnabled(event.target.checked)} />
                  Corriger ma voix
                </label>
                <label htmlFor="correction-strength">Intensité de correction : {voice.strength} %</label>
                <input id="correction-strength" type="range" min="0" max="100" step="1" value={voice.strength} onChange={(event) => voice.setStrength(Number(event.target.value))} />
                <label className="vocal-toggle">
                  <input type="checkbox" checked={voice.monitor} disabled={!voice.active} onChange={(event) => voice.setMonitor(event.target.checked)} />
                  Diffuser ma voix sur la sortie audio
                </label>
                <label className="vocal-toggle">
                  <input
                    type="checkbox"
                    checked={voice.echoCancellation}
                    disabled={voice.active || voice.starting}
                    onChange={(event) => voice.setEchoCancellation(event.target.checked)}
                    aria-describedby="echo-help"
                  />
                  Annulation d’écho
                </label>
                <p id="echo-help" className="pitch-explanation">
                  Désactivée par défaut pour tester une capture sans ce traitement.
                  Si les haut-parleurs provoquent une répétition ou un sifflement, activez-la.
                  Arrêtez le micro pour modifier ce réglage.
                </p>
                {voice.captureInfo && (
                  <span>
                    Micro utilisé : {voice.captureInfo.microphone}.
                    {" "}Annulation d’écho signalée par le navigateur : {voice.captureInfo.echoCancellation === null
                      ? "non communiquée"
                      : voice.captureInfo.echoCancellation ? "activée" : "désactivée"}.
                  </span>
                )}
                {voice.latency !== null && (
                  <span>
                    {voice.enabled && songKey && voice.strength > 0
                      ? `Correction : ${voice.latency} ms.`
                      : "Voix directe, sans délai du moteur de correction."}
                    {voice.deviceLatency && (
                      <> Entrée : {voice.deviceLatency.input === null ? "non communiquée" : `${voice.deviceLatency.input} ms`}.
                        {" "}Tampon audio : {voice.deviceLatency.base} ms.
                        {" "}Sortie estimée : {voice.deviceLatency.output === null ? "non communiquée" : `${voice.deviceLatency.output} ms`}.
                      </>
                    )}
                    {" "}Ces valeurs ne constituent pas une mesure du délai total.
                  </span>
                )}
              </div>
              <p className="integration-footnote">
                Pitchy détecte la note chantée ; Signalsmith Stretch corrige la voix
                vers la gamme du morceau Soundcharts. Le son reste sur cet appareil.
                La gamme ne garantit pas la mélodie exacte du morceau.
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
