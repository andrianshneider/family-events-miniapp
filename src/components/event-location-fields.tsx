"use client";
import dynamic from "next/dynamic";
import { useEffect, useId, useRef, useState } from "react";
import {
  coordinateFields,
  fieldPoint,
  locationText as t,
  type LocationOption,
  type LocationPoint,
} from "@/lib/location";
import type { EventFields } from "@/lib/event-form-state";
const LocationMap = dynamic(
  () => import("./location-map").then((m) => m.LocationMap),
  { ssr: false, loading: () => <p role="status">{t.loading}</p> },
);
type Patch = Pick<
  EventFields,
  "venueName" | "address" | "latitude" | "longitude"
>;
export function EventLocationFields({
  fields,
  disabled,
  onChange,
  errors,
}: {
  fields: EventFields;
  disabled: boolean;
  onChange(patch: Patch): void;
  errors: Record<string, string[]>;
}) {
  const [options, setOptions] = useState<LocationOption[]>([]),
    [loading, setLoading] = useState(false),
    [error, setError] = useState(""),
    [focused, setFocused] = useState(false),
    [active, setActive] = useState(-1),
    [mapOpen, setMapOpen] = useState(false),
    [stale, setStale] = useState(false);
  const [search, setSearch] = useState("");
  const id = useId(),
    list = id + "-options";
  const manualAddressForPoint = useRef(false);
  const trigger = useRef<HTMLButtonElement | null>(null),
    flight = useRef<AbortController | null>(null),
    version = useRef(0);
  useEffect(() => {
    if (!focused || disabled || search.trim().length < 3) return;
    const controller = new AbortController();
    flight.current = controller;
    const current = version.current;
    const timer = setTimeout(() => {
      setLoading(true);
      setError("");
      void fetch(
        "/api/v1/locations?" +
          new URLSearchParams({
            mode: "suggest",
            text: search.trim().slice(0, 200),
          }),
        {
          cache: "no-store",
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(10000),
          ]),
        },
      )
        .then(async (r) => {
          if (r.status === 401) throw Error(t.session);
          const value = await r.json();
          if (!r.ok) throw Error(value.error?.message || t.failed);
          if (version.current === current && !controller.signal.aborted) {
            setOptions(value.data.options);
            setActive(-1);
            if (!value.data.options.length) setError(t.empty);
          }
        })
        .catch((e) => {
          if (!controller.signal.aborted && version.current === current)
            setError(e instanceof Error ? e.message : t.failed);
        })
        .finally(() => {
          if (!controller.signal.aborted && version.current === current)
            setLoading(false);
        });
    }, 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [search, focused, disabled]);
  function clearSearch() {
    version.current++;
    flight.current?.abort();
    setSearch("");
    setOptions([]);
    setLoading(false);
    setActive(-1);
    setError("");
  }
  function select(option: LocationOption) {
    if (
      fields.address.trim() &&
      fields.address.trim() !== option.address.trim() &&
      !window.confirm(t.replace)
    )
      return;
    manualAddressForPoint.current = false;
    clearSearch();
    setFocused(false);
    setStale(false);
    onChange({
      venueName: option.name,
      address: option.address,
      ...coordinateFields(option),
    });
  }
  function usePoint(point: LocationPoint, address: string) {
    manualAddressForPoint.current = !address.trim();
    onChange({
      venueName: fields.venueName,
      address,
      ...coordinateFields(point),
    });
    setStale(false);
    closeMap();
  }
  function closeMap() {
    setMapOpen(false);
    requestAnimationFrame(() => {
      if (trigger.current?.isConnected) trigger.current.focus();
      else document.getElementById("address")?.focus();
    });
  }
  const expanded = focused && options.length > 0 && !disabled;
  return (
    <>
      <div className="field location-autocomplete">
        <div className="label-row">
          <label htmlFor="venueName">Место</label>
          <span className="hint">{fields.venueName.length} / 200</span>
        </div>
        <input
          id="venueName"
          name="venueName"
          value={fields.venueName}
          maxLength={200}
          disabled={disabled}
          autoComplete="off"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={expanded}
          aria-controls={expanded ? list : undefined}
          aria-activedescendant={
            expanded && active >= 0 ? `${id}-${active}` : undefined
          }
          aria-invalid={!!errors.venueName?.length}
          aria-describedby="venue-hint venue-error"
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            flight.current?.abort();
            setLoading(false);
          }}
          onChange={(e) => {
            clearSearch();
            setSearch(e.target.value);
            onChange({
              venueName: e.target.value,
              address: fields.address,
              latitude: fields.latitude,
              longitude: fields.longitude,
            });
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              clearSearch();
              e.preventDefault();
            } else if (expanded && ["ArrowDown", "ArrowUp"].includes(e.key)) {
              e.preventDefault();
              const next =
                active < 0
                  ? e.key === "ArrowDown"
                    ? 0
                    : options.length - 1
                  : (active +
                      (e.key === "ArrowDown" ? 1 : -1) +
                      options.length) %
                    options.length;
              setActive(next);
              requestAnimationFrame(() =>
                document
                  .getElementById(`${id}-${next}`)
                  ?.scrollIntoView({ block: "nearest" }),
              );
            } else if (expanded && e.key === "Enter" && active >= 0) {
              e.preventDefault();
              select(options[active]);
            }
          }}
        />
        {expanded && (
          <ul
            id={list}
            role="listbox"
            aria-label="Варианты мест"
            className="location-options"
          >
            {options.map((option, index) => (
              <li
                role="option"
                aria-selected={active === index}
                id={`${id}-${index}`}
                key={option.id}
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => select(option)}
                onMouseMove={() => setActive(index)}
              >
                <strong>{option.name}</strong>
                <span>{option.address}</span>
              </li>
            ))}
          </ul>
        )}
        <p id="venue-hint" className="hint">
          Введите название и город или укажите своё место.
        </p>
        {(loading || error) && (
          <p role="status" className="hint">
            {loading ? t.searching : error}
          </p>
        )}
        {(fields.venueName || fields.address || fieldPoint(fields)) && (
          <a
            className="hint"
            href="https://www.geoapify.com/"
            target="_blank"
            rel="noopener noreferrer"
          >
            {t.attribution}
          </a>
        )}
        <p id="venue-error" className="error">
          {errors.venueName?.[0]}
        </p>
      </div>
      <div className="field">
        <div className="label-row">
          <label htmlFor="address">Адрес</label>
          <span className="hint">{fields.address.length} / 500</span>
        </div>
        <div className="location-address-row">
          <input
            id="address"
            name="address"
            value={fields.address}
            maxLength={500}
            disabled={disabled}
            aria-invalid={!!errors.address?.length}
            aria-describedby="address-hint address-error"
            onBlur={() => {
              manualAddressForPoint.current = false;
            }}
            onChange={(e) => {
              const point = fieldPoint(fields);
              if (point && !fields.address.trim())
                manualAddressForPoint.current = true;
              const keepPoint = manualAddressForPoint.current && point;
              clearSearch();
              onChange({
                venueName: fields.venueName,
                address: e.target.value,
                ...coordinateFields(keepPoint || null),
              });
              if (point && !keepPoint) setStale(true);
            }}
          />
          {fields.address.trim() && (
            <button
              type="button"
              className="secondary location-view-button"
              disabled={disabled}
              onClick={(e) => {
                clearSearch();
                trigger.current = e.currentTarget;
                setMapOpen(true);
              }}
            >
              <MapIcon />
              {t.view}
            </button>
          )}
        </div>
        <p id="address-hint" className="hint">
          {stale
            ? t.stale
            : fieldPoint(fields)
              ? "Точка выбрана. Адрес можно уточнить вручную."
              : "Можно ввести адрес вручную или выбрать точку на карте."}
        </p>
        <p id="address-error" className="error">
          {errors.address?.[0] || errors.latitude?.[0]}
        </p>
        <button
          type="button"
          className="secondary location-choose-button"
          disabled={disabled}
          onClick={(e) => {
            clearSearch();
            trigger.current = e.currentTarget;
            setMapOpen(true);
          }}
        >
          <MapIcon />
          {t.choose}
        </button>
      </div>
      {mapOpen && (
        <LocationMap
          point={fieldPoint(fields)}
          address={fields.address}
          onUse={usePoint}
          onClose={closeMap}
        />
      )}
    </>
  );
}
function MapIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M20 10c0 6-8 11-8 11S4 16 4 10a8 8 0 1 1 16 0Z" />
      <circle cx="12" cy="10" r="2.5" />
    </svg>
  );
}
