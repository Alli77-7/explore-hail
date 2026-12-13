import type { Attraction } from "../features/attractions/attractions.types";

// Two parts of a page that ask for the attractions at the same moment (the home page does) share one
// request. Once it finishes the next call asks again, so the list is never older than a request.
let inFlight: Promise<Attraction[]> | null = null;

export function getAttractions(): Promise<Attraction[]> {
  inFlight ??= fetch('/api/attractions')
    .then(response => {
      if (!response.ok) throw new Error("Failed to fetch attractions");
      return response.json() as Promise<Attraction[]>;
    })
    .finally(() => { inFlight = null; });

  // Each caller gets its own array, so one of them sorting or filtering in place cannot change another's.
  return inFlight.then(list => [...list]);
}
