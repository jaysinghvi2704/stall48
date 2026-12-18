import { useState } from 'react';
import type { MenuItem } from '../shared/types.ts';

interface MenuArtworkProps {
  item: MenuItem;
  className?: string;
}

const SLUG_PHOTO_MAP: Record<string, string> = {
  'brownie-ice-cream': '/src/assets/images/menu_brownie_ice_cream_1797440238683.jpg',
  'cold-coffee': '/src/assets/images/menu_cold_coffee_1797440238946.jpg',
  'hot-cocoa': '/src/assets/images/menu_hot_cocoa_1797440235886.jpg',
  'mint-mojito-soda': '/src/assets/images/menu_mint_mojito_1797440239364.jpg',
  'khakra-pizza': '/src/assets/images/menu_khakra_pizza_1797440240162.jpg',
  'nachos-salsa-cheese-dip': '/src/assets/images/menu_nachos_salsa_cheese_1797440240016.jpg',
  'nachos-salsa-cheese': '/src/assets/images/menu_nachos_salsa_cheese_1797440240016.jpg',
};

function BespokeBeverageSvg({ slug }: { slug: string }) {
  switch (slug) {
    case 'hot-coffee':
      return (
        <div className="w-full h-full bg-gradient-to-br from-[#F7EDE2] via-[#EFE0CE] to-[#E6CEB5] flex items-center justify-center p-4">
          <svg viewBox="0 0 240 180" className="w-full h-full max-w-[220px]" aria-hidden="true">
            <ellipse cx="120" cy="146" rx="64" ry="12" fill="#D5B89A" />
            <path d="M72 68 h88 v46 c0 22 -18 34 -44 34 c-26 0 -44 -12 -44 -34 z" fill="#FFFDF9" stroke="#C79F79" strokeWidth="2.5" />
            <path d="M160 78 h14 c11 0 18 8 18 18 c0 11 -7 18 -18 18 h-14" fill="none" stroke="#FFFDF9" strokeWidth="7" strokeLinecap="round" />
            <path d="M160 78 h14 c11 0 18 8 18 18 c0 11 -7 18 -18 18 h-14" fill="none" stroke="#C79F79" strokeWidth="2.5" strokeLinecap="round" />
            <ellipse cx="116" cy="68" rx="44" ry="11" fill="#6F3E22" />
            <ellipse cx="116" cy="67" rx="37" ry="8" fill="#B67A4B" />
            <path d="M106 67 c4 -6 16 -6 20 0 c-4 5 -16 5 -20 0 z" fill="#FFF6EA" />
            <path d="M98 44 c-4 -8 6 -14 2 -22" fill="none" stroke="#B67A4B" strokeWidth="2.5" strokeLinecap="round" opacity="0.65" />
            <path d="M118 40 c-4 -9 6 -16 2 -24" fill="none" stroke="#B67A4B" strokeWidth="2.5" strokeLinecap="round" opacity="0.75" />
            <path d="M138 45 c-4 -8 5 -14 2 -21" fill="none" stroke="#B67A4B" strokeWidth="2.5" strokeLinecap="round" opacity="0.55" />
          </svg>
        </div>
      );
    case 'cold-cocoa':
      return (
        <div className="w-full h-full bg-gradient-to-br from-[#F3E5D8] via-[#E8CEB8] to-[#D9B193] flex items-center justify-center p-4">
          <svg viewBox="0 0 240 180" className="w-full h-full max-w-[220px]" aria-hidden="true">
            <ellipse cx="120" cy="154" rx="46" ry="9" fill="#BA8F6F" opacity="0.45" />
            <path d="M84 44 L94 148 Q120 156 146 148 L156 44 Z" fill="#4A2511" stroke="#F8EFE7" strokeWidth="3" />
            <path d="M88 64 L95 142 Q120 149 145 142 L152 64 Z" fill="#5D2F16" />
            <path d="M87 50 Q105 64 120 52 Q136 42 153 50 L150 72 Q134 62 120 74 Q103 65 89 72 Z" fill="#321608" opacity="0.5" />
            <ellipse cx="120" cy="44" rx="36" ry="9" fill="#8B5432" />
            <path d="M95 42 c0 -14 14 -19 25 -19 c11 0 25 5 25 19 z" fill="#FFF7EE" />
            <path d="M104 34 c8 -6 22 -6 30 0" fill="none" stroke="#4A2511" strokeWidth="3" strokeLinecap="round" />
            <rect x="132" y="14" width="6" height="42" rx="3" transform="rotate(14 132 14)" fill="#EA580C" />
            <rect x="98" y="82" width="14" height="14" rx="3" transform="rotate(18 98 82)" fill="#FFFDF9" opacity="0.22" />
            <rect x="122" y="96" width="15" height="15" rx="3" transform="rotate(-12 122 96)" fill="#FFFDF9" opacity="0.2" />
          </svg>
        </div>
      );
    case 'lemon-mojito-soda':
      return (
        <div className="w-full h-full bg-gradient-to-br from-[#FEF9C3] via-[#FEF08A] to-[#FDE047] flex items-center justify-center p-4">
          <svg viewBox="0 0 240 180" className="w-full h-full max-w-[220px]" aria-hidden="true">
            <ellipse cx="120" cy="156" rx="44" ry="8" fill="#CA8A04" opacity="0.25" />
            <path d="M86 38 L95 148 Q120 156 145 148 L154 38 Z" fill="#FFFFFF" fillOpacity="0.55" stroke="#FFFFFF" strokeWidth="3" />
            <path d="M90 60 L97 143 Q120 150 143 143 L150 60 Z" fill="#FEF08A" fillOpacity="0.85" />
            <circle cx="106" cy="122" r="4" fill="#FFFFFF" opacity="0.8" />
            <circle cx="132" cy="108" r="3" fill="#FFFFFF" opacity="0.8" />
            <circle cx="118" cy="92" r="3.5" fill="#FFFFFF" opacity="0.85" />
            <circle cx="110" cy="76" r="2.5" fill="#FFFFFF" opacity="0.8" />
            <circle cx="148" cy="40" r="18" fill="#EAB308" stroke="#FEF9C3" strokeWidth="3" />
            <circle cx="148" cy="40" r="13" fill="#FDE047" />
            <rect x="100" y="78" width="18" height="18" rx="4" transform="rotate(15 100 78)" fill="#FFFFFF" fillOpacity="0.6" />
            <rect x="122" y="102" width="18" height="18" rx="4" transform="rotate(-18 122 102)" fill="#FFFFFF" fillOpacity="0.55" />
            <rect x="108" y="14" width="6" height="96" rx="3" transform="rotate(-12 108 14)" fill="#16A34A" />
          </svg>
        </div>
      );
    case 'mint-mojito-sprite':
      return (
        <div className="w-full h-full bg-gradient-to-br from-[#DCFCE7] via-[#BBF7D0] to-[#86EFAC] flex items-center justify-center p-4">
          <svg viewBox="0 0 240 180" className="w-full h-full max-w-[220px]" aria-hidden="true">
            <ellipse cx="120" cy="156" rx="44" ry="8" fill="#15803D" opacity="0.22" />
            <path d="M86 38 L95 148 Q120 156 145 148 L154 38 Z" fill="#FFFFFF" fillOpacity="0.5" stroke="#FFFFFF" strokeWidth="3" />
            <path d="M90 58 L97 143 Q120 150 143 143 L150 58 Z" fill="#4ADE80" fillOpacity="0.55" />
            <path d="M104 94 c-12 -14 -4 -28 10 -22 c6 -10 20 -2 12 12 c-4 8 -14 14 -22 10 z" fill="#15803D" />
            <path d="M126 118 c10 -12 22 -4 14 10 c-6 10 -18 8 -14 -10 z" fill="#16A34A" />
            <circle cx="108" cy="126" r="3.5" fill="#FFFFFF" opacity="0.9" />
            <circle cx="134" cy="90" r="3" fill="#FFFFFF" opacity="0.9" />
            <circle cx="120" cy="74" r="4" fill="#FFFFFF" opacity="0.85" />
            <rect x="104" y="76" width="18" height="18" rx="4" transform="rotate(14 104 76)" fill="#FFFFFF" fillOpacity="0.65" />
            <circle cx="92" cy="40" r="15" fill="#22C55E" stroke="#DCFCE7" strokeWidth="2.5" />
            <rect x="128" y="14" width="6" height="94" rx="3" transform="rotate(13 128 14)" fill="#0F766E" />
          </svg>
        </div>
      );
    case 'lemon-mojito-sprite':
    default:
      return (
        <div className="w-full h-full bg-gradient-to-br from-[#ECFCCB] via-[#D9F99D] to-[#BEF264] flex items-center justify-center p-4">
          <svg viewBox="0 0 240 180" className="w-full h-full max-w-[220px]" aria-hidden="true">
            <ellipse cx="120" cy="156" rx="44" ry="8" fill="#4D7C0F" opacity="0.22" />
            <path d="M86 38 L95 148 Q120 156 145 148 L154 38 Z" fill="#FFFFFF" fillOpacity="0.55" stroke="#FFFFFF" strokeWidth="3" />
            <path d="M90 58 L97 143 Q120 150 143 143 L150 58 Z" fill="#BEF264" fillOpacity="0.7" />
            <circle cx="114" cy="112" r="15" fill="#84CC16" opacity="0.8" />
            <circle cx="114" cy="112" r="10" fill="#ECFCCB" opacity="0.75" />
            <circle cx="132" cy="84" r="3.5" fill="#FFFFFF" opacity="0.9" />
            <circle cx="104" cy="130" r="3" fill="#FFFFFF" opacity="0.9" />
            <circle cx="122" cy="70" r="4" fill="#FFFFFF" opacity="0.85" />
            <rect x="102" y="74" width="17" height="17" rx="4" transform="rotate(-12 102 74)" fill="#FFFFFF" fillOpacity="0.65" />
            <circle cx="150" cy="40" r="17" fill="#65A30D" stroke="#ECFCCB" strokeWidth="2.5" />
            <rect x="108" y="14" width="6" height="94" rx="3" transform="rotate(-10 108 14)" fill="#EA580C" />
          </svg>
        </div>
      );
  }
}

export function MenuArtwork({ item, className = '' }: MenuArtworkProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const resolvedUrl = item.imageUrl || SLUG_PHOTO_MAP[item.slug] || null;

  if (resolvedUrl && !imgFailed) {
    return (
      <div className={`relative overflow-hidden bg-[#F5ECE0] ${className}`}>
        <img
          src={resolvedUrl}
          alt={item.name}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
        />
      </div>
    );
  }

  return (
    <div className={`relative overflow-hidden bg-[#F5ECE0] ${className}`}>
      <BespokeBeverageSvg slug={item.slug} />
    </div>
  );
}
