-- Additive, idempotent migration. Partner configurations and aggregate counters are server-only.
CREATE TABLE IF NOT EXISTS public.partner_promotions (
    id UUID PRIMARY KEY,
    name VARCHAR(80) NOT NULL,
    headline VARCHAR(100) NOT NULL,
    description VARCHAR(180) NOT NULL DEFAULT '',
    url VARCHAR(2048) NOT NULL,
    button_text VARCHAR(40) NOT NULL DEFAULT 'Visit website',
    discount_code VARCHAR(40) NOT NULL DEFAULT '',
    artwork TEXT,
    active BOOLEAN NOT NULL DEFAULT false,
    today BOOLEAN NOT NULL DEFAULT false,
    nutrition BOOLEAN NOT NULL DEFAULT false,
    perks BOOLEAN NOT NULL DEFAULT true,
    impressions INTEGER NOT NULL DEFAULT 0 CHECK (impressions >= 0),
    clicks INTEGER NOT NULL DEFAULT 0 CHECK (clicks >= 0),
    created_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT partner_promotions_active_placement CHECK (NOT active OR today OR nutrition OR perks)
);
-- Keep the diary and Today screen uncluttered. Any number may appear in Partner Perks.
CREATE UNIQUE INDEX IF NOT EXISTS partner_promotions_one_today
    ON public.partner_promotions (today) WHERE active AND today;
CREATE UNIQUE INDEX IF NOT EXISTS partner_promotions_one_nutrition
    ON public.partner_promotions (nutrition) WHERE active AND nutrition;

ALTER TABLE public.partner_promotions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.partner_promotions FROM PUBLIC, anon, authenticated;

-- The first partner is a draft, not a live advertisement.
INSERT INTO public.partner_promotions
    (id, name, headline, description, url, button_text, active, today, nutrition, perks)
VALUES (
    '004571c8-d6e1-48c7-9530-b13d377c1061', 'Ambition Nutrition', 'Fuel your ambition.',
    '', 'https://shopambitionnutrition.com/', 'Shop Ambition Nutrition', false, true, true, true
) ON CONFLICT (id) DO NOTHING;
