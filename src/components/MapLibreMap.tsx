import { useEffect, useRef, useState } from "react"
import {
  GeolocateControl, LngLatBounds, Map, Marker, setWorkerUrl,
  type GeoJSONSource, type MapMouseEvent,
} from "maplibre-gl"
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url"
import "maplibre-gl/dist/maplibre-gl.css"
import { mapLibreStyle } from "./mapUtils"
import { DEFAULT_ZOOM, MANILA_CENTER, markerElement, type MapProps, type PinType } from "./mapPresentation"

setWorkerUrl(workerUrl)

function MapSurface({
  center = MANILA_CENTER, zoom = DEFAULT_ZOOM, showUserLocation, interactive = true,
  pickup, destination, operator, route, onMapClick, onFailure,
}: MapProps & { onFailure: (message: string) => void }) {
  const container = useRef<HTMLDivElement>(null)
  const [map, setMap] = useState<Map | null>(null)
  const [loaded, setLoaded] = useState(false)
  const pins = useRef<Partial<Record<PinType, Marker>>>({})
  const initial = useRef({ center: pickup ?? destination ?? operator ?? center, zoom })

  useEffect(() => {
    if (!container.current || !mapLibreStyle) return
    let instance: Map
    try {
      instance = new Map({
        container: container.current, style: mapLibreStyle, ...initial.current,
        interactive, attributionControl: { compact: false }, renderWorldCopies: false,
      })
    } catch {
      onFailure("This browser could not start the interactive map.")
      return
    }
    const timer = setTimeout(() => onFailure("The map took too long to load."), 15000)
    instance.on("load", () => {
      clearTimeout(timer)
      setLoaded(true)
    })
    instance.on("error", ({ error }) => {
      // A missing icon or glyph should not replace an otherwise usable street map.
      const status = "status" in error ? error.status : undefined
      if (status === 401 || status === 403) onFailure("Map access is unavailable on this site.")
      else if (status === 429) onFailure("The map request limit has been reached.")
      else if (!instance.getStyle()) onFailure("The street map could not be loaded.")
    })
    if (showUserLocation) {
      instance.addControl(new GeolocateControl({
        positionOptions: { enableHighAccuracy: true, timeout: 10000 },
        trackUserLocation: true, showAccuracyCircle: false,
      }), "bottom-right")
    }
    setMap(instance)
    return () => {
      clearTimeout(timer)
      pins.current = {}
      instance.remove()
    }
  }, [interactive, showUserLocation, onFailure])

  useEffect(() => {
    if (!map || !onMapClick) return
    const click = (event: MapMouseEvent) => onMapClick({ lng: event.lngLat.lng, lat: event.lngLat.lat })
    map.on("click", click)
    return () => { map.off("click", click) }
  }, [map, onMapClick])

  useEffect(() => {
    if (!map) return
    const locations = { pickup, destination, operator }
    for (const kind of ["pickup", "destination", "operator"] as const) {
      const point = locations[kind]
      const marker = pins.current[kind]
      if (!point) {
        marker?.remove()
        delete pins.current[kind]
      } else if (marker) {
        marker.setLngLat(point)
      } else {
        pins.current[kind] = new Marker({
          element: markerElement(kind), anchor: kind === "operator" ? "center" : "bottom",
        }).setLngLat(point).addTo(map)
      }
    }
  }, [map, pickup, destination, operator])

  useEffect(() => {
    if (!map || !loaded) return
    const source = map.getSource<GeoJSONSource>("booking-route")
    if (source) {
      void source.setData(route ?? { type: "FeatureCollection", features: [] })
    } else if (route) {
      map.addSource("booking-route", { type: "geojson", data: route })
      map.addLayer({
        id: "booking-route-line", type: "line", source: "booking-route",
        layout: { "line-join": "round", "line-cap": "round" },
        paint: { "line-color": "#2563eb", "line-width": 5, "line-opacity": 0.85 },
      })
    }
  }, [map, loaded, route])

  // Repeated dispatch snapshots contain new arrays even when no pin has moved.
  useEffect(() => {
    if (!map) return
    const bounds = new LngLatBounds()
    for (const pin of [pickup, destination, operator]) if (pin) bounds.extend(pin)
    for (const point of route?.coordinates ?? []) bounds.extend(point)
    if (!bounds.isEmpty()) {
      map.fitBounds(bounds, { padding: { top: 46, left: 36, right: 50, bottom: 38 }, maxZoom: 15, duration: 450 })
    } else {
      map.easeTo({ center, zoom, duration: 400 })
    }
  }, [map, center[0], center[1], zoom, pickup?.[0], pickup?.[1], destination?.[0], destination?.[1],
    operator?.[0], operator?.[1], route])

  return <div className="maplibre-surface" ref={container} role="application" aria-label="Map" />
}

export default function MapLibreMap(props: MapProps) {
  const [failure, setFailure] = useState("")
  return (
    <div className={`mapbox-container ${props.tracking ? "mapbox-tracking" : ""} ${props.className ?? ""}`}>
      {failure ? (
        <div className="street-map-error" role="status">
          <span>{failure}</span>
          <button type="button" onClick={() => setFailure("")}>Retry map</button>
        </div>
      ) : (
        <MapSurface {...props} onFailure={setFailure} />
      )}
    </div>
  )
}
