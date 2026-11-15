import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Path, Rect, Circle } from 'react-native-svg';

export interface ReviewItem {
  id: string;
  authorName: string;
  rating: number;
  date: string;
  comment: string;
  tags?: string[];
}

interface ReviewsSectionProps {
  reviews?: ReviewItem[];
  onFindRidePress: () => void;
}

export function ReviewsSection({
  reviews = [],
  onFindRidePress,
}: ReviewsSectionProps) {
  const hasReviews = reviews.length > 0;

  return (
    <View style={styles.container}>
      {/* ── SECTION HEADER ── */}
      <View style={styles.header}>
        <View style={styles.titleRow}>
          <View style={styles.iconBadge}>
            <Ionicons name="star" size={17} color="#F59E0B" />
          </View>
          <Text style={styles.title}>Ratings & Reviews</Text>
        </View>
        {hasReviews && (
          <View style={styles.countBadge}>
            <Text style={styles.countText}>{reviews.length}</Text>
          </View>
        )}
      </View>

      {!hasReviews ? (
        /* ── EMPTY STATE WITH ILLUSTRATION ── */
        <View style={styles.emptyContainer}>
          {/* Soft SVG Illustration */}
          <Svg width={90} height={70} viewBox="0 0 100 80" style={styles.emptySvg}>
            <Rect x="15" y="10" width="70" height="50" rx="14" fill="#F1F5F9" />
            <Path
              d="M30 60 L24 72 L42 60 Z"
              fill="#F1F5F9"
            />
            <Circle cx="35" cy="35" r="4" fill="#94A3B8" />
            <Circle cx="50" cy="35" r="4" fill="#CBD5E1" />
            <Circle cx="65" cy="35" r="4" fill="#E2E8F0" />
            <Path
              d="M72 18 L76 26 L85 27 L78 33 L80 42 L72 37 L64 42 L66 33 L59 27 L68 26 Z"
              fill="#FBBF24"
              opacity={0.85}
              transform="scale(0.5) translate(40, -10)"
            />
          </Svg>

          <Text style={styles.emptyHeadline}>Your first review is on the way</Text>
          <Text style={styles.emptySubtext}>
            Complete a trip to start building trust and earning verified passenger ratings.
          </Text>

          <TouchableOpacity
            style={styles.findRideBtn}
            onPress={onFindRidePress}
            activeOpacity={0.8}
          >
            <Ionicons name="search-outline" size={15} color="#0F172A" />
            <Text style={styles.findRideBtnText}>Find a Ride</Text>
          </TouchableOpacity>
        </View>
      ) : (
        /* ── REVIEWS LIST ── */
        <View style={styles.reviewsList}>
          {reviews.map((rev) => (
            <View key={rev.id} style={styles.reviewCard}>
              <View style={styles.reviewHeader}>
                <View style={styles.authorAvatar}>
                  <Text style={styles.authorInitial}>
                    {rev.authorName.charAt(0).toUpperCase()}
                  </Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.authorName}>{rev.authorName}</Text>
                  <Text style={styles.reviewDate}>{rev.date}</Text>
                </View>
                <View style={styles.starRow}>
                  {Array.from({ length: 5 }).map((_, i) => (
                    <Ionicons
                      key={i}
                      name="star"
                      size={13}
                      color={i < rev.rating ? '#F59E0B' : '#E2E8F0'}
                    />
                  ))}
                </View>
              </View>
              <Text style={styles.commentText}>{rev.comment}</Text>
              {rev.tags && rev.tags.length > 0 && (
                <View style={styles.tagRow}>
                  {rev.tags.map((tag, idx) => (
                    <View key={idx} style={styles.tagPill}>
                      <Text style={styles.tagText}>{tag}</Text>
                    </View>
                  ))}
                </View>
              )}
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    padding: 16,
    marginHorizontal: 16,
    marginBottom: 14,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 2,
    borderWidth: 1,
    borderColor: '#F1F5F9',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  iconBadge: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: '#FEF3C7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0F172A',
    letterSpacing: -0.2,
  },
  countBadge: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
  },
  countText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
  },
  emptyContainer: {
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 8,
  },
  emptySvg: {
    marginBottom: 10,
  },
  emptyHeadline: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A',
    textAlign: 'center',
    letterSpacing: -0.15,
  },
  emptySubtext: {
    fontSize: 12.5,
    color: '#64748B',
    textAlign: 'center',
    marginTop: 4,
    lineHeight: 18,
    maxWidth: 290,
  },
  findRideBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#C7F36B',
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 14,
    marginTop: 14,
  },
  findRideBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0F172A',
  },
  reviewsList: {
    marginTop: 6,
  },
  reviewCard: {
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  reviewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 6,
  },
  authorAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#14B8A6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  authorInitial: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  authorName: {
    fontSize: 13.5,
    fontWeight: '600',
    color: '#0F172A',
  },
  reviewDate: {
    fontSize: 11,
    color: '#94A3B8',
  },
  starRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 1,
  },
  commentText: {
    fontSize: 12.5,
    color: '#334155',
    lineHeight: 18,
  },
  tagRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  tagPill: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
  },
  tagText: {
    fontSize: 11,
    color: '#64748B',
  },
});
