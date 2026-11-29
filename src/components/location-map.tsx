"use client";
import { useEffect, useRef, useState } from "react";
import type { Map as LibreMap, Marker } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import {
  locationText as t,
  type LocationOption,
  type LocationPoint,
} from "@/lib/location";
type Props = {
  point: LocationPoint | null;
  address: string;
  onUse(point: LocationPoint, address: string): void;
  onClose(): void;
};
export function LocationMap({
  point: initialPoint,
  address: initialAddress,
  onUse,
  onClose,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null),
    title = useRef<HTMLHeadingElement>(null),
    canvas = useRef<HTMLDivElement>(null);
  const map = useRef<LibreMap | null>(null),
    marker = useRef<Marker | null>(null),
    abort = useRef<AbortController | null>(null);
  const initial = useRef({ point: initialPoint, address: initialAddress });
  const [point, setPoint] = useState(initialPoint),
    [address, setAddress] = useState(initialAddress),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true),
    [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    let sequence = 0;
    dialog.current?.showModal();
    title.current?.focus({ preventScroll: true });
    const request = async (params: Record<string, string>) => {
      abort.current?.abort();
      const controller = new AbortController();
      abort.current = controller;
      const response = await fetch(
        "/api/v1/locations?" + new URLSearchParams(params),
        {
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(10000),
          ]),
          cache: "no-store",
        },
      );
      if (response.status === 401) throw Error(t.session);
      const value = await response.json();
      if (!response.ok) throw Error(value.error?.message || t.failed);
      return value.data.options as LocationOption[];
    };
    void (async () => {
      try {
        const libre = await import("maplibre-gl");
        if (!active || !canvas.current) return;
        const m = new libre.Map({
          container: canvas.current,
          style: {
            version: 8,
            sources: {
              geoapify: {
                type: "raster",
                tiles: [
                  new URL(
                    "/api/v1/locations/tiles/{z}/{x}/{y}",
                    window.location.origin,
                  ).href
                    .replaceAll("%7B", "{")
                    .replaceAll("%7D", "}"),
                ],
                tileSize: 256,
                maxzoom: 19,
                attribution:
                  '<a href="https://www.geoapify.com/" target="_blank" rel="noopener">Powered by Geoapify</a> | © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>',
              },
            },
            layers: [{ id: "base", type: "raster", source: "geoapify" }],
          },
          center: initial.current.point
            ? [initial.current.point.longitude, initial.current.point.latitude]
            : [35, 45],
          zoom: initial.current.point ? 15 : 2,
          locale: {
            "NavigationControl.ZoomIn": "Приблизить",
            "NavigationControl.ZoomOut": "Отдалить",
            "NavigationControl.ResetBearing": "Повернуть на север",
          },
        });
        map.current = m;
        m.addControl(
          new libre.NavigationControl({ showCompass: false }),
          "top-right",
        );
        const mark = new libre.Marker({ color: "#7e50c5", draggable: true });
        marker.current = mark;
        if (initial.current.point)
          mark
            .setLngLat([
              initial.current.point.longitude,
              initial.current.point.latitude,
            ])
            .addTo(m);
        const choose = async (next: LocationPoint) => {
          const current = ++sequence;
          initial.current = { point: next, address: "" };
          setPoint(next);
          setAddress("");
          setError("");
          setBusy(true);
          mark.setLngLat([next.longitude, next.latitude]).addTo(m);
          try {
            const [found] = await request({
              mode: "reverse",
              lat: String(next.latitude),
              lon: String(next.longitude),
            });
            if (active && current === sequence) {
              initial.current = { point: next, address: found?.address ?? "" };
              setAddress(found?.address ?? "");
              if (!found?.address) setError(t.reverseFailed);
            }
          } catch (e) {
            if (active && current === sequence)
              setError(e instanceof Error ? e.message : t.reverseFailed);
          } finally {
            if (active && current === sequence) setBusy(false);
          }
        };
        m.on("load", () => {
          if (active) {
            setLoading(false);
            m.resize();
          }
        });
        m.on("error", () => {
          if (active) {
            setLoading(false);
            setError(t.mapFailed);
          }
        });
        m.on(
          "click",
          (e) =>
            void choose({
              latitude: e.lngLat.lat,
              longitude: e.lngLat.wrap().lng,
            }),
        );
        mark.on("dragend", () => {
          const p = mark.getLngLat().wrap();
          void choose({ latitude: p.lat, longitude: p.lng });
        });
        if (
          !initial.current.point &&
          initial.current.address.trim().length >= 3
        ) {
          setBusy(true);
          try {
            const [found] = await request({
              mode: "search",
              text: initial.current.address,
            });
            if (active && found) {
              initial.current = {
                point: found,
                address: initial.current.address,
              };
              setPoint(found);
              setAddress(initial.current.address);
              mark.setLngLat([found.longitude, found.latitude]).addTo(m);
              m.jumpTo({ center: [found.longitude, found.latitude], zoom: 15 });
            } else if (active)
              setError("Адрес не найден. Выберите точку на карте.");
          } catch (e) {
            if (active) setError(e instanceof Error ? e.message : t.failed);
          } finally {
            if (active) setBusy(false);
          }
        }
      } catch {
        if (active) {
          setError(t.mapFailed);
          setLoading(false);
        }
      }
    })();
    return () => {
      active = false;
      abort.current?.abort();
      marker.current?.remove();
      map.current?.remove();
      map.current = null;
    };
  }, [retry]);
  return (
    <dialog
      ref={dialog}
      className="location-dialog"
      aria-labelledby="location-map-title"
      onCancel={onClose}
      onClose={onClose}
    >
      <h2 id="location-map-title" ref={title} tabIndex={-1}>
        {t.title}
      </h2>
      <p className="hint">{t.mapHint}</p>
      <div
        ref={canvas}
        className="location-map"
        aria-label="Карта выбора места события"
      />
      {loading && <p role="status">{t.loading}</p>}
      {busy && <p role="status">{t.reverse}</p>}
      {error && (
        <div role="alert">
          <p>{error}</p>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              setError("");
              setLoading(true);
              setRetry((n) => n + 1);
            }}
          >
            {t.retry}
          </button>
        </div>
      )}
      {point && (
        <p className="location-coordinates">
          {address || "Точка без адреса"}
          <br />
          <span className="hint">
            {point.latitude.toFixed(6)}, {point.longitude.toFixed(6)}
          </span>
        </p>
      )}
      <div className="location-map-actions">
        <button
          type="button"
          className="primary"
          disabled={!point || busy || loading}
          onClick={() => {
            if (point) onUse(point, address);
          }}
        >
          {t.apply}
        </button>
        <button type="button" className="secondary" onClick={onClose}>
          {t.close}
        </button>
      </div>
    </dialog>
  );
}
