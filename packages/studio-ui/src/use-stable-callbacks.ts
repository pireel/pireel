'use client';


import { useRef, useState } from 'react';

type AnyFnMap = Record<string, (...args: any[]) => any>;

export function useStableCallbacks<T extends AnyFnMap>(impl: T): T {
  const ref = useRef(impl);
  ref.current = impl;
  const [stable] = useState(() => {
    const out = {} as AnyFnMap;
    for (const key of Object.keys(impl)) {
      out[key] = (...args) => ref.current[key]!(...args);
    }
    return out as T;
  });
  return stable;
}
