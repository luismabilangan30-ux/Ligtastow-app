import { createGeoapify } from "./geoapify.ts"

const MAPBOX_TOKEN = import.meta.env?.VITE_MAPBOX_TOKEN?.trim()
const GEOAPIFY_KEY = import.meta.env?.VITE_GEOAPIFY_API_KEY?.trim()

// A configured provider stays isolated, even when credentials for both exist.
export function selectMapProvider(provider?: string, geoKey?: string, mapboxToken?: string) {
  const selected = provider?.trim().toLowerCase() || (geoKey ? "maplibre" : "mapbox")
  if (selected === "maplibre" && geoKey) return "maplibre"
  if (selected === "mapbox" && mapboxToken) return "mapbox"
  return null
}

export const mapProvider = selectMapProvider(import.meta.env?.VITE_MAP_PROVIDER, GEOAPIFY_KEY, MAPBOX_TOKEN)
const geoapify = mapProvider === "maplibre" ? createGeoapify(GEOAPIFY_KEY) : null
export const mapLibreStyle = geoapify?.style

export function hasMapServices(): boolean {
  return mapProvider !== null
}

export function getMapboxToken(): string {
  return MAPBOX_TOKEN ?? ""
}

export interface GeoPosition {
  lng: number
  lat: number
}

export function getCurrentPosition(): Promise<GeoPosition> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("Geolocation is not supported"))
      return
    }
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({ lng: pos.coords.longitude, lat: pos.coords.latitude }),
      (err) => reject(err),
      { enableHighAccuracy: true, timeout: 10_000 },
    )
  })
}

export function watchPosition(
  onUpdate: (pos: GeoPosition) => void,
  onError?: (err: GeolocationPositionError) => void,
): () => void {
  if (!navigator.geolocation) return () => {}
  const id = navigator.geolocation.watchPosition(
    (pos) => onUpdate({ lng: pos.coords.longitude, lat: pos.coords.latitude }),
    onError,
    { enableHighAccuracy: true },
  )
  return () => navigator.geolocation.clearWatch(id)
}

export interface GeocodingResult {
  name: string
  address: string
  center: [number, number]
  /** Search Box mapbox_id — set when returned by suggest (needs retrieve for coords) */
  mapbox_id?: string
}

// ── Session token for Search Box API billing ──────────────────────────
let _sessionToken: string | undefined
function sessionToken(): string {
  if (!_sessionToken) _sessionToken = crypto.randomUUID()
  return _sessionToken
}
/** Call after the user selects a suggestion to start a fresh session */
export function resetSearchSession() { _sessionToken = undefined }

/** Search with the same provider as the current map. */
export async function forwardGeocode(
  query: string,
  proximity?: GeoPosition,
  signal?: AbortSignal,
): Promise<GeocodingResult[]> {
  if (geoapify) return geoapify.search(query, proximity, signal)
  if (mapProvider !== "mapbox" || !MAPBOX_TOKEN) return []

  // Legacy Mapbox path. Geoapify results already include pin coordinates.
  try {
    const params = new URLSearchParams({
      q: query,
      access_token: MAPBOX_TOKEN,
      session_token: sessionToken(),
      country: "PH",
      language: "en",
      limit: "5",
      types: "address,street,poi,place,locality,neighborhood",
    })
    if (proximity) params.set("proximity", `${proximity.lng},${proximity.lat}`)
    const suggestUrl = `https://api.mapbox.com/search/searchbox/v1/suggest?${params}`
    const suggestRes = await fetch(suggestUrl, { signal })
    if (suggestRes.ok) {
      const suggestData = await suggestRes.json()
      const suggestions = suggestData.suggestions ?? []
      if (suggestions.length > 0) {
        // Retrieve full details (coordinates) for all suggestions
        const results: GeocodingResult[] = []
        for (const s of suggestions) {
          if (!s.mapbox_id) continue
          const retrieveUrl = `https://api.mapbox.com/search/searchbox/v1/retrieve/${s.mapbox_id}?access_token=${MAPBOX_TOKEN}&session_token=${sessionToken()}`
          const retrieveRes = await fetch(retrieveUrl, { signal })
          if (!retrieveRes.ok) continue
          const retrieveData = await retrieveRes.json()
          const feature = retrieveData.features?.[0]
          if (!feature?.geometry?.coordinates) continue
          results.push({
            name: s.name ?? feature.properties?.name ?? "",
            address: s.full_address ?? s.place_formatted ?? feature.properties?.full_address ?? "",
            center: feature.geometry.coordinates as [number, number],
            mapbox_id: s.mapbox_id,
          })
        }
        if (results.length > 0) return results
      }
    }
  } catch {
    // Search Box failed, fall back to v5
  }

  // ── Fallback: Geocoding v5 ──────────────────────────────────────
  const params = new URLSearchParams({
    access_token: MAPBOX_TOKEN,
    country: "PH",
    limit: "5",
    language: "en",
  })
  if (proximity) params.set("proximity", `${proximity.lng},${proximity.lat}`)
  const url = `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(query)}.json?${params}`
  if (signal?.aborted) return []
  const res = await fetch(url, { signal })
  if (!res.ok) return []
  const data = await res.json()
  return (data.features ?? []).map((f: any) => ({
    name: f.text,
    address: f.place_name,
    center: f.center as [number, number],
  }))
}

export async function reverseGeocode(
  pos: GeoPosition,
  signal?: AbortSignal,
): Promise<string> {
  if (geoapify) return geoapify.reverse(pos, signal)
  if (mapProvider !== "mapbox" || !MAPBOX_TOKEN) return ""
  const url = `https://api.mapbox.com/geocoding/v5/mapbox.places/${pos.lng},${pos.lat}.json?access_token=${MAPBOX_TOKEN}&country=PH&limit=1&language=en`
  const res = await fetch(url, { signal })
  if (!res.ok) return ""
  const data = await res.json()
  return data.features?.[0]?.place_name ?? ""
}

export interface RouteStep {
  instruction: string
  distance: number   // meters
  duration: number   // seconds
  maneuver: string   // e.g. "turn-right", "straight", "arrive"
}

export interface RouteInfo {
  geometry: { type: "LineString"; coordinates: [number, number][] }
  distance: number
  duration: number
  steps: RouteStep[]
}

export async function getRoute(
  origin: GeoPosition,
  destination: GeoPosition,
): Promise<RouteInfo | null> {
  if (geoapify) return geoapify.route(origin, destination)
  if (mapProvider !== "mapbox" || !MAPBOX_TOKEN) return null
  const url = `https://api.mapbox.com/directions/v5/mapbox/driving/${origin.lng},${origin.lat};${destination.lng},${destination.lat}?access_token=${MAPBOX_TOKEN}&geometries=geojson&overview=full&steps=true&language=en`
  const res = await fetch(url)
  if (!res.ok) return null
  const data = await res.json()
  const route = data.routes?.[0]
  if (!route) return null
  const steps: RouteStep[] = (route.legs ?? []).flatMap((leg: any) =>
    (leg.steps ?? []).map((s: any) => ({
      instruction: s.maneuver?.instruction ?? "",
      distance: s.distance ?? 0,
      duration: s.duration ?? 0,
      maneuver: s.maneuver?.type ?? "",
    }))
  )
  return {
    geometry: route.geometry,
    distance: route.distance,
    duration: route.duration,
    steps,
  }
}
