// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
export function Logo({ size = 40 }: { size?: number }) {
  return (
    <svg className="logo" width={size} height={size} viewBox="0 0 64 64" aria-hidden>
      <rect width="64" height="64" rx="13" fill="#0C1F14" />
      <rect x="13" y="20" width="38" height="26" rx="4" fill="none" stroke="#B5A17C" strokeWidth="2.5" />
      <path d="M14 22 L32 35 L50 22" fill="none" stroke="#B5A17C" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="32" cy="33" r="2.2" fill="#3D8B66" />
    </svg>
  )
}
