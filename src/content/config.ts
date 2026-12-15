import { defineCollection, z } from 'astro:content';

const events = defineCollection({
  type: 'content',
  schema: z.object({
    title: z.string(),
    date: z.date(),
    endDate: z.date().optional(),
    time: z.string().optional(),
    eventType: z.string().optional(),
    tier: z.enum(['banner', 'featured', 'listed']),
    location: z.string().optional(),
    address: z.string().optional(),
    mapUrl: z.string().url().optional(),
    summary: z.string().optional(),
    // Where a "Coming Up" card (UpcomingEvents.astro) links to, if anywhere —
    // typically the event's own dedicated page. Independent of banner.cta.url
    // since a featured/listed event may have a card without a sitewide banner.
    url: z.string().optional(),
    campus: z
      .enum(['all', 'svc', 'sjsu', 'stanford', 'ucsc', 'deanza', 'scu'])
      .default('all'),
    // Omit a campus to keep its usual pickup; null pauses regular rides for the day.
    rideTimes: z
      .record(z.enum(['sjsu', 'stanford', 'ucsc', 'deanza', 'scu']), z.string().nullable())
      .optional(),
    bannerStartsAt: z.date().optional(),
    banner: z
      .object({
        text: z.string(),
        shortText: z.string(),
        emoji: z.string().optional(),
        cta: z
          .object({
            label: z.string(),
            shortLabel: z.string(),
            url: z.string(),
          })
          .optional(),
      })
      .optional(),
  }),
});

export const collections = { events };
