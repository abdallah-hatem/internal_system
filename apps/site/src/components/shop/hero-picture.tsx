'use client';

import Image from 'next/image';
import { photoLoader } from '@/lib/photo-loader';

/** A client component only because a loader is a function, which a server component cannot hand over. */
export function HeroPicture({ src, onMedia, blur, alt }: { src: string; onMedia: boolean; blur: string; alt: string }) {
  return (
    <Image src={src} loader={onMedia ? photoLoader : undefined} alt={alt} fill sizes="(min-width: 900px) 360px, 210px" priority placeholder="blur" blurDataURL={blur} />
  );
}
