import assert from "node:assert/strict"
import { test } from "node:test"
import { createGeoapify } from "../src/components/geoapify.ts"
import { selectMapProvider } from "../src/components/mapUtils.ts"

const pickup = { lng: 121.05, lat: 14.62 }
const shop = { lng: 121.03, lat: 14.58 }

test("an explicit map provider never borrows the other provider's key", () => {
  assert.equal(selectMapProvider("maplibre", "geo", "box"), "maplibre")
  assert.equal(selectMapProvider("maplibre", undefined, "box"), null)
  assert.equal(selectMapProvider("mapbox", "geo", "box"), "mapbox")
  assert.equal(selectMapProvider("mapbox", "geo", undefined), null)
  assert.equal(selectMapProvider(undefined, undefined, "box"), "mapbox")
  assert.equal(selectMapProvider(undefined, "geo"), "maplibre")
  assert.equal(selectMapProvider(undefined), null)
  assert.equal(selectMapProvider("unknown", "geo", "box"), null)
})

test("Geoapify search gets Philippine pins with one lookup, and reverse geocoding preserves coordinate order", async t => {
  const api = createGeoapify("fixture")
  const style = new URL(api.style)
  assert.equal(style.origin, "https://maps.geoapify.com")
  assert.equal(style.pathname, "/v1/styles/osm-bright/style.json")
  const urls: URL[] = []
  t.mock.method(globalThis, "fetch", async (url: string) => {
    urls.push(new URL(url))
    return Response.json({ results: [
      { formatted: "Cubao, Quezon City", address_line1: "Cubao", lon: 121.05, lat: 14.62 },
      { formatted: "Invalid latitude", lon: 14.62, lat: 121.05 },
    ] })
  })
  assert.deepEqual(await api.search("  Cubao ", pickup), [
    { address: "Cubao, Quezon City", name: "Cubao", center: [121.05, 14.62] },
  ])
  assert.equal(urls.length, 1)
  assert.equal(urls[0].origin, "https://api.geoapify.com")
  assert.equal(urls[0].pathname, "/v1/geocode/autocomplete")
  assert.equal(urls[0].searchParams.get("text"), "Cubao")
  assert.equal(urls[0].searchParams.get("filter"), "countrycode:ph")
  assert.equal(urls[0].searchParams.get("bias"), "proximity:121.05,14.62")
  assert.equal(await api.reverse(pickup), "Cubao, Quezon City")
  assert.equal(urls[1].pathname, "/v1/geocode/reverse")
  assert.equal(urls[1].searchParams.get("lat"), "14.62")
  assert.equal(urls[1].searchParams.get("lon"), "121.05")
})

test("Geoapify converts directions to the existing route format and shares only simultaneous requests", async t => {
  const api = createGeoapify("fixture")
  const urls: URL[] = []
  t.mock.method(globalThis, "fetch", async (url: string) => {
    urls.push(new URL(url))
    return Response.json({ features: [{
      geometry: { type: "MultiLineString", coordinates: [[[121.05, 14.62], [121.03, 14.58]]] },
      properties: { distance: 5400, time: 800, legs: [{ steps: [
        { instruction: { type: "StartAt", text: "Start" } },
        { instruction: { type: "Right", text: "Turn right" }, distance: 500, time: 45 },
        { instruction: { type: "DestinationReachedLeft", text: "Arrive" } },
      ] }] },
    }] })
  })
  const [first, second] = await Promise.all([api.route(pickup, shop), api.route(pickup, shop)])
  assert.equal(urls.length, 1)
  assert.equal(first, second)
  assert.equal(urls[0].pathname, "/v1/routing")
  assert.equal(urls[0].searchParams.get("waypoints"), "14.62,121.05|14.58,121.03")
  assert.equal(urls[0].searchParams.get("units"), "metric")
  assert.deepEqual(first?.geometry, { type: "LineString", coordinates: [[121.05, 14.62], [121.03, 14.58]] })
  assert.equal(first?.distance, 5400)
  assert.equal(first?.duration, 800)
  assert.deepEqual(first?.steps.map(step => step.maneuver), ["depart", "right", "arrive"])
  assert.equal(first?.steps[1].instruction, "Turn right")
  await api.route(pickup, shop)
  assert.equal(urls.length, 2)
})

test("denied, cancelled, offline and incomplete responses leave pins and manual entry usable", async t => {
  const api = createGeoapify("fixture")
  let count = 0
  t.mock.method(globalThis, "fetch", async () => {
    count++
    if (count === 1) return new Response(null, { status: 403 })
    if (count === 2) return new Response(null, { status: 429 })
    if (count === 3) throw new TypeError("offline")
    return Response.json({ features: [{ geometry: { type: "MultiLineString", coordinates: [[]] } }] })
  })
  assert.deepEqual(await api.search("sample", undefined, AbortSignal.abort()), [])
  assert.deepEqual(await createGeoapify("").search("sample"), [])
  assert.equal(count, 0)
  assert.deepEqual(await api.search("sample"), [])
  assert.equal(await api.reverse(pickup), "")
  assert.equal(await api.route(pickup, shop), null)
  assert.equal(await api.route(pickup, shop), null)
  assert.equal(count, 4)
})
