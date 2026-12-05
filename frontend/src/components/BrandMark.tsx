import React from 'react';

export const BrandMark: React.FC<{ size?: number }> = ({ size = 28 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 32 32"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
  >
    <path
      d="M16 3L5 7.5V15.5C5 22.3 9.7 28.4 16 30C22.3 28.4 27 22.3 27 15.5V7.5L16 3Z"
      fill="#101722"
      stroke="#2DD4BF"
      strokeWidth="1.75"
      strokeLinejoin="round"
    />
    <path
      d="M9 16.5H12.5L14.5 11.5L17.5 21L19.5 16.5H23"
      stroke="#46C98A"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);
