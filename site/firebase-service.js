/**
 * BOKK TV — Firebase Cloud Firestore Service
 * Gestion en temps réel des signalements, désactivations et statut des chaînes
 */

(function () {
    'use strict';

    const firebaseConfig = {
        apiKey: "AIzaSyCjLE8JX5n2CrtEwvX-SyYnjVeEgHkQJyM",
        authDomain: "bokk-tv.firebaseapp.com",
        projectId: "bokk-tv",
        storageBucket: "bokk-tv.firebasestorage.app",
        messagingSenderId: "443418260603",
        appId: "1:443418260603:web:ab318434ec88dd8e599ede"
    };

    let db = null;
    let isInitialized = false;
    let reportedChannelsCache = new Set();
    let disabledChannelsCache = new Set();
    let reportedChannelNamesCache = new Set();
    let disabledChannelNamesCache = new Set();
    let disabledUrlsCache = new Set();
    let deletedChannelsCache = new Set();
    let deletedChannelNamesCache = new Set();
    let deletedUrlsCache = new Set();

    function getAuthApiBase() {
        try {
            if (typeof window !== 'undefined' && window.location && /^https?:/.test(window.location.protocol)) {
                if (window.location.port === '8080' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')) {
                    return 'https://bokktv.vercel.app/api/auth';
                }
                return `${window.location.origin}/api/auth`;
            }
        } catch (e) {}
        return 'https://bokktv.vercel.app/api/auth';
    }

    async function callAuthApi(path, method = 'GET', body = null, useAdminSecret = false) {
        const headers = { 'Cache-Control': 'no-cache' };
        if (body !== null) headers['Content-Type'] = 'application/json';
        if (useAdminSecret) {
            try {
                const sec = sessionStorage.getItem('bokk_admin_api_secret') || '';
                if (sec) headers['x-admin-secret'] = sec;
            } catch (e) {}
        }
        const res = await fetch(`${getAuthApiBase()}${path}`, {
            method,
            headers,
            body: body !== null ? JSON.stringify(body) : undefined
        });
        const data = await res.json().catch(() => ({}));
        return { ok: res.ok, status: res.status, data };
    }

    try {
        if (typeof firebase !== 'undefined' && !firebase.apps.length) {
            firebase.initializeApp(firebaseConfig);
            db = firebase.firestore();
            isInitialized = true;
            console.log('[BOKK TV] 🔥 Firebase Firestore initialisé !');
        } else if (typeof firebase !== 'undefined' && firebase.apps.length) {
            db = firebase.firestore();
            isInitialized = true;
        }
    } catch (e) {
        console.warn('[BOKK TV] Erreur initialisation Firebase:', e);
    }

    // ── Signalement de chaîne HS (via API serveur rate-limitée) ──
    async function reportBrokenChannel(channel, errorDetails = 'flux_indisponible') {
        if (!channel || !channel.id) return { success: false };
        reportedChannelsCache.add(String(channel.id));
        let reportedBy = 'Visiteur Web';
        try {
            const sub = typeof getCurrentSubscriber === 'function' ? getCurrentSubscriber() : null;
            if (sub && (sub.prenom || sub.phone || sub.id)) {
                reportedBy = `${sub.prenom || 'Abonné'} (${sub.phone || sub.id})`;
            }
        } catch (e) {}
        const platform = (typeof window !== 'undefined' && window.location && window.location.pathname && window.location.pathname.includes('/tv'))
            ? 'Web TV'
            : 'Site Web';
        const source = channel.playlistName || (channel.isM3u ? 'M3U Cloud' : (channel.group || channel.category || 'Catalogue BOKK'));
        try {
            const { ok, data } = await callAuthApi('/channels/report', 'POST', {
                channelId: String(channel.id),
                name: channel.name || 'Inconnue',
                group: channel.group || channel.category || 'Général',
                source,
                platform,
                reportedBy,
                url: channel.url || '',
                errorDetails
            });
            return { success: ok, ...data };
        } catch (err) {
            console.warn('[BOKK TV] Erreur API report:', err);
            return { success: false, error: err.message };
        }
    }

    async function getAdminMessages(phone = '', subId = '') {
        try {
            const q = `?phone=${encodeURIComponent(phone || '')}&subId=${encodeURIComponent(subId || '')}&_t=${Date.now()}`;
            const { ok, data } = await callAuthApi(`/messages${q}`, 'GET');
            return ok && Array.isArray(data.messages) ? data.messages : [];
        } catch (e) {
            return [];
        }
    }

    // ── Récupérer les signalements ──
    async function getReportedChannels() {
        if (!isInitialized || !db) return [];
        try {
            const snapshot = await db.collection('reported_channels')
                .orderBy('reportCount', 'desc')
                .limit(300)
                .get();

            const reports = [];
            snapshot.forEach(doc => reports.push({ id: doc.id, ...doc.data() }));
            return reports;
        } catch (err) {
            console.warn('[BOKK TV] Erreur lecture reports:', err);
            return [];
        }
    }

    // ── Supprimer un signalement ──
    async function deleteReport(channelId) {
        if (!channelId) return;
        reportedChannelsCache.delete(String(channelId));
        if (isInitialized && db) {
            try {
                await db.collection('reported_channels').doc(String(channelId)).delete();
            } catch (e) {}
        }
    }

    // ── DÉSACTIVER UNE CHAÎNE POUR TOUS LES UTILISATEURS (ADMIN) ──
    async function disableChannel(channelId, channelData = {}) {
        if (!channelId) return { success: false };
        const idStr = String(channelId);
        disabledChannelsCache.add(idStr);

        if (!isInitialized || !db) return { success: true, localOnly: true };

        try {
            await db.collection('disabled_channels').doc(idStr).set({
                channelId: channelId,
                name: channelData.name || '',
                group: channelData.group || '',
                disabledAt: firebase.firestore.FieldValue.serverTimestamp(),
                reason: channelData.reason || 'admin_disabled'
            });
            return { success: true };
        } catch (err) {
            console.warn('[BOKK TV] Erreur disableChannel:', err);
            return { success: false, error: err.message };
        }
    }

    // ── RÉACTIVER UNE CHAÎNE (ADMIN) ──
    async function enableChannel(channelId) {
        if (!channelId) return { success: false };
        const idStr = String(channelId);
        disabledChannelsCache.delete(idStr);

        if (!isInitialized || !db) return { success: true };

        try {
            await db.collection('disabled_channels').doc(idStr).delete();
            return { success: true };
        } catch (err) {
            console.warn('[BOKK TV] Erreur enableChannel:', err);
            return { success: false, error: err.message };
        }
    }

    // ── Récupérer la liste des chaînes désactivées ──
    async function getDisabledChannels() {
        if (!isInitialized || !db) return Array.from(disabledChannelsCache);

        try {
            const snapshot = await db.collection('disabled_channels').get();
            const list = [];
            snapshot.forEach(doc => {
                list.push(doc.id);
                disabledChannelsCache.add(doc.id);
            });
            return list;
        } catch (err) {
            console.warn('[BOKK TV] Erreur getDisabledChannels:', err);
            return Array.from(disabledChannelsCache);
        }
    }

    // ── Écouter les chaînes masquées & supprimées en temps réel ──
    function listenDisabledChannels(callback) {
        if (!isInitialized || !db) return () => {};

        let unsubDisabled = () => {};
        let unsubDeleted = () => {};

        const emitUpdate = () => {
            if (typeof callback === 'function') {
                callback(Array.from(new Set([...disabledChannelsCache, ...deletedChannelsCache])));
            }
        };

        try {
            unsubDisabled = db.collection('disabled_channels').onSnapshot(snapshot => {
                const disabledIds = new Set();
                const disabledNames = new Set();
                const disabledUrls = new Set();
                snapshot.forEach(doc => {
                    const d = doc.data() || {};
                    disabledIds.add(String(doc.id));
                    if (d.channelId !== undefined && d.channelId !== null) disabledIds.add(String(d.channelId));
                    if (d.name) disabledNames.add(String(d.name).toLowerCase().trim());
                    if (d.url) disabledUrls.add(String(d.url).trim());
                });
                disabledChannelsCache = disabledIds;
                disabledChannelNamesCache = disabledNames;
                disabledUrlsCache = disabledUrls;
                emitUpdate();
            }, err => console.warn(err));

            unsubDeleted = db.collection('deleted_channels').onSnapshot(snapshot => {
                const delIds = new Set();
                const delNames = new Set();
                const delUrls = new Set();
                snapshot.forEach(doc => {
                    const d = doc.data() || {};
                    delIds.add(String(doc.id));
                    if (d.channelId !== undefined && d.channelId !== null) delIds.add(String(d.channelId));
                    if (d.name) delNames.add(String(d.name).toLowerCase().trim());
                    if (d.url) delUrls.add(String(d.url).trim());
                });
                deletedChannelsCache = delIds;
                deletedChannelNamesCache = delNames;
                deletedUrlsCache = delUrls;
                emitUpdate();
            }, err => console.warn(err));
        } catch (e) {}

        return () => {
            try { unsubDisabled(); } catch (e) {}
            try { unsubDeleted(); } catch (e) {}
        };
    }

    // ── Écouter les signalements en temps réel ──
    function listenToReportedChannels(callback) {
        if (!isInitialized || !db) return () => {};

        try {
            return db.collection('reported_channels').onSnapshot(snapshot => {
                const reports = [];
                const repIds = new Set();
                const repNames = new Set();
                snapshot.forEach(doc => {
                    const d = doc.data() || {};
                    reports.push({ id: doc.id, ...d });
                    repIds.add(String(doc.id));
                    if (d.channelId !== undefined && d.channelId !== null) repIds.add(String(d.channelId));
                    if (d.name) repNames.add(String(d.name).toLowerCase().trim());
                });
                reportedChannelsCache = repIds;
                reportedChannelNamesCache = repNames;
                if (typeof callback === 'function') callback(reports);
            }, err => console.warn(err));
        } catch (e) {
            return () => {};
        }
    }


    // ── GESTION DES ABONNÉS / IDENTIFIANTS UNIQUE (ID) BASÉS SUR LE NUMÉRO ──

    /**
     * Valide et normalise un numéro de téléphone (Sénégal ou International)
     * Règle anti-chiffres au hasard et calcul direct de l'ID BOKK TV
     */
    function validateAndFormatPhone(raw) {
        if (!raw) return { valid: false, error: 'Numéro de téléphone requis.' };
        const trimmed = String(raw).trim();
        // Supprimer espaces, points, tirets, parenthèses
        let clean = trimmed.replace(/[\s\.\-\(\)]/g, '');
        if (clean.startsWith('00')) clean = '+' + clean.slice(2);

        // Détection format Sénégal
        let national = '';
        if (clean.startsWith('+221')) {
            national = clean.slice(4);
        } else if (clean.startsWith('221') && clean.length === 12) {
            national = clean.slice(3);
        } else if (/^(70|75|76|77|78)\d{7}$/.test(clean)) {
            national = clean;
        }

        if (national) {
            // Validation préfixe Sénégal : 70 (Expresso), 75 (Promobile), 76 (Free), 77 (Orange), 78 (Orange)
            if (!/^(70|75|76|77|78)\d{7}$/.test(national)) {
                return {
                    valid: false,
                    error: 'Numéro sénégalais invalide. Le numéro doit comporter 9 chiffres et commencer par 70, 75, 76, 77 ou 78.'
                };
            }
            // Détection de faux numéros (séries de chiffres identiques : 777777777, 000000000, 111111111)
            if (/^(\d)\1{8}$/.test(national) || /^7[0-8](\d)\1{6}$/.test(national)) {
                return { valid: false, error: 'Numéro non valide (suite de chiffres suspects ou répétitifs).' };
            }

            return {
                valid: true,
                isSenegal: true,
                national: national,
                e164: '+221' + national,
                display: national.replace(/(\d{2})(\d{3})(\d{2})(\d{2})/, '$1 $2 $3 $4'),
                id: 'BK-' + national
            };
        }

        // Format International avec indicatif (+) suivi de 8 à 15 chiffres valides
        if (/^\+[1-9]\d{7,14}$/.test(clean)) {
            const digits = clean.replace(/\D/g, '');
            if (/^(\d)\1{7,}$/.test(digits)) {
                return { valid: false, error: 'Numéro international non valide (chiffres répétés).' };
            }
            return {
                valid: true,
                isSenegal: false,
                national: digits,
                e164: clean,
                display: clean,
                id: 'BK-' + digits
            };
        }

        return {
            valid: false,
            error: 'Format invalide. Entrez un numéro sénégalais (ex: 77 123 45 67) ou international (+33...).'
        };
    }

    function generateSubscriberId(phoneVal) {
        if (phoneVal && phoneVal.id) return phoneVal.id;
        const num = Math.floor(1000 + Math.random() * 9000);
        return 'BK-' + num;
    }

    async function registerSubscriber(prenom, phone = '') {
        const cleanPrenom = (prenom || '').trim();
        if (!cleanPrenom) return { success: false, error: 'prenom_required' };

        const phoneVal = validateAndFormatPhone(phone);
        if (!phoneVal.valid) {
            return { success: false, error: phoneVal.error || 'phone_invalid' };
        }

        try {
            const { ok, data } = await callAuthApi('/subscriber/register', 'POST', {
                prenom: cleanPrenom,
                phone: phoneVal.e164 || phoneVal.national
            });
            if (!ok || !data?.subscriber) {
                return { success: false, error: data?.message || data?.error || 'Impossible de créer le compte' };
            }
            try {
                localStorage.setItem('bokk_subscriber', JSON.stringify(data.subscriber));
                localStorage.setItem('bokk_sub_id', data.subscriber.id);
            } catch (e) {}
            return { success: true, subscriber: data.subscriber, alreadyExists: !!data.alreadyExists, isNew: !!data.isNew };
        } catch (err) {
            return { success: false, error: err?.message || 'Erreur réseau' };
        }
    }

    async function loginSubscriber(idOrPhone) {
        const raw = (idOrPhone || '').trim();
        if (!raw) return { success: false, error: 'id_required' };

        try {
            const { ok, data } = await callAuthApi('/subscriber/login', 'POST', { idOrPhone: raw });
            if (!ok || !data?.subscriber) {
                return { success: false, error: data?.error || 'not_found' };
            }
            try {
                localStorage.setItem('bokk_subscriber', JSON.stringify(data.subscriber));
                localStorage.setItem('bokk_sub_id', data.subscriber.id);
            } catch (e) {}
            return { success: true, subscriber: data.subscriber };
        } catch (e) {
            return { success: false, error: e?.message || 'network_error' };
        }
    }

    function getCurrentSubscriber() {
        try {
            return JSON.parse(localStorage.getItem('bokk_subscriber') || 'null');
        } catch (e) {
            return null;
        }
    }

    function logoutSubscriber() {
        try {
            localStorage.removeItem('bokk_subscriber');
            localStorage.removeItem('bokk_sub_id');
        } catch (e) {}
    }

    function formatFirestoreTimestamp(val) {
        if (!val) return '';
        try {
            if (typeof val.toDate === 'function') return val.toDate().toISOString();
            if (val instanceof Date) return val.toISOString();
            if (typeof val === 'string') return val;
        } catch (e) {}
        return '';
    }

    async function renewSubscriber(id, days = 30) {
        if (!id || !isInitialized || !db) return { success: false };
        try {
            const docRef = db.collection('subscribers').doc(String(id));
            const doc = await docRef.get();
            if (!doc.exists) return { success: false, error: 'not_found' };

            const data = doc.data();
            let baseDate = new Date();
            if (data.expiresAt) {
                const curExp = (typeof data.expiresAt.toDate === 'function') ? data.expiresAt.toDate() : new Date(data.expiresAt);
                if (!isNaN(curExp.getTime()) && (curExp.getTime() > Date.now() || days < 0)) {
                    baseDate = curExp;
                }
            }
            const newExpiry = new Date(baseDate.getTime() + Number(days) * 24 * 60 * 60 * 1000);
            const nextStatus = newExpiry.getTime() <= Date.now() ? 'expired' : 'active';

            await docRef.update({
                expiresAt: firebase.firestore.Timestamp.fromDate(newExpiry),
                status: nextStatus,
                lastRenewedAt: firebase.firestore.FieldValue.serverTimestamp()
            });

            return { success: true, newExpiry: newExpiry.toISOString(), status: nextStatus };
        } catch (e) {
            return { success: false, error: e.message };
        }
    }

    async function updateSubscriberStatus(id, newStatus) {
        if (!id || !isInitialized || !db) return { success: false };
        try {
            await db.collection('subscribers').doc(String(id)).update({
                status: newStatus
            });
            return { success: true };
        } catch (e) {
            return { success: false, error: e.message };
        }
    }

    async function deleteSubscriber(id) {
        if (!id || !isInitialized || !db) return { success: false };
        try {
            await db.collection('subscribers').doc(String(id)).delete();
            return { success: true };
        } catch (e) {
            return { success: false, error: e.message };
        }
    }

    async function clearActiveSession(id) {
        if (!id || !isInitialized || !db) return { success: false };
        try {
            await db.collection('subscribers').doc(String(id)).update({
                activeSessionId: '',
                activeDeviceName: ''
            });
            return { success: true };
        } catch (e) {
            return { success: false, error: e.message };
        }
    }

    function listenSubscribers(callback) {
        if (!isInitialized || !db) return () => {};
        try {
            return db.collection('subscribers')
                .onSnapshot(snapshot => {
                    const list = [];
                    snapshot.forEach(doc => {
                        const d = doc.data() || {};
                        list.push({
                            id: doc.id,
                            prenom: d.prenom || '',
                            phone: d.phone || '',
                            createdAt: formatFirestoreTimestamp(d.createdAt),
                            expiresAt: formatFirestoreTimestamp(d.expiresAt),
                            status: d.status || 'active',
                            activeSessionId: d.activeSessionId || '',
                            activeDeviceName: d.activeDeviceName || '',
                            lastActiveAt: formatFirestoreTimestamp(d.lastActiveAt)
                        });
                    });
                    // Tri en mémoire par date décroissante
                    list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
                    if (typeof callback === 'function') callback(list);
                }, err => console.warn('[BOKK TV] Erreur listenSubscribers:', err));
        } catch (e) {
            console.warn('[BOKK TV] Exception listenSubscribers:', e);
            return () => {};
        }
    }

    function listenSubscriber(id, callback) {
        if (!id) return () => {};
        let stopped = false;
        const poll = async () => {
            if (stopped) return;
            try {
                const { ok, data } = await callAuthApi(`/subscriber/status?id=${encodeURIComponent(id)}&_t=${Date.now()}`, 'GET');
                if (ok && data && data.id && typeof callback === 'function') {
                    callback(data);
                }
            } catch (e) {}
        };
        poll();
        const timer = setInterval(poll, 15000);
        return () => { stopped = true; clearInterval(timer); };
    }

    async function getPaywallConfig() {
        if (!isInitialized || !db) return { paywallEnabled: false };
        try {
            const doc = await db.collection('app_config').doc('paywall').get();
            if (doc.exists) return doc.data();
            return { paywallEnabled: false };
        } catch (e) {
            return { paywallEnabled: false };
        }
    }

    async function setPaywallConfig(enabled) {
        if (!isInitialized || !db) return { success: false };
        try {
            await db.collection('app_config').doc('paywall').set({
                paywallEnabled: !!enabled,
                updatedAt: firebase.firestore.FieldValue.serverTimestamp()
            }, { merge: true });
            return { success: true };
        } catch (e) {
            return { success: false, error: e.message };
        }
    }

    // ── GESTION DES PLAYLISTS M3U ADMIN (AJOUT DE NOUVELLES CHAÎNES) ──

    async function saveM3uPlaylist(name, url, channels) {
        if (!isInitialized || !db) return { success: false, error: 'Firebase non disponible' };
        if (!channels || !channels.length) return { success: false, error: 'Aucune chaîne à sauvegarder' };

        try {
            const playlistId = 'm3u_' + Date.now();
            const cleanName = (name || 'Playlist M3U').trim();
            const cleanUrl = (url || '').trim();

            // 1. Sauvegarder la métadonnée de la playlist
            await db.collection('m3u_playlists').doc(playlistId).set({
                id: playlistId,
                name: cleanName,
                url: cleanUrl,
                channelCount: channels.length,
                enabled: true,
                createdAt: firebase.firestore.FieldValue.serverTimestamp(),
                updatedAt: firebase.firestore.FieldValue.serverTimestamp()
            });

            // 2. Sauvegarder les chaînes par morceaux de 200 (lots de 5) pour fiabilité sur gros fichiers M3U (< 1MB/doc)
            const CHUNK_SIZE = 200;
            const totalChunks = Math.ceil(channels.length / CHUNK_SIZE);
            const tasks = [];
            for (let i = 0; i < channels.length; i += CHUNK_SIZE) {
                const chunk = channels.slice(i, i + CHUNK_SIZE);
                const chunkIdx = Math.floor(i / CHUNK_SIZE);
                tasks.push(() =>
                    db.collection('m3u_playlists').doc(playlistId)
                      .collection('chunks').doc(String(chunkIdx))
                      .set({
                          chunkIndex: chunkIdx,
                          channelsJson: JSON.stringify(chunk)
                      })
                );
            }
            for (let b = 0; b < tasks.length; b += 5) {
                await Promise.all(tasks.slice(b, b + 5).map(fn => fn()));
            }
            console.log(`[BOKK TV] 💾 Playlist M3U enregistrée: "${cleanName}" (${channels.length} chaînes en ${totalChunks} lots)`);
            return { success: true, playlistId: playlistId, channelCount: channels.length };
        } catch (err) {
            console.error('[BOKK TV] Erreur saveM3uPlaylist:', err);
            return { success: false, error: err.message };
        }
    }

    async function getM3uPlaylists() {
        if (!isInitialized || !db) return [];
        try {
            const snapshot = await db.collection('m3u_playlists').get();
            const list = [];
            snapshot.forEach(doc => {
                const d = doc.data() || {};
                list.push({
                    id: doc.id,
                    name: d.name || 'Playlist',
                    url: d.url || '',
                    channelCount: d.channelCount || 0,
                    enabled: d.enabled !== false,
                    createdAt: formatFirestoreTimestamp(d.createdAt),
                    updatedAt: formatFirestoreTimestamp(d.updatedAt)
                });
            });
            list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
            return list;
        } catch (err) {
            console.warn('[BOKK TV] Erreur getM3uPlaylists:', err);
            return [];
        }
    }

    async function toggleM3uPlaylist(playlistId, enabled) {
        if (!playlistId || !isInitialized || !db) return { success: false };
        try {
            await db.collection('m3u_playlists').doc(String(playlistId)).update({
                enabled: !!enabled,
                updatedAt: firebase.firestore.FieldValue.serverTimestamp()
            });
            return { success: true };
        } catch (err) {
            return { success: false, error: err.message };
        }
    }

    async function deleteM3uPlaylist(playlistId) {
        if (!playlistId || !isInitialized || !db) return { success: false };
        try {
            // Supprimer les chunks
            const chunksSnap = await db.collection('m3u_playlists').doc(String(playlistId)).collection('chunks').get();
            const delPromises = [];
            chunksSnap.forEach(cd => delPromises.push(cd.ref.delete()));
            await Promise.all(delPromises);

            // Supprimer le doc parent
            await db.collection('m3u_playlists').doc(String(playlistId)).delete();
            return { success: true };
        } catch (err) {
            return { success: false, error: err.message };
        }
    }

    function listenM3uPlaylists(callback) {
        if (!isInitialized || !db) return () => {};
        try {
            return db.collection('m3u_playlists')
                .onSnapshot(snapshot => {
                    const list = [];
                    snapshot.forEach(doc => {
                        const d = doc.data() || {};
                        list.push({
                            id: doc.id,
                            name: d.name || 'Playlist',
                            url: d.url || '',
                            channelCount: d.channelCount || 0,
                            enabled: d.enabled !== false,
                            createdAt: formatFirestoreTimestamp(d.createdAt),
                            updatedAt: formatFirestoreTimestamp(d.updatedAt)
                        });
                    });
                    list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
                    if (typeof callback === 'function') callback(list);
                }, err => console.warn('[BOKK TV] Erreur listenM3uPlaylists:', err));
        } catch (e) {
            return () => {};
        }
    }

    async function getActiveM3uChannels() {
        const ADULT_RE = /(\bxxx\b|\bporn|\bporno|\bfor adults|\badult\b|\b18\+|\berotic|\bbrazzers|\bdorcel|\bhustler|\bplayboy|\bsex story|\bhow to have sex)/i;

        // Fallback serveur si Firestore client indisponible
        if (!isInitialized || !db) {
            try {
                const { ok, data } = await callAuthApi('/catalog/sync', 'GET');
                return ok && Array.isArray(data.m3uChannels) ? data.m3uChannels : [];
            } catch (e) {
                return [];
            }
        }

        try {
            const playlistsSnap = await db.collection('m3u_playlists').where('enabled', '==', true).get();
            if (playlistsSnap.empty) return [];

            const sortedDocs = [];
            playlistsSnap.forEach(doc => sortedDocs.push(doc));
            sortedDocs.sort((a, b) => {
                const ta = a.data()?.createdAt?.toMillis ? a.data().createdAt.toMillis() : 0;
                const tb = b.data()?.createdAt?.toMillis ? b.data().createdAt.toMillis() : 0;
                return tb - ta;
            });

            const playlistResults = await Promise.all(
                sortedDocs.map(async doc => {
                    const meta = doc.data() || {};
                    const playlistId = doc.id;
                    const playlistName = meta.name || 'M3U Cloud';
                    const deletedSet = new Set(
                        (Array.isArray(meta.deletedKeys) ? meta.deletedKeys : [])
                            .map(k => String(k || '').toLowerCase().trim())
                            .filter(Boolean)
                    );
                    const cs = await doc.ref.collection('chunks').limit(30).get();
                    const chunkDocs = [];
                    cs.forEach(cd => chunkDocs.push(cd.data() || {}));
                    chunkDocs.sort((a, b) => Number(a.chunkIndex ?? 0) - Number(b.chunkIndex ?? 0));

                    const list = [];
                    chunkDocs.forEach(data => {
                        if (!data || !data.channelsJson) return;
                        try {
                            const parsed = JSON.parse(data.channelsJson);
                            if (Array.isArray(parsed)) {
                                parsed.forEach(c => {
                                    if (!c || !c.name || !c.url) return;
                                    if (ADULT_RE.test(`${c.name} ${c.group || ''}`)) return;
                                    const sigUrl = `url:${String(c.url || '').trim().toLowerCase()}`;
                                    const sigName = `name:${String(c.name || '').toLowerCase().trim()}`;
                                    if (deletedSet.has(sigUrl) || deletedSet.has(sigName)) return;
                                    list.push({
                                        ...c,
                                        id: c.id || `m3u_${playlistId}_${list.length}`,
                                        category: c.category || 'tous',
                                        group: c.group || playlistName,
                                        isM3u: true,
                                        playlistId,
                                        playlistName
                                    });
                                });
                            }
                        } catch (e) {}
                    });
                    return list;
                })
            );

            return playlistResults.flat();
        } catch (err) {
            console.warn('[BOKK TV] Erreur getActiveM3uChannels:', err);
            try {
                const { ok, data } = await callAuthApi('/catalog/sync', 'GET');
                return ok && Array.isArray(data.m3uChannels) ? data.m3uChannels : [];
            } catch (e) {
                return [];
            }
        }
    }

    function applySyncBuckets(data) {
        if (!data) return;
        const mergeIntoSet = (targetSet, arr) => {
            if (Array.isArray(arr)) arr.forEach(x => { if (x) targetSet.add(String(x)); });
        };
        if (data.disabled) {
            const dIds = new Set(); const dNames = new Set(); const dUrls = new Set();
            mergeIntoSet(dIds, data.disabled.ids);
            if (Array.isArray(data.disabled.names)) data.disabled.names.forEach(n => dNames.add(String(n).toLowerCase().trim()));
            if (Array.isArray(data.disabled.urls)) data.disabled.urls.forEach(u => dUrls.add(String(u).trim()));
            disabledChannelsCache = dIds;
            disabledChannelNamesCache = dNames;
            disabledUrlsCache = dUrls;
        }
        if (data.deleted) {
            const delIds = new Set(); const delNames = new Set(); const delUrls = new Set();
            mergeIntoSet(delIds, data.deleted.ids);
            if (Array.isArray(data.deleted.names)) data.deleted.names.forEach(n => delNames.add(String(n).toLowerCase().trim()));
            if (Array.isArray(data.deleted.urls)) data.deleted.urls.forEach(u => delUrls.add(String(u).trim()));
            deletedChannelsCache = delIds;
            deletedChannelNamesCache = delNames;
            deletedUrlsCache = delUrls;
        }
    }

    function listenActiveM3uChannels(callback) {
        const M3U_CACHE_KEY = 'bokk_web_m3u_cache_v1';
        let lastSig = '';
        const emit = (list, saveCache = false) => {
            if (!Array.isArray(list)) return;
            const sig = `${list.length}:${list[0]?.id || ''}:${list[list.length - 1]?.id || ''}`;
            if (sig === lastSig) return;
            lastSig = sig;
            if (saveCache) {
                try {
                    localStorage.setItem(M3U_CACHE_KEY, JSON.stringify(list.slice(0, 3500)));
                } catch (e) {}
            }
            if (typeof callback === 'function') callback(list);
        };

        // 1) Rendu instantané (<2ms) depuis cache local si disponible
        try {
            const raw = localStorage.getItem(M3U_CACHE_KEY);
            if (raw) {
                const cached = JSON.parse(raw);
                if (Array.isArray(cached) && cached.length > 0) emit(cached, false);
            }
        } catch (e) {}

        // 2) Synchro ultra-rapide via /api/auth/catalog/sync (préchauffé en RAM sur Desktop)
        callAuthApi('/catalog/sync', 'GET').then(({ ok, data }) => {
            if (ok && data) {
                applySyncBuckets(data);
                if (Array.isArray(data.m3uChannels)) emit(data.m3uChannels, true);
            }
        }).catch(() => {});

        if (!isInitialized || !db) return () => {};
        try {
            return db.collection('m3u_playlists').onSnapshot(async () => {
                const channels = await getActiveM3uChannels();
                emit(channels, true);
            }, err => console.warn('[BOKK TV] Erreur listenActiveM3uChannels:', err));
        } catch (e) {
            return () => {};
        }
    }

    // ── Gestion des Déclarations de Paiements Wave (via API serveur sécurisée) ──
    async function submitPaymentClaim(claimData) {
        try {
            const subId = String(claimData.subscriberId || '').trim();
            const payer = String(claimData.payerPhone || '').trim();
            if (!subId) return { success: false, error: 'Compte BOKK TV requis' };
            if (!payer) return { success: false, error: 'Numéro Wave payeur requis' };

            const { ok, data } = await callAuthApi('/payments/legacy-claim', 'POST', {
                subscriberId: subId,
                subscriberName: claimData.subscriberName || '',
                payerPhone: payer,
                plan: claimData.plan || '1m',
                txId: (claimData.txId || claimData.waveRef || '').trim(),
            });
            return ok && data.success ? { success: true, claimId: data.claimId } : { success: false, error: data?.error || data?.message || 'Erreur réseau' };
        } catch (e) {
            console.error('[BOKK TV] Erreur submitPaymentClaim:', e);
            return { success: false, error: e.message };
        }
    }

    function listenPaymentClaims(callback) {
        if (!isInitialized || !db) return () => {};
        try {
            return db.collection('payment_claims')
                .onSnapshot(snapshot => {
                    const list = [];
                    snapshot.forEach(doc => {
                        const d = doc.data() || {};
                        list.push({
                            id: doc.id,
                            claimId: d.claimId || doc.id,
                            subscriberId: d.subscriberId || '',
                            subscriberName: d.subscriberName || '',
                            payerPhone: d.payerPhone || '',
                            plan: d.plan || '1m',
                            amount: d.amount || 3000,
                            days: d.days || 30,
                            txId: d.txId || '',
                            status: d.status || 'pending',
                            createdAt: formatFirestoreTimestamp(d.createdAt),
                            approvedAt: formatFirestoreTimestamp(d.approvedAt),
                            rejectedAt: formatFirestoreTimestamp(d.rejectedAt)
                        });
                    });
                    // Tri par date décroissante
                    list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
                    if (typeof callback === 'function') callback(list);
                }, err => console.warn('[BOKK TV] Erreur listenPaymentClaims:', err));
        } catch (e) {
            console.warn('[BOKK TV] Exception listenPaymentClaims:', e);
            return () => {};
        }
    }

    async function approvePaymentClaim(claimId, subscriberId, days = 30) {
        if (!claimId || !isInitialized || !db) return { success: false };
        try {
            const renewRes = await renewSubscriber(subscriberId, days);
            if (!renewRes.success) {
                console.warn('[BOKK TV] Erreur renewSubscriber dans approvePaymentClaim:', renewRes.error);
            }

            await db.collection('payment_claims').doc(String(claimId)).update({
                status: 'approved',
                approvedAt: firebase.firestore.FieldValue.serverTimestamp()
            });

            return { success: true };
        } catch (e) {
            console.error('[BOKK TV] Erreur approvePaymentClaim:', e);
            return { success: false, error: e.message };
        }
    }

    async function rejectPaymentClaim(claimId, reason = '') {
        if (!claimId || !isInitialized || !db) return { success: false };
        try {
            await db.collection('payment_claims').doc(String(claimId)).update({
                status: 'rejected',
                rejectedAt: firebase.firestore.FieldValue.serverTimestamp(),
                rejectReason: reason
            });
            return { success: true };
        } catch (e) {
            return { success: false, error: e.message };
        }
    }

    window.BokkFirebase = {
        isReady: () => isInitialized,
        getAdminMessages: getAdminMessages,
        reportBroken: reportBrokenChannel,
        getReports: getReportedChannels,
        deleteReport: deleteReport,
        listenReports: listenToReportedChannels,
        disableChannel: disableChannel,
        enableChannel: enableChannel,
        getDisabledChannels: getDisabledChannels,
        listenDisabledChannels: listenDisabledChannels,
        isDisabled: (id) => disabledChannelsCache.has(String(id)) || deletedChannelsCache.has(String(id)),
        isReported: (id) => reportedChannelsCache.has(String(id)),
        isHidden: (chOrId, optName) => {
            const isObj = chOrId && typeof chOrId === 'object';
            const idStr = isObj ? String(chOrId.id ?? '').trim() : String(chOrId || '').trim();
            const cleanName = String((isObj ? chOrId.name : optName) || '').toLowerCase().trim();
            const urlStr = isObj && chOrId.url ? String(chOrId.url).trim() : '';
            if (idStr && (disabledChannelsCache.has(idStr) || deletedChannelsCache.has(idStr))) return true;
            if (cleanName && (disabledChannelNamesCache.has(cleanName) || deletedChannelNamesCache.has(cleanName))) return true;
            if (urlStr && (disabledUrlsCache.has(urlStr) || deletedUrlsCache.has(urlStr))) return true;
            return false;
        },

        // Gestion des abonnés & ID
        validatePhone: validateAndFormatPhone,
        registerSubscriber: registerSubscriber,
        loginSubscriber: loginSubscriber,
        getCurrentSubscriber: getCurrentSubscriber,
        logoutSubscriber: logoutSubscriber,
        renewSubscriber: renewSubscriber,
        updateSubscriberStatus: updateSubscriberStatus,
        deleteSubscriber: deleteSubscriber,
        clearActiveSession: clearActiveSession,
        listenSubscribers: listenSubscribers,
        listenSubscriber: listenSubscriber,
        getPaywallConfig: getPaywallConfig,
        setPaywallConfig: setPaywallConfig,

        // Gestion des réclamations de paiements Wave (Option C)
        submitPaymentClaim: submitPaymentClaim,
        listenPaymentClaims: listenPaymentClaims,
        approvePaymentClaim: approvePaymentClaim,
        rejectPaymentClaim: rejectPaymentClaim,

        // Gestion des playlists M3U Admin
        saveM3uPlaylist: saveM3uPlaylist,
        getM3uPlaylists: getM3uPlaylists,
        toggleM3uPlaylist: toggleM3uPlaylist,
        deleteM3uPlaylist: deleteM3uPlaylist,
        listenM3uPlaylists: listenM3uPlaylists,
        getActiveM3uChannels: getActiveM3uChannels,
        listenActiveM3uChannels: listenActiveM3uChannels
    };

})();
