import type { GeocodingResult, GeoPosition, RouteInfo, RouteStep } from "./mapUtils"

type Point = [number, number]
type Address = { lon: number; lat: number; formatted: string; address_line1?: string; name?: string }
type Step = { distance?: number; time?: number; instruction?: { text?: string; type?: string } }
type Route = {
  geometry: { type: "MultiLineString"; coordinates: Point[][] }
  properties: { distance: number; time: number; legs?: { steps?: Step[] }[] }
}

function validPoint(point: Point) {
  return Array.isArray(point) && point.length === 2 &&
    Number.isFinite(point[0]) && Math.abs(point[0]) <= 180 &&
    Number.isFinite(point[1]) && Math.abs(point[1]) <= 90
}

function instructionStep(step: Step): RouteStep[] {
  if (typeof step?.instruction?.text !== "string" || !step.instruction.text) return []
  const action = String(step.instruction.type ?? "")
  const maneuver = action.startsWith("DestinationReached") ? "arrive"
    : action.startsWith("StartAt") ? "depart"
    : action.startsWith("TurnAround") ? "uturn"
    : action.toLowerCase()
  return [{ instruction: step.instruction.text, maneuver, distance: step.distance ?? 0, duration: step.time ?? 0 }]
}

export function createGeoapify(key: string) {
  const pendingRoutes = new Map<string, Promise<RouteInfo | null>>()
  async function request<T>(path: string, params: Record<string, string>, signal?: AbortSignal): Promise<T | null> {
    if (!key) return null
    const query = new URLSearchParams({ ...params, lang: "en", apiKey: key })
    const controller = new AbortController()
    const cancel = () => controller.abort()
    if (signal?.aborted) return null
    signal?.addEventListener("abort", cancel, { once: true })
    const timer = setTimeout(cancel, 8000)
    try {
      const response = await fetch(`https://api.geoapify.com/v1/${path}?${query}`, { signal: controller.signal })
      return response.ok ? await response.json() : null
    } catch {
      // A failed lookup must never discard a user's exact pin or log a URL containing the key.
      return null
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener("abort", cancel)
    }
  }

  return {
    style: `https://maps.geoapify.com/v1/styles/osm-bright/style.json?apiKey=${encodeURIComponent(key)}`,

    async search(text: string, proximity?: GeoPosition, signal?: AbortSignal): Promise<GeocodingResult[]> {
      if (!text.trim()) return []
      const data = await request<{ results: Address[] }>("geocode/autocomplete", {
        text: text.trim(), filter: "countrycode:ph", limit: "5", format: "json",
        ...(proximity ? { bias: `proximity:${proximity.lng},${proximity.lat}` } : {}),
      }, signal)
      if (!Array.isArray(data?.results)) return []
      return data.results.flatMap((item): GeocodingResult[] => {
        if (typeof item?.formatted !== "string" || !item.formatted || !validPoint([item.lon, item.lat])) return []
        return [{ name: item.name || item.address_line1 || item.formatted,
          address: item.formatted, center: [item.lon, item.lat] }]
      })
    },

    async reverse({ lng, lat }: GeoPosition, signal?: AbortSignal): Promise<string> {
      const data = await request<{ results: Address[] }>("geocode/reverse", {
        lon: String(lng), lat: String(lat), limit: "1", format: "json",
      }, signal)
      const label = data?.results?.[0]?.formatted
      return typeof label === "string" ? label : ""
    },

    route(from: GeoPosition, to: GeoPosition): Promise<RouteInfo | null> {
      // Geoapify waypoints use latitude first. GeoJSON and stored pins use longitude first.
      const waypoints = `${from.lat},${from.lng}|${to.lat},${to.lng}`
      const pending = pendingRoutes.get(waypoints)
      if (pending) return pending
      const lookup = request<{ features: Route[] }>("routing", {
        waypoints, mode: "drive", format: "geojson", details: "instruction_details", units: "metric",
      }).then(data => parseRoute(data?.features?.[0])).finally(() => pendingRoutes.delete(waypoints))
      pendingRoutes.set(waypoints, lookup)
      return lookup
    },
  }
}

function parseRoute(feature?: Route): RouteInfo | null {
  if (feature?.geometry?.type !== "MultiLineString" || !Array.isArray(feature.geometry.coordinates)) return null
  const coordinates = feature.geometry.coordinates.flat()
  const info = feature.properties
  if (coordinates.length < 2 || !coordinates.every(validPoint) ||
      !Number.isFinite(info?.distance) || info.distance < 0 || !Number.isFinite(info.time) || info.time < 0) return null
  return {
    geometry: { type: "LineString", coordinates },
    distance: info.distance,
    duration: info.time,
    steps: Array.isArray(info.legs)
      ? info.legs.flatMap(leg => Array.isArray(leg?.steps) ? leg.steps.flatMap(instructionStep) : [])
      : [],
  }
}
