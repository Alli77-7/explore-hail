// A photo of a place that never shows a broken image: missing or failing pictures fall back
// to a neutral Hail landscape drawing.
import { useState, type ImgHTMLAttributes } from 'react';

const FALLBACK = '/place-fallback.svg';

export default function PlaceImage({ src, alt, ...rest }: ImgHTMLAttributes<HTMLImageElement>) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const usable = src && src !== failedSrc ? src : FALLBACK;
  return <img {...rest} src={usable} alt={alt} onError={() => { if (usable !== FALLBACK) setFailedSrc(String(src)); }} />;
}
