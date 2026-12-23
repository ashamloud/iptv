// ═══════════════════════════════════════════════════════════════
// BOKK TV — Sélecteur Intelligent de Chaînes pour une Rencontre
// Affiche les diffuseurs annoncés (multi-sources), le niveau de confiance
// (Confirmé / Probable / Non vérifié) et uniquement les chaînes réellement
// présentes dans la playlist BOKK TV active.
// ═══════════════════════════════════════════════════════════════

import React, { useMemo, useState } from 'react';
import {
  Modal,
  StyleSheet,
  View,
  Text,
  ScrollView,
  Pressable,
  Platform,
} from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { Channel } from '../data/channels';
import { MatchItem } from '../services/matches';
import { NUVIO_TOKENS } from '../constants/nuvioTheme';
import {
  ResolvedMatchChannel,
  resolveMatchChannelsAgainstPlaylist,
} from '../utils/matchChannelMatcher';

interface MatchChannelsModalProps {
  visible: boolean;
  match: MatchItem | null;
  visibleChannels: Channel[];
  onSelectChannel: (ch: Channel) => void;
  onClose: () => void;
}

export function MatchChannelsModal({
  visible,
  match,
  visibleChannels,
  onSelectChannel,
  onClose,
}: MatchChannelsModalProps) {
  const [focusedKey, setFocusedKey] = useState<string | null>(null);

  const resolvedList = useMemo<ResolvedMatchChannel[]>(() => {
    if (!match) return [];
    return resolveMatchChannelsAgainstPlaylist(match, visibleChannels);
  }, [match, visibleChannels]);

  if (!match) return null;

  const broadcasters = Array.isArray(match.broadcasters) ? match.broadcasters : [];

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          {/* ── EN-TÊTE RENCONTRE ── */}
          <View style={styles.headerRow}>
            <View style={styles.compBadge}>
              <Text style={styles.compText}>{match.competitionBadge || match.competition}</Text>
            </View>
            <View style={styles.statusWrap}>
              {match.isLive ? (
                <View style={styles.livePill}>
                  <View style={styles.liveDot} />
                  <Text style={styles.liveText}>{match.liveMinute || 'EN DIRECT'}</Text>
                </View>
              ) : (
                <Text style={styles.dateText}>
                  {match.date} • {match.time}
                </Text>
              )}
            </View>
            <Pressable
              focusable={true}
              onFocus={() => setFocusedKey('close')}
              onBlur={() => setFocusedKey((p) => (p === 'close' ? null : p))}
              onPress={onClose}
              style={[
                styles.closeBtn,
                focusedKey === 'close' && styles.btnFocusedLight,
              ]}
              accessibilityLabel="Fermer la fenêtre du match"
            >
              <Ionicons
                name="close"
                size={18}
                color={focusedKey === 'close' ? '#0F0F0F' : NUVIO_TOKENS.textPrimary}
              />
            </Pressable>
          </View>

          <View style={styles.teamsHeader}>
            <View style={styles.teamBlock}>
              <Image source={{ uri: match.teamA.logo }} style={styles.teamLogo} contentFit="contain" />
              <Text style={styles.teamName} numberOfLines={1}>
                {match.teamA.name}
              </Text>
            </View>
            <View style={styles.scoreBlock}>
              <Text style={styles.scoreVal}>{match.score || 'VS'}</Text>
            </View>
            <View style={styles.teamBlock}>
              <Image source={{ uri: match.teamB.logo }} style={styles.teamLogo} contentFit="contain" />
              <Text style={styles.teamName} numberOfLines={1}>
                {match.teamB.name}
              </Text>
            </View>
          </View>

          {/* ── DIFFUSEURS ANNONCÉS (MULTI-SOURCES) ── */}
          {broadcasters.length > 0 && (
            <View style={styles.broadcastersBox}>
              <Text style={styles.sectionMiniLabel}>
                DIFFUSEURS ANNONCÉS ({match.sources?.join(', ') || 'Programmes TV'})
              </Text>
              <View style={styles.broadcasterTags}>
                {broadcasters.slice(0, 6).map((b, i) => (
                  <View key={`${b.channelName}-${i}`} style={styles.broadcasterTag}>
                    <Text style={styles.broadcasterTagText}>
                      {b.channelName}
                      {b.territory ? ` (${b.territory})` : ''}
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          )}

          {/* ── CHAÎNES DISPONIBLES DANS LA PLAYLIST BOKK TV ── */}
          <ScrollView style={styles.listScroll} contentContainerStyle={styles.listContent}>
            <Text style={styles.sectionMiniLabel}>
              CHAÎNES DISPONIBLES DANS VOTRE PLAYLIST ({resolvedList.length})
            </Text>

            {resolvedList.length > 0 ? (
              resolvedList.map((item, idx) => {
                const key = `ch_${item.channel.id}`;
                const isFoc = focusedKey === key;
                const badgeBg =
                  item.confidence === 'confirmed'
                    ? '#1C3522'
                    : item.confidence === 'probable'
                    ? '#332A14'
                    : '#262626';
                const badgeColor =
                  item.confidence === 'confirmed'
                    ? NUVIO_TOKENS.success
                    : item.confidence === 'probable'
                    ? NUVIO_TOKENS.warning
                    : NUVIO_TOKENS.textMuted;

                return (
                  <Pressable
                    key={key}
                    focusable={true}
                    hasTVPreferredFocus={Platform.isTV && idx === 0}
                    onFocus={() => setFocusedKey(key)}
                    onBlur={() => setFocusedKey((p) => (p === key ? null : p))}
                    onPress={() => {
                      onSelectChannel(item.channel);
                      onClose();
                    }}
                    style={[
                      styles.channelRow,
                      isFoc && styles.channelRowFocused,
                    ]}
                  >
                    <View style={styles.chLogoBox}>
                      {item.channel.logo && item.channel.logo.startsWith('http') ? (
                        <Image
                          source={{ uri: item.channel.logo }}
                          style={styles.chLogoImg}
                          contentFit="contain"
                        />
                      ) : (
                        <Ionicons name="tv-outline" size={20} color={NUVIO_TOKENS.textMuted} />
                      )}
                    </View>

                    <View style={styles.chInfoCol}>
                      <Text
                        style={[styles.chName, isFoc && { color: '#0F0F0F' }]}
                        numberOfLines={1}
                      >
                        {item.channel.name}
                      </Text>
                      <Text
                        style={[styles.chReason, isFoc && { color: '#333333' }]}
                        numberOfLines={1}
                      >
                        {item.confidenceReason}
                        {item.streamCount > 1 ? ` • ${item.streamCount} flux` : ''}
                      </Text>
                    </View>

                    <View style={[styles.confBadge, { backgroundColor: badgeBg }]}>
                      <Text style={[styles.confBadgeText, { color: badgeColor }]}>
                        {item.confidenceLabel}
                      </Text>
                    </View>

                    <View style={[styles.playPill, isFoc && { backgroundColor: '#0F0F0F' }]}>
                      <Ionicons
                        name="play"
                        size={14}
                        color={isFoc ? '#F1F1F1' : '#0F0F0F'}
                      />
                    </View>
                  </Pressable>
                );
              })
            ) : (
              <View style={styles.emptyBox}>
                <Ionicons name="alert-circle-outline" size={28} color={NUVIO_TOKENS.warning} />
                <Text style={styles.emptyTitle}>
                  {broadcasters.length > 0
                    ? 'Aucune chaîne correspondante dans la playlist'
                    : 'Diffuseurs officiels non encore confirmés'}
                </Text>
                <Text style={styles.emptyDesc}>
                  {broadcasters.length > 0
                    ? `Ce match est annoncé sur ${broadcasters
                        .slice(0, 3)
                        .map((b) => b.channelName)
                        .join(', ')}, mais aucune de ces chaînes n'est active dans votre playlist actuelle.`
                    : 'Les grilles TV des diffuseurs pour cette rencontre ne sont pas encore publiées. Revenez plus proche du coup d’envoi.'}
                </Text>
              </View>
            )}
          </ScrollView>

          {!!match.checkedAt && (
            <Text style={styles.checkedFooter}>
              Vérifié multi-sources : {new Date(match.checkedAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}
            </Text>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: NUVIO_TOKENS.scrimStrong,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  card: {
    width: '100%',
    maxWidth: 620,
    maxHeight: '88%',
    backgroundColor: '#161616',
    borderRadius: 14,
    padding: 18,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 12,
  },
  compBadge: {
    backgroundColor: '#262626',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  compText: {
    color: NUVIO_TOKENS.textPrimary,
    fontSize: 11,
    fontWeight: '700',
  },
  statusWrap: {
    flex: 1,
    alignItems: 'center',
  },
  livePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: NUVIO_TOKENS.brandRed,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 6,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#FFFFFF',
  },
  liveText: {
    color: '#FFFFFF',
    fontSize: 10.5,
    fontWeight: '700',
  },
  dateText: {
    color: NUVIO_TOKENS.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#2A2A2A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnFocusedLight: {
    backgroundColor: '#F1F1F1',
  },
  teamsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#1E1E1E',
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
    marginBottom: 14,
  },
  teamBlock: {
    flex: 1,
    alignItems: 'center',
    gap: 6,
  },
  teamLogo: {
    width: 42,
    height: 42,
  },
  teamName: {
    color: NUVIO_TOKENS.textPrimary,
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'center',
  },
  scoreBlock: {
    paddingHorizontal: 14,
  },
  scoreVal: {
    color: NUVIO_TOKENS.textPrimary,
    fontSize: 20,
    fontWeight: '800',
  },
  broadcastersBox: {
    marginBottom: 12,
  },
  sectionMiniLabel: {
    color: NUVIO_TOKENS.textMuted,
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.7,
    marginBottom: 7,
  },
  broadcasterTags: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  broadcasterTag: {
    backgroundColor: '#242424',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
  },
  broadcasterTagText: {
    color: NUVIO_TOKENS.textSecondary,
    fontSize: 11.5,
    fontWeight: '600',
  },
  listScroll: {
    maxHeight: 310,
  },
  listContent: {
    paddingBottom: 6,
    gap: 8,
  },
  channelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#212121',
    borderRadius: 10,
    padding: 11,
    gap: 11,
  },
  channelRowFocused: {
    backgroundColor: '#F1F1F1',
    transform: [{ scale: 1.01 }],
  },
  chLogoBox: {
    width: 42,
    height: 36,
    borderRadius: 8,
    backgroundColor: '#141414',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  chLogoImg: {
    width: 34,
    height: 28,
  },
  chInfoCol: {
    flex: 1,
    minWidth: 0,
  },
  chName: {
    color: NUVIO_TOKENS.textPrimary,
    fontSize: 14,
    fontWeight: '700',
  },
  chReason: {
    color: NUVIO_TOKENS.textMuted,
    fontSize: 11.5,
    marginTop: 2,
  },
  confBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  confBadgeText: {
    fontSize: 10.5,
    fontWeight: '700',
  },
  playPill: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: '#F1F1F1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyBox: {
    backgroundColor: '#1E1E1E',
    borderRadius: 12,
    padding: 20,
    alignItems: 'center',
    gap: 8,
  },
  emptyTitle: {
    color: NUVIO_TOKENS.textPrimary,
    fontSize: 14.5,
    fontWeight: '700',
    textAlign: 'center',
  },
  emptyDesc: {
    color: NUVIO_TOKENS.textSecondary,
    fontSize: 12.5,
    lineHeight: 18,
    textAlign: 'center',
  },
  checkedFooter: {
    color: NUVIO_TOKENS.textMuted,
    fontSize: 11,
    textAlign: 'right',
    marginTop: 10,
  },
});

