This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Correction vocale

Le micro est analysé localement par Pitchy. Signalsmith Stretch (WASM et
AudioWorklet) transpose la voix vers la note la plus proche de la gamme
majeure ou mineure naturelle fournie par Soundcharts, avec conservation des
formants. Cette correction de gamme ne reconstitue pas la mélodie du morceau.

Dans le studio, activez le micro : la voix est automatiquement diffusée sur la
sortie audio par défaut du navigateur, comme la vidéo YouTube. Le contrôle
« Diffuser ma voix sur la sortie audio » permet de couper uniquement la voix.
L’annulation d’écho est désactivée par défaut pour tester la capture sans ce
traitement. Le contrôle « Annulation d’écho » permet de la demander avant
le démarrage du micro si les haut-parleurs provoquent un écho ou un sifflement.
Le micro utilisé et l’état d’annulation d’écho signalé par le navigateur sont
affichés pendant la session. Ce réglage ne garantit pas une latence totale donnée.
Réglez l’intensité de 0 à 100 % et utilisez
« Corriger ma voix » pour comparer. Sans tonalité disponible, le retour reste
sans transposition. Les sons faibles ou sans hauteur fiable ne sont pas corrigés.

Utilisez HTTPS ou localhost avec un navigateur compatible AudioWorklet.
Le moteur utilise des blocs de 20 ms et la détection est recalculée toutes les
10 ms. Les délais affichés distinguent le moteur, l’entrée et la sortie lorsque
le navigateur les communique ; ils ne mesurent pas le délai total réel.
Décocher « Corriger ma voix » contourne le moteur pour comparer avec la voix
directe. Le micro, le navigateur et la sortie audio ajoutent leur propre délai.

`predev` et `prebuild` copient le module Signalsmith installé dans `public/audio/`
pour charger le worklet original sans transformation par le bundler. Aucun
service externe ne reçoit le signal du micro.

`npm test` vérifie les gammes et la correction d’un signal synthétique avec
Pitchy et le véritable moteur WASM Signalsmith Stretch.

## Configuration Soundcharts

The karaoke player reads the public YouTube video title (or accepts a manual
title and artist when YouTube does not provide it), searches for a matching
Soundcharts track, then displays its musical key and tempo. Soundcharts
credentials are only used by the server. Videos with embedding disabled by
their owner cannot play inside the app.

Create an API client in the Soundcharts console and configure these environment
variables locally in `.env.local` and in Vercel Project Settings → Environment
Variables:

```text
SOUNDCHARTS_CLIENT_ID=
SOUNDCHARTS_CLIENT_SECRET=
SOUNDCHARTS_TEAM_ID=
```

`SOUNDCHARTS_TEAM_ID` is optional. Keep the client secret private and redeploy
after adding credentials in Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
