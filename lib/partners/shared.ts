import { z } from 'zod'

export const PLACEMENTS = ['today', 'nutrition', 'perks'] as const
export type PartnerPlacement = typeof PLACEMENTS[number]
export const PLACEMENT_LABELS: Record<PartnerPlacement, string> = {
  today: 'Today', nutrition: 'Nutrition', perks: 'Partner Perks',
}
export const MAX_ARTWORK_BYTES = 2_000_000
export const MAX_ARTWORK_DATA_LENGTH = Math.ceil(MAX_ARTWORK_BYTES / 3) * 4 + 64
export const artworkPattern = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/

// Links are opened only after a user action; never fetched by our server.
export function safePartnerUrl(value: string): string | null {
  try {
    const url = new URL(value.trim())
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
        !url.hostname.includes('.') || url.hostname.endsWith('.') ||
        /^(?:\d+\.){3}\d+$/.test(url.hostname) ||
        /\.(localhost|local|internal|test|invalid|example)$/i.test(url.hostname)) return null
    return url.href
  } catch { return null }
}

export const promotionInput = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(80),
  headline: z.string().trim().min(1).max(100),
  description: z.string().trim().max(180),
  url: z.string().trim().max(2048).refine(value => safePartnerUrl(value) !== null, 'Use a valid HTTPS website.'),
  buttonText: z.string().trim().min(1).max(40),
  discountCode: z.string().trim().max(40),
  artwork: z.string().max(MAX_ARTWORK_DATA_LENGTH).regex(artworkPattern).nullable().optional(),
  active: z.boolean(),
  today: z.boolean(),
  nutrition: z.boolean(),
  perks: z.boolean(),
}).strict().refine(value => !value.active || value.today || value.nutrition || value.perks, {
  message: 'Select at least one placement before publishing.',
})

export type PromotionInput = z.infer<typeof promotionInput>

export const eventInput = z.object({
  id: z.string().uuid(),
  placement: z.enum(PLACEMENTS),
  event: z.enum(['impression', 'click']),
}).strict()
export type PartnerEvent = z.infer<typeof eventInput>

export interface PartnerCard {
  id: string
  name: string
  headline: string
  description: string
  url: string
  buttonText: string
  discountCode: string
  artwork: string | null
}

export interface AdminPartner extends PartnerCard {
  active: boolean
  today: boolean
  nutrition: boolean
  perks: boolean
  impressions: number
  clicks: number
}
