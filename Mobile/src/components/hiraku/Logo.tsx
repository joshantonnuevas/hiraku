import React from 'react';
import Svg, { Path } from 'react-native-svg';

export function Logo({ size = 36 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64">
      <Path
        d="M7 4 L24 19.5 Q32 16.5 40 19.5 L57 4 L56.2 28 Q55.6 37 47.5 45.5 L37.5 57 Q32 62.5 26.5 57 L16.5 45.5 Q8.4 37 7.8 28 Z"
        fill="#fff"
        stroke="#2B2D33"
        strokeWidth={3}
        strokeLinejoin="round"
      />
      <Path d="M11.5 11 L21.5 21.2 L14 26.5 Z M52.5 11 L42.5 21.2 L50 26.5 Z" fill="#D9452B" />
      <Path
        d="M15 35 Q21.5 30.7 28.2 35.5 M49 35 Q42.5 30.7 35.8 35.5"
        fill="none"
        stroke="#D9452B"
        strokeWidth={3.4}
        strokeLinecap="round"
      />
      <Path
        d="M19.8 38.6 L26.4 39.6 M44.2 38.6 L37.6 39.6"
        fill="none"
        stroke="#2B2D33"
        strokeWidth={2.4}
        strokeLinecap="round"
      />
      <Path
        d="M26.6 21.8 L30.2 21.2 Q25.6 25.4 27 28.8 Q29.2 31.8 32.8 30.4 Q36.4 28.8 35.9 21.6 Q37.6 23.2 39 25.6"
        fill="none"
        stroke="#D9452B"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path d="M28.4 51.6 Q32 50 35.6 51.6 Q34.6 55.6 32 56.3 Q29.4 55.6 28.4 51.6 Z" fill="#2B2D33" />
    </Svg>
  );
}
