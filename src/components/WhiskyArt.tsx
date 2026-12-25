// 위스키 그림: 배경을 지운 병 사진이면 볼록한 유리병 효과, 일반 사진이면 사진, 없으면 추정 액체 색 잔 일러스트.
// 사진은 높이 450px·1000px 두 가지(srcset, w = 실제 폭)를 두고, sizes 에 화면에 그릴 폭을 넣어 브라우저가 고르게 한다.
import { useState, type CSSProperties } from 'react';
import type { Whisky } from '../types.ts';
import { Glass } from './Glass.tsx';

const BASE = import.meta.env.BASE_URL;

/** srcset·sizes: 그릴 폭(width, CSS px)을 알면 그대로 sizes 에 넣는다 */
function sources(image: NonNullable<Whisky['image']>, width?: number) {
  const srcSet = image.srcset?.map((s) => `${BASE}${s.src} ${s.w}w`).join(', ');
  return { src: `${BASE}${image.srcset?.[0]?.src ?? image.src}`, srcSet, sizes: srcSet && width ? `${width}px` : undefined };
}

export function WhiskyArt({ w, height, tried = true, eager = false }: { w: Whisky; height: number; tried?: boolean; eager?: boolean }) {
  const name = w.nameKo ?? w.name;
  // 병 음영 마스크(--bottle)는 브라우저가 실제로 고른 파일(currentSrc)을 그대로 써서 다른 크기 파일을 또 내려받지 않는다
  const [loaded, setLoaded] = useState<{ of: string; url: string } | null>(null);
  if (w.image?.cutout) {
    const ratio = w.image.w && w.image.h ? w.image.w / w.image.h : 0.32;
    const width = Math.round(height * ratio);
    const s = sources(w.image, width);
    const mask = loaded?.of === s.src ? loaded.url : null; // 다른 위스키로 바뀌면 새 사진을 받을 때까지 마스크 없음
    const style = { ...(mask ? { '--bottle': `url("${mask}")` } : {}), width, height } as CSSProperties;
    return (
      <span className={`bottle${tried ? '' : ' dim'}${mask ? '' : ' no-mask'}`} style={style}>
        <img
          src={s.src}
          srcSet={s.srcSet}
          sizes={s.sizes}
          alt={`${name} 병`}
          width={width}
          height={height}
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          onLoad={(e) => setLoaded({ of: s.src, url: e.currentTarget.currentSrc || e.currentTarget.src })}
        />
        <span className="shade" aria-hidden="true" />
        <span className="gloss" aria-hidden="true" />
      </span>
    );
  }
  if (w.image) {
    const width = w.image.w && w.image.h ? Math.round((height * w.image.w) / w.image.h) : undefined;
    const s = sources(w.image, width);
    return (
      <img
        className="photo"
        src={s.src}
        srcSet={s.srcSet}
        sizes={s.sizes}
        alt={`${name} 병`}
        width={width}
        height={width ? height : undefined}
        style={{ height, width: 'auto', maxWidth: '100%' }}
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
      />
    );
  }
  return <Glass w={w} size={height * 0.86} filled={tried} />;
}

/** 진열 칸 3D 기울기: 포인터 위치에 따라 최대 8도 */
export function tiltHandlers() {
  return {
    onPointerMove(e: React.PointerEvent<HTMLElement>) {
      if (e.pointerType !== 'mouse') return;
      const r = e.currentTarget.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - 0.5;
      const y = (e.clientY - r.top) / r.height - 0.5;
      e.currentTarget.style.setProperty('--ry', `${(x * 12).toFixed(2)}deg`);
      e.currentTarget.style.setProperty('--rx', `${(-y * 9).toFixed(2)}deg`);
      e.currentTarget.style.setProperty('--gx', `${(50 + x * 60).toFixed(1)}%`); // 광택이 포인터를 따라 움직임
    },
    onPointerLeave(e: React.PointerEvent<HTMLElement>) {
      e.currentTarget.style.setProperty('--ry', '0deg');
      e.currentTarget.style.setProperty('--rx', '0deg');
      e.currentTarget.style.removeProperty('--gx');
    },
  };
}
