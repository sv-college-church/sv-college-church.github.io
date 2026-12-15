import { getCollection, type CollectionEntry } from 'astro:content';

export type EventEntry = CollectionEntry<'events'>;
export type EventCampus = EventEntry['data']['campus'];

const DEFAULT_BANNER_LEAD_DAYS = 21;

function startOfDay(d: Date): Date {
  const out = new Date(d);
  out.setUTCHours(0, 0, 0, 0);
  return out;
}

function matchesCampus(event: EventEntry, campus: EventCampus): boolean {
  if (campus === 'all' || campus === 'svc') {
    return event.data.campus === 'all' || event.data.campus === 'svc';
  }
  return event.data.campus === campus;
}

/** Last day the event is still "current" (endDate if set, else date). */
export function eventEndDay(event: EventEntry): Date {
  return startOfDay(event.data.endDate ?? event.data.date);
}

/** First day the banner should appear (bannerStartsAt if set, else 21 days before date). */
export function bannerStartDay(event: EventEntry): Date {
  if (event.data.bannerStartsAt) return startOfDay(event.data.bannerStartsAt);
  const start = new Date(event.data.date);
  start.setUTCDate(start.getUTCDate() - DEFAULT_BANNER_LEAD_DAYS);
  return startOfDay(start);
}

/** Events whose end day is today or later, sorted soonest first. */
export async function getUpcomingEvents(
  now: Date = new Date(),
  campus?: EventCampus
): Promise<EventEntry[]> {
  const today = startOfDay(now);
  const all = await getCollection('events');
  return all
    .filter(
      (e) =>
        eventEndDay(e).getTime() >= today.getTime() &&
        (campus === undefined || matchesCampus(e, campus))
    )
    .sort((a, b) => a.data.date.getTime() - b.data.date.getTime());
}

/**
 * The single church-wide banner-tier event that should be visible right now.
 * - tier === 'banner'
 * - bannerStartDay <= today <= eventEndDay
 * - has banner data
 * - if multiple, soonest date wins
 */
export async function getActiveBannerEvent(
  now: Date = new Date()
): Promise<EventEntry | null> {
  const today = startOfDay(now).getTime();
  const upcoming = await getUpcomingEvents(now, 'all');
  const candidates = upcoming.filter(
    (e) =>
      e.data.tier === 'banner' &&
      e.data.banner &&
      bannerStartDay(e).getTime() <= today
  );
  return candidates[0] ?? null;
}

/** Upcoming church-wide events that change or pause a campus's regular rides. */
export async function getRideChanges(
  now: Date,
  campus: Exclude<EventCampus, 'all' | 'svc'>
): Promise<{ event: EventEntry; time: string | null; text: string }[]> {
  const upcoming = await getUpcomingEvents(now, 'all');
  return upcoming.flatMap((event) => {
    const time = event.data.rideTimes?.[campus];
    if (time === undefined || time === '') return [];
    const day = event.data.date.toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      timeZone: 'UTC',
    });
    const notice = time === null ? 'no regular rides to Santa Clara' : `rides leave at ${time}`;
    return [{ event, time, text: `${day}: ${notice}.` }];
  });
}

/** Banner + featured events for one campus, or church-wide events by default. */
export async function getHighlightedEvents(
  now: Date = new Date(),
  campus: EventCampus = 'all'
): Promise<EventEntry[]> {
  const upcoming = await getUpcomingEvents(now, campus);
  return upcoming.filter((e) => e.data.tier === 'banner' || e.data.tier === 'featured');
}
