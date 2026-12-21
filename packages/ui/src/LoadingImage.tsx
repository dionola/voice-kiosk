"use client";

/* eslint-disable @next/next/no-img-element */

import { useCallback, useState } from "react";
import type { ReactNode } from "react";

type ImageState = "loading" | "loaded" | "error";

interface LoadingImageProps {
  src?: string | null;
  alt: string;
  className?: string;
  skeletonClassName?: string;
  fallback?: ReactNode;
}

interface ImageBodyProps extends LoadingImageProps {
  state: ImageState;
  onLoad: () => void;
  onError: () => void;
  imgRef?: (img: HTMLImageElement | null) => void;
}

function ImageFallback({
  fallback,
  skeletonClassName,
}: {
  fallback?: ReactNode;
  skeletonClassName: string;
}) {
  return (
    <div className={`flex h-full w-full items-center justify-center ${skeletonClassName}`}>
      {fallback ?? <span className="text-4xl">🍽️</span>}
    </div>
  );
}

function ImageSkeleton({ skeletonClassName }: { skeletonClassName: string }) {
  return (
    <div
      aria-hidden="true"
      className={`absolute inset-0 animate-pulse bg-gradient-to-br from-red-100 via-white to-yellow-100 ${skeletonClassName}`}
    />
  );
}

function opacityClass(state: ImageState): string {
  return state === "loaded" ? "opacity-100" : "opacity-0";
}

function ImageFrame({
  src,
  alt,
  className = "",
  skeletonClassName = "",
  state,
  onLoad,
  onError,
  imgRef,
}: Omit<ImageBodyProps, "fallback"> & { src: string }) {
  return (
    <>
      {state === "loading" && <ImageSkeleton skeletonClassName={skeletonClassName} />}
      <img
        ref={imgRef}
        src={src}
        alt={alt}
        className={`${className} transition-opacity duration-300 ${opacityClass(state)}`}
        onLoad={onLoad}
        onError={onError}
      />
    </>
  );
}

function ImageBody({ state, onLoad, onError, imgRef, ...props }: ImageBodyProps) {
  if (!props.src) {
    return (
      <ImageFallback fallback={props.fallback} skeletonClassName={props.skeletonClassName ?? ""} />
    );
  }
  if (state === "error") {
    return (
      <ImageFallback fallback={props.fallback} skeletonClassName={props.skeletonClassName ?? ""} />
    );
  }
  return <ImageFrame
      {...props}
      src={props.src}
      state={state}
      onLoad={onLoad}
      onError={onError}
      imgRef={imgRef}
    />;
}

/**
 * State is derived from which src has loaded, so there is no reset effect that can race a
 * cached image: an image already in the browser cache fires `load` before React attaches the
 * handler (or before an effect resets state), which left it invisible at opacity 0. The ref
 * callback also checks `img.complete` to catch that case.
 */
export default function LoadingImage(props: LoadingImageProps) {
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const src = props.src ?? null;

  const imgRef = useCallback((img: HTMLImageElement | null) => {
    if (!img || !img.complete) return;
    if (img.naturalWidth > 0) setLoadedSrc(img.getAttribute("src"));
    else setFailedSrc(img.getAttribute("src"));
  }, []);

  let state: ImageState = "loading";
  if (src !== null && failedSrc === src) state = "error";
  else if (src !== null && loadedSrc === src) state = "loaded";

  return (
    <ImageBody
      {...props}
      state={state}
      imgRef={imgRef}
      onLoad={() => setLoadedSrc(src)}
      onError={() => setFailedSrc(src)}
    />
  );
}
