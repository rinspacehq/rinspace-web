import { useEffect, useReducer } from 'react';
import { subscribeReadingPlaces } from './collectionState';

export function useReadingPlaces(owner?: string, id?: string) {
  const [, refresh] = useReducer((version: number) => version + 1, 0);
  useEffect(() => {
    if (owner) return subscribeReadingPlaces(owner, id, refresh);
  }, [owner, id]);
}
