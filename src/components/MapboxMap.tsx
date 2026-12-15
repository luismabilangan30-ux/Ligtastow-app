import { useRef, useEffect } from "react"
import mapboxgl from "mapbox-gl"
import "mapbox-gl/dist/mapbox-gl.css"
import { getMapboxToken } from "./mapUtils"
import { DEFAULT_ZOOM, MANILA_CENTER, markerElement, type MapProps } from "./mapPresentation"

export default function MapboxMap({
  center,
  zoom = DEFAULT_ZOOM,
  showUserLocation = false,
  pickup,
  destination,
  operator,
  route,
  onMapClick,
  className = "",
  tracking = false,
  interactive = true,
}: MapProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<mapboxgl.Map | null>(null)
  const markersRef = useRef<{
    pickup?: mapboxgl.Marker
    destination?: mapboxgl.Marker
    operator?: mapboxgl.Marker
  }>({})

  const token = getMapboxToken()

  // Initialize map
  useEffect(() => {
    if (!containerRef.current || !token) return

    mapboxgl.accessToken = token

    const map = new mapboxgl.Map({
      container: containerRef.current,
      style: "mapbox://styles/mapbox/streets-v12",
      center: center ?? MANILA_CENTER,
      zoom,
      interactive,
      attributionControl: false,
    })

    map.addControl(
      new mapboxgl.AttributionControl({ compact: true }),
      "bottom-right",
    )

    if (showUserLocation) {
      map.addControl(
        new mapboxgl.GeolocateControl({
          positionOptions: { enableHighAccuracy: true },
          trackUserLocation: true,
          showAccuracyCircle: false,
        }),
        "bottom-right",
      )
    }

    if (!interactive) {
      map.scrollZoom.disable()
      map.boxZoom.disable()
      map.dragRotate.disable()
      map.dragPan.disable()
      map.keyboard.disable()
      map.doubleClickZoom.disable()
      map.touchZoomRotate.disable()
    }

    mapRef.current = map

    return () => {
      map.remove()
      mapRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Handle map click
  useEffect(() => {
    const map = mapRef.current
    if (!map || !onMapClick) return
    const handler = (e: mapboxgl.MapMouseEvent) => {
      onMapClick({ lng: e.lngLat.lng, lat: e.lngLat.lat })
    }
    map.on("click", handler)
    return () => { map.off("click", handler) }
  }, [onMapClick])

  // Pickup marker
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    if (markersRef.current.pickup) {
      markersRef.current.pickup.remove()
      markersRef.current.pickup = undefined
    }
    if (pickup) {
      const el = markerElement("pickup")
      markersRef.current.pickup = new mapboxgl.Marker({ element: el, anchor: "bottom" })
        .setLngLat(pickup)
        .addTo(map)
    }
  }, [pickup])

  // Destination marker
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    if (markersRef.current.destination) {
      markersRef.current.destination.remove()
      markersRef.current.destination = undefined
    }
    if (destination) {
      const el = markerElement("destination")
      markersRef.current.destination = new mapboxgl.Marker({ element: el, anchor: "bottom" })
        .setLngLat(destination)
        .addTo(map)
    }
  }, [destination])

  // Operator marker
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    if (markersRef.current.operator) {
      markersRef.current.operator.remove()
      markersRef.current.operator = undefined
    }
    if (operator) {
      const el = markerElement("operator")
      markersRef.current.operator = new mapboxgl.Marker({ element: el })
        .setLngLat(operator)
        .addTo(map)
    }
  }, [operator])

  // Route line
  useEffect(() => {
    const map = mapRef.current
    if (!map) return

    const addRoute = () => {
      if (map.getSource("route")) {
        map.removeLayer("route-line")
        map.removeSource("route")
      }
      if (route) {
        map.addSource("route", {
          type: "geojson",
          data: { type: "Feature", properties: {}, geometry: route },
        })
        map.addLayer({
          id: "route-line",
          type: "line",
          source: "route",
          layout: { "line-join": "round", "line-cap": "round" },
          paint: {
            "line-color": "#3b82f6",
            "line-width": 5,
            "line-opacity": 0.8,
          },
        })
      }
    }

    if (map.isStyleLoaded()) {
      addRoute()
    } else {
      map.on("style.load", addRoute)
      return () => { map.off("style.load", addRoute) }
    }
  }, [route])

  // Fit bounds when pickup + destination exist
  useEffect(() => {
    const map = mapRef.current
    if (!map || !pickup) return
    if (destination) {
      const bounds = new mapboxgl.LngLatBounds()
      bounds.extend(pickup)
      bounds.extend(destination)
      if (operator) bounds.extend(operator)
      map.fitBounds(bounds, { padding: 60, maxZoom: 15, duration: 800 })
    } else {
      // Single pickup pin: fly to it so user can see and adjust
      map.flyTo({ center: pickup, zoom: 15, duration: 800 })
    }
  }, [pickup, destination, operator])

  // Re-center on single point change
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    if (center && !pickup && !destination) {
      map.flyTo({ center, zoom, duration: 600 })
    }
  }, [center, zoom, pickup, destination])

  if (!token) return null

  return (
    <div
      ref={containerRef}
      className={`mapbox-container ${tracking ? "mapbox-tracking" : ""} ${className}`}
      role="application"
      aria-label="Map"
    />
  )
}
