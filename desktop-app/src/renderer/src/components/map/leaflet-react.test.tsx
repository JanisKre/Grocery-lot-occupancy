// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { act, render } from "@testing-library/react";
import type L from "leaflet";
import { MapContainer, useMap, useMapView } from "./leaflet-react";
import { FitBounds, type Bounds } from "./mapControls";

const FAR: Bounds = [
  [30, -110],
  [45, -80],
];
const NEAR: Bounds = [
  [39.999, -83.001],
  [40.001, -82.999],
];

describe("useMapView", () => {
  it("knows a move made while the page renders, and one by the user", () => {
    let map!: L.Map;
    let zoom = 0;
    function Probe(): null {
      map = useMap();
      zoom = useMapView().zoom;
      return null;
    }
    const page = (bounds: Bounds): React.JSX.Element => (
      <MapContainer
        center={[39, -96]}
        zoom={4}
        zoomAnimation={false}
        fadeAnimation={false}
      >
        {/* Before the reader, as on the map page: its effect runs first. */}
        <FitBounds bounds={bounds} maxZoom={17} />
        <Probe />
      </MapContainer>
    );
    const { rerender } = render(page(FAR));
    expect(zoom).toBe(map.getZoom());
    rerender(page(NEAR));
    expect(map.getZoom()).toBeGreaterThanOrEqual(15);
    expect(zoom).toBe(map.getZoom());
    act(() => void map.setZoom(10));
    expect(zoom).toBe(10);
  });
});
