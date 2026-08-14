"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

import { groupLabel } from "@/lib/provider-groups";
import {
  buildQuery,
  SORT_LABELS,
  toggleInList,
} from "@/lib/search-params";
import type { BrowseSort } from "@/lib/browse";

interface Props {
  services: Array<{ groupKey: string; count: number }>;
  genres: Array<{ id: number; name: string }>;
}

const RT_STEPS = [60, 75, 90];
const IMDB_STEPS = [6, 7, 8];
const RUNTIME_STEPS: Array<[number, string]> = [
  [100, "Under 1h40"],
  [150, "Under 2h30"],
  [600, "Under 10h"],
];

export function FilterPanel({ services, genres }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [isPending, startTransition] = useTransition();

  const selectedServices = (params.get("services") ?? "")
    .split(",")
    .filter(Boolean);
  const selectedGenres = (params.get("genres") ?? "").split(",").filter(Boolean);
  const mediaType = params.get("type") ?? "";
  const sort = (params.get("sort") ?? "popularity") as BrowseSort;

  const [open, setOpen] = useState(false);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function update(changes: Parameters<typeof buildQuery>[1]) {
    startTransition(() => {
      router.push(`${pathname}${buildQuery(params, changes)}`, {
        scroll: false,
      });
    });
  }

  /**
   * Typing fired a full server round trip per keystroke. Waiting for a pause
   * turns "severance" from nine navigations into one.
   */
  function debouncedSearch(value: string) {
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => update({ q: value }), 300);
  }

  useEffect(
    () => () => {
      if (searchTimer.current) clearTimeout(searchTimer.current);
    },
    [],
  );

  /** Selecting an already-selected value clears it, so chips toggle off. */
  function toggleNumeric(key: string, value: number) {
    update({ [key]: params.get(key) === String(value) ? null : value });
  }

  const activeCount = [...params.keys()].filter(
    (k) => k !== "sort" && k !== "page" && k !== "mode",
  ).length;
  const anyActive = activeCount > 0;

  return (
    <aside className="text-sm">
      {/*
        On a phone the sidebar would otherwise stack above the grid and push
        every title below the fold — bad for what is fundamentally a
        "what do we watch tonight" phone interaction.
      */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls="filter-controls"
        className="mb-4 flex w-full items-center justify-between rounded-lg border border-white/15 bg-white/5 px-4 py-2.5 font-medium lg:hidden"
      >
        <span>
          Filters
          {activeCount > 0 && (
            <span className="ml-2 rounded-full bg-white px-1.5 text-xs text-neutral-950">
              {activeCount}
            </span>
          )}
        </span>
        <span aria-hidden className="text-white/50">
          {open ? "▲" : "▼"}
        </span>
      </button>

      <div
        id="filter-controls"
        className={`flex-col gap-6 transition-opacity lg:flex ${
          open ? "flex" : "hidden"
        } ${isPending ? "opacity-60" : ""}`}
      >
        <div>
          <label
            htmlFor="search"
            className="mb-2 block font-medium text-white/80"
          >
            Search
          </label>
          <input
            id="search"
            type="search"
            defaultValue={params.get("q") ?? ""}
            placeholder="Title…"
            onChange={(e) => debouncedSearch(e.target.value)}
            className="w-full rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-white placeholder:text-white/30 focus:border-white/40 focus:outline-none"
          />
        </div>

      <Group label="Sort by">
        <select
          value={sort}
          onChange={(e) => update({ sort: e.target.value })}
          className="w-full rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-white focus:border-white/40 focus:outline-none"
        >
          {Object.entries(SORT_LABELS).map(([value, label]) => (
            <option key={value} value={value} className="bg-neutral-900">
              {label}
            </option>
          ))}
        </select>
      </Group>

      <Group label="Type">
        <div className="flex gap-2">
          {[
            ["", "Everything"],
            ["movie", "Movies"],
            ["tv", "Series"],
          ].map(([value, label]) => (
            <Chip
              key={label}
              active={mediaType === value}
              onClick={() => update({ type: value || null })}
            >
              {label}
            </Chip>
          ))}
        </div>
      </Group>

      {services.length > 0 && (
        <Group label="Streaming on">
          <div className="flex flex-wrap gap-2">
            {services.map((service) => (
              <Chip
                key={service.groupKey}
                active={selectedServices.includes(service.groupKey)}
                onClick={() =>
                  update({
                    services: toggleInList(selectedServices, service.groupKey),
                  })
                }
              >
                {groupLabel(service.groupKey)}
                <span className="ml-1 text-white/40">{service.count}</span>
              </Chip>
            ))}
          </div>
        </Group>
      )}

      <Group label="Genre">
        <div className="flex flex-wrap gap-2">
          {genres.map((genre) => (
            <Chip
              key={genre.id}
              active={selectedGenres.includes(String(genre.id))}
              onClick={() =>
                update({
                  genres: toggleInList(selectedGenres, String(genre.id)),
                })
              }
            >
              {genre.name}
            </Chip>
          ))}
        </div>
      </Group>

      <Group label="Minimum score">
        <div className="flex flex-wrap gap-2">
          {RT_STEPS.map((value) => (
            <Chip
              key={`rt-${value}`}
              active={params.get("minRt") === String(value)}
              onClick={() => toggleNumeric("minRt", value)}
            >
              {value}% RT
            </Chip>
          ))}
          {IMDB_STEPS.map((value) => (
            <Chip
              key={`imdb-${value}`}
              active={params.get("minImdb") === String(value)}
              onClick={() => toggleNumeric("minImdb", value)}
            >
              {value}+ IMDb
            </Chip>
          ))}
        </div>
        <p className="mt-2 text-xs text-white/40">
          Titles without that score are hidden while a minimum is set.
        </p>
      </Group>

      <Group label="Total watch time">
        <div className="flex flex-wrap gap-2">
          {RUNTIME_STEPS.map(([value, label]) => (
            <Chip
              key={value}
              active={params.get("maxRuntime") === String(value)}
              onClick={() => toggleNumeric("maxRuntime", value)}
            >
              {label}
            </Chip>
          ))}
        </div>
      </Group>

      <Group label="Seasons">
        <div className="flex flex-wrap gap-2">
          {[
            [1, 1, "Limited"],
            [1, 3, "1–3"],
            [4, 99, "4+"],
          ].map(([min, max, label]) => {
            const active =
              params.get("minSeasons") === String(min) &&
              params.get("maxSeasons") === String(max);
            return (
              <Chip
                key={String(label)}
                active={active}
                onClick={() =>
                  update(
                    active
                      ? { minSeasons: null, maxSeasons: null }
                      : { minSeasons: min, maxSeasons: max },
                  )
                }
              >
                {label}
              </Chip>
            );
          })}
        </div>
      </Group>

      <Group label="Availability">
        <Chip
          active={params.get("rentbuy") === "1"}
          onClick={() =>
            update({ rentbuy: params.get("rentbuy") === "1" ? null : "1" })
          }
        >
          Include rent &amp; buy
        </Chip>
      </Group>

      {anyActive && (
        <button
          type="button"
          onClick={() => router.push(pathname, { scroll: false })}
          className="self-start text-xs font-medium text-white/50 underline underline-offset-4 hover:text-white"
        >
          Clear all filters
        </button>
      )}
      </div>
    </aside>
  );
}

function Group({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <h2 className="mb-2 font-medium text-white/80">{label}</h2>
      {children}
    </div>
  );
}

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
        active
          ? "border-white bg-white text-neutral-950"
          : "border-white/15 bg-white/5 text-white/70 hover:border-white/35 hover:text-white"
      }`}
    >
      {children}
    </button>
  );
}
