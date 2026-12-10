// Original brand marks for the three platforms we manage (inline SVG, no external requests).
const TT = 'M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z';
const FB = 'M9.101 23.691v-7.98H6.627v-3.667h2.474v-1.58c0-4.085 1.848-5.978 5.858-5.978.401 0 .955.042 1.468.103a8.68 8.68 0 0 1 1.141.195v3.325a8.623 8.623 0 0 0-.653-.036 26.805 26.805 0 0 0-.733-.009c-.707 0-1.259.096-1.675.309a1.686 1.686 0 0 0-.679.622c-.258.42-.374.995-.374 1.752v1.297h3.919l-.386 2.103-.287 1.564h-3.246v8.245C19.396 23.238 24 18.179 24 12.044c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.628 3.874 10.35 9.101 11.647Z';

export function brand(name, size = 24) {
  const s = `width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" class="brand-ic"`;
  if (name === 'instagram') return `<svg ${s}><rect width="24" height="24" rx="6.2" fill="url(#bc-ig)"/><rect x="5" y="5" width="14" height="14" rx="4.3" fill="none" stroke="#fff" stroke-width="1.7"/><circle cx="12" cy="12" r="3.3" fill="none" stroke="#fff" stroke-width="1.7"/><circle cx="16.3" cy="7.7" r="1.05" fill="#fff"/></svg>`;
  if (name === 'tiktok') return `<svg ${s}><rect width="24" height="24" rx="6.2" fill="#010101"/><g transform="scale(.5)"><path transform="translate(15.3 14.3)" fill="#25f4ee" d="${TT}"/><path transform="translate(18.7 17.1)" fill="#fe2c55" d="${TT}"/><path transform="translate(17 15.7)" fill="#fff" d="${TT}"/></g></svg>`;
  return `<svg ${s}><circle cx="12" cy="12" r="11.6" fill="#fff"/><path fill="#1877f2" d="${FB}"/></svg>`;
}

export const SOC = [
  ['instagram', 'Instagram', 'caption_instagram', 'instagram_url', 'https://www.instagram.com/'],
  ['tiktok', 'TikTok', 'caption_tiktok', 'tiktok_url', 'https://www.tiktok.com/'],
  ['facebook', 'Facebook', 'caption_facebook', 'facebook_url', 'https://www.facebook.com/'],
];

// Accepts a full link, an @handle or a plain handle and returns a safe https link
export function socialUrl(key, raw) {
  const home = SOC.find((s) => s[0] === key)[4];
  let v = (raw || '').trim();
  if (!v) return home;
  if (/^https?:\/\//i.test(v)) return v;
  if (/^(www\.|instagram\.com|tiktok\.com|facebook\.com|fb\.com)/i.test(v)) return 'https://' + v;
  v = v.replace(/^@/, '').replace(/[^\w.\-]/g, '');
  if (!v) return home;
  return key === 'tiktok' ? `${home}@${v}` : home + v;
}
