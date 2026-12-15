import type { GeoPosition, RouteInfo } from "./mapUtils"

export type Pin = [number, number]
export type PinType = "pickup" | "destination" | "operator"

export interface MapProps {
  center?: Pin
  zoom?: number
  showUserLocation?: boolean
  pickup?: Pin | null
  destination?: Pin | null
  operator?: Pin | null
  route?: RouteInfo["geometry"] | null
  onMapClick?: (pos: GeoPosition) => void
  className?: string
  tracking?: boolean
  interactive?: boolean
}

export const MANILA_CENTER: Pin = [121, 14.6]
export const DEFAULT_ZOOM = 12

export function markerElement(kind: PinType) {
  const el = document.createElement("div")
  el.className = `mapbox-marker-${kind}`
  el.setAttribute("role", "img")
  el.setAttribute("aria-label", { pickup: "Pickup pin", destination: "Destination pin", operator: "Tow truck" }[kind])
  const color = kind === "pickup" ? "#22c55e" : "#ef4444"
  el.innerHTML = kind === "operator"
    ? '<svg width="32" height="32" viewBox="0 0 32 32"><circle cx="16" cy="16" r="14" fill="#3b82f6" stroke="#fff" stroke-width="3"/><text x="16" y="21" text-anchor="middle" fill="#fff" font-size="14" font-weight="bold">🚛</text></svg>'
    : `<svg width="28" height="36" viewBox="0 0 28 36"><path d="M14 0C6.3 0 0 6.3 0 14c0 10.5 14 22 14 22s14-11.5 14-22C28 6.3 21.7 0 14 0z" fill="${color}"/><circle cx="14" cy="14" r="6" fill="#fff"/></svg>`
  return el
}
