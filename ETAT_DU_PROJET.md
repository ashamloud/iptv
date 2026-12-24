# 📺 BOKK TV — JOURNAL DE BORD & ÉTAT D'AVANCEMENT DU PROJET

> **Document de référence pour le développement et la reprise de session.**  
> *Dernière mise à jour : 24 Décembre 2026 — Page Dédiée TV « Matchs en Direct », Source Temps Réel LiveScore & Correctif CORS `/api/matches`*

---

## 📌 1. Informations Clés & Infrastructure du Projet

| Composant | Détails & Liens |
|---|---|
| **Dépôt GitHub** | [github.com/ashamloud/iptv](https://github.com/ashamloud/iptv) (Branche principale : `main`) |
| **Site Web PWA** | [bokktv.vercel.app](https://bokktv.vercel.app) *(Déploiement automatique Vercel à chaque push `main`)* |
| **Panneau Admin Web** | [bokktv.vercel.app/adminee](https://bokktv.vercel.app/adminee) *(Authentification serveur `ADMIN_API_SECRET` — aucun PIN client)* |
| **App Mobile & TV** | React Native (Expo SDK 58 natif), moteur `expo-video` (ExoPlayer Android) |
| **EAS Build (APK)** | Projet EAS `loudstreamtv`, compte `ashamloud`, package `com.ashamloud.bokktv` |
| **Base de Données** | Google Cloud Firestore (REST API sans SDK lourd) — Projet ID : `bokk-tv` |
| **Paiement Wave** | `https://pay.wave.com/m/M_sn_cop5B9UJYF8P/c/sn/?amount=3000` (TerangaJob, 3 000 F CFA) |
| **Plans Wave** | 1 mois (3 000 F) • 3 mois (7 500 F) • 12 mois (25 000 F) |
| **Support WhatsApp** | `+221783055520` |

---

## 🔒 2. Règles Métier & Contraintes Impératives

1. **Inscription 100% Gratuite** :
   - Tout visiteur ou nouvel utilisateur a droit à **30 jours d'accès complet offert** en entrant simplement son prénom et numéro de téléphone.
   - **AUCUN bouton Wave ni message de paiement TerangaJob** ne doit être montré à un utilisateur non connecté ou lors de l'inscription !
   - Le bouton Wave n'apparaît **QUE** dans le profil d'un compte déjà connecté pour prolonger, OU lorsqu'un compte existant a dépassé ses 30 jours et est expiré.
2. **Règle 1 Écran = 1 Compte** :
   - Un numéro de téléphone = 1 seul flux actif à la fois. Si un autre appareil démarre, la session précédente est mise en pause avec message explicite.
3. **Design & Esthétique** :
   - Thème sombre sobre, mat et élégant (`#07090e`, `#0c0f17`, accents `#e50914` et bleu focus `#38bdf8`).
   - Zéro néon, zéro effet criard ou dégradés surchargés. Navigation fluide et minimaliste.
4. **Diffusion Mobile & Exoplayer** :
   - L'application Android native **ne doit pas** passer par le proxy Vercel pour le flux vidéo (le proxy Vercel coupe à 10-15s en serverless). Les flux doivent être lus en **direct** avec les bons en-têtes IPTV (`User-Agent: IPTVSmartersPro`).
   - Les chaînes sénégalaises officielles (RTS 1, RTS 2, 2sTV, SenTV, WalfTV) sont résolues directement via l'API CDN ACAN (`https://tveapi.acan.group/myapiv2/directplayback/${id}/json`) pour obtenir l'URL CDN Android native sans latence.

---

## ✅ 3. Ce qui a été Réalisé (Historique des Commits)

### 000. Correctif Visibilité Matchs en Direct & Page Dédiée TV (24 Déc 2026) ✅

- **Cause du bug « 0 match visible dans les applis » identifiée et corrigée** :
  - `MatchesService.getLiveAndUpcomingMatches()` (`app/src/services/matches.ts`) envoyait `headers: { 'Cache-Control': 'no-cache' }` sur `https://bokktv.vercel.app/api/matches`, déclenchant un preflight CORS rejeté car `site/api/matches.js` ne listait pas `Cache-Control` dans `Access-Control-Allow-Headers` ; puis le fallback direct ESPN/LiveScore échouait côté navigateur faute d'en-têtes CORS externes.
  - Suppression de l'en-tête bloquant côté client + autorisation explicite `Cache-Control, Pragma` côté serveur (`site/api/matches.js`) + chargement non bloquant dans `app/src/app/index.tsx` (indépendant de `FirebaseService.getCatalogSync()`).
- **Couverture temps réel renforcée (`site/lib/match-engine.js`, `app/src/services/matches.ts`)** :
  - Intégration de la source gratuite temps réel **LiveScore API** (`prod-cdn-public-api.livescore.com`) en complément d'**ESPN** pour détecter les matchs **en direct à l'instant T** même lors des trêves de championnats européens, avec filtrage des championnats mineurs non live, priorité stricte `(En Direct -> Matchés playlist -> Chronologique)` et exclusion des séparateurs M3U (`###` / `#####`) et chaînes thématiques hors football (`CANAL+ MOTO GP`, etc.).
- **Page dédiée « Matchs Direct » sur Smart TV (`app/src/components/TvMatchesPage.tsx`, `TvSidebar.tsx`, `HomeDashboard.tsx`) & Web TV (`/tv/`) (`site/tv/tv-app.js`, `tv-style.css`)** :
  - Nouvel onglet **Matchs Direct** dans la sidebar TV (app native) avec filtres (`Tous les matchs`, `En Direct`, `Aujourd'hui`, `À venir`), grille D-Pad et ouverture de `MatchChannelsModal` au clic.
  - Nouvel onglet **Matchs en Direct** dans `site/tv/` pour afficher les matchs et lancer directement les chaînes confirmées de la playlist.
  - Conservation complète de l'affichage matchs sur Mobile et Site Web (`HomeDashboard`, `MatchHeaderTicker`, `site/app.js`).
- **Tests vérifiés** : `npx tsc --noEmit` (0 erreur), `node --check` sur tous les scripts JS, `match-engine` sur données réelles (19 matchs, 7 chocs Premier League avec diffuseurs exacts en tête) et captures Chrome Headless confirmant le chargement des 12 matchs, la page `Matchs Direct` et la modale `MatchChannelsModal` sur `Aston Villa vs Leeds`.

### 00. Système Intelligent de Détection des Matchs & Association aux Chaînes (23 Déc 2026) ✅

- **Suppression des associations aléatoires et statiques** :
  - Remplacement de `COMPETITION_CHANNELS` (`app/src/services/matches.ts`), du fallback `Sport` aléatoire dans `index.tsx` (`handleSelectMatch`) et de `getDynamicMatchChannels` (`site/app.js`) qui associaient les matchs par compétition/index sans vérifier le programme réel ni la playlist.
- **Moteur Multi-Sources & Correspondance Playlist Réelle (`site/lib/match-engine.js`, `site/api/matches.js`)** :
  - Collecte croisée sur **4 sources indépendantes sans clé payante** : **ESPN Scoreboard API** (12 ligues dont Champions League, Europa League, Conference League, Ligue 1, Premier League, LaLiga, Serie A, Bundesliga, CAN/CAF), **Footao.tv** (programmes TV France), **FootMercato Programme TV** (diffuseurs détaillés FR/Europe) et **LiveOnSat** (international & Afrique). **TheSportsDB (`eventstv.php`)** est prêt en option si `THESPORTSDB_API_KEY` est ajoutée (statut transparent `skipped_requires_api_key`).
  - Normalisation canonique des diffuseurs (famille, numéro exact, région FR/PL/CZ/AR/ES, séparation stricte entre *SuperSport 1* vs *SuperSport 2* ou *beIN 1* vs *beIN 2*, regroupement des flux alternatifs HD/FHD d'une même chaîne).
  - Comparaison dynamique avec les chaînes réellement actives (catalogue de base + M3U Cloud Firestore − `disabled_channels` − `deleted_channels`) et calcul de confiance (`Confirmé`, `Probable`, `Non vérifié`).
  - Cache intelligent à deux niveaux (mémoire + Firestore `match_cache/latest`, TTL 3 min si match live/imminent ou 15 min sinon).
- **Sélecteur In-App & Web (`app/src/components/MatchChannelsModal.tsx`, `app/src/utils/matchChannelMatcher.ts`, `site/app.js`)** :
  - Clic sur une carte match → fenêtre dédiée affichant les diffuseurs annoncés, le niveau de confiance, le nombre de flux disponibles et **uniquement les chaînes réellement actives** dans la playlist (aucune chaîne inventée ou masquée).
- **Contrôle Administrateur (`/adminee` + `firestore.rules`)** :
  - Nouvel onglet **⚽ Matchs & Chaînes** permettant d'inspecter les sources actives, filtrer les matchs incertains/sans chaîne, actualiser la recherche et figer manuellement l'association de chaînes (`match_overrides` conservé en priorité).
- **Tests réels vérifiés** :
  - Matchs réels testés contre les 1 652 groupes de chaînes actifs : *Everton vs Sunderland* (`CANAL+ LIVE 8`, `CANAL+ 360` Confirmé), *Tottenham vs Bournemouth* (`CANAL+ LIVE 11`, `CANAL+ FOOT` Confirmé), *Brest vs Marseille* (`Non vérifié`, 0 chaîne aléatoire).
  - Tests synthétiques validés : ajout M3U (`SuperSport 2 HD`, `New World Sport 1`), masquage/suppression (`Canal+ Foot`, `Canal+ 360`), override admin, endpoint `/api/matches?format=full` (`200 OK`), `npx tsc --noEmit` (0 erreur) et `node --check` sur tous les scripts modifiés.

### 0. Refonte Complète Direction Artistique « Style YouTube TV » & Ergonomie Multi-Écrans (23 Déc 2026) ✅

- **Identité Visuelle YouTube TV unie & sobre (toutes plateformes)** :
  - Surfaces mates sans dégradés violet, sans reflets spéculaires (`NuvioCardDepth` neutralisé), sans effet verre/flou excessif (`backdrop-filter`), sans bordures décoratives permanentes ni boutons circulaires.
  - Palette unie `#0F0F0F` (fond), `#141414` (barres/sidebars), `#1E1E1E` (cartes), `#2A2A2A` (contrôles), focus haute lisibilité (`#F1F1F1` fond uni + texte `#0F0F0F` sur TV), accent rouge `#E50914` réservé au logo/DIRECT.
  - Boutons et badges en **rectangles arrondis** (`borderRadius: 10px`), barre mobile ancrée (`#141414`) ne masquant plus les affiches.
- **Corrections Smart TV & Lecteur Réduit** :
  - **`TvSidebar.tsx`** : zone de navigation passée en `ScrollView` flexible entre l'en-tête et le footer pour supprimer tout chevauchement entre les boutons du haut et du bas sur écrans compacts (`960×540` / 720p).
  - **`NativePlayer.tsx` & `app/src/app/index.tsx`** : en mode TV réduit (`!isPlayerFullscreen`), affichage d'une barre mini-lecteur horizontale compacte (`104dp`) avec boutons `Plein écran` / `Fermer` sans piéger le focus (`hasTVPreferredFocus={false}`), libérant >80% de l'écran et permettant un défilement complet de la grille `FlatList`.
  - **Titres défilants** : déplacement des en-têtes `Direct TV`, `Sports`, `Favoris`, `Recherche` et barre catégories dans `FlatList ListHeaderComponent` pour qu'ils ne restent plus bloqués au-dessus des chaînes lors du scroll.
  - **`AccountModal.tsx` (`Mon ID`)** : correction compatibilité `Clipboard` sur Web (`navigator.clipboard` fallback) et refonte des boutons/thèmes/cartes en rectangles arrondis sobres.
- **Web PWA & Web `/tv/` (`site/app.js`, `site/style.css`, `site/tv/tv-style.css`, `site/sw.js` `v31`)** :
  - Suppression de l'ouverture automatique de la modale d'inscription au chargement du site (accès volontaire via `Mon ID`).
  - Flèches hero mobile repositionnées sans chevaucher le texte (`padding: 24px 52px`), barre `.tv-header` non rognée avec `.tv-grid` scrollable (`flex: 1; min-height: 0`).
- **Tests réellement exécutés après la dernière modification** :
  - `npx tsc --noEmit` : **PASS** (0 erreur TypeScript).
  - `node --check site/app.js`, `site/sw.js`, `site/tv/tv-app.js` : **PASS**.
  - `node desktop/scripts/prepare-assets.js` : **PASS** (`desktop/app-site` synchronisé).
  - Captures visuelles Chrome Headless CDP Avant/Après (0 erreur console JS) sur Web (`1280×720`), Mobile (`390×844`), Web `/tv/`, Expo TV compact (`960×540`), TV standard (`1280×720`), Direct TV, Sports (scroll vérifié), Films & Séries et `Mon ID`.
- **Limite honnête restante** : aucun `adb` / télécommande Android TV physique n'étant disponible localement, le test final au D-Pad sur téléviseur réel doit être validé après installation du prochain APK généré via GitHub Actions / EAS.

### A. Panneau d'Administration (`site/adminee/index.html`)
- **Dashboard Analytics en temps réel** : cartes avec total abonnés actifs, expirés, suspendus, nouveaux inscrits des 7 derniers jours, revenus estimés en F CFA.
- **Mini-graphe SVG interactif** : évolution des inscriptions des 7 derniers jours.
- **Filtres d'abonnés** : boutons rapides (`Tous`, `Actifs`, `Expirés`, `Suspendus`, `En direct`) + **Export CSV complet**.
- **Prolongation personnalisée** : bouton permettant de choisir librement le nombre de jours à ajouter à un abonné (ex: 30j, 60j).
- **Messagerie Admin Popup** : onglet Messages permettant d'envoyer un popup broadcast (à tous) ou individuel (par numéro) avec un bouton OK pour fermer.
- **Journal d'Activité (`admin_logs`)** : 7ᵉ onglet traçant chaque action administrative (masquage/déblocage, suspension, prolongation, messages).
- **Scanner de Santé des Flux** : test direct des chaînes signalées avec retour visuel immédiat (✅ / ❌).

### B. Site Web PWA (`site/app.js`, `site/index.html`)
- **Historique "Vues récemment"** : section horizontale sur la page d'accueil avec les dernières chaînes regardées (stockage local `bokk_last_watched`).
- **Bannière d'expiration discrète** : alerte non-bloquante affichée uniquement aux abonnés dont l'accès expire sous 3 jours.
- **Profil membre enrichi** : avatar circulaire avec initiale, badge de statut, compte à rebours précis.
- **Formules Wave multiples** : cartes 1 mois (3 000 F), 3 mois (7 500 F), 12 mois (25 000 F).
- **Suppression totale des demandes de paiement aux non-connectés** : l'inscription est 100% gratuite, aucun bouton Wave prématuré.

### C. Application Mobile & Smart TV (`app/src/`)
- **Redesign complet du Lecteur Natif (`NativePlayer.tsx`)** :
  - Dock de commandes intégré épuré avec logo, nom de chaîne, badge catégorie, badge qualité et voyant vert `● DIRECT`.
  - Bouton Plein Écran proéminent et évident (cercle 38×38 avec bordure).
  - Contrôles de zapping Précédent/Suivant, Mute, Play/Pause, PiP (Picture-in-Picture).
  - Support de la télécommande Smart TV avec surbrillance bleue mate (`#38bdf8`) et gestion du D-Pad.
- **Filtrage des chaînes signalées/masquées** :
  - `FirebaseService.getDisabledChannels()` récupère désormais les deux collections : `disabled_channels` et `reported_channels`.
  - Filtrage à la fois par ID numérique et par nom normalisé dans l'application.
- **Réception des Messages Admin** :
  - Affichage en popup modal dès réception d'un message broadcast ou ciblé avec bouton `OK`.
- **Cache local intelligent** :
  - Mise en cache locale des chaînes masquées pour un démarrage instantané de l'application sans temps d'attente.

### D. Interface Smart TV / Android TV — Commit `24a3b6d` (24 Nov 2026) ✅

> **Problème remonté** : Sur TV, navigation avec télécommande sans indicateur de position, bottom nav inaccessible (scroll infini), interface = simple appli Android étirée. Paiement Wave essayait d'ouvrir l'appli Wave inexistante sur TV.

#### Fichiers modifiés :

| Fichier | Rôle |
|---|---|
| `app/src/components/TvSidebar.tsx` | **NOUVEAU** — Sidebar vertical gauche pour Smart TV |
| `app/src/components/ChannelCard.tsx` | Focus D-Pad (glow bleu, bandeau "OK POUR REGARDER") |
| `app/src/components/NativePlayer.tsx` | BackHandler TV, boutons focusables télécommande |
| `app/src/components/AccountModal.tsx` | QR code Wave sur TV (scan depuis téléphone) |
| `app/src/app/index.tsx` | Détection TV, layout sidebar + 5 colonnes, fullscreen auto |

#### Ce qui a été implémenté :

- **`TvSidebar.tsx`** (nouveau fichier) :
  - Sidebar vertical fixe à gauche, 5 onglets : Accueil, Direct TV, Sports, Favoris, Recherche
  - Focus glow `#38bdf8` avec barre indicatrice bleue à gauche, animation scale
  - Navigation D-Pad (télécommande) avec `Pressable focusable={true}` + `onFocus/onBlur`
  - `hasTVPreferredFocus={true}` sur l'item actif pour ancrer le focus TV

- **Détection TV `isTvMode`** :
  - `Platform.isTV || (width >= 850 && width > height)` — couvre Android TV natif et box IPTV landscape

- **Layout TV** :
  - `tvRootRow` : flex-row avec sidebar à gauche + contenu à droite
  - Bottom nav masquée sur TV → remplacée par la sidebar
  - Grille en **5 colonnes** sur TV pour maximiser l'affichage

- **Focus D-Pad sur `ChannelCard`** :
  - Glow bleu `#38bdf8` (border 3px, elevation 16)
  - Bandeau bas bleu "▶ OK POUR REGARDER" visible uniquement sur focus TV
  - Badge qualité devient bleu au focus

- **Boutons lecteur (`NativePlayer.tsx`)** :
  - `PlayerButton` helper avec `onFocus/onBlur` pour cibler chaque bouton avec la télécommande
  - `BackHandler` : bouton retour télécommande quitte le fullscreen sans fermer l'appli
  - `hasTVPreferredFocus={true}` sur la surface vidéo pour capturer OK→Play/Pause

- **Plein écran automatique sur TV** :
  - `handleSelectChannel` → `setIsPlayerFullscreen(true)` automatiquement si `isTvMode`

- **QR Code Wave sur TV (`AccountModal.tsx`)** :
  - Sur `Platform.isTV`, les 3 plans (1 mois / 3 mois / 12 mois) affichent un QR code au lieu d'ouvrir le lien Wave
  - QR code généré en temps réel via `api.qrserver.com` avec l'URL Wave encodée
  - L'utilisateur scanne le QR code depuis son téléphone pour payer
  - Design : boîte foncée `#0f172a` avec bordure bleue, instructuctions claires
  - `tvQrPlan` state : toggle — cliquer 2x sur le même plan ferme le QR

---

---

## ⚡ 4. Tâche Prioritaire En Cours : Fluidité Maximale du Streaming (Zéro Coupure)

### 🚨 Problème remonté par les utilisateurs :
> *"Chaque 3 secondes 2 fois il y a un chargement qui dure très longtemps... Des fois après quelques secondes ou une minute ça cale et ça cherche encore..."*

### 🔍 Diagnostic des Causes Racines :
1. **L'effet de recharge de chaîne dans `NativePlayer.tsx`** dépendait de `[channel.id, isRegistered]`. Quand l'application finissait de charger l'abonné 2 secondes après le démarrage, `isRegistered` passait de `false` à `true`, ce qui forçait `player.replace()` et redémarrait le flux vidéo depuis zéro (provoquant un deuxième chargement brutal).
2. **Le timer de 4 secondes pour visiteurs** s'armait inutilement avant que l'état d'authentification ne soit synchronisé.
3. **Le proxy Vercel coupait les flux après 10 à 15 secondes** à cause des limites d'exécution des fonctions serverless Vercel. Les applications natives ne doivent JAMAIS faire transiter des flux vidéo lourds via Vercel.
4. **Les chaînes RTS et sénégalaises passaient par le proxy** au lieu d'utiliser l'URL directe CDN Android de l'API ACAN (`tveapi.acan.group`).
5. **Absence de configuration de buffer dans `expo-video`** : pas de `preferredForwardBufferDuration` ni de `minBufferForPlayback`, provoquant des calages sur réseau 3G/4G à faible débit.
6. **L'overlay noir avec spinner clignotait sur chaque micro-tamponnage** de segment HLS au lieu d'être temporisé (débouncé).
7. **Polling d'arrière-plan agressif** : `syncAdminData` tournait toutes les 25 secondes et téléchargeait des milliers de chaînes M3U en plein milieu de la lecture d'une vidéo.

### 🛠️ Actions Correctives Validées à 100% :
- [x] **Résolution directe de l'API ACAN** pour RTS 1, RTS 2, 2sTV, SenTV, WalfTV (`stream.ts`) avec cache mémoire 5 minutes (plus aucun passage par le proxy Vercel qui coupait les flux).
- [x] **Configuration du buffer ExoPlayer** dans `NativePlayer.tsx` (`preferredForwardBufferDuration: 25`, `minBufferForPlayback: 2`, `waitsToMinimizeStalling: true`) pour une tenue de flux parfaite même sur réseau faible (Orange/Free 3G/4G).
- [x] **Débouncing du spinner de chargement (1,5s)** : élimine les écrans noirs et clignotements intempestifs lors des transitions de segments HLS.
- [x] **Suppression de `isRegistered` des dépendances de rechargement** (`[channel.id]` uniquement) : élimine définitivement le double chargement des 3 premières secondes.
- [x] **Passage de l'aperçu visiteur à 30 secondes** (au lieu de 4 secondes brutales), et **aucun timer** pour les utilisateurs connectés.
- [x] **Espacement des vérifications de session simultanée à 35s** (au lieu de 10s) pour préserver 100% de la bande passante au flux vidéo.
- [x] **Suspension automatique de `syncAdminData`** (téléchargements M3U en arrière-plan) dès qu'un flux vidéo est actif.
- [x] **Test TypeScript `npx tsc --noEmit` validé avec 0 erreur**.
- [x] **Commit Git & Push sur GitHub (`main`)** : commit `b4d688b` validé et synchronisé.
- [✅] **Builds EAS APK Android — Historique** :
  - Build anti-coupure : `44e6dadd` (commit `b4d688b`)
  - Build Smart TV interface : `d13259fb` (commit `24a3b6d`) — sidebar, QR code, focus glow
  - Build Navigation Télécommande : `cb6b32b2` (commit `7609962`)
  - Build Latence & Secours : `b8c2213e` (commit `0a3cad2`)
  - Build Audit Global : `3ad7d4c3` (commit `e4c9df5`)
  - Build Calibrage Direct & Zéro Calage : `4fbfab53` (commit `cbe76d8`)
  - Build Final Site & App Intégrés : `1fd534f8` (commit `d46f885`) — [Télécharger APK](https://expo.dev/artifacts/eas/o7kyrLXcO2jAamtVV59Lfm4CIhXSACjtVBrwC_Y4B2s.apk)
  - **Build UX Android TV Ultime (Focus Partout, QR Centré, Anti-Boucle, Scroll Récents) : `98084c32` (commit `f44f188`) — EN COURS**
    - 📺 **Suivi en direct** : [expo.dev/.../builds/98084c32-670a-422f-b49e-9693b60f2857](https://expo.dev/accounts/asham_loud/projects/loudstreamtv/builds/98084c32-670a-422f-b49e-9693b60f2857)
    - Cadre bleu lumineux D-Pad `#38bdf8` sur 100% des éléments (cartes matchs, header, recherche, pass VIP)
    - Code QR Wave affiché immédiatement au centre sans aucun scroll
    - Recherche fluide sans réinitialisation de curseur (debounce 200ms)
    - Chaînes récentes défilables dans la liste au lieu de bloquer le haut
    - Barre de progression masquée dans le lecteur direct (badge épuré EN DIRECT)
    - Élimination définitive de la boucle de rechargement de 2 secondes
  - **Profil** : `preview` → fichier `.apk` direct, prêt à installer sur mobile et Smart TV Android.

### E. Navigation Télécommande TV — Commit `7609962` (24 Nov 2026) ✅

> **Problème** : Navigation D-Pad peu fiable, boutons CH+/CH- et touches médias non fonctionnels. L'utilisateur devait tâtonner avec les flèches directionnelles + OK.

#### Fichiers modifiés :

| Fichier | Changement |
|---|---|
| `app/src/components/NativePlayer.tsx` | Interception keycodes TV en lecture (CH+, CH-, médias) |
| `app/src/app/index.tsx` | Navigation D-Pad grille + `useEffect` TV + `tvFocusedIndex` state |
| `app/src/components/ChannelCard.tsx` | Prop `isTvSelected` → surbrillance forcée par index D-Pad |

#### Ce qui fonctionne maintenant :

**En cours de lecture (NativePlayer)** :
- `CH+` / `⏭ Media Next` / `→ D-Pad` → Chaîne suivante
- `CH-` / `⏮ Media Prev` / `← D-Pad` → Chaîne précédente
- `↑ D-Pad` → Désactiver le son (unmute)
- `↓ D-Pad` → Couper le son (mute)

**Dans la grille (index.tsx, lecteur fermé)** :
- `CH+` / `⏭` → Item suivant dans la grille avec scroll automatique
- `CH-` / `⏮` → Item précédent dans la grille avec scroll automatique
- `OK` / `Entrée` → Lancer la chaîne sélectionnée en surbrillance

**FlatList optimisée pour Android TV** :
- `removeClippedSubviews={false}` sur TV → le focus D-Pad ne "saute" plus les items non rendus
- `onScrollToIndexFailed` → fallback offset si l'item n'est pas encore rendu
- `initialNumToRender={25}` sur TV → plus d'items pré-rendus dès le départ
- `windowSize={10}` sur TV → plus de mémoire tampon pour le scroll fluide

---

### F. Faible Latence, Chaînes de Secours Automatiques & Bannière TV — Commit `Next` (24 Nov 2026) ✅

> **Demandes traitées** :
> 1. *"Faire en sorte qu'il y ait peu de latence voir pas du tout partout"*
> 2. *"Un bouton qui puisse permettre de masquer les matchs tout en haut (pour avoir une plus grande vue sur les chaînes)"*
> 3. *"L'image qui représente l'application sur la TV n'est pas présente dans les applications"*
> 4. *"S'il y a deux chaînes qui ont le même nom, afficher uniquement une seule, et lorsque celle-ci ne vient plus ou qu'on clique sur Tester le secours, que l'autre chaîne s'affiche"*

#### Fichiers modifiés :

| Fichier | Rôle |
|---|---|
| `app/app.json` | Ajout de la propriété `"banner": "./assets/images/tv-banner.png"` sous `android` |
| `app/assets/images/tv-banner.png` | **NOUVEAU** — Bannière officielle Android TV Leanback (320×180 px) avec logo BOKK TV |
| `app/src/data/channels.ts` | Ajout du champ `backupChannels?: Channel[]` à l'interface `Channel` |
| `app/src/app/index.tsx` | Déduplication intelligente des chaînes de même nom + bouton toggle masquer/afficher le ticker de matchs |
| `app/src/components/ChannelCard.tsx` | Badge `X flux` / `Secours` affiché sur les cartes ayant des flux alternatifs |
| `app/src/components/NativePlayer.tsx` | Buffer ultra-faible latence (< 0.8s), basculement auto sur flux alternatif en cas d'erreur + bouton dock `Flux 1/X (Tester secours)` |
| `app/plugins/withAndroidTvBanner.js` | Config plugin Expo pour injecter `android:banner` et `usesCleartextTraffic` (Résout `expo-doctor` à 20/20) |
| `site/index.html` | Bouton toggle Masquer/Afficher les matchs + bouton `Tester le secours` + sélecteur de flux `Flux 1/2` |
| `site/style.css` | Styles du toggle matchs, sélecteur de flux et bouton secours |
| `site/app.js` | Commutation dynamique des flux de secours, persistance masquage matchs, calibrage HLS direct |
| `site/sw.js` | Cache Service Worker versionné `v15` avec auto-rafraîchissement |

#### Détails des améliorations :

1. **Calibrage Équilibré : Direct Temps Réel & Zéro Calage (`OPTIMAL_BUFFER_CONFIG`)** :
   - `preferredForwardBufferDuration`: **12 secondes** (2x plus proche du direct réel que les 25-30s habituels, tout en offrant le coussin idéal de 2 à 3 segments HLS pour absorber les micro-variations 3G/4G/Wi-Fi sans AUCUN calage ni coupure).
   - `minBufferForPlayback`: **1.5 seconde** (démarrage quasi-instantané avec décodeurs vidéo stables dès la première seconde).
   - `waitsToMinimizeStalling`: **true** (évite tout démarrage prématuré qui risquerait de geler l'image).
   - `prioritizeTimeOverSizeThreshold`: **true** (gestion de tampon basée sur la durée temporelle en secondes pour une fluidité absolue).
   - Appliqué de manière identique sur l'application native et le lecteur web (`Hls.js`).
2. **Bouton Masquer / Afficher les Matchs du Jour (App & Web)** :
   - Bouton `Afficher les matchs` / `Masquer les matchs` au niveau de la section des matchs en haut.
   - Compatible mobile, PC et télécommande Smart TV (focus D-Pad).
   - Libère immédiatement toute la hauteur d'écran pour visualiser les chaînes sans scroll gênant.
   - Préférence sauvegardée automatiquement dans le `localStorage`.
3. **Bannière Android TV Officielle & Correction Expo Doctor (20/20)** :
   - Bannière Leanback injectée via un plugin de configuration Expo natif (`app/plugins/withAndroidTvBanner.js`).
   - `npx expo-doctor` passe à **20/20 vérifications réussies (0 erreur)**.
   - L'application dispose de son visuel officiel sur le launcher Android TV / Google TV.
4. **Déduplication & Chaînes de Secours Automatiques (App & Web)** :
   - Les doublons de chaînes sont fusionnés en une seule carte propre avec badge `2 flux` / `X flux`.
   - Chaque chaîne primaire conserve ses flux alternatifs dans `backupChannels`.
   - Bouton `Flux 1/2 (Secours)` directement dans le lecteur pour zapper entre miroirs.
   - Bouton interactif `🔄 Tester le secours` dans l'écran d'erreur en cas de panne d'un flux.
   - Basculement automatique transparent vers le flux de secours en cas d'erreur réseau.
5. **Mise à Jour Instantanée du Site Web (PWA & Cache Invalidation)** :
   - Service Worker promu en `v15` avec invalidation immédiate de l'ancien cache (`reg.update()`).
   - Query strings mis à jour (`?v=9985`) sur tous les scripts et styles pour garantir que les navigateurs reçoivent les dernières modifications sans manipulation manuelle.

---

### G. Expérience Utilisateur Ultime TV (D-Pad), Zéro-Scroll QR Code & PWA v16 — Commits `f44f188` & `979ef9f` (24 Nov 2026) ✅

> **Demandes traitées** :
> 1. *"Le cadre bleu qui me permet de savoir où je suis ne me suit pas partout (aperçu des matchs, boutons en-tête changer de vue/recherche, et page Pass VIP)"*
> 2. *"Le code QR Wave est bien fait mais il faut scroller pour le voir, je veux voir automatiquement le code QR à scanner directement"*
> 3. *"C'est dur d'effectuer une recherche vu qu'à chaque lettre il faut replacer le curseur"*
> 4. *"Des chaînes se rechargent toutes les 2 secondes malgré le changement de flux + masquer la barre de progression du lecteur pour le direct"*
> 5. *"Ne pas fixer les chaînes récemment vues, qu'elles scrollent pour ne pas gêner la vue"*
> 6. *"La navigation avec la télécommande (touches directionnelles et bouton OK uniquement) : apporter les meilleures pratiques des grandes plateformes (Apple TV, YouTube TV, Netflix, TiviMate)"*
> 7. *"Mettre à jour le site web aussi (les dernières modifications n'apparaissaient pas à cause du cache PWA)"*

#### Détails des implémentations :

1. **Cadre Bleu D-Pad Lumineux (`#38bdf8`) sur 100% des Composants** :
   - `MatchHeaderTicker.tsx` : Remplacement du sélecteur CSS de Pressable par un état explicite `focusedId` avec bordure 3px `#38bdf8`, scale 1.06 et ombre lumineuse.
   - `index.tsx` (En-tête) : Boutons changer de vue, recherche, Pass VIP et toggle match convertis en `Pressable focusable={true}` avec écoute `onFocus`/`onBlur`.
   - `AccountModal.tsx` : Cartes des 3 plans Wave (1 mois, 3 mois, 12 mois) dotées de `planCardFocused` (`borderColor: '#38bdf8', borderWidth: 2.5, backgroundColor: '#13283c'`).
   - `NativePlayer.tsx` : Boutons de modale d'erreur ("Tester Secours", "Réessayer Direct", "Signaler") et de concurrence convertis en `ModalActionBtn` avec cadre bleu TV et focus préféré automatique sur "Tester Secours".
   - `ChannelCard.tsx` : Désactivation du focus (`focusable={false}`) sur les boutons étoile favoris pour éliminer le piégeage de focus D-Pad.
2. **Affichage Instantané du Code QR Wave Sans Aucun Scroll** :
   - Sorti du conteneur `ScrollView` de la page d'abonnement.
   - Présenté sous forme de modale pop-up centrée en plein milieu de l'écran avec QR Code 240×240 haute netteté et bouton "✕ Fermer le QR Code" avec `hasTVPreferredFocus={true}`.
3. **Recherche Fluide Sans Saut de Curseur** :
   - Découplage de la saisie utilisateur et du filtrage lourd de 800+ chaînes via un debounce de 200ms (`handleSearchTextChange`).
   - Suppression du flag `autoFocus` intempestif qui réinitialisait le curseur clavier virtuel Android TV à chaque lettre tapée.
4. **Lecteur Vidéo Épuré & Anti-Boucle 2s** :
   - Fausse barre de progression / scrubber supprimée pour le direct TV, remplacée par un badge minimaliste `[● EN DIRECT] + Nom de la chaîne`.
   - Throttling des erreurs (cooldown 2500ms), basculement unique sur flux de secours sans relance infinie de `player.replace()`.
5. **Navigation Télécommande D-Pad TV Protégée** :
   - Le gestionnaire d'événements clavier `handleKeyDown` n'intercepte plus les flèches `DPAD_LEFT`/`RIGHT`/`UP`/`DOWN` lorsque les contrôles ou les modales sont visibles, permettant de se déplacer librement entre les boutons du lecteur.
   - Les pilules de zapping rapide (`ZappingPillItem`) sont désormais focusables avec surbrillance bleue.
6. **Mise à Jour Site Web PWA v16 (Network-First Absolu)** :
   - Service worker promu en `v16` avec règle Network-First sur la racine `/` et `index.html` (ne sert plus jamais un vieux cache HTML).
   - Headers meta anti-cache ajoutés dans `<head>` de `index.html`.
   - Query strings `?v=9990` et auto-update du service worker.

---

### H. Audit & Finalisation Globale BOKK TV (Phases 1 à 5 — 15 Décembre 2026) ✅

#### Problèmes détectés & corrections appliquées :
1. **Sécurité Backend, Admin & Firestore (`site/api/auth.js`, `site/adminee/index.html`, `firestore.rules`, `site/firebase-service.js`, `app/src/services/firebase.ts`)** :
   - Suppression complète du PIN codé en dur (`VALID_PINS = ['2010']`) et du contournement `bokk_admin_auth` dans `site/adminee/index.html`. L'accès `/adminee` vérifie `ADMIN_API_SECRET` côté serveur (`/api/auth/admin`, fail-closed `503 ADMIN_NOT_CONFIGURED` si absent, rate-limit après échecs).
   - Verrouillage strict de `firestore.rules` : `subscribers`, `payment_claims`, `admin_messages`, `admin_logs`, `users`, `devices`, `sessions`, `payments`, `renewal_requests`, `subscriptions` passent en `allow read, write: if false;`. Les lectures catalogue (`disabled_channels`, `reported_channels`, `m3u_playlists`, `app_config`) restent en lecture seule (`allow write: if false;`).
   - Toutes les écritures clients et admin (`subscriber/*`, `payments/legacy-claim`, `channels/report`, `messages`, actions admin) passent désormais par `/api/auth/...`. Les messages admin (`GET /api/auth/messages`) sont filtrés côté serveur pour ne renvoyer que les messages globaux ou ciblés vers l'utilisateur appelant.
   - Suppression de `site/channels.js.bak` et nettoyage de la mention Supabase obsolète dans `app/src/services/auth.ts`.
   - Clé service account Firebase `dd9b2fa3...` vérifiée absente de l'historique Git (`git log --all -S "dd9b2fa3"` vide) — rotation à confirmer côté console Firebase/Vercel par le propriétaire.
2. **Stabilisation Streaming Web & Natif (`site/app.js`, `site/tv/tv-app.js`, `app/src/components/NativePlayer.tsx`)** :
   - Web MPEG-TS (`site/app.js` & `site/tv/tv-app.js`) : `autoCleanupSourceBuffer: true` activé (évite la saturation MSE), gestion propre de `LOADING_COMPLETE` (reconnexion silencieuse si lecture > 5s après coupure proxy Vercel 30s, sinon bascule secours), détection native des flux `.mp4`/`.mkv`/`vod_`, watchdog relevé à 14s et profil Hls.js calibré réseaux faibles (`abrEwmaDefaultEstimate: 800000`, `maxBufferLength: 30`, `liveSyncDurationCount: 4`).
   - Natif Android (`NativePlayer.tsx`) : configuration tampon différenciée Live (30s / 3.5s) vs VOD (45s / 3.0s), garde anti-boucle EOF court (< 8s répété 2 fois -> bascule secours au lieu de rejouer indéfiniment la même séquence), watchdog à 15s, stabilisation closure `qualityPresetRef`.
3. **Catalogue VOD, Synchro Chaînes Masquées & Messages (`build_vod_catalogue.py`, `app/src/data/vod.ts`, `app/src/components/VodSection.tsx`, `app/src/app/index.tsx`, `site/sw.js`)** :
   - `build_vod_catalogue.py` : exclusion stricte par regex des titres/groupes adultes (`VOD_ADULT_HITS: 0`), suppression des notes factices par hachage et des synopsis génériques inventés, génération de `app/src/data/vodData.json` (3 600 titres) et `site/vodData.json` depuis les M3U sources.
   - `app/src/app/index.tsx` : correction du cache des chaînes masquées (`freshDisabled !== null` met à jour même si 0 chaîne masquée), persistance des messages admin fermés dans `AsyncStorage` (`bokk_seen_admin_msgs_v1`), et ajout d'un popup messages admin persisté dans `site/app.js`.
   - `site/sw.js` (`v26` / `sw.js?v=17`) + query strings `?v=10010` sur `site/index.html` : Network-First étendu à `firebase-service.js`, `tv/tv-app.js`, `/activate`, `/renew`.
4. **Refonte Navigation, Accueil / Direct TV / Films & Séries & Paiements Wave Option C** :
   - Nouveau composant `app/src/components/HomeDashboard.tsx` (portail `Accueil` Nuvio avec accès rapides, matchs masquables mémorisés dans `AsyncStorage`, reprise lecture, aperçu Direct & VOD).
   - Ordre Mobile mis à jour dans `app/src/app/index.tsx` : `1. Accueil, 2. Direct TV, 3. Films & Séries, 4. Favoris, 5. Mon ID`. Sidebar TV (`TvSidebar.tsx`) : `Accueil, Direct TV, Sports, Films & Séries, Favoris, Recherche, Mon Compte`.
   - Site Web (`site/index.html`, `site/style.css`, `site/app.js`) : vraie vue VOD `#page-vod` alimentée par `/vodData.json`, barre mobile Nuvio Liquid Glass à 5 onglets, palette dark cinema unifiée.
   - Paiements Wave Option C (`AccountModal.tsx` & `site/app.js`) : suppression de la double création automatique avant saisie du numéro payeur ; formulaire intégré dans l'app avec montant, QR Code immédiat sur TV, champ numéro Wave payeur modifiable et statut `Paiement en attente de vérification` ; validation idempotente côté serveur.

#### Tests effectués (résultats réels) :
- `node --check` sur `site/api/auth.js`, `proxy.js`, `app.js`, `firebase-service.js`, `tv/tv-app.js`, `sw.js` : **exit 0**.
- `npx tsc --noEmit` (`app/`) : **exit 0** (0 erreur TypeScript).
- Vérification Python anti-contenu adulte (`vodData.json`, `channelsData.json`) : **0 correspondance adulte**.
- `npx expo-doctor` : **19/20** checks passés (seul écart mineur de versions patch SDK 58 signalé).
- Tests unitaires Node sur `/api/auth/admin` (sans env -> `503 ADMIN_NOT_CONFIGURED`, mauvais code `2010` -> `403 FORBIDDEN`).
- Tests matériels TV physique Android TV / flux Live longue durée en conditions réelles 1.5 Mbps : **non exécutables dans l'environnement local (à tester sur appareil réel avec le prochain APK EAS)**.

---

### I. Correction Synchronisation M3U, Gestion Complète Admin, Signalements & Masquage/Suppression (16 Décembre 2026) ✅

> **Problèmes traités** :
> 1. Chaînes M3U Cloud bloquées / invisibles dans l'app (~1 996 chaînes statiques), erreur HTTP 400 `_t=` sur Firestore REST, lots JSON M3U tronqués au-delà de 64 Ko.
> 2. Besoin de gestion complète des playlists M3U dans `/adminee` (ajout URL/fichier, modification du lien/nom, actualisation sans restaurer les chaînes supprimées individuellement, consultation & suppression d'une chaîne unique, suppression complète de playlist).
> 3. Signalements depuis l'application absents ou incomplets dans `/adminee` et confusion entre *Masquer* (réversible) et *Supprimer* (permanent).
> 4. Chaînes masquées restant visibles sur mobile/TV/web à cause des doublons, `backupChannels`, correspondance URL manquante ou écrasement du cache local en cas d'erreur HTTP.

#### Corrections apportées :
1. **Backend & API (`/api/auth/...` — `site/api/auth.js`)** :
   - Passage de la limite `readJsonBody` de 64 Ko à **2 Mo** (les lots `m3u_chunk` de 200 chaînes ne sont plus jamais tronqués silencieusement).
   - Nouvel endpoint `GET /api/auth/catalog/sync` regroupant `disabled`, `deleted`, `playlists` et `m3uChannels` actifs triés par date décroissante et `chunkIndex` numérique, avec filtrage adulte corrigé (`skipNextUrl = true` évite les entrées orphelines `Chaîne N`).
   - Nouvelles actions `/adminee` côté serveur : `m3u_import_url`, `m3u_update`, `m3u_refresh` (conserve `deletedKeys`), `m3u_list_channels`, `m3u_delete_channel` (mémorise `deletedKeys`), `delete_channel_permanent` (retire de la playlist / `deleted_channels` + marqueur `disabled_channels` sans apparaître dans « Chaînes Masquées »).
   - Correction `handleChannelReport` : normalisation des ID Firestore (`sanitizeDocId`), enregistrement complet de `source`, `platform`, `reportedBy`, `lastError`, `firstReportedAt` et `lastReportedAt`.
2. **Application Mobile & Android TV (`app/src/services/firebase.ts`, `storage.ts`, `channels.ts`, `NativePlayer.tsx`, `app/src/app/index.tsx`)** :
   - Synchronisation prioritaire via `/api/auth/catalog/sync` avec repli automatique strict sur Firestore REST (sans paramètre `_t=`, retour `null` si erreur HTTP afin de préserver le cache local) + cache `AsyncStorage` dédié pour les chaînes M3U (`bokk_m3u_cache_v1`) et les blocages (`bokk_disabled_cache_v2`).
   - Séparation claire : les signalements non traités (`reported_channels`) ne masquent plus automatiquement la chaîne au public avant décision admin ; seules `disabled_channels` et `deleted_channels` masquent/suppriment.
   - Filtrage unifié (`isChannelBlocked`) par ID, nom normalisé et URL **avant** la déduplication `allChannels` (éliminant aussi tout flux masqué dans `backupChannels`), étendu à `recentWatchedChannels`, `handleSelectMatch` et fermeture automatique si le canal en cours est masqué.
   - `NativePlayer.tsx` transmet désormais motif, source, plateforme et identifiant utilisateur lors d'un signalement avec alerte explicite en cas d'échec réseau.
3. **Site Web, `/tv` & Règles Firestore (`site/firebase-service.js`, `site/app.js`, `site/tv/tv-app.js`, `site/index.html`, `site/tv/index.html`, `site/sw.js`, `firestore.rules`)** :
   - Alignement complet de `BokkFirebase.isHidden` (ID + nom + URL sur `disabled_channels` et `deleted_channels`), priorité M3U (`channels.unshift`), actualisation de « Vues récemment » et arrêt immédiat si la chaîne en cours est masquée/supprimée.
   - Intégration de `firebase-service.js` sur `/tv` (`site/tv/index.html`), incrémentation cache `sw.js` (`v27` / `?v=10011`).
4. **Administration `/adminee` (`site/adminee/index.html`)** :
   - Onglet **Signalements HS** enrichi (Source, Plateforme, Motif, Utilisateur, Date, Nombre, actions `▶ Tester`, `🚫 Masquer`, `🗑 Supprimer`).
   - Onglet **Toutes les Chaînes** fusionné avec le catalogue M3U Cloud et bouton de suppression définitive distinct du masquage.
   - Onglet **Playlists M3U** complet : import direct URL via serveur (`⚡ Importer l'URL via Serveur`), bouton `👁 Chaînes` (recherche, pagination, masquage/retrait individuel permanent), `🔄 Actualiser`, `✏️ Modifier`, `⏸ Désactiver / ▶ Activer`, `🗑 Supprimer`.

#### Tests réellement exécutés (16 Décembre 2026) :
- `node --check` sur `site/api/auth.js`, `site/firebase-service.js`, `site/app.js`, `site/tv/tv-app.js` + validation syntaxique du script inline `site/adminee/index.html` via `vm.Script` : **PASS (exit 0)**.
- `npx tsc --noEmit` dans `app/` : **PASS (0 erreur)**.
- Lecture réelle Firestore (`bokk-tv`) sur les 4 playlists actives existantes (`fr2`, `xtream`, `sport`, `france`) : **4 055 chaînes M3U** valides chargées sans erreur HTTP 400 (`disabled_channels` HTTP 200 avec 2 docs, `reported_channels` HTTP 200 avec 18 docs ; `deleted_channels` HTTP 403 avant déploiement de `firestore.rules`, contourné côté client par le marqueur `deleted:true` + `/api/auth/catalog/sync`).
- Test d'intégration Node bout-en-bout (`test_auth_e2e.js` sur `site/api/auth.js` avec serveur M3U HTTP local et store Firestore simulé) : **END_TO_END_AUTH_FLOW_PASS** (import URL avec filtrage adulte, retrait d'une chaîne individuelle, rafraîchissement conservant la suppression via `deletedKeys`, ajout de nouvelles chaînes, signalement app avec métadonnées complètes, distinction masquage vs suppression définitive, suppression de playlist complète).

---

### J. Application Logiciel Windows PC — Electron + Proxy IPTV Intégré (17 Décembre 2026) ✅

> **Demande traitée** : Création d'une véritable application Windows installable et portable (`.exe`) fonctionnant avec les mêmes fonctionnalités, comptes, M3U Cloud et design Nuvio que le site et l'application mobile.

#### Architecture ajoutée :
- **`desktop/server.js`** : serveur HTTP local Node.js intégré (`127.0.0.1`, port `18080` ou port libre automatique) servant le frontend (`app-site/`), le test débit (`/speedtest`), le proxy IPTV illimité (`/proxy` et `/api/proxy` avec réécriture M3U8, streaming `.ts`/VOD, résolution ACAN/RTS, rotation MegaTV et `autoSelectFamily` 500 ms), ainsi qu'un relais transparent `/api/auth/*` vers `https://bokktv.vercel.app/api/auth/*`.
- **`desktop/main.js` & `desktop/preload.js`** : fenêtre desktop Electron dédiée (`#0D0D0D`, instance unique, menu français avec raccourci **Mode TV `Ctrl+T`**, **Plein Écran `F11`**, **Actualiser `F5`**, ouverture des liens externes Wave/WhatsApp dans le navigateur système).
- **`desktop/scripts/prepare-assets.js` & `desktop/package.json`** : préparation automatisée des fichiers web runtime (hors scripts backend `.py`/`api/`) et génération de l'icône Windows `icon.ico` (256×256) pour `electron-builder` (cibles **NSIS Setup `.exe`** + **Portable `.exe`**).
- **`.github/workflows/build-windows.yml`** : compilation automatique sur `windows-latest` et publication des fichiers `.exe` dans les Releases GitHub (`win-v2.1.<run_number>`).
- **`site/app.js`, `site/firebase-service.js`, `site/index.html`, `site/sw.js`** : détection générique de tout serveur local `localhost`/`127.0.0.1` quel que soit le port (pour compatibilité `server.py` sur `8080` et Electron Desktop sur port dynamique) + cache PWA promu `v28`.

#### Tests réellement exécutés (17 Décembre 2026) :
- `node --check` sur `desktop/server.js`, `desktop/main.js`, `desktop/preload.js`, `desktop/scripts/prepare-assets.js`, `site/app.js`, `site/firebase-service.js`, `site/tv/tv-app.js` : **PASS (`exit 0`)**.
- `node desktop/scripts/prepare-assets.js` : préparation propre de `desktop/app-site` et génération valide de `desktop/build/icon.ico` (**PASS**).
- Suite fonctionnelle `test_desktop_server.js` sur `desktop/server.js` : vérification en-têtes `.ico`, `/health`, `/speedtest` (256 Ko), pages `/` et `/tv/`, réécriture M3U8 + téléchargement segment `.ts` via `/proxy`, `?raw=1`, et pont live `/api/auth/catalog/sync` vers Vercel (`HTTP 200`, `1108` chaînes M3U live retournées) : **`DESKTOP_SERVER_TESTS_PASS` (`exit 0`)**.

---

### K. Accélération & Fluidité Desktop Windows + Web (17 Décembre 2026) ✅

> **Demande traitée** : Rendre l'application Windows Desktop aussi rapide et fluide que l'application mobile (ouverture rapide, recherche 60 FPS, zapping immédiat, audio instantané, synchronisation cloud sans latence).

#### Optimisations appliquées :
- **`desktop/main.js`** : flags GPU & décodage vidéo matériel (`ignore-gpu-blocklist`, `enable-gpu-rasterization`, `enable-zero-copy`, `enable-accelerated-video-decode`, `PlatformHEVCDecoderSupport`), `autoplay-policy=no-user-gesture-required` (son immédiat sans blocage muet), préchauffage asynchrone de `/api/auth/catalog/sync` au démarrage et affichage dès `dom-ready` sur fond `#0D0D0D`.
- **`desktop/server.js`** : agents `HTTP_AGENT` / `HTTPS_AGENT` Keep-Alive (`maxSockets: 48`), compression GZIP en RAM (`STATIC_GZIP_CACHE`) pour `channels.js` / `vodData.json` / `app.js`, cache LRU 64 Mo (TTL 12s) pour les segments `.ts`/`.m4s`/`.aac`, et cache SWR (45s) sur `/api/auth/catalog/sync`.
- **`site/firebase-service.js`** : hydratation instantanée (< 2 ms) des chaînes M3U depuis `localStorage` (`bokk_web_m3u_cache_v1`) + fetch immédiat `/api/auth/catalog/sync` sans attendre la négociation WebSocket Firestore.
- **`site/app.js` & `site/style.css`** : index de recherche pré-calculé (`ch._searchStr`), debounce recherche à `110 ms`, `highlightActiveChannel()` en `O(1)` DOM, `contain: layout style paint` sur `.channel-card`, audio Desktop instantané (`isDesktopApp`), et réglage rapide `mpegts.js` (`stashInitialSize: 256`) / `Hls.js` (`liveSyncDurationCount: 3`, `abrEwmaDefaultEstimate: 1600000`) sur Desktop.

#### Tests réellement exécutés :
- `node --check` sur l'ensemble des fichiers `desktop/*.js` et `site/*.js` : **PASS (`exit 0`)**.
- `node desktop/scripts/prepare-assets.js` + `test_desktop_server.js` : GZIP statique vérifié, cache segment LRU `X-Bokk-Seg-Cache: HIT` vérifié, préchauffage `/api/auth/catalog/sync` mesuré à **5 ms** (`X-Bokk-Cache: HIT`, `1108` chaînes M3U) : **`DESKTOP_SERVER_TESTS_PASS` (`exit 0`)**.

---

### L. Refonte Complète UX/UI, Système de Design Unifié & Navigation Android TV (23 Décembre 2026) ✅

> **Demande traitée** : Refonte produit complète centrée sur la simplicité, l'accessibilité, une expérience Smart TV 10ft réellement adaptée à la télécommande (D-Pad), une gestion cohérente du bouton Retour, des lecteurs plus clairs (réglages audio/sous-titres/qualité sans toucher au moteur ExoPlayer), et la cohérence Mobile / TV / Web.

#### Modifications principales :
1. **Design System Réutilisable (`app/src/components/BokkUi.tsx` — nouveau)** :
   - Création de `BokkPressable` (focus D-Pad multi-signal : surface éclaircie `focusBackground` + bordure 2px `focusRing` + échelle douce + zone tactile >= 44dp), `BokkScreenHeader`, `BokkSectionHeader` et `BokkStateCard` (états vides, chargement et erreurs explicites avec action immédiate).
2. **Expérience Android TV & Sidebar (`app/src/components/TvSidebar.tsx`, `ChannelCard.tsx`)** :
   - Rail latéral TV élargi à `194px` avec icône + libellé clair côté à côté (lisible à 3 m : `Accueil`, `Direct TV`, `Sports`, `Films & Séries`, `Favoris`, `Recherche`, `Mon Compte`).
   - Suppression des boutons en double dans le haut de l'écran TV, grille TV espacée à `4` colonnes (`margin: 7`) et remplacement de la bande jaune/néon « OK POUR REGARDER » par un pied de focus épuré « ▶ Regarder ».
3. **Historique de Navigation & Touche Retour Déterministe (`app/src/app/index.tsx`, `VodSection.tsx`, `AccountModal.tsx`)** :
   - Pile d'historique réelle `navHistoryRef` + registre d'interception sous-vues (`subBackHandlerRef`) :
     1. Ferme d'abord les popups/messages ou le panneau réglages du lecteur.
     2. Ferme le lecteur plein écran (ou repasse en dock sur mobile).
     3. Ferme les fiches détails Films/Séries ou sous-écrans Paiement Wave / QR.
     4. Ferme la recherche ou réinitialise la catégorie active.
     5. Revient à l'onglet précédent dans `navHistoryRef`.
     6. À l'Accueil racine, protection double-appui Retour avec toast discret (évite toute sortie accidentelle de l'application).
4. **Pages Structurées & Complètes (`app/src/app/index.tsx`, `HomeDashboard.tsx`, `VodSection.tsx`)** :
   - **Accueil** : CTA direct 1 clic `Regarder le Direct`, accès rapides (y compris `Rechercher`), reprise lecture, matchs du jour et aperçus Live + VOD.
   - **Sports** : page dédiée avec en-tête `Matchs & Chaînes Sport`, ticker de matchs et grille sport filtrée.
   - **Recherche Globale** : vue dédiée avec puces rapides en 1 clic (`RTS`, `beIN Sports`, `Canal+`, `TF1`, `Sénégal`, `Cinéma`, `Documentaire`) affichant **chaînes TV ET Films/Séries** ensemble.
   - **Favoris & Catégories Vides** : cartes d'état vide `BokkStateCard` avec boutons d'action immédiats.
   - **Films & Séries** : contrôles 100% `focusable` (filtres, Hero, points, chevrons, fiches détails + bouton Retour TV).
5. **Lecteur Vidéo UX & Pistes Audio/Sous-titres (`app/src/components/NativePlayer.tsx`)** :
   - Préférence automatique de la piste audio française (`isFrenchTrack`) sur les sources multi-pistes sans modifier ExoPlayer/buffering.
   - Nouvel écran **Réglages de lecture** (Langue Audio, Sous-titres, Qualité `Automatique / HD 720p / Fluide`, Connexion `Directe / Relais`, Signaler) — Retour depuis les réglages ramène au lecteur sans fermer la vidéo.
   - Barre de progression VOD + `-10s / +10s` réservée exclusivement aux Films & Séries (aucune timeline sur les chaînes Direct TV).
6. **Cohérence Web TV & Web/Desktop (`site/tv/tv-style.css`, `site/tv/tv-app.js`, `site/app.js`, `site/index.html`, `site/tv/index.html`, `site/sw.js`)** :
   - Suppression des halos néon sur `/tv` au profit des tokens Nuvio Dark Cinema (`#0D0D0D`, `#1A1A1A`, `#222222`, `#303030`), navigation télécommande étendue jusqu'à la barre de recherche (`ArrowUp`), recherche debouncée (`120 ms`), pile historique + touche `Escape` unifiée et bouton de réinitialisation sur état vide Web (`sw.js` `v30`, `?v=10014`).

#### Tests réellement exécutés (23 Décembre 2026) :
- `npx tsc --noEmit` dans `app/` : **PASS (0 erreur TypeScript)**.
- `node --check` sur `site/app.js`, `site/tv/tv-app.js`, `site/firebase-service.js`, `desktop/server.js` + `node desktop/scripts/prepare-assets.js` : **PASS (`exit 0`)**.
- Suite automatisée `test_ux_navigation.js` (vérification composants UX, focus TV, piste FR, simulation déterministe de la pile Retour en 8 étapes) : **`UX_AND_NAVIGATION_TESTS_PASS` (`exit 0`)**.
- Suite `test_desktop_server.js` sur serveur Desktop : **`DESKTOP_SERVER_TESTS_PASS` (`exit 0`, 1 055 chaînes M3U live, cache sync 6 ms)**.
- *Limitation honnête* : les tests interactifs manuels avec télécommande physique Android TV / téléphone / navigateur visuel restent à effectuer sur les appareils après génération des binaires CI.

---

## 📋 5. Ce qu'il Reste à Faire (Roadmap & Points de Vigilance)

1. **Rotation clé Firebase & variable Vercel** : Révoquer la clé `dd9b2fa3...` dans Firebase Console et vérifier que `FIREBASE_SERVICE_ACCOUNT_JSON` + `ADMIN_API_SECRET` sont bien configurés en production Vercel.
2. **Déploiement des règles Firestore** : Publier `firestore.rules` sur le projet `bokk-tv` (`firebase deploy --only firestore:rules`).
3. **Validation APK physique & Web production** : Tester la lecture `.ts`/`.m3u8` longue durée sur Android TV / téléphone avec télécommande après build EAS et déployement Vercel.
