"use client";

/* eslint-disable @next/next/no-img-element */

import { useEffect, useState } from "react";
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
}: Omit<ImageBodyProps, "fallback"> & { src: string }) {
  return (
    <>
      {state === "loading" && <ImageSkeleton skeletonClassName={skeletonClassName} />}
      <img
        src={src}
        alt={alt}
        className={`${className} transition-opacity duration-300 ${opacityClass(state)}`}
        onLoad={onLoad}
        onError={onError}
      />
    </>
  );
}

function ImageBody({ state, onLoad, onError, ...props }: ImageBodyProps) {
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
  return <ImageFrame {...props} src={props.src} state={state} onLoad={onLoad} onError={onError} />;
}

export default function LoadingImage(props: LoadingImageProps) {
  const [state, setState] = useState<ImageState>("loading");

  useEffect(() => {
    setState("loading");
  }, [props.src]);

  return (
    <ImageBody
      {...props}
      state={state}
      onLoad={() => setState("loaded")}
      onError={() => setState("error")}
    />
  );
}
