import React from 'react';
import { View, Text, StyleSheet, ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { MotionFeedback } from './MotionFeedback';

interface BrandLogoProps {
  variant?: 'dark' | 'light';
  size?: 'sm' | 'md' | 'lg';
  showTagline?: boolean;
  style?: ViewStyle;
}

// Vector contours traced from the owner's selected YANA car/road/pin artwork.
// Circular transparent emblem; preserve the complete selected vector artwork.
const NAVY = 'M513,253 516,255 534,286 533,288 495,288 493,286Z M5,216 67,285 67,325 68,326 101,326 102,325 102,285 163,217 163,216 126,216 122,218 87,260 84,262 45,217 43,216Z M433,325 434,326 469,326 482,306 544,306 557,326 594,326 593,322 533,224 528,219 517,215 506,216 497,222Z M297,222 294,229 294,325 295,326 297,325 299,326 325,326 325,260 326,259 391,323 398,326 413,326 418,324 424,318 426,314 426,216 396,216 396,284 395,285 329,219 318,215 309,215 303,217Z M173,124 175,121 178,121 226,136 236,146 237,151 227,152 185,145 177,138 174,131Z M392,114 391,121 388,128 381,134 370,137 344,141 336,141 334,139 338,132 345,126 387,112 390,112Z M189,99 198,76 211,50 223,38 244,34 266,33 267,32 303,32 338,36 349,40 359,52 370,74 380,101 377,103 348,107 281,110 280,109 250,109 249,108 212,106 192,103 189,101Z M424,75 416,72 395,71 390,73 391,83 385,84 383,82 379,71 367,47 361,38 351,29 338,25 315,22 273,21 272,22 255,22 226,26 216,30 204,43 191,68 183,87 176,86 177,77 175,75 145,76 142,79 142,83 145,89 152,94 160,96 170,96 174,94 179,96 179,98 165,111 159,123 158,128 159,129 158,131 158,168 159,170 215,171 263,166 323,156 366,146 405,133 408,131 408,124 405,113 401,107 389,96 388,93 392,91 396,93 406,93 414,91 422,85 424,80Z';
const TEAL = 'M181,296 208,252 227,283 231,283 242,287 254,294 278,314 276,315 263,305 244,295 229,290 204,289 193,292 183,297Z M128,326 165,326 171,324 187,314 204,306 213,304 225,304 234,306 239,309 251,326 287,326 287,324 280,318 281,317 283,318 227,223 223,219 212,215 201,216 192,222Z M322,182 322,185 320,187 291,193 288,191 289,185 320,179Z M370,172 366,175 345,181 342,181 340,179 340,176 344,173 355,171 367,167Z M407,155 407,158 405,160 394,165 386,167 384,164 386,160 391,159 404,153Z M435,141 432,145 421,151 418,149 420,145 432,138Z M452,123 454,125 444,134 442,131Z M310,102 312,101 344,102 345,101 337,94 326,92 316,95Z M470,95 467,88 463,83 463,96 461,101 448,117 426,132 408,141 385,150 334,165 272,177 224,182 175,182 153,179 136,173 126,164 123,153 128,138 139,124 154,110 130,124 111,141 101,158 100,170 105,180 117,188 136,194 170,199 212,201 213,202 283,202 312,199 339,194 362,187 366,187 396,176 418,165 439,151 452,139 466,120 470,109Z M209,100 209,102 210,101 212,102 214,101 280,102 278,94 271,87 261,83 251,81 239,81 225,84 216,89 213,92Z M290,100 290,102 292,101 301,102 306,94 312,89 322,85 333,85 344,90 351,97 353,101 364,101 360,92 354,86 342,81 334,80 318,80 306,83 300,86 294,92Z M324,46 318,49 314,53 312,58 312,66 315,72 320,76 332,77 341,71 344,63 343,56 339,50 331,46Z M241,46 235,49 231,53 228,62 229,67 236,76 241,78 248,78 257,73 261,65 261,59 259,54 253,48 248,46Z M457,19 461,18 467,19 475,26 476,37 470,44 466,46 458,46 454,44 448,36 449,26Z M467,5 457,5 443,12 437,20 434,31 435,39 439,48 451,66 462,79 467,74 482,53 488,42 490,34 488,22 483,14 477,9Z';

export const BrandLogo: React.FC<BrandLogoProps> = ({
  variant = 'light',
  size = 'md',
  showTagline = true,
  style,
}) => {
  const diameter = { sm: 80, md: 112, lg: 160 }[size];
  const width = Math.round(diameter * 0.84);
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={showTagline ? 'YANA. Your journey, together.' : 'YANA'}
      style={[styles.container, style]}
    >
      <View
        testID="yana-round-emblem"
        style={[styles.emblem, {
          width: diameter,
          height: diameter,
          borderRadius: diameter / 2,
          borderColor: variant === 'dark' ? '#43D9CA' : '#009E95',
        }]}
      >
        <MotionFeedback kind="entrance" testID="motion-brand-artwork">
        <Svg width={width} height={width * 331 / 600} viewBox="0 0 600 331" accessible={false}>
          <Path d={NAVY} fill={variant === 'dark' ? '#FFFFFF' : '#06334D'} fillRule="evenodd" />
          <Path d={TEAL} fill={variant === 'dark' ? '#43D9CA' : '#009E95'} fillRule="evenodd" />
        </Svg>
        </MotionFeedback>
      </View>
      {showTagline && (
        <Text style={[styles.tagline, variant === 'dark' && styles.darkTagline, { fontSize: size === 'sm' ? 9 : size === 'lg' ? 15 : 11 }]}>
          Your journey, together.
        </Text>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: { alignSelf: 'flex-start', alignItems: 'center', flexShrink: 0 },
  emblem: { alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, backgroundColor: 'transparent' },
  darkTagline: { color: '#FFFFFF' },
  tagline: { color: '#06334D', fontWeight: '600', fontStyle: 'italic', marginTop: 3, textAlign: 'center' },
});
