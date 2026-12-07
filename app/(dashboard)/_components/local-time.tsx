'use client';

import { useEffect, useState } from 'react';

type Mode = 'waiting' | 'started' | 'delivered';

function clockReading() {
  const now = new Date(Date.now());
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  return { now: now.getTime(), today: now.toDateString(), yesterday: yesterday.toDateString() };
}

type Reading = ReturnType<typeof clockReading>;
const listeners = new Set<(reading: Reading) => void>();
let timer: number | undefined;
const initialDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

function makeLocalFormats() {
  return {
    time: new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }),
    date: new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }),
    englishDate: new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }),
  };
}

let localFormats: ReturnType<typeof makeLocalFormats> | undefined;

function tick() {
  // Pick up locale and time-zone changes while the app stays open.
  localFormats = undefined;
  const reading = clockReading();
  for (const listener of listeners) listener(reading);
}

function stopClock() {
  if (timer !== undefined) window.clearInterval(timer);
  timer = undefined;
}

function onVisibilityChange() {
  if (document.hidden) {
    stopClock();
    return;
  }
  tick();
  timer ??= window.setInterval(tick, 60_000);
}

function subscribe(listener: (reading: Reading) => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    document.addEventListener('visibilitychange', onVisibilityChange);
    if (!document.hidden) timer = window.setInterval(tick, 60_000);
  }
  listener(clockReading());
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      stopClock();
      document.removeEventListener('visibilitychange', onVisibilityChange);
    }
  };
}

/** Compact relative time with a stable UTC first paint for hydration. */
export default function LocalTime({ iso, mode }: { iso: string; mode?: Mode }) {
  const [local, setLocal] = useState<string | null>(null);
  const timestamp = Date.parse(iso);

  useEffect(() => {
    if (!Number.isFinite(timestamp)) return;
    const date = new Date(timestamp);
    return subscribe(({ now, today, yesterday }) => {
      const formats = localFormats ??= makeLocalFormats();
      if (mode === 'delivered') {
        const day = date.toDateString();
        setLocal(day === today ? `Today ${formats.time.format(timestamp)}`
          : day === yesterday ? 'Yesterday' : formats.date.format(timestamp));
        return;
      }
      const minutes = Math.max(0, Math.floor((now - timestamp) / 60_000));
      if (mode === 'waiting') {
        setLocal(minutes < 1 ? 'Waiting now' : minutes < 60 ? `Waiting ${minutes} min`
          : minutes < 1440 ? `Waiting ${Math.floor(minutes / 60)} hr` : `Waiting ${Math.floor(minutes / 1440)} d`);
        return;
      }
      const relative = minutes < 1 ? 'just now' : minutes < 60 ? `${minutes} min ago`
        : minutes < 1440 ? `${Math.floor(minutes / 60)} h ago` : minutes < 4320 ? `${Math.floor(minutes / 1440)} d ago`
        : formats.englishDate.format(timestamp);
      setLocal(mode === 'started' ? `Started ${relative}` : relative);
    });
  }, [timestamp, mode]);

  if (!Number.isFinite(timestamp)) return <span>Time unavailable</span>;
  return <time dateTime={iso} title={new Date(timestamp).toISOString()}>{local ?? initialDate.format(timestamp)}</time>;
}
